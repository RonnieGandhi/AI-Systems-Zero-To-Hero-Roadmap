A home feed sounds like one query: recent posts from the people I follow. Run it 58,000 times a second and it collapses, so the real question is how much of the answer you build before anyone asks.

> **The answer in 30 seconds.** When an ordinary account posts, push the post ID into each follower's cached feed. For accounts with huge followings, do not push, and merge their recent posts in when the reader opens the app. Check permissions at read time, rank a few hundred candidates, and load full posts only for the page you show.

That is a hybrid. The interview is about why, and where it leaks.

## Functional requirements

1. Create posts, and follow or unfollow accounts.
2. Show a home feed, ranked or newest first.
3. Page through the feed without repeats.

**Out of scope:** comments, ads and messaging. Mention them and move on.

**Ask before designing:** is the feed ranked or newest first, how large is the biggest following, and how stale may a feed be?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | Feed loads in under 200 ms at p99 | The feed is built before the request |
| Freshness | Most followers see a post within 5 seconds | Fan-out as soon as a post commits |
| Availability | The feed still loads when ranking is down | A chronological fallback |
| Visibility | Deleted and blocked posts never show | A check on every read |
| Scale | 500 million daily users | Sharded caches that hold IDs only |

## Capacity estimates

Take 500 million daily users, 100 million posts a day, 5 billion feed loads a day and 200 followers on average.

| Estimate | Working | So what |
|---|---|---|
| Push | 100M posts × 200 = 20 billion feed entries a day | About 230,000 writes per second |
| Pull | 58,000 loads per second × 200 authors | About 11.6 million author lookups per second |
| One huge account | 50 million writes ÷ 230,000 per second | Over 3 minutes of the fleet's normal work |
| Feed cache | 500M users × 500 entries × 16 bytes | 4 TB per copy of raw data, several times that in Redis |
| Ranking work | 58,000 loads × 500 candidates = 29 million scores a second | The model must be cheap and batched |

On average **pull does about 50 times more work**, so push wins. But the average hides the tail, and that is why the answer is a hybrid.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Post | Author, text, media reference, status | Post id, and `(author_id, created_at, post_id)`. The truth |
| Follow | Who follows whom | By follower, and by followee |
| Home feed | Up to 500 post IDs, scored by time | `feed:{user}` in Redis, derived |
| Author recent list | A big account's latest post IDs | `recent:{author}`, derived |
| Ranked page list | Ordered IDs for one scrolling session | Cursor, kept for a few minutes |

```
posts      PRIMARY KEY (post_id)            post_id carries its shard
           INDEX (author_id, created_at, post_id)
outbox     written in the same transaction as the post
follows    PRIMARY KEY (follower_id, followee_id)     "whom do I follow?"
followers  PRIMARY KEY (followee_id, follower_id)     "who follows me?"

feed:{u}     sorted set, score = created_at in ms, member = post_id, max 500
post:{id}    cached post, or a "deleted" marker
```

The follow graph is stored twice because it is asked two different questions. `follows` is the write you acknowledge, and `followers` is built from its change stream. Media lives in object storage behind a CDN, and a post holds only the reference.

## API design

```
POST /v1/posts            Idempotency-Key
GET  /v1/feed?limit=20&cursor={opaque}
PUT  /v1/users/{id}/follow     DELETE to unfollow
```

The cursor is opaque on purpose, because what it holds depends on the feed mode. A retried post with the same key returns the first post, so a flaky network does not publish it twice to every follower.

## High-level design

### When does the feed get built?

| | Push on write | Pull on read | Hybrid |
|---|---|---|---|
| A read costs | One cache lookup | Merging every followed account | A lookup plus a few merges |
| A post costs | One write per follower | One write | One write per follower, except for big accounts |
| Breaks when | Someone has 50 million followers | People follow many accounts | You handle the boundary badly |
| Wasted work | Feeds nobody opens | None | Less than push |

**My advice:** hybrid, starting from push. Reads far outnumber posts, so pay at write time while that is cheap. Pull is the right answer for a small product, where one database query with an index is enough and a fan-out pipeline is premature.

### Draw this

