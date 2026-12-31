A story must be everywhere within seconds and gone everywhere after 24 hours. The second half is harder than it sounds, because by then copies sit in a database, a cache, a CDN, a file store and on phones, and none of them shares a clock or a delete button.

> **The answer in 30 seconds.** Upload media to object storage and publish only after processing and moderation. Store an `expires_at` on each story and check it on **every** read, so late cleanup never matters. Serve media through a CDN with signed URLs that die no later than the story. Cache each viewer's tray, pull celebrities at read time, and record views through a queue.

## Functional requirements

1. Post a photo or short video that lasts 24 hours.
2. Show a tray of followed authors with unseen rings, and play their stories.
3. Show the author who viewed.
4. Support close friends, early delete and Highlights.

**Out of scope:** ranking with a heavily trained model, and direct messages.

**Ask before designing:** how exact must the 24 hour cut-off be, does the author need the full list of viewers or only a count, and how large are the biggest accounts?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Tray latency | Under 300 ms at p99 | A cached tray per viewer |
| Playback start | Under one second | A CDN |
| Availability | 99.99% | Stale trays beat errors |
| Expiry | Hidden everywhere at 24 hours | A check on every read |
| Privacy | Close friends stories reach only that list | Authorise playback, fail closed |

## Capacity estimates

Take 500 million stories and 10 billion views a day.

| Estimate | Working | So what |
|---|---|---|
| Views | ≈ 116,000 a second, peak near 200,000 | Queue the writes |
| Posts | ≈ 5,800 a second | The small part |
| New media | 500M × 2 MB = 1 PB a day | Old files must be reclaimed |
| Playback | Up to 10B × 2 MB = 20 PB a day | Only a CDN can do that |
| Viewer rows | 10B × 50 bytes = 500 GB a day, before copies | A store built for heavy writes |
| Naive tray push | 5,800 × 300 followers (assumed) ≈ 1.7M updates a second | Keep each push tiny, and never push for huge accounts |

**Media reads dominate bytes, and views dominate database writes.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Story | Author, media, audience, status, `expires_at` | `story_id`, and by author |
| Viewer row | Who watched which story | `((story_id, bucket), viewer_id)` |
| Tray | Authors with live stories, unseen state | `viewer_id`, in Redis |
| Close friends | Members and a version number | `author_id` |
| Highlight | A permanent copy and its permissions | `author_id` |

```
Cassandra
  stories        PRIMARY KEY (author_id, story_id)
                 story_id carries the author id, so a read by id finds the row
                 media, audience, status, published_at, expires_at, buckets
  story_viewers  PRIMARY KEY ((story_id, bucket), viewer_id)
                 viewed_at, TTL = time left on the story
SQL
  close_friends  PRIMARY KEY (author_id, member_id), plus a list version
Redis (derived)
  live:{author}  newest published_at, expires with that story
  seen:{viewer}  author -> published_at of the newest story watched
  tray:{viewer}  ordered author ids, 5 minute TTL
```

The story record is the truth for whether something may be shown.

## API design

```
POST   /v1/stories/uploads     -> signed upload URL
POST   /v1/stories             Idempotency-Key, {upload_id, audience}
GET    /v1/stories/tray
GET    /v1/stories/{id}        -> signed media URL, or 404
POST   /v1/stories/views       batched
GET    /v1/stories/{id}/viewers  author only, ?cursor=
DELETE /v1/stories/{id}
PUT    /v1/close-friends/{userId}
POST   /v1/highlights     Idempotency-Key, {story_id}
```

An expired, deleted and unauthorised story all answer 404, so the response reveals nothing about which it was.

## High-level design

### What makes a story disappear?

| | A job deletes expired stories | Storage TTLs | Check `expires_at` on every read |
|---|---|---|---|
| Correct at hour 24 | Only if the job is on time | For that one store | Yes |
| Covers caches and CDN | No | No | Yes, for anything you authorise |
| Cost | Large periodic scans | Cheap | One comparison per read |
| Role | Repair | Reclaiming space | **The rule** |

