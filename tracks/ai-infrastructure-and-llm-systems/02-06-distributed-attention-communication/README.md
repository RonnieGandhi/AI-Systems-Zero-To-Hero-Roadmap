# Distributed attention and communication overheads

> Study notes · AI Infrastructure & LLM Systems · Chapter 2: Distributed LLM Inference. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Once attention is spread across GPUs, its speed depends as much on what has to move between them as on the arithmetic. The amount depends on which dimension you split, and the cost depends on whether the messages are small enough to be dominated by latency or large enough to be dominated by bandwidth.

## Mental model

Attention needs every key and value a query can see, and the next layer needs the combined output of all heads. Split either and something must be moved or copied.

Three invariants:

1. **Every split creates a dependency** that is communicated, or removed by replicating data.
2. **Cost is roughly messages times latency, plus bytes divided by bandwidth.**
3. **Communication is hidden only when there is independent work to overlap with it.**

## How it works

### Ways to split

| Split by | Each GPU holds | What moves | Saves weight memory |
|---|---|---|---|
| Head (tensor parallel) | Some heads for all positions, and their cache | Head outputs or partial sums | Yes |
| Position (context parallel, ring) | All heads for some positions | Key and value blocks around a ring | No |
| Position, swapping to head (all-to-all) | Alternates between the two | Queries, keys, values, then outputs | No |
| Layer (pipeline) | Whole attention for some layers | Nothing inside attention | Yes |

```mermaid
flowchart TB
    subgraph heads["Split by head"]
        H0["GPU 0: half the heads,<br/>all positions"] --> HR["Reduce or gather outputs"]
        H1["GPU 1: other heads,<br/>all positions"] --> HR
    end
    subgraph ring["Split by position, ring"]
        S0["GPU 0: early positions"] -->|"K and V block"| S1["GPU 1: later positions"]
        S1 -->|"K and V block"| S0
    end
    subgraph swap["Split by position, then swap"]
        A0["Position split:<br/>make Q, K, V"] -->|"All-to-All"| A1["Head split:<br/>attend over full sequence"]
        A1 -->|"All-to-All"| A2["Position split again"]
    end
```

### Splitting by head

This is the attention half of [tensor parallelism](../02-02-tensor-parallelism/README.md). Each rank keeps the KV cache for its own heads, so cached data never moves. Afterwards there are two options. The output projection can be row parallel, followed by an AllReduce. Alternatively, ranks AllGather the raw head outputs and each applies a full copy of the projection. The second sends about half the bytes and costs extra weight memory and arithmetic.

When the TP degree exceeds the number of key-value heads, those heads are copied to several ranks, so the fleet pays for the same cache more than once.

### Splitting by position

For very long prompts the problem is different: one GPU cannot do the prefill quickly or hold its activations. Splitting positions helps, and the feed-forward block then needs no communication at all because it works per position. Every GPU needs the weights, so this is usually combined with a weight-sharding scheme.

**Ring attention** keeps each rank's queries in place and passes key and value blocks around a ring. A rank computes against the block it holds while the next one is in flight, which is real overlap. Causal masking makes work uneven, since queries late in the sequence see more keys, so block assignment has to compensate.

The **all-to-all** approach, used by DeepSpeed-Ulysses, reshuffles from a position split to a head split, runs ordinary attention with the whole sequence visible to each head, then reshuffles back.

Decoding one token against a cache split by position needs a further exchange at every layer, so some designs use position splitting for prefill and then reorganise the cache.

### Where the time goes

```text
time per collective = alpha x message steps + bytes / beta
alpha: startup latency per message step        beta: effective bandwidth
```

Decode messages are tiny, so `alpha` dominates. Prefill messages are large, so `beta` does. In tensor parallelism the reduction sits on the critical path, because the next layer cannot start without it.

A collective also finishes only when its slowest participant arrives. Profiled "communication time" often includes waiting for a rank that was late, which no faster link will fix.

### Measuring the overhead

Before optimising, separate three things that a single "communication" bar hides. **Transfer time** depends on bytes and link speed. **Startup time** depends on the number of collectives. **Skew** is the gap between the first and last rank entering the same collective. Capture a profile on every rank, label each layer's phases with range markers, and line the timelines up on a common clock. If the first rank to arrive waits long while the transfer itself is short, the fix lies in the slow rank, not the network. [Kernel profiling](../06-02-kernel-profiling/README.md) covers the tools.

## Worked example

[SIMULATED] Bytes sent per GPU per layer to prefill 4,096 tokens on 8 GPUs, hidden size 8,192, 8 key-value heads of size 128, BF16. One hidden-sized tensor for the prompt is `4,096 x 8,192 x 2` = 67 MB.