```board
group green Write path: posts db log
group blue Read path: ranker feed hydrate

client [0,0] white: Client | posts and reads
posts [1,0] blue: Post service | idempotent create
db [2,0] green: Posts database | post + outbox | one transaction
log [3,0] purple: Kafka | post events
ranker [0,1] white: Ranker | 500 candidates | 50 ms budget
feed [1,1] blue: Feed service | merge and filter | ranks, loads top 20
cache [2,1] yellow: Feed cache | 500 post IDs per user
fanout [3,1] blue: Fan-out workers | skip big accounts
hydrate [1,2] yellow: Post cache | full posts
big [2,2] yellow: Big account posts | pulled at read time
graph [3,2] yellow: Social graph | follower lists

client -> posts: post
posts -> db
db ..> log: CDC
log ..> fanout
fanout -> graph: followers
fanout -> cache
client -> feed: open feed
feed -> ranker
feed -> cache
feed -> big
feed -> hydrate: top 20
```

Grow it in steps: one query over followed authors, then precomputed feeds, then an exception for big accounts, then ranking.

### One post, from publish to screen

1. The author posts. The post service writes the post and an outbox row in one transaction and replies.
2. A change-data-capture reader publishes the event to Kafka.
3. A fan-out worker sees an ordinary author and reads their followers a page at a time.
4. It adds the post ID to each active follower's sorted set.
5. A follower opens the app. The feed service takes the cached IDs and adds recent posts from big accounts they follow.
6. It drops anything deleted or blocked, ranks what is left and saves that order.
7. It loads the top 20 posts and returns them with a cursor.

## Deep dives

### How does a post reach followers' feeds?

**The obvious approach** is for the post service to write the database and then loop over followers, or publish to Kafka itself. A crash between the two steps leaves a post that no follower ever sees, and nothing notices.

**Instead**, the post and an outbox event commit **in one transaction**, and a change-data-capture reader publishes the event. Fan-out workers split the follower list into tasks of a few thousand, and record each finished page.

```
for page in followers(author):
    for user in page:                      -- pipelined per Redis shard
        if EXISTS feed:{user}:             -- only feeds that are warm
            ZADD feed:{user} created_at post_id
            ZREMRANGEBYRANK feed:{user} 0 -501     -- keep the newest 500
    save cursor
```

Events arrive at least once, so workers repeat work. That is harmless: adding the same member to a sorted set twice leaves one entry.

**The trap** is the `EXISTS` check, which must be in the same script as the `ZADD`. Without it, pushing to a user whose feed was evicted creates a feed with one post in it. The next read finds a key, assumes it is complete and shows one post.

**What fails next** is lag. With no limit on who gets pushed, one author with 2 million followers, queued ahead of thousands of small ones on the same partition, delays all of them. Page-sized tasks let workers interleave.

> See [Derived views](/system-design/playbooks/ordered-facts-and-derived-views).

### Where is the celebrity line?

**The obvious approach** pushes everything. At 50 million followers one post is 50 million writes, and every other post waits behind it.

**Instead**, pick a follower count, say 10,000, above which posts are not pushed. Treat it as a tuning knob tied to queue lag, not a constant.

At read time, take the reader's cached IDs, add the latest posts from the few big accounts they follow, and remove duplicates. If a reader follows 20 of them, that is 20 more lookups per load, over a million a second across the fleet, mostly for the same few keys. Keep those recent lists replicated and cached in each feed server for a few seconds. Take only posts from the last day or two, with a cap per author.

**The trap:** an account drops below the line and its older posts vanish from feeds, because they were never pushed. Keep pulling such an author for a transition period, or backfill. Use two thresholds, for example start pulling above 10,000 and resume pushing below 8,000, so an account does not flap. Deduplication at read time makes overlap safe, so err towards doing both.

### What about deleted and blocked posts?

**The obvious approach** removes a deleted post from every feed. For a big audience that takes minutes, and a block or a privacy change would mean the same work again.

A post ID in your feed is a suggestion, not permission. Check every candidate at read time:

