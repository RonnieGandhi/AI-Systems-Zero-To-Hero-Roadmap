# Admission control, queueing and backpressure

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A GPU server has a hard ceiling on how much work it can do per second, and a queue in front of it will accept far more than that. Once arrivals exceed the ceiling, waiting time grows without limit and the server ends up computing answers for clients that have already given up. The remedy is to decide at the door what will be served, what will wait and what will be refused.

## Mental model

A queue turns a short burst into a delay. It cannot turn sustained overload into anything but a longer delay. Admission control keeps the queue short enough that whatever waits in it is still worth doing, and backpressure carries that refusal back to whoever can slow down.

The unit of admission is **work**, not requests. One request with a 100,000 token prompt and one with 50 tokens differ by orders of magnitude.

## How it works

### Two admission decisions

```mermaid
flowchart TB
    C["Client request"] --> Q1{"Tenant quota<br/>available?"}
    Q1 -->|"no"| R429["Reject 429<br/>with retry hint"]
    Q1 -->|"yes"| Q2{"Queue has room and predicted<br/>wait within the deadline?"}
    Q2 -->|"no"| R503["Reject 503<br/>or reroute"]
    Q2 -->|"yes"| W["Bounded priority queues"]
    W --> S{"Free KV blocks and<br/>token budget?"}
    S -->|"no"| W
    S -->|"yes"| R["Running batch"]
    W -->|"deadline passed or<br/>client gone"| X["Drop and release quota"]
    R -->|"queue depth, KV usage"| Q2
    R -->|"stream"| C
```

The **front door** (gateway or API server) decides whether to accept a request at all. The **engine scheduler** decides when an accepted request joins the batch, which depends on KV memory and the per-step token budget as described in [continuous batching](../03-03-continuous-batching/README.md). The first needs a fast estimate and the second needs exact accounting.

### Estimating cost

Prompt tokens are known after tokenisation. Output length is not. Options, from safest to most efficient, are to assume `max_tokens`, to use a percentile of past output length for that route or tenant, or to admit on the prompt and reconcile afterwards. Whichever you pick, correct the quota with actual usage when the request finishes, and remember that a cached prefix reduces prefill work but not decode work.

```python
def front_door(req, state, now):
    cost = req.prompt_tokens + state.expected_output(req)
    if not state.bucket(req.tenant).try_take(cost):
        return reject(429, retry_after=state.bucket(req.tenant).refill_time(cost))

    wait = state.queued_tokens_ahead(req.priority) / state.drain_rate()
    if now + wait + state.prefill_time(req) > req.first_token_deadline:
        state.bucket(req.tenant).give_back(cost)
        return reject(503, retry_after=wait)

    return state.enqueue(req)
```

Status codes carry meaning. Use 429 when this caller has exceeded its own limit and 503 when the service as a whole is overloaded. Include a retry hint in both.

### Queue discipline

First come, first served is fair and predictable, and it lets one huge prompt delay everything behind it. Priority classes protect interactive traffic from batch work. Weighted fair queueing by tenant, measured in tokens, stops one caller from occupying the queue. Strict priority needs an ageing rule, or the lowest class can wait for ever. Tenant-level fairness is covered in [tenant quotas](../07-02-tenant-quotas-fairness/README.md).

Every queued request needs a **deadline**. Drop it when the deadline passes or the client disconnects. Under overload, a queue that serves the oldest first spends all its effort on the requests closest to being abandoned.

### Backpressure between tiers

The engine exports waiting requests, waiting tokens, KV block usage and preemption rate. Routers use them to steer away from busy replicas, the gateway uses them to shed load and [autoscaling](../04-06-gpu-autoscaling/README.md) uses them to add capacity. Capacity that takes minutes to arrive does nothing for the next few seconds, so shedding is needed even with autoscaling.

Backpressure also runs towards the client. A slow reader must not block the engine step. Give each stream a bounded output buffer and cancel or detach the stream when it overflows.

### Retries

A rejected client that retries immediately turns overload into more overload. Require exponential backoff with jitter, cap retries as a share of normal traffic and avoid retrying at several layers at once, because attempts multiply.

## Worked example

