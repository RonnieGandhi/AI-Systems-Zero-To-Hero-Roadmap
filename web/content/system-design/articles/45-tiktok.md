Nobody picks a video on TikTok. The app picks, the viewer judges it within seconds, and the next one has to be playing before the thumb stops moving. That puts a ranking system, not a search box or a follow list, on the critical path.

> **The answer in 30 seconds.** Upload straight to object storage, then transcode and moderate in the background before anything becomes visible. Keep a ready-made buffer of video IDs for each active user. On each request, re-order that buffer using what they just watched or skipped. Serve the bytes from a CDN and have the player fetch the start of the next videos early.

Keep two paths apart in your head: publishing can take a minute, while the feed has milliseconds.

## Functional requirements

1. Upload videos of 15 seconds to 10 minutes.
2. Serve a personalised, endless feed.
3. Record watching, likes, comments and follows.
4. Remove bad or private videos.

**Out of scope:** live streaming and payments. A following tab and search are follow-ups.

**Ask before designing:** is the feed driven by follows or by recommendations, how soon must a new upload be visible, and how fast must a removal take effect?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Feed latency | A page under 500 ms | Candidates prepared ahead |
| Playback start | First video bytes in about 100 ms | CDN and early fetching |
| Availability | 99.99% for the feed | Fallbacks when ranking fails |
| Publish time | A normal upload live within 60 seconds | Parallel transcoding, automated review |
| Safety | A removed video stops being served within seconds | A status check on every response |

## Capacity estimates

Take 500 million daily users watching 150 videos each.

| Estimate | Working | So what |
|---|---|---|
| Plays | 75B a day ≈ 870,000 a second | A media problem first |
| Feed requests | 20 videos each ≈ 43,000 a second | The API itself is modest |
| Bytes out | 75B × 3 MB = 225 PB a day, 2.6 TB/s | CDN, and waste costs money |
| New storage | 10M uploads × 15 MB = 150 TB a day | Object storage with lifecycle rules |
| Transcoding | 116 uploads a second × 60 s average (assumed) ≈ 7,000 seconds of video each second | A large, elastic worker fleet |
| Naive scoring | 1,000 candidates × 43K = 43M a second | Never rank from scratch per request |

The last line is the one to say aloud. **Run the heavy ranking once per 200-video buffer**, and if one buffer feeds ten requests you need about a tenth of that scoring.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Video | Creator, status, visibility, renditions | `video_id`, sharded by creator |
| Feed buffer | About 200 candidate IDs | `user_id`, in Redis |
| Seen list | Recently shown video IDs | `user_id` |
| Follow | Who follows whom | Stored in both directions |
| Watch event | Watch time, skips, replays | Kafka, then analytics |
| Features | Signals and embeddings | `user_id` or `video_id` |

The video row is the truth for whether something may be shown.

```
MySQL, sharded by creator_id
  videos  (video_id PK, creator_id, status, visibility,
           renditions_ready, verdict, duration_ms, media_prefix)
          INDEX (creator_id, status, created_at)
  outbox  (event_id, video_id, type)     same shard, same transaction

Redis     feed:{user}   list of candidate IDs
          seen:{user}   sorted set, last 500 IDs by time

Wide-column store
  likes     PRIMARY KEY ((video_id, bucket), user_id)
  comments  PRIMARY KEY ((video_id, day), comment_id)

Follows     followers_by_followee  and  followees_by_follower
Vectors     video_id -> 128 numbers, model_version
```

## API design

```
POST /v1/videos/uploads   -> signed upload URL
POST /v1/videos           Idempotency-Key, {upload_id, caption}
GET  /v1/feed?cursor=     -> up to 20 videos with signed URLs
POST /v1/events           watch time, skips (batched)
PUT  /v1/videos/{id}/like
POST /v1/videos/{id}/comments   Idempotency-Key
PUT  /v1/users/{id}/follow
PUT  /v1/videos/{id}/visibility creator or moderator
```

Likes and follows state the wanted result, so a retry is harmless. Watch events are telemetry: they shape ranking but never change a like.

## High-level design

### When do you rank?