**My advice:** treat expiry as a visibility rule and deletion as housekeeping. Every path that lists or plays a story rejects it when `expires_at <= now`. Database TTLs, file lifecycle rules and a sweeper then free space whenever they get to it.

A Cassandra TTL hides its own rows on time (DynamoDB can return expired items until it deletes them), but no database TTL knows about your Redis tray or the video at a CDN edge.

> The pattern of a rule on top of lazy cleanup appears in [Scaling Reads](/system-design/playbooks/hot-state-with-an-authority).

### Draw this

```board
group blue Publish path: author store worker
group purple View tracking: kafka viewers

author [0,0] white: Author app | signed upload URL
store [1,0] yellow: Object storage | raw and processed media
worker [2,0] blue: Media worker | resize, transcode, moderate | marks the story ready
cdn [0,1] white: CDN | signed, short-lived URLs
stories [2,1] green: Story store (truth) | Cassandra | every row has expires_at
sweeper [3,1] red: Sweeper | frees space late
viewer [0,2] white: Viewer app
service [1,2] white: Story service | checks expiry | and audience
tray [2,2] yellow: Tray cache | Redis, per viewer | 5 minute TTL
kafka [1,3] purple: Kafka view events
viewers [2,3] yellow: Viewer rows | (story_id, bucket) | TTL = time left

author -> store: file
store -> worker
worker -> stories: ready
store -> cdn: origin
cdn -> viewer: media
viewer -> service: tray
service -> stories
service -> tray
viewer ..> kafka: views
kafka ..> viewers: batch
sweeper !> stories
```

Build it in this order:

1. **Publish:** upload, process, moderate, then save with `expires_at`.
2. **Read:** check expiry on every request.
3. **Media:** a CDN with signed URLs.
4. **Tray:** cache it, and pull the very large accounts.
5. **Views:** record them through a queue.

### One story, from post to gone

1. At 09:00 the author uploads to object storage and calls publish. A row is written as `processing`, with `expires_at` 24 hours ahead.
2. A worker resizes, transcodes and moderates it, then marks it `ready`.
3. It updates `live:{author}` and drops the cached trays of followers.
4. A follower opens the app, sees an unseen ring and taps.
5. The story service checks status, expiry and audience, then returns a signed URL. The CDN serves the bytes.
6. The app reports the view. Kafka carries it to a viewer row with the remaining TTL.
7. At 09:00 the next day every read rejects the story, even if nothing has been deleted yet.

## Deep dives

### What happens between upload and ready?

**The obvious approach** makes the story visible when the upload finishes. Unmoderated or unplayable files then reach followers within seconds.

**Instead**, the app uploads to a staging area with a signed URL, and the row starts as `processing`. Workers validate the real format, resize, transcode and moderate, write the outputs, and only then flip the status:

```
UPDATE stories USING TTL :remaining
   SET status = 'ready', published_at = :now
 WHERE author_id = :a AND story_id = :s
    IF status = 'processing';
```

```board
title: Story status
proc [0,0] blue: processing
ready [1,0] green: ready | visible until expiry
fail [0,1] red: failed
del [1,1] red: deleted

proc -> ready: pass
proc !> fail: fail
ready !> del
proc !> del
```

A TTL covers only the columns that statement writes, so the first insert carries one too. Cassandra reads `TTL 0` as no expiry, so skip any write for a story with no time left.

Only after the update applies do you set `live:{author}` and drop follower trays. Those steps are safe to repeat, so the job is acknowledged last. The author's own app shows the story at once from local data.

The condition stops a slow worker reviving a story the author has deleted. In Cassandra that is a lightweight transaction, which costs extra round trips, and the delete must use one too.

**What fails next:** the job is lost and the story stays `processing`. A sweeper re-queues rows older than a few minutes. Name outputs from the story ID so a repeat overwrites them, retry three times, then mark it failed and tell the author.

### How do you build the tray?

The tray answers "which people I follow have something live, and have I seen it?" **The obvious approach** queries the story table for each of 500 followed accounts on every app open. That is 500 reads to draw one row of circles.

**Instead**, keep one small value per author and one per viewer. `live:{author}` holds the publish time of their newest story. `seen:{viewer}` maps each author to the newest one you watched. A build is one batched read of the live values, then `unseen = live > seen`. Cache the result for five minutes.

