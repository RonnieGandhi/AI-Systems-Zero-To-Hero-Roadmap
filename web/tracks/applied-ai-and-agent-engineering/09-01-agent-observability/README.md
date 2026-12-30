# Tracing one run end to end across model calls, tools and agents

> Study notes · Applied AI & Agent Engineering · Chapter 9: Operating in Production. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A run that made twelve model calls and nine tool calls and then gave a wrong answer looks the same in request logs as a run that did everything right. Both end in a success status. To tell a retrieval miss from a model mistake, or a harmless retry from one that sent an email twice, you need a causal record of what went into each decision, what came out and what it cost. The invariant is that every action and every billed token can be attributed to one step of one run.

## Mental model

A trace is a tree, not a log. Each node is a span: an operation with a start, an end, a parent, a status and attributes. The tree records causality, which a list of timestamped lines cannot do once tool calls run in parallel or a run resumes on another machine.

Three invariants make the tree useful:

1. **Every span has a parent, except the root.** An orphan span means context was not propagated or the parent was never exported, and it usually hides the interesting part of a failure.
2. **Inputs, outputs, timing and cost live on the span that caused them.** Aggregating them afterwards is easy. Reconstructing them from unrelated logs is not.
3. **Context crosses every boundary.** Threads, queues, HTTP calls, process restarts and human approvals must all carry the trace identity forward.

Keep four signals separate. Traces explain one run. Metrics describe the population. Content (prompts, completions and tool payloads) is sensitive and large. Evaluation scores are judgements attached to a trace later, sometimes days later.

## How it works

### The span model

A workable set of span kinds for agents is run, step, model call, retrieval, tool call, policy decision, approval wait, checkpoint write and subagent run. Everything else can be an event on one of these.

```json
{
  "trace_id": "7f3a9c2e51b84d0fa6c1e09b2d4477aa",
  "span_id": "b41d90c2a7e1f5d3",
  "parent_span_id": "0c6e2f91aa84b1d7",
  "kind": "tool_call",
  "name": "ticket.update",
  "status": "error",
  "error_class": "timeout",
  "attempt": 1,
  "operation_id": "run-481:step-6:call-2",
  "agent_version": "support-triage@2026-12-18",
  "prompt_version": "triage-system@14",
  "input_ref": "blob://payloads/sha256-9d1c"
}
```

Two fields deserve attention. `operation_id` names the logical action and stays the same across retries, while each attempt gets its own span. `input_ref` points at the payload instead of embedding it, so the trace can be kept longer and shared more widely than the content.

For model calls, record the requested and returned model identifiers, sampling settings, input, output and cached input token counts, finish reason, the prompt template version and the set of tool schemas that was exposed. OpenTelemetry publishes semantic conventions for generative AI, including attributes such as `gen_ai.request.model` and `gen_ai.usage.input_tokens`. Those conventions are still evolving, so pin the version you emit and map your own fields to it in one place.

### Carrying context across boundaries

```mermaid
flowchart TB
    R["run (root span)"]
    R --> S1["step 1"]
    R --> S2["step 2"]
    R --> W["approval wait (persisted)"]
    R --> S3["step 3 (resumed on another worker)"]
    S1 --> M1["model call"]
    S1 --> RT["retrieval"]
    S2 --> M2["model call"]
    S2 --> A1["tool attempt 1 (timeout)"]
    S2 --> A2["tool attempt 2 (ok)"]
    S3 --> P["policy decision"]
    S3 --> T["tool call"]
```

- **In process**, use the language's context mechanism and check that it survives thread pools and callback schedulers, which is where it usually gets lost.
- **Over HTTP**, send the W3C `traceparent` header to tools and internal services, so their spans nest under yours.
- **Through queues**, put the context in message headers. When one consumer handles messages from many producers, use span links instead of forcing a single parent.
- **Across restarts**, store the trace ID and parent span ID in the checkpoint. The resumed worker continues the same trace.
- **Across long waits**, do not keep a span open in process memory for a day. Record an event when the run parks and emit the completed wait span when it resumes.

### Content capture, redaction and access

Treat metadata as always on and content as a policy decision. Redact secrets and personal data before spans leave the process or at a collector you control, never only in the query interface. Give the content store shorter retention, narrower access and an audit trail of who read what. Record a hash of each payload in the trace, so that you can check whether a copy recovered from another system matches what the model saw. The hash cannot recover an expired payload.

Store the ingredients as well as the rendered prompt: template version, variable values and the identifiers and versions of retrieved chunks. That is what lets you answer whether the model was wrong or was given the wrong information. See [context assembly](../06-01-context-assembly/README.md).

### Sampling

Head sampling decides at the start, before you know whether the run failed. For agents that spends the budget on successful runs. Tail sampling decides after the run, so it can keep every error, policy denial, budget overrun and slow run, plus a small random share of the rest. A user rating that arrives after the decision cannot bring back a dropped trace. Tail samplers buffer spans for a decision window, so very long runs need either a keep flag that the runtime sets before the window closes or a decision per segment.

Never derive totals from sampled traces. Emit token, cost, error and termination-reason counters for every run as metrics.

### The telemetry pipeline

```mermaid
flowchart LR
    subgraph rt["Agent runtime"]
        I["Instrumented harness"]
    end
    subgraph pipe["Telemetry pipeline"]
        C["Collector<br/>(redact, sample)"]
        T["Trace store"]
    end
    I -->|"spans, async batches"| C
    I -->|"payloads, redacted in process"| P["Content store<br/>(restricted, short retention)"]
    I -->|"counters, unsampled"| M["Metrics store"]
    C --> T
    I -.->|"collector down, drop and count"| D["Dropped-span counter"]
    T --> E["Debugging and evaluation"]
    P --> E
```