| | Rank on every request | Precompute, never adjust | Precompute, then re-rank |
|---|---|---|---|
| Latency | The whole funnel, every time | A list read | A list read plus a small model |
| Reacts to the last skip | Yes | No | Yes, within the buffer |
| Model cost | Highest | Lowest | Moderate |
| Choose it for | A small product with spare compute | Email digests, "for later" rows | An endless feed |

**My advice:** precompute and re-rank. Workers run the expensive funnel in the background and leave candidates in Redis. The request only filters and re-orders them. If the models or vector index go down, the buffers still play.

### Draw this

```board
group blue Publish path: creator store workers meta
group green Feed path: viewer feed buffer rank

creator [0,0] white: Creator | signed upload URL
store [1,0] yellow: Object storage | raw file and renditions
workers [2,0] blue: Transcode + moderate | fed by a Kafka queue | both must pass
meta [3,0] green: Video metadata | status decides visibility | sharded MySQL + outbox
cdn [0,1] white: CDN | serves video segments
viewer [0,2] white: Viewer app | preloads the next few
feed [1,2] white: Feed service | checks status, re-ranks | signs URLs
buffer [2,2] yellow: Feed buffer | about 200 IDs per user
rank [3,2] blue: Rank workers | run the full funnel
events [2,3] purple: Watch events | Kafka, then features

creator -> store: file
creator -> meta: publish
meta ..> workers
store -> workers: read
workers -> meta
meta ..> rank: published
store -> cdn: origin
cdn -> viewer: video
viewer -> feed: next
feed -> buffer: read
feed -> meta: status
rank -> buffer: fill
viewer ..> events: watch time
events ..> rank
events ..> feed: session
```

Build it in this order:

1. **Upload:** direct to object storage, processing behind a queue, a status on each video. The processing event comes from your publish API, not from the file store.
2. **Playback:** a CDN in front of the files.
3. **Feed:** rank workers fill a buffer, the feed service serves it.
4. **Loop:** watch events flow back into the features the ranker uses.

### One swipe, end to end

1. The app asks for the next page before it runs out of videos.
2. The feed service reads candidates from the user's buffer and drops anything seen, removed or private.
3. A small model re-orders the rest using this session's watches and skips.
4. It returns 20 items with short-lived signed URLs, and the player fetches the first segments of the next three.
5. The user skips one after a second. The app sends that as a watch event.
6. Stream processing updates the session features within seconds, so the next page reacts.
7. When the buffer runs low, a rank worker runs the full funnel and refills it.

## Deep dives

### What happens between upload and first view?

**The obvious approach** streams the file through your API and marks it live when the upload ends. Your servers then carry 150 TB a day, and unchecked or unplayable video is visible.

**Instead**, the app uploads straight to object storage with a short-lived signed URL. Publishing checks the object exists, then writes the video row and an [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) event in one transaction. Workers cut the video into segments, encode them in parallel at several qualities, and run safety checks.

```board
title: Video status
proc [0,0] blue: processing | two checks running
rev [1,1] purple: in review | a person decides
pub [2,0] green: published | visible
gone [3,0] red: removed
rej [0,1] red: rejected

proc -> pub: both pass
proc -> rev: unsure
rev -> pub: approve
proc -> rej: fail
rev -> rej
pub !> gone
```

Results arrive in any order, and a transcoder that finishes late must not republish a video that moderation rejected. Each worker records only its own result, and publishing is one conditional step:

```
UPDATE videos SET renditions_ready = true
 WHERE video_id = :v AND status IN ('processing', 'in_review');

UPDATE videos SET status = 'published'
 WHERE video_id = :v AND status IN ('processing', 'in_review')
   AND renditions_ready AND verdict = 'pass';
-- if a row changed, insert the published event in the same transaction
```

**What fails next:** a worker dies mid-encode. Name each output from video, segment and quality, so a retry overwrites the same object. After three failures, park the job and show the creator a failed state instead of "processing" for ever.

> The general pattern is [Large Files](/system-design/playbooks/large-payload-lifecycle).

### How do you choose the next video?

**The obvious approach** scores every video for every request. With 10 million eligible videos that is impossible, so narrow in stages:

