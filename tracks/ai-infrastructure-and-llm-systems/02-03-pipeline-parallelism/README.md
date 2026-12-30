# Pipeline parallelism: layer partitioning and microbatch scheduling

> Study notes · AI Infrastructure & LLM Systems · Chapter 2: Distributed LLM Inference. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Putting different layers on different GPUs sends very little data between devices and tolerates slower links. The catch is that each token must still visit every GPU in order. With only one batch in flight, a four-stage pipeline keeps three GPUs idle at any moment.

## Mental model

Pipeline parallelism (PP) is an assembly line. Each station, or stage, holds a contiguous group of layers. One item takes the sum of all station times to get through. A full line finishes items at the pace of its slowest station.

Three invariants:

1. **A sequence cannot start its next token until the current one leaves the last stage.** Generation is autoregressive.
2. **Keeping the line busy needs at least as many independent units of work as stages.**
3. **Each stage holds only its own layers' weights and KV cache.**

## How it works

### Partitioning

Divide the layers into contiguous groups. The first stage also owns the embedding, and the last owns the final normalisation and output head. Balance by measured time and memory rather than layer count alone, because mixture-of-experts layers, the output head and uneven devices can skew a stage.

Each boundary passes hidden states of shape `[tokens, hidden]`. The last stage returns sampled token ids to the scheduler, which feeds them back to stage 0.

```mermaid
flowchart LR
    SCH["Scheduler<br/>(forms microbatches)"] -->|"token ids"| S0["Stage 0<br/>embedding and first layers"]
    S0 -->|"hidden states"| S1["Stage 1<br/>middle layers"]
    S1 -->|"hidden states"| S2["Stage 2<br/>middle layers"]
    S2 -->|"hidden states"| S3["Stage 3<br/>last layers and head"]
    S3 -->|"sampled ids"| SCH
    S1 -.->|"stage lost"| X["Tear down and restart<br/>the whole pipeline"]
    X -.-> SCH
```

### Microbatches

One sequence cannot occupy two stages at once, but different sequences can. The scheduler splits running work into several **microbatches**, each a set of distinct sequences, and keeps one in each stage.

```text
slot:      1    2    3    4    5    6    7    8
stage 0:  [A]  [B]  [C]  [D]  [A]  [B]  [C]  [D]
stage 1:       [A]  [B]  [C]  [D]  [A]  [B]  [C]
stage 2:            [A]  [B]  [C]  [D]  [A]  [B]
stage 3:                 [A]  [B]  [C]  [D]  [A]
```

Microbatch A returns to stage 0 in slot 5, after it has left stage 3. Once the line is full, one microbatch completes every slot.

### Bubbles and prefill

A **bubble** is stage idle time. It appears when there are too few microbatches, when stages are unbalanced, or when one microbatch is much heavier than the others. A long prompt prefilled in one go makes its slot long at every stage in turn, and the microbatches behind it wait. Chunked prefill with a token budget per step keeps slots similar in size, which is one of the problems Sarathi-Serve addresses.

### First token, sampling and memory per stage

A new prompt is prefilled stage by stage, so its time to first token is at least the sum of the prefill times on every stage plus the transfers between them. The last stage holds the logits, samples the token and sends the id back, either through the scheduler or directly to stage 0.

Admission has to check every stage. A sequence needs cache blocks on all of them for its whole life, so the stage with the fewest free blocks sets how many sequences can run. Stages carrying the embedding or output head have less room for cache unless their layer count is reduced to compensate.

### Communication

Stages use point-to-point sends and receives. Overlapping the send with the next stage computation hides much of the cost, but it needs care: blocking sends and receives issued in a circular order deadlock. Cancellation must also travel the whole line, or later stages keep cache blocks for sequences that no longer exist.

## Worked example

[SIMULATED] Four stages, 5 ms of compute per stage per microbatch, 0.1 ms per transfer including the return to stage 0, and 32 sequences per microbatch. With `K` microbatches in flight:

```text
round trip R   = 4 x 5 + 4 x 0.1                   = 20.4 ms
throughput     = 32 x min(K / R, 1 / slowest stage)
inter-token    = max(R, K x slowest stage)
```

| Microbatches | Tokens per second | Inter-token latency |
|---|---|---|
| 1 | about 1,570 | 20.4 ms |
| 2 | about 3,140 | 20.4 ms |
| 4 | about 6,270 | 20.4 ms |
| 8 | 6,400 | 40 ms |

