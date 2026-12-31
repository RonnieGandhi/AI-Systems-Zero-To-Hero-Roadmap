A rate limiter answers one yes-or-no question before every request your company serves. It has about a millisecond to do it, and many machines must agree on a number that changes on every call.

> **The answer in 30 seconds.** Enforce limits in the gateway. Keep one token bucket per client and rule in Redis, and check and spend it in a single Lua script. Return 429 with `Retry-After`, and decide per endpoint what happens when Redis is unreachable.

The algorithm is the part everyone rehearses. The failure behaviour is the part that gets you hired.

## Functional requirements

1. Limit requests by API key, user, IP and endpoint, with tiers and request costs.
2. Refuse an over-limit request with 429 and say when to retry.
3. Let operators change rules without a deploy.

**Out of scope:** blocking denial-of-service floods at the network level, and billing anyone.

**Ask before designing:** is this limit a promise to customers or only protection for your servers, may short bursts pass, and does one limit have to hold across regions?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Added latency | Under 1 ms at p99 inside one zone | One round trip at most |
| Throughput | 1 million requests per second | Sharded state |
| Accuracy | A limit holds across all gateways while Redis is healthy | One shared, atomic count |
| Rule changes | Live within 30 seconds | Push rules to a local copy |
| Availability | Traffic flows when Redis does not | A failure policy per endpoint |

## Capacity estimates

Take 1 million requests per second, 1 million active clients and 3 rules each.

| Estimate | Working | So what |
|---|---|---|
| Memory | 3 million buckets × about 120 bytes = 360 MB | This is nothing |
| Script calls | 1M per second ÷ a cautious 100,000 per Redis primary | 10 primaries at the limit, so run about 20 |
| Network | 1M calls × about 200 bytes = 200 MB per second | Spread over 20 shards, not a concern |
| Time budget | 1 ms per decision | No call to another region |
| Rules | A few thousand | Every gateway can hold all of them in memory |

Say it aloud: Redis is sized by **operations, not memory**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Rule | Dimension, route, capacity, refill rate, cost, mode, version | Rule id. The rules database is the truth |
| Client tier | Tier and overrides for an API key | API key |
| Bucket | Tokens left and last refill time | `rl:{client}:{rule}` in Redis |
| Rejection event | Client, rule and time, for audit | Client and time, in analytics |

```
PostgreSQL (or MySQL), read by the rules service only
  rules    rule_id PK, tier, route_pattern, dimension, capacity, refill_per_s,
           cost, mode (enforce | log_only), on_failure (open | closed),
           version, enabled
  clients  api_key PK, tier, overrides

Redis, temporary by design
  rl:{key123}:search     hash {tokens, ts}     expires when idle
  rl:{key123}:global     hash {tokens, ts}
```

The braces are a Redis Cluster hash tag. Only the text inside picks the shard, so all of one client's buckets sit together and one script can check them all. Rule precedence is fixed and boring: a client override beats the tier rule, which beats the default.

## API design

```
allow(client, route, cost)    in the gateway -> {allowed, remaining, retry_after}
PUT /admin/v1/rules/{id}
    {capacity, refill_per_s, cost, mode, on_failure}
GET /admin/v1/clients/{key}/usage

HTTP/1.1 429 Too Many Requests
Retry-After: 12
RateLimit-Limit: 100
RateLimit-Remaining: 0
```

A request that costs more than the bucket holds can never succeed. Reject it as invalid instead of telling the client to retry. Send the remaining quota on successful responses too, so a good client can slow down before it is refused.

## High-level design

### Where does the count live?

| | Count in each gateway | One shared count in Redis |
|---|---|---|
| Added latency | Almost none | One network round trip |
| 100 per minute with 20 gateways means | Up to 2,000 per minute | 100 per minute |
| If the store fails | Nothing to fail | You need a fallback plan |
| Choose it for | Protecting one server from overload | Limits you promise to customers or bill for |

