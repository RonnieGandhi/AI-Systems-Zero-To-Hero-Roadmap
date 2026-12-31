The home timeline is the best-known fan-out problem in system design. What makes it more than a list of posts is that one tweet can surface as a retweet, a quote, a reply or a list entry, and can be read millions of times within minutes.

> **The answer in 30 seconds.** Save the tweet once, then publish it from the database's change log. Push its ID into followers' cached timelines, except for very large accounts, which readers pull. On read, gather about 300 candidate IDs, filter, collapse retweets and rank, then load only the 20 you will show.

Say "IDs, not tweets" early. Much of the design follows from it.

## Functional requirements

1. Post tweets and follow people.
2. Show home, profile and list timelines.
3. Retweet, quote and reply.
4. Make tweets searchable.

**Out of scope:** direct messages and ads. Search ranking and trends are follow-ups.

**Ask before designing:** how many followers do the biggest accounts have, is the home timeline ranked, and how soon must a new tweet appear?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Read latency | Timelines load in under 200 ms at p99 | Precomputed timelines |
| Write latency | A tweet is accepted in under 100 ms | Fan-out happens after the reply |
| Freshness | Ordinary followers see it within 5 seconds | A streaming pipeline, not a batch |
| No lost tweets | Every accepted tweet reaches every consumer | Publish from the database log |
| Visibility | Deleted and blocked content never shows | Filtering on every read |

## Capacity estimates

Take 400 million daily users, 500 million tweets a day, 10 billion home timeline reads a day and 200 followers on average.

| Estimate | Working | So what |
|---|---|---|
| Tweets | 500M a day = 5,800 per second, 30,000 at peak | Writes to the tweet store are modest |
| Home reads | 10B a day = 116,000 per second, 500,000 at peak | Reads need to be one lookup |
| Push work | 500M × 200 = 100 billion inserts a day | About 1.2 million per second |
| One huge account | 100 million followers ÷ 1.2 million per second | Over 80 seconds of the whole average fan-out |
| Timeline cache | 400M × 800 entries × 24 bytes | About 8 TB raw, several times that in Redis |

Against a 5 second freshness target, **that huge account cannot be pushed**. And at that cache size, keep timelines only for people who have been active recently.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Tweet | Text, media, reply, quote or retweet pointer | `(author_id, tweet_id)`. The truth |
| Tweet lookup | Which author owns a tweet ID | `tweet_id` |
| Conversation | The replies in one thread | `(conversation_id, bucket)` |
| Follow | Who follows whom | By follower, and by followee |
| Like and retweet | One per user and tweet | By user, and by tweet |
| Home timeline | Up to 800 tweet, author and original IDs | `home:{user}` in Redis, derived |

```
tweets        PRIMARY KEY ((author_id, month), tweet_id DESC)
              text, media, reply_to, conversation_id, quote_of, retweet_of, deleted
tweet_lookup  PRIMARY KEY (tweet_id)                      -> author_id
conversation  PRIMARY KEY ((conversation_id, bucket), tweet_id) -> author_id
likes         PRIMARY KEY ((tweet_id, bucket), user_id)
user_actions  PRIMARY KEY ((user_id), kind, target_id)    did I like or retweet it?
follows       (follower_id, followee_id), indexed both ways

home:{u}      sorted set, score = time in ms, member = tweet:author:original
recent:{a}    a big account's latest tweet IDs
```

The month in the tweet key stops a prolific account growing one partition for ever. The tweet ID is a [time-ordered 64-bit ID](/system-design/problems/04-unique-id-generator), so it also tells you which month to ask. Follows and lists fit a relational store.

## API design

```
POST /v1/tweets       Idempotency-Key  {text, reply_to?, quote_of?}
POST /v1/tweets/{id}/retweet
POST /v1/tweets/{id}/like        DELETE to undo
GET  /v1/timeline/home?cursor=&limit=20
GET  /v1/users/{id}/tweets?cursor=
GET  /v1/lists/{id}/tweets?cursor=
PUT  /v1/users/{id}/follow       DELETE to unfollow
GET  /v1/search?q=&cursor=
```

A retried post must not tweet twice, so it carries a key. Like and retweet are naturally repeatable: liking twice leaves one like.

## High-level design

### Who does the work, the writer or the reader?

| | Push to followers | Pull on read | Hybrid |
|---|---|---|---|
| Peak load with these numbers | 6 million timeline inserts a second | 100 million author lookups a second | Push load, minus the biggest accounts |
| Home read | One lookup | Merge hundreds of authors | One lookup plus a few |
| 100 million follower tweet | 100 million inserts | One write | One write |

