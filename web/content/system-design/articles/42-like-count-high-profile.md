A celebrity posts a photo and a million people tap the heart in the same second. All of them want to change one number, yet each of them also expects their own heart to stay red, exactly and immediately.

> **The answer in 30 seconds.** Treat "did this user like this post" and "how many likes" as two different data problems. Keep the first exact and partition it by user, so a viral post spreads out naturally. Log every real change to Kafka before you say yes. Derive the count from that log in small batches, and let it lag by a second or two.

Everything below defends those four sentences.

## Functional requirements

1. Like and unlike a post.
2. Show counts and "did I like it" for a whole feed page at once.
3. List a few recent likers.
4. Notify the creator without flooding them.

**Out of scope:** broadcasting live reactions over WebSockets. That is a different problem: [live likes and reactions](/system-design/problems/35-live-likes-reactions).

**Ask before designing:** can the displayed count lag by a few seconds, how fast do likes arrive on the hottest post, and must the liker see their own heart right after a reload?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Tap latency | Answered under 100 ms at p99 | Counting happens after the reply |
| Own state | Your heart is right immediately | One exact record per user and post |
| Count freshness | A few seconds behind at most | A derived count, updated in batches |
| Correctness | A retry never counts twice | Operation IDs and explicit states |
| Peak | 1 million likes a second on one post | No write keyed by post alone |
| Availability | 99.99% for the like action | Replicated stores and a durable log |

## Capacity estimates

Take 5 billion likes a day.

| Estimate | Working | So what |
|---|---|---|
| Average | 5B ÷ 86,400 s ≈ 58,000 a second | Ordinary |
| One viral post | 1M a second, 17 times the average | All aimed at one post |
| Storage | 5B × 32 bytes = 160 GB a day, before indexes and copies | Ordinary |
| Log load at the peak | 1M ÷ 128 partitions ≈ 7,800 events a second each | Comfortable, if the post is spread |
| Count writes after batching | 128 partitions × 5 flushes a second = 640 a second | A million taps become a trickle of additions |

**The hot post is the design.** A single database row cannot take a million updates a second, because every writer waits for the same row lock.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Like state | Liked or not, sequence, operation ID | `(user_id, post_id)`, Redis sharded by user |
| Stored like | The same state, the truth | `(post_id, user_bucket)`, then `user_id` |
| Like event | User, post, `+1` or `-1`, sequence | Kafka, key `post_id` plus a user bucket |
| Count | Total and the log offsets it includes | `post_id` in Redis |
| Recent likers | A short list of candidates | `post_id` |

The keys decide whether a viral post spreads or piles up:

```
Redis, by user (the {hash tag} keeps one user's keys in one slot)
  like:{u42}:p9         liked, seq, opId
  op:{u42}:<opId>       request fingerprint and result, kept 24 h
  pending:{u42}:p9      opId, seq of a change not yet confirmed in Kafka

Kafka like-events     key = p9 + hash(u42) % 1024
  {userId, postId, delta, seq, opId}

Redis, by post (derived)
  count:p9              total, off:<partition> for each partition seen
  recent:p9             user ids scored by like time, trimmed

Cassandra (the truth)
  like_state  PRIMARY KEY ((post_id, user_bucket), user_id)   liked, seq
  snapshots   PRIMARY KEY (post_id)                           total, offsets
```

`user_bucket` is `hash(user_id) % 1024`. It stops 100 million likes on one post from becoming one enormous Cassandra partition.

## API design

```
PUT    /v1/posts/{postId}/like    Operation-Id
DELETE /v1/posts/{postId}/like    Operation-Id
POST   /v1/likes/batch            {post_ids} -> counts, liked_by_me
GET    /v1/posts/{postId}/likers  ?cursor=
```

The call says which state you want, so a retry cannot flip it back. Avoid a "toggle" call, because a retried toggle undoes itself. The same operation ID with a different request is rejected. Rate limit by user, device and IP before the script runs, so a bot storm never reaches the log.

## High-level design

### Where does the count get incremented?

This choice decides how much machinery the hot post needs.

| | Increment on the request path | A consumer batches increments |
|---|---|---|
| Writes hitting the count at 1M likes per second | 1M per second | A few hundred per second |
| The count is | Fresh at once | Behind by a second or two |
| A viral post needs | The counter split into shards | Often nothing special |
| The risk | One hot key melts one node | Consumer lag shows as a stale number |
| Choose it for | A number that must move with each tap | Feed like counts |

**My advice:** let a consumer do the counting. Nobody can tell whether "1.5M" is two seconds old. Mention sharded counters anyway, because the interviewer is waiting for them.

