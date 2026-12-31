"Show the top 100 and my rank" sounds like one `ORDER BY`. The top 100 is easy with any index. Your own rank among 10 million players means counting everyone above you, while scores keep changing, and that is what this question is about.

> **The answer in 30 seconds.** Keep one Redis sorted set per board and time period, which gives rank and top K quickly. Write every score event to a durable log first and apply it to Redis from there, so the boards can be rebuilt. Encode the tie-break inside the score, and archive each board before you delete it.

## Functional requirements

1. Trusted game servers set or add to a player's score.
2. Show the top K, a player's own rank and the players around them.
3. Show standings among friends.
4. Daily, weekly and all-time boards per game, with past results kept.

**Out of scope:** anti-cheat detection, rewards and matchmaking.

**Ask before designing:** is an exact rank needed or is "top 5%" enough, who may submit scores, and do any ranks pay out money? Each answer removes or adds a whole part of the design.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Read latency | Top K under 10 ms, own rank under 50 ms, p99 | A structure that keeps order as you write |
| Update latency | Accepted under 10 ms, p99 | One durable append, apply afterwards |
| Freshness | A board reflects a score within 2 s | Short asynchronous apply |
| Durability | No accepted score is lost | A log that can rebuild any board |
| Fairness | Ties resolve the same way every time | Earlier achiever wins |
| Availability | 99.99% | Replicas for every board |

## Capacity estimates

Take 100 million players, up to 10 million on a board, about 1,000 live boards, 100,000 score updates, 50,000 top-K reads and 200,000 rank lookups per second.

| Estimate | Working | So what |
|---|---|---|
| One board | 10 million × 150 bytes (assumed) = 1.5 GB | Fits comfortably on one node |
| All boards | 1,000 × 1.5 GB = 1.5 TB as an upper bound | A cluster, spread by board |
| Operations | 350,000 per second over 16 primaries = 22,000 each | Fine on average |
| Busiest board | Can take most of the traffic alone | Give it its own node and read replicas |

The sentence to say: **memory is easy, a single hot board is the problem**, because one sorted set cannot be split by adding nodes.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Score event | Player, board, points, time, event id | Log position |
| Board | Member and composite score, ordered | Game and period |
| Apply position | Last log offset applied | Next to its board |
| Player profile | Display name and avatar | Player id |
| Snapshot | Final top 10,000 of a closed period | Board, period, rank |

The log and the snapshots are the durable record. The sorted set is a fast view of it.

```
Redis, all in one slot because of the {braces}
  lb:{chess:2026-W12}              sorted set  player -> composite score
  lb:{chess:2026-W12}:offset       last applied log offset
  lb:{chess:2026-W12}:seen:<id>    applied event ids, with expiry

Log          partitioned by board id, so one board's events stay in order
PostgreSQL   snapshots (board, period, rank, player_id, score)
             PRIMARY KEY (board, period, rank)
```

## API design

```
POST /v1/boards/{id}/scores     {player_id, points, mode: set|add, event_id, at}
GET  /v1/boards/{id}/top?k=100
GET  /v1/boards/{id}/players/{pid}            -> {rank, score}
GET  /v1/boards/{id}/players/{pid}/around?n=10
GET  /v1/boards/{id}/players/{pid}/friends
```

Only game servers may call `POST`. It returns `202` once the event is in the log. If it times out, send the same `event_id` again. `at` is when the match ended, so a retry or a replay keeps the same time.

## High-level design

### A database index or a sorted set?

| | SQL table with an index on score | Redis sorted set |
|---|---|---|
| Top 100 | Fast | Fast, O(log N + K) |
| Rank of one player | Counts every row above them | O(log N) |
| 100,000 updates a second | Heavy index churn | Comfortable across a cluster |
| Choose it for | Small boards, or results read rarely | Live ranking |

**My advice:** Redis sorted sets for live boards, a database for history. If your product has 50,000 players and a board refreshed every minute, SQL is enough, and saying so is a good sign.