To keep it fresh, you have two choices:

- **Push:** when an author posts, drop the cached tray of each follower. Cheap for 300 followers, absurd for 20 million.
- **Pull:** at load time, look up which followed huge accounts have active stories.

Do both, with a cutoff around 10,000 followers.

```
tray(viewer):
  authors = follows(viewer)
  live    = MGET live:{a} for each       -- missing means nothing live
  seen    = HGETALL seen:{viewer}
  rings   = [(a, live[a] > seen[a]) for a with live]
  sort unseen first, then by score
```

Set each live value to expire when the author's last story does, using `EXPIREAT`, so a quiet author simply disappears. If the newest story is deleted early, recompute the value from the story table.

**The trap:** trusting the cached tray. It may be minutes old, so filter by `expires_at` as you read it.

A cache miss on the tray is the normal path for someone returning after a while, so keep the build cheap. Only the tray order is cached. Story metadata and media URLs are fetched when the viewer taps an author, and authorised at that moment.

**What fails next:** close friends stories must not light a ring for everyone else. Keep a separate live value for them and read it only for authors whose list includes you.

> See [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views) and the [news feed](/system-design/problems/06-news-feed-system) problem.

### Who saw my story?

A counter is easy. A **list** of viewers is a row per viewer per story. **The obvious approach**, a synchronous insert during playback, puts 200,000 writes a second on the viewer's critical path.

**Instead**, send view events through Kafka and write them in batches to Cassandra.

- The key makes repeats harmless: watching twice rewrites one row.
- The `bucket`, `hash(viewer_id) % N`, stops one famous story becoming one huge partition. Fix `N` when the story is posted and store it on the row. Change it later and the same viewer lands twice.

The player batches views, a few stories per request. Key the Kafka topic by `viewer_id`, which spreads one famous story across partitions. Consumers commit offsets only after Cassandra confirms, so a crash repeats writes rather than losing them.

**The trap:** giving each row a fresh 24 hour TTL. A view at hour 23 then lives until hour 47. Set the TTL to the **time left** on the story, and drop the view if none is left, because a TTL of 0 means keep for ever.

**What fails next:** reading the list touches every bucket, and rows are ordered by viewer ID, not by time. The cursor keeps a position per bucket. If the product wants the newest viewers first, keep a short recent list in Redis for that. Only the author may call this, so check ownership first. Stop serving the list when the product's retention ends, and apply blocks when reading it, not only when writing.

> Why one busy partition hurts: [Sharding](/system-design/core-concepts/09-sharding-and-partitioning).

### How do close friends stay private?

**The obvious approach** relies on a long random media URL. Anyone who is sent the link can watch, for as long as the file exists.

**Instead**, keep membership in a database and a versioned copy in cache. Check it when building the tray **and** when authorising playback. If you cannot check, refuse.

Each change to the list bumps its version in the same transaction. A cached copy is used only if its version matches, so a removal is not hidden behind a stale cache. Playback checks, in order: status, expiry, block, audience. Only then does it sign.

The CDN cannot run your friend list, so hand out short-lived signed URLs, expiring at the earlier of a few minutes or `expires_at`. Have the edge verify the signature and leave it out of the cache key, or every viewer causes a miss.

Block works the same way and overrides membership. Reactions and replies run the same checks as playback, or a removed friend can still write to a story they cannot see.

**The trap:** a removed friend can still use a URL already issued until it lapses. Say that window out loud.

> For edges, signatures and origin protection see [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery).

### What breaks, and what happens next?

Highlights fit here because they are where expiry goes wrong. A Highlight is a **copy**: new files in permanent storage, its own record and its own permissions, confirmed before you report success. Never implement it as "skip expiry for this story", because one exception will leak into every path. Keep file lifecycle rules a couple of days long, so a save in the final minute still finds its source. See [Large Files](/system-design/playbooks/large-payload-lifecycle).