```board
title: Read path funnel
pushed [0,0] yellow: Cached feed IDs | up to 500
pulled [0,1] yellow: Big account posts | recent IDs
merge [1,0] blue: Merge | drop duplicates
filter [2,0] blue: Visibility filter | deleted, blocked, private
rank [3,0] white: Rank | 50 ms budget
load [3,1] blue: Load top 20 | from the post cache
chrono [2,1] red: Newest first | if the ranker misses

pushed -> merge
pulled -> merge
merge -> filter
filter -> rank
rank -> load
rank !> chrono
```

Cache those checks, but order the writes carefully. The delete path commits to the database, then **overwrites** `post:{id}` with a "deleted" marker before it reports success. Readers fill that cache only when the key is empty (`SET NX`), so a slow reader holding the old row cannot put the post back. If writing the marker fails, retry it from the change stream.

Blocks and follows work the same way: the write updates the reader's cached set before it returns. Clean dead IDs out of feeds lazily, and fetch more candidates than you need so filtering still leaves a full page.

### How do ranking and pagination work together?

Ranking is a funnel: gather about 500 candidates, score them with a cheap model, then load full content for the top 20. Give the ranker a time budget such as 50 ms. If it misses, **return newest first**. A slightly dull feed beats an empty one.

**The obvious approach** to paging is `offset=20`. New posts arrive at the top, everything shifts down, and page two repeats page one. Pagination differs by mode:

- **Newest first:** the cursor holds the last item's time and post ID. Ask for scores up to that time, then skip entries at exactly that time which you already showed. Time alone skips or repeats posts created in the same millisecond.
- **Ranked:** scores change between requests. Save the ordered list of IDs for about 10 minutes and let the cursor hold the list's id and a position.

The saved list freezes order, not permission, so filter each page again. New posts do not slip into the middle of a session. Show a "new posts" button that starts a fresh list.

**What fails next:** the saved list expires while someone reads. Build a new one and exclude IDs the client says it has shown, rather than returning an error.

> More on the funnel in [Retrieval and ranking](/system-design/playbooks/retrieval-and-ranking).

### What if the feed cache is empty?

Returning users and failed Redis nodes look the same: there is no feed. **Rebuild on demand** by pulling recent posts from followed accounts, with a cap on accounts and age, then store the result.

The race is with fan-out. A post published during the rebuild is skipped, because the key does not exist yet. So create the key first with a placeholder entry and a "building" flag, let pushes land in it, then merge the backfill and mark it ready. Readers who find it still building use the pulled result.

The feed cache is derived data, so losing it costs latency, not posts. The danger is a whole shard rebuilding at once, since each rebuild is hundreds of queries. Limit concurrent rebuilds, and serve big-account and popular posts while others wait. See [Redis as derived state](/system-design/technologies/redis-as-derived-state).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Fan-out falls behind | New posts appear late | Add workers, lower the celebrity line, serve active users first |
| Feed cache shard lost | Slower first load | Rebuild on demand with a concurrency cap |
| Ranker slow or down | A chronological feed | Time out, then probe before restoring it |
| Post cache down | Slow loads | Read database replicas and shed to fewer posts per page |
| CDC reader stops | Nobody's new posts spread | Restart from its saved position, fan-out is idempotent |
| Social graph slow | Fan-out stalls, reads work | Feeds are already built, pushes resume later |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Hybrid fan-out | Cheap reads and bounded writes | Two code paths and a threshold to tune |
| IDs in the feed, not posts | A small cache and one copy of content | A second step to load posts |
| Filter at read time | Deletes and blocks apply at once | Extra work on every load |
| Saved ranked list | Stable scrolling | Memory per session, and no new posts mid-scroll |
| Chronological fallback | The feed survives a ranker outage | A duller feed for a while |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "We push to all followers" | Say what happens at 50 million followers |
| "Celebrities are pulled" and stop | Explain the merge and what happens at the threshold |
| "Store posts in each feed" | Store IDs and load content once, at read time |
| "Delete it from every feed" | Filter at read time and clean up later |
| "Use ML to rank" | Give a candidate count, a time budget and a fallback |
| "Page with offset and limit" | Say what a new post does to page two |

**How deep to go:** with one to two years of experience, a hybrid fan-out with a clear reason for it is a strong answer. Senior candidates should raise stale permissions, pagination and cache rebuilds on their own.

## 60-second recall