> Background on the structure: [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

### Draw this

```board
group green Write path: game writer log applier
group blue Read path: player reader

game [0,0] white: Game server | only trusted writer
writer [1,0] white: Score writer | validates | requires an event id
log [2,0] purple: Score log | durable and replayable | accepted once stored
applier [3,0] blue: Applier | one script per event | skips repeats
player [1,1] white: Players
reader [2,1] blue: Rank reader | top, rank, around | friends
redis [3,1] green: Redis sorted sets | one per board and period | replicated
history [3,2] yellow: PostgreSQL | final top 10,000

game -> writer
writer -> log
log -> applier
applier -> redis: apply
player -> reader
reader -> redis
redis ..> history: on close
```

1. **One sorted set:** `ZADD` to write, `ZREVRANK` for rank.
2. **Make it survive:** put a log in front and apply from it.
3. **Split by board and period:** each key lives on one node.
4. **Close a period:** grace time, snapshot, then expire.

### One score, end to end

1. A match ends. The game server sends 50 points for player 7 with an event id built from the match and player.
2. The score writer checks the caller and the value, appends to the log and replies `202`.
3. The applier reads the event and runs one script on the board's node.
4. The script skips repeats, adds the points, re-packs the score and records the offset.
5. The player asks for their rank. The reader calls `ZREVRANK` on a replica and adds 1.
6. When the week closes, the top 10,000 is copied to PostgreSQL.

## Deep dives

### How do you break ties?

**The obvious approach** stores points as the score and a timestamp elsewhere, then sorts ties at read time. A tie group of 100,000 players on a popular score makes every rank query expensive, and `ZREVRANK` cannot see your second field.

**Instead**, a sorted set orders by one number, so pack both values into it. For a weekly board:

`composite = points × 1,000,000 + (999,999 − seconds since the week began)`

A week has 604,800 seconds, so the time fits. More points always wins, and for equal points the earlier time gives a larger number. Scores are 64-bit floating point, exact only up to 2^53, so points must stay below about 9 billion. Two players in the same second are ordered by member id, which is arbitrary but stable.

An all-time board has no week to count from. Years of seconds need a far bigger time field and leave room for only a few million points, so count minutes there, or drop the time tie-break.

For example, two players both reach 500 points, one 100 seconds into the week and one 200 seconds in. Their composites are 500,999,899 and 500,999,799, so the earlier one ranks higher.

**The trap:** `ZINCRBY` on a packed score. Adding points this way keeps the old time part. Read, unpack, add and repack inside one script:

```
old    = ZSCORE board player
points = old and floor(old / 1000000) or 0
points = points + delta
ZADD board (points * 1000000 + 999999 - event.seconds_into_week) player
```

The time comes from the event, never from the script's clock, so a replay gives the same number.

### What if Redis loses data?

**The obvious approach** updates Redis, then publishes the event. A crash between the two leaves a score that no rebuild can recover. And Redis replication is asynchronous, so a failover can drop recent writes.

**Instead**, the log comes first and the board records how far it has read:

```diagram
log───►applier───►one Lua script on the board's node:
                      offset <= stored offset ? do nothing
                      stored offset is not what I expect ? tell me, I rewind
                      event_id already seen ? store the offset only
                      else update score, keep event_id AND store offset

failover or restore───►read stored offset───►replay the log after it
```

The script updates the sorted set and the offset together, so any copy of the board is consistent with its own offset. The applier sends each event with the offset it believes was applied last. After a failover to an older replica the stored value is smaller, so the script refuses, and the applier goes back instead of skipping the lost events.

The offset does not catch a game server's retry, which lands in the log at a new offset. That is what the `event_id` check is for. Those ids cost memory: at 100,000 events a second, ten minutes is 60 million of them, several gigabytes. Keep the window just longer than your retries.

Keep the log longer than the age of your oldest restorable snapshot of Redis.

> See [Scaling Reads](/system-design/playbooks/hot-state-with-an-authority) and [Kafka](/system-design/technologies/kafka-as-replayable-log).

### How do you rank 100 million players?

**The obvious approach** adds more Redis nodes. One sorted set is one key, and one key lives on one node, served by one thread.

| Option | How | Cost |
|---|---|---|
| One sorted set | About 15 GB on one node, plus read replicas | Exact, but every write hits one core |
| Split by player hash into 16 | Merge each shard's top K | Exact top K, rank needs 16 `ZCOUNT` calls |
| Score histogram | Count players per score bucket | Approximate rank, very cheap |

Start with one set and read replicas. When writes exceed one node, split by player hash and serve deep ranks from the histogram. People care whether they are 47th, not whether they are 4,812,334th or 4,812,900th.

The merge is exact: a player in the global top 100 must be in the top 100 of their own shard, or 100 players there already beat them. So read 100 from each, 1,600 entries, and merge. Cache the result for a few seconds.

On a hot board, separate the two loads before you split. Writes go to the primary in batches: the applier can put 100 events in one script, since they are already in order. Reads of the top list come from a one second cache, and rank lookups go to replicas. Each replica holds the whole board, so three replicas of a 15 GB board cost 45 GB for read capacity alone. Splitting by hash is the last step, because it makes every exact rank a fan-out.

**The trap:** splitting by score range and asking only the top shard for the top 100. That shard may hold 40 players, so you must continue into the next one, and players move between shards as scores change.

> See [Sharding](/system-design/core-concepts/09-sharding-and-partitioning).

### How do friends and "around me" work?

**The obvious approach** keeps a friends board per player. One score change then writes to every friend's board, and 100 million players means 100 million extra sets.

**Instead**, compute on read. A friends board is small: fetch the friend list, ask for all their scores with one `ZMSCORE`, sort in the service and drop those with no score. For a player with thousands of friends, cache the result briefly.

"Around me" is two calls: get my rank, then read from rank minus 10 (never below 0) to rank plus 10. The board can move between the calls, so run both in one script if the rows must agree. Display names come from a separate cache in one batch read.

**What fails next** is one huge tie group or a missing player. A player with no score has no rank, so return that plainly instead of rank zero. When several rows share points, decide whether to show 1, 2, 3 or a shared 1, 1, 3. For shared ranks, count only the members with more points, using `ZCOUNT board (points + 1) × 1,000,000 +inf`, and add 1.

### How does a weekly board reset?

**The obvious approach** snapshots at midnight and deletes the key. Any score that arrives between the two steps is gone.

**Instead**, never clear a key. Derive the key from the **time of the match**, so this week and last week are different keys and nothing has to switch at midnight.

A late result still lands in last week's board during a grace period, say an hour. Then close it: apply the log up to the cutoff, save the top 10,000, confirm the rows are stored, and only then set the old key to expire. Results later than the grace period are rejected, so say that to the game team. Pay rewards from the saved snapshot, never from a live replica.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Board primary dies | Rank a little stale for seconds | Promote a replica, applier rewinds to its offset |
| Applier falls behind | New scores appear late | Batch events per board, add consumers across boards |
| Log unavailable | Score posts fail | Game servers keep the result and resend the same id |
| All of Redis lost | Boards empty | Restore Redis snapshots, replay the log after their offsets |
| Snapshot job fails | History delayed | Old key stays until rows are confirmed |
| Hot board | Slow ranks | Its own node, more replicas, then split |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Sorted sets in memory | Fast rank and top K | RAM for every board and replica |
| Log before apply | Rebuildable boards | A score shows up slightly later |
| Time packed into the score | One command answers order | A cap on the maximum score |
| Histogram for deep ranks | Cheap answers at any size | Approximate positions |
| Read replicas | Room for read traffic | Reads can be a second stale |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "`SELECT COUNT(*)` of higher scores" | A sorted set finds rank in logarithmic time |
| "Redis is the database" | The log and snapshots are durable, Redis is a view |
| "Clients submit their score" | Only the game server, which saw the match |
| "Shard the sorted set" with no detail | Say how top K and rank work across shards |
| "Reset the board at midnight" | New key per period, grace time, then archive |

**How deep to go:** with one to two years of experience, sorted sets, tie-breaking and periodic boards make a strong answer. Senior candidates are expected to cover rebuild and the hot board.

## 60-second recall

- **Store:** one sorted set per board and period.
- **Writes:** log first, apply by script, remember the offset.
- **Ties:** points times a multiplier plus reversed time.
- **Huge boards:** hash split for top K, histogram for rank.
- **Friends:** fetch scores and sort on demand.
- **Reset:** new key, grace, snapshot, expire.
- **Line to remember:** the sorted set is a view, not the record.

:::depth Senior | Percentile from 1,000 counters | Rank without asking where everyone is.
Divide the score range into buckets and keep a count in each. A player's approximate rank is the number of players in all higher buckets, plus a share of their own bucket.

Each update moves one player from one bucket to another, so the script needs the old score. Do both in the same call, or counts drift. A thousand 8-byte counters are about 8 KB.

The error comes only from your own bucket. With balanced buckets that is about 0.1% of players. Scores cluster, so set bucket edges from the real distribution and not at equal widths, and rebuild the histogram when you move them.

A Count-Min Sketch does not work here. It estimates how often one exact value occurs, while rank asks how many players fall above a value. Use the histogram for "top 5%", never for prizes.

For example, with 10 million players, 400,000 in higher buckets and 20,000 in yours, take half of your own bucket. The estimate is 410,000 above you, so you are in about the top 4.1%.
:::

:::depth Senior | Stopping impossible scores | A leaderboard attracts cheats the moment it pays anything.
Accept scores only from servers, authenticated to each other, with an event id built from the match and player, so a retried result counts once within the retention window.

Then check plausibility: points per match, matches per hour and sudden jumps. Do not block the write path on this. Flag, hide from the public board and review.

Because every event is in the log, you can remove a cheater's events and rebuild a board into a fresh key, then switch readers to it. Without the log you can only guess what the score should have been.

Keep the raw inputs, such as match length and opponents, in the event. Checks you invent next month can then run over old events. Require review before any payout, and freeze the snapshot while a dispute is open. Tell the flagged player nothing until review ends, or they learn where your limits are.
:::

:::depth Senior | Scores that fade | Do not rewrite 10 million members every night.
If recent play should count for more, add points with a weight that grows over time, `points × 2^(t / half_life)`. Old scores then fall behind in relative terms without being touched.

The numbers grow without limit, so this needs periodic rescaling into a fresh key, and it cannot share the packed tie-break format.

A rolling board built by combining the last seven daily sets with `ZUNIONSTORE` is simpler and easier to explain. Its cost grows with every member of all seven sets, so compute it in the background, not per request. In Redis Cluster the inputs and the output must share a hash slot, so put the braces around the game name only for these keys. Do not use packed scores as inputs, because adding two of them adds their time parts too.

With a half life of one week, a point scored today weighs twice as much as one from last week. After 50 weeks the weight is about 2^50, near the limit of exact numbers, which is why you divide every score down into a new key long before that.
:::

:::depth Staff | One board for the whole world | Regions cannot all own the same rank.
Give each region its own writable boards, and give each player a home region. Ship score events to one region that builds the global board, and serve copies of it elsewhere.

For a top list alone there is a cheaper route: merge each region's top K, which is exact as long as a player's whole score lives in one region. A player who plays in two regions breaks that, and their scores must be combined before ranking.

The global view then lags by seconds to a minute, which is normally acceptable. State it in the product. Writing one sorted set synchronously from several continents adds a round trip to every score and still needs an owner.

Carry the home region in the player id, so any server knows where to send a score. Moving a player between regions is then a small migration: stop writes, copy the score, change the home.
:::

:::depth Staff | When everyone refreshes at once | Season end is a read spike.
The top 100 is the same for everyone. Cache it in the service for a second, and let only one request refill an expired entry, so thousands do not hit Redis together. That is the [cache stampede](/system-design/core-concepts/12-caching-patterns-and-invalidation) problem. With 50,000 top-K reads a second and 20 service instances, a one second cache turns them into about 20 Redis reads a second per board.

Push updates of the top list to connected clients instead of having each poll. Under overload, serve a slightly old list before you slow down score ingestion.

Refresh the cached list slightly before it expires, and add random jitter, so that the boards do not all expire in the same instant. Do the same for display names, which are read with every row.
:::