**My advice:** hybrid, with a starting line of about 10,000 followers that you tune from queue lag. The general argument is the same as in the [news feed](/system-design/problems/06-news-feed-system), so make it in two sentences and spend your time on what is different here.

### Draw this

```board
group green Write and fan-out: db log fanout
group blue Read path: timeline hydrate celeb home

client [0,0] white: Client | posts and reads
tweets [1,0] blue: Tweet service | answers 201
db [2,0] green: Tweets database | by author | plus ID lookup row
timeline [0,1] blue: Timeline service | filter, collapse | rank
hydrate [1,1] yellow: Tweet cache | full tweets and counts
log [2,1] purple: Kafka | change events
search [3,1] yellow: Search index | Elasticsearch
celeb [0,2] yellow: Celebrity cache | recent tweet IDs
home [1,2] yellow: Home timeline cache | 800 IDs per user
fanout [2,2] blue: Fan-out workers | push ordinary authors
graph [3,2] yellow: Social graph | follower lists

client -> tweets: tweet
tweets -> db
db ..> log: CDC
log ..> fanout
log ..> search
fanout -> graph
fanout -> home
client -> timeline: read
timeline -> hydrate
timeline -> home
timeline -> celeb
```

Walk the write path left to right, then the fan-out, then the read path that merges the two caches.

### One tweet, end to end

1. The client posts. The tweet service assigns a tweet ID and writes the tweet and its lookup row.
2. It returns 201. Nothing else has happened yet.
3. Change data capture puts the new row on Kafka.
4. Fan-out reads the author's followers in pages and adds one entry to each warm home timeline.
5. Search indexes the text, and the notification consumer handles mentions.
6. A follower opens the app. Their timeline service merges cached IDs with big accounts' recent IDs.
7. It filters, collapses, ranks and loads 20 full tweets with authors and counts.

The author will look for their own tweet at once, before fan-out finishes. Have the client show it immediately, or merge the reader's own recent tweets into their home read.

## Deep dives

### How does a tweet leave the write path?

**The obvious approach** is to write the database and then publish from the service. If the process dies between the two, the tweet exists but nobody receives it, and no retry is coming.

**Instead**, commit the tweet to Cassandra, answer 201, and let **change data capture** stream the commit log into Kafka. Fan-out, search, notifications and analytics each read at their own pace. A slow search indexer holds up nobody.

CDC can deliver a change more than once, partly because each replica holds its own copy. Consumers must tolerate repeats. Adding an identical entry to a sorted set twice is harmless, but sending a mention notification twice is not, so that consumer records what it has sent.

**What fails next** is the connector. It has to keep up on every database node. Cassandra keeps unread CDC segments up to a space limit, and by default rejects writes to those tables once it is full. So a stalled connector can stop people tweeting. Alert on its lag long before that, and size the space for hours of outage.

If that operational burden worries you, the alternative is an outbox in a relational tweet store, sharded by author. Name it and say what you would give up.

> See [Derived views](/system-design/playbooks/ordered-facts-and-derived-views) and [Kafka](/system-design/technologies/kafka-as-replayable-log).

### What happens when you open the app?

**The obvious approach** loads every candidate tweet and then decides. That is 300 full reads to show 20, at 500,000 timeline loads a second.

Decide on IDs first:

```board
title: Home timeline read
home [0,0] yellow: Home cache | about 200 recent IDs
celeb [0,1] yellow: Big accounts | about 100 recent IDs
merge [1,0] blue: Merge | by time
filter [2,0] blue: Filter | deleted, blocked | muted, unfollowed
dedupe [3,0] blue: Collapse retweets | by original ID
rank [3,1] white: Rank | or keep time order
load [2,1] blue: Load top 20 | tweets, authors, counts

home -> merge
celeb -> merge
merge -> filter
filter -> dedupe
dedupe -> rank
rank -> load
```

Filtering and collapsing need more than a tweet ID. That is why each cache entry keeps the author ID, plus the original's ID for a retweet, so you can do both without loading any tweet.

Filtering runs on every read because cached IDs are old news. That is also why unfollow can be lazy: hide the author now and clean the cache later.

Loading the 20 survivors is a batch read from the tweet cache: the tweets first, then any originals they point at, then authors and counts. A miss falls back to the tweet store by author and ID. Check each tweet's visibility once more here, since this is the first time you see its current state.

