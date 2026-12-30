# Expert parallelism and mixture-of-experts routing

> Study notes · AI Infrastructure & LLM Systems · Chapter 2: Distributed LLM Inference. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A mixture-of-experts model can hold several times more parameters than it uses for any one token. Serving it across GPUs turns each feed-forward layer into a routing problem. Tokens travel to wherever their chosen experts live and back again, and one popular expert can set the pace for the whole batch.

## Mental model

Think of a dispatch office with many specialists. A small router decides which specialists each token visits. The specialists sit in different buildings, so every layer begins by sending tokens out and ends by collecting the answers.

Three invariants:

1. **Arithmetic follows the active experts. Memory follows all of them.**
2. **Routing depends on the data**, so per-GPU load is unknown until the step runs.
3. **Dispatch and combine are collectives.** Every participating rank must join, even with nothing to send.

## How it works

### The layer

A mixture-of-experts (MoE) layer replaces one feed-forward block with `E` of them plus a router, a small linear layer that scores each token against every expert.

```text
scores  = x . W_router                      [tokens, E]
chosen  = top k experts for each token
weights = softmax over the chosen scores
out     = sum over chosen e of weights[e] x expert_e(x)
```

Attention and normalisation stay ordinary dense layers. Details such as where the softmax is applied, or whether some experts are shared by every token, differ between model families.

### Expert parallelism

Expert parallelism (EP) places different experts on different GPUs. Each expert stays whole, and tokens move to it.

```mermaid
sequenceDiagram
    participant A as GPU 0 (experts 0 to 3)
    participant B as GPU 1 (experts 4 to 7)
    A->>A: route local tokens
    B->>B: route local tokens
    A->>B: token vectors for experts 4 to 7
    B->>A: token vectors for experts 0 to 3
    A->>A: run its experts on everything received
    B->>B: run its experts on everything received
    A->>B: expert outputs back to origin
    B->>A: expert outputs back to origin
    A->>A: weighted sum per local token
    B->>B: weighted sum per local token
```

The two exchanges are All-to-All operations with sizes that change every layer and every step. Ranks first share how many tokens they will send, then move the vectors. Grouping the received tokens by expert gives each expert one larger, more efficient matrix multiply.

### Combining with the other layouts

Attention weights are dense and need a home too. Two arrangements are common. In one, tensor parallelism covers attention, and EP spreads experts over the same or a larger group. In the other, each GPU holds a full copy of attention and serves its own sequences, which is data parallelism, while experts are spread across all of them. Several engines support the second form because each sequence's KV cache stays on one GPU.

### Load balance

The layer is finished only when the busiest rank is finished. Skew comes from the input: a batch of similar requests may favour the same experts. Common counter-measures are placing experts according to observed load, replicating popular experts so their traffic is divided, and batching more sequences so the mix averages out. Some training designs cap tokens per expert and drop the overflow. Doing that at serving time changes the model's output, so treat it as a correctness decision.

## Worked example

### Memory against arithmetic

[SIMULATED] A synthetic MoE model: hidden size 4,096, 32 layers, 8 experts per layer with `k = 2`, each expert a gated block of width 14,336, and the attention shapes and 32,000-token vocabulary of the small reference model (32 query heads and 8 key-value heads of size 128, untied output head).

```text
one expert                3 x 4,096 x 14,336               = 176 million
all experts               8 x 176 million x 32 layers      = 45.1 billion
attention and embeddings                                   =  1.6 billion
total parameters                                           = 46.7 billion
active per token          2 x 176 million x 32 + 1.6 b     = 12.9 billion
BF16 weights              46.7 billion x 2 bytes           = 93 GB
```

It needs the memory of a dense model of about 47 billion parameters but roughly the weight arithmetic of one with 13 billion.

### Active parameters save less bandwidth than expected

A decode step must read the weights of every expert that receives at least one token. Each token picks only two of eight, but a batch of tokens between them picks almost all.

[SIMULATED] If each token picked 2 of 8 experts independently and uniformly, the expected number touched in a layer would be `8 x (1 - 0.75^B)` for `B` tokens. Expert weights in BF16 are 352 MB each.

