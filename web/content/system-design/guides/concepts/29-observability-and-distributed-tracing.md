Checkout got slow and every service dashboard looks fine. Observability is what lets you get from that complaint to "inventory calls are queueing for a full connection pool" without guessing.

> **The answer in 30 seconds.** Metrics tell you that something is wrong and how much. Traces tell you where the time went. Logs tell you what happened at that spot. Join them with a trace id that travels through every call and message. Keep metric labels small, sample traces on purpose, and alert on what users feel.

## Why it matters

In one process, a stack trace and a log file are often enough. With twenty services, one request crosses network calls, queues and retries, and the slow part is rarely where the error surfaces.

A wall of CPU graphs cannot connect a user's slow request to its cause. You need evidence tied to individual requests, and totals tied to all of them.

In an interview this is a short, sharp answer: what you measure, how one request is followed across services, what you alert on, and what you deliberately do not store.

## How it works

### Three signals, three questions

| Signal | Incident question | Design constraint |
|---|---|---|
| Metric | Are traffic, errors, latency or saturation changing, and where? | A small set of labels. Never user, request or trace ids |
| Structured log | What exactly happened at this point? | Searchable fields plus trace and span ids, controlled volume |
| Trace | Which path accounts for the time and errors? | Pass context along, keep parent links, choose what to retain |

A **structured** log is a record with named fields instead of a sentence:

```json
{"level":"error","service":"order","op":"reserve","error":"pool_timeout",
 "waited_ms":250,"trace_id":"4bf92f3577b34da6a3ce929d0e0e4736","span_id":"00f067aa0ba902b7"}
```

### What to measure

- **For request-serving things, RED:** rate, errors, duration.
- **For resources, USE:** utilisation, saturation, errors. Saturation means waiting work, such as pool wait time or queue depth.

Record duration as a **histogram**, not an average. An average of 80 ms can hide 1% of users waiting 5 seconds. Histograms from many instances can be added together, then a percentile computed. Averaging each instance's p99 does **not** give the fleet's p99.

### Traces and spans

A **trace** is one request's journey. A **span** is one timed step in it, with a name, service, status, start, duration, parent and a few attributes.

```diagram
  Trace 4bf9...4736    one block = 5 ms

  ms              0   20  40  60  80  100
  API gateway     ██
  Auth              ████
  Order                 ██████
  Reserve stock               ██████
  Payment                     ████████

  10 + 20 + 30 + max(30, 40) = 100 ms. The critical path runs through Payment.
```

Stock reservation and payment run in parallel. Making the reservation faster would change nothing. Only the longest chain, the critical path, sets the total.

Add spans at boundaries: incoming request, outgoing call, database query, cache miss, queue publish and consume, retry and fallback. A span for every internal function costs money and rarely helps.

### Carrying context across services

The W3C Trace Context standard passes one HTTP header:

```http
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             version - trace id (128 bit) - parent span id (64 bit) - flags
```

The receiver keeps the trace id, treats the incoming span id as its parent, and creates a new span id of its own. The `01` flag says the caller marked the trace as sampled. It does not oblige any backend to keep it.

1. **At ingress,** continue a valid incoming context only if you trust the sender. Otherwise start a new trace. Never put user identity in the trace id.
2. **On every outgoing call,** inject the header. Standard HTTP and gRPC middleware does this.
3. **Across threads and executors,** pass the context explicitly, or background work starts its own orphan trace.
4. **Through queues,** put the context in message headers. A consumer handling one message can create a child span. A consumer handling a batch of 100 should use **span links**, since one span cannot have 100 parents.
5. **In logs and metrics,** write the trace id into logs, and attach example trace ids (exemplars) to histogram buckets where your tools support it.

A proxy that drops the header, a thread pool that loses context or an uninstrumented queue will break a trace into pieces. A rise in traces that start in the middle of your system is how you notice.

### The pipeline

```board
title: Telemetry pipeline
services [0,0] white: Services | SDK batches spans | bounded queue
agent [1,0] blue: Collectors | route by trace id
sampler [2,0] green: Tail sampler | keeps errors and slow
store [3,0] yellow: Trace store | short retention
metrics [1,1] yellow: Metrics store | every request
alerts [2,1] red: Alerting | SLO burn rate

services ..> agent: spans
agent ..> sampler
sampler ..> store
services ..> metrics
metrics -> alerts
```

Export happens **outside the response path**. If the telemetry backend is down, you drop telemetry. You do not slow customers.

### Sampling

Do the arithmetic. At 50,000 requests a second, 5 spans each and an assumed 2 KB per stored span, you write 500 MB a second, about **43 TB a day** before replicas and indexes. Keeping 1% brings it to about 432 GB a day.

| Method | Decides | Good | Bad |
|---|---|---|---|
| Head sampling | At the start of the request | Cheap, simple | A uniform 1% throws away most rare errors |
| Tail sampling | After the trace finishes or a wait expires | Keeps errors and slow requests | Memory to buffer spans, late spans, all spans of a trace must reach one collector |

My advice: start with head sampling, and move to tail sampling once you are failing to find the traces you need. "Keep every error" only works if the error is visible before the decision and the buffer survives until then. Publish the sampling rate so nobody reads stored counts as real traffic.

### Alert on what users feel

An **SLI** is a measurement of good behaviour: "the share of eligible checkout requests that succeed in under 300 ms". An **SLO** is the target for it: 99.9% over 30 days. That says far more than "99.9% uptime".