The part that must not lag is the liker's own heart. That is a separate record, and it is never hot, because a million likers are a million different users on many different machines.

> The same split between an exact record and a derived number shows up in [Scaling Reads](/system-design/playbooks/hot-state-with-an-authority).

### Draw this

```board
group green Write path: client service redis
group purple Derived from the log: notify kafka worker counts writer store

client [0,0] white: Client | heart turns red at once | sends an Operation-Id
service [1,0] white: Like service | routes by user_id
redis [2,0] green: Redis, by user | script: liked? + sequence | marks a change pending
feed [3,0] white: Feed reads | counts + liked_by_me
notify [0,1] blue: Notifier | first few, then digests
kafka [1,1] purple: Kafka like events | post_id + user bucket | confirmed by in-sync copies
worker [2,1] blue: Count worker | sums +1 and -1 per post | saves offsets with totals
counts [3,1] yellow: Redis counts | total + applied offsets | recent likers
writer [1,2] blue: State writer
store [2,2] yellow: Cassandra | current like state | the truth

client -> service: like
service -> redis: state
service -> kafka: publish
kafka -> notify
kafka -> worker
worker -> counts: add
kafka -> writer
writer -> store: save
feed -> redis
feed -> counts: read
```

Build it in this order:

1. **Small site:** one table with a unique `(user_id, post_id)` row and a count column.
2. **Hot row:** remove the synchronous count update. Publish a change and count it later.
3. **Fast own state:** keep "did I like it" in Redis, keyed by user.
4. **Durability:** Kafka holds the change, Cassandra holds the current state for good.

### One like, end to end

1. Priya taps the heart. Her app turns it red immediately and sends `PUT` with a fresh `Operation-Id`.
2. The like service routes to the Redis shard for Priya, not for the post.
3. A script sees she has not liked it, sets `liked`, gives the change sequence 1 and marks it pending.
4. The service publishes the event. Kafka replies once the in-sync copies have it.
5. The service clears the pending mark and returns success.
6. A count worker adds her `+1` to the others from the last 200 milliseconds and writes one total.
7. A state writer saves her row in Cassandra. The notifier folds her into the creator's next digest.
8. She reloads. The heart comes from her own record, so it is red even if the count has not moved.

## Deep dives

### What happens on a tap?

**The obvious approach** is to set a key in Redis, publish to Kafka and reply. Redis and Kafka are not one transaction. The script can succeed and the publish can fail or time out, and then Priya's heart is red but the count and Cassandra never hear of it.

**Instead**, make the gap visible. The first step is one script on her shard, so no other request can run in the middle of it:

```
if op:{u}:<opId> exists:
    if fingerprint differs  -> reject, the ID was reused
    else                    -> return the stored result or pending event
if pending:{u}:p exists     -> retry later, an earlier change is unresolved
if state.liked == wanted    -> store result, delta 0, publish nothing
seq   = state.seq + 1
delta = wanted ? +1 : -1
save state (liked, seq), op record, pending mark
```

Only a real change carries a `+1` or `-1`, so double taps cannot inflate anything. The service then publishes, waits for the in-sync copies, marks the operation done and clears the pending mark.

```board
title: One operation
start [0,0] white: Received | op id + wanted state
pend [1,0] blue: Pending | in Redis, not yet in Kafka
done [2,0] green: Confirmed | reply success
noop [0,1] yellow: No change | delta 0, nothing sent
fix [1,1] red: Recovery worker | publishes the same event

start -> pend
pend -> done: ack
start -> noop: same
pend !> fix: timeout
fix -> done
```

**When the publish times out**, you do not know whether Kafka has the event, so do not report success. The pending mark stays. It blocks any later change by that user on that post, so an unlike can never overtake the like before it. A retry with the same operation ID, or a recovery worker scanning old pending marks, publishes the same event again. A second copy is harmless, because consumers recognise the user, post and sequence number.

> This is the heart of [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state). For what a Kafka confirmation does and does not promise, read [Kafka Internals](/system-design/core-concepts/18-kafka-architecture-and-guarantees).

### How do you count without counting twice?

**The obvious approach** is one `INCRBY` per event. That puts a million writes a second on one key, and after a crash Kafka hands the worker the same events again, so they are added twice.

**Instead**, the worker adds up changes per post for about 200 milliseconds, then writes one number. There are two kinds of repeat, and each needs its own guard.