| Failure | What the user sees | How you recover |
|---|---|---|
| Media workers backed up | Posts stay processing | Scale workers, re-queue stuck rows |
| Tray cache lost | Slower first load | Rebuild from live values, limit concurrent builds |
| Live values lost | Rings missing | Rebuild from the story store |
| Kafka unavailable | Viewer list lags | The app keeps views and resends |
| Friend list unreadable | Private stories hidden | Fail closed |
| Sweeper stops | Nothing | Reads still reject, disk grows, alert |
| CDN edge misses at once | Slow starts for a celebrity | Origin shield, prewarm |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Expiry checked on read | Exact hiding, however late cleanup runs | A check on every path |
| Push small, pull huge | Bounded fan-out | Two tray code paths |
| Short signed URLs | Access ends soon after removal | More signing work |
| A full viewer list | Authors see names | Heavy writes, and reads across buckets |
| Highlights as copies | Expiry has no exceptions | The media is stored twice |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "A cron job deletes after 24 hours" | Check expiry on read, delete whenever |
| "TTL handles it" | Name which copies the TTL does not reach |
| "Push new stories to all followers" | Pull for very large accounts |
| "Write a row on each view, synchronously" | Queue it, the player should not wait |
| "The CDN URL is unguessable, so it is private" | Sign it and make it expire |

**How deep to go:** with one to two years of experience, direct upload, CDN delivery, a cached tray and expiry enforced on read are a strong answer. Senior candidates cover viewer lists, private audiences and celebrity posts.

## 60-second recall

- **Expiry:** a rule on reads, cleanup is separate.
- **Publish:** upload, process, moderate, then `ready` with a conditional update.
- **Tray:** compare live and seen values, push for small accounts, pull for huge ones.
- **Views:** queue, bucketed rows, TTL equal to time left.
- **Privacy:** check at tray and playback, short signed URLs, fail closed.
- **Highlight:** an independent copy.
- **Numbers:** 116K views a second, 1 PB of new media a day.

:::depth Senior | Ordering the tray | A simple formula is enough to start.
Score each author by `affinity × recency × unseen boost × close friend boost`, minus a penalty for authors the viewer keeps skipping. Affinity comes from a daily job over replies, profile visits and likes. Recency and unseen state are read live.

The order differs for every viewer, so the tray is cached per viewer rather than per author. Put unseen before seen as a hard rule, then sort by score within each group. A learned model can replace the formula later without changing anything around it.
:::

:::depth Senior | Counting viewers without counting twice | The row dedupes itself. The number beside it does not.
Writing the same `(story, viewer)` row twice is harmless, but adding one to a counter twice is not, and Kafka can redeliver a batch.

Count members of a set rather than adding to a number: add the viewer to a Redis set and read its size. If you keep a separate counter, increment it in the same script, only when the add reports a new member. Commit Kafka offsets after the durable write, so a crash repeats work rather than losing it. Treat the count as repairable, and recompute it from the viewer rows if the cache is lost. For huge stories, show an estimate from a HyperLogLog and page the list separately.
:::

:::depth Senior | A celebrity posts | The first million requests arrive before the edge has the file.
Without care, every edge location misses at once and hits object storage together. Put an origin shield between them so simultaneous misses collapse into one fetch.

For authors above, say, 100,000 followers, push the first segments to edges in their main regions as soon as the story is ready. You pay to store and move bytes that may never be watched, so prewarm by audience and region rather than everywhere.
:::

:::depth Staff | Making Cassandra forget cheaply | Deleting row by row is the expensive way.
Every expired row becomes work for compaction. Group data by write time with time-window compaction, so a whole file ages out and can be dropped at once.

This works well when everything in a file expires at about the same time. Mixed lifetimes, late writes and explicit deletes leave files that cannot be dropped, and disk usage creeps up. Watch expired but unreclaimed data, and remember that expiry hiding a row and the disk getting smaller are different events.
:::

:::depth Staff | Early delete and multiple regions | A delete must beat every cached copy.
Mark the story deleted first, since that is what reads check. Then invalidate trays, purge the CDN for serious cases and remove files.

Across regions, give each story a home region and replicate. A lagging region may still show a deleted story unless playback authorisation asks the home region or receives deletions on a fast path. Expiry has no such problem, because `expires_at` travels with the story and every region can apply it on its own, within its clock error.
:::