The remaining 0.1% is the **error budget**. If you define it as time fully down, it is `30 × 24 × 60 × 0.001 = 43.2` minutes a month. For a request-based SLO it is a count of bad requests, not minutes.

Alert on how fast the budget is burning, using a short window and a long one. A burn rate of 14.4 (1.44% errors against a 99.9% target) spends 2% of a month's budget in an hour and should page. A slow steady burn should open a ticket. A single p99 threshold can miss a small but expensive stream of failures.

## Choosing and trade-offs

| Question | First tool | Why |
|---|---|---|
| Is the system healthy? | Metrics | Cheap, complete, fast to query |
| Why was this request slow? | Trace | Shows the path and the waiting |
| What did the code see? | Logs | Full local detail |
| How often does this happen? | Metrics | Sampled traces are not representative |

The trade is detail against cost. Metrics are cheap because they forget the individual request. Logs and traces remember it, so you pay per event and limit retention.

The daily debugging loop: start at the failing SLI, compare by deployment, region and dependency, open one representative slow trace, then read its logs and the resource metrics for that span. Listing three product names is not a design. Say what flows where, how long you keep it, and which alert leads to which action.

[Time-series and metrics storage](/system-design/core-concepts/33-time-series-and-metrics-storage) covers rollups and retention. A [replayable log](/system-design/technologies/kafka-as-replayable-log) is a common buffer for logs and spans. See these built out in [distributed tracing](/system-design/problems/33-distributed-tracing), [log aggregation and search](/system-design/problems/41-log-aggregation-search) and [real-time dashboard metrics](/system-design/problems/40-realtime-dashboard-metrics).

## Failure modes

| What goes wrong | Why | Fix |
|---|---|---|
| Metrics system falls over | A raw id used as a label creates millions of series | Keep ids in logs and traces, label by service, operation and result class |
| Child appears to start before parent | Server clocks disagree | Time each duration with the local monotonic clock, use wall time only to assemble |
| Application runs out of memory | Exporter queue grows while the collector is slow | Cap the queue, drop, and count the drops |
| Secrets in telemetry | URLs, SQL, headers or exception text captured | Allow-list attributes, redact at source, restrict access and retention |
| Wrong conclusion | Error rate estimated from mostly-errors sample | Rates come from metrics, explanations from traces |
| Alert fatigue | Paging on causes like CPU | Page on user symptoms, show causes on dashboards |

Resilience features need their own signals. Count retries, breaker rejections and fallback use, or a [circuit breaker](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) can hide an outage behind green success rates.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "We add logging and monitoring" | The SLI, the alert, and how you follow one request |
| "Label metrics by user id" | That explodes cardinality, put it in logs |
| "Trace everything" | Give the daily volume and a sampling rule |
| "Average latency is 50 ms" | Percentiles from histograms |
| "Alert when CPU is above 80%" | Alert on error budget burn |

## 60-second recall

- **Signals:** metrics detect, traces locate, logs explain.
- **Context:** `traceparent` on calls, headers on messages.
- **Metrics:** RED and USE, histograms, few labels.
- **Sampling:** head is cheap, tail keeps the interesting ones.
- **Alerts:** SLO burn rate, not machine noise.
- **Line to remember:** telemetry must never take down the product.

:::depth Senior | Cardinality, with numbers | Labels multiply.
A time series exists for every unique combination of label values. A request histogram with 10 services, 50 routes, 5 status classes and 12 buckets is already `10 × 50 × 5 × 12 = 30,000` series. Run it on 100 pods with a pod label and you have 3 million, if every pod serves every route.

Add a user id label with a million users and the number is no longer worth computing. Each active series holds memory in the metrics database, so the failure is an out-of-memory crash, usually during an incident when you need it most.

Controls that work: use route templates such as `/orders/{id}` rather than real paths, group status codes into classes, drop the pod label in long-term rollups, and set a per-service series limit that rejects the excess loudly. When you want per-customer numbers, compute them from logs in a batch or stream job. Review new labels in code review as you would a new database index.
:::

:::depth Senior | Tail sampling in a collector fleet | All spans of a trace have to meet.
Spans arrive from many services at different times. A collector can only judge a trace if it has the whole thing, so a first tier routes by a hash of the trace id to a second tier that buffers and decides.

Size the buffer. At 250,000 spans a second, 2 KB each and a 30 second decision wait, the fleet holds `250,000 × 2 KB × 30 = 15 GB` of spans, before overhead.

Spans that arrive after the decision need a short memory of which trace ids were kept, or they are orphaned. Very long asynchronous flows never fit a 30 second window, so link separate traces instead of stretching one.

When the second tier scales, the hash ring changes and some traces split between old and new owners. Accept a brief gap, or drain before resizing. Also keep a small random share of healthy traces, so you have something normal to compare against.
:::

:::depth Staff | Observability as a platform | The hard problem is consistency and cost across teams.
Twenty teams that name the same field `userId`, `user_id` and `uid` cannot be searched together. Agree on attribute names, such as the OpenTelemetry semantic conventions, and ship them in shared middleware so correct behaviour is the default.

Give each service a telemetry budget. Without one, a single debug log left on can double the bill. Show teams their own volume, cap it, and make sure the cap drops low-value data first: debug logs before error logs, routine spans before failed ones.

Run the observability stack so it does not share a failure with what it watches. If it uses the same cluster, database or region as production, it goes dark in the same outage. Keep an independent external probe that checks the user-facing path, and alert if telemetry itself stops arriving, since silence looks exactly like health. Test that alert now and then. An alert nobody has seen fire is only a guess.
:::