| Decode batch | Experts touched per layer | Expert weights read per step, 32 layers |
|---|---|---|
| 1 | 2.0 | 23 GB |
| 4 | 5.5 | 62 GB |
| 16 | 7.9 | 89 GB |
| 64 | 8.0 | 90 GB |

At realistic batch sizes the step streams nearly the whole model, while each expert multiplies only a handful of tokens. Arithmetic stays low, so decode is even more memory-bound than for a dense model of the same active size. Under EP the reading is divided across GPUs, which helps as long as the load is balanced.

### Traffic and skew

[SIMULATED] Eight GPUs with one expert each, 64 decoding sequences per GPU, BF16.

```text
sent per GPU per layer   64 tokens x 2 experts x 8 KB x 7/8 remote = 0.92 MB
there and back, 32 layers                                          = 59 MB per step
balanced load            512 tokens x 2 / 8 experts                = 128 tokens per expert
hottest expert receives 220: the expert stage takes 220 / 128      = 1.7 times as long
```

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Expert parallelism | Large expert counts fit, experts stay whole | Two All-to-All exchanges per layer and skew |
| Tensor parallelism inside experts | Even load | Reductions every layer on small matrices |
| Full attention on each GPU, EP for experts | Local KV cache and more throughput | All GPUs in one failure domain |
| Replicating hot experts | Less skew | More memory, and load must be tracked |
| Larger batches | Smoother expert mix | Longer steps |

Use EP when the experts do not fit otherwise, and keep the exchanging group on the fastest links you have.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Expert stage time swings widely | Hot experts | Tokens per expert and per rank over time | Rebalance or replicate, batch more |
| Hang inside the exchange | A rank with no tokens skipped the call, or crashed | Per-rank stacks and the empty-input path | Always participate, with zero-length buffers |
| One GPU runs out of memory under some prompts | Far more tokens routed to it than planned | Largest received token count | Size for the worst case or process in chunks |
| Wrong answers only when sharded | Expert index mapped to the wrong rank or weights | Per-expert outputs against a single-device run | Test the placement map at load |
| Capacity plan badly short | Active parameters used to size memory | Total tensor bytes in the checkpoint | Size memory from all experts |

## Build it yourself

```python
import numpy as np

def rank_loads(scores: np.ndarray, k: int, expert_to_rank: np.ndarray) -> np.ndarray:
    """scores is [tokens, experts]. Returns token-expert pairs handled per rank."""
    chosen = np.argsort(-scores, axis=1)[:, :k]
    ranks = expert_to_rank[chosen.ravel()]
    return np.bincount(ranks, minlength=expert_to_rank.max() + 1)
```

1. Generate scores where a few experts are favoured, and report busiest-rank load divided by the mean.
2. Compare a round-robin placement of experts with one that packs them by observed frequency.
3. Inject a failure: shift which experts are popular halfway through, so yesterday's placement is wrong.
4. Add replication of the hottest expert and measure the memory cost against the skew removed.

## Check your understanding

1. **Why can an MoE model need much more memory than its speed suggests?** Every expert must be resident although each token uses only a few.
2. **What moves between GPUs under expert parallelism?** Token activation vectors, out to the experts and back.
3. **Why is load unpredictable?** The router's choice depends on the content of each token.
4. **Why does one hot expert slow everything?** The layer waits for the busiest rank before any token can continue.
5. **Why must a rank with no tokens still call the collective?** The other ranks block until every member of the group participates.
6. **Why can dropping overflow tokens be unsafe at serving time?** It changes what the model computes, and the change depends on what else is in the batch.

## Related topics

- [Model dimensions, parameter counts and memory requirements](../01-04-model-size-and-memory/README.md)
- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [Data parallelism and replica-based inference](../02-04-data-parallelism-replicas/README.md)
- [NCCL collectives](../02-07-nccl-collectives/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)

## Further reading

- Shazeer et al., "Outrageously Large Neural Networks: The Sparsely-Gated Mixture-of-Experts Layer", ICLR 2017.
- Lepikhin et al., "GShard: Scaling Giant Models with Conditional Computation and Automatic Sharding", ICLR 2021.
- Fedus, Zoph and Shazeer, "Switch Transformers: Scaling to Trillion Parameter Models with Simple and Efficient Sparsity", Journal of Machine Learning Research, 2022.
