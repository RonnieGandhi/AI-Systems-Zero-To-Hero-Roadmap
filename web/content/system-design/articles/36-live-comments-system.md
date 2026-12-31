It looks like a chat room until ten million people are in it. Then nobody can read every comment, no network wants to send them all, and you have to decide what each viewer gets while still keeping everything that was said.

> **The answer in 30 seconds.** Check each comment, write it to Kafka, and only then treat it as accepted. Store all of them in Cassandra. Show live viewers a sample of about 50 a second, sent in half-second batches through WebSocket gateways. Moderate fast and cheaply inline, and deeply afterwards.

## Functional requirements

1. A signed-in viewer posts a comment on a live stream.
2. Viewers see new comments as they happen.
3. Anyone can scroll back, and a late joiner sees recent comments.
4. Moderators and automated checks can remove a comment or ban a user.

**Out of scope:** threaded replies during the live stream, reactions, and the video itself.

**Ask before designing:** how many watch and comment on the biggest stream, must every viewer see every comment, and may abuse show for a second or two before removal?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Delivery latency | Visible within 1 second, about 200 ms of it delivery after batching | Push over open connections, short batches |
| Scale | 10M viewers and 100K comments per second on one stream | Sample the live view, fan out in layers |
| Completeness | Every accepted comment is in history | A durable log before anything is shown |
| Moderation | Obvious abuse blocked before display | A filter under 50 ms in the write path |
| Availability | 99.99% | Live delivery can degrade without losing comments |

## Capacity estimates

Take 200 bytes per comment, a peak of 500,000 comments per second across all streams and a daily average of 100,000.

| Estimate | Working | So what |
|---|---|---|
| Ingest | 500K × 200 bytes = 100 MB per second | Manageable with a partitioned log |
| Send everything | 100K comments × 10M viewers = 1 trillion messages per second | Impossible, and unreadable |
| Send a sample | 50 × 10M = 500M comments per second, 100 GB per second | Batch them, and spread the sockets |
| Gateways | 10M viewers / 100K sockets = 100 gateways, 1 GB per second each | Plan for network output first |
| History | 100K × 200 bytes × 86,400 = 1.7 TB a day, 155 TB in 90 days | Expire old rows with a TTL, before counting replicas |

Say this aloud: **history is complete, the live view is a sample.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Comment | Author, text, moderation state. **The truth** in Cassandra | `(stream_id, minute, shard)`, newest `comment_id` first |
| Send record | The `comment_id` given to a client message | `(user_id, client_message_id)` |
| Recent list | The last 100 shown comments, for joiners | `stream_id`, in gateway memory and Redis |
| Ban | Who is banned or shadow banned | `(stream_id, user_id)` |

```
Cassandra
  comments  key ((stream_id, minute, shard), comment_id DESC)
            user_id, text, shadow, removed_by      TTL 90 days
Redis
  send:{user}:{clientMessageId}  -> commentId      TTL 1 hour
  recent:{stream}                list, capped at 100
  ban:{stream}                   set of user ids
  removed:{stream}               set of comment ids
```

`comment_id` is a Snowflake-style ID: time first, then machine and counter. It gives each comment an identity and a rough order without a central counter. It is not a dense sequence, so a gap means nothing.

## API design

```
WS   -> { "type": "comment", "clientMessageId", "text" }
WS   <- { "type": "ack", "clientMessageId", "commentId" }
WS   <- { "type": "batch", "comments": [...], "removed": [...] }
GET  /v1/streams/{id}/comments?before={commentId}&limit=50
DELETE /v1/streams/{id}/comments/{commentId}     moderators only
PUT  /v1/streams/{id}/bans/{userId}             moderators only
```

No ack means the client does not know what happened. It resends with the same `clientMessageId` and gets the same `commentId`. Rejections carry a reason the app can act on, such as `slow_down` with a wait time.

## High-level design

### Does every viewer see every comment?

| | Deliver all | Sample |
|---|---|---|
| Right for | A group chat of hundreds | A broadcast of millions |
| Cost grows with | Comments × viewers | Viewers only |
| A viewer sees | Everything | About 50 a second, plus anything important |

**My advice:** run one pipeline whose sampler passes everything while a stream is below 50 comments a second and samples above it. Host, moderator and pinned comments skip the sampling. Your own comment appears on your screen at once, so sampling never makes you feel ignored.

