A system design question looks open-ended, but most are built from the same few pressures. Spot the pressures, name the rule that must never break, and the design follows.

> **The answer in 30 seconds.** Agree scope, write down the one or two rules that must stay true, estimate only what changes a decision, and trace one request end to end before adding anything. Spend most of your time on the hardest part. For every box, be able to say what breaks without it and what happens when it fails.

## Why it matters

A news feed, an auction and a payment checkout are not three designs to memorise. Each is a mix of a few pressures: many reads, live delivery, contested state, slow work or large files.

Memorised diagrams fail at the first follow-up, because you copied the boxes without the reason for them. A [URL shortener](/system-design/problems/01-url-shortener) is about a small mapping that caches well. [Ticketing](/system-design/problems/23-ticketing-system) is about reserving a seat exactly once. [Video streaming](/system-design/problems/15-video-streaming-platform) is about moving large files separately from their metadata. Swap the boxes between them and nothing makes sense.

The reusable unit is a mechanism **with a boundary**. "Cache the lookup" is unfinished until you say who holds the truth and how stale a read may be. "Add a queue" is unfinished until you say where messages persist, how retries work and where "done" is recorded.

## How it works

### Spend 45 minutes on decisions

| Window | Produce | Good looks like |
|---|---|---|
| 0 to 5 min | Scope | Two or three core flows, what is excluded, consistency and latency targets |
| 5 to 8 min | Estimates | Request rates, sizes, hot data, retention, and the bottleneck they reveal |
| 8 to 13 min | Entities and API | Ids, ownership, main writes, idempotency, pagination or streaming |
| 13 to 25 min | End-to-end design | Read, write, background and recovery paths, with a clear source of truth |
| 25 to 40 min | One or two deep dives | The hardest hotspot or correctness rule, with an alternative and failure behaviour |
| 40 to 45 min | Close | Each requirement matched to a mechanism, the cost, the next scaling trigger |

This is a budget, not a script. If the interviewer opens with flash-sale contention, go straight to the reservation rule and say what you are setting aside. Do not list every CRUD endpoint for ten minutes, and do not leave the only hard question for the last one.

### Write the rule before the diagram

A functional requirement says what users do. An **invariant** says what stays true despite concurrency and crashes.

- A seat has at most one confirmed owner.
- One charge request creates at most one ledger entry.
- A chat client that reconnects can fetch every message after its last one.
- An uploaded file is visible only after it has been validated.

Then answer four questions about each:

1. **Who decides?** One store or ordered log holds the accepted state. Caches, search indexes and dashboards are copies.
2. **Where is the atomic step?** Keep the check and the change together. A lock in one system does not protect a write in another.
3. **What if it happens twice?** A timeout does not mean failure. Give each operation an id and return the earlier result on a repeat.
4. **How do you recover?** Rebuild a lost copy, resume an interrupted job, or reconcile an unknown outcome.

```sql
UPDATE seats SET holder = $user, status = 'HELD', held_until = now() + interval '5 min'
WHERE seat_id = $seat
  AND (status = 'FREE' OR (status = 'HELD' AND held_until < now()));
-- 1 row: you have it.  0 rows: someone else does.
```

