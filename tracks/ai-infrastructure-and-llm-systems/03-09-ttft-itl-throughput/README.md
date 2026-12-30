# Throughput and latency: TTFT, inter-token latency and tokens/sec

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

"Tokens per second" can mean how fast one user's answer appears or how much the whole server produces, and tuning usually raises one by lowering the other. A dashboard that averages latency can look healthy while users watch their streams freeze. Serving targets need exact definitions and a stated measurement point, or nobody can tell whether they are met.

## Mental model

One request is a timeline: waiting, prefill, then a sequence of gaps between tokens. A server is a shared machine whose step time grows as you give each step more work. Larger batches produce more tokens per second in total while each stream gets them more slowly. The useful question is how much throughput you can get **while the latency targets still hold**.

## How it works

### Definitions

```text
sent     engine starts        first token                    last token
 |--- queue ---|----- prefill -----|--gap--|--gap--|--gap--| ... |
 |<------------- TTFT ------------>|
 |<--------------------- end to end latency -------------------->|
```

| Metric | Definition | Watch for |
|---|---|---|
| TTFT | Send to first output token | State whether it is measured at the client or the server |
| Inter-token latency (ITL) | Gap between consecutive tokens of one stream | One streamed chunk can carry several tokens |
| Time per output token (TPOT) | (end to end - TTFT) / (output tokens - 1) | A per-request average that hides stalls |
| Per-stream speed | 1 / TPOT | What one user perceives |
| Output throughput | Output tokens per second across all requests | Do not add input tokens without saying so |
| Goodput | Requests per second that meet every target | Falls under overload even while throughput holds |

Tools and engines use these names inconsistently. Some treat ITL and TPOT as synonyms. Write down the formula you use next to the metric.

For reasoning models, separate the first token from the first **visible** token. A long hidden reasoning phase gives an excellent TTFT and a poor user experience.

### Where to take the timestamps

```mermaid
flowchart LR
    U["Client<br/>(true user latency)"]
    G["Gateway<br/>(auth, routing, proxy buffer)"]
    Q["Engine queue<br/>(queue time starts)"]
    E["Engine steps<br/>(prefill and token times)"]
    U -->|"request"| G
    G --> Q
    Q -->|"admitted"| E
    E -->|"token"| G
    G -->|"flush to network"| U
```

Server timestamps explain causes. Client timestamps tell you what users got. They diverge when a proxy buffers the stream, when the network is slow or when a gateway queues before the engine ever sees the request.

### Distributions, not means

Keep histograms and report percentiles. Percentiles cannot be averaged across replicas, so aggregate the histogram buckets and then compute. For ITL, a single distribution of all gaps lets one bad stall vanish among millions of good ones. Also record the **largest gap per request** and take percentiles of that.

```python
def request_metrics(sent_at, token_times):
    gaps = [b - a for a, b in zip(token_times, token_times[1:])]
    ttft = token_times[0] - sent_at
    e2e = token_times[-1] - sent_at
    return {
        "ttft": ttft,
        "e2e": e2e,
        "tpot": (e2e - ttft) / max(len(gaps), 1),
        "max_gap": max(gaps, default=0.0),
    }
```

TTFT also scales with prompt length. Report it by prompt-length bucket, or normalise it, so that a change in traffic mix does not read as a regression.

### Load testing honestly

A **closed-loop** generator has a fixed number of users who each wait for a reply before sending again. When the server slows, it automatically sends less, which hides the queue. An **open-loop** generator sends at a target arrival rate whatever the server does, which is how public traffic behaves. Use open-loop arrivals to find the saturation point, and measure from the intended send time, not the time the generator managed to send.

Sweep the arrival rate and plot latency against throughput. Latency stays flat, then bends sharply as the queue starts growing. Your operating point sits below that bend, with room for bursts.

Use realistic prompt and output length distributions and a realistic prefix cache hit rate. Identical prompts against a warm cache measure a system you will not run.

## Worked example

