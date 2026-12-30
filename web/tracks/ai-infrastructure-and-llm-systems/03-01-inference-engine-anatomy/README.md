# Anatomy of an inference engine and request execution lifecycle

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A serving process can hold an expensive GPU while doing nothing with it, because the CPU is still tokenising, choosing the next batch or turning token ids back into text. It can also leak memory every time a client hangs up. Both problems come from the same source: a request passes through several components that each own a piece of its state.

## Mental model

An inference engine is a loop with a queue in front of it and an output stream behind it. The loop repeatedly answers four questions: which sequences run now, where their KV cache lives, what the model computes for them, and which token each one gets.

Keep two kinds of work apart. **Per-request work** (parsing, templating, tokenising, detokenising, streaming) grows with traffic and runs on the CPU. **Per-step work** (scheduling, the forward pass, sampling) repeats for every token and sets the pace of every active stream. Anything slow on the per-step path delays everyone at once.

## How it works

### Components and process boundaries

```mermaid
flowchart LR
    C["Client"]
    subgraph fe["API process (handles untrusted input)"]
        V["Validate limits and<br/>apply chat template"]
        T["Tokenise"]
        D["Detokenise and<br/>match stop strings"]
    end
    subgraph core["Engine core process"]
        Q["Waiting queue"]
        S["Scheduler"]
        K["KV cache manager"]
    end
    subgraph gpu["One worker per GPU"]
        M["Model runner<br/>(build tensors)"]
        F["Forward pass"]
        P["Sampler"]
    end
    C -->|"prompt and params"| V
    V --> T
    T -->|"token ids"| Q
    Q --> S
    S <-->|"allocate, free"| K
    S -->|"step plan"| M
    M --> F
    F --> P
    P -->|"new token ids"| S
    S -->|"outputs"| D
    D -->|"text chunks"| C
    D -.->|"abort on disconnect<br/>or stop string"| Q
```

Many engines split the API process from the engine core and connect them with inter-process queues. Tokenising a very long prompt takes real CPU time, and doing it inside the step loop would stall every running stream.

The **scheduler** owns request state and decides membership for each step. The **KV cache manager** owns a pool of fixed-size blocks and a table per sequence that maps positions to blocks. It is covered in [PagedAttention](../03-04-paged-attention/README.md). The **model runner** turns the step plan into tensors. The **workers** execute the model. With tensor parallelism all workers in a group run the same step in lockstep, so one slow or hung rank stops the whole group.

### What a request looks like inside the engine

```python
@dataclass
class Request:
    request_id: str
    prompt_ids: list[int]
    output_ids: list[int]
    sampling: SamplingParams   # temperature, top_p, max_tokens, stop, seed
    block_ids: list[int]       # KV blocks this sequence holds, in position order
    computed_len: int          # positions whose KV entries are already written
    state: str                 # WAITING, RUNNING, PREEMPTED, FINISHED, ABORTED
    arrival_time: float
```

`computed_len` is the key field. The difference between `len(prompt_ids) + len(output_ids)` and `computed_len` is the work still pending. A new request has the whole prompt pending, which makes it a prefill. A generating request has one token pending, which makes it a decode step. A preempted request that lost its cache is pending from zero again, with its generated tokens now part of the prompt. Many engines use this single rule instead of separate prefill and decode code paths.

### Lifecycle

```mermaid
stateDiagram-v2
    state "Waiting for KV blocks" as waiting
    state "Running prefill" as prefill
    state "Running decode" as decode
    state "Preempted" as preempted
    state "Finished" as finished
    state "Aborted" as aborted
    [*] --> waiting
    waiting --> prefill : admitted
    prefill --> decode : first token sampled
    prefill --> finished : first token ends it
    decode --> decode : next token
    prefill --> preempted : blocks exhausted
    decode --> preempted : blocks exhausted
    preempted --> waiting : requeued
    decode --> finished : stop or max length
    waiting --> aborted : timeout or cancel
    prefill --> aborted : cancel or error
    decode --> aborted : cancel or error
    finished --> [*]
    aborted --> [*]
```

Every exit from a running state must release blocks. Finished and aborted share that cleanup, and most leaks come from an error path that skips it.

### One iteration

1. Drain the inbound queue: new requests, and abort messages for existing ones.
2. Choose the step. Allocate blocks for the positions each chosen sequence is about to write.
3. Build inputs. Instead of padding to a rectangle, many engines concatenate the pending tokens of all sequences into one long tensor, with arrays giving each token its position and each sequence its boundaries.
4. Run the forward pass. Only the last position of each sequence needs logits for sampling.
5. Apply logit processors (penalties, grammar masks) and sample one token per sequence.
6. Append tokens, check stop conditions, free finished sequences and emit outputs.

Kernel compilation and graph capture complicate step 3. Engines that capture execution graphs usually do so for a fixed set of batch sizes and pad up to the next captured size. A batch just above a captured size then pays for slots that carry no work.

### Overlapping CPU and GPU work

A naive loop alternates: the CPU plans, the GPU runs, the CPU processes results. The GPU idles during both CPU phases. Many engines overlap them by planning step `n + 1` while the GPU is still running step `n`, using a placeholder for the token that step `n` will produce.

