One follow is a tiny row. Keep 500 billion of them and the question is no longer how to model a graph, but which few questions you are willing to answer quickly.

> **The answer in 30 seconds.** Store every follow twice, once as "who I follow" and once as "who follows me", each partitioned by the user you ask about. Put a large cache in front. Split only very popular accounts into buckets, and compute anything two hops away offline.

## Functional requirements

1. Add and remove follows and friendships, and block a user.
2. Page through followers and following.
3. Answer "does A follow B".
4. Show mutual connections and suggest friends of friends.

**Out of scope:** ranking a news feed and live shortest-path queries. The product API, with its counts, rate limits and very heavy check traffic, is the [follower system](/system-design/problems/52-follower-following-system) problem.

**Ask before designing:** are connections one-way or two-way, how large can one account's follower list get, and must lists come back ordered by time or is any stable order fine?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Scale | 2 billion users, 500 billion edges | Partitioning |
| Read latency | One hop under 50 ms at p99 | Keyed lookups and a cache |
| Write latency | Under 100 ms at p99 | Downstream work happens later |
| Consistency | You see your own follow at once, counts may lag | Quorum writes and invalidation before replying |
| Availability | 99.99% | Replicated partitions |

## Capacity estimates

Take 500 million follows and unfollows a day and 100,000 list reads a second.

| Estimate | Working | So what |
|---|---|---|
| Size | 500B × 32 bytes = 16 TB, both directions, 3 copies = 96 TB | It must be partitioned |
| Writes | 500M ÷ 86,400 ≈ 6,000/s, or 12,000 row writes before replication | Easy once spread out |
| Reads at 99.8% hits | 100,000/s → 200 reach the store | A hope, not a plan |
| Reads at 96% hits | 100,000/s → 4,000 reach the store | Size for this |

**Size the store for the 96% case.** Facebook reported 96.4% overall for its TAO cache.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| `following` | Whom a user follows | Partition `follower_id`, row `followee_id` |
| `followers` | Who follows a user | Partition `(followee_id, bucket)`, row `follower_id` |
| `friends` | Two rows per friendship | Partition `user_id` |
| `blocks` | Who a user has blocked | Partition `blocker_id` |
| Change record | The operation and its timestamp | Time window and shard |
| Count | Follower and following totals | `user_id`, derived |

```
following (follower_id, followee_id, since)
          PRIMARY KEY (follower_id, followee_id)
followers (followee_id, bucket, follower_id, since)
          PRIMARY KEY ((followee_id, bucket), follower_id)
friends   (user_id, friend_id, since)     PRIMARY KEY (user_id, friend_id)
changes   (window, shard, op_id, op, src, dst, op_ts)
          PRIMARY KEY ((window, shard), op_id)     -- expires by TTL
```

The edge tables are the truth. Cache, counts and suggestions are derived and can be rebuilt from them.

## API design

```
PUT    /v1/users/{me}/following/{target}
DELETE /v1/users/{me}/following/{target}
GET    /v1/users/{me}/following/{target}
GET    /v1/users/{id}/followers?cursor=&limit=50
GET    /v1/users/{id}/following?cursor=&limit=50
GET    /v1/users/{id}/mutual?with={other}
PUT    /v1/users/{me}/friends/{target}     request or accept
DELETE /v1/users/{me}/friends/{target}
GET    /v1/users/{me}/suggestions
```

`PUT` and `DELETE` state the wanted result, so a client can retry them safely. The cursor is opaque and holds the bucket and the last ID returned.

## High-level design

### Do you need a graph database?

| | Graph database | Two adjacency tables | One edge table |
|---|---|---|---|
| List followers or following | Fast | One partition read | Fast one way, needs an index the other |
| Three or four hops | Its strength | Done offline | Self-joins that explode |
| Spread over many machines | Hard, hops cross machines | Natural, hash the user ID | Only one direction partitions well |
| Choose it for | Fraud rings, knowledge graphs | Social products | A graph that fits one database |

**My advice:** two adjacency tables in a partitioned store. Almost every request in a social product is one hop: list, check or count. Pick a graph database when the traversal is the product and the graph does not have to be split.

I use Cassandra for the tables here. Sharded MySQL also works, and it is what TAO is built on. The partition key matters more than the engine.

### Draw this

