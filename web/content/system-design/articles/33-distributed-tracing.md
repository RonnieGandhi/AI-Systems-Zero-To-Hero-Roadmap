One click can pass through ten services, and when it is slow you need to know which one. Tracing answers that, but it produces more data than the traffic it watches, so the real design question is what you keep.

> **The answer in 30 seconds.** Pass a trace id with every request. Services send timed spans in the background to collectors, which write to Kafka keyed by trace id. A sampler waits for the whole trace, keeps errors, slow requests and a small random share, and stores those for lookup and search.

## Functional requirements

1. Follow one request across services, including through queues.
2. Show a trace as a waterfall of timed steps.
3. Search by service, operation, duration, error and tags.
4. Draw which services call which.

**Out of scope:** metrics, log storage and alert delivery. They link to traces by trace id.

**Ask before designing:** how many spans a second, must every failed request be kept, and do people search traces or only look them up by id?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Overhead | Under 1% CPU and no blocking of requests | Batched background export that can drop |
| Ingest | 5 million spans per second | A buffer in front of storage |
| Query speed | Search under 1 s, waterfall under 2 s | Two layouts for two queries |
| Retention | 14 days | Sampling and automatic expiry |
| Usefulness | Errors and slow requests are kept while the pipeline is healthy | Decide after the trace finishes |

## Capacity estimates

Take 500,000 requests per second, 10 spans each and 500 bytes per span.

| Estimate | Working | So what |
|---|---|---|
| Raw spans | 500K × 10 = 5M per second = 2.5 GB per second | About 216 TB a day |
| Keep everything | 216 TB × 14 = about 3 PB | Far too expensive |
| Keep 10% | 500K spans per second, 21.6 TB a day, about 300 TB | Sample, then compress |
| Sampler buffer | 2.5 GB per second × 30 to 60 s = 75 to 150 GB | A fleet of samplers, holding traces in memory |
| Kafka, 4 hours | 2.5 GB per second × 14,400 s × 3 copies ≈ 108 TB | Keep the raw buffer short |

The buffer figure is raw span bytes only, so real memory is higher. The sentence to say aloud: **keeping every span costs petabytes, so I choose what to keep, and I choose it after I know how the request went.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Span | Trace id, span id, parent id, service, operation, start, duration, status, tags | `(trace_id, span_id)` |
| Trace | All spans sharing a trace id, built at read time | Trace id |
| Sampling policy | Which traces to keep, per service | Service name |
| Dependency edge | Caller, callee, counts and latency per time window | Time window and caller |

```
Cassandra  spans_by_trace
  PRIMARY KEY ((tenant, trace_id), span_id)        TTL 14 days

ClickHouse spans
  PARTITION BY toDate(start_time)
  ORDER BY (tenant, service, operation, start_time)   TTL 14 days
```

No trace object is ever written. A trace is whatever spans share an id when you read, which is why spans can arrive in any order and from any service.

## API design

```
header  traceparent: 00-{traceId}-{spanId}-{flags}

POST /v1/traces          batch of spans (OTLP)
GET  /v1/traces/{traceId}
GET  /v1/traces?service=&minDurationMs=
                &status=error&from=&to=
GET  /v1/dependencies?from=&to=
```

`traceparent` is the W3C standard: a 32 hex digit trace id, the 16 hex digit id of the calling span, and a sampled flag. When the collector answers 429 or 503, the exporter backs off, then drops. Tracing must never slow the application it observes. Search always requires a time range, so no query can scan two weeks by accident.

## High-level design

### When do you decide what to keep?

| | Head sampling | Tail sampling |
|---|---|---|
| Decided | At the first service, before anything happens | After the trace has finished |
| Can keep all errors | No | Yes, those that arrive in time |
| Cost | Tiny, unsampled spans are never sent | All spans travel to samplers that buffer them |
| Choose it for | Very high volume, general latency picture | Debugging rare failures |

**My advice:** tail sampling, because the traces you want are the unusual ones, and at the start you cannot know which those are. Keep every error and slow trace plus a few percent of normal ones. Start with head sampling if the budget is small, and say what you will miss.

> The basics of spans and context: [observability and distributed tracing](/system-design/core-concepts/29-observability-and-distributed-tracing).

### Draw this