- **The same record is read again** after a worker crash. Store the last applied offset of each partition in the same Redis hash as the total, and change both in one script.
- **The same like was published twice** after a timeout. These are two records with two offsets, so offsets cannot tell. The worker keeps the last sequence seen per `(user, post)` in checkpointed state and skips anything not newer. Keep it at least as long as a retry can arrive. After a restart, rebuild it by re-reading from before the stored offset, without adding those events again.

The flush for one post and one partition:

```
-- ARGV: partition, offset the batch was built on, new offset, net delta
cur = HGET count:p9 off:<partition>
if cur != expected_offset then return cur     -- someone else moved it
HINCRBY count:p9 total delta
HSET    count:p9 off:<partition> new_offset
```

If the script returns a different offset, the worker drops events at or below it, recomputes and tries again. An old worker that was paused and wakes up after a rebalance fails the same check, so it cannot add its batch a second time.

**The trap:** keying events by `post_id` alone sends the whole viral post to one partition. Add the user bucket. The post spreads across partitions, and one user's events for it stay in order. Several workers now update one hash, which is fine because additions commute and each owns its own offset field.

> Order where a state changes, spread where you only add. See [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation).

### How does a feed read 50 posts, and when do you split a counter?

A feed page needs 50 counts and 50 hearts. **The obvious approach** is 100 round trips, and at a few milliseconds each the page is slow before anything renders.

**Instead**, the two halves go to two places. The hearts are all for one user, so they share her hash tag and come back from one shard in one pipeline. The counts live on many shards, so group post IDs by shard and send one pipeline to each, in parallel.

The viral post now has a **read** problem. Millions of feeds ask for `count:p9`, and one key lives on one node. Cache it in each feed server's memory for one or two seconds. With 100 feed servers and a one second cache, Redis sees about 100 reads a second for that post, however many people are looking.

**Sharded counters** are for a key that takes too many writes, such as a design that must increment on the request path. Split it into eight keys, write to `hash(user_id) % 8` and read all eight. Two details catch people:

- **Placement.** Do not give all eight the same hash tag, or they land in one slot on one node and you have split nothing.
- **Reads.** Every read now costs eight. Cache the sum.

Promote a post by measured speed, not lifetime total, because an old post with 50 million likes may be quiet. A starting rule is to promote above 1,000 likes a minute and demote below 100 after a cool-down. The gap between the two stops flapping.

**The trap** is the switch itself. If you copy the total while events keep arriving, you lose some or count some twice. Record the total **together with the offsets it covers**, seed the new keys from it, replay only later events, and move reads once the new keys have caught up.

