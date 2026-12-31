Instagram is a feed problem carrying heavy luggage. Every post is megabytes of media that must be processed before anyone sees it, and moving those images, not querying a database, is most of the work.

> **The answer in 30 seconds.** Upload media straight to object storage with a signed URL. Keep the post in "processing" until resizing and checks finish, then publish it and fan it out. Serve images from a CDN, keep likes and feeds in their own stores, and enforce privacy and story expiry when content is read.

If you only draw the feed, you have answered a different question.

## Functional requirements

1. Upload photos and videos with a caption and location.
2. Follow people, and see home and profile feeds.
3. Like and comment.
4. Post stories that disappear after 24 hours.

**Out of scope:** direct messages and ads. Explore is a follow-up. Say so early, so the interviewer can pull one back in if they care.

**Ask before designing:** is video a first-class upload or a later extension, how large can the biggest account get, and must a private or deleted post vanish instantly or within seconds?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Feed latency | Under 200 ms at p99 | Precomputed feeds |
| Image load | Under 500 ms | A CDN close to viewers |
| Publish delay | Most photos live within 8 seconds | Parallel background processing |
| Availability | 99.99% | No single worker or cache is essential |
| Durability | No accepted photo is ever lost | The original is stored before the post is recorded |
| Privacy and expiry | Removed content is not shown | A check on every read |

## Capacity estimates

Take 500 million daily users, 100 million photo uploads a day and 5 billion feed loads a day.

| Estimate | Working | So what |
|---|---|---|
| Uploads | 100M a day = 1,200 per second, 6,000 at peak | Never proxy the bytes |
| Storage | 100M × (3 MB original + 0.22 MB copies) = 320 TB a day | 117 PB a year before replication, so tier old originals |
| Viewing | 5B loads × 10 images × 50 KB = 2.5 PB a day | About 230 Gbps on average, so a CDN is not optional |
| Feed reads | 5B ÷ 86,400 = 58,000 per second | Read a ready list, do not build it on demand |
| Feed writes | 1,200 posts × 200 followers = 240,000 inserts per second | Cheap for Redis, ruinous for one account with 100 million followers |
| Processing | 6,000 per second at peak × 1 s of work = 6,000 busy workers | A large elastic pool, fed by a queue |

The sentence to say aloud: **media bytes never pass through application servers**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Post | Author, status, caption, media keys | Post id, and `(author_id, created_at)`. The truth |
| Media object | The original and each resized copy | Post id and size, in object storage |
| Follow | One edge, pending or active | Both directions, follower and followee |
| Like | One per user per post | `(post_id, user_id)` |
| Comment | Text and author | `(post_id, time bucket)` |
| Story | Media key and `expires_at` | `(author_id, created_at)` |
| Home feed | Post IDs for one viewer | `feed:{user}` in Redis, derived |

The keys and constraints carry the correctness:

```
Relational, sharded by author or post (the truth)
  posts    (post_id PK, author_id, status, caption, media_keys, created_at)
             INDEX (author_id, created_at DESC)     -- profile grid, pull path
             INDEX (created_at) WHERE status = 'processing'   -- sweeper
  outbox   (event_id PK, post_id, type, published_at)
  follows  (follower_id, followee_id, state)  PK (follower_id, followee_id)
             INDEX (followee_id)                    -- who to fan out to
  likes    (post_id, user_id)  PK (post_id, user_id)       -- sharded by post

Wide-column
  comments PK ((post_id, bucket), comment_id)
  stories  PK ((author_id), story_id)  + expires_at, row TTL 24 h

Redis (all rebuildable)
  feed:{viewer}        ZSET post_id by created_at, capped at 500
  story_tray:{viewer}  ZSET author_id by latest story time
  likes:{post}         counter, split into sub-keys when hot
```

`post_id` is time-ordered (a [Snowflake style id](/system-design/problems/04-unique-id-generator)), so it doubles as a sort key and a cursor.

## API design

