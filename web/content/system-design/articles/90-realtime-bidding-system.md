While a web page loads, an auction asks several companies what one ad slot is worth, picks a winner and returns the ad in under 50 milliseconds. There is no time to retry, no time for a distributed lock, and real money rides on every answer.

> **The answer in 30 seconds.** Keep everything the auction needs close to a stateless edge server. Ask all eligible bidders in parallel over warm connections and drop anyone who has not answered in time. Enforce budgets with small local slices, reserved at bid time. Do billing, reporting and fraud analysis after the response.

## Functional requirements

1. Take an ad request from a publisher and send bid requests to eligible bidders.
2. Run the auction with a price floor and return the winning ad, or none.
3. Keep each campaign within its daily budget and spread the spend over the day.
4. Cap how often one user sees an ad, and filter obvious fraud.
5. Record wins and impressions for billing.

**Out of scope:** how bidders compute their bids, campaign management screens, click prediction models and cookie syncing. Say these aloud.

**Ask before designing:** are you building the exchange or the bidder, how hard is the deadline, and how much overspend can the business tolerate? Real systems split the exchange, which runs the auction, from the bidder (DSP, demand-side platform), which holds advertiser budgets. This design covers the exchange plus the budget check a bidder needs, so both halves can be discussed.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | 99th percentile under 50 ms on the server path | Local data, parallel fan-out, a hard timeout |
| Scale | 10 million auctions per second | Stateless edges in many regions |
| Availability | 99.99% | No single shared store on the path |
| Spend accuracy | Overspend within 2 to 5% of budget | Local hard limits plus fast correction |
| Billing | Billable events are not silently lost | Durable capture, dedupe, then reconciliation |

## Capacity estimates

Take 10 bidders per auction, about 1 KB per request, and half of auctions ending in a win.

| Estimate | Working | So what |
|---|---|---|
| Bid requests out | 10M × 10 = 100M per second | Filter bidders before calling them |
| Outbound bandwidth | 100M × 1 KB = 100 GB/s, about 800 Gbps | Compress, and keep requests small |
| Requests in flight | 100M per second × about 30 ms = 3 million | Multiplexed connections, async I/O |
| Wins | 5M per second | Win handling is a large pipeline of its own |
| Auction logs | 864 billion a day × 1 KB = 864 TB | Compress, tier, sample what is not billing |

The sentence to say: **removing one bidder from the average auction saves 10 million calls a second**, so targeting filters pay for themselves.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Auction | Slot, floor, user context, bids, winner | Auction id, in the event log |
| Bidder | Endpoint, targeting filters, rate limit, health | Bidder id, cached on every edge |
| Campaign | Daily budget, pacing rate, frequency limit | Campaign id. The budget database is the truth |
| Budget slice | Money one edge may still spend | Campaign and edge, in Redis |
| User profile | Segments and view counters | User id, in Redis |
| Billing event | A rendered impression and its price | Auction id |

The keys that make the money correct:

```
Regional Redis (fast, can be lost, never the truth)
  user:{id}                    segments
  seen:{id}:{day}              hash of campaign -> rendered views
  slice:{campaign:edge}        micro-dollars left to spend
  resv:{campaign:edge}         hash of auction_id -> reserved amount
  resv_exp:{campaign:edge}     sorted set of auction_id by expiry

Budget database (PostgreSQL)
  campaigns (id, daily_budget_micros, spent_micros, status)
  leases    (campaign_id, edge_id, lease_no, amount_micros, state)
  UNIQUE (campaign_id, edge_id, lease_no)

Billing store
  impressions (auction_id, campaign_id, price_micros, shown_at)
  UNIQUE (auction_id)
```

Store money as integers. Bids are priced per thousand impressions (CPM), so a $3.10 bid costs 3,100 micro-dollars for one impression. The braces in `{campaign:edge}` keep the three budget keys in one Redis Cluster slot, so one script can change them together.

## API design