Export asynchronously in batches. If the telemetry backend is down, the agent should drop spans and count the drops rather than block. Audit records are the exception because they have durability requirements of their own, covered in [safety boundaries, approval gates and auditability](../08-06-tool-security-policy/README.md).

### Reading a timeline

Wall time is not the sum of span durations. Parallel children overlap, so find the critical path: the chain of spans where shortening any one shortens the run. For each span also compute self time, which is its duration minus the time covered by its children. Large self time on a step span means your own code, serialisation or an uninstrumented call is slow. Time inside the model call splits further into queueing, prefill and decode, which the serving side owns. See [inference tracing from API request to GPU execution](../../ai-infrastructure-and-llm-systems/06-03-inference-tracing/README.md).

## Worked example

### One run on a timeline

[SIMULATED] Assumed durations for a sequential run with one tool timeout.

```text
offset    duration  span
 0.0s      1.8s     model call (choose tool)
 1.8s      0.6s     search tool
 2.4s      2.4s     model call (choose ticket)
 4.8s      5.0s     ticket.get attempt 1 (timeout)
 9.8s      0.4s     backoff
10.2s      0.7s     ticket.get attempt 2 (ok)
10.9s      3.1s     model call (answer)
14.0s               run ends
```

Model calls take 7.3 of 14.0 seconds. The failed attempt and backoff take 5.4, which is more than any single model call. Shortening the prompt would not move this run much. A tighter tool timeout would.

### How much data this produces

[SIMULATED] Assume 200,000 runs per day, 20 spans per run at 1 KB of metadata each, and 6 model calls per run with 30 KB of content each.

```text
metadata per day = 200,000 x 20 x 1 KB  = 4 GB
content per day  = 200,000 x 6 x 30 KB  = 36 GB

keep content for all failures (assume 5% of runs) plus 10% of the rest:
share kept       = 0.05 + 0.95 x 0.10   = 14.5%
content per day  = 36 GB x 0.145        = 5.2 GB
```

Unsampled content is nine times the metadata here, which is why the two deserve separate stores and retention rules.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Capture full content | Close reproduction of failures | Privacy exposure, storage and access control work |
| Hashes and references only | Safer, cheaper traces | Debugging depends on other systems still holding the data |
| Head sampling | Simple and cheap | Most failed runs are lost |
| Tail sampling | Keeps the runs you care about | A stateful collector, buffering and a decision window |
| Auto-instrumentation | Fast coverage of model and HTTP calls | No notion of steps, policy or business outcome |
| Explicit harness spans | Semantics you can query | Code to write and keep in step with the loop |

Start with explicit spans in the harness, because it is the only layer that knows what a step, a budget and a termination reason are. Add library instrumentation underneath it.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Traces end mid-run or split into fragments | Context lost at a queue, thread pool or restart | Spans with missing parents, grouped by service | Inject and extract context explicitly, persist it in checkpoints |
| Token totals disagree with the invoice | Retries, summarisation or judge calls are not instrumented | Provider usage against the sum of model spans per day | Route every model call through one client wrapper |
| The failing run has no trace | Head sampling, or buffered spans lost when the process was killed | Sampling decision and exporter shutdown path | Tail sample, flush on shutdown, log the trace ID in errors |
| Personal data appears in the trace store | Redaction applied too late or only to prompts | Tool arguments, tool results and error messages | Redact at the source or collector and test with canary values |
| Metrics backend becomes slow or expensive | Run, user or trace IDs used as metric labels | Series count per metric | Keep IDs on spans and use bounded label values |
| Negative or impossible durations | Clock differences between hosts | Parent and child timestamps across services | Measure each duration with a monotonic clock on one host |

## Build it yourself

Write a span recorder that appends JSON lines, then instrument a loop with a fake model and three fake tools.

1. Record parent links, attempts, token counts and a termination reason.
2. Inject a timeout on the first attempt of one tool.
3. Run one tool through a thread pool without passing context, then find the orphan.
4. Write a script that prints the critical path and the self time of each span.

Measure the share of spans with a valid parent, the gap between summed span tokens and the fake model's own counter, and the bytes of content against the bytes of metadata.

## Check your understanding

1. **Why is a trace more than logs that share a request ID?** It records which operation caused which and when they overlapped, so you can attribute time, cost and errors to a decision.
2. **Why should each retry have its own span?** Each attempt has its own latency, cost and possible side effect. Collapsing them hides duplicates.
3. **How do you trace a run that waits two days for approval?** Persist the trace context with the run, record the wait as events, and emit the span from whichever worker resumes it.
4. **Why does head sampling suit agents poorly?** The property you care about, failure, is unknown when the decision is made.
5. **Which numbers must not come from sampled data?** Cost, token, error and completion totals.
6. **What do you need to tell a retrieval failure from a model failure?** The exact context the model received, including chunk identifiers and versions.

## Related topics

- [Latency and unit economics measured per successful task](../09-08-latency-and-cost/README.md)
- [Deadlines, retry budgets, circuit breakers and degraded modes](../09-04-deadlines-retries-degraded-modes/README.md)
- [Harness design: the policy and verification layer around the loop](../05-07-harness-architecture/README.md)
- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)
- [Inference tracing from API request to GPU execution](../../ai-infrastructure-and-llm-systems/06-03-inference-tracing/README.md)
- [Token-, request-, queue- and model-level metrics](../../ai-infrastructure-and-llm-systems/06-04-serving-metrics/README.md)

## Further reading

- Sigelman et al., "Dapper, a Large-Scale Distributed Systems Tracing Infrastructure", Google Technical Report, 2010.
- W3C, "Trace Context" recommendation.
- OpenTelemetry documentation, semantic conventions for generative AI.