> Choosing the transport? Read [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### Draw this

```board
group green Accept: gw svc kafka
group blue Live fan-out: pubsub sampler

client [0,0] white: Viewers | one WebSocket each
mod [2,0] red: Deep moderation | ML model, 1 to 2 seconds | publishes removals
gw [0,1] white: WebSocket gateways | local fan-out | last 100 comments
svc [1,1] blue: Comment service | rate limit, ban, filter | assigns the comment ID
kafka [2,1] purple: Kafka | every accepted comment
writer [3,1] blue: History writer | stores all of them
pubsub [0,2] purple: Regional Pub/Sub | channel per stream
sampler [2,2] blue: Live sampler | about 50/s + priority | 500 ms batches
cass [3,2] yellow: Cassandra | minute buckets, sharded
history [3,3] white: History API | cursor pages

client -> gw
gw -> svc
svc -> kafka
kafka ..> writer
writer -> cass
history -> cass
kafka ..> mod
kafka ..> sampler
sampler -> pubsub: batch
pubsub -> gw
```

Build it in this order:

1. **One server:** receive a comment, save it, send it to everyone connected.
2. **Too many connections:** many gateways, joined by Pub/Sub.
3. **Too many comments to show:** add the log and the sampler.
4. **Abuse and reconnects:** moderation, recent list and history.

### One comment, end to end

1. Sam types "what a goal". His app draws it at once, marked as sending, with a new `clientMessageId`.
2. His gateway passes it to the comment service, which checks the length, his rate limit, the ban set and the word filter.
3. The service claims a `commentId` for that message and appends the comment to Kafka.
4. Once the replicas have it, Sam gets the ack and the spinner goes.
5. The sampler may pick it. If it does, it goes into the next half-second batch on the stream's channel.
6. Each gateway writes that batch to its own sockets and adds it to its recent list.
7. Whether or not it was sampled, the history writer stores it in Cassandra and the model scores it.

## Deep dives

### How does one comment reach ten million viewers?

**The obvious approach** has the comment service loop over the stream's viewers. That is 10 million sends per comment from one place, and a registry of who is connected where that changes thousands of times a second.

**Instead**, fan out in layers. One batch per half second goes to a Pub/Sub channel. Each of the 100 gateways subscribes once and writes it to its own sockets. Redis does 200 deliveries a second for this stream, and no component ever holds a list of ten million viewers.

Batching turns 50 sends per viewer per second into 2, each about 5 KB, and lets you compress each frame once.

The hard part is producing **one** batch from a log split over many partitions. With 16 sampler instances, each keeps a random handful from its own partitions, about 3 a second:

```
every 500 ms, keep a reservoir of k comments
  n = n + 1
  if reservoir has fewer than k:  add c
  else with probability k / n:    replace a random entry with c
```

Every comment in the window then has the same chance, at any arrival rate. The picks go to one small batcher per stream, which handles about 50 a second, orders them by ID, adds priority comments and publishes. Without that step each viewer would get 16 small frames instead of one. The batcher is small but single, so run a standby under a lease. A short overlap only sends a few extra comments, which clients deduplicate.

**What breaks:** a phone on a slow network cannot drain 10 KB a second, and its send buffer grows. Bound each socket's queue and drop the oldest batch. Under load, shrink the sample before you disconnect anyone.

> See [live state delivery](/system-design/playbooks/live-state-delivery).

### Can viewers see a comment that was never saved?

**The obvious approach** broadcasts and writes to the log **in parallel** to save a few milliseconds. The broadcast succeeds, the write fails, and a comment exists on screens but nowhere else. Moderators cannot even find it.

**Instead**, make the log the gate. Write to Kafka with all in-sync replicas required, then acknowledge. The sampler reads only what is in [the log](/system-design/technologies/kafka-as-replayable-log).

```diagram
service -> claim commentId -> append to Kafka -> ack sender
                                   |
                                   +--> sampler -> viewers
                                   +--> writer  -> Cassandra
                                   +--> model   -> removals
```

Retries need one more step, because the publish can succeed and the ack still be lost:

```
id = new_snowflake()
if not SET send:{user}:{clientMessageId} id NX EX 3600:
    id = GET send:{user}:{clientMessageId}
append comment(id) to Kafka
```

A retry reuses the ID, even if the first attempt died halfway. Publishing twice is harmless, because history is keyed by comment ID and clients drop IDs they already have. The send record must keep the minute bucket stable too, which it does because the bucket comes from the ID, not from the clock at write time.

**What fails next** is Redis losing the record. A retry then creates a second comment. For chat that is an acceptable, rare duplicate. Say so rather than calling it exactly once.

### How do you reconnect without gaps or duplicates?

**The obvious approach** fetches recent comments and then subscribes. Anything sent between the two is lost.

**Instead**:

1. Subscribe to live batches first and hold them.
2. Read the recent list from gateway memory.
3. Merge the two and drop repeated IDs.
4. Apply the removed IDs, then draw.

On a busy stream, 100 entries cover only two seconds, and that is fine. The live view never promised every comment, so do not replay what was missed. On a quiet stream the same 100 cover minutes. If the client's last comment is older than the whole list, it pages history until the two meet.

Find the client's position in the list by matching its ID, not by asking for "IDs greater than". IDs from different servers are only roughly in time order, so a lower one can be published after a higher one. See [unique ID generation](/system-design/problems/04-unique-id-generator).

**What breaks:** a gateway dies and 100,000 people reconnect at once. Make apps wait a random delay with backoff, keep spare gateway capacity and serve the list from memory, never from Cassandra. A new gateway fills its list from the Redis copy before accepting anyone, or the first viewers to land on it see an empty chat.

### How do you moderate without slowing the chat?

**The obvious approach** runs a model on every comment before showing it. That adds 50 to 150 ms, needs a GPU fleet sized for the spike, and turns a model outage into a chat outage.

**Instead**, use two passes. **Inline:** word lists, link rules, rate limits and bans, a few milliseconds. A token bucket per user, such as one comment every two seconds with a small burst, stops most bot floods. **Afterwards:** a model reads the log and removes what the first pass missed.

A removal writes `removed_by` on the stored comment, adds the ID to `removed:{stream}`, deletes it from the recent list and goes out in the next few batches.

Two traps:

- **The removal can beat the writer.** Cassandra merges writes column by column, so the writer must never write `removed_by`. Then a late insert cannot bring the comment back to life.
- **Pub/Sub can lose a message**, and a missed removal leaves abuse on screen. Repeat each removed ID in several batches, and send the set to anyone who reconnects.

The price is 1 to 2 seconds of exposure. Choose the model inline only for audiences such as children. A ban works the same way as a removal: update the set, push the change to every comment service, and remove that user's recent comments in one batch.

### Where do 100,000 comments a second go?

**The obvious approach** partitions history by `stream_id`. One hot stream then writes to one set of replicas, and the partition grows without limit.

Adding a time bucket is not enough. One stream for one minute is 6 million rows, about 1.2 GB, still on the same machines. **Split it into 16 shards** of roughly 75 MB:

```
partition = (stream_id, minute(comment_id), hash(comment_id) % 16)
```

A history page reads all 16 shards of the newest minute, merges by ID and keeps 50, moving to the previous minute if it runs short. Asking each shard for 50 rows costs 800 rows for one page. That is acceptable, because scrollback is rare compared with writing. Small streams use one shard, recorded in the stream's settings so readers know how many to ask.

The writer commits its Kafka offset only after Cassandra confirms. A replay rewrites the same keys, so nothing duplicates. Set the expiry when writing, so old data ages out without a delete job sweeping the table.

> More in [sharding](/system-design/core-concepts/09-sharding-and-partitioning) and [partitioned stores](/system-design/technologies/partitioned-and-analytical-stores).

### What breaks, and what happens next?

| Failure | What the viewer sees | How you recover |
|---|---|---|
| Gateway dies | A short freeze, then reconnect | Jittered retry and the recent list |
| Sampler lags | Live chat falls behind | Skip to the newest offset. Stale chat has no value |
| Pub/Sub down in a region | No live updates | Gateways poll the Redis recent list, which the batcher also writes, every few seconds |
| History writer lags | Scrollback misses the latest minute | It catches up from the log |
| Kafka rejects writes | "Could not post" | Refuse the comment. Showing it breaks the history promise |
| Moderation model down | Some abuse lingers | Tighten inline rules, turn on slow mode, score the backlog later |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Sampling | Readable chat and bounded cost | Viewers see different comments |
| Log before broadcast | No phantom comments | A few extra milliseconds |
| 500 ms batches | Far fewer sends | Up to half a second of added delay |
| Moderate afterwards | Fast chat | A short window of exposure |
| Sharded history | No giant partitions | Reads merge 16 results |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Push every comment to every viewer" | Do the multiplication, then sample |
| "Order them with a global sequence" | Time-based IDs are enough, nobody notices 100 ms |
| "Redis Pub/Sub stores the comments" | Pub/Sub forgets. Kafka and Cassandra keep them |
| "On reconnect, fetch then subscribe" | Subscribe, then fetch, then remove duplicates |
| "An ML model checks each comment first" | Cheap filters inline, the model behind |

**How deep to go:** with one to two years of experience, a working push path, durable history and a reason to sample is strong. Senior candidates raise reconnects, hot partitions and moderation timing unprompted.

## 60-second recall

- **Accept:** check, append to Kafka, ack.
- **Live:** sample 50 a second, batch 500 ms, Pub/Sub, gateways.
- **History:** everything, in minute buckets and 16 shards.
- **Retry:** same client message ID, same comment ID.
- **Reconnect:** subscribe, read the recent list, dedupe.
- **Moderation:** filter inline, retract later.

:::depth Senior | Shadow bans and priority comments | The two exceptions that break a simple broadcast.
A shadow-banned user must believe their comment posted. Acknowledge it normally, mark it `shadow`, keep it out of the sampler and hide it from everyone else's history reads. Their app already shows it locally.

History needs care: the author's own page must include their shadow comments and nobody else's, so filter at read time by the signed-in user, and never cache that page for others. Cache the ban set in the comment service and push changes to it.

Priority comments skip random sampling, but they still need a cap. A stream with 5,000 "verified" users each posting once every ten seconds sends 500 a second down the priority lane, ten times the whole sample, and recreates the problem. Give the lane its own budget, such as 5 a second, filled with pinned and host messages first. A pinned comment is better sent as stream state in every few batches, so late joiners get it too. Shadow banned authors never use this lane, whatever their status says.
:::

:::depth Senior | What order do viewers see? | Roughly by time, and that is a deliberate choice.
A Snowflake-style ID sorts by creation time without any coordinator. Server clocks differ by some milliseconds, so two comments may appear swapped.

The batcher sorts each half-second batch by ID, and the app can hold a batch briefly and merge it with its neighbour. That hides almost all jitter. It must not treat IDs as a dense sequence: a gap does not mean something was lost, partly because sampling creates gaps on purpose.

The one case people notice is a reply appearing before the question. In a live Q and A, have the host's answer carry the quoted question, so it reads correctly in any order.

Strict order for one stream needs one sequencer that every comment passes through, which becomes the bottleneck and a failure point. At 100,000 a second, nobody can tell the difference. For history, sorting by ID gives every reader the same order, which matters more for replay than true send order.
:::

:::depth Staff | How do you know live delivery is healthy? | Averages hide the one gateway that is ten seconds behind.
Stamp each batch with its publish time. Gateways record the lag from publish to socket write, and a sample of apps report lag from publish to screen. Alert on the 99th percentile per gateway and region.

Watch three more things: sampler consumer lag, per-socket queue depth and the share of sockets dropping batches. Rising drops in one region with healthy gateways points at the network, not your code.

Also run synthetic viewers that join a test stream, post, and check that the comment appears and that a removal takes it away. Only that test catches a silent subscription that stopped delivering, where every component looks healthy and the chat is simply quiet. Before a large event, warm the gateway fleet ahead of time, since autoscaling is slower than a kickoff. Keep a switch for slow mode and another for a smaller sample, so an operator can shed load in seconds.
:::

:::depth Staff | One stream, many regions | Viewers are global, but a stream needs one home.
Accept comments at the nearest edge and forward them to the stream's home region, which owns moderation and history. Each region receives the sampled batches and fans out locally, so only one copy of each batch crosses the ocean, about 10 KB a second per region for the biggest stream.

Posting from far away gains a cross-region round trip, which the local echo hides. Sampling independently per region would save little bandwidth and make removals and pins harder to apply consistently.

Say what happens if the home region is lost. A replacement region can take new comments after an agreed switch, but history copied asynchronously can miss the last seconds. The switch must stop the old region from accepting, or two regions will sample two different chats. Use an epoch number on the stream's home, and have writers reject older ones. Tell viewers honestly when that happens, since messages in flight can vanish.
:::
