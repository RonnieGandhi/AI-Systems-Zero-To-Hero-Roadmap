A forum looks like two tables, posts and comments, until one post gets 10,000 replies and 200,000 votes in an hour. Then you have to load a deep tree quickly, count votes without everyone fighting over one row, and rank feeds that nobody has time to sort.

> **The answer in 30 seconds.** Keep posts, comments and votes in sharded PostgreSQL. Store each comment with its path from the root, so a branch is one index range. Commit each vote as a row, add up the changes in batches, and keep ready-sorted feeds in Redis.

## Functional requirements

1. Create communities, join them and publish posts.
2. Comment on posts and reply to comments, nested many levels deep.
3. Upvote, downvote or undo a vote on a post or comment.
4. Read community and home feeds sorted by hot, new or top.

**Out of scope:** search, awards, private messages and the moderation tooling itself. Offer them as follow-ups.

**Ask before designing:** may a confirmed vote ever be lost, how large can one thread get, and is the home feed only joined communities or also recommendations?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Feed latency | p99 under 200 ms | Feeds are sorted before anyone asks |
| Thread latency | p99 under 500 ms, even with 10,000 comments | Load a bounded slice of the tree |
| Vote latency | p99 under 50 ms | No counting inside the request |
| Vote accuracy | One vote per user per item, and none lost once confirmed | A unique row in a durable database |
| Score freshness | Within 5 seconds | Counting can be asynchronous |
| Availability | Reads 99.99% | Serve stale rankings when a worker is down |

## Capacity estimates

Take 50 million daily users who create 5 million posts, 50 million comments and 500 million votes a day, with 100 reads for each write.

| Estimate | Working | So what |
|---|---|---|
| Writes | 555M a day = 6.4K per second, about 32K at peak | 9 writes in 10 are votes |
| Reads | 100 × 6.4K = 640K per second on average | Serve feeds and threads from cache |
| Vote storage | 500M × 100 bytes = 50 GB a day, about 18 TB a year | Shard the votes |
| Hot counter row | 1 commit of 5 ms at a time = about 200 updates per second | A viral post needs batching |
| Ranked lists | 100K communities × 1,000 ids × 100 bytes = 10 GB per sort | They fit in Redis |

The sentence to say aloud: **votes are the write load and reads dwarf it, so never count or sort at request time.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Post | Community, author, title, body, score, hot rank | Post id, `(community_id, created_at)`. Sharded by community |
| Comment | Post, path, depth, score, body or tombstone | Unique `(post_id, path)`. Sharded by post |
| Vote | Value of -1, 0 or 1. This is the truth | Unique `(post_id, user_id, target_id)`. Sharded by post |
| Membership | Who joined which community | `(user_id, community_id)` |
| Ranked list | Post ids in order for one community and sort | Redis sorted set, rebuildable |

The indexes follow the reads:

```
posts     (post_id PK, community_id, author_id, title, body,
           ups, downs, hot_rank, removed, created_at)
            INDEX (community_id, hot_rank DESC)       -- rebuild and deep pages
            INDEX (community_id, created_at DESC)

comments  (comment_id PK, post_id, parent_id, path, depth,
           ups, downs, best, removed, body, created_at)
            UNIQUE (post_id, path)                    -- path COLLATE "C"
            INDEX (post_id, depth, best DESC)         -- top roots
            INDEX (post_id, parent_id, best DESC)     -- more replies

votes     (post_id, user_id, target_id, value, updated_at)
            PK (post_id, user_id, target_id)
outbox    (event_id PK, event_day, target_id, d_up, d_down)   -- vote's shard
applied   (event_day, event_id)  PK (event_day, event_id)     -- score's shard
```

The order of the vote key is deliberate. `(post_id, user_id)` as a prefix returns everything one viewer voted on in a thread with one range read, which is what colours the arrows.

## API design

```
POST /v1/communities
PUT  /v1/communities/{id}/membership   DELETE to leave
POST /v1/posts                         Idempotency-Key
PUT  /v1/posts/{postId}/vote           {value: -1|0|1}
PUT  /v1/comments/{commentId}/vote     {value: -1|0|1}
POST /v1/posts/{postId}/comments       Idempotency-Key
GET  /v1/posts/{postId}/comments?sort=best&cursor=
GET  /v1/comments/{commentId}/replies?cursor=
GET  /v1/communities/{id}/feed?sort=hot&cursor=
```

A vote is a `PUT` of the value you want, not an "upvote" action. Sending it twice changes nothing, so retries after a timeout are safe. Build the community into each post id and the post id into each comment id, so any request can find its shard.

## High-level design

### Where does a vote become true?

