One slow dependency can take down a service that is otherwise healthy. Callers keep waiting, threads and connections pile up, and requests that never needed that dependency start failing too.

> **The answer in 30 seconds.** Give every request a deadline and spend it carefully. Retry only failures that are safe to repeat, with backoff, jitter and a cap. Put a circuit breaker in front of each dependency so you stop calling one that is clearly unwell, and give each dependency its own concurrency limit (a bulkhead) so it cannot use up everything you have.

## Why it matters

Picture a gateway with 200 worker threads. It calls checkout, login and recommendations. Recommendations is the least important of the three, and it starts taking 30 seconds to answer. At 20 recommendation calls a second, all 200 workers are stuck on it after 10 seconds. Checkout is now down, although nothing is wrong with checkout.

Returning an error is not enough. The caller has to stop spending resources on work that will not succeed, or on work whose user has already given up.

Four tools protect four different things:

| Tool | What it limits | The question it answers |
|---|---|---|
| Deadline | Elapsed time | How long is this request still worth working on? |
| Retry | Extra attempts | Is trying again likely to help, and is it safe? |
| Circuit breaker | Calls to a failing dependency | Should we even try right now? |
| Bulkhead | Concurrent calls per dependency | How much of us can this dependency hold hostage? |

None of them makes a broken dependency work. They keep the damage to the features that truly need it.

Apply them per dependency, and per operation where behaviour differs. A health check and a payment capture should not share one failure budget.

## How it works

### The order of one outbound call

The order matters. A call should pass through these steps:

1. **Read the caller's deadline.** Pass the remaining time down with every RPC. If there is not enough left to do useful work, fail now.
2. **Take a permit for this dependency.** A semaphore, connection pool or separate executor. Bound the wait for a permit too, or you have just moved the pile-up into a queue.
3. **Ask the breaker.** Before each attempt, including retries. If it is open, fail at once.
4. **Make one attempt with its own timeout.** The timeout must fit inside the remaining budget.
5. **Retry only an eligible failure.** The backoff comes out of the same deadline.

```python
def call(dep, request, deadline):
    for attempt in range(1, dep.max_attempts + 1):
        if not dep.permits.acquire(timeout=0.01):
            raise Overloaded(dep.name)
        try:
            budget = min(dep.attempt_timeout, deadline - now())
            if budget <= 0:
                raise DeadlineExceeded()
            if not dep.breaker.allow():     # last check, so a probe slot is not wasted
                raise CircuitOpen(dep.name)
            result = dep.send(request, timeout=budget)
            dep.breaker.record_success()
            return result
        except Retryable:
            dep.breaker.record_failure()
            if attempt == dep.max_attempts:
                raise
        finally:
            dep.permits.release()
        delay = random.uniform(0, min(2.0, 0.1 * 2 ** (attempt - 1)))
        if now() + delay >= deadline:
            raise DeadlineExceeded()
        sleep(delay)
```

The permit is released before sleeping. A caller that is backing off should not occupy capacity.

### Deadlines beat timeouts

A timeout applies to one attempt. A deadline applies to the whole request. A gateway with a 500 ms budget cannot run three attempts of 500 ms each and still call itself bounded. If the first attempt used 120 ms and you then wait 60 ms, only 320 ms is left, including the time to handle the response.

### Retries: backoff and jitter

Exponential backoff doubles the wait ceiling on each attempt: 100 ms, then 200 ms, then 400 ms, up to a maximum. Backoff alone is not enough. If a thousand callers failed together, they all come back together. **Full jitter** picks a random wait between zero and the ceiling, which spreads them out.

Retries multiply work. With 3 retries, 1,000 requests a second can become 4,000 attempts a second, just when the dependency has the least spare capacity. It compounds across layers. If the client, gateway and service each make 4 attempts, one user action can reach the database 64 times. Retry at **one layer**, the one that understands the operation.

### Which failures to retry

| Outcome | Retry? | What keeps it safe |
|---|---|---|
| Connection refused | Usually, on another healthy instance | The same idempotency key, within the deadline |
| `429` or `503` | Only if the operation allows it | Honour `Retry-After`, back off with jitter, cap attempts |
| Timeout on a write | The outcome is **unknown** | Check status, or repeat the identical command with the same key |
| `400` or `403` | No | Retrying cannot fix a request that is wrong |

