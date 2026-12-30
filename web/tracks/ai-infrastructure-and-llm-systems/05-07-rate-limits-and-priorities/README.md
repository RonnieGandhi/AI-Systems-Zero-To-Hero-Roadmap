# Rate limits, quotas, priority classes and admission policies

> Study notes · AI Infrastructure & LLM Systems · Chapter 5: Model Serving Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A requests-per-second limit does not protect an LLM backend. One caller sending very long prompts can consume more capacity than thousands of callers sending short ones, and nobody knows how long an answer will be until it has been generated. The platform has to decide what to accept before it knows the cost, keep important traffic moving under overload and correct its accounting afterwards.

## Mental model

Four controls answer four different questions:

- A **rate limit** says how fast a caller may consume.
- A **concurrency limit** says how much a caller may have in flight.
- A **quota** says how much a caller may consume over a billing or budget period.
- A **priority class** says who goes first when there is not enough for everyone.

An **admission policy** combines them into one decision: run now, wait or reject. Limits protect the service from a caller. Priorities protect some callers from others.

## How it works

### Choose the unit

Meter what costs money and capacity. Common units are input tokens, output tokens and in-flight requests, sometimes merged into weighted tokens in which output costs more than input and cached input costs less. Set the weights from your own engine measurements and publish them, because callers will optimise against them.

### Token bucket with reserve and settle

A token bucket refills at a steady rate up to a burst capacity. For LLMs, each request has a variable cost that is only partly known at admission, so reserve an upper bound and settle the difference later.

```python
class Bucket:
    def __init__(self, rate_per_s, capacity, now):
        self.rate, self.capacity = rate_per_s, capacity
        self.level, self.updated = capacity, now

    def _refill(self, now):
        self.level = min(self.capacity, self.level + (now - self.updated) * self.rate)
        self.updated = now

    def reserve(self, cost, now):
        """Return 0.0 if admitted, else the seconds until it would fit."""
        if cost > self.capacity:
            raise ValueError("request can never fit this bucket")
        self._refill(now)
        if cost > self.level:
            return (cost - self.level) / self.rate
        self.level -= cost
        return 0.0

    def settle(self, reserved, actual, now):
        self._refill(now)
        self.level = min(self.capacity, self.level + reserved - actual)
```

Reserve prompt tokens plus `max_tokens`, or a predicted output length if you can tolerate some overshoot. Settle on every exit path, including cancellation and engine errors. Give reservations and concurrency slots an expiry, so a crashed gateway cannot leave them open. The bucket refills regardless, but an in-flight counter does not recover on its own. The generic cell rate algorithm gives equivalent behaviour while storing only one timestamp per key.

### Enforcing limits across many gateways

With one shared store, each decision is an atomic read and update, for example a server-side script in Redis. It is accurate and adds a dependency to the request path. With local buckets, each gateway holds a slice of the limit and rebalances periodically. It is fast and survives store outages, but the limit becomes approximate. A caller whose traffic lands unevenly is throttled early, and slices that briefly overlap during a rebalance let it exceed the limit. Decide in advance whether a limiter failure lets traffic through or blocks it. A common compromise is to fall back to conservative local limits.

### Priority classes

Typical classes are interactive, standard and batch. Give each a queue, a deadline and a policy for overload. Strict priority is simple but starves the lowest class under sustained load, so reserve it a minimum share or raise priority with age. Within a class, share between tenants by cost and not by request count. Deficit round robin does this cheaply. [Tenant quotas and fairness](../07-02-tenant-quotas-fairness/README.md) covers the fairness models.

Priority must also reach the engine. If batch sequences already hold the KV memory, an interactive request waits behind them however the gateway queue is ordered, unless the engine can preempt them or capacity is reserved.

### The admission decision

```mermaid
flowchart TB
    Q["Request"] --> I["Identify tenant and class"]
    I --> R{"Rate and concurrency<br/>room?"}
    R -->|"no"| E1["429 with Retry-After"]
    R -->|"yes"| U{"Period quota<br/>left?"}
    U -->|"no"| E2["Reject as quota exhausted,<br/>refund reservation"]
    U -->|"yes"| C{"Predicted wait within<br/>class deadline?"}
    C -->|"no"| E3["Shed now, refund reservation"]
    C -->|"yes"| PQ["Class queue<br/>(fair across tenants)"]
    PQ --> EN["Engine"]
    EN -->|"settle actual usage"| R
```