| | Database first | Redis first |
|---|---|---|
| The request does | One small transaction in PostgreSQL | A Redis script, then a publish to Kafka |
| Latency | A few milliseconds | About a millisecond or two |
| When you say OK, the vote is | Committed | Queued, not yet in the database |
| Hard part | Database write capacity | Repairing Redis and Kafka when they disagree |

**My advice:** database first. 32K small writes a second spread over a few dozen shards is about a thousand per shard, which is ordinary work. The thing that melts on a viral post is the **score counter**, not the vote row, because every voter updates the same counter. So write the vote row in the request and update the counter later, in batches. Pick Redis first only when measurements show the database cannot keep up.

> Not sure why one counter row is a problem? Read [Isolation and MVCC](/system-design/core-concepts/42-transaction-isolation-and-mvcc), then [Scaling Reads](/system-design/playbooks/hot-state-with-an-authority).

### Draw this

```board
group blue Read path: feed ranked
group green Vote write: votes pg
group purple Ranking, async: ranker kafka

feed [1,0] blue: Feed service | merges community lists | caches home feed 60 s
ranked [2,0] yellow: Redis ranked lists | sorted set per community | rebuildable
ranker [3,0] blue: Score worker | dedupes by event id | batches the changes

client [0,1] white: Client | web and mobile
comments [1,1] blue: Comment service | top roots by score | branches by path
pg [2,1] green: PostgreSQL shards | posts, comments, votes | plus an outbox table
kafka [3,1] purple: Kafka | vote and post events

posts [1,2] blue: Post service | communities, joins | post and outbox
votes [2,2] blue: Vote service | saves the wanted value | replies after commit

client -> feed: feed
client -> comments
client -> votes: vote
client -> posts: publish
posts -> pg
feed -> ranked
comments -> pg
votes -> pg: one transaction
pg ..> kafka
kafka ..> ranker
ranker -> ranked
ranker -> pg: add scores
```

Build it up in this order:

1. **Posts and comments** in one database, sorted by query.
2. **Deep threads are slow:** add the comment path.
3. **Votes contend:** write vote rows, move counting behind Kafka.
4. **Feeds are slow:** keep sorted sets per community in Redis.

### One vote, end to end

1. You tap up. The app colours the arrow and sends `PUT vote {value: 1}`.
2. The vote service reads the post id from the target id and goes to that shard.
3. In one transaction it saves your value and, if it changed, an outbox row with the difference.
4. It replies 200. Your vote is now committed, and the public score has not moved yet.
5. A relay publishes the outbox row to Kafka, keyed by the target.
6. The score worker gathers a second of events and updates the score once, skipping event ids it has already applied.
7. It writes the new rank into the community's sorted set.
8. The next feed or thread load shows the new score and order.

## Deep dives

### How do you load a 10,000-comment thread?

**The obvious approach** is `parent_id` on each row and a recursive query. It returns the whole tree: 10,000 rows of about 500 bytes is 5 MB to read, sort and send, for a reader who looks at the first screen.

**Instead**, give each comment a **materialized path**: its parent's path plus its own fixed-width number.

```diagram
path              depth  score   comment
0001              1      950     "Great post"
0001.000a         2      120       "Agreed"
0001.000a.000f    3      8           "Same here"
0001.000b         2      40        "Not quite"
0002              1      610     "Source?"
```

A branch is then one index range: every path between `0001.` and `0001/`, because `/` is the character after `.`. That needs byte-order comparison, so the column uses the `C` collation.

Do not load the whole tree. Fetch the top roots by score, then a few levels under each:

```
SELECT comment_id, path FROM comments
 WHERE post_id = :p AND depth = 1
 ORDER BY best DESC, comment_id LIMIT 200;

-- for each of those roots
SELECT * FROM comments
 WHERE post_id = :p
   AND path > :root_path || '.' AND path < :root_path || '/'
   AND depth <= 3
 ORDER BY path LIMIT 5;
```

Send all 200 branches as one `LATERAL` query or a single batch, not 200 round trips. Sort siblings by score in memory. Everything else sits behind "load more replies" with a cursor, and very deep chains behind "continue this thread".

Take the path segment from a database sequence, widened to about 8 base-36 characters. Numbering siblings 1, 2, 3 needs a counter per parent, and on a viral post every new top-level comment would queue on it.

**What fails next:** path order is creation order, so a root with thousands of replies returns its oldest, not its best. For those, page children by the `(post_id, parent_id, best)` index instead. Cache the first page of a hot thread for a few seconds, since everyone asks for the same one.

**The trap:** deleting a comment that has replies. Keep the row as a tombstone that shows "[removed]", or the whole branch loses its parent.

> Why the index shape decides this: [Indexing](/system-design/core-concepts/10-indexing-and-query-optimization).

### How do you count votes on a viral post?

