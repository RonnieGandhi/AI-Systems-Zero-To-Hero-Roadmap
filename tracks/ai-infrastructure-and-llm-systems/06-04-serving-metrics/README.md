# Token-, request-, queue- and model-level metrics

> Study notes · AI Infrastructure & LLM Systems · Chapter 6: AI Infrastructure Reliability & Observability. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A replica can report excellent token throughput while new users wait in a queue, or a healthy average latency while a meaningful share of streams stutter badly. Metrics at one level hide failures at another. The set you collect has to show whether users are being served, whether capacity is used well and which model or tenant is responsible when not.

## Mental model

Think in four levels, each answering its own question:

- **Request:** did the caller get a correct, timely response?
- **Token:** how fast and how smoothly are tokens produced?
- **Queue:** is demand exceeding supply?
- **Model and replica:** which part of the fleet is saturated or broken?

The request level describes symptoms. The other three explain them.

## How it works

### Define the clocks precisely

```text
arrival         admitted          first token                       last token
   |---- queue ----|---- prefill ----|--- gap ---|--- gap ---| ... --- |
   |<------------ TTFT ------------->|
   |<------------------------ end to end ----------------------------->|
```

| Metric | Definition | Decide explicitly |
|---|---|---|
| Queue time | Arrival to admission | Whether gateway waiting is included |
| Time to first token (TTFT) | Arrival to first output token | Measured at engine, gateway or client |
| Inter-token latency (ITL) | Gap between consecutive tokens | How chunks carrying several tokens count |
| Time per output token (TPOT) | (end to end minus TTFT) / (output tokens minus 1) | Requests with a single token |
| End-to-end latency | Arrival to last token | Treatment of cancelled requests |
| Goodput | Requests per second that met their objective | The objective itself |

TPOT is one average per request and hides stalls. ITL is per gap and shows them. Server-side TTFT excludes the network and proxy buffering, so keep a client-side or edge measurement as well. [TTFT, inter-token latency and tokens/sec](../03-09-ttft-itl-throughput/README.md) explains how these trade against each other.

### Pick the right instrument

Use **counters** for things that accumulate: requests by outcome, input, output and cached tokens, preemptions and rejections. Use **gauges** for current state: running requests, waiting requests and KV cache occupancy. Use **histograms** for distributions: latencies, prompt length and output length. Length histograms matter because a latency change is often a traffic change.

```python
from prometheus_client import Counter, Gauge, Histogram

LABELS = ["model", "release", "priority_class"]
TTFT = Histogram("llm_ttft_seconds", "Arrival to first token", LABELS,
                 buckets=(0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10, 30))
ITL = Histogram("llm_inter_token_seconds", "Gap between tokens", LABELS,
                buckets=(0.01, 0.02, 0.03, 0.05, 0.075, 0.1, 0.25, 0.5, 1))
TOKENS = Counter("llm_tokens", "Tokens processed", LABELS + ["kind"])
WAITING = Gauge("llm_requests_waiting", "Queued requests", ["model", "replica"])
```

Engines export many of these already. vLLM, for instance, publishes gauges such as `vllm:num_requests_running` and `vllm:num_requests_waiting`. Names and definitions differ between engines and versions, so map them to your own names in recording rules and check what each one measures.

### Aggregate correctly

Percentiles cannot be averaged or summed. Aggregate histogram buckets across replicas, then compute the quantile:

```text
histogram_quantile(0.95,
  sum by (le, model) (rate(llm_ttft_seconds_bucket[5m])))
```

Put bucket boundaries at your objective thresholds, so that "share of requests under the target" is counted exactly and not interpolated. A quantile read from wide buckets is an estimate.

### Keep labels bounded

Model, release, priority class, replica and finish reason are safe. Tenant is useful on token and request counters if the tenant set is small, and usually not on histograms, where every label value multiplies the bucket series. Request ids and prompt hashes belong in [traces](../06-03-inference-tracing/README.md) and logs.

### Model and release level

Label these by release digest, so that a rollout shows up as a difference between two series.

| Signal | What a change suggests |
|---|---|
| Finish reason mix | More `length` endings mean truncated answers or a template change |
| Prompt and output token distributions | Caller or model behaviour changed |
| Cached share of prompt tokens | Prompt layout or routing changed |
| Tokens per engine step | Effective batch size, and so efficiency |
| Structured output and tool-call parse failures | Format drift |
| Preemptions per request | KV memory pressure |

