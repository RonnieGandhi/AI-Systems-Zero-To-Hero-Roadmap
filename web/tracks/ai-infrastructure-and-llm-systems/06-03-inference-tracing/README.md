# Inference tracing from API request to GPU execution

> Study notes · AI Infrastructure & LLM Systems · Chapter 6: AI Infrastructure Reliability & Observability. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A slow response can come from queueing, a long prefill, another request's prefill stalling this one's decode, preemption or a throttled GPU. A request log shows the total and cannot tell these apart. Tracing has to follow one request into an engine where every forward pass is shared by many requests.

## Mental model

There are two streams of facts. **Request spans** form a tree per request: gateway, routing, queue, prefill, decode, streaming. **Engine steps** form a single sequence shared by everyone. The relationship between them is many to many, so model them separately and join them when you need an explanation.

## How it works

### Carrying context

Use W3C Trace Context at service boundaries. The `traceparent` header holds a version, a trace id, the parent span id and flags.

```text
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             version - trace id (32 hex) - parent id (16 hex) - flags
```

The easy part is HTTP. Context is usually lost at the boundaries that are not HTTP: an internal queue, the channel between the API process and the engine core, a thread pool and the broadcast to tensor-parallel workers. Put the context in the request object and in every message that carries it.

### The spans worth having

A useful request trace has spans for authentication and limits, routing, tokenisation, **queue wait**, prefill, decode and response streaming. Start the queue span when the request arrives at the engine, not when it is admitted, or queueing becomes invisible. Attach attributes: model release digest, replica, prompt, cached and generated token counts, preemption count and finish reason. Record the first token as an event on the span. OpenTelemetry has semantic conventions for generative AI which are still evolving, so pin the version you emit.

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Gateway
    participant A as API server
    participant S as Scheduler
    participant X as GPU workers
    C->>G: request
    G->>A: traceparent header
    A->>S: token ids and trace context
    S->>S: queue wait span opens
    loop each engine step
        S->>X: step 812 (many requests)
        X-->>S: tokens and device time
        S->>S: append step record
    end
    S-->>A: deltas for this request
    A-->>G: events
    G-->>C: stream
    A--)S: client gone, abort and close spans
```

### Tracing through a batch

Do not emit a span per token per request. The volume is huge and most of it is identical. Keep a compact **step log** in the engine instead, and have each request record which steps it took part in.

```python
@dataclass
class StepRecord:
    step_id: int
    duration_ms: float
    decode_requests: int
    prefill_tokens: int
    kv_used_fraction: float

def explain(participated_steps, step_log, typical_ms):
    mine = [step_log[i] for i in participated_steps]
    slow = [s for s in mine if s.duration_ms > 2 * typical_ms]
    return {"steps": len(mine), "slow": len(slow),
            "slow_with_large_prefill": sum(s.prefill_tokens > 256 for s in slow)}
```

Record participation explicitly. A preempted request is absent from steps between its first and last, and that gap is itself a finding. OpenTelemetry **span links** can relate a batch span to the request spans it served, which suits offline batches and coarse stages. Linking hundreds of requests to every decode step is too expensive.

### Reaching the GPU

The step id is the join key below the engine. Annotate each step with an NVTX range carrying the id so that a [profiler timeline](../06-02-kernel-profiling/README.md) lines up with traces. Measure device time with CUDA events, because host timestamps around an asynchronous launch measure submission. Take durations from a monotonic clock, and treat wall-clock comparisons across hosts with suspicion, since skew can make a child appear to start before its parent. In multi-GPU replicas, record per-rank timings for sampled steps to find a straggler.

### Keeping tracing off the critical path

The step loop is the most latency-sensitive code in the server. Append records to an in-memory ring buffer and let another thread serialise and export them. Bound the buffer, and when it is full drop records and count the drops, because blocking the loop to preserve telemetry would slow every active stream. Avoid anything that forces a device synchronisation, such as reading a GPU value on the host only to attach it to a span. Compare step time with tracing on and off before adding an attribute, and keep a runtime switch so you can raise the detail on one replica during an investigation.

### Sampling and content

Head sampling decides at the start and mostly keeps ordinary requests. Tail sampling in a collector can keep errors and slow traces, but all spans of a trace must reach the same collector instance. Keep the step log and aggregate [metrics](../06-04-serving-metrics/README.md) unsampled. Do not put prompts or completions in spans by default. Content capture should be an explicit, access-controlled option with its own retention, as discussed in [data governance](../07-05-data-governance/README.md).

## Worked example

[SIMULATED] A request generated 60 tokens in 1.9 s of decode, where the usual step is 20 ms.

```text
expected decode = 60 x 20 ms                         = 1,200 ms
step log join: 53 steps at 20 ms, 7 steps at 120 ms  = 1,060 + 840 = 1,900 ms
extra time                                           = 700 ms, all in 7 steps
those 7 steps each admitted a large prefill
```

The request itself did nothing unusual. The fix belongs in the scheduler, with chunked prefill or a prefill token budget, and no amount of per-request profiling would have shown it.

```mermaid
flowchart LR
    R["Slow request trace"] --> Q{"Long queue span?"}
    Q -->|"yes"| CAP["Capacity or admission"]
    Q -->|"no"| P{"Long prefill span?"}
    P -->|"yes"| PR["Long prompt or cache miss"]
    P -->|"no"| J["Join step log"]
    J --> I["Interference, preemption<br/>or slow device"]