```text
head split, AllReduce of output     2 x 7/8 x 67 MB                  = 117 MB
head split, AllGather of heads          7/8 x 67 MB                  =  59 MB
ring of K and V                     7 x (512 x 8 x 128 x 2 x 2 B)    =  15 MB
all-to-all, Q K V then outputs      9.2 MB + 7.3 MB                  =  17 MB
```

At an assumed 100 GB/s in each direction, 117 MB is 1.2 ms per layer, or about 94 ms over 80 layers, before counting the feed-forward reductions. Position splitting moves far less here. The ring moves only keys and values, which are small because this model has few key-value heads. All-to-all has each GPU send only parts of the one eighth it holds, split by position on the way in and by head on the way back. Both schemes buy this with a full copy of the weights on every participating device, so the comparison is only fair when the weights fit.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Head split | Weights and cache divided | Large reductions, and latency at every layer |
| Ring over positions | Very long inputs, transfers overlap compute | Weight copies, uneven causal work |
| All-to-all swap | Standard attention kernels per head | Two exchanges per layer, degree limited by head count |
| Gather instead of reduce | Fewer bytes | Replicated projection weights |
| Smaller TP degree | Less communication | More memory and work per GPU |

Use head splitting to fit a model. Reach for position splitting only when single prompts are long enough to make prefill the problem. Try [chunked prefill](../03-03-continuous-batching/README.md) first, knowing that it bounds step memory and protects other requests but does not make the long prompt itself faster.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Large collective time but links mostly idle | Waiting for a straggler rank | Per-rank start times of each collective | Find the slow device or host |
| Some ranks finish long before others | Causal work imbalance | Attention work per rank | Rebalance block assignment |
| Wrong output when positions are split | Mask or position offsets local to a rank | Compare with single-device attention | Use global positions |
| Cache bigger than planned | Key-value heads replicated | Cache bytes per rank | Choose a degree within the head count |
| Decode slower after adding GPUs | Latency-bound reductions | Message size and collective count | Lower the degree |

## Build it yourself

Ring attention is easy to check on one machine, with a list standing in for ranks.

```python
import numpy as np

def ring_attention(q_blocks, k_blocks, v_blocks):
    """Causal attention. List index is the rank, each block is [positions, d]."""
    n, starts = len(q_blocks), np.cumsum([0] + [len(b) for b in q_blocks])
    outputs = []
    for rank, q in enumerate(q_blocks):
        q_pos = starts[rank] + np.arange(len(q))[:, None]
        peak = np.full((len(q), 1), -np.inf)
        total, acc = np.zeros((len(q), 1)), np.zeros_like(q)
        for step in range(n):                  # one K, V block arrives per step
            src = (rank - step) % n
            visible = starts[src] + np.arange(len(k_blocks[src])) <= q_pos
            s = np.where(visible, q @ k_blocks[src].T / np.sqrt(q.shape[1]), -np.inf)
            new_peak = np.maximum(peak, s.max(axis=1, keepdims=True))
            keep, p = np.exp(peak - new_peak), np.exp(s - new_peak)
            total = total * keep + p.sum(axis=1, keepdims=True)
            acc = acc * keep + p @ v_blocks[src]
            peak = new_peak
        outputs.append(acc / total)
    return outputs
```

1. Compare the concatenated output with ordinary causal attention.
2. Count visible key-query pairs per rank and see the imbalance.
3. Inject a failure: use local positions in the mask, and observe which ranks go wrong.
4. Feed your measured latency and bandwidth into the formula above and compare the four schemes.

## Check your understanding

1. **Why does the KV cache not move under head splitting?** Each rank computes keys, values and attention for its own heads only.
2. **Why is the feed-forward block free of communication under position splitting?** It transforms each position independently.
3. **How does ring attention hide transfers?** It computes on the current block while the next one is arriving.
4. **Why are decode collectives latency-bound?** Their payload is one token per sequence, which transfers almost instantly once started.
5. **Why can profiled communication time be misleading?** It includes time spent waiting for late participants.
6. **What does position splitting not solve?** It does not reduce the weight memory each GPU needs.

## Related topics

- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [NCCL collectives](../02-07-nccl-collectives/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)
- [Transformer execution](../01-03-transformer-execution/README.md)
- [PagedAttention and block-based KV cache allocation](../03-04-paged-attention/README.md)

## Further reading

- Liu, Zaharia and Abbeel, "Ring Attention with Blockwise Transformers for Near-Infinite Context", ICLR 2024.
- Jacobs et al., "DeepSpeed Ulysses: System Optimizations for Enabling Training of Extreme Long Sequence Transformer Models", 2023.