```
POST /ad            {slot, size, floor, user_ids}   -> ad markup, or 204 no ad
POST {bidder}/bid   {id, imp, device, user, tmax: 35, at: 1}
                                                    -> {price, creative, nurl} or 204
GET  {nurl}         exchange to bidder: you won, at this price
GET  /imp?auction=..&campaign=..&edge=..&price=..&exp=..&sig=..
                                                    the ad was shown: bill this
```

The bid protocol is OpenRTB. `tmax` is how long the exchange waits, counted from its side and including the network, so it is 35 ms here: 5 ms to reach the bidder plus a 30 ms window. `at: 1` means first price, and it matters because OpenRTB assumes second price when you leave it out.

Two rules to say aloud:

- **Never retry a bid request.** The deadline is gone.
- **Always expect tracking calls twice.** Sign every tracking URL, and count each auction id once, because URLs get resent and forged.

## High-level design

### Where does the money check happen?

| | Central counter | Local slices | Count after the fact |
|---|---|---|---|
| Cost per auction | A cross-region call | A local decrement | Nothing |
| Overspend | Almost none | Small and bounded | Large during any lag |
| Failure | Everything waits | One edge stops at its slice | Spend runs away |
| Choose it for | Low volume | Real-time bidding | Reporting only |

**My advice:** local slices. A central check cannot fit into a 2 ms lookup budget from every region. Accept a small, stated error and correct it quickly. If the contract allows no overspend at all, the slices still work, you just hand out less and underdeliver.

### Draw this

```board
group blue Auction path, under 50 ms: pub edge dsp
group purple After the response: log stream budget bill

pub [0,0] white: Publisher page | asks for an ad
edge [1,0] blue: Exchange edge | enrich, filter, auction | late bid = no bid
dsp [2,0] white: Bidders (5 to 20) | warm HTTP/2 pools | 30 ms window
redis [1,1] yellow: Regional Redis | segments, view counts | budget slices
log [2,1] purple: Event log | Kafka, fed from a | local disk spool
stream [3,1] blue: Stream processor | spend and fraud | dedupe by auction
budget [2,2] green: Budget controller | owns the campaign total | refills slices
bill [3,2] yellow: Billing store | reconciles daily

pub -> edge
edge -> dsp
edge -> redis
edge ..> log
log -> stream
stream -> budget
budget -> redis
stream -> bill
```

Build it in this order:

1. **One auction server** that calls bidders in parallel with a timeout.
2. **User data and floors** from a local store.
3. **Events** off the response path, into a log.
4. **Budgets:** slices, pacing and a controller.
5. **Protection:** fraud filters, per-bidder breakers, more regions.

### One ad request, end to end

1. The page asks for an ad. It reaches the nearest region.
2. The edge drops obvious bot traffic, then reads the user's segments and view counts in one round trip.
3. It filters bidders by slot, country and health, leaving about 10.
4. It sends the bid requests together and starts a 35 ms timer.
5. A bidder that wants the slot reserves the price from its budget slice and answers.
6. When all have answered or the timer fires, the edge drops bids under the floor and picks the highest.
7. It returns the creative with a signed impression URL, and writes the auction record to its local spool.
8. The winner gets a win notice. The losers' reservations are released.
9. When the ad renders, the browser calls `/imp`. That event, not the win, is billed.

## Deep dives

### Where do the 50 milliseconds go?

| Step | Budget |
|---|---|
| Request reaches the edge | 5 ms |
| User data, caps, budget, fraud checks | 2 ms |
| Send bid requests | 5 ms |
| Bidder window, including the reply | 30 ms |
| Pick the winner | 1 ms |
| Return the ad | 5 ms |
| **Total** | **48 ms** |

**The obvious approach** is to call each bidder in turn, or to call them all and wait for all of them. In turn, ten bidders at 30 ms each is 300 ms. Waiting for all of them hands your latency to the slowest company on the list.