```board
group green Written in one logged batch: log following followers
group purple After the write: relay kafka counts

client [0,0] white: Client
service [1,0] white: Graph service | timestamps each change
cache [2,0] yellow: Adjacency cache | hot lists, short TTL
spark [3,0] blue: Spark batch | friends of friends | results cached as lists
log [0,1] yellow: Change records | what happened, and when
following [1,1] green: following | partition: follower_id
followers [2,1] green: followers | partition: followee, bucket | 100 buckets if very popular
repair [3,1] red: Repair job | compares the two tables
relay [0,2] blue: Relay | reads change records
kafka [1,2] purple: Kafka graph events | keyed by follower_id
counts [2,2] blue: Count updater | and cache purges

client -> service
service -> cache
service -> following
service -> followers
service -> log
cache -> followers: miss
followers ..> spark
spark ..> cache
repair !> followers
log -> relay
relay -> kafka
kafka -> counts
```

Build it in this order:

1. **One database:** an edge table with an index each way.
2. **Too big:** two tables, each partitioned by its own first column.
3. **Too many reads:** cache the adjacency lists.
4. **Copies drift:** one batch that also records the change for everything downstream.
5. **Two hops:** a batch job that writes its results back as plain lists.

### One follow, end to end

1. Alice taps follow. The service checks that neither side has blocked the other. A block can still land just after this check, so reads filter blocks too.
2. It assigns an operation timestamp and works out Bob's bucket from Alice's ID.
3. One logged batch writes the `following` row, the `followers` row and a change record, at quorum.
4. It deletes the cached entries for Alice's following list and Bob's follower list, then replies.
5. Alice's next read misses the cache and reads the new row from a quorum.
6. A relay reads the change record and publishes it to Kafka.
7. Consumers bump both counts, purge again and notify Bob.
8. Overnight, the batch job uses the new edge when it recomputes Alice's suggestions.

## Deep dives

### Why store every edge twice?

**The obvious approach** is one table, `follows(follower_id, followee_id)`, with an index on the second column. On one database it is correct and you should say so.

**It breaks** when you partition. Hash by `follower_id` and "whom does Alice follow" reads one shard. "Who follows Bob" must ask every shard, because Bob's followers are wherever their own IDs landed. With 100 shards, each follower page costs 100 queries, and the slowest one sets your latency. A secondary index does not help, because in Cassandra each node indexes only its own rows.

**Instead**, keep two tables that hold the same edges, each partitioned for one question:

| Question | Table | Cost |
|---|---|---|
| Whom does Alice follow? | `following` | One partition |
| Who follows Bob? | `followers` | One partition per bucket |
| Does Alice follow Bob? | `following` | One row |

Friendship is symmetric, so it gets its own table with a row in each direction. A request lives in a separate pending table, and accepting it writes both `friends` rows.

**What fails next:** these lists are ordered by ID, not by time. If the product wants "newest followers first", cluster on `(since DESC, follower_id)`. An unfollow then needs the original `since`, which you read from `following`. Ask before you draw the schema.

> See [Cassandra and ClickHouse](/system-design/technologies/partitioned-and-analytical-stores).

### How do the two copies stay in agreement?

**The obvious approach** writes one row, then the other. **It breaks** when the process dies between them: Alice follows Bob while Bob has no such follower. Even a 0.01% failure rate on 500 million writes a day leaves 50,000 half edges daily.

**Instead**, write both rows and a change record in one Cassandra **logged batch**:

```
BEGIN BATCH USING TIMESTAMP :op_ts
  INSERT INTO following (...) VALUES (...);
  INSERT INTO followers (...) VALUES (...);
  INSERT INTO changes   (...) VALUES (...);
APPLY BATCH;
```

The coordinator first saves the batch on other nodes. If it dies halfway, one of them replays it until every part applies. A timeout therefore means unknown, not failed. Retry with the same timestamp, which is safe because writing the same row twice changes nothing.

**Order matters too.** A follow and an unfollow sent close together can reach a replica in reverse:

```diagram
action             stamped      reaches a replica     that replica keeps
follow Bob         t = 100      second                nothing: 100 < 101
unfollow Bob       t = 101      first                 a delete marker at 101
```

Cassandra keeps the write with the newest timestamp, so a late follow cannot revive a deleted edge. That works only if the service assigns the timestamp. Left to itself, the database stamps each write on arrival and gets the order backwards.

**What fails next:** the batch is not a transaction. It does not isolate, so a reader may see one direction a moment before the other. Two requests closer together than the clock skew between service instances can also resolve wrongly. A repair job compares the two tables range by range and copies or deletes using the newest timestamp.

> The general pattern is [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views), with an [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) as the change record.

### What about an account with 100 million followers?

**The obvious approach** keys `followers` by `followee_id` alone. **It breaks** for the famous account: one set of three replicas holds 100 million rows, about 3 GB in a single partition, and takes every new follow. Compaction and repair struggle long before you run out of disk.

**Instead**, split it:

`bucket = hash(follower_id) % bucket_count`