Reject as early and as cheaply as possible. A request that will miss its deadline in the queue wastes capacity if it is admitted. Say why you rejected it: a caller over its own limit should back off differently from one hitting a platform that is full. [Admission control and backpressure](../03-10-admission-control-backpressure/README.md) covers queue theory and engine-level shedding.

## Worked example

[SIMULATED] A tenant is limited to 60,000 weighted tokens per minute, with all weights set to 1. Each request has 3,000 input tokens and produces 300 output tokens.

```text
caller sets max_tokens = 1,000
  reservation = 4,000      actual = 3,300      refund = 700

caller sets max_tokens = 4,096
  reservation = 7,096      actual = 3,300      refund = 3,796

admitted per minute if the unused part is refunded  = 60,000 / 3,300 = 18
admitted per minute if it is never refunded         = 60,000 / 7,096 = 8

burst capacity tied up while requests run = requests in flight x 3,796
```

A refund arrives only when a request finishes, so long generations hold unused reservation for a long time. If that tied-up amount approaches the burst capacity, the caller is throttled below the nominal rate. An inflated `max_tokens` therefore reduces a caller's own throughput, which is worth explaining in the API documentation.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Reserve `max_tokens` | Never overshoots the limit | Under-uses the limit when bounds are loose |
| Reserve a predicted length | Higher admitted load | Occasional overshoot and a predictor to maintain |
| Charge only after completion | Simple and exact | A burst can overrun before any charge lands |
| Central counters | Accurate global limits | Latency and a dependency per request |
| Local slices | Speed and resilience | Approximate limits |
| Strict priority | Best latency for the top class | Starvation below it |
| Weighted sharing | Every class progresses | Top class sees more contention |

For external tenants, favour accuracy and predictable limits. For internal traffic on fixed hardware, favour class weights and early shedding over precise per-caller accounting.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Overload gets worse after rejections | Clients retry immediately and in step | Retry timing by caller | `Retry-After`, jittered backoff and retry budgets |
| Tenant throttled with little traffic | Reservations never settled | Outstanding reservations by age | Settle on all paths and expire leases |
| Limits exceeded after adding gateways | Each enforces the full limit locally | Sum of allowances across instances | Divide the allowance or centralise |
| Batch jobs never finish | Strict priority with no floor | Time queued per class | Minimum share or aging |
| Interactive latency high while queues look empty | Low priority sequences hold KV memory | Running tokens by class | Preempt, cap batch concurrency or separate pools |
| Outage when the counter store fails | Limiter fails closed on the request path | Behaviour under a store fault | Local fallback limits with alerting |

## Build it yourself

Put a limiter and two class queues in front of a fake engine whose service time depends on token counts.

1. Implement reserve and settle, then compare against charging after completion.
2. Run one bulk tenant beside several light interactive tenants.
3. Inject failures: stop the counter store, kill a gateway between reserve and settle, and add a client that ignores `Retry-After`.
4. Record admitted tokens per tenant, queue time per class, rejected requests and leaked reservations.

## Check your understanding

1. **Why are request counts a weak limit for LLMs?** Cost varies with prompt and output tokens by orders of magnitude.
2. **Why reserve before running?** Without a reservation, many concurrent requests can all pass the check and overrun the limit together.
3. **What happens if settlement is skipped on cancellation?** The caller is charged for tokens never generated and the bucket stays drained longer than it should.
4. **Why is gateway priority not enough?** Running low-priority sequences already hold engine memory and compute.
5. **When should a request be rejected instead of queued?** When the predicted wait already exceeds the time the caller will accept.

## Related topics

- [Admission control, queueing and backpressure](../03-10-admission-control-backpressure/README.md)
- [Tenant quotas, scheduling fairness and resource governance](../07-02-tenant-quotas-fairness/README.md)
- [Request routing, model selection and workload-aware dispatch](../05-04-request-routing/README.md)
- [SLOs for latency, availability and throughput](../06-09-slos/README.md)
- [Rate limiting, concurrency control and provider fallbacks](../../applied-ai-and-agent-engineering/07-05-rate-limiting-fallbacks/README.md)

## Further reading

- RFC 6585, Additional HTTP Status Codes, which defines 429.
- Shreedhar and Varghese, "Efficient Fair Queuing Using Deficit Round-Robin", IEEE/ACM Transactions on Networking, 1996.