| Stage | From | To | Uses |
|---|---|---|---|
| Retrieval | 10 million eligible | 10,000 | Nearest neighbours of the user's embedding, plus follows and fresh uploads |
| Pre-ranking | 10,000 | 1,000 | A small model |
| Ranking | 1,000 | 500 | A heavy model with crossed features |
| Rules | 500 | 200 | Variety, safety, not already seen |

The ranker predicts several things and combines them:

```
score = w1·P(finish) + w2·P(rewatch) + w3·P(share)
        + w4·P(like)  - w5·P(skip early)
```

The buffer holds more than one kind of candidate on purpose: nearest vectors, people you follow, fresh uploads and regional trends. If one source breaks or turns narrow, the others still fill the page.

Watching tells you more than a like, because every view produces a signal and few produce a tap. Completion rate favours short clips and raw watch time favours long ones, so compare each video with others of similar length.

Skip three cooking videos in a row and the re-rank should push the fourth down at once. That needs watch events in session features within seconds, not in tonight's batch job.

The last rules stage also spaces things out: not two videos from one creator in a row, and no more than a few on one topic per page. A model alone will happily show the same thing ten times.

**What fails next:** the response is lost and the app retries. If you removed those IDs from the buffer on the first try, 20 good videos vanish. Keep the last page under its cursor for a minute and return it again. When the buffer drops below about 50, start one refill per user and ignore further triggers until it finishes.

> See [Search and Ranking](/system-design/playbooks/retrieval-and-ranking) and [Vector Search](/system-design/core-concepts/35-vector-embeddings-and-ann-search).

### Why does it feel instant?

**The obvious approach** loads a video when the user swipes to it. That is a signed URL, a manifest and a first segment, all while the screen is black.

**Instead**, the next few videos are already partly downloaded. Start at a lower quality and step up once the network proves itself. Short segments of about two seconds let the player change quality quickly. Push fast-rising videos to CDN edges before the crowd arrives, and put a shield cache in front of storage so a thousand edge misses become one.

**The trap:** fetching whole files ahead. People skip, and even 10% of wasted traffic here is over 20 PB a day. Fetch the **first segment or two** of the next three.

The manifest lists every quality level, so the player can switch at any segment boundary without asking your API again. Name segment files by video, quality and number, and never overwrite one. Immutable files can be cached for a long time.

**What fails next:** signed URLs destroy caching if every user's token is part of the cache key. Have the CDN validate the token and cache by the path alone.

> See [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery).

### How does a new video get its first view?

**The obvious approach** lets the ranker decide. It is trained on engagement, so it has nothing to say about a video with none, and the video is never shown.

**Instead**, reserve a small share of slots, say 10%, for new uploads. Its starting vector comes from what you can read before anyone watches: caption, sound, frames and the creator's history. Then widen in steps: a few hundred likely viewers, then a few thousand, then more, each step only if it beats videos of the same length and age.

Judge small samples carefully. Three finishes out of four is not better than 700 out of 1,000. Compare the lower bound of a confidence interval, or sample with Thompson sampling, so a lucky start does not win.

Keep the counters for this in one place per video: impressions, finishes and early skips. A stream job updates them, and a promotion step reads them every few minutes.

**What fails next:** creators game the first audience with loops and bait. Cap how much one signal can promote a video, and send fast risers back through review.

For a new *user*, start with what is popular and varied in their region and language, and learn from the first dozen swipes.

> A [recommendation system](/system-design/problems/48-recommendation-system) goes deeper on cold start and the funnel.

### What breaks, and what happens next?

The one that matters most is a takedown. Buffers, indexes and CDN caches all hold old references, and you will not clean them all in time. So the feed service checks current status before returning any ID and refuses to sign a URL for a removed or private video. Cache that status for a few seconds and push removals into the cache. Cleanup follows from an event. For serious cases, purge the CDN, because issued URLs otherwise work until they expire.

| Failure | What the user sees | How you recover |
|---|---|---|
| Ranker overloaded | Slightly less relevant order | Skip the re-rank, serve buffer order |
| Buffer empty or lost | Popular videos for a while | Regional list, rebuild in the background |
| Vector index down | Nothing for active users | Buffers keep playing, refills use follows and trends |
| Status check unavailable | Fewer videos | Serve only a list checked recently, never unchecked IDs |
| Transcode backlog | Uploads stay in processing | Scale workers, shorter videos first |
| Feed service down | The app replays downloads | Retry with backoff and jitter |

