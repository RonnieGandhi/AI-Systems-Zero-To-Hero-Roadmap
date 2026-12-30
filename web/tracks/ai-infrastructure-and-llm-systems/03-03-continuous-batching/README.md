# Dynamic and continuous batching

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An autoregressive model produces one token per sequence per forward pass, and sequences finish at different times. If the server only changes the batch between whole requests, finished sequences keep occupying slots and new requests wait behind the slowest one. Continuous batching removes that constraint by rescheduling at every model iteration.

## Mental model

Think of the engine as a bus that stops after every decode step. At each stop, passengers who have reached a stop token or `max_tokens` get off, and waiting requests board if there is room. Room is not a count of seats. It is mostly free KV cache memory, plus a cap on how many tokens one step may process.

Three invariants explain most of the behaviour you will observe:

1. **The batch is defined per iteration, not per request.** Membership can change between any two forward passes.
2. **A running sequence owns KV memory until it finishes or is preempted.** Admission is therefore a memory decision first and a throughput decision second.
3. **Everything in one iteration finishes together.** If one item in a step is expensive, every other sequence in that step waits for it.

## How it works

### Why static batching wastes work

A static batch pads prompts to a common length, runs until the last sequence is done and only then accepts new work. This has two costs. Slots belonging to finished sequences still run through the model, and the queue cannot drain until the longest output completes.

Dynamic batching groups requests that arrive within a short time window. It handles arrival well for fixed-cost models such as classifiers, but it still treats a batch as one unit. For generation, where output length is unknown and varies widely, that is the wrong granularity.

### The scheduler loop

Iteration-level scheduling, described for Transformer generation in the Orca paper, asks the same questions after every forward pass. Which sequences finished? Which waiting requests fit now? Is there still memory for everyone who is running?

```mermaid
flowchart TB
    subgraph client["Client side (untrusted)"]
        C["Client stream"]
    end
    subgraph engine["Serving engine"]
        W["Waiting queue<br/>(bounded)"]
        A{"Free KV blocks and<br/>token budget left?"}
        R["Running set"]
        F["Forward pass:<br/>decode steps plus prefill chunks"]
        S{"Stop token or<br/>max_tokens?"}
        P["Preempted:<br/>swap out or recompute"]
    end
    C -->|"request"| W
    W --> A
    A -->|"yes"| R
    A -->|"no, keep waiting"| W
    R --> F
    F --> S
    S -->|"no, next iteration"| R
    S -->|"yes, free blocks"| A
    F -->|"stream token"| C
    R -->|"out of KV blocks"| P
    P -->|"re-admit later"| W
    C -.->|"disconnect cancels and frees blocks"| R
```

A simplified version of the loop looks like this:

```python
while engine.has_work():
    finished = [seq for seq in running if seq.is_done() or seq.cancelled]
    for seq in finished:
        kv.free(seq)
        running.remove(seq)

    while waiting and kv.can_admit(waiting[0]) and budget.allows(waiting[0]):
        running.append(waiting.popleft())

    while not kv.can_grow(running):
        victim = running.pop()
        kv.free(victim)
        waiting.appendleft(victim)

    step = build_iteration(running, token_budget)
    emit(model.forward(step))
```

The order matters. Freeing finished sequences first makes their memory available to admissions in the same iteration.

### Mixing prefill and decode

Prefill processes all prompt tokens at once and is usually limited by compute. A decode step processes one token per sequence and is usually limited by memory bandwidth, because each step reads all model weights to produce very little output per sequence. Putting a long prefill into the same iteration as many decodes makes that iteration slow, which users see as a stall in every active stream.

Chunked prefill, used by Sarathi-Serve and DeepSpeed-FastGen, splits a long prompt into pieces and fills each iteration up to a token budget. Decode tokens go in first and prefill takes what is left. The long prompt needs a few more iterations before it starts generating, and every other stream keeps a steady rhythm.

```text
[SIMULATED] token budget per iteration = 512 (a tunable, not a recommendation)
prefill chunk = budget - sequences already decoding

iteration 1: [decode x 60][prefill of request Z: 452 tokens]
iteration 2: [decode x 60][prefill of request Z: 452 tokens]
iteration 3: [decode x 61]  Z now decodes with everyone else
```

### Preemption

Admission is often optimistic because output lengths are unknown. When running sequences grow and no free KV block remains, the scheduler must take memory back from someone. It either copies that sequence's cache to host memory and restores it later, or drops the cache and recomputes it from the prompt plus the generated tokens. Recomputing costs GPU time, while swapping costs transfer bandwidth and host memory. The KV cache lifecycle notes cover eviction and offloading in detail.

## Worked example