That one statement is worth more than three boxes labelled "lock service". See [safe commands](/system-design/playbooks/safe-commands-and-exclusive-state) and [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### Let arithmetic remove options

Estimate only what changes a component or its settings.

One million redirects a day is about **12 a second**. Even a 100 times peak is about 1,200. That is a small service and a cache, not a fleet of shards justified by the word "million". A single viral link is a hot key problem, not a cluster capacity problem.

| Path | Work out | It decides |
|---|---|---|
| Read | Peak QPS × cache miss rate | Whether the database survives losing the cache |
| Write | Events/s × size × retention, then replicas and indexes | Which storage, and when to partition |
| Contention | Operations on the same seat, account or room | Total QPS can be low while one row is overloaded |
| Background | Arrival rate × time per job | Workers needed. If arrivals exceed capacity, the backlog only grows |

For a 5 GB video upload, the number that matters is bytes through your servers, not request count. For a million open connections it is memory per gateway and messages per event. Average HTTP QPS tells you nothing about either. [Estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation) covers the method.

### Draw one request at a time

Start with client, service and source of truth. Trace the main write or read fully. Add a second path only for a requirement the first cannot meet. Every box owns a named job, and every arrow says what crosses it.

```board
title: The parts, added only when needed
client [0,0] white: Client | web or mobile
api [1,0] white: API layer | auth and limits
writer [2,0] green: Write path | checks the invariant
db [3,0] yellow: Source of truth | partition only if needed
cache [1,1] yellow: Cache or CDN | copies for reads
hub [0,1] blue: Realtime hub | WebSocket or SSE
queue [3,1] purple: Durable queue | from an outbox
workers [3,2] blue: Workers | multi-step workflows
blob [0,2] yellow: Object storage | large files

client -> api: HTTPS
api -> writer: write
writer -> db
api -> cache: read
client ..> hub: stays open
db ..> queue
queue ..> workers
client -> blob: direct upload
workers ..> hub: push result
```

Nobody needs all of this. A shortener uses the top row and the cache.

## Choosing and trade-offs

### Match the mechanism to the pressure

| Pressure | Decide | Do not add by reflex | Examples |
|---|---|---|---|
| Live updates to connected users | Direction, reconnect cursor, who fans out, then WebSocket or SSE | A durable queue per message, unless offline replay needs it | Chat, presence, live reactions |
| Work outlives the request | Persist a job, return a handle, define retries and end states | A worker fleet for a fast small write | Image processing, email, job scheduler |
| Many callers, scarce state | Name the invariant, check and change in one place | A broad distributed lock around checkout | Ticketing, flash sale, payments |
| Reads far exceed writes | Where the reusable answer lives: CDN, cache, replica, precomputed view | A cache for fast-changing data with no freshness rule | URL shortener, news feed |
| Writes saturate one key or node | Partition independent work, batch or aggregate | Blind sharding of one balance or one global rank | Analytics, like counts, metrics |
| Large files | Client uploads straight to object storage, service holds metadata and access | Streaming gigabytes through app servers | File sync, video, blob storage |

### Mechanisms must agree where they meet

Two parts can be right alone and wrong together:

- A cache in front of inventory does not stop two people buying the last item.
- Pub/Sub in front of chat storage does not help a client that was offline.
- A workflow retry without a stable key repeats the external charge.

Large uploads show a complete handoff: issue a short-lived upload URL, client sends parts directly, a completion call checks size and checksum, then the record becomes visible. A lifecycle rule deletes abandoned parts. See [large payload lifecycle](/system-design/playbooks/large-payload-lifecycle).

### A worked composition: live auction

The bid service accepts a bid only if `new_bid >= current_bid + tick`, in one conditional write. Accepted bids reach an ordered event stream through an outbox written with that update, and the stream feeds [connected clients](/system-design/playbooks/live-state-delivery) and history. Catalogue pages come from a CDN. Settlement starts only after the auction closes and uses idempotent payment commands. Redis may speed up the decision, but it is not automatically the durable ledger. [Real-time bidding](/system-design/problems/90-realtime-bidding-system) and the [payment gateway](/system-design/problems/24-payment-gateway) stress the two halves.

## Failure modes

State what the user sees. "Highly available" means nothing until you say which operation keeps working and which promise is relaxed.

| What fails | Designed response |
|---|---|
| Cache or replica | Limit and merge database reads, shed optional traffic, say whether stale data is fine |
| Connection gateway | Clients reconnect with random delay and a cursor, then fetch missed messages from history |
| Worker or broker | Expect redelivery, idempotent handlers, capped retries, set aside poison messages, show lag |
| Contention spike | Serialise only the contested item. Splitting stock across shards needs a reconciliation rule and cannot by itself enforce one exact total |
| Half-finished workflow | Resume from saved state or compensate, and make compensation safe to retry |

Then close by checking claims: each latency target has a path, each durability target has an owner, each scale target has a number, each important dependency has a failure answer. One justified simplification beats three unexplained managed services.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Let me draw microservices" | "First, the two flows and the rule that must hold" |
| "It needs to scale, so we shard" | The number, and which limit it exceeds |
| "We use Kafka here" | What breaks without a log, and what a duplicate does |
| "The system is highly available" | What users can still do when this part is down |
| Silence while drawing | The choice, the alternative and why |

## 60-second recall

- **Order:** scope, rules, numbers, entities and API, design, deep dive, close.
- **Invariant:** who decides, atomic step, duplicates, recovery.
- **Numbers:** only the ones that change a choice.
- **Diagram:** one request at a time, every box earns its place.
- **Depth:** one or two hard parts, with failure behaviour.
- **Line to remember:** design the pressure, not the product name.

:::depth Senior | Practise by contrast | Two similar designs teach more than ten unrelated ones.
Put [news feed](/system-design/problems/06-news-feed-system) beside [Twitter timeline](/system-design/problems/08-twitter-timeline) and ask where fan-out happens and what a celebrity account does to that choice. Put [chat](/system-design/problems/07-real-time-chat) beside [presence](/system-design/problems/50-user-presence-system): chat history must not be lost, presence can be and simply refreshes, so their storage and reconnect rules differ completely.

Then practise producing, not reading. Explain one design aloud in five minutes. Redraw it from memory. Spend ten minutes defending one bottleneck against your own follow-ups: what if traffic is 10 times higher, what if this store is down, what if the request arrives twice. Write down every assumption you forgot to say. That list is what to work on. Reading more designs mostly improves recognition, not judgement. Record yourself once as well. You will hear the long silences, the unexplained boxes and the claims you never backed with a number. Those are easy to fix once you have noticed them, and hard to notice while you are busy drawing.
:::

:::depth Senior | Handling a follow-up you did not expect | Return to the rule and work outward.
An interviewer says, "Now it must work in two regions." Do not start adding replicas. Restate the invariant and ask what it needs.

For seat booking: one confirmed owner per seat. Two regions accepting writes independently can both sell it. So each event gets a home region that decides, the other region forwards writes, and reads can be local and slightly stale. Say the cost: distant users pay a cross-region round trip to book, and if the home region fails, bookings for those events pause until failover is safe.

The same moves work for most follow-ups: which guarantee is affected, where the decision now lives, what gets slower, what happens during the failure. If you do not know a product detail, say what property you need from it and carry on. Reasoning is what is being scored. Finish by saying what you would check or measure before committing to that choice.
:::

:::depth Staff | What changes at senior and staff level | The interviewer expects you to lead and to cut.
At junior and mid level, a clear working design with sensible components is the goal, and the interviewer steers.

At senior level, you choose the deep dive yourself and defend it with numbers, name the failure before being asked, and reject options for a stated reason.

At staff level, you also question the problem. Which requirement is expensive, and does the business need it? Could a weaker guarantee plus a repair process be enough? How do you get there from the current system without a risky cutover, who operates each part, and what does it cost each month?

The trap at every level is adding machinery to look experienced. Removing a queue or a service, and explaining why the simpler design meets the targets until a specific threshold, is a stronger signal than adding one. Say the threshold as a number, so the interviewer can push on it. That makes the choice easy to discuss.
:::