- Ordinary accounts use 1 bucket. Flagged large accounts use 100, so each bucket holds about 1 million rows, roughly 32 MB of raw data.
- A follow or unfollow still touches exactly one bucket, because the follower's ID picks it.
- To page through followers, walk bucket 0, then 1, and so on. The cursor is the bucket plus the last ID. Merging 100 partitions for one page of 50 is wasted work.

Do not give everyone 100 buckets, or a user with 200 followers costs 100 reads.

**What fails next:** an account grows past the limit. Changing its bucket count moves followers around, so it is a migration. Mark the account as migrating, write new changes to both layouts, copy the old rows with their original timestamps, then switch reads and drop the old partition.

Keeping the original timestamps is the detail that matters. A copy stamped "now" would overwrite an unfollow that happened during the migration.

> Background: [Sharding](/system-design/core-concepts/09-sharding-and-partitioning).

### How do you cache without serving a stale list?

**The obvious approach** caches a list on read and deletes it on write. **It breaks** on a race. A slow reader loads the old list, a follow commits and deletes the key, then the slow reader puts the old list back. It now lives there until the TTL ends.

**Instead**, give the reader permission to fill, and let a write revoke it:

```
on miss:   SET lease:{key} <token> NX EX 5
on write:  DEL {key}, lease:{key}
on fill:   if lease:{key} == <token> then SET {key} <list> EX 60
```

The fill check runs as a script, and both keys share a hash tag. A reader that started before the write finds its token gone and discards its result. Readers without a lease wait briefly and retry, which also stops a stampede on a popular list.

Cache first pages, counts and recent yes or no answers, not the whole graph. Reads and writes at quorum give you read-your-own-follow within a region.

**What fails next:** the delete itself fails or the service dies before sending it. The count consumer purges again from the change stream, and the TTL bounds whatever is left.

> Cache rules are in [Caching](/system-design/core-concepts/12-caching-patterns-and-invalidation).

### How do you find mutual friends and suggestions?

**Mutual friends** intersect two lists. Friend and following lists are small and already sorted by ID, so read both and merge them like two sorted arrays. For lists of 500, that is two partition reads and about 1,000 comparisons.

**The obvious approach to suggestions** walks two hops on request. **It breaks** on fan-out: 250 × 250 = 62,500 paths per person before removing duplicates, and one followed celebrity can add millions.

**Instead**, compute it in Spark from a snapshot:

1. Join `following` with itself on the middle user to get (viewer, candidate) pairs.
2. Skip middle users who follow more than a few thousand accounts. They add huge volume and little signal.
3. Score each candidate by the number of distinct paths, and keep the top few hundred per active user.
4. At serving time, drop anyone blocked or already followed since the snapshot.

**What fails next:** the job is late, so users see yesterday's list. That is harmless as long as step 4 runs live.

For a celebrity, do not touch their follower list at request time. Check which of the people the viewer follows also follow the celebrity, and show "Followed by 3 people you follow". The cost is bounded by the viewer's list.

> Serving precomputed candidates is [Search and Ranking](/system-design/playbooks/retrieval-and-ranking).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Write times out | A spinner, then the real state | Read the edge, or retry with the same timestamp |
| One replica down | Nothing | Quorum still succeeds, and hints and repair catch it up |
| Quorum lost for a partition | Follows for some accounts fail | Fail the write rather than accept it at a weaker level |
| Cache cluster lost | Slower lists | Limit store traffic and warm the hottest keys first |
| Kafka or relay down | Counts and notifications lag | Change records wait until the relay resumes |
| A node misses repair for too long | A removed follow can reappear | Run repair more often than tombstones are kept |

The last row is specific to delete-heavy graphs. An unfollow is stored as a delete marker that is eventually discarded. A replica that never saw it can then bring the edge back.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Two adjacency tables | One-hop queries read one partition | Double storage and writes |
| Logged batch, not a transaction | Both rows eventually apply | No isolation between them |
| Buckets for popular accounts only | Hot writes spread out | Full lists are read bucket by bucket |
| A cache in front | The store sees a small share of reads | Invalidation to get right |
| Two hops computed offline | Fast suggestions | Suggestions are hours old |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "It is a graph, so use a graph database" | Name the queries. One hop is a keyed lookup |
| "Add an index for followers" | A second table partitioned the other way |
| "A batch write keeps it consistent" | Both rows apply eventually, but a reader can see one first |
| "Delete the cache and it is consistent" | A slow reader can refill it, so fill under a lease with a TTL |
| "Shard by user ID" and nothing else | Say what happens to the 100 million follower partition |
| "Search the graph for suggestions on request" | Precompute two hops and filter at read time |