**The obvious approach** adds one to the score inside the vote request. Every voter then waits for the same row lock. At about 200 commits a second per row, a post getting 2,000 votes a second builds a queue that never drains, and the waiting transactions hold connections that the rest of the shard needs.

**Instead**, the request records what changed, not the new total:

```
BEGIN
  INSERT INTO votes VALUES (:p, :u, :t, 0) ON CONFLICT DO NOTHING
  old = SELECT value FROM votes WHERE ... FOR UPDATE
  UPDATE votes SET value = :new
  if new != old:
    INSERT INTO outbox (event_id, event_day, target_id, d_up, d_down) VALUES (...)
COMMIT
```

The only row lock is on your own vote. Flipping from -1 to +1 gives `d_up = 1, d_down = -1`, a change of 2. A repeat request gives no event at all.

The score worker gathers about a second of events and applies them in **one transaction** on the score's shard:

```
BEGIN
  fresh = INSERT INTO applied (event_day, event_id) VALUES (...batch)
          ON CONFLICT DO NOTHING RETURNING event_id
  UPDATE posts SET ups = ups + coalesce(sum(fresh.d_up), 0),
                   downs = downs + coalesce(sum(fresh.d_down), 0)
   WHERE post_id = :id RETURNING ups, downs, created_at
COMMIT
ZADD hot:{community} rank post_id
```

Ten thousand votes on one post become a handful of row updates. The changes add up in any order, so you can partition the topic by target and batch well. The Redis write sends the **absolute** rank from the current score, for every post in the batch, even when all its events had been seen. A replay after a crash then repairs Redis instead of skipping it.

**The trap:** "Kafka gives us exactly once." A change data capture restart can publish an outbox row again. The `applied` table is what stops double counting, so keep ids longer than your longest replay. Partition it by `event_day`, the day stamped on the event when it was written, so a replay lands in the same partition, and drop whole partitions.

**What fails next:** the worker falls behind and scores look frozen. Votes are safe in the database. Show the voter their own change on the phone, alert on consumer lag, and recompute a suspect score from the vote rows.