```
POST /v1/uploads                   {type, size}  -> {post_id, upload_url}
POST /v1/posts/{id}/complete       {caption, location?}  -> {status}
GET  /v1/posts/{id}                status: processing, published or rejected
GET  /v1/feed?cursor=&limit=10
PUT  /v1/posts/{id}/like           DELETE to unlike
POST /v1/posts/{id}/comments       GET to list
PUT  /v1/users/{id}/follow         DELETE to unfollow
GET  /v1/users/{id}/posts?cursor=
POST /v1/stories                   {media_key}
GET  /v1/stories/tray
```

Two rules matter more than the list:

- **Retries are safe.** `post_id` is issued with the upload URL, so calling `complete` twice returns the same post. Like and follow are `PUT`, so repeating them changes nothing.
- **Accepted is not published.** `complete` returns `processing`. The app shows the creator their local copy and asks again, or waits for a push.

## High-level design

### When does a post become visible?

| | Visible at upload | Process inside the request | Processing, then published |
|---|---|---|---|
| Creator waits | Barely | Until every size is built | Barely |
| Followers may see | Huge, broken or unchecked images | Only finished posts | Only finished posts |
| A worker crash | Leaves a bad post live | Fails the whole upload | Is retried |

**My advice:** save the post as `processing`, do the work in the background and flip it to `published` when everything required exists. The price is a delay of a few seconds, which you hide by showing the creator their own local copy at once. Processing inside the request is fine for a small internal tool where uploads are rare.

### Draw this

```board
group green Upload and publish: phone post db store workers kafka
group blue Serving: cdn viewers feed

phone [0,0] white: Creator's phone | uploads directly
post [1,0] blue: Post service | signed upload URL | complete
db [2,0] green: Posts database | processing, published | + outbox
store [0,1] yellow: Object storage | originals and sizes
workers [1,1] blue: Media workers | resize, strip EXIF | moderate, then publish
kafka [2,1] purple: Kafka | upload and publish events
cdn [0,2] white: CDN | serves images
viewers [1,2] white: Viewers | pick a size
fanout [2,2] blue: Fan-out workers | skip big accounts
feed [1,3] blue: Feed service | filter, rank, load
cache [2,3] yellow: Feed cache | post IDs per viewer

phone -> post
post -> db
phone -> store: upload
db ..> kafka: outbox
kafka ..> workers
workers -> store
workers -> db: publish
store -> cdn
cdn -> viewers
kafka ..> fanout
fanout -> cache
viewers -> feed: feed
feed -> cache
```

Draw it in this order:

1. The upload: phone to storage, and phone to post service.
2. The processing gate: outbox, queue, workers, `published`.
3. Image delivery: storage, CDN, viewers.
4. The feed last, because it is the part you already know from other problems.

### One photo, end to end

1. The app asks to upload. The post service allocates `post_id` and returns a signed URL for one object.
2. The phone sends 3 MB straight to object storage.
3. The app calls `complete`. The service checks the object, then writes the post as `processing` and an outbox row in one transaction.
4. A relay publishes the event. A media worker reads the original, strips EXIF, builds four sizes and a placeholder, and runs moderation.
5. When all of that exists, one transaction sets `published` and writes a second outbox row.
6. Fan-out workers add `post_id` to each follower's feed, unless the author is very large.
7. A follower opens the app. The feed service reads IDs, pulls big accounts, filters, ranks and loads the posts.
8. The phone fetches the size it needs from the CDN.

## Deep dives

### How does the upload work?

**The obvious approach** is a multipart POST to your API, which forwards the file to storage. At peak that is 6,000 × 3 MB = 18 GB per second through servers that do nothing but copy bytes. A phone on a 1 Mbps uplink also holds a server connection for about 24 seconds per photo.

**Instead**, the API hands out permission and steps aside:

1. The service returns a signed URL that expires in minutes and is limited to one object key and content type. To enforce a maximum size on S3, use a presigned POST policy, since a presigned PUT cannot express a size range.
2. The app uploads directly to storage. Video goes in parts, so a tunnel costs one part, not the whole file.
3. The app calls `complete`. The service checks that the object exists with the expected size and checksum, then saves the post.