**The trap:** filtering and collapsing shrink the list. Take more candidates than a page needs, and if you still run short, fetch the next batch and do not return five tweets. A deleted tweet found only at load time is dropped there too. If ranking is slow, return time order.

### How do retweets, quotes and replies work?

| Action | Stored as | In the timeline |
|---|---|---|
| Retweet | A new ID pointing at the original | Shown once, however many friends retweet it |
| Quote | A new tweet with its own text and a pointer | A separate item |
| Reply | A new tweet with a parent and a conversation ID | Grouped under the thread |

**The obvious approach** to a retweet copies the text. Then an edit or a deletion has to find a million copies.

Store a reference, and deduplicate by the **original** ID. Five friends retweeting one tweet become one card reading "Asha and 4 others retweeted". Record `(user, original)` with a conditional insert, so a double tap makes one retweet and undo knows which row to remove.

When the original is deleted, do not hunt down every retweet. Resolve them at read time, so retweets disappear and quotes show "unavailable".

For threads, the conversation table returns the reply IDs across many authors in one query, and you then load the tweets. A viral thread makes that partition huge, so bucket it and page. Show the top replies first instead of all 50,000.

### How do you find a tweet by its ID?

Tweets are partitioned by author, which makes a profile page one cheap read. But a link gives you only the tweet ID, and without the author you do not know which partition to ask. **Asking every partition** turns one click into a query to the whole cluster.

Write the lookup row **with** the tweet, in one logged batch. A logged batch ensures all the writes eventually happen, though readers may briefly see one without the other. It costs more than a plain write, which 30,000 tweets a second at peak can afford.

**The trap:** filling this table later from CDC. The author shares the link at once, the lookup has not caught up, and the first visitors see "not found". Lookups never change, so cache them hard.

> More in [Cassandra and ClickHouse](/system-design/technologies/partitioned-and-analytical-stores).

### What happens when millions read one tweet?

Fan-out handled the write spike. A viral tweet is a **read** spike on one key, and one cache node owns that key.

Replicate the tweet object across cache nodes, keep a copy in each timeline server's memory for a second, and let one request fill a miss while others wait. With 200 servers, a million reads a second becomes about 200.

Likes on it are a write spike. **`like_count = like_count + 1` on one row** serialises every fan. Instead, record each like once per user and tweet, spread across buckets of that tweet:

```
like:  insert likes[(tweet, hash(user) % 64), user] IF NOT EXISTS
       if inserted: emit +1
aggregator: every few seconds, add the sum of +1 and -1 to the cached count
repair:     now and then, recount the buckets and overwrite the number
```

A crash between the insert and the emit loses a +1, and a replayed event can add one twice, which is why the recount exists. A displayed count may lag a few seconds. Whether **you** liked it must not, so read that from your own row.

> See [Hot state with an authority](/system-design/playbooks/hot-state-with-an-authority).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| CDC connector stalls | New tweets reach nobody | Restart from its saved position before the space limit is hit |
| Fan-out backlog | Stale home timelines | Add workers, pull more accounts, serve online users first |
| Timeline cache shard lost | Slow first load | Rebuild by pulling, with a cap on concurrent rebuilds |
| Ranking down | Time-ordered timeline | Time out and fall back |
| Tweet cache node lost | A latency bump on hot tweets | Replicas and single-flight protect the database |
| Search indexer behind | New tweets not searchable | It catches up from Kafka, timelines are unaffected |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Hybrid fan-out | Bounded writes and fast reads | Two read sources to merge |
| IDs in caches, not tweets | Far less memory and one copy to edit | A hydration step |
| CDC to Kafka | No dual-write gap | Repeated events, and a connector that can block writes |
| Filter at read time | Instant unfollow, block and delete | Work on every request |
| Separate ID lookup table | Shared links resolve | An extra write per tweet |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Push tweets to all followers" | Show the arithmetic for a 100 million follower account |
| "Cache each user's timeline" | Cache IDs, with a length cap and expiry |
| "Write to Cassandra and Kafka" | One commit, then CDC |
| "A retweet copies the tweet" | A reference, deduplicated by the original |
| "Delete removes it from all timelines" | Read-time filtering, with cleanup later |
| "Increment the like counter" | One like per user, and counts aggregated behind it |

**How deep to go:** with one to two years of experience, hybrid fan-out with a clean read path is a strong answer. Senior candidates should handle retweets, lookup by ID and the viral tweet without prompting.