**My advice:** keep a shared count in Redis, and use local counting only as a safety net. A local limit silently changes whenever autoscaling adds a gateway, and a customer's quota should not depend on how busy you are.

Sticky routing, where each client always reaches the same gateway, looks like a shortcut. It breaks every time a gateway is added or dies, and the client's count starts again.

### Draw this

```board
group green Request path: gateway redis
group blue Rule distribution: topic rules rulesdb

client [0,0] white: Clients | API key on each call
gateway [1,0] blue: Gateway limiter | rules held in memory | 429 when out of tokens
api [2,0] white: API servers | only allowed requests
local [0,1] red: Local fallback | per-gateway bucket | or fail closed
redis [1,1] green: Redis shards | token buckets | one Lua script decides
topic [2,1] purple: Kafka topic | versioned rule updates
rules [2,2] blue: Rules service | validates changes
rulesdb [3,2] yellow: Rules database | the truth for rules

client -> gateway
gateway -> api
gateway -> redis: check and spend
gateway !> local: Redis down
rules -> rulesdb
rules ..> topic: publish
topic ..> gateway: rule updates
```

Build it up like this:

1. **One server:** a bucket in memory.
2. **Many gateways:** move the bucket to Redis and make the update atomic.
3. **Too much traffic:** shard Redis by client.
4. **Rules change often:** a rules service stores them, and gateways keep a local copy.

The rules database is never on the request path.

### One request, end to end

1. The gateway authenticates the API key, so the limiter counts an identity it can trust.
2. It looks up the matching rules in its own memory: route, tier and any override.
3. It sends one script call to the shard that owns this client, with a timeout of a few milliseconds.
4. The script refills each bucket, checks that all have enough, and spends only if all do.
5. Allowed: the gateway forwards the request and adds the remaining quota to the response.
6. Refused: it returns 429 with `Retry-After` and queues a rejection event without waiting.
7. No answer in time: the gateway applies that route's failure policy.

## Deep dives

### Which algorithm would you pick?

**The obvious approach** is a counter per minute. It breaks at the edge of the window:

| Time | What arrives | Counter 0:00 to 0:59 | Counter 1:00 to 1:59 | Result |
|---|---|---|---|---|
| 0:59 | 100 calls | 100 of 100 | not started | All accepted |
| 1:00 | 100 calls | finished | 100 of 100 | All accepted |

With a limit of 100 a minute, **200 calls get through in about one second**, and neither counter sees a problem.

| Algorithm | How it behaves | Memory per client |
|---|---|---|
| Fixed window | Simple, but allows 2x the limit around a window boundary | One counter |
| Sliding window log | Exact over any rolling window | One entry per admitted request |
| Sliding window counter | Close estimate from two windows | Two counters |
| Token bucket | Allows a set burst, then a steady rate | Two numbers |
| Leaky bucket | Queues requests and releases them at a fixed pace | A queue |

**Pick token bucket.** API clients are bursty, and it lets you state the burst and the rate separately. A bucket holds up to `B` tokens and refills at `R` per second. A request spends tokens or is refused. "100 a second, bursts of 500" is two numbers a customer understands.

Refill is arithmetic, not a timer. Nothing adds tokens in the background. When a request arrives, you add `elapsed × R`, cap at `B`, and then spend.

Choose a sliding window log only if the contract says "never more than N in any 60 seconds". At 100 requests each for 1 million clients, it costs about 6 GB instead of 100 MB. Leave the leaky bucket for smoothing calls to a fragile backend, since a queue adds waiting time.

### Why not just GET and then SET?

Two gateways read "99 used" at the same time. Both decide there is room, both write 100, and 101 requests got through. `INCR` alone fixes a plain counter, but a token bucket must read, compute a refill and write.

Send the whole decision to Redis as a Lua script. Redis runs it without interleaving other commands:

```lua
local cap, rate, cost = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local t = redis.call('TIME')                  -- one clock for every gateway
local now = t[1] + t[2] / 1000000
local s = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(s[1]) or cap          -- no key means a full bucket
local elapsed = math.max(0, now - (tonumber(s[2]) or now))
tokens = math.min(cap, tokens + elapsed * rate)
local ok = tokens >= cost
if ok then tokens = tokens - cost end
local wait = ok and 0 or math.ceil((cost - tokens) / rate)
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('EXPIRE', KEYS[1], math.ceil(cap / rate) * 2)
return { ok and 1 or 0, math.floor(tokens), wait }   -- allowed, remaining, retry after
```

Four details matter. Time comes from Redis, so gateway clock skew cannot mint tokens. Elapsed time is clamped at zero, because a promoted replica may have a slightly different clock. Idle buckets expire after they would be full anyway, so deleting them loses nothing. A refused request spends nothing.

The cost of atomicity is that a slow script blocks its whole shard. Keep it to a few commands with no loop over unbounded data. More patterns are in [Redis patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

### What happens when Redis is down or slow?

**The obvious approach** is to wait for Redis. A shard that stalls for two seconds then stalls every request for its clients, and gateway threads pile up behind it.

Give the call a timeout of a few milliseconds and put a [circuit breaker](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) around it, one per shard so a single sick shard does not switch off the whole limiter. Then choose per endpoint:

| Endpoint | Behaviour | Reason |
|---|---|---|
| Login, payments, password reset | Fail closed, or a very strict local limit | Abuse costs more than an error |
| General reads | Fail open under a local limit | An outage of the limiter should not be your outage |

A local limit has no view of the fleet. Set it near the global limit divided by the number of gateways, or you have just multiplied the quota. This is only approximate. With a limit of 10 and 20 gateways there is no fair integer share, so allowing 1 each admits 20. Say the fallback protects the backend, not the contract.

**The trap:** a timed-out script may still have run. Do not retry it, because that can charge the client twice and adds load to a struggling shard.

**What fails next** is the recovery. Redis replication is asynchronous, so a promoted replica can forget recent spending. A shard that restarts empty hands every client a full bucket, which means one extra burst of `B` each. Size backends to survive that, and close the breaker gradually by probing with a small share of traffic.

### What if one client overwhelms a shard?

**The obvious approach** is to add shards. Sharding spreads clients, not one client's traffic. A single huge customer lands on one primary, and at 200,000 requests a second it is over that primary's budget on its own.

Let each gateway take a **lease** of tokens with one script call and spend them locally:

```
grant = min(requested, floor(tokens))     -- inside the same atomic script
tokens = tokens - grant
return grant

gateway: spend from the local lease; refill when it drops low;
         discard what is left after 1 second
```

With leases of 20, calls to Redis fall by up to 20 times. The long-run rate still holds because tokens are removed before they are spent. Unspent leases can add to a later burst, and a crashed gateway loses its lease. Never hand unused tokens back, since a repeated return would create quota out of nothing.

The cost is stranded tokens. With 50 gateways holding 20 each, 1,000 tokens sit idle, which is useless for a limit of 100. Lease only for large limits, make the batch small near empty, and keep every other client on the one-call path.

For a client that is far over its limit, cache the refusal. If the script says "retry in 3 seconds", the gateway can answer 429 itself for those 3 seconds. An attack then costs you almost no Redis traffic. That is safe for one rule with a fixed cost, so skip it for weighted requests where a cheaper call might still fit.

### How do you change rules without chaos?

**The obvious approach** is for gateways to read the rules database on each request, which puts a database on a 1 million per second path. So gateways keep the current set in memory and receive changes from a topic.

Three mistakes are easy to make here:

- **One shared consumer group.** Kafka then splits the partitions, and each gateway sees only some updates. Every gateway must read the whole topic.
- **Database write, then publish, as two steps.** A crash between them leaves a rule that exists but is never applied. Publish from an outbox row written in the same transaction.
- **Trusting the stream alone.** Load a full snapshot at start-up and refresh it every few minutes, so a missed update cannot last.

Each rule has a version, and a gateway ignores anything older than what it holds. Keep the bucket key stable across versions. If a new limit creates a new key, every client gets a fresh full bucket the moment you tighten a rule. Instead, keep the tokens and let the script cap them at the new capacity.

Ship risky rules in `log_only` mode first: evaluate, record what would have been refused, allow everything. A rule that would reject half your traffic then shows up on a graph instead of in an incident.

> The split between admission decisions and rule distribution is the [Control plane](/system-design/playbooks/control-plane-and-fencing) pattern.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| One Redis primary dies | That shard's clients are on fallback for seconds | Promote the replica, accept a little over-admission |
| Redis shard is slow | A few milliseconds added, then fallback | The breaker opens for that shard only |
| Rules service or database down | Nothing | Gateways keep their last good rules |
| Rule topic lags | A new rule applies late on some gateways | Alert on version spread and refresh the snapshot |
| Bad rule published | A wave of 429s | Roll back to the previous version, or switch the rule to `log_only` |
| Gateway restarts | Its leases are lost | Tokens refill on their own |
| Audit queue down | Missing audit rows | Drop the events and never block the request |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Shared count in Redis | One limit across the fleet | A network hop and a new dependency |
| Token bucket | Bursts allowed, tiny state | No strict "N in any 60 seconds" promise |
| Fail open on reads | The limiter cannot take you down | Over-admission during an outage |
| Token leases | Far fewer Redis calls for hot clients | Stranded tokens |
| Asynchronous Redis replicas | Fast decisions | Recent spending lost on failover |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Store a counter in Redis and increment it" | The check and the spend are one atomic script |
| "Token bucket" with no numbers | State the burst, the refill rate and what the client sees |
| "Fail open for availability" | Say which endpoints must fail closed and why |
| "Each server limits itself" | That multiplies the limit by the server count |
| "One global Redis for all regions" | That adds a cross-region round trip to every request |
| "Retry the Redis call if it times out" | It may have run, so apply the failure policy instead |

**How deep to go:** with one to two years of experience, a token bucket, an atomic shared update and a clear 429 is solid. Senior candidates should bring up hot clients, failure policy, identity and regions unprompted.

## 60-second recall

- **Where:** gateway middleware, rules cached locally.
- **State:** token bucket per client and rule in Redis.
- **Atomic:** one Lua script, using Redis time.
- **Sizing:** 360 MB of state, 1M calls a second, about 20 primaries.
- **Failure:** closed for sensitive routes, bounded open for reads, no retry on timeout.
- **Hot client:** lease small batches of tokens and cache refusals.
- **Honesty:** failover and fallback can over-admit a little.

:::depth Senior | The sliding window counter | Two numbers give you an estimate that is usually good enough.
Keep a count for the current window and the previous one. Estimate the rolling total as `previous × (1 − fraction of current window elapsed) + current`.

With a limit of 100 per minute, 80 in the previous minute and 30 so far, at 15 seconds in the estimate is 80 × 0.75 + 30 = 90. Ten more are allowed. At 45 seconds the previous minute weighs only 25%, so the estimate falls to 20 + 30 = 50.

In Redis this is two keys named by window start, such as `rl:{key123}:search:1710320400`, each expiring after two windows. One script reads both, decides and increments the current one.

It assumes the previous window's requests were spread evenly. If they were bunched at the end, you admit more than a true rolling window would. If they were bunched at the start, you refuse some calls you should allow.

Pick it over a token bucket when the product is written as "100 per minute" and nobody wants to explain burst size. Say "approximate" and offer the log when exactness is required.
:::

:::depth Senior | Several limits on one request | Atomic only works inside one shard.
A request may need to pass a per-key rule, a per-endpoint rule and a per-IP rule. In Redis Cluster, one script can touch several keys only if they share a hash slot.

Name the client's keys with a hash tag, such as `rl:{key123}:search` and `rl:{key123}:global`. The script makes two passes. First it refills every bucket and checks each one. Only if all pass does it spend from all of them. A refused request then costs nothing anywhere, and `Retry-After` is the longest wait among the failures.

The IP limit cannot share that slot, because many keys use one address and one key uses many addresses. Check it first, as a separate call. If a later check refuses the request, the IP has been charged anyway. That is usually acceptable for an abuse limit. Do not promise an atomic decision across shards.

Request cost fits the same script. A report export costs 10 tokens and a health check costs 0, so one bucket expresses "cheap calls are plentiful, expensive ones are not".
:::

:::depth Senior | Which identity do you limit? | An IP address is a poor name for a person.
After login, limit by API key or user. Those survive network changes and cannot be forged without the credential.

Before login you only have weak signals. A mobile carrier or an office can put thousands of people behind one address, so a tight IP limit locks out innocent users. An attacker with a botnet has thousands of addresses, so it barely slows them.

For login, keep two buckets: one per source address and a tighter one per account name. The first slows one machine guessing many accounts. The second slows many machines guessing one account. The second also lets an attacker lock a victim out, so respond with a challenge such as a CAPTCHA instead of a hard block.

Read the client address from the hop your own load balancer added. `X-Forwarded-For` arrives from the client and can contain anything, and a limiter that trusts its first entry can be bypassed with one header. For IPv6, limit by prefix, such as /64, since one device can use a huge number of addresses.
:::

:::depth Senior | Telling clients how to behave | A bad 429 contract turns one spike into a train of spikes.
`Retry-After` for a token bucket is `ceil((cost − tokens) / rate)`. With 0 tokens, a cost of 10 and a rate of 2 a second, that is 5 seconds.

If a thousand clients are refused together and all wait exactly that long, they return together. Ask SDKs to add random jitter and to back off further after repeated refusals.

Use 429 for "you sent too much" and 503 for "we are overloaded". They mean different things to a client, and to your alerts. A 429 caused by your own fallback mode should be counted separately, or an outage looks like customer abuse.

Do not let retries bypass the limit's purpose. A client that ignores 429 and retries in a tight loop should cost you a local refusal at the gateway, not a Redis call each time.

Finally, publish the limits. Customers design around numbers they can read, and support tickets drop when the headers show remaining quota on every response.
:::

:::depth Staff | A global limit across regions | Divide the quota ahead of time, or accept overshoot.
With a limit of 1,000, give the US 500, Europe 300 and Asia 200. Each region enforces its own share with no cross-region call, and the total can never pass 1,000. The price is that one region can refuse requests while another has spare quota.

A background job can move shares slowly. Shrink one region first, wait until it has applied the new rule, then grow another. Doing it in the other order briefly allows more than 1,000.

The alternative is for each region to count alone and exchange usage asynchronously. It uses quota better but overshoots by whatever arrives during the sync gap. With three regions and a 1 second gap, a client sending flat out in all three can get close to three times the rate for that second.

A third option is one home region per client, so their limit has one authority. It costs a cross-region round trip for traffic that lands elsewhere. Which is right depends on whether the limit protects money or only fairness.
:::

:::depth Staff | What to watch | A limiter fails quietly in both directions.
Track decision latency, script errors, timeouts, the share of requests decided by fallback and the rejection rate per rule.

A sudden drop in rejections can mean the limiter is failing open. A sudden rise after a rule change usually means a bad rule, so keep the previous version one click away. Alert when one shard's CPU stands far above the others, which points to a hot client.

Export the rule version each gateway is running. A spread of versions lasting longer than 30 seconds means updates are not arriving, and two identical requests are getting different answers.

Send rejection events to a queue for audit and abuse analysis. Never make the request wait for that write, and sample them during an attack, when one client can produce most of the volume.

Test the failure path on purpose. Block Redis in a staging run and confirm that login fails closed and reads stay up. A fallback that has never executed is a guess.
:::
