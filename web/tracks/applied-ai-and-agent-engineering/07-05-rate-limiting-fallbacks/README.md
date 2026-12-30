# Rate limiting, concurrency control and provider fallbacks

> Study notes · Applied AI & Agent Engineering · Chapter 7: Production AI Systems. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Model providers cap requests and tokens per minute, while a single agent run can fan out into dozens of calls. Without a governor on your side, one run drains the shared quota, everything else gets `429` errors and retries pile up. The surge then moves to a fallback that was never sized for it.

## Mental model

A rate limit caps work per unit of time. A concurrency limit caps work in flight. Little's law links them: work in flight equals arrival rate multiplied by time in the system. When calls slow down, concurrency rises even though the request rate has not changed.

A limiter has to decide before the call, yet the true cost, which includes output tokens, is known only after it. The answer is to reserve first and settle later.

## How it works

### The limits you work within

Expect limits on requests, input tokens and output tokens per minute, and sometimes on concurrent requests. They vary by provider, model, region and account tier. Use remaining-quota and `Retry-After` headers where offered, but do not make them your only control.

### Token buckets with reservation

```python
class Bucket:
    def __init__(self, capacity, per_minute, now):
        self.capacity, self.rate = capacity, per_minute / 60
        self.level, self.updated = capacity, now

    def has(self, cost, now):
        self.level = min(self.capacity, self.level + (now - self.updated) * self.rate)
        self.updated = now
        return self.level >= cost

    def take(self, cost):
        self.level -= cost

def try_reserve(buckets, costs, now):
    if not all(bucket.has(cost, now) for bucket, cost in zip(buckets, costs)):
        return False
    for bucket, cost in zip(buckets, costs):
        bucket.take(cost)
    return True
```

Reserve across all buckets or none, so a request never holds input quota while waiting for output quota. After the response, settle the difference between reserved and actual tokens, refunding the surplus or charging the excess. Reserving the maximum output is safe but leaves capacity idle. Reserving a high percentile of observed output uses more of the quota and accepts an occasional `429`. Give reservations an expiry, so a crashed worker does not leak them. Across many workers, either run one central limiter with atomic updates or hand out static shares, which strands capacity when load is uneven.

### Concurrency and admission

- Put a semaphore on each provider and model, and a fan-out cap on each run ([parallel agents and subagents](../04-03-parallel-agents-subagents/README.md)).
- Adapt the limit: raise it slowly while healthy and cut it sharply on `429`s or rising latency.
- Bound every queue. If the expected wait exceeds the request's deadline, reject immediately.
- Give interactive work priority over batch, and give tenants weighted shares so that one cannot starve the rest. See [rate limits, quotas, priority classes and admission policies](../../ai-infrastructure-and-llm-systems/05-07-rate-limits-and-priorities/README.md).
- Watch for nested permits. If parents hold permits while waiting for subagents that need permits from the same pool, every permit can end up with a waiting parent. Release while waiting, or use separate pools per depth.

### Circuit breakers

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open : error share above threshold
    Open --> HalfOpen : cool down elapsed
    HalfOpen --> Closed : probes succeed
    HalfOpen --> Open : a probe fails
```

Count server errors and timeouts, not your own invalid requests. A burst of `429` usually means slow down rather than fail over, unless it persists. Require a minimum request volume before opening, so two unlucky calls do not trip it.

### Fallbacks are not transparent

Define a fallback chain per task class and [evaluate each route](../06-07-regression-testing/README.md) before it can take traffic. Moving to another model changes tool-call behaviour and message format, tokeniser and context window, and starts with a cold prompt cache. It may also change data residency and retention terms. Quota on the secondary must exist before the incident.

Do not splice one model's partial answer onto another's. Either fail over only before the first token, or restart and tell the client to discard what it received. Keep history in a provider-neutral form and translate it in an adapter.

```mermaid
flowchart TB
    Q["Call with priority and deadline"] --> A{"Admit?"}
    A -->|"queue too long"| X["Reject early with retry hint"]
    A -->|"yes"| L{"Quota reserved?"}
    L -->|"no"| W["Bounded priority queue"]
    W --> L
    L -->|"yes"| B{"Primary breaker allows the call?"}
    B -->|"yes"| P["Primary model"]
    B -->|"no"| F{"Evaluated fallback<br/>with spare quota?"}
    P -->|"server error or timeout"| F
    F -->|"yes"| S["Fallback model"]
    F -->|"no"| D["Degrade: pause batch,<br/>drop optional calls, smaller model"]
    P --> T["Settle actual tokens"]
    S --> T
