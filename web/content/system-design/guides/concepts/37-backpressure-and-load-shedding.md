When work arrives faster than you can finish it, something has to give. If you do not choose what, the system chooses for you: queues grow, every answer arrives late and callers retry.

> **The answer in 30 seconds.** Bound every queue and pool. Where the producer can wait, push back so it slows down. Where it cannot, reject early and cheaply, dropping expired and low-value work first. Watch queue age rather than CPU, and cap retries so a short spike does not become a lasting outage.

## Why it matters

A service that completes 1,000 responses a second is not necessarily delivering 1,000 useful ones. If callers give up after one second and your answers arrive after six, the throughput graph looks great and **goodput**, the work completed in time to matter, is zero.

Take a service that can finish 1,000 requests a second, is offered 1,100, and has clients with a one second deadline.

```
backlog growth      1,100 - 1,000              = 100 requests/s
wait after t sec    100t / 1,000               = 0.1t seconds
every answer late   0.1t = 1                   → t = 10 s
after one minute    100 x 60 = 6,000 queued    → 6 s wait
```

Only 10% over capacity, and within ten seconds everything is useless. Now cap the queue at 200 requests. It holds 0.2 seconds of work. It rejects about 100 requests a second at once, the other 1,000 finish inside their deadline, and the system recovers the moment the burst ends.

Short queues are not always right. A durable queue is valuable when the work must happen eventually and nobody is waiting on a deadline. The harmful case is an invisible, unbounded wait in front of one.

The [flash sale](/system-design/problems/68-flash-sale-system) and [rate limiter](/system-design/problems/02-api-rate-limiter) designs are where interviewers push on this.

## How it works

### Size the wait, then the queue

**Little's law** links the arrival rate `λ`, the mean time in the system `W` and the mean number inside `L`:

```
L = λ x W
```

At 2,000 requests a second and 50 ms each, 100 requests are in flight on average. If one instance safely does 320 a second with 16 workers, nine instances give 2,880 a second and run at about 69% utilisation. With a 200 ms budget for waiting, each instance's queue holds at most `320 x 0.2 = 64` items. That number comes from the budget, not from a guess that sounds large enough.

```ts
function admit(req: Request): boolean {
  if (req.remainingBudgetMs <= 0) return false;
  if (inFlight >= MAX_IN_FLIGHT) return false;
  const fill = queue.length / QUEUE_CAPACITY;
  if (req.priority === "besteffort" && fill > 0.5) return false;
  if (req.priority === "normal" && fill > 0.8) return false;
  return fill < 1; // even critical work stops at the hard bound
}

function nextUseful(now: number): Request | undefined {
  while (queue.length) {
    const req = queue.shift()!;
    if (now - req.enqueuedAt <= MAX_QUEUE_WAIT_MS) return req;
    reject(req, "deadline_exceeded");
  }
}
```

Bound both **count** and **age**. A count alone does not notice a queue that drains slowly. An age check alone does not cap memory during a burst. Reject as early as you can, before parsing the body, checking the session or reading the database. If saying no costs nearly as much as doing the work, rejection is itself an overload.

Look for hidden queues: thread pools, connection pools, async task buffers, client libraries and log shippers. Java's `Executors.newFixedThreadPool` uses an unbounded task queue, so the thread count looks controlled while waiting work and memory grow.

### Three controls that are easy to confuse

| Control | Decides from | The excess caller gets | Where it stops |
|---|---|---|---|
| Rate limit | A caller's quota, even when you are healthy | `429`, ideally with `Retry-After` | A caller within quota can still hit a saturated dependency |
| Backpressure | Free capacity, credits or buffer space | A slower producer, nothing lost | Only works if the producer can wait |
| Load shedding | Current saturation, queue age, priority, deadline | `503`, a thinner response, or a dropped sample | Deliberately loses work, so the product must say which |

A rate limit is about fairness. It does not detect an overloaded service.

### Where each defence sits

```board
title: Overload defence on one request path
group blue Admission: gw adm queue
group green Execution: workers dep

client [0,0] white: Client | jittered retries | honours Retry-After
gw [1,0] white: Gateway | rate limit per key | returns 429
adm [2,0] white: Admission | in-flight cap, deadline | priority, returns 503
queue [3,0] purple: Bounded queue | 64 items, 200 ms | drops expired
workers [3,1] green: Workers | pull when free | prefetch caps in flight
dep [2,1] yellow: Dependency | timeout, breaker | bulkhead

client -> gw
gw -> adm
adm -> queue
queue -> workers: pulled
workers -> dep
```

Work flows down this path and pushback flows up: workers take items only when free, the queue fills, admission starts refusing, and the client backs off.

### Backpressure moves demand, one hop at a time

| Mechanism | How the receiver sets the pace | Where you see it |
|---|---|---|
| Bounded blocking buffer | A put blocks when full | In-process channels, thread pipelines |
| Pull | The consumer asks for the next batch when ready | Kafka polling, SQS, replica fetches |
| Credit or window | The sender stops at zero credits | Flink channels, RabbitMQ prefetch, TCP receive window |
| Reactive demand | The subscriber calls `request(n)` | Java Flow, Reactor, RxJava, Akka Streams |