```board
group blue Ingest: agent coll raw
group green Tail sampling: sampled tail

app [0,0] white: Services with SDK | pass trace context | drop if buffer full
agent [1,0] white: Local agent | batches spans
coll [2,0] blue: Collectors | validate | scrub secrets
raw [3,0] purple: Kafka: all spans | partitioned by trace id

query [1,2] blue: Query API and UI | waterfall and search
store [0,2] yellow: Trace store | Cassandra by trace id
sampled [1,1] purple: Kafka: kept spans
tail [2,1] green: Tail sampler | holds 30-60 s per trace | errors, slow, random share

search [2,2] yellow: Search store | ClickHouse by time
deps [3,1] blue: Dependency builder | reads every span

app -> agent
agent -> coll
coll -> raw
raw -> tail
tail -> sampled
sampled -> store
sampled ..> search
query -> store
query -> search
raw ..> deps
deps ..> search: edges
```

Build it up in this order:

1. **Propagate an id** and log timings with it.
2. **Too many services to grep:** collect spans and store them by trace id.
3. **Storage outages lose data:** put Kafka in the middle.
4. **Too expensive:** sample after assembling each trace.
5. **Need to find slow traces:** add a search store.

### One trace, end to end

1. The gateway sees a request with no `traceparent`, so it creates a trace id and a root span.
2. Each downstream call carries the header. Each service records its own span with the caller as parent.
3. Finished spans go into an in-memory queue. A background thread sends batches to the agent on the same host.
4. The agent forwards to collectors, which validate, remove secrets, attach the tenant and write to Kafka keyed by trace id.
5. One sampler owns that partition. It collects the trace's spans for 30 seconds from the first one.
6. The payment span has an error, so the whole trace is kept and written to the second topic.
7. Writers put it in the trace store and the search store.
8. An engineer searches for failed checkouts, picks the trace and sees the waterfall.

## Deep dives

### How does the context travel?

**The obvious approach** is to log a request id in each service and join by time later. It tells you which lines belong together, not who called whom, or which of two parallel calls was slow.

Instead, each service reads `traceparent`, creates its own span with the incoming span id as parent, and sends its new span id onwards.

```diagram
gateway     span A  |------------------------------------|   220 ms
  orders    span B    |------------------------------|       190 ms  parent A
    stock   span C      |------|                              45 ms  parent B
    pay     span D               |------------------|        120 ms  parent B
```

HTTP and RPC libraries can do this automatically. It breaks where work changes hands:

- **Thread pools and async code:** capture the context when you submit the task and restore it inside.
- **Queues:** put `traceparent` in the message headers. The consumer's span names the producer's span as parent or link.
- **Batches:** when one consumer processes messages from many requests, record **links** to each instead of picking one parent.

One service that drops the header splits the trace in two, so measure how many spans arrive with a missing parent. Do not trust an incoming header from the public internet: a stranger could set the sampled flag on every request, or reuse one trace id millions of times.

### How do you record spans without slowing the app?

**The obvious approach** sends each span to the collector as it ends. Every request then makes 10 extra network calls, and when the collector is slow, so is your checkout.

Instead the SDK does almost nothing on the request path:

```
on span end:
    if queue.size < 2048: queue.add(span)      -- no lock held for long, no I/O
    else:                 dropped += 1

background thread, every 5 s or 512 spans:
    send(batch, timeout = 10 s)                -- on failure retry briefly, then drop
```

The queue is bounded on purpose. At 2,000 spans a second in one busy process and 500 bytes each, an unbounded queue grows by 60 MB a minute during a collector outage, until the process dies. Tracing has then caused the incident it was meant to explain.

The numbers above are tunable starting points. Size the queue for the span rate, or you drop during ordinary bursts.

**What fails next:** a crash loses whatever is still queued, and that is often the most interesting request. Flush on shutdown, and accept that a hard kill leaves a gap. Report the drop counter as a metric, so a quiet pipeline is not mistaken for a healthy one.

### How does the sampler see a whole trace?

**The obvious approach** puts collectors behind a load balancer and lets each one decide. The spans of one trace land on different machines, so one keeps its part and the others discard theirs.

All spans of a trace must reach the same sampler. Partition Kafka by `trace_id`, and each sampler owns some partitions. It holds spans in memory for a window, say 30 seconds after the first one, then decides. Kept spans go to a second topic.

```
keep if any span has status error
     or root duration > the limit for this operation
     or hash(trace_id) % 100 < 2
```