## 60-second recall

- **Write:** tweet and lookup row, then CDC to Kafka.
- **Fan-out:** push IDs below about 10K followers, pull above.
- **Read:** 300 candidates, filter, collapse, rank, load 20.
- **Numbers:** 1.2M inserts a second, 800 IDs per timeline.
- **Retweet:** a reference, shown once.
- **Lookup:** written with the tweet, not derived later.
- **Viral:** replicate the object, batch the counts.

:::depth Senior | Lists are a second fan-out | The cost follows the number of lists, not their readers.
A list timeline shows tweets from its members, not from people you follow. Keep members (whose tweets appear) separate from subscribers (who reads it).

When an author tweets, look up which lists include them and push the ID into each list's cached timeline. Subscribers all read the same entry, so a list with a million subscribers costs one insert per tweet.

Keep a reverse index from author to lists. An author in 200,000 lists has the same problem as a celebrity, so skip the push and pull their tweets when a list is opened.

Most lists are rarely read. Build a list's timeline the first time someone opens it, give it an expiry, and push only into lists whose cache exists. Otherwise you spend most of the list fan-out on pages nobody sees.

Private lists need a permission check on read. Removing a member or blocking an author works like the home timeline: filter at read time, clean the cache later.
:::

:::depth Senior | Cursors that do not repeat or skip | New tweets arrive while the user is still scrolling.
An offset such as "skip 20" shifts as soon as new items arrive. For time order, send the position of the last item, both time and tweet ID, and ask only for older ones. New tweets then appear on refresh, not in the middle of page two.

The cursor must cover both sources. The same upper bound applies to the home cache and to each big account's list, so the merge resumes consistently.

This is not perfect. Late fan-out can still drop a tweet into the range you have already scrolled past. It shows up on the next refresh, so have the client dedupe by ID. A retweet can also reappear as a later entry for an original already shown, so send the client enough to recognise it.

Ranked order needs a saved candidate list, because scores move between requests. Keep it for a few minutes, page through it, and still filter each page, since a tweet may be deleted mid-scroll.
:::

:::depth Senior | Follow and unfollow | Do a little now and leave the rest to the read path.
On follow, backfill a bounded slice, such as the newest 20 tweets from that author, into your home cache. Otherwise the follow appears to do nothing until they tweet again. Following a big account needs no backfill, since you pull it anyway.

On unfollow, the read filter hides them immediately and a background job removes their IDs. Both jobs can race with a quick follow and unfollow, so have them check the current follow state before writing.

The filter needs the reader's follow and block sets on every load. Cache them, and have the follow or block write update the cached set before it replies, or a user blocks someone and still sees them on the next refresh.

A block is stronger than an unfollow. It must also apply to replies, quotes, search results and notifications, so put the check in one shared visibility function instead of copying it into each read path.
:::

:::depth Staff | When fan-out falls behind | Degrade freshness before you lose availability.
Alert on the age of the oldest unprocessed tweet. If a huge account was wrongly pushed, for example after gaining followers faster than the count cache updated, have a switch that stops its job, discards the remaining pages and marks it as pull. Nothing is lost, because readers now pull it.

Split fan-out into tasks of a few thousand followers, so one large job does not hold a partition while small ones wait behind it.

During a large backlog the timeline service can pull recent tweets for stale users, but that shifts load to storage at the worst moment, so cap the number of authors and the share of requests that do it. Prioritise readers who are online.

A rebuilt Redis shard needs the same throttle. Hundreds of thousands of users each asking for hundreds of authors is the pull design you rejected, arriving all at once.
:::

:::depth Staff | Search is another projection | The index follows the database and can always be rebuilt.
A consumer indexes new tweets into Elasticsearch within seconds, partitioned by time so recent searches touch few shards and old indexes can move to cheaper nodes. Ranking blends text relevance with recency and engagement.

Deletes and protected accounts must be handled twice: remove them from the index, and check current visibility when results are loaded, since the removal lags.

Events can arrive out of order, so version each tweet, keep a delete as a marked document for a while and ignore older updates. Otherwise a late create can revive a deleted tweet.

Like counts change too often to rewrite documents on each one. Update the ranking signal in batches, or join counts at query time for the top results.

Rebuilding means replaying from the tweet store into a new index, then switching an alias. Kafka retention alone is too short for that. See [Elasticsearch for retrieval](/system-design/technologies/elasticsearch-for-retrieval).
:::