[SIMULATED] Assume decode step time is `8 + 0.15 x B` ms for batch size `B`, ignoring prefill.

| Batch | Step time | Total tokens/s | Per-stream tokens/s |
|---|---|---|---|
| 1 | 8.2 ms | 123 | 123 |
| 32 | 12.8 ms | 2,500 | 78 |
| 128 | 27.2 ms | 4,706 | 37 |
| 256 | 46.4 ms | 5,517 | 22 |

Total throughput approaches `1 / 0.15 ms`, about 6,700 tokens/s, and never exceeds it. With an ITL ceiling of 30 ms, the largest usable batch is `(30 - 8) / 0.15 = 146`. Pushing to 256 adds 17% throughput over 128 and makes every stream 70% slower per token.

[SIMULATED] Now take a 300-token answer with 298 gaps of 20 ms and one gap of 1,000 ms. The mean gap is about 23 ms, which looks fine. The user saw a one second freeze.

## Trade-offs

| Tuning choice | Improves | Costs |
|---|---|---|
| Larger batch or token budget | Total throughput, cost per token | ITL |
| Prefill priority | TTFT | ITL spikes |
| Chunked prefill | ITL stability | TTFT of long prompts |
| Higher admission limit | Queue time | ITL, preemption risk |
| Speculative decoding | Per-stream speed at light load | Throughput at high load |

Interactive products usually set TTFT and ITL targets and maximise goodput under them. Batch workloads set neither and maximise tokens per second per GPU. Running both on one pool needs priorities, because one setting cannot serve both well.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Client TTFT far above server TTFT | Proxy buffering or queueing in front of the engine | Timestamps at each hop for one request | Disable response buffering, propagate trace ids |
| Throughput up but users report slowness | Larger batches, or input tokens counted as throughput | Per-stream speed and how the metric is defined | Track goodput and separate input from output |
| Benchmarks pass, production misses targets | Closed-loop load, uniform lengths, warm cache | Arrival model and length distributions | Replay realistic traces with open-loop arrivals |
| Tokens arrive in bursts | Multi-token chunks or speculative rounds | Tokens per chunk | Define ITL per token or per chunk and keep it consistent |
| Percentiles improve after adding replicas, users see no change | Percentiles averaged across replicas | How the dashboard aggregates | Merge histograms before computing percentiles |

## Build it yourself

1. Write a fake server whose step time follows the formula above, with a queue and a concurrency limit.
2. Drive it with a closed-loop and then an open-loop generator at the same nominal load.
3. Inject a failure by pausing the server for two seconds every minute.
4. Compare mean, p99 gap and p99 of per-request maximum gap. Note which view reveals the pause under each generator.

## Check your understanding

1. **Why can total and per-stream tokens per second move in opposite directions?** Bigger batches spread fixed cost over more tokens but make each step, and so each stream's gap, longer.
2. **Why is TPOT not enough on its own?** It averages over the whole response and hides individual stalls.
3. **What is wrong with averaging p99 across replicas?** The result is not the p99 of anything. Merge the distributions first.
4. **Why does a closed-loop load test understate latency under overload?** Its senders wait for replies, so offered load drops exactly when the server struggles.
5. **What does goodput add over throughput?** It counts only work that met its targets.
6. **Why bucket TTFT by prompt length?** Prefill time depends on length, so a mix change moves the aggregate without any change in the server.

## Related topics

- [Prefill and decode: compute, memory and latency characteristics](../03-02-prefill-and-decode/README.md)
- [Dynamic and continuous batching](../03-03-continuous-batching/README.md)
- [Admission control, queueing and backpressure](../03-10-admission-control-backpressure/README.md)
- [Token-, request-, queue- and model-level metrics](../06-04-serving-metrics/README.md)
- [SLOs for latency, availability and throughput](../06-09-slos/README.md)

## Further reading

- Zhong et al., "DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving", OSDI 2024.
- Dean and Barroso, "The Tail at Scale", Communications of the ACM, 2013.
- Gil Tene, "How NOT to Measure Latency", conference talk.