The last line uses the trace id, so any sampler that sees the trace again makes the same random choice.

Size the fleet from memory. Object overhead can double or triple the 75 to 150 GB of raw spans. With, say, 16 GB of buffer per sampler, plan on a few dozen samplers, and measure the overhead before trusting that. Use many more partitions than samplers, so adding one moves a few partitions and not the whole map. Each move means replaying up to a window of data.

The window is a trade. A request that takes 45 seconds, or a queue consumer that runs minutes later, finishes after a 30 second decision. Waiting longer costs memory in proportion. Keep the window short, and judge late spans by the remembered decision.

- **Late spans:** remember recent decisions, so a straggler follows its trace. Beyond that, mark the trace incomplete.
- **A sampler dies:** commit a partition's offset only up to the oldest trace still undecided, so the new owner replays the window. Replays repeat some writes. Cassandra overwrites a repeated `(trace_id, span_id)`. ClickHouse does not by default, so collapse duplicate rows in search.
- **Overload:** shed normal traces first, and count what you dropped. No design can promise every error while it is throwing data away.

Tail sampling needs services to send everything, so a head flag that says "do not record" would defeat it.

> See [backpressure and load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).

### Why two stores?

**The obvious approach** is one store for both jobs. A database keyed by trace id cannot answer "slow checkouts" without reading everything. A search index on every field answers it, and costs more to run than the services it watches.

| Question | Store | Layout |
|---|---|---|
| Show me trace `4bf9...` | Cassandra | Partition key `trace_id`, expiry of 14 days |
| Slow checkouts in the last hour | ClickHouse | Partitioned by time, ordered by service and operation |

A wide-column store returns one trace in one partition read but cannot filter on arbitrary fields. A columnar store scans billions of spans quickly and compresses repeated strings well. Search returns trace ids, and the waterfall is then read from the trace store.

Watch cardinality. A user id as a column value is fine. An index on every free-form tag will grow without limit, so index a short list and scan the rest within a time range. Also cap spans per trace: a retry loop can create a trace with a million spans and one enormous partition.

If you only ever look up by id, store trace blocks in object storage with a small index. It is much cheaper, with slower and weaker search.

> See [partitioned and analytical stores](/system-design/technologies/partitioned-and-analytical-stores).

### What if the clocks disagree?

**The obvious approach** sorts spans by start time to build the tree. A child span can then appear to start before its parent, because the two hosts' clocks differ by some milliseconds. NTP reduces this but does not remove it. A 5 ms skew is larger than many spans.

Build the tree from **parent ids**, never from timestamps. Measure each duration on one host with a monotonic clock. For display only, you may shift a child so that it sits inside its parent's call, and flag that you did.

When a client span lasts 50 ms and the matching server span 42 ms, the 8 ms difference is time spent outside the server: network, queueing and connection setup. That is safe, because each duration came from one clock. Never compute a one-way network delay by subtracting two hosts' timestamps and treating it as exact.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Collector down | Gaps in some traces | Agents retry and buffer briefly, then drop and count |
| Kafka unavailable | No new traces | Collectors reject, the loss stays out of the request path |
| Sampler dies | Traces appear late | New owner replays from the last committed offset |
| Trace store slow | Recent traces missing | Spans wait in the kept topic, writers catch up |
| A service drops the header | Broken, partial trees | Alert on the missing parent rate, find the service |
| A bad deploy adds a huge tag | Cost and storage spike | Limit attribute size at the collector, strip the tag |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Tail sampling | The interesting traces are kept | Network and memory for all spans |
| Dropping when buffers fill | The application is never slowed | Gaps in some traces |
| Kafka between collectors and storage | Storage can fail without losing data | A little delay and another system |
| Two stores | Fast lookup and fast search | Two writes to keep, which can briefly disagree |
| Short retention | Affordable | Old incidents need a saved copy |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Each service logs to a central database" | Batch spans in the background and buffer them |
| "Sample 1% at random" | Then most errors vanish, so decide at the tail |
| "Tail sampling keeps all errors" | It keeps those that reach it before the deadline |
| "Order spans by timestamp" | Use parent ids, clocks drift |
| "Index every tag" | Index a few and scan by time |

**How deep to go:** with one to two years of experience, context propagation, asynchronous collection and a trace store are a good answer. Senior candidates are expected to size the sampling buffer and handle its failures.

