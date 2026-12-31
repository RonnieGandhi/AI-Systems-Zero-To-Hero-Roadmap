One slow dependency can take down every service that calls it, because their threads pile up waiting. A circuit breaker notices and stops calling. The state machine takes two minutes to draw, so the interview is really about everything around it.

> **The answer in 30 seconds.** Put a breaker inside each caller, one per dependency endpoint. Open it when half of recent calls fail or most are slow, fail fast for 30 seconds, then let a few probes through. Pair it with timeouts and a concurrency limit, and keep all decisions local.

## Functional requirements

1. Wrap outbound calls with closed, open and half-open behaviour.
2. Trip on failure rate or slow-call rate, with settings per endpoint.
3. When rejecting, run a fallback the caller chose, or return a clear error.
4. Limit how many calls to one dependency run at once.
5. Show each breaker's state and let an operator force it open or closed.

**Out of scope:** service discovery, load balancing and rate limiting callers. Those are neighbours, not the breaker. A rate limiter caps what others send you, while a breaker stops what you send to something that is failing.

**Ask before designing:** is this a library for one language or protection for a polyglot fleet, what may each endpoint return when its dependency is down, and which calls are safe to retry?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Overhead | Under 1 µs per call | In memory, no network lookup |
| Reaction | Open within 5 s when errors come back fast | A short window and a low minimum sample |
| Availability | The breaker never adds an outage | No central service on the request path |
| Recovery | Probe after 30 s, without a flood | Limited, jittered probes |
| Safety | A rejected write never reports success | Fallbacks chosen per endpoint |

## Capacity estimates

Take 500 services, about 5,000 caller-to-endpoint pairs, 10 instances per caller and 10 million calls a second.

| Estimate | Working | So what |
|---|---|---|
| Breaker objects | 5,000 × 10 = 50,000 | About 50 MB across the whole fleet at 1 KB each |
| CPU | 10M calls × 1 µs = 10 cores in total | Free, if it stays in process |
| Central checks | 10M extra network calls a second | Rules out a central breaker |
| Metric series | 50,000 objects × 5 = 250,000 | Monitoring is what grows first |

The sentence to say: **the breaker decides locally on every call, and shares state only so humans can see it.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Breaker | State, generation, retry time, probes in flight | Dependency and endpoint |
| Window | Outcomes of recent calls and two running totals | Inside the breaker |
| Policy | Thresholds, wait time, bulkhead size, fallback | Dependency and endpoint, from a config store |
| Override | Forced state, who set it, why, expiry | Breaker name |

All runtime state is in process memory and dies with the process, which is fine: a new instance starts closed and learns within seconds. Only policy and overrides are durable.

```
Breaker
  state      CLOSED | OPEN | HALF_OPEN
  generation int, increases on every state change
  retryAt    monotonic time, used while OPEN
  wait       30 s, doubling to 300 s
  ring[100]  each slot: failed (bit), slow (bit)
  n, head, failedCount, slowCount
  probes, probeSuccesses
```

## API design

```
breaker("payment:/charge").call(request, fallback)

Policy
  window: last 100 calls      min_calls: 20
  failure_rate: 50%           slow_rate: 80%     slow_after: 2 s
  open_for: 30 s              probes: 5
  attempt_timeout: 3 s        total_deadline: 10 s

POST /breakers/{name}/override   {state: open | closed | auto, reason, expires}
```

Count 5xx responses, timeouts and connection errors as failures. Do not count a 400 or 404: your bad request says nothing about the dependency's health. A rejection should be a distinct error type, so the caller can tell "we never sent it" from "we sent it and do not know".

## High-level design

### Where does the breaker live?

| | Library in the caller | Mesh sidecar | Central breaker service |
|---|---|---|---|
| Knows | Endpoints, business meaning, fallbacks | Hosts and status codes | Everything, late |
| Extra hop | None | A local one | A network call |
| Per language | One library each | Works for all | One client each |
| Choose it for | Fallbacks and slow-call rules | Ejecting one bad host | Avoid |

**My advice:** a library for the decision that needs business knowledge, plus the mesh's outlier detection to drop a single broken host. Check the names: what Envoy calls "circuit breaking" is mostly a limit on connections and requests.

### Draw this