A bounded buffer at one stage achieves nothing if the next stage has an unlimited one. In a four stage stream job with a slow window stage, the pressure walks backwards:

```
  source           map             window          sink
  [paused]  ──>  [filling]  ──>  [ FULL ]   ──>  [empty]
  lag grows      100 ms later     100% busy       20% busy
  <─────────── credit grants flow right to left ──────────
```

The window stage frees buffers slowly and grants few credits. The map stage cannot send, fills up and grants few credits to the source. The source stops reading. Unread records stay in the Kafka log, where lag grows instead of memory.

The chain must end somewhere that is **allowed to wait**: a database cursor, a retained log, a client that will retry. A public crowd cannot be paused, so the edge must turn pressure into a waiting room or a rejection. With a log, lag is your signal and retention is the hard limit. Fall further behind than retention and records are gone.

Two traps. Blocking while holding a lock or thread that the downstream side needs can deadlock the pipeline, so give waits timeouts. A paused queue consumer may stop renewing its message leases, so messages reappear and get redelivered in a storm. Pause for bounded periods, release leases deliberately and make consumers [idempotent](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

## Choosing and trade-offs

Once you must refuse work, choose by what a lost request costs and whether a late answer is worth anything. These combine: check the deadline first, then priority, then degrade.

| Policy | Rule | Good for | Limit |
|---|---|---|---|
| Priority admission | Refuse best-effort first, keep headroom for critical | Checkout before recommendations | Everything becomes "critical" unless you cap it |
| Deadline expiry | Pass the remaining time budget along, drop expired work | Interactive calls, deep call chains | Every hop must honour it. Pass a duration, not a clock time |
| Newest first under overload | Serve fresh requests, let old ones expire | Clients with short timeouts | Starves old work, wrong for durable jobs |
| Random early drop | Drop probability rises as the queue fills | A smooth curve instead of a cliff | Ignores value, can hit the same caller repeatedly |
| Brownout | Turn off personalisation or freshness, serve cached | Read-heavy products | The degraded path must be built and tested |

A payment or ledger write must never be thrown away silently. Accept it onto a durable path or refuse it clearly, with an idempotency key and a "pending" or retryable status. An old vehicle position, on the other hand, is replaced by the newer one. "Never shed" and "always drop the oldest" are both incomplete without knowing which data you mean.

### Different products, different contracts

| Design | What happens under overload | Lesson |
|---|---|---|
| [API rate limiter](/system-design/problems/02-api-rate-limiter) | Per-key token buckets return `429`. A local fallback covers general reads if Redis fails, payments may fail closed | Fairness and overload protection are separate |
| [Stream processing](/system-design/problems/16-distributed-stream-processing) | A slow operator stops granting credits | Per-channel credit avoids stalling unrelated streams that share a connection |
| [Worker queue](/system-design/problems/31-distributed-worker-queue) | Prefetch caps in-flight jobs, lag drives scaling, broker alarms throttle publishers | Release expired leases in batches |
| [Message broker](/system-design/problems/32-distributed-message-broker) | Consumers pull at their own pace, quotas limit tenants | The log absorbs lag only up to retention |
| [Flash sale](/system-design/problems/68-flash-sale-system) | A waiting room admits about 10,000 users a second from a 500,000 a second burst | A visible long wait beats a hidden backlog |
| [Real-time bidding](/system-design/problems/90-realtime-bidding-system) | No answer inside 30 ms means no bid | Late output is worthless |
| [Real-time chat](/system-design/problems/07-real-time-chat) | Jittered reconnects, digests, resume from history | Never grow an unlimited per-socket queue |

The [durable work](/system-design/playbooks/durable-work-and-scheduling) and [live state delivery](/system-design/playbooks/live-state-delivery) patterns go further, and cheap admission belongs at the [gateway](/system-design/technologies/gateway-and-load-balancing).

## Failure modes

### Retries that outlive the spike

A timeout turns a slow dependency into more load. Three attempts at one layer turns 1,000 requests a second into as many as 3,000. Three layers each trying three times can send 27 calls to the bottom for one user request.

```
delay = random(0, min(cap, base x 2^attempt))     base = 100 ms, cap = 10 s
```

- **Jitter** spreads clients that failed together, so they do not return together.
- A **retry budget** caps the total: retries at most 10% of calls keeps 1,000 originals to 1,100 attempts.
- Retry at **one layer**, only for safe or keyed operations, and honour `Retry-After`.

Without this a system can become **metastable**: the spike ends, the queue is full of expired work, clients keep retrying it, capacity goes on answers nobody wants, and queue age never falls. Adding servers may not break the loop. Shed hard, drop expired work at the head, cap retries, then raise admission gradually.

### Autoscaling is too slow for the first minutes

Demand jumps from 1,000 to 3,000 a second and new capacity takes 180 seconds. With no admission limit, `2,000 x 180 = 360,000` requests pile up. If the bigger fleet does 4,000 a second, only 1,000 is spare after new traffic, so draining takes another 360 seconds. Admission limits refuse the excess during the gap instead.

### Other ways it goes wrong

| Failure | Fix |
|---|---|
| Shedding flips on and off | Start and stop at different thresholds |
| Health checks evict busy hosts | Remove dead hosts, not busy ones, or load moves and cascades |
| Scaling workers overloads the database | Scale the real bottleneck, using queue age or lag as the signal |
| Rejection is expensive under load | Load-test it with every dependency slow |

A [load balancer](/system-design/core-concepts/14-load-balancing-algorithms) spreads demand. It cannot add capacity. On the calling side, use [timeouts, breakers, retries and bulkheads](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

### What to measure

| Signal | Tells you | Do not assume |
|---|---|---|
| Age of the oldest item | The real wait, compare it with the deadline | Lag counts records, not seconds, so store enqueue time |
| Depth and drain rate | 100,000 items is 20 s at 5,000/s and 33 minutes at 50/s | A depth alert works without a rate |
| In-flight and pool saturation | The resource that has run out | 30% CPU means healthy, when the connection pool is full |
| Caller-side p99 and goodput | What users got in time | Server timers include the time spent queued |
| Shed and retry rates | Offered load against admitted load | Fewer errors means recovered |

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Put a queue in front" | A bounded queue, sized from the deadline, with a rule for overflow |
| "Autoscaling handles spikes" | It handles sustained load, admission covers the gap |
| "Retry until it works" | Budgeted retries with jitter at one layer |
| "Rate limiting protects us" | It enforces quotas, shedding reacts to health |
| "CPU is low, so we have room" | Check pools and queue age |
| "Drop requests" | Say which, and what the caller sees |

## 60-second recall

- **Goodput:** only answers inside the deadline count.
- **Little's law:** `L = λW`, so size queues from the wait budget.
- **Backpressure:** when the producer can wait.
- **Shedding:** when it cannot, expired and low-value first.
- **Retries:** jitter, budget, one layer.
- **Signals:** queue age, saturation, shed rate.
- **Line to remember:** refuse early or fail late.

:::depth Senior | The latency cliff near full utilisation | The last 10% of capacity costs ten times the wait.
In the simplest queue model (random arrivals, one server), mean time in the system is the service time divided by `1 − utilisation`.

| Utilisation | Mean time / service time |
|---|---|
| 50% | 2x |
| 80% | 5x |
| 90% | 10x |
| 95% | 20x |
| 99% | 100x |

With 10 ms of service time, 80% busy means 50 ms and 99% busy means a full second. Many workers sharing one queue bend later, and then bend very sharply.

Two uses for this. When someone proposes running at 90% to save money, show that a small traffic rise or the loss of one of ten hosts puts you past the cliff: nine hosts carrying the load of ten at 90% are offered 100%. And when choosing shed thresholds, act well before 100%, because latency has already exploded by then.

It is a sizing intuition and not a prediction. Real arrivals are burstier and real service times have long tails, both of which make it worse. Measure your own distribution and keep headroom for deploys and a lost zone.
:::

:::depth Senior | Adaptive concurrency instead of fixed limits | A fixed in-flight limit is right until the dependency slows down.
You set 64 in flight for a 50 ms service, which allows 1,280 a second. The database degrades and calls take 500 ms. The same 64 slots now complete 128 a second, and each request inside is contending more.

An adaptive limiter treats concurrency like a network congestion window. It tracks the lowest latency seen. While current latency stays near it, raise the limit a little. When latency climbs or calls time out, cut the limit by a fraction. Additive increase with multiplicative decrease is the familiar form.

What it gives you: no hand-tuned number per service, and automatic protection when a dependency changes. What it costs: the limit moves, which makes incidents harder to reason about, and it can be fooled. A mix of 5 ms and 2 s endpoints sharing one limiter makes latency meaningless, so keep separate limits per kind of work. Give it a floor, so a bad latency sample cannot shut the service, and a ceiling that protects memory.
:::

:::depth Staff | Fairness between tenants during overload | Priority alone lets one large customer take everything.
Shedding by request class still fails when one tenant sends 90% of the traffic in the same class. The queue fills with their requests and everyone else is refused at the same rate.

Layer the decision. First class, then tenant within the class.

| Technique | Effect | Cost |
|---|---|---|
| Per-tenant in-flight cap | One tenant cannot hold all workers | Idle capacity if caps are too low |
| Weighted fair queuing | Each tenant drains in proportion to weight | One queue per active tenant |
| Shuffle sharding | A tenant uses a random few hosts, so a bad one hurts few others | More routing state |

Shuffle sharding is the one worth explaining. With 20 hosts and 4 per tenant, there are 4,845 possible sets. Two tenants rarely share all four, so a tenant that floods or crashes its hosts leaves almost everyone with at least some healthy ones, provided clients retry another host within their set.

Make caps work-conserving where you can: a tenant may exceed its share while the system is idle and is squeezed back when others arrive. Report refusals per tenant, or a small customer's outage is invisible inside a global rate of 0.5%.
:::