**Instead**, fan out and collect against one shared deadline:

```
deadline = now + 35ms
calls = [send(bidder, request) for bidder in eligible]
bids = []
for reply in as_completed(calls, until=deadline):
    if reply.price >= floor: bids.append(reply)
cancel(unfinished calls)
return highest(bids) or house_ad
```

There is one timer for the whole auction, not one per bidder, and it never extends. No bids at all is a valid result.

**The trap** is connection setup. A new TCP plus TLS 1.3 handshake is two round trips, about 20 ms at these distances, which leaves a new connection almost no time to bid. Keep HTTP/2 pools open to every bidder, and warm them before a new edge server takes traffic. A deploy that restarts cold edges all at once will lose bids across the fleet, so roll slowly.

The other steps have tails too. Garbage collection pauses on the edge eat the 2 ms of headroom first, so watch edge-side latency separately from bidder latency.

### How do you choose who to call and contain a slow bidder?

**The obvious approach** sends every auction to every bidder. With 100 integrated bidders that is 1 billion requests a second, mostly to companies that will not bid on this slot.

**Instead**, each edge holds an in-memory index of bidder filters: slot size, format, country, publisher and a queries-per-second cap the bidder agreed to. Intersect those before you build any request. Keep sending a small sample of filtered traffic, or a bidder whose strategy changed is shut out forever.

A slow bidder cannot delay the auction, because the deadline is fixed. It can still exhaust your streams and memory. Give each bidder:

- A **concurrency limit**. When it is full, skip that bidder instead of queueing.
- A **circuit breaker**. When timeouts or errors climb, stop calling for 60 seconds, then send a little probe traffic with a tighter 20 ms window, and reopen fully only when it answers.

It loses revenue, and nobody else does. If instead most bidders time out at once, the fault is yours: the edge, its pools or its network. Alert on "auctions with no reply at all" separately.