The third row is where money is lost. A charge that timed out may have gone through. Never create a new payment id for the retry. The server has to remember the key for as long as a retry or replay can arrive, so a cache entry that lasts a minute is not enough. [Idempotency and exactly-once effects](/system-design/core-concepts/34-idempotency-and-exactly-once-effects) covers that contract.

### The circuit breaker

```board
title: Circuit breaker states
closed [0,0] green: Closed | calls pass through | outcomes are recorded
open [1.5,0] red: Open | fail fast | nothing is sent
half [3,0] purple: Half-open | a few trial calls
fallback [1.5,1] yellow: Fallback | cached value or | an honest error

closed -> open: too many failures
open ..> half: cooldown ends
half -> closed: probes pass
half !> open: probe fails
open -> fallback
```

| State | What the caller does | How it leaves |
|---|---|---|
| Closed | Sends calls and records outcomes over a recent window | Failure or slow-call rate crosses the threshold |
| Open | Rejects at once, or runs a fallback | A cooldown expires |
| Half-open | Lets a small number of probes through | Sustained success closes it, a failure reopens it |

Three settings decide whether it behaves:

- **A minimum sample.** "50% failures" must not trip because an idle endpoint saw two calls and one failed. Require, say, 20 calls in the window.
- **What counts as failure.** Timeouts, refused connections and most 5xx responses count. A `404` for a missing item is a correct answer and does not.
- **Slow calls.** A dependency that answers correctly in 8 seconds is hurting you. An error-rate breaker never notices, so count calls over a latency limit too.

Keep breaker state inside each caller instance. Different instances see different network paths, and a shared breaker store would add one more dependency to every failure decision. The [circuit breaker design](/system-design/problems/85-circuit-breaker) covers the case where you also need fleet-wide configuration.

### Fallbacks need a product decision

A fallback is a different answer, and someone has to agree it is acceptable. Recommendations can show a list cached an hour ago. An account balance cannot silently show an old number. A failed charge must return "pending" or "failed", never a made-up success.

### The bulkhead

A ship is divided into compartments so one leak does not sink it. Here each dependency gets its own limit.

```diagram
                        API gateway
              +--------------+---------------+
              |                              |
     payment pool: 10 permits        order pool: 20 permits
              |                              |
     payment service                 order service
     slow or down                    healthy

     Payments can hold at most 10 callers. Orders keep working.
```

Size the limit with **Little's law**: calls in flight equals arrival rate times latency. At 200 calls a second and 50 ms each, about 10 are in flight. A limit of 20 leaves room for bursts. If latency rises to 500 ms, holding every call would need 100 slots. The limit keeps it at 20, so the dependency completes about 40 calls a second and the other 160 are rejected quickly. That rejection is the point.

The doubling is a starting point. Size from measured percentiles and bursts, then load test.

| Isolation method | You get | It costs |
|---|---|---|
| Semaphore | A cheap cap on concurrency in one process | Stuck calls still sit on your own threads |
| Separate thread pool | Isolated queueing and scheduling | More memory and context switching |
| Connection pool limit | Bounded sockets | Does nothing for application queues |

No method can forcibly stop arbitrary stuck code. That is why the per-attempt timeout is still required.

## Choosing and trade-offs

| Situation | Use | Skip |
|---|---|---|
| Short network blip on a read | One or two retries with jitter | A breaker tuned to trip on it |
| Dependency down for minutes | Breaker plus fallback | Long retry loops |
| Optional feature shares a process with a critical one | Bulkhead | Trusting one global pool |
| Server says it is overloaded | Back off and shed load | Immediate retry |
| Background job, nobody waiting | Queue with delayed retry | Holding a thread open |

Start with deadlines and timeouts, because nothing else works without them. Add bulkheads where one dependency must not starve another. Add retries only for operations you know are safe. Add a breaker when a dependency fails in long stretches rather than single requests.

A breaker does not replace backpressure. If requests arrive faster than even your fallbacks can finish, memory still grows. That is when a [queue](/system-design/core-concepts/17-message-queues-fundamentals) or outright [load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding) is needed.