> See [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views) and [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### How is "hot" ranked, and when is it recalculated?

**The obvious approach** divides score by age, such as `score / (hours + 2)^1.5`. It works on a small site, but every rank changes every second, so you must keep recomputing millions of posts that nobody voted on.

**Instead**, use Reddit's classic formula, where `score` is upvotes minus downvotes:

```
hot = sign(score) * log10(max(|score|, 1)) + (created_at - epoch) / 45000
```

The time term uses the **creation** time in seconds, so a post's rank changes only when its votes change. No job sweeps old posts to decay them. Newer posts simply start higher: 45,000 seconds is 12.5 hours, and a post that much younger needs ten times fewer points to tie.

The logarithm also means the first 10 votes count as much as the next 90. Early voters matter a lot, which is why new-post voting rings are the attack to watch.

So the score worker calls `ZADD` for the posts that received votes, and trims each set to 1,000 entries. "New" is the same structure scored by creation time. "Top this week" is a separate set per window, rebuilt on a schedule. Page past 1,000 from the database index.

Comments use a different order. "Best" uses the lower bound of a confidence interval, so one lucky upvote does not beat a comment with 90 upvotes out of 100.

**What fails next:** ranks move while someone scrolls. Page with a `(rank, post_id)` cursor, not an offset, and let the app drop the occasional repeat.

### How do you build the home feed?

**The obvious approach** pushes every new post into every member's feed. One post in a community of 20 million means 20 million writes, mostly for people who never open the app.

**Instead**, merge at read time:

```
ids = for each of the viewer's 50 most visited communities (pipelined):
          ZREVRANGE hot:{community} 0 24            -- at most 1,250 ids
merge by rank relative to each community's top post
drop removed, blocked and already seen
cache home:{viewer} for 60 s
```

Raw hot ranks let large busy communities crowd out small ones. Because the rank is mostly creation time, compare each post's gap to its own community's top post rather than dividing raw numbers, and say that this is a product choice.

Do not precompute for everyone. Refreshing 50 million feeds every five minutes is about 167,000 merges a second. Compute on demand, and serve a slightly stale copy while a fresh one is built. Anonymous front pages are identical for everyone, so cache them at the CDN.

**What fails next:** a popular community's sorted set becomes a hot key, read by millions of merges. Keep a copy of its top 25 in each feed server for a few seconds, or read from replicas.

> Same push or pull question, different answer: [news feed](/system-design/problems/06-news-feed-system).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Redis lost | Feeds are slow for a while | Rebuild sets from the post indexes, lazily and coalesced |
| Score worker dies | Scores lag | Another consumer resumes. `applied` stops double counting |
| Kafka is down | Scores freeze, voting still works | The outbox keeps events until it returns |
| Vote shard primary dies | Votes fail for some posts | Promote a synchronous replica, fence the old one |
| Vote request times out | The arrow may or may not be saved | Send the same `PUT` again |
| Replica lag | Your new comment is missing | Read your own writes from the primary for a few seconds |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Database-first votes | A confirmed vote is committed | More database shards |
| Batched score updates | No lock queue on viral posts | Scores lag by a few seconds |
| Materialized path | A branch is one range read | Moving a subtree means rewriting paths |
| Merge feeds at read | Cheap posting in huge communities | More work per home page, hence the cache |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Increment the score on each vote" | Store one vote per user, and apply old-to-new differences |
| "Fetch the comments with a recursive query" | Read a bounded set of roots and branches by path |
| "A cron job recalculates all hot scores" | The rank changes only when votes do |
| "Redis holds the votes" | The database holds the votes, Redis holds rankings you can rebuild |
| "Push posts to all subscribers" | Merge community lists at read time |

**How deep to go:** with one to two years of experience, a clear comment tree design and a vote path that cannot double count is strong. Senior candidates are expected to raise hot posts, replays and cache rebuilds unprompted.

## 60-second recall

- **Truth:** PostgreSQL. Comments and votes sharded by post, posts by community.
- **Tree:** materialized path, unique `(post_id, path)`, load top roots first.
- **Vote:** PUT the value, commit row and difference together, count in batches.
- **Dedupe:** event ids recorded in the same transaction as the score.
- **Hot:** log of score plus creation time, so only votes move it.
- **Home:** merge community sorted sets at read, cache briefly.
- **Line to remember:** the vote is a fact, the score is a summary.

:::depth Senior | The other design: accept votes in Redis | Faster, and you inherit a reconciliation problem.
A Lua script reads the user's old vote, writes the new one and adjusts the counter in one atomic step. The service then publishes the change to Kafka and waits for all in-sync replicas.

Redis and Kafka do not share a transaction. If the publish times out, you do not know whether the event arrived. Keep a pending marker, republish with the same event id, and let consumers deduplicate. Do not blindly roll Redis back.

A missing key must not mean "has not voted". After eviction or failover, fall back to the database. Call the response "accepted", because a Redis failover plus a lost publish can still drop a vote.

Here you key the topic by user, so two flips from one person reach the database writer in order, and the writer derives the difference from the stored row rather than trusting the event.
:::

:::depth Senior | Adjacency list, closure table or nested sets | Why the path wins for a forum, and when it does not.
- **Adjacency list** (`parent_id` only) is the simplest and fine for shallow threads. Deep reads need a recursive query.
- **Closure table** stores every ancestor and descendant pair. Queries are flexible, but a comment at depth 20 writes about 20 rows.
- **Nested sets** read subtrees fast, but one insert renumbers a large part of the tree. That is fatal for a live thread.
- **Materialized path** writes one row and reads a branch as a range. Its limits are path length and costly moves, and forum comments never move.

Keep `parent_id` as well. It is cheap, powers "more replies" and lets you repair paths. With 8-character segments, a 512-byte path column holds more than 50 levels, so cap nesting below that and attach deeper replies to the last allowed parent.
:::

:::depth Senior | Best, controversial and rising | Three sorts that are not just the score.
**Best** takes the lower bound of the Wilson confidence interval for the upvote share. A comment with 1 upvote and no downvotes ranks below one with 90 of 100, because one vote proves little.

**Controversial** favours many votes split almost evenly. A common shape is total votes raised to the power of the smaller side divided by the larger.

**Rising** looks at votes per minute for posts only a few hours old, so it needs recent counts per time bucket rather than a lifetime total.

All three need upvotes and downvotes stored separately, not just the difference. That is why the event carries `d_up` and `d_down`.
:::

:::depth Staff | Vote manipulation | Accept the vote, then decide how much it counts.
Rings of accounts voting together are a ranking attack, not a storage problem.

- Rate limit per account, address and device at the gateway.
- Run detection on the event stream: new accounts, identical voting patterns, bursts from one source.
- Give suspicious votes zero weight in ranking, without deleting the rows. You can restore them if you were wrong.
- Do not tell the attacker. Their own view still shows the vote.

This works because rankings are derived. Change the weighting rules, recompute from the vote rows, and the sorted sets follow. Fuzzing the displayed counts slightly also makes probing harder.
:::

:::depth Staff | Removal must beat the cache | A deleted post in a sorted set is still a deleted post.
Feeds, the CDN and the search index are all copies, and they lag.

Mark the row removed first. Then check that state when hydrating ids into posts, so a stale id in a sorted set simply renders nothing. Events remove it from Redis and the index afterwards.

The same rule covers blocked users and private communities: authorise at read time against the source of truth. Purge the CDN as cleanup, and keep the time to live on anonymous pages short.
:::
