A live match scores a goal and a million people tap at once. Counting that is the easy half. The hard parts are keeping one reaction per person and telling every viewer about it without sending a million messages to each of them.

> **The answer in 30 seconds.** Accept each reaction into Kafka, then update the user's state and a sharded counter together in one Redis script. Twice a second, sum the shards and push one frame with the new totals to every viewer over WebSocket. Persist the per-user state to Cassandra in the background.

## Functional requirements

1. A user adds, changes or removes their reaction on a post or live stream.
2. Each user has at most one reaction per item.
3. Viewers see per-type counts move while they watch.
4. On opening or reconnecting, they see the current counts and their own reaction.

**Out of scope:** comments, feed ranking, notifications and long-term analytics.

**Ask before designing:** is it one reaction per person or unlimited taps, how many watch the biggest stream, and how exact must the number on screen be?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Accept latency | Under 50 ms at p99 | Validate and append to a log, nothing more |
| Freshness | Viewers see changes within 1 second | Push on a short tick |
| Correctness | One reaction per user, counts converge to the true total | Stored per-user state, safe to replay |
| Durability | No accepted reaction is lost | A replicated log before the reply |
| Peak load | 1 million reactions per second on one stream | Split one item's counter and traffic |
| Availability | 99.99% | The live view degrades before writes fail |

## Capacity estimates

Take a mega stream with 10 million viewers and 1 million reactions per second at its peak, 50 bytes each. Assume one Redis primary runs about 100,000 of our small scripts a second.

| Estimate | Working | So what |
|---|---|---|
| Ingest | 1M × 50 bytes = 50 MB per second | Easy for Kafka |
| Counter load | 1M per second / 32 shards = about 31K each | One key cannot take 1M, and at least 10 primaries are needed |
| Naive fan-out | 1M × 10M viewers = 10 trillion messages per second | Never forward individual reactions |
| Ticked fan-out | 2 frames × 10M = 20M sends per second, 4 GB per second at 200 bytes | About 100 gateways of 100K sockets |
| Live state | 50M reactors × about 100 bytes = 5 GB | Fits in memory, split across shards |

Say this aloud: **outbound cost depends on viewers and tick rate, not on how many people react.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Reaction state | Current type, last log offset, recent action IDs. Live copy in Redis, durable in Cassandra | `(content_id, user_id)` |
| Counter shard | Per-type counts for one slice of users | `(content_id, shard)`, shard = `hash(user_id) % 32` |
| Reaction event | `action_id`, user, desired type. The accepted record | Kafka, keyed by `(content_id, shard)` |
| Frame | Sequence number, absolute totals, a few sample emoji | Channel per `content_id` |
| Count snapshot | Totals and the sequence they were taken at | `content_id` |

```
Redis, one hash slot per (content, shard)
  state:{c42:7}    user_id -> type, last_offset, recent action_ids
  count:{c42:7}    like -> n, love -> n, ...

Cassandra
  user_reactions   key ((content_id, bucket), user_id)
                   type, last_offset, action_ids
  reaction_counts  key (content_id):  counts, frame_seq
```

The log is the record of what was accepted. Cassandra is the durable current state, and Redis is a fast copy you can rebuild. A removal is stored as type `none` rather than deleted, so its offset still guards against older writes. A mega stream spreads Cassandra over 128 buckets, which keeps 50 million reactors at about 400,000 rows per partition.

## API design

```
PUT    /v1/content/{id}/reaction     { "type": "love", "actionId" }  -> 202
DELETE /v1/content/{id}/reaction     { "actionId" }                  -> 202
GET    /v1/content/{id}/reactions    totals, frame seq, my reaction
WS     subscribe { "contentId" }     <- { seq, totals, samples }
```

Send the **desired state**, not "add one". Repeating "my reaction is love" is harmless. A 202 means the event is safely in the log, not that the count has moved. On a timeout, retry with the same `actionId`. The app shows the user's own choice at once and does not wait for a frame.

## High-level design

### Is it a like or a tap?

Ask this first. It changes the whole design.

| | One reaction per user | Unlimited taps (floating hearts) |
|---|---|---|
| Stored per user | Current type | Nothing |
| A duplicate request | Must change nothing | Slightly inflates a number nobody audits |
| Counting | A state change gives the difference | Just add, batched anywhere |
| Choose it for | Likes and reactions people can undo | Applause during a live video |