```
complete(post_id, caption):
  obj = storage.head(key_for(post_id))          -- never trust the client
  if obj is missing or wrong size or type: return 400
  BEGIN
    INSERT INTO posts (post_id, author_id, status, ...)
      VALUES (..., 'processing') ON CONFLICT (post_id) DO NOTHING
    if a row was inserted:
      INSERT INTO outbox (post_id, type) VALUES (post_id, 'uploaded')
  COMMIT
  return current status of post_id
```

The [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) matters. If the service wrote the row and then published to Kafka itself, a crash between the two would leave a post stuck in `processing` with nobody working on it.

**What fails next:** the phone uploads and never calls `complete`. A lifecycle rule deletes objects under the upload prefix that no post claimed within a day. Move claimed originals out of that prefix, or tag them, so the rule cannot touch a real photo.

> The pattern is [Large Files](/system-design/playbooks/large-payload-lifecycle). See also [Object Storage and CDN](/system-design/technologies/object-storage-and-edge).

### How do you publish without broken posts?

**The obvious approach** is for each worker to do its part and for the last one to set `published`. But nobody knows who is last, retries run out of order, and a crash halfway leaves a post with two sizes out of four.

**Instead**, make the post a small state machine with one guarded exit:

```board
title: Post states
up [0,0] white: PROCESSING | original stored
pub [1,0] green: PUBLISHED | all required work done
del [2,0] red: DELETED | hidden at once
rej [0,1] red: REJECTED | failed moderation
stuck [1,1] red: FAILED | creator told to retry

up -> pub
pub -> del
up !> rej: unsafe
up !> stuck: 3 attempts
```