Going past the stage count buys almost nothing and doubles latency, because work queues in front of stage 0. Now keep the same 20 ms of total compute but make one stage take 8 ms and the others 4 ms. The ceiling falls from 6,400 to `32 / 8 ms` = 4,000 tokens per second.

[SIMULATED] Memory per stage matters as much as time. Split the large reference model (141 GB of BF16 weights, 80 layers, 320 KiB of cache per token) into four stages of 20 layers. Each stage holds about 34 GB of layer weights and 80 KiB of cache per token. The embedding adds about 2 GB to stage 0 and the output head about 2 GB to stage 3, which on an 80 GB GPU is cache for roughly 25,000 fewer tokens on those two stages. Because admission follows the fullest stage, that shortfall limits the whole pipeline.

Each boundary in a decode step carries `32 x 8,192 x 2` = 0.5 MB per microbatch, once. Tensor parallelism for the same model would perform 160 reductions of that size.

## Trade-offs

| Property | Pipeline parallel | Tensor parallel |
|---|---|---|
| Data exchanged | One activation per boundary per step | Two reductions per layer |
| Network requirement | Tolerates slower links | Needs fast, low-latency links |
| Single-token latency | No speed-up | Can improve |
| Concurrency needed | At least one microbatch per stage | None |
| Cache placement | By layer | By head |

Choose PP when the model must span nodes over a network too slow for per-layer collectives, and traffic is high enough to fill the line. At low concurrency, a smaller engine or more tensor parallelism usually serves users better. PP and TP are often combined, with TP inside each stage.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Low throughput with mostly idle GPUs | Too few microbatches or too little traffic | Busy fraction per stage over time | More in-flight work, fewer stages or replicas |
| One GPU saturated, others waiting | Unbalanced partition | Compute time per stage | Move layers between stages |
| Latency spikes when long prompts arrive | Heavy prefill slot stalls the line | Step time against prompt length | Chunk prefill with a token budget |
| Pipeline hangs | Lost stage or send and receive ordering | Stacks on every stage | Non-blocking transfers, timeouts, full restart |
| One stage runs out of memory first | Uneven cache or weight share | Per-stage memory | Rebalance by memory as well as time |
| Cache blocks leak over time | Cancellation not propagated | Block counts per stage | Send aborts through every stage |

## Build it yourself

Simulate the line before building one.

```python
def simulate(stage_ms, microbatches, steps, transfer_ms=0.1):
    free_at = [0.0] * len(stage_ms)    # when each stage is next idle
    ready_at = [0.0] * microbatches    # when each may start its next token
    for _ in range(steps):
        for m in range(microbatches):
            t = ready_at[m]
            for i, cost in enumerate(stage_ms):
                free_at[i] = max(t, free_at[i]) + cost
                t = free_at[i] + transfer_ms
            ready_at[m] = t
    return max(ready_at)
```

1. Reproduce the table above and plot throughput against latency.
2. Record busy time per stage and visualise the bubbles.
3. Inject a failure: slow one stage, then give one microbatch a prefill ten times heavier. Measure the effect on every other sequence.
4. Split that prefill into chunks and compare.

## Check your understanding

1. **Why can a single sequence not use all stages at once?** Its next token depends on the output of the last stage for the current one.
2. **What sets throughput when the pipeline is full?** The slowest stage.
3. **Why do extra microbatches beyond the stage count raise latency?** They wait in a queue, lengthening the cycle for every sequence.
4. **Why does PP tolerate slower links than TP?** It transfers once per boundary rather than twice per layer.
5. **Where does a sequence's KV cache live?** Spread across stages, each holding the entries for its own layers.
6. **Why do long prefills create bubbles?** They make one slot far longer than the others, so the stages behind it sit idle.

## Related topics

- [Single-GPU and multi-GPU inference architectures](../02-01-single-vs-multi-gpu-inference/README.md)
- [Tensor parallelism: sharding weights and coordinating layer execution](../02-02-tensor-parallelism/README.md)
- [GPU interconnects: PCIe, NVLink, InfiniBand and RDMA](../02-08-gpu-interconnects/README.md)
- [Prefill and decode: compute, memory and latency characteristics](../03-02-prefill-and-decode/README.md)
- [Dynamic and continuous batching](../03-03-continuous-batching/README.md)

## Further reading

- Huang et al., "GPipe: Efficient Training of Giant Neural Networks using Pipeline Parallelism", NeurIPS 2019.
- Narayanan et al., "PipeDream: Generalized Pipeline Parallelism for DNN Training", SOSP 2019.
- Agrawal et al., "Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve", OSDI 2024.