**My advice:** design the one-per-user version, and say that taps are the same pipeline with the state step removed.

### Draw this

```board
group green Accept and count: api kafka agg
group blue Live broadcast: gw pubsub ticker redis

cass [3,0] yellow: Cassandra | reaction per user | count snapshots
client [0,1] white: Viewers | react over HTTP | render over WebSocket
api [1,1] white: Reaction API | auth and rate limit | replies once Kafka has it
kafka [2,1] purple: Kafka | key: content + user shard
agg [3,1] blue: Aggregators | consume in order | save state in batches
gw [0,2] white: WebSocket gateways | fan out to local sockets
pubsub [1,2] purple: Redis Pub/Sub | channel per content
ticker [2,2] blue: Ticker | sums shards every 500 ms
redis [3,2] green: Redis | user state + counter shard | one Lua script for both

client -> api
api -> kafka
kafka -> agg
agg ..> cass: every 5 s
agg -> redis
ticker -> redis: read
ticker -> pubsub
pubsub -> gw
gw -> client
```

Build it in this order:

1. **One database row** per user and item, plus a counter.
2. **Too many writes:** put a log in front and count in Redis.
3. **One hot item:** split its counter into shards.
4. **Millions watching:** tick, sum, publish, fan out through gateways.

### One reaction, end to end

1. Priya taps love. The app shows it immediately and sends the desired state with a new `actionId`.
2. The API checks her session and rate limit, picks shard `hash(user_id) % 32` and appends to Kafka. Once the replicas have it, she gets 202.
3. The aggregator for that partition runs the script: her old state was `like`, so like drops by one and love rises by one.
4. Within 500 ms the ticker reads all 32 counter shards, sums them and publishes frame 4,182.
5. Every gateway with viewers of this stream receives that one frame and writes it to each socket.
6. Within 5 seconds the aggregator upserts her new state in Cassandra, then commits its Kafka offset.

## Deep dives

### How do you stop double counting?

**The obvious approach** is `INCR` on each like. A retried request counts twice, a like changed to love counts in both, and an unlike needs its own path that can run before the like.

**Instead**, compare the request with what the user had, and apply the **difference**.

| Stored | Requested | Counter change |
|---|---|---|
| none | like | like +1 |
| like | like | nothing |
| like | love | like -1, love +1 |
| love | none | love -1 |

One Lua script does the read, the decision and both writes:

```
-- keys: state:{c42:7}  count:{c42:7}
s = HGET state user
if s and offset <= s.offset                 then return s        -- replayed
if s and action_id in s.action_ids          then return s        -- retried
if s and s.type ~= 'none' and s.type ~= new then HINCRBY count s.type -1
if new ~= 'none' and (not s or s.type ~= new) then HINCRBY count new 1
s = { type = new, offset = offset, action_ids = last 4 including action_id }
HSET state user s
return s
```

The `{c42:7}` hash tag puts both keys in one Redis Cluster slot, so the script may touch both and nothing can happen in between.

The two duplicate checks catch different things. A **replay** after a consumer crash carries an old offset. A **client retry** appends a second event with a new offset, so only the action ID exposes it. Without that, a late retry of "like" can undo a newer "unlike".

**The trap** is ordering. The order of record is the log's order, but two HTTP requests from one phone can arrive swapped, and then "like, unlike" is stored as "unlike, like". So the app keeps one request in flight per item and, when it returns, sends only the latest choice. Across two devices, whichever reaches the server last wins. Phone clocks cannot decide it.