### Slot utilisation, static against continuous

[SIMULATED] Four slots, one token per step, prefill ignored. Four requests need 10, 10, 10 and 100 output tokens.

```text
static:      the batch runs max(10, 10, 10, 100) = 100 steps
             slot-steps spent = 4 x 100 = 400
             useful tokens    = 10 + 10 + 10 + 100 = 130
             utilisation      = 130 / 400 = 32.5%
             a fifth request waits 100 steps

continuous:  three slots free up after step 10
             a fifth request is admitted at step 11
             no slot-steps are spent on finished sequences
```

The gap shrinks when output lengths are similar and grows with the spread between them.

### How many sequences fit

[SIMULATED] Assume 32 layers, 8 key-value heads, head dimension 128, 16-bit cache entries and 20 GiB reserved for KV cache.

```text
KV bytes per token = 2 (K and V) x layers x kv_heads x head_dim x bytes
                   = 2 x 32 x 8 x 128 x 2 = 131,072 bytes = 128 KiB
tokens that fit    = 20 GiB / 128 KiB = 163,840 tokens
sequences          = 163,840 / 2,048 tokens of context each = 80
```

If each request instead reserved room for 8,192 tokens up front, the same memory would admit only 20. Allocating memory in small blocks as sequences grow is what recovers that difference.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Larger maximum batch | Higher total throughput | Slower iterations, so higher inter-token latency per stream |
| Prefill first | Lower time to first token for new requests | Stalls for running streams |
| Decode first | Smooth streaming | New requests wait longer to start |
| Small prefill chunks | Tighter inter-token latency | More iterations per prompt and repeated KV reads |
| Optimistic admission | Better memory utilisation | Preemption under bursts |
| Reserve for `max_tokens` | No preemption | Far fewer concurrent sequences |

Choose from the latency target backwards. An interactive chat product usually fixes an inter-token latency ceiling and then pushes batch size up until it is reached. An offline job has no such ceiling and can favour throughput.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Periodic stalls in all streams | Long prompts prefilled in one iteration | Iteration time against prompt length of admitted requests | Chunk prefill and cap prefill tokens per iteration |
| Throughput falls while latency climbs | Preemption thrash | Preemption count and free KV blocks | Lower the running limit, cap `max_tokens`, keep headroom |
| Time to first token grows without bound | Unbounded waiting queue with arrivals above service rate | Queue depth and time spent queued | Bound the queue and reject early with a retry hint |
| GPU busy with nobody listening | Disconnects never reach the scheduler | Running sequences whose client stream is closed | Propagate cancellation and free blocks on abort |
| One tenant slows everyone | A few very large contexts hold most KV memory | Blocks held per tenant | Per-tenant token budgets or separate pools |

## Build it yourself

Write a scheduler simulator before touching a GPU. Model arrivals, prompt and output lengths, a KV block budget and a cost function for one iteration.

1. Implement static batching and record slot utilisation and queue time.
2. Switch to iteration-level scheduling and replay the same trace.
3. Inject a failure by sending a burst of prompts ten times longer than normal, then watch inter-token latency for the streams already running.
4. Add a prefill token budget and compare again.

Fix the random seed so runs are comparable, and report distributions rather than averages. Everything the simulator prints is simulated and says nothing precise about real hardware.

## Check your understanding

1. **Why can one long prompt hurt requests that are already streaming?** All items in an iteration finish together, so a slow prefill delays every decode token in that step.
2. **What usually limits batch size?** Free KV cache memory and the per-iteration token budget, rather than a fixed slot count.
3. **Why does batching decode steps raise throughput so much?** The weights are read once per step whatever the batch size, so that cost is shared across more tokens.
4. **When is recomputing better than swapping on preemption?** When prefilling the sequence again is cheaper than moving its cache to host memory and back.
5. **What does continuous batching not solve?** It does not reduce wasted KV memory, stop a long prefill from stalling other streams or bound the queue. Those need paged allocation, prefill scheduling and admission control.

## Related topics

- [Prefill and decode: compute, memory and latency characteristics](../03-02-prefill-and-decode/README.md)
- [PagedAttention and block-based KV cache allocation](../03-04-paged-attention/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../03-05-kv-cache-lifecycle/README.md)
- [Throughput and latency: TTFT, inter-token latency and tokens/sec](../03-09-ttft-itl-throughput/README.md)
- [Admission control, queueing and backpressure](../03-10-admission-control-backpressure/README.md)

## Further reading

- Yu et al., "Orca: A Distributed Serving System for Transformer-Based Generative Models", OSDI 2022.
- Agrawal et al., "Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve", OSDI 2024.
- Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention", SOSP 2023.