- **Write:** post and outbox together, then fan out.
- **Ordinary authors:** push IDs into warm feeds. **Big accounts:** pull at read.
- **Numbers:** 230K pushes a second against 11.6M pull lookups.
- **Feed:** 500 IDs per user in a sorted set.
- **Read:** merge, filter, rank, then load 20.
- **Pages:** time plus ID, or a saved ranked list.
- **Cache loss:** rebuild on demand, slowly.

:::depth Senior | Do not push to people who never come | Much of naive fan-out is spent on feeds nobody opens.
Keep feeds only for recently active users, say the last 30 days. Let the key expire after that, and the `EXISTS` check in fan-out skips everyone else for free. They get a rebuild on their next visit.

This cuts writes and memory together. Suppose 40% of followers in the graph have not opened the app this month: the same 40% of pushes and of feed memory simply disappears.

The cost is a slow first load for returning users, so trigger the rebuild at login or app start, before the feed screen asks for it.

Under queue pressure the same idea gives you a priority order: serve users who are online now first, then the recently active, and let the rest wait. A presence set answers "online now" cheaply.

Also shrink what you keep. Few people scroll past a few hundred posts, so a cap of 500 is generous. Measure how deep readers really go, and lower the cap before buying more Redis.
:::

:::depth Senior | Sorted set scores and large IDs | A 64-bit ID does not survive being used as a score.
Redis stores scores as double-precision numbers, which are exact only up to 2^53. Snowflake-style IDs are larger, so neighbouring IDs can round to the same score and sort wrongly.

Score by creation time in milliseconds, which is far below that limit, and keep the post ID as the member. Members with equal scores are ordered as strings, so use IDs of a fixed width, or "999" sorts after "1000".

A page request after `(t, id)` reads scores from `t` downwards, then drops entries with score `t` and member at or above `id`. Ask for a few extra to cover the dropped ones.

The author's own timeline needs the same care: include the post ID in the clustering key `(created_at, post_id)`, or two posts in one millisecond overwrite each other.

Edits should not change the score. An edited post that jumps to the top confuses both the reader and the cursor.
:::

:::depth Senior | What the ranker learns from | A model is only as fresh and honest as its features.
Typical features are how often this reader engages with this author, the age of the post, its early engagement rate and the media type. Serve them from a low-latency feature store, fetch them in one batch for all 500 candidates, and tolerate missing values.

Rank in two passes if the good model is expensive: a cheap score cuts 500 to 100, and the better model orders those. Then apply plain rules after the model, such as no more than two posts in a row from one author.

Log what was shown together with the features used at that moment, so training sees what serving saw. Recomputing features later leaks the future into the training data, and the model looks better offline than it is.

Watch for a loop where popular posts get shown more and therefore look more popular. Reserve a small share of slots for new posts and new authors.
:::

:::depth Staff | Fan-out lag is the health metric | Averages look fine while one partition is hours behind.
Measure time from post commit to feed insert at p95 and p99, per priority class. Alert on the age of the oldest unprocessed event, not only on queue length. The easiest probe is a test account that posts every minute to a test follower.

When lag grows, you have three levers: add workers up to the partition count, lower the celebrity threshold so fewer posts are pushed, or defer inactive followers.

Lowering the threshold has a price on the other side. More authors become pull authors, so every read does more lookups. Move it in steps and watch read latency.

Split very large fan-outs into page-sized tasks on their own topic, so one author cannot occupy a partition and delay everyone behind them. Give small authors a separate topic from mid-sized ones, and each gets its own lag number.
:::

:::depth Staff | Several regions | Replicate the facts and rebuild the feeds locally.
Posts and follows replicate from a home region. Each region runs its own fan-out and feed cache for the users it serves, so no region depends on copying another region's Redis. A region that loses its cache rebuilds from its local copy of the facts.

A post then appears elsewhere after replication lag, which the product can usually accept. The author is the exception: they expect to see their own post at once, so send their reads home for a short while or add their latest post on the client.

Blocks, deletions and privacy changes matter more. If they must take effect everywhere at once, the read path needs a check against the home region, and you pay that latency deliberately. Most products instead promise a few seconds and monitor replication lag against that promise.
:::