> The general pattern: [Circuit Breaker, Retries and Bulkheads](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

### How do you stay in budget without a global lock?

**The obvious approach** reads the campaign's spend, compares it with the budget and then bids. Ten edges read "$4,999 of $5,000" at once and all bid. Adding a central lock fixes that and puts a cross-region call into every auction.

**Instead**, the budget controller owns the total and leases small slices to edges. A $5,000 daily budget at about $3 CPM is roughly 1.7 million impressions, only 19 a second. A lease needs to cover the next interval or two, not the day. Hand out leases only while outstanding leases stay under 90% of what remains.

The edge reserves **when it bids**, in one script:

```
if HEXISTS resv auction_id        then return OK        -- a repeat
if GET slice < price              then return NO_BUDGET
DECRBY slice price
HSET resv auction_id price
ZADD resv_exp (now + 60s) auction_id
```

A lost auction releases at once: remove the hash entry and add the amount back. A won auction waits for the impression, which removes the entry **without** adding money back, because it is now spent. A sweeper releases anything past its expiry. Release must only add money back if it actually removed the entry, or a loss notice and the sweeper refund twice. A TTL on a key cannot do this, because expiry deletes the key without returning the money.

A slice never goes negative, so an edge cannot overspend what it holds. Error comes from elsewhere: a controller that leases against stale spend, a Redis restart with an old balance, or an ad that renders after its reservation was released. The stream processor tracks real spend a few seconds behind and tells edges to stop near the limit.

**There is no instant global stop.** Say the bound and hold the reserve. Treat the slice of an unreachable edge as spent until you reconcile it. You would rather underdeliver than overspend.

**Pacing is separate.** A budget check says whether you may spend, not whether you should spend now. Compare spend so far with the target for this time of day, weighted by expected traffic. When a campaign runs ahead, join only a random fraction of auctions. It needs no coordination per bid. Without it the money is gone by noon.

> Why state like this lives next to the request with an authority behind it: [Scaling Reads](/system-design/playbooks/hot-state-with-an-authority) and [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

### How do caps and fraud checks fit into 2 ms?

**The obvious approach** checks each campaign's counter as bids arrive. That is one round trip per campaign, after you have already paid to collect the bids.

**Instead**, read once, before fan-out: the segments and the whole `seen:{id}:{day}` hash in one pipelined call. Campaigns at their cap are removed from the eligible list.

Decide what you count. A **win** is not a **view**, because an ad can win and never render. Count rendered impressions, from the consumer of `/imp` events, which dedupes by auction id so a replay does not count twice. To close the gap between win and render, add a short-lived pending mark at win time and include it in the check.

Two auctions for one user a few milliseconds apart can both pass, so a cap of 3 sometimes shows 4. Accept that. Serializing every auction per user costs far more than one extra ad.

For fraud, only in-memory checks fit: blocked address ranges, known bot signatures and per-address rate counters. A [Bloom filter](/system-design/core-concepts/26-bloom-filter) keeps a large list small, and a hit should be confirmed against the exact list before you block a paying source. Clever fraud, such as click farms or impossible click timing, is found later in the event stream and credited back.

### How do you bill correctly without slowing the response?

**The obvious approach** publishes each event to Kafka before replying. A broker stall then stalls every auction. Fire-and-forget fixes latency and silently loses money.

**Instead**, the edge appends events to a **bounded local disk spool**, and a sender ships them with acknowledgements and retries. A crashed process replays its spool. A lost disk loses what had not shipped, so say that the window is a few seconds and not zero. For `/imp`, which is the billable event, wait until Kafka has acknowledged it before answering. That call is after render, so it can afford the wait.

The money moves through these states:

```board
title: One bid's money
res [0,0] white: RESERVED | taken from slice
won [1,0] blue: WON | waiting for render
billed [2,0] green: BILLED | once per auction id
free [1,1] red: RELEASED | returned to slice

res -> won: wins
won -> billed: shown
res !> free: lost
won !> free: never shown
```

The billing consumer inserts with `UNIQUE (auction_id)`, so redelivery changes nothing. An impression that arrives after release is still billed if its signature and expiry are valid, and the controller counts it against the campaign. Once a day, reconcile billed impressions against auction records and the bidders' own reports.

### What breaks, and what happens next?

| Failure | What you see | How you recover |
|---|---|---|
| Edge server dies | Its auctions in flight show no ad | Load balancer removes it. Ship its spool if the disk survives |
| Regional Redis fails over | Some slices show an old, higher balance | Void the leases and issue new ones with a higher `lease_no` |
| Budget controller down | Edges run out of slice and stop bidding | Lost delivery, not lost money. A standby takes over from the database |
| Kafka unavailable | Spools grow, reporting lags | Sample non-billing events first. Stop serving paid ads if the spool is full |
| Stream processor lags | Stop signals are late | Leases cap the damage. Shrink them while lag is high |
| Bidder outage | Fewer bids, lower revenue | Breaker opens, then probes |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Short bidder deadline | Fast pages | Some revenue from slow bidders |
| Budget slices | No central call | A bounded overspend or underspend |
| First price | Simple and transparent clearing | Bidders must shade their own bids |
| Cheap online fraud checks | They fit in the budget | Some fraud is found only later |
| Filtering bidders | Less bandwidth | A bidder may miss a chance to bid |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Check the budget in the database" | Reserve from a local slice |
| "Retry a timed-out bidder" | It is a no bid, and the time is gone |
| "Put Kafka between the edge and the bidders" | A synchronous call with a deadline |
| "Budgets are exact" | Give the bound and the correction |
| "A win is what we charge for" | Charge on the rendered impression |
| "A TTL releases the reservation" | Expiry must return the money, so a sweeper does it |

**How deep to go:** with one to two years of experience, a parallel fan-out with a deadline and an asynchronous logging path is good. Seniors are expected to defend the budget design with numbers.

## 60-second recall

- **Deadline:** 48 ms of a 50 ms budget, 30 ms of it for bidders.
- **Late bid:** no bid, never retried.
- **Fan-out:** filter first, warm HTTP/2 pools, breaker per bidder.
- **Money:** lease a slice, reserve at bid time, release on loss or expiry.
- **Caps:** one read before fan-out, count rendered ads.
- **Billing:** local spool, signed impression URL, unique auction id, daily reconciliation.
- **Line to remember:** be approximately right in 2 ms, then exact later.

:::depth Senior | First price or second price | One rule changes how every bidder behaves.
In a second-price auction the winner pays just above the runner-up, so bidding your true value is sensible. With a $1.00 floor and bids of $4.10, $3.20, $2.80 and $1.50, the $4.10 bidder wins and pays $3.21. The rule is `min(winning bid, max(second bid + 0.01, floor))`, so a lone bidder pays the floor and a tie never charges more than the bid.

In first price the same winner pays $4.10, so bidders lower their bids to avoid overpaying. This is called bid shading, and it moves the modelling work to the bidders.

Much of the industry moved to first price because chains of intermediaries made second prices hard to verify. It is also simpler to reconcile: the price is in the bid. The exchange should still log every bid, since bidders and auditors will ask why they lost.

Whichever you choose, state it in the request and apply the floor before picking a winner.
:::

:::depth Senior | How much can a campaign overspend | Work out the bound instead of promising zero.
Take $5,000 a day spread evenly. That is about $0.058 a second, so a 30 second refresh carries about $1.74, or 0.035% of the budget. A burst ten times the average still carries only 0.35%.

So normal lag is not your risk. The large errors come from faults: a restored Redis holding an old balance can spend a whole lease twice, and a controller that restarts without reading outstanding leases can hand out the same money again. Both are why a lease has a number and a database record.

Near the end of a budget, shrink leases and refresh faster. A tiny campaign with a $20 budget should not be split across 40 edges at all. Give it to a few, or let one region own it.

Spend beyond the agreed margin is usually credited back to the advertiser, so treat it as your own cost.

A worked check: at $3 CPM a 30 second lease for one edge out of 10 is only about 58 impressions, or $0.17. Losing track of that costs almost nothing. Losing track of a $450 lease costs 9% of the day.
:::

:::depth Staff | Many regions, one budget | Allocate across regions, then across edges.
A global controller gives each region a share based on expected traffic, and each region leases it to its edges. It rebalances every few minutes, moving money from quiet regions to busy ones. Move only money that is not out on lease, or the region losing it can still spend it.

A region cut off from the controller keeps spending only what it holds, then stops bidding for that campaign. That is lost delivery, not lost money, and it is the reason to prefer leases over asynchronous counter replication, which lets every region believe the full budget remains.

Frequency counters stay regional. A travelling user can see an ad a few extra times, which is cheaper than a cross-region read inside every auction. If a campaign needs a strict global cap, give each region part of the cap, the same way you split money.

The number to state is the stranded amount. It is at most the sum of leases held by the cut-off region, so short leases during the last hour of a campaign shrink it.
:::

:::depth Staff | What breaks first at 10x | Outbound fan-out, then logs.
100 million auctions a second becomes a billion bid requests and about 8 Tbps of outbound traffic. Stronger pre-filtering is the first lever: predict which bidders are likely to bid on this kind of slot and skip the rest, while still sampling them so the model keeps learning.

Under overload, reject auctions early and serve no ad. A queued auction is already late, and queues only convert a capacity problem into a latency problem for everyone.

Logs reach about 8,640 TB a day. Sample analytics logs, never billing events. Aggregate close to the edge, keep raw bids for days rather than months, and separate the billing topic from the analytics topic so lag in one cannot delay the other.

Related reading: [load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding) and [event time](/system-design/playbooks/event-time-and-aggregation).

Connection state grows too. Ten times the requests in flight means about 30 million open streams across the edge fleet, so add edge servers before the pools queue.
:::