```board
group blue Inside one caller instance: app breaker bulkhead retry

app [0,0] white: Application code | picks the fallback
breaker [1,0] green: Circuit breaker | window of last 100 calls | closed, open, half-open
bulkhead [2,0] blue: Bulkhead | 20 permits per dependency | full means reject
retry [3,0] blue: Retry and timeout | idempotent calls only | backoff with jitter
dep [3,1] white: Dependency | may be slow or down
fallback [1,1] red: Fallback | cached, default, or error
metrics [2,1] purple: Metrics | state, rejects, fallbacks
config [0,1] yellow: Config store | policies, overrides

app -> breaker
breaker -> bulkhead
bulkhead -> retry
retry -> dep
breaker !> fallback: open
breaker ..> metrics
config ..> breaker
```

Build it in this order:

1. **A timeout** on the call. Without it nothing else works.
2. **The breaker** with its three states.
3. **A bulkhead** so one dependency cannot take every thread.
4. **Retries** inside, within one deadline.
5. **Fallback, metrics and overrides.**

### One call, end to end

1. The code calls the payment service through the breaker named for that endpoint.
2. The breaker checks overrides and state. If open, it runs the fallback at once and nothing is sent.
3. It takes a bulkhead permit. If none is free, it rejects without waiting.
4. It sends the request with an attempt timeout of 3 s, capped by whatever remains of the 10 s deadline.
5. A retriable failure on an idempotent call waits a random backoff and tries again.
6. The final result is classed as success, failure or ignored, plus slow or not, and recorded once.
7. The permit is released in a `finally` block, so an exception cannot leak it.

## Deep dives

### What exactly trips it?

**The obvious approach** counts consecutive failures and opens at five. A dependency failing 60% of the time may never produce five in a row, and five unlucky calls can cut off a healthy one.

**Instead**, track a rate over a window:

```diagram
            failure rate or slow rate over limit
  CLOSED ------------------------------------------> OPEN
    ^                                                |  ^
    |                                        30 s    |  |  a probe fails
    |                                                v  |
    +------------- 5 probes succeed -------------- HALF-OPEN
```

Keep a ring of the last 100 outcomes and two totals. Each new result subtracts the slot it overwrites and adds itself, so the update costs the same however large the window is. Calculate **two rates separately**: failures, and calls slower than 2 s. A call can succeed and still be slow, and slowness is what exhausts threads.

Require at least 20 calls first, or one failure out of one call opens the circuit. For quiet endpoints, use a time window, such as 60 one-second buckets, so last week's outcomes do not decide today.

**The trap:** an outcome is recorded when a call *finishes*. If the dependency hangs, three 3-second attempts mean about 9 seconds pass before the first failure is counted. Only the timeouts and the bulkhead protect you in that gap.

### How do you recover without flooding the dependency?

**The obvious approach** closes the circuit after 30 seconds. All traffic returns at once to a service that may have just restarted with cold caches, and it falls over again.

**Instead**, admit exactly 5 probes and reject the rest. The two operations that matter must be atomic:

```
admit():
    if state is OPEN and now >= retryAt: move to HALF_OPEN
    if state is OPEN: reject
    if state is HALF_OPEN and probes == 5: reject
    if state is HALF_OPEN: probes += 1
    return ticket(generation)

record(ticket, outcome):
    if ticket.generation != generation: return     -- from an older state
    if state is HALF_OPEN:
        if outcome is ignored: probes -= 1
        else if outcome is failed or slow: open(wait = min(2 * wait, 300 s))
        else if ++probeSuccesses == 5: close, clear window, wait = 30 s
    else if state is CLOSED:
        add to window
        if n >= 20 and (failed/n >= 50% or slow/n >= 80%): open(wait)
```

Every state change bumps the generation and resets the probe counts. Without that check, a call started before the circuit opened can finish 40 seconds later and be taken for a probe result, closing or reopening the circuit on old news.

Claim probe slots atomically, or a hundred waiting threads all become "the probe". Use a monotonic clock, so a time correction cannot close or freeze a circuit.

Admitting by count rather than by percentage matters at high traffic. Letting 10% of 1,000 calls a second through would send 100 requests a second into a service that may still be sick. Five probes send five, however busy the caller is. The other calls get the fallback while the probes are in flight.

**What breaks:** 10 instances send up to 50 probes into a recovering service. Add jitter to the wait so they do not arrive together. A probe that hangs would hold its slot forever, which is one more reason every attempt has a timeout.

### Why do you still need a bulkhead and timeouts?

**The obvious approach** trusts the breaker to handle slowness. But a dependency that answers in 1.9 s is slow enough to hurt and not slow enough to trip. Concurrent calls equal rate times latency:

- Healthy: 200 calls/s × 0.05 s = 10 in flight. Grant 20 permits.
- Slow: 200 calls/s × 1.9 s = 380 wanted. Only 20 run, so about 10 calls a second get through and the rest are rejected at once.