**How deep to go:** with one to two years of experience, the two tables, a cache and the celebrity split are enough. Senior candidates explain how the copies converge and how an unfollow beats a late follow.

## 60-second recall

- **Schema:** `following` by follower, `followers` by followee and bucket, `friends` by user.
- **Write:** one logged batch with a change record, then reply.
- **Order:** one timestamp per operation, newest wins.
- **Cache:** fill under a lease, delete on write, short TTL.
- **Celebrity:** 100 buckets, walked one at a time.
- **Numbers:** 16 TB per direction, 12,000 row writes and 100,000 list reads a second.
- **Offline:** anything two hops away.

:::depth Senior | What TAO teaches | A graph API does not need a graph database.
TAO models users and posts as objects, and follows and likes as associations. Its main queries are "the associations of this type from this object", served by a distributed cache over sharded MySQL. Everything starting at one object lives on one shard. Reads were about 99.8% of requests.

This design keeps that shape with a single cache tier. Across data centres you would add TAO's second idea: follower caches that serve reads, and one leader cache per shard that handles writes and sends invalidations. A single point per shard also stops many simultaneous misses from stampeding the database.

The price is that readers far from the leader can see old lists for a short time.

In an interview, borrow the shape and not the whole system. Say that objects and associations are your two tables, that reads go through the cache, and that you would add the two cache tiers only when a second data centre appears. Building them for one region adds a hop and an invalidation path for no benefit.
:::

:::depth Senior | A relay that does not turn Cassandra into a queue | Deleting processed rows leaves a wall of tombstones.
Put change records in a table partitioned by a short time window and a small shard number, say one minute and 16 shards. A relay reads each window, publishes to Kafka and saves how far it got. Let old windows expire by TTL instead of deleting rows one at a time.

A record can land in a window slightly late, so the relay stays a few seconds behind the clock and rereads recent windows. Publishing is at least once, so consumers must tolerate repeats.

Key the Kafka topic by follower ID, so one person's follow and unfollow are consumed in order. The order is the order published, so a consumer that keeps state should still compare `op_ts` before applying.

Watch the age of the oldest unpublished window. At 6,000 changes a second, a relay stalled for ten minutes is 3.6 million records behind, so it must be able to publish much faster than the normal rate to catch up.
:::

:::depth Senior | Counting followers | A blind upsert cannot say whether the edge was new.
Never count rows to draw a profile. Keep a counter and update it from the change stream.

The catch is that increments are not idempotent. A redelivered event counts twice. So does a follow sent again by an impatient client, because writing the same row twice looks the same as writing it once. Either accept drift and repair it, or let a conditional write decide whether the edge is new and pay for the extra round trips.

To repair, count edges from an offline snapshot and compare each result with the counter as it stood at snapshot time. Apply the difference, not the snapshot value, so follows that arrived during the job are not erased.

For example, the counter reads 1,000 at snapshot time and the snapshot holds 997 edges. By the time the job ends the counter reads 1,020. Subtract 3 to get 1,017, rather than writing 997.
:::

:::depth Senior | Mutual friends inside Redis | The neat command often cannot run in a cluster.
`ZINTERCARD` and `ZINTERSTORE` need both keys in the same hash slot. Two arbitrary users almost never share one, so the call fails with a cross-slot error.

Fetch the smaller set and test its members against the larger one with `ZMSCORE`, which checks many members in one round trip. Cache the answer for a few minutes.

Sketches do not rescue huge sets. HyperLogLog estimates unions well, but an intersection has to be derived by subtracting large estimates from each other. At 100 million followers and an error near 0.8%, the noise is in the hundreds of thousands, far larger than a true overlap of 12.

For example, checking 500 followed accounts against a set of 100 million is one command with 500 members on one shard. The reply is tiny and the cost depends on 500, not on 100 million. If the large side is bucketed, group the members by bucket and send one command to each.
:::

:::depth Staff | When buckets are not enough | Splitting one account's edges is a different partitioning idea.
Partitioning by the source user keeps each outgoing list together. This is an edge cut: simple and local, and unbalanced for famous accounts.

A vertex cut assigns each edge to a machine and copies a popular vertex wherever its edges are. Load evens out, but every list and count gathers from many machines. Follower buckets are already a narrow vertex cut applied only to flagged accounts, which is usually all you need.

Regions are the other pressure. Give each edge a home region, that of the follower, replicate it asynchronously and say plainly that readers elsewhere lag behind.

State the trigger. Move to more buckets when a partition passes a size or write rate you have tested, not when an account becomes famous on the news. A million rows per partition is a comfortable working target, and a monthly job can flag accounts before they reach it.
:::