[SIMULATED] Assume one replica completes 10 requests/s and 12 requests/s arrive. The backlog grows by 2 requests every second. A request arriving at time `t` waits about `2t / 10` seconds.

```text
client timeout = 30 s

unbounded FIFO
  t = 60 s     wait = 12 s      still useful
  t = 150 s    wait = 30 s      at the timeout
  t > 150 s    every later arrival gives up before it is served, goodput falls to 0

queue capped at 100 requests (wait at most 10 s)
  once full, 2 requests/s are rejected at the door
  goodput stays at 10 requests/s
```

The capped queue refuses one request in six and serves all the others. The unbounded queue accepts everything and eventually serves nobody.

[SIMULATED] Waiting also rises steeply before overload. In a simple single-server queue with random arrivals and service, mean wait is `rho / (1 - rho)` service times. At 50% utilisation that is 1, at 80% it is 4 and at 95% it is 19. An LLM server is not this queue, but the shape carries over. Leave headroom.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Short queue | Bounded latency | More rejections during brief bursts |
| Long queue | Bursts absorbed | Stale work and slow failure signals |
| Reserve `max_tokens` | Predictable capacity | Over-rejection, since most outputs are shorter |
| Predict output length | Higher admission | Overcommit and preemption when wrong |
| Strict priority | Protects interactive traffic | Starvation without ageing |

Size the queue from the latency budget: the longest acceptable wait multiplied by the drain rate. A limit chosen as a round number of requests drifts away from that as prompt lengths change.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Latency climbs steadily and never recovers | Arrivals above capacity with an unbounded queue | Queue age, arrival rate against completion rate | Bound by predicted wait and shed |
| GPU busy while clients report timeouts | Abandoned requests still queued or running | Cancellations received against requests aborted in the engine | Propagate deadlines and disconnects |
| Load spike persists after the trigger ends | Retry storm | Share of traffic that is retries | Backoff with jitter, retry budget |
| Small requests stuck behind large ones | Single first come queue | Wait time by prompt size bucket | Separate classes or chunked prefill |
| Batch jobs never complete | Strict priority starvation | Age of oldest low-priority request | Ageing or a reserved share |
| Rejections while the GPU has room | Over-estimated cost per request | Estimated against actual tokens | Better predictor, reconcile quota |

## Build it yourself

1. Write a discrete event simulator with Poisson arrivals, a queue and a server with a fixed token rate.
2. Add deadlines, a predicted-wait rejection and per-tenant token buckets.
3. Inject failures: a burst at three times capacity, clients that retry instantly and clients that disconnect while queued.
4. Plot goodput over time with each protection switched on and off, and record how long recovery takes after the burst.

## Check your understanding

1. **Why can a queue not fix sustained overload?** It only stores excess work, which keeps accumulating while arrivals exceed service.
2. **Why admit by tokens instead of requests?** Request cost varies enormously, so a request count says little about the work queued.
3. **Why reject early rather than let a request time out?** It frees the client to retry elsewhere and avoids spending GPU time on a lost cause.
4. **When is 429 right and when 503?** 429 when the caller exceeded its own limit, 503 when the service is overloaded.
5. **How does a slow client threaten the engine?** If output delivery blocks the step loop, or buffers without bound, one reader affects everyone.
6. **Why does autoscaling not remove the need for shedding?** New GPU capacity arrives far more slowly than a burst does.

## Related topics

- [Dynamic and continuous batching](../03-03-continuous-batching/README.md)
- [Throughput and latency: TTFT, inter-token latency and tokens/sec](../03-09-ttft-itl-throughput/README.md)
- [Rate limits, quotas, priority classes and admission policies](../05-07-rate-limits-and-priorities/README.md)
- [Tenant quotas, scheduling fairness and resource governance](../07-02-tenant-quotas-fairness/README.md)
- [GPU autoscaling, warm pools and scale-to-zero trade-offs](../04-06-gpu-autoscaling/README.md)

## Further reading

- Beyer, Jones, Petoff and Murphy (editors), "Site Reliability Engineering", O'Reilly, 2016, chapters on handling overload and cascading failures.
- Little, "A Proof for the Queuing Formula: L = λW", Operations Research, 1961.