> See [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### One stream gets a million reactions a second. What breaks?

**The obvious approach** keeps one counter key and one partition per item. Both sit on a single machine, which tops out roughly ten times below the peak.

**Instead**, split both the same way, by `hash(user_id) % 32`. One user's actions stay in one partition and in order, their state sits next to their counter, and the total is the sum of 32 counters.

Sharding alone is not enough. Each partition receives about 31,000 events a second. A consumer that makes one Redis round trip of 1 ms per event handles 1,000. Send them as a **pipeline** of a few hundred scripts per round trip. Order holds because one user's events sit in one partition, and reach their slot over one connection in that order.

Normal items use one shard. Give known big events 32 before they start. Moving a user between shards mid-stream breaks their ordering and leaves their state behind. If something goes viral unplanned, record a new shard count with a switch-over offset and migrate state before the new consumers start. That is fiddly, which is why you over-provision for anything that might be large.

Check where the 32 slots land. Hashing can put eight of them on one primary, so assign hot slots by hand. A large following also means reads: the 32 counters are summed twice a second by one ticker, never once per viewer.

**The trap:** batching raw "+1" and "-1" in the API servers to save writes. You cannot know whether a like counts until you have seen that user's previous state. Batch only **after** that step.

> More on [Hot State](/system-design/playbooks/hot-state-with-an-authority) and [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

### How do 10 million viewers see it?

**The obvious approach** forwards each reaction to each viewer, which is the 10 trillion figure. Even one summed message per reaction batch from every aggregator means 32 streams of updates that every client has to add up, and one lost message leaves it wrong for good.

**Instead**, one ticker per item sums the shards every 500 ms and publishes one frame. Each gateway subscribes once and loops over its own sockets. Put **absolute totals** in the frame:

```diagram
ticker : frame 41 -----> frame 42 -----> frame 43
client : applies 41      (lost)          applies 43 and is correct again
```

A client that misses frames is right on the next one, so lossy Redis Pub/Sub is good enough. It ignores any frame with an older sequence number. Take that number from an `INCR` on a per-item key, so a replacement ticker does not restart at 1. Run the ticker under a short lease, and accept that two may briefly publish: their frames are still correct totals.

The floating emoji are decoration. Send a small random sample and let the client animate between totals.

**What breaks:** a phone on a poor network reads slower than you write, and its send buffer grows until the gateway runs out of memory. Keep only the newest frame per socket. An old total has no value once a newer one exists.

Size the gateway for bytes, not only sockets. A 200 byte frame twice a second to 100,000 sockets is 40 MB a second, which is comfortable. Longer frames with user avatars multiply it quickly, so keep samples to a few IDs.

> Compare the options in [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling) and [Live State Delivery](/system-design/playbooks/live-state-delivery).

### How do you persist 1 million changes a second without losing any?

**The obvious approach** writes Cassandra before replying. It ties your accept latency to the database during the biggest burst of the day.

**Instead**, the log is already durable, so save state behind it. The aggregator keeps only the latest state per user over a 5 second window, writes those rows, and **then** commits its offset. It saves what the script returned, not the raw request, so a rejected retry never reaches the database.

```
INSERT INTO user_reactions (content_id, bucket, user_id, type, last_offset, action_ids)
VALUES (...) USING TIMESTAMP :last_offset
```

Using the offset as the write timestamp means a replayed older row cannot overwrite a newer one, with no lock and no lightweight transaction. It relies on a user staying on one partition, so revisit it if you ever repartition.

If the consumer dies before committing, its successor replays. The script sees old offsets, changes nothing and returns the current state, which is written again. That is safe.

**What breaks:** Cassandra slows down. Counting continues, but offsets stop advancing, so a restart replays more. Keep log retention at days, not hours, and alert on the age of the oldest uncommitted offset. Limit how many rows may be waiting, and pause consumption at that limit rather than running out of memory.

A viewer's own reaction is read from Redis first and from Cassandra only when it has been evicted, so a normal page load never waits on the durable store.

> The log as the replay source: [Kafka](/system-design/technologies/kafka-as-replayable-log).

### What happens when something crashes?

| Failure | What the user sees | How you recover |
|---|---|---|
| Aggregator dies | Counts for one shard pause briefly | A new one resumes from the last commit. Offset checks skip applied events |
| Redis primary dies | A total may dip for a moment | The replica may miss recent writes, but state and counter travel together. Rewind the consumer and replay |
| All Redis data for an item lost | Counts stop | Load rows from Cassandra, recount into Redis, then replay the log after the commit |
| Ticker dies | Frozen counts | Another takes the lease |
| Gateway dies | 100,000 viewers reconnect | Random delays, then fetch totals from a cached snapshot |
| Kafka rejects writes | The reaction fails | Return 503 with a retry hint. Never reply 202 from memory |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Reply after the log | Fast, durable accepts | Counts update a moment later |
| 500 ms tick | Fixed outbound cost | Up to half a second of delay |
| 32 counter shards | A hot item is survivable | Every total is a 32-key read |
| Redis Pub/Sub | Cheap fan-out | Frames can be lost |
| Per-user state | Exact one-per-user | Gigabytes of memory on a big event |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "INCR the counter on each like" | Apply the difference from the user's stored state |
| "Push each reaction to viewers" | Push totals on a tick |
| "Redis is the source of truth" | The log and Cassandra can rebuild Redis |
| "Shard by content ID" | One viral item needs splitting by user inside it |
| "A Bloom filter prevents duplicates" | It can wrongly say yes, so verify against exact state |

**How deep to go:** with one to two years of experience, get the state change, the async write and the batched push right. Senior candidates raise hot shards, replay safety and fan-out arithmetic unprompted.

## 60-second recall

- **Write:** validate, append to Kafka, return 202.
- **Count:** one Lua script applies the difference.
- **Hot item:** 32 shards by user, pipeline the scripts, sum to read.
- **Broadcast:** one frame per 500 ms with absolute totals.
- **Duplicates:** offset for replays, action ID for retries.
- **Persist:** save state, then commit the offset.
- **Truth:** the log and Cassandra. Redis is rebuildable.

:::depth Senior | Where a Bloom filter helps, and where it lies | It can only safely answer "definitely never reacted".
When a user's state has been evicted from Redis, you would read Cassandra to find their old reaction before the script runs. For a huge stream most reactors are first-timers, so most of those reads find nothing.

Keep a [Bloom filter](/system-design/core-concepts/26-bloom-filter) of users who have reacted. **No** means this is certainly new, so skip the read. **Yes** means maybe, so go and check. Treating "yes" as proof would silently reject real first reactions.

For scale, 50 million entries at about 10 bits each is roughly 60 MB with a 1% false positive rate. That buys you a skipped read for almost every newcomer. The filter cannot tell you which type the user had, and you cannot remove from it, so it never replaces the state. If the filter itself is lost, treat every answer as "maybe" until it is rebuilt, because an empty filter says "no" to everyone and would double count. Turn it on only for items large enough that the skipped reads pay for the extra moving part.
:::

:::depth Senior | How do you know the counts are right? | Small errors accumulate quietly unless something recounts.
A background job counts the stored per-user states for an item and compares the result with the live counters. A live stream keeps moving, so either run it after the event ends or pause one shard's consumer, flush its rows, count and compare, then resume.

When they differ, the per-user state wins. Correct the counter with `HINCRBY` by the difference rather than overwriting it, so increments arriving during the fix are not lost.

Alert on the size of the drift. A one-off gap after a failover is expected. A gap that grows points to a bug in the script, a second consumer writing the same shard or a replay that was skipped. A negative counter is the cheapest alarm of all, so check for it on every frame. Recounting a 50 million reactor stream reads every bucket, so run it at low priority and one bucket at a time. Keep the result of each check, so you can show when an item was last known to be right.
:::

:::depth Senior | Overload: what do you drop first? | Decoration, then freshness, never accepted writes.
Shed in this order: emoji samples, then the tick rate (1 or 2 seconds), then WebSocket updates for slow clients in favour of polling a cached total. Cache that total at the CDN for a second, so reconnect storms do not reach Redis. At 10 million viewers polling every 5 seconds that is 2 million requests a second, which only an edge cache can absorb.

Consumer lag is the next signal. Accepts stay fast while counts fall behind, so scale consumers up to one per partition and pipeline larger batches. You cannot add partitions mid-event without breaking order.

Rate limit per user too, since one script toggling a reaction can generate more traffic than thousands of people. Decide these switches before the event and make each one a setting you can flip, not a deploy. See [backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding). Test the switches under load before the big night, because one that has never been flipped is a guess.
:::

:::depth Staff | Viewers in several regions | Write in one place per item, read everywhere.
Give each item a home region that orders its reactions. Other regions forward writes there and receive frames back, which they fan out through local gateways. Because a frame is small and absolute, shipping two per second between regions is cheap. The cost is that a distant user's accept takes one cross-region round trip.

If that hurts, accept into a local log and mirror it home, and reply once the local replicas have it. The count lags a little more.

Counting independently in every region and adding the totals only works if each user always lands in the same one. Otherwise the same person can be counted twice. If the home region fails, moving it needs an agreed switch and a replay, and reactions not yet copied out may be lost. Say so rather than promising they survive. The old region must also be stopped from writing, using a version on the item's home assignment that every writer checks.
:::