> See [Object Storage and CDN](/system-design/technologies/object-storage-and-edge).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Buffer plus a light re-rank | Fast pages that survive a ranker outage | Candidates can be minutes old |
| Publish after all checks | Nothing unsafe or unplayable goes out | Creators wait, sometimes for hours |
| Fetch only the first segments | Instant start with little waste | A stall if the network drops mid-video |
| Shard metadata by creator | Fast uploads and profile pages | The feed needs an ID-to-shard lookup |
| Exploration slots | New videos get judged | Some slots go to weaker videos |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "A model picks videos from the database" | Name the stages and how many items each one handles |
| "Upload goes through our API servers" | Direct to object storage, then verify |
| "Optimise for likes" | Watch behaviour is the richer signal, adjusted for length |
| "Cache the feed for a day" | It must react to this session |
| "Prefetch the next five videos" | Prefetch their first seconds, and say what waste costs |

**How deep to go:** with one to two years of experience, a clean upload path, CDN delivery and a two-stage retrieve-then-rank feed make a strong answer. Senior candidates cover cold start, takedowns and degraded modes.

## 60-second recall

- **Two paths:** slow publishing, fast feed.
- **Publish gate:** renditions and safety first, conditional status change.
- **Funnel:** 10M, 10K, 1K, 500, then 200 in a buffer.
- **Freshness:** re-rank each page with session signals.
- **Playback:** CDN, adaptive quality, prefetch only the starts.
- **Cold start:** a slice of traffic for the untested, widened in steps.
- **Numbers:** 870K plays a second, 225 PB a day, 43K feed requests a second.

:::depth Senior | Two towers and why ranking comes later | Cheap retrieval works because user and video never meet until the end.
One network turns the user into a vector, another turns each video into one, and the score is their dot product. Video vectors are computed once and placed in an approximate nearest-neighbour index such as HNSW, so retrieval is fast and only the user vector is fresh.

The price is that the towers cannot learn "this user likes this creator on slow connections at night". The later ranker takes both sides together with such crossed features, and is affordable only on a short list.

Retrain and roll back the user model and the video index as a pair. Vectors from different model versions are not comparable.
:::

:::depth Senior | Not showing the same video twice | 500 IDs sounds like a lot until you divide by 150.
Keeping the last 500 seen IDs per user costs little and covers only about three days of heavy watching. Older videos can come back.

For longer memory, keep a Bloom filter per user and time period and drop old periods. It occasionally hides an unseen video, which nobody notices in a feed, and it has no false negatives for what it recorded. Add IDs when the video is actually shown, not when it enters the buffer.
:::

:::depth Senior | The following tab | Push for most creators, pull for the huge ones.
For an ordinary creator, write the new video ID into each follower's list at publish time. For a creator with millions of followers that write storm is too expensive, so followers fetch their recent videos at read time and merge.

It is the same trade as in a [news feed](/system-design/problems/06-news-feed-system). Keep the follow graph stored in both directions, since publishing asks "who follows this person" and reading asks "whom do I follow".
:::

:::depth Staff | Finding a video by its ID | Sharding by creator leaves the feed with a lookup problem.
Shard video metadata by creator and a profile page reads one shard. The feed, though, holds 20 unrelated video IDs and does not know where they live.

Put the creator's logical shard inside the video ID, or keep a small `video_id → shard` directory with a cache in front. Asking every shard is not an option at this request rate. Then group the IDs by shard and fetch each group once.
:::

:::depth Staff | How big is the eligible catalogue? | Uploads never stop, but the index cannot grow for ever.
Ten million 128-number vectors are about 5 GB before the index's own links. That fits on one machine with replicas. But 10 million uploads a day adds that much again every day, so "all videos" is not an option.

Decide what stays eligible: recent uploads, plus older videos that still perform. A nightly job evicts the rest. Evicted videos remain playable and searchable, they just stop being recommended.

State the policy, because it shapes memory, rebuild time and what creators experience.
:::