> See [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

### Where does the truth live?

Redis answers quickly, but its replication is asynchronous, so a failover can lose recent writes. Treat it as a fast copy.

**Current state** goes to Cassandra, written by a consumer. A redelivered or late event must not overwrite newer state, so use the sequence as the write timestamp:

```
UPDATE like_state USING TIMESTAMP :seq
   SET liked = :liked, seq = :seq
 WHERE post_id = :p AND user_bucket = :b AND user_id = :u;
```

Cassandra keeps the highest timestamp per cell, so sequence 4 arriving after sequence 5 changes nothing. This works only if every writer of the table uses the same rule.

**A key missing from Redis is unknown, not unliked.** Load that user and post from Cassandra before the script decides, or an old like is counted again. Expire a Redis key only long after Cassandra has it.

**Counts** are rebuilt from a saved snapshot, which holds a total and its offsets, then by replaying Kafka from there. Kafka keeps about a week, so snapshot far more often than that.

**Recent likers** are only candidates. History contains people who have since unliked, so check each one's current state before showing "Liked by Alice, Bob and 2.3M others".

**The creator** gets single alerts for the first ten likes, then digests every few minutes, then hourly once a post passes a thousand. One push per like would be a million pushes a second to one phone.

> See [Redis](/system-design/technologies/redis-as-derived-state).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Publish to Kafka times out | An error or a retry, the heart stays pending | Republish the same event, then clear the mark |
| Like service dies mid-request | The app retries | Same operation ID resumes the same sequence |
| Count worker crashes | The number stops moving briefly | A new worker resumes from the stored offsets |
| Redis user shard fails over | Some recent hearts may be missing | Restore state and sequences from Cassandra and the log before accepting taps |
| Redis count shard lost | Counts missing or old | Reload snapshots, rewind the partitions and replay |
| Cassandra slow | Nothing at first | The writer lags, Kafka holds the events, alert on lag |
| Consumer lag on a viral post | A stale count | Add workers up to the partition count, hearts stay correct |

The fourth row is the dangerous one. If sequences restart low, new events look old and are silently dropped, so recovery must load the highest sequence first.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Redis first, then Kafka | A fast tap without a database write | Recovery code for the gap between them |
| Events spread by user bucket | A viral post uses many partitions | Partial totals from several workers must be combined |
| Batched counting | Hundreds of count writes, not millions | A number that trails by a second or two |
| Cassandra bucketed by post and user | No giant partition | Listing a post's likes touches many buckets |
| Verify recent likers on read | Never name someone who unliked | Extra lookups on each likers view |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "`UPDATE count = count + 1`" | One row becomes a queue for a lock. Count asynchronously |
| "Put the count in Redis" | One hot key is still one node. Batch the writes and cache the reads |
| "Write Redis, then Kafka" and stop | Say what happens when the second step fails |
| "The counter is the source of truth" | Per-user state is the truth, the count is derived and repairable |
| "A Bloom filter prevents double likes" | It can say yes wrongly, so an exact check still decides |
| "Shard by post ID" | That is the hot key. Spread by user |

**How deep to go:** with one to two years of experience, separating own state from the count and handling the hot key is a strong answer. Senior candidates are expected to raise the Redis to Kafka gap and duplicate counting unprompted.

## 60-second recall

- **Two problems:** own like state is exact, the count is derived and may lag.
- **Write:** atomic script by user, pending mark, Kafka confirms, then success.
- **Count:** batch deltas, save count and offsets together.
- **Hot key:** spread writes by user, cache reads, split the counter only if measured.
- **Migration:** a total is meaningless without the offsets it covers.
- **Numbers:** 58K per second on average, 1M per second on one post.
- **Line to remember:** the like is a record, the count is a summary.

:::depth Senior | The simpler design: database first | Fewer moving parts than the pending protocol, at the price of a slower tap.
Write the like row to a durable store partitioned by `user_id`, and let change data capture or an outbox table publish the event. The state and the intent to publish commit together, so there is no pending mark, no recovery worker and no gap between two systems.

The viral post is still fine, because rows spread by user. You pay a durable database write on every tap, and you need a second lookup path to list likers by post.

Pick this when a few extra milliseconds are acceptable and your store already offers a reliable change stream. Pick Redis in front when tap latency and feed-wide "did I like this" reads matter enough to justify the recovery code.
:::

:::depth Senior | Where a Bloom filter helps and where it lies | It can rule membership out, never in.
At 100 million likers, 10 bits each is about 125 MB with roughly a 1% false positive rate. The raw IDs at 16 bytes each would be about 1.6 GB before overhead.

A "no" means this user has not liked the post, so you can skip the exact lookup. A "yes" means maybe, so you check. If you reject likes on a "yes" alone, about one in a hundred first-time likers is silently ignored.

The "no" is only safe once the filter was backfilled and every new like is added before anyone relies on it. A plain Bloom filter also cannot remove an unliked user, so its usefulness slowly decays.
:::

:::depth Senior | Reconciling a count that drifted | Compare two numbers only if they cover the same events.
A live count and a scan of Cassandra taken at different moments will always differ on a busy post. Compare at a known barrier: note the offsets the count covers, wait until the state writer has passed them, and pause it there while you count. Or recompute offline from the retained log, starting at the previous verified snapshot.

Repair when the gap passes a threshold such as 0.1%, and write the correct total with its offsets so later batches continue from the right place. Recounting 100 million rows is expensive, so keep verified snapshots and only replay what came after them.

Drift that keeps coming back is a bug, not noise. Look for a consumer that commits its offset before applying, or a writer that bypasses the script.
:::

:::depth Senior | Warming a post before the spike | A celebrity's post reaches feeds before the likes arrive.
When an account with millions of followers publishes, send the post ID to a warming job. It creates the count hash, starts the local cache in feed servers and, if you use split counters, creates them while the post is still quiet.

Warming early avoids the worst moment to change anything, which is the middle of the spike. It also avoids a stampede: without it, thousands of feed servers miss the cache at once and all ask the durable store for the same total. Let one request per server fill the cache while the others wait for it.

Do not warm every post. Pick accounts by follower count or recent like speed.
:::

:::depth Staff | Likes across regions | Give each user one home, then add up per-region totals.
Two regions accepting like and unlike for the same user can disagree about the final state. Route each user's writes to a home region, so their sequence numbers have one author.

Counts then merge easily: each region publishes its own total of net deltas, and a reader sums them. Publish totals, not increments, so a resent message replaces a value instead of adding to it. During a partition, remote likes show up late, which the product already tolerates. Losing a home region means choosing between blocking those users and accepting that recent writes may be lost.
:::