Watch the protection itself: breaker state changes, time spent open, rejections, retry counts and how old the fallback data is. [Observability](/system-design/core-concepts/29-observability-and-distributed-tracing) shows how to tie those to a single slow request.

## Failure modes

The protection can become the outage.

| What goes wrong | Why | Fix |
|---|---|---|
| Flapping | Half-open lets too much traffic back and the dependency falls again | Limit probes, require several successes, lengthen repeated open periods |
| Retry storm | Every layer retries during overload | One retry layer, attempt caps, jitter, admission control |
| Invisible outage | Cached fallbacks keep the success rate green | Report dependency errors and fallback use separately |
| Zombie work | The caller gave up, the server is still working | Propagate deadlines and cancellation, and make abandoned writes safe to reconcile |
| Breaker too broad | One bad endpoint or host opens it for everything | Scope it per operation, and eject single bad hosts at the load balancer |

The [payment gateway](/system-design/problems/24-payment-gateway) is the strict case. A provider timeout is an unknown financial result, so you check status with the same key before you retry or switch to another provider.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "We retry on failure" | Which failures, how many times, at which layer, and why it is safe |
| "The circuit breaker handles it" | What the user gets while it is open |
| "Set the timeout to 30 seconds" | Derive it from the caller's budget and the measured p99 |
| "Exponential backoff solves the stampede" | Backoff needs jitter, or callers stay in step |
| "It timed out so the payment failed" | It is unknown until you check |

## 60-second recall

- **Deadline:** one budget for the whole request, passed downstream.
- **Retry:** only safe failures, one layer, capped, full jitter.
- **Breaker:** closed, open, half-open, with a minimum sample and a slow-call rule.
- **Bulkhead:** a limit per dependency, sized from rate times latency.
- **Fallback:** a product decision, never a fake success.
- **Line to remember:** a timeout means unknown.

:::depth Senior | Retry budgets | An attempt cap limits one request. A budget limits the whole fleet.
With "at most 3 retries", a total outage still gives you 4 times the normal load, because every request fails and every request uses all its attempts.

A retry budget caps retries as a share of normal traffic. Keep a token bucket per dependency: each first attempt adds 0.1 tokens, each retry spends 1. In normal running, failures are rare and the bucket has plenty. In an outage, retries cannot exceed about 10% of requests, so 1,000 requests a second becomes at most about 1,100 attempts instead of 4,000.

Give the bucket a small maximum, such as 10 tokens, so a long quiet period does not save up a burst. Add a small floor for low-traffic callers, or a service making two calls a minute can never retry at all.

Use both limits. The per-request cap bounds latency. The budget bounds load. Report when the bucket runs dry, because that is a clear sign the dependency is failing widely.
:::

:::depth Senior | Hedged reads | A second copy of a slow read can cut the tail for a few percent more load.
If one replica is occasionally slow, waiting for it dominates your p99. A hedged request sends the same read to a second replica once the first has taken longer than the usual p95, then uses whichever answers first and cancels the other.

Because only about 5% of requests pass the p95, the extra load is around 5%, not 100%. Work already started on the loser is still spent, so count it.

Two conditions apply. The operation must be idempotent, so use it for reads and not for charges. The slowness must be local to one replica. If the whole tier is overloaded, p95 is a moving target and hedging adds load exactly when you cannot afford it. Cap hedges with a budget, as you do retries, and switch them off when the dependency reports overload. Track how often the hedge wins. If it rarely does, you are paying for nothing.
:::

:::depth Staff | Adaptive concurrency limits | A fixed pool size is a guess about a latency that keeps changing.
A limit of 20 is right for one latency and one instance count. After a release or a resize, it may be far too tight or far too loose.

An adaptive limiter treats concurrency like network congestion control. It tracks the best recent latency as a baseline. While observed latency stays near that baseline, it raises the limit slowly. When latency climbs or requests time out, it cuts the limit sharply. Additive increase with multiplicative decrease is the simplest version.

The server side can do the same and reject early with `503`, giving priority to user traffic over batch jobs and health checks. That needs a way to label request importance and carry it downstream.

The risk is a bad baseline. If the dependency is slow from the start, the limiter learns that slowness as normal. Keep a hard maximum and alert when the limit moves a long way. Start it in observe-only mode and compare its choice with your fixed limit before letting it reject anything.
:::