```

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Span per engine step | Full detail in the trace viewer | Enormous volume and overhead |
| Step log joined on demand | Cheap and complete | A custom query path |
| Head sampling | Simple and predictable cost | Rare slow requests are lost |
| Tail sampling | Keeps what matters | Collector state and routing by trace id |
| Capturing content | Reproduction of bad outputs | Privacy and security obligations |

A tail rule only sees traces that were not already dropped at the head. A reasonable default is therefore to send every trace to the collector and have it keep errors, slow requests and a small random share of the rest, alongside an always-on step log with short retention.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Trace stops at the API server | Context not passed to the engine process | Messages across the boundary | Carry context in the request object |
| Total far exceeds the sum of spans | Unmeasured wait, often queueing | Gaps between spans | Open the queue span on arrival |
| Child spans start before parents | Clock skew between hosts | Host time synchronisation | Use local monotonic durations |
| Cancelled requests have no trace | Spans closed only on success | Error and abort paths | Close spans in a `finally` block |
| Tracing raises inter-token latency | Synchronous export or device syncs in the loop | Step time with tracing off | Buffer, export asynchronously and sample |
| Slow requests never appear | Head sampling dropped them | Sampling rules | Stop dropping at the head and add latency and error based tail rules |

## Build it yourself

Build a fake engine in two processes: an API that accepts requests and a step loop that batches them.

1. Emit request spans and a step log as JSON lines, joined by step id.
2. Inject failures: a very long prompt, a forced preemption, a dropped context field and a simulated slow worker.
3. Write `explain` so it classifies each slow request without you reading the raw data, and measure the overhead of tracing on step time.

## Check your understanding

1. **Why can a trace tree not represent batching well?** One step serves many requests and one request spans many steps, which is not a tree.
2. **Where is trace context most often lost?** At in-process queues and inter-process channels that have no headers.
3. **Why record participating steps instead of just the first and last?** Preemption leaves gaps that would otherwise be attributed wrongly.
4. **Why is tail sampling harder to operate?** It buffers spans and needs a whole trace at one decision point.
5. **Why not use host timestamps for kernel time?** Launches are asynchronous, so they capture submission rather than execution.

## Related topics

- [Token-, request-, queue- and model-level metrics](../06-04-serving-metrics/README.md)
- [Kernel profiling and compute or memory bottleneck analysis](../06-02-kernel-profiling/README.md)
- [Anatomy of an inference engine and request execution lifecycle](../03-01-inference-engine-anatomy/README.md)
- [Streaming responses, cancellation and client disconnect handling](../05-06-streaming-and-cancellation/README.md)
- [Agent and LLM observability: traces, spans and execution timelines](../../applied-ai-and-agent-engineering/07-01-agent-observability/README.md)

## Further reading

- W3C Recommendation, "Trace Context".
- OpenTelemetry documentation on tracing, span links and tail sampling in the Collector.
- Sigelman et al., "Dapper, a Large-Scale Distributed Systems Tracing Infrastructure", Google technical report, 2010.