The cost is that stop detection lags by one step. A sequence that has just emitted its stop token is already in the next batch, so the engine computes one extra token and discards it. It also delays the release of a finished sequence's blocks, which the block allocator must allow for.

### Startup

Before serving, the engine loads weights, then decides how much memory is left for KV blocks. A common approach is to run a dummy forward pass at the largest configured batch shape, record the peak activation memory and give the remainder to the block pool. vLLM exposes the overall fraction as `gpu_memory_utilization`. If production traffic needs more temporary memory than the warm-up did, by more than any headroom left unallocated, the process fails with an out-of-memory error long after it passed its health check.

### Detokenisation is stateful

A single character can span several tokens, so decoding token by token can emit invalid UTF-8. The detokeniser holds back text until it forms complete characters. Stop strings can also straddle token boundaries, which forces it to hold back any suffix that might be the start of a stop string.

## Worked example

[SIMULATED] Assume a GPU step takes 20 ms and the CPU work per step (planning, processing outputs, building tensors) takes 4 ms.

```text
serial loop:      step time = 20 + 4 = 24 ms
                  GPU busy  = 20 / 24 = 83%
overlapped loop:  step time = max(20, 4) = 20 ms
                  GPU busy  = close to 100%
per-stream gain:  24 / 20 = 1.2 times more tokens per second
```

Now assume the model is small and the GPU step takes 5 ms with the same CPU work. The serial loop is 9 ms per step and the GPU is busy 56% of the time. Small models and large batches make CPU overhead matter more, because CPU cost grows with the number of sequences while the GPU step may not grow as fast.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Separate API and engine processes | Parsing and tokenising cannot stall the step loop | Serialisation cost and more failure states to supervise |
| Overlapped scheduling | Higher GPU utilisation | Wasted extra token per finished sequence and harder bookkeeping |
| Captured graphs at fixed batch sizes | Lower per-step launch overhead | Padding waste, longer startup and more memory |
| Large warm-up shape | Fewer surprise memory failures | Fewer KV blocks for normal traffic |
| Grammar-constrained output | Parseable results | Extra CPU work on the per-step path |

Decide by finding which side is busy. If the GPU is idle between steps, work on the CPU path. If the GPU is saturated, engine plumbing is not your problem and batching, memory and model choices are.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Low GPU utilisation with a full queue | CPU bound step loop | Gaps between kernel launches in a profiler timeline | Overlap scheduling, move tokenisation out, give the engine dedicated cores |
| Free KV blocks never return to the baseline when idle | An abort or error path skips the free | Held blocks against active request ids | One release function for all exits, plus an idle-time invariant check |
| All streams freeze and nothing errors | One rank hung inside a collective | Per-rank stack dumps and last completed step | Step-level watchdog, restart the whole worker group |
| Out of memory after hours of running | Activation peak exceeds what warm-up measured | Shape of the failing batch against the warm-up shape | Lower the memory fraction or cap input size and batch |
| Garbled or truncated characters | Detokeniser emits partial multi-byte sequences | Raw token ids against streamed bytes | Incremental detokenisation with hold-back |
| Health check passes but requests time out | Health endpoint served by the API process while the core loop is stuck | Age of the last completed engine step | Make readiness depend on step progress |

## Build it yourself

Write a toy engine in plain Python. A "model" is a function that sleeps for a time proportional to the number of pending tokens and returns fake token ids.

1. Run the API side and the engine loop as separate processes joined by two queues.
2. Implement the request states above and a block pool with a free list.
3. Inject failures: make some clients disconnect mid-stream, make the fake model raise on one specific request, and add artificial CPU time inside the step loop.
4. Measure idle time between model calls, blocks held after all clients leave, and whether one poisoned request takes down its neighbours.

## Check your understanding

1. **Why is tokenisation usually kept out of the engine loop?** It is CPU work whose cost grows with prompt length, and running it inside the loop delays the next step for every active sequence.
2. **What makes a preempted request different from a new one?** If its cache was dropped, its generated tokens must be prefilled along with the prompt. It keeps its arrival time and output so the client sees one continuous stream.
3. **Why does overlapped scheduling compute a wasted token?** The next step is planned before the current step's result is known, so a finished sequence is still included once.
4. **Why can one worker stall a whole tensor-parallel group?** Each layer needs a collective across all ranks, which cannot complete until every rank arrives.
5. **What should a readiness probe prove?** That the step loop is still making progress, not only that the HTTP server answers.
6. **Why can an engine run out of memory after starting successfully?** KV blocks were sized from the warm-up's peak temporary memory, and a later batch needed more than that peak plus any headroom left.

## Related topics

- [Prefill and decode: compute, memory and latency characteristics](../03-02-prefill-and-decode/README.md)
- [Dynamic and continuous batching](../03-03-continuous-batching/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../03-05-kv-cache-lifecycle/README.md)
- [Serving runtimes: vLLM, SGLang, TensorRT-LLM and Triton](../05-02-serving-runtimes/README.md)
- [Streaming responses, cancellation and client disconnect handling](../05-06-streaming-and-cancellation/README.md)
- [Inference tracing from API request to GPU execution](../06-03-inference-tracing/README.md)

## Further reading

- Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention", SOSP 2023.
- Zheng et al., "SGLang: Efficient Execution of Structured Language Model Programs", NeurIPS 2024.
- vLLM project documentation, architecture overview.