## 60-second recall

- **Context:** `traceparent` on every call and message.
- **Ingest:** SDK, agent, collector, Kafka by trace id.
- **Sample:** after the trace, keep errors, slow and a few percent.
- **Store:** by id for waterfalls, columnar for search.
- **Numbers:** 2.5 GB per second raw, 3 PB if you keep it all for 14 days.
- **Safety:** drop rather than block, scrub before storing.
- **Line to remember:** you cannot keep everything, so decide late.

:::depth Senior | Instrumentation without pain | Most spans should appear without anyone writing code.
Use OpenTelemetry libraries for HTTP, RPC, database and queue clients. They create spans and carry context automatically. Add manual spans only around meaningful business steps, such as "reserve stock" or "score fraud".

```
with tracer.span("reserve_stock") as span:
    span.set("order.items", 3)
    reserve(order)
```

Name spans by the operation, never by the value. `GET /orders/{id}` is one operation. `GET /orders/881` is millions, and it breaks every per-operation sampling rule and chart.

Do not create a span for every loop iteration. It costs more than it explains. Record a count and a total time on the parent instead.

Put the trace id into log lines as well. That one field lets an engineer jump from a slow span to the exact log messages of that request, and it works even for services whose spans you have not instrumented well. Roll the libraries out through a shared base image, or adoption stalls.
:::

:::depth Senior | Secrets and tenants | Spans collect sensitive data without anyone meaning to.
Database statements, URLs and error messages often contain emails, tokens or personal data. A URL such as `/reset?token=...` recorded as a tag puts a live credential into a store that hundreds of engineers can search.

Scrub in the SDK where possible and again in the collector, **before** anything is written to Kafka or storage. Removing it later means rewriting immutable files in several places. Prefer an allow list of attributes over a block list, because new fields appear all the time. Replace statement parameters with placeholders.

Attach the tenant or team at ingest from the authenticated caller, not from a span field the sender can set. Apply that scope to every query, including lookup by trace id, since ids get pasted into chat.

Keep access to raw traces narrower than access to dashboards, log who reads them, and make sure the Kafka buffer has the same controls and a short retention.
:::

:::depth Senior | The dependency graph | Edges come from parent and child pairs.
An edge exists when a span in one service has its parent in another. A stream job joins them within a time window and adds counts, errors and latency per caller and callee. Keyed by trace id, both spans are already on the same partition, so the join is local.

Compute it from **all** spans, before sampling. From sampled data, error-heavy paths look far busier than they are: if you keep every failure and 2% of successes, a call that fails 1% of the time looks as if it fails about a third of the time. If you must use kept traces, record each one's sampling rate and weight it accordingly.

Messaging edges come from producer and consumer spans, which may be minutes apart, so they need a longer window than direct calls.

The graph is small: a thousand services with ten callees each is 10,000 edges per window.
:::

:::depth Staff | Sampling policy that adapts | A fixed percentage is wrong for both busy and quiet services.
A 1% rate gives a busy endpoint more traces than you need and a rare one almost none. At 10,000 requests a second it keeps 100 a second. At one request a minute it keeps one trace every 100 minutes.

Set targets as traces per second per operation, so quiet paths are always represented. Let a controller adjust rates from observed volume, and push policy to samplers without redeploying services. Record the rate on each kept trace, so counts can be scaled back up.

Keep rules for errors, high latency and specific debug requests above the random share, but cap them too. During an outage everything is an error, and an uncapped rule sends the whole firehose to storage exactly when it is struggling. With a cap of, say, 100 error traces a second per operation, you still see the failure and the store survives.
:::

:::depth Staff | Collectors at scale | The pipeline needs tracing of its own.
Run agents per host and collectors as a stateless fleet behind a load balancer, autoscaled on queue depth and CPU. Long-lived gRPC connections pin an agent to one collector, so balance per request or have agents reconnect periodically.

Measure the pipeline itself: spans received, dropped at each stage with a reason, export latency, consumer lag and the share of traces with missing parents. Without these, a quiet failure looks like a quiet system.

In several regions, keep spans in their own region and query across regions when needed. A trace that crosses regions then needs one sampling decision, or you keep half of it. The simple rule is to decide from the trace id and from errors in each region, and accept that a slow trace may be kept in one region only. A global sampler avoids that at the price of moving every span across regions.
:::