```

Decide the degradation order before you need it: pause batch work, skip optional calls such as self-review, shrink context, route to a smaller evaluated model, then queue or refuse with an honest message.

## Worked example

### Which limit binds

[SIMULATED] Assume limits of 600,000 input tokens, 80,000 output tokens and 500 requests per minute. A call averages 8,000 input and 600 output tokens and takes 6 seconds. A run makes 12 calls.

```text
input limit     : 600,000 / 8,000 =  75 calls per minute   (binds)
output limit    :  80,000 /   600 = 133 calls per minute
request limit   :                   500 calls per minute
throughput      : 75 / 12         = 6.25 runs per minute
calls in flight : (75 / 60) x 6   = 7.5

if each call reserves a 4,000 token maximum output and is never refunded:
output limit    :  80,000 / 4,000 =  20 calls per minute   (now binds)
```

Over-reserving cut admitted throughput from 75 to 20 calls per minute without any change in the provider's limits. A run that fans out to 10 subagents also asks for 80,000 input tokens at once, about 13% of a minute's budget in one burst.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Reserve maximum output | No overshoot | Idle quota |
| Reserve typical output | Higher throughput | Occasional `429` |
| Central limiter | Accurate sharing | Extra latency and a critical dependency |
| Static per-worker shares | No coordination | Stranded capacity |
| Same model in another region | Similar behaviour | May share a failure cause |
| Different provider | Independence from one vendor | Behaviour drift, a second integration and compliance work |
| Early rejection | Predictable latency | Errors users can see |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Storm of `429`s | No client-side limiter, synchronised retries | Your reservations against provider usage | Limiter, jittered retries |
| One tenant starves others | Single first-in, first-out queue | Tokens by tenant | Weighted shares and per-tenant caps |
| Throughput far below quota | Maximum-output reservations or leaks | Reserved against used tokens | Settle on response, expire leases |
| Workers blocked with nothing in flight | Nested permit deadlock | Who holds permits and who waits | Separate pools, release while waiting |
| Fallback fails too | Full surge moved to an undersized secondary | Secondary quota and ramp | Shed load first, shift gradually |
| Quality drops unnoticed during an incident | Fallback route never evaluated | Success rate by model | Evaluate routes, tag each response with its model |
| Breaker flaps | Small samples or short cool down | State transitions over time | Minimum volume and longer cool down |

## Build it yourself

Simulate a provider with a tokens-per-minute limit and an outage switch. Run agents with fan-out through your limiter and breaker.

1. Compare maximum-output reservation with settle-on-response.
2. Inject a two-minute outage with an undersized fallback.
3. Add one tenant that submits ten times more work than the others.

Measure the share of `429`s, completed runs, tokens per tenant, fallback traffic and time to recover.

## Check your understanding

1. **Why reserve before calling?** Cost is unknown until afterwards, and without reservation concurrent callers all pass the check.
2. **How can concurrency rise while the request rate is flat?** Calls take longer, and in-flight work is rate multiplied by duration.
3. **Why is provider fallback not transparent?** Behaviour, formats, context window, cache state and data terms all differ.
4. **What is the half-open state for?** Testing recovery with a small amount of traffic.
5. **How can fan-out deadlock a semaphore?** Parents hold every permit while waiting for children that need one.
6. **What should happen to batch work in a shortage?** Pause it first, because nobody is waiting on it interactively.

## Related topics

- [Retries, timeouts, cancellation and failure recovery](../07-04-retries-timeouts-recovery/README.md)
- [Model selection and routing based on task requirements](../07-06-model-routing/README.md)
- [Agent synchronisation, contention, deadlocks and coordination failures](../04-09-coordination-failures/README.md)
- [Rate limits, quotas, priority classes and admission policies](../../ai-infrastructure-and-llm-systems/05-07-rate-limits-and-priorities/README.md)
- [Admission control, queueing and backpressure](../../ai-infrastructure-and-llm-systems/03-10-admission-control-backpressure/README.md)

## Further reading

- Michael Nygard, "Release It!", Pragmatic Bookshelf.
- Beyer, Jones, Petoff and Murphy (eds.), "Site Reliability Engineering", O'Reilly, 2016, chapter "Handling Overload".