None of these says whether answers are correct. That needs sampled evaluation alongside the serving metrics.

### Read the levels together

```mermaid
flowchart TB
    S["TTFT objective breached"] --> W{"Waiting requests<br/>rising?"}
    W -->|"yes"| K{"KV cache near full<br/>or preemptions?"}
    K -->|"yes"| M["Memory bound, shorten<br/>contexts or add replicas"]
    K -->|"no"| B["Token budget or<br/>replica count too low"]
    W -->|"no"| L{"Prompt length up or<br/>cache hits down?"}
    L -->|"yes"| P["Prefill cost changed"]
    L -->|"no"| D["One replica or device slow,<br/>compare per replica"]
```

The pipeline needs a failure path of its own. A dead replica stops reporting, and its last gauges vanish rather than turning red, so alert on missing targets.

## Worked example

[SIMULATED] Two replicas. Replica A served 900 requests, all with a TTFT of 0.5 s. Replica B served 100 requests, all with a TTFT of 5 s.

```text
p95 of replica A           = 0.5 s
p95 of replica B           = 5 s
average of the two p95s    = 2.75 s     wrong
fleet p95 (950th of 1,000) = 5 s        what one caller in twenty experienced, or worse
```

A quick sanity check for any dashboard is Little's law, `in flight = arrival rate x time in system`. At an assumed 10 requests per second and 4 s average time in the system, about 40 requests should be running or waiting. If the gauges say 400, something is stuck or a counter is not being decremented.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Histograms | Aggregation across replicas and any quantile | Many series and bucket choice up front |
| Precomputed quantiles (summaries) | Precise per process | Cannot be combined across processes |
| Per-gap ITL histogram | Sees every stall | Very high observation rate |
| Per-request TPOT | Cheap and easy to read | Averages stalls away |
| Server-side measurement | Simple and detailed | Misses network and buffering |
| Client-side measurement | What the user saw | Noisy and harder to collect |

Start with TTFT and ITL histograms, token and outcome counters, and the three saturation gauges: running, waiting and KV occupancy. Add a metric when an incident shows you lacked it.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Dashboards fine, users report slowness | Clock starts after queueing or ignores proxies | Where each timer starts | Measure from arrival and add an edge probe |
| Percentile sits on a bucket edge | Buckets too coarse | Bucket counts near the value | Add boundaries around the objective |
| Throughput drops to negative or spikes | Counter reset handled as a value | Query uses raw counters | Use rate functions that understand resets |
| Metrics store overloaded | Unbounded labels | Series count by metric | Remove ids, aggregate tenants |
| Error rate looks low during an outage | Rejections and timeouts not counted | Outcomes recorded at the gateway | Count every request once, with an outcome |
| Percentiles swing wildly | Too few samples in the window | Request count per series | Widen the window or aggregate |

## Build it yourself

Instrument a fake serving loop with the metrics above and scrape it with a local Prometheus.

1. Generate steady traffic, then a burst, then unusually long prompts.
2. Inject failures: one slow replica, a restart that resets counters, a cancelled-request path that forgets to decrement a gauge.
3. Confirm you can tell the causes apart from dashboards alone, and verify Little's law against your gauges.

## Check your understanding

1. **Why can TPOT look healthy while users see stutter?** It averages over the whole response, so a few long gaps disappear.
2. **Why are averaged percentiles wrong?** A percentile does not carry how many observations are behind it or the shape of the distribution.
3. **Which signal separates a capacity problem from a longer-prompt problem?** Queue growth compared with prompt length and cache hit rate.
4. **Why count cached tokens separately?** They change cost and latency, so total input tokens alone misleads.
5. **What should happen to a cancelled request in the metrics?** It is counted with its own outcome, and every gauge it raised is lowered.

## Related topics

- [Throughput and latency: TTFT, inter-token latency and tokens/sec](../03-09-ttft-itl-throughput/README.md)
- [GPU telemetry: utilisation, memory, power, temperature and health](../06-01-gpu-telemetry/README.md)
- [Inference tracing from API request to GPU execution](../06-03-inference-tracing/README.md)
- [SLOs for latency, availability and throughput](../06-09-slos/README.md)
- [Admission control, queueing and backpressure](../03-10-admission-control-backpressure/README.md)

## Further reading

- Prometheus documentation on histograms and summaries.
- Gregg, "Thinking Methodically about Performance", ACM Queue, 2012.
- Dean and Barroso, "The Tail at Scale", Communications of the ACM, 2013.