Workers build four image sizes (150, 320, 640 and 1080 pixels wide), strip EXIF data (which can reveal the poster's home), make a tiny blurred placeholder and run moderation. Object names are derived from post ID and size, so a repeated job overwrites instead of duplicating.

The simplest reliable shape is one job per post that does every image step and only then commits:

```
UPDATE posts SET status = 'published', published_at = now()
 WHERE post_id = :id AND status = 'processing';
-- same transaction, only if one row changed
INSERT INTO outbox (post_id, type) VALUES (:id, 'published');
```

The condition means a redelivered job publishes nothing twice, and cannot bring back a post the creator deleted while it was processing. If you split the steps across workers, record each result in a `media_tasks (post_id, step)` table and lock the post row before counting, or two finishers can each see the other as missing.

Moderation has three outcomes. A clearly unsafe score rejects, a clearly safe score publishes, and the grey band waits for a human without blocking the queue.

**The trap:** jobs get stuck. A sweeper finds posts that have been `processing` too long, requeues them, and after three failures marks them `FAILED` and tells the creator. A corrupt file that crashes the decoder goes to a dead-letter queue rather than being retried forever. If you allow publishing with a missing size, state that rule. Do not let it happen by accident.

> See [Long-Running Tasks](/system-design/playbooks/durable-work-and-scheduling).

### How is the home feed built?

**The obvious approach** is to query at read time: find everyone the viewer follows, fetch their recent posts and merge. Someone following 500 accounts needs up to 500 index reads, and there are 58,000 loads a second.

The opposite, pushing every post to every follower, breaks on the other end. An account with 100 million followers turns one upload into 100 million writes, and at an assumed 1 million inserts per second that is still 100 seconds of work.

**Instead**, use the hybrid from the [news feed](/system-design/problems/06-news-feed-system), with about 50,000 followers as a starting threshold that you tune from queue lag:

```
on 'published':
  if followers(author) < 50,000:
    for each follower (one script per feed, pipelined):
      if EXISTS feed:{follower}:                  -- never create a half-built feed
        ZADD feed:{follower} created_at post_id
        ZREMRANGEBYRANK feed:{follower} 0 -501    -- keep the newest 500

on feed load:
  ids  = ZREVRANGE feed:{viewer} 0 499
  ids += recent 50 posts of each large account the viewer follows
  posts = load(ids), drop what the viewer may not see
  rank, return 10 with a cursor
```

`ZADD` is idempotent, so a redelivered fan-out job does no harm. Cache each large account's recent post IDs once, and every follower shares that entry. Ranking scores a few hundred candidates using affinity, recency and early engagement, inside a budget of about 100 ms. If the ranker is slow or down, sort by time and keep serving.

Return URLs for several sizes plus the placeholder, so each phone picks the right one and the screen is never blank.

**What fails next:** a Redis shard is lost and those viewers have empty feeds. Rebuild on demand from the posts of the accounts they follow, and coalesce concurrent rebuilds for the same viewer. A ranked feed also reorders between pages, so the cursor should name a saved ordering or the IDs already shown, not an offset.

### How do likes stay correct?

**The obvious approach** is `UPDATE posts SET likes = likes + 1`. A viral post makes thousands of transactions queue on one row lock, and a retried request counts twice.

Storing the `(post_id, user_id)` pair makes liking twice harmless. Keep the total separately, because counting millions of rows per view is hopeless.

**The trap:** "insert the like, then increment the counter" is two writes. A crash loses the increment and a retry can double it. A plain Cassandra insert also does not tell you whether the like was new, because it is an upsert.

**Instead**, commit the pair and its event together, and only when something changed:

```
BEGIN
  INSERT INTO likes (post_id, user_id) VALUES (:p, :u) ON CONFLICT DO NOTHING
  if a row was inserted:
    INSERT INTO outbox (event_id, post_id, delta) VALUES (:e, :p, +1)
COMMIT
```

Unlike is the same with `DELETE` and `-1`. A counter consumer applies each event once: a single Redis script adds `event_id` to a seen set and increments only if it was new. A job recomputes totals from the pairs now and then to correct drift.

For a viral post, split the counter into, say, eight sub-keys and sum them on read. The count may lag, but the heart the user tapped must not, so read "did I like this" from the pair table or show it optimistically on the phone.

Comments follow the same shape with a time bucket in the partition key, so one viral post cannot create an unbounded partition. Rate limit them per user, since comment spam is the usual abuse.

### How do you hide what should no longer be seen?

A cached copy does not know that a post was deleted or an account went private. A CDN purge is asynchronous and can fail, so it cannot be your control.

| What changed | Enforced by | Cleanup, later |
|---|---|---|
| Post deleted | Status check when the feed loads posts | Remove from feeds, search, CDN |
| Account went private or blocked you | Permission check on every read | Remove stale feed entries |
| Story passed 24 hours | `expires_at` check, expiring URL | Row TTL, storage lifecycle |
| Private media URL leaked | Short signature lifetime | Nothing, it expires |

Give private content short-lived signed URLs that the CDN validates at the edge. Leave the signature out of the cache key, or every viewer causes a miss. An already issued URL works until it expires, so state that window.

For stories, set the URL expiry no later than `expires_at`. Storage lifecycle rules work in whole days, so the file can outlive the story by hours. That is fine only because nobody can fetch it.

Each viewer's story tray is a sorted set of authors, ordered by latest story. Push it for ordinary accounts. For very large ones, keep a small set of "large accounts with an active story" and check it when the tray is read, or one story causes 100 million writes. The tray is only a hint, so the story service checks expiry again before showing anything.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Upload drops halfway | A retry button | Resume the missing parts with the same `post_id` |
| Queue is down | New posts stay in processing | The outbox holds events until it returns |
| Media worker dies | A slower publish | The job is redelivered and overwrites the same objects |
| Moderation model is slow | A delayed publish | Queue behind it. Do not skip the check |
| Fan-out lags | Followers see posts late | Scale workers, pull more authors for a while |
| Feed cache lost | A slower first load | Rebuild from followed authors |
| CDN region degraded | Slow images | Route to another edge, shield protects storage |
| Database primary dies | Uploads and likes pause briefly | Promote a synchronous replica and fence the old one |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Direct upload with signed URLs | Servers never carry media | A two-step flow and abandoned uploads |
| Publish only after processing | No broken or unchecked posts | A few seconds of delay and stuck jobs to sweep |
| Hybrid fan-out | Bounded write cost for large accounts | A merge at read time and a threshold to tune |
| Derived like totals | Accurate over time, cheap to read | Counts that lag |
| Short-lived signed URLs | Private media stays private | Harder caching, and a window until expiry |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Upload through the API server" | Signed URL, straight to storage |
| "Save it and it shows in feeds" | Show the processing state and what flips it |
| "Put the images in the database" | Objects in storage, references in the database |
| "Increment a like counter" | Deduplicate the pair and count each change once |
| "Purge the CDN to delete" | Check authority on read, purge as cleanup |
| "A TTL deletes stories" | Check expiry on read and delete later |

**How deep to go:** with one to two years of experience, a direct upload, background processing, a CDN and a sensible feed make a strong answer. Senior candidates are expected to raise stuck jobs, counter accuracy and private media.

## 60-second recall

- **Upload:** signed URL, direct to storage, then `complete` writes post and outbox together.
- **Publish:** `processing` until all required work is done, then one guarded update.
- **Numbers:** 320 TB stored and 2.5 PB served per day.
- **Feed:** push below about 50,000 followers, pull above, filter and rank on read.
- **Likes:** unique pair, event in the same commit, totals may lag.
- **Stories:** `expires_at` is enforced at read, and signed URLs expire with it.
- **Privacy:** signed URLs and current checks, not purges.

:::depth Senior | CDN misses and launch spikes | Warm what you expect to be popular, not every edge.
Pushing every image to every location wastes money, since most photos are seen by a few people in a few places. Warm the regions where a large account's followers are.

For everything else, put a shield layer between the edges and storage, so that many edge misses for one object become one request to the origin. Immutable, versioned object names let you cache for a long time without ever invalidating.

Do the arithmetic once. At 2.5 PB a day, a 95% edge hit rate still sends 125 TB a day back towards storage, and 80% sends 500 TB. Hit rate is the biggest lever on the bill, followed by format: WebP or AVIF saves a meaningful share of bytes against JPEG, at the price of keeping a fallback for old clients. Treat hit rates as targets to measure, not facts.
:::

:::depth Senior | Where the metadata lives | Each access pattern gets its own table or index.
Follows, profiles, posts and likes suit a sharded relational database, which is what lets one transaction cover a row and its outbox event. Comments and stories are append-heavy sets read by one key, which suits a wide-column store.

Shard posts by author, so a profile grid is one indexed query. A lookup by post ID alone then needs the shard encoded in the ID or a small lookup table. Comments need a bucketed partition, or one viral post grows without limit. Followers of one account need the reverse index or a second table sharded by followee, because the forward shard cannot answer "who follows me" without asking every shard.

Likes can live in a wide-column store too, but you then need a conditional insert (a lightweight transaction in Cassandra), which costs several round trips per like. See [sharding and partitioning](/system-design/core-concepts/09-sharding-and-partitioning).
:::

:::depth Senior | Video is a different pipeline | Minutes of video cannot be handled like one photo.
Split the file into short segments at keyframes, transcode them in parallel into several resolutions and publish a manifest so the player adapts to the network. A 60 second clip in four second segments is 15 segments, and at three resolutions that is 45 small jobs that can each be retried alone. Use resumable uploads and report progress to the creator.

You may publish once the lowest acceptable quality and moderation are ready, and add higher qualities later. That is a deliberate partial publish, so the manifest must only ever list files that exist.

The full design is the [video streaming platform](/system-design/problems/15-video-streaming-platform).
:::

:::depth Staff | Explore is a funnel | You cannot score a billion posts for one person.
First retrieve about ten thousand candidates from several cheap sources, such as posts liked by similar users, content near your interests and what is trending. A light model cuts them to a few hundred and a heavier model orders those.

Most candidate generation is computed offline. At serving time, filter already seen, blocked and removed content, and limit how many come from one author or topic. Keep a cached popular list for when the models are unavailable. See [retrieval and ranking](/system-design/playbooks/retrieval-and-ranking).
:::

:::depth Staff | Multiple regions | Media replicates easily, permissions deserve more care.
Creators upload to the nearest region, which processes the file and replicates results. Viewers elsewhere are served by the CDN, so most reads never cross an ocean.

Metadata has a home region per user. A follower abroad may see a post a few seconds late, which is fine. A privacy change or block arriving late is not, so decide whether those reads go to the home region or whether you accept and document a short window. If a home region fails and replication was asynchronous, the last few seconds of posts can be missing after promotion, so say what recovery point you promise.
:::