The rest of the service keeps its threads. A bulkhead rejection is *your* limit, so do not record it as a dependency failure, and hand back any half-open probe slot it held.

| Bulkhead | Gives you | Costs |
|---|---|---|
| Semaphore | Cheap limit on the calling thread | Relies on the client's own timeout to free it |
| Separate thread pool | Caller can walk away on time | Context switches, and a pool per dependency |

Use a semaphore with async or well-behaved clients. Set timeouts in layers: connect 500 ms, one attempt 3 s, whole request 10 s. Pass the remaining deadline downstream, so a service three hops away stops working on a request its caller has already given up on. Also put a timeout on waiting for a pooled connection, which is the one people forget.

> Read [Circuit Breakers](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) and [Backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

### Do retries go inside or outside the breaker?

**The obvious approach** wraps a retry loop around everything. It keeps hammering a breaker and can multiply load during the worst minute. If three layers of services each try three times, the bottom one sees 27 attempts.

**Inside** is the default. `breaker(retry(call))` means one logical call is one outcome, and an open circuit makes zero attempts. The price is slower detection, because the breaker sees one outcome for three attempts.

Keep retries tight:

```
retry only if the call is idempotent and the error is retriable
wait = random(0, min(cap, base * 2^attempt))        -- full jitter
stop if the remaining deadline is shorter than one attempt
spend a token from the retry budget, or give up
```

The budget is a small token bucket: each first attempt adds 0.1 of a token and each retry spends one. Retries can then never exceed about 10% of traffic, however bad things get.

Count the retry budget per dependency, not per request. A per-request limit of three still triples the load when every request is failing, which is exactly when the dependency can least afford it.

**What breaks:** a timed-out write may have succeeded. Retrying it without an idempotency key can charge a card twice.

> Retrying writes safely needs [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### What do you return when it is open?

**The obvious approach** catches the error and returns something empty. An empty balance or "no fraud found" is worse than an error. Decide per endpoint:

| Endpoint | Fallback |
|---|---|
| Product recommendations | Cached list, then popular items |
| Profile picture | Default image |
| Price or stock check | Recent cache with a strict age limit, else error |
| Fraud or permission check | Fail closed, or a stricter rule |
| Charge a card | Fail with a clear error |

Write the fallback where the business meaning is known, in the calling code. Give it an age limit in the signature, such as "cached price no older than 60 s", so nobody serves yesterday's number by accident. A fallback that calls another service needs its own breaker, and it should not call a third one after that.

Never invent success for a write. You may accept it for later only if you save it durably and tell the user it is *pending*. A charge that was sent and timed out is neither: report it as unknown and check it with the same idempotency key.

A fallback that always works hides the outage. Alert on fallback rate and cached-data age.

### What breaks, and what happens next?

| Failure | What happens | How you recover |
|---|---|---|
| Dependency down, errors fast | Open within seconds, fallbacks served | Probes close it when it returns |
| Dependency hangs | Permits fill, extra calls rejected | Timeouts fail the calls, then the breaker opens |
| Threshold too low | Healthy calls rejected | Minimum sample, flap alerts, override |
| Config store down | Nothing on the request path | Keep the last known policy |
| Metrics pipeline down | Breakers work, you cannot see them | Alert on missing data, not only on bad data |
| Fallback dependency fails too | Errors reach users | Give the fallback its own timeout and limit |
| Forced state forgotten | Endpoint stays cut off or unprotected | Overrides carry an expiry |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Local state | No extra hop or single point of failure | Instances disagree briefly |
| Low threshold | Faster protection | Self-inflicted outages from a blip |
| Retries inside | No retry storm when open | Slower detection |
| Bulkheads | Damage stays contained | Some calls rejected under bursts |
| Library over mesh | Endpoint rules and fallbacks | A library per language |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Store breaker state in Redis" | Decide in memory, publish state for dashboards |
| "The breaker handles slow services" | Timeouts and bulkheads do, until outcomes arrive |
| "Retry until it works" | Bounded, jittered, idempotent, within a deadline |
| "Return the cached response" | Say for which endpoints, and how old |
| "One breaker per service" | Per endpoint, so a broken report page does not block checkout |
| "Half-open lets traffic back" | It admits a fixed number of probes |

**How deep to go:** with one to two years of experience, the three states, thresholds, timeouts and fallbacks are enough. Seniors should bring up bulkheads, retry ordering and probe storms unprompted.

## 60-second recall

- **States:** closed, open for 30 s, half-open with 5 probes.
- **Trip:** 50% failed or 80% slow, after at least 20 calls.
- **Order:** breaker, bulkhead, retry, timeout, call.
- **Scope:** per caller instance, per endpoint.
- **Safety:** atomic probe slots, ignore results from an older generation.
- **Fallback:** degrade reads, fail writes honestly.
- **Line to remember:** slow hurts more than down.

:::depth Senior | Should instances share breaker state? | Usually not, because they are all looking at the same dependency.
Each of 10 instances opens at a slightly different moment. That is fine: they converge within seconds.

Three options exist. **No coordination** is simplest and my default. **A shared store** gives one view but adds a dependency to every call, and you must decide what happens when it fails. **Pushing hints** from a control plane or gossip lets peers open early without blocking any request.

Share state when traffic per instance is so low that each one needs minutes to collect 20 samples. An endpoint with 1 call a second spread over 10 instances gives each one 20 samples only after 200 seconds. Even then, treat the hint as advice and keep the local breaker in charge. A central "open" caused by one badly connected instance would cut off the whole fleet.

For dashboards, each instance publishes its state every few seconds, off the request path.

Watch for one instance that stays open while the rest are closed. That usually points at its own network or connection pool, which is worth an alert of its own.
:::

:::depth Senior | Changing thresholds without causing an outage | A breaker is a switch that can turn off your own product.
Roll a new policy out to one instance first, or run it in **shadow mode**: record when it would have opened, but keep calls flowing. Compare with real incidents.

Policies live in a config store and are cached locally. If the store is down, keep the last known policy. The request path never waits on it.

Set thresholds from data. If an endpoint normally fails 2% of calls and spikes to 15% during deploys, a 10% threshold will open on every release. Set the slow threshold above the normal 99th percentile, not the median.

Manual overrides need an owner, a reason and an expiry. Watch the **flap rate**: a circuit that keeps opening and closing usually has a threshold too close to the dependency's normal error rate.

Record who changed a policy and when, so an incident review can line it up against the first rejection. Show active overrides on the main dashboard so nobody forgets them.
:::

:::depth Senior | Where the mesh ends and the library begins | One ejects bad hosts, the other understands bad endpoints.
If one of 20 hosts is broken, an endpoint breaker sees about 5% failures and never opens. Outlier detection in the sidecar ejects that host after repeated errors and tries it again later. It caps the share of hosts it may eject, so a bad deploy cannot empty the pool.

The library handles what a proxy cannot see: a slow threshold per endpoint, which errors matter and what to show the user.

Do not let both retry. Pick one layer to own retries, or attempts multiply silently. More in [gateways and load balancing](/system-design/technologies/gateway-and-load-balancing), and in the [load balancer](/system-design/problems/30-load-balancer) problem.

A worked case: one endpoint runs a slow report query while the rest of the service is healthy. The proxy sees healthy hosts and keeps routing. The library opens only the report breaker, shows a cached report and leaves every other endpoint alone. Name which layer handles which failure and the interviewer has nothing left to push on.
:::

:::depth Senior | Proving it works before you need it | An untested breaker is usually misconfigured.
Three tests cover most mistakes. Kill the dependency and check that the circuit opens and the fallback is served. Add latency without errors, say 2.5 s on every call, and check that the slow rate trips it and threads stay flat. Then restore the dependency and watch the probes close it without a new spike.

Also test under normal peak load that nothing opens. A bulkhead sized from average traffic rejects healthy bursts.

In unit tests, inject the clock, or you will sleep 30 seconds per test. Run a concurrency test that starts 100 calls at the moment of half-open and assert that exactly 5 reach the dependency. That single test catches the most common implementation bug.

Run the latency test in a staging environment regularly, since a client library upgrade can quietly change a default timeout.
:::

:::depth Staff | When many breakers open together | That is usually one shared cause, not many problems.
If 30 services open their breakers to the same database proxy within a minute, one alert should name that dependency. Group alerts by target.

Also look at what the fallbacks do. If every caller falls back to the same cache or secondary service, the outage moves there and takes it down too. Capacity-test the fallback path, and give it its own bulkhead.

A breaker protects callers. The dependency still needs its own defence, shedding load and rejecting early, because a caller with no breaker or a badly set one will keep sending.

At 10 times the scale, CPU is still fine. Metrics are not: 2.5 million series. Aggregate by dependency, and keep per-instance detail only for breakers that are not closed. See [observability](/system-design/core-concepts/29-observability-and-distributed-tracing).

Also plan the recovery. All those breakers probe on similar timers, so jitter and a growing wait keep them from arriving as one wave.
:::
