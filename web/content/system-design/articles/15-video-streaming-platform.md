A video platform is two very different systems. Uploading and processing is a slow, expensive batch job, and playback is a firehose of bytes where half a second of delay is noticeable. A good answer keeps them apart and lets the CDN carry almost all the traffic.

> **The answer in 30 seconds.** Creators upload straight to object storage. A workflow cuts the video into short chunks and encodes each one in several qualities in parallel. Viewers download those segments from a CDN, and the player switches quality as the network changes.

## Functional requirements

1. Upload large videos, and resume after a dropped connection.
2. Process videos into several qualities.
3. Play them smoothly on any device and network speed.
4. Count views and remember watch progress.

**Out of scope:** recommendations, search, comments, live streaming and ads. Offer them as follow-ups.

**Ask before designing:** is this user uploads or a curated catalogue, is live streaming needed, and how soon after upload must a video be watchable?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Time to first frame | p95 under 1.5 seconds | Segments served near the viewer |
| Rebuffering | Under 0.5% of watch time | Adaptive bitrate |
| Processing time | p95 under 30 minutes | Parallel encoding by chunk |
| Availability | 99.9% playback, 99.99% metadata | Replicas, and more than one CDN |
| Durability | No accepted upload is lost | Originals kept in object storage |

## Capacity estimates

Take 200 million daily users, 1.2 billion views a day, 25 million people watching at peak at 5 Mbps, and 500,000 uploads a day of 10 minutes and 500 MB each.

| Estimate | Working | So what |
|---|---|---|
| Peak delivery | 25M × 5 Mbps = 125 Tbps | Only a CDN can serve this |
| Origin load | 5% misses × 125 Tbps = 6.25 Tbps | Even a 95% hit rate needs a shield |
| New storage | 250 TB originals + about 750 TB of renditions = 1 PB a day | Old and unwatched video must move to cheaper tiers |
| Encoding | 500K × 10 minutes / 1,440 = 3,500 minutes of video per minute, per quality | Thousands of encoder machines |
| Encode tasks | 150 chunks × 5 qualities = 750 per video, about 4,300 per second | Scheduling is real work |
| Playback beacons | 25M viewers / 10 s = 2.5M per second | A stream, never a database row |

The sentence to say aloud: **bytes go through the CDN, and my services only ever handle metadata and permissions.** The 95% hit rate is a target, and new or rarely watched videos will do worse.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Video | Owner, title, status, current manifest version | Video id. Index `(channel_id, created_at)`. The truth |
| Upload session | Parts received and their checksums | Upload id |
| Encode task | State of one chunk in one quality | `(video, rendition, chunk)` |
| Segment | A few seconds of video, never changed | Object key with video, version, quality and number |
| Qualified view | One counted view | Video, user and day, in an analytics store |

```
relational (the truth)
  videos          (video_id PK, channel_id, title, status, manifest_version,
                   duration, created_at)    INDEX (channel_id, created_at DESC)
  outbox          (event_id PK, video_id, type)

workflow store
  encode_tasks    PK (video_id, rendition, chunk_no), state, attempts

object storage
  raw/{video}/source
  v/{video}/{encode_version}/{rendition}/{n}.m4s
  v/{video}/{manifest_version}/master.m3u8

key-value and analytics
  qualified_views PK ((video_id, day, bucket), user_id)
  watch_progress  PK (user_id, video_id) -> position, event_time
```

The `bucket` is a hash of the user, so a viral video does not become one enormous partition.

## API design

```
POST /v1/videos                {title, size}
     -> {videoId, uploadId, partUrls}
PUT  {partUrl}                 bytes + checksum
POST /v1/videos/{id}/complete  {parts} -> 202
GET  /v1/videos/{id}/playback  -> {manifestUrl, expiresAt, resumeAt}
POST /v1/playback/beacons      [{sessionId, position,
                                 bitrate, stalledMs}]
```

`partUrls` are signed, short-lived URLs straight to object storage. After a dropped connection, the client asks which parts arrived and sends only the rest. Calling `complete` twice returns the same result. Verify each part with an explicit checksum, because a storage ETag is not always a hash of your bytes.

## High-level design

### How do you deliver the video?

| | One MP4 file | Segmented adaptive (HLS or DASH) | WebRTC |
|---|---|---|---|
| Quality changes mid-play | No | Yes, at segment boundaries | Yes |
| Works with ordinary CDNs | Yes | Yes | No, needs media servers |
| Delay | Not relevant for recordings | Seconds | Under a second |
| Choose it for | Short clips | Video on demand and most live | Video calls |

**My advice:** segmented adaptive streaming. Segments are plain static files, so any CDN can cache them, and the player decides the quality. Store them once in CMAF form and generate both an HLS and a DASH manifest over the same files.

### Draw this

```board
group blue Upload and processing: upload db orch raw workers
group green Playback: viewer cdn media

creator [0,0] white: Creator | uploads in parts
upload [1,0] blue: Upload service | signs part URLs | verifies, marks processing
db [2,0] green: Video database | metadata and outbox
orch [3,0] blue: Transcode workflow | one task per chunk | and quality

raw [1,1] yellow: Original uploads | object storage
workers [2,1] blue: Encoder workers | safe to run twice

viewer [0,2] white: Player | picks the quality
cdn [1,2] blue: CDN and origin shield | checks signed URL | merges misses
media [2,2] yellow: Segments + manifests | immutable, versioned

events [0,3] purple: Playback beacons | Kafka and Flink
counts [1,3] yellow: View counts | Redis and analytics store

creator -> upload
creator -> raw: parts
upload -> db
db ..> orch
orch -> workers
workers -> raw
workers -> media
cdn -> media
viewer -> cdn
viewer ..> events
events ..> counts
```

Build it up in this order:

1. **Upload a file, serve the file:** works for a demo.
2. **Uploads fail and servers choke:** direct multipart upload to object storage.
3. **Slow networks stall:** encode several qualities and cut into segments.
4. **Viewers are far away:** a CDN with a shield in front of storage.
5. **Encoding is slow:** a workflow that fans out chunk tasks.

### One video, end to end

1. The creator asks to upload and gets signed URLs for parts of about 8 MB.
2. The parts go straight to object storage. The creator calls `complete`.
3. The upload service verifies the parts and marks the video `processing`, with an outbox row.
4. A workflow splits the source and fans out encode tasks.
5. When the minimum qualities exist, it writes a manifest and marks the video `ready`.
6. A viewer asks to play. The service checks permission and returns a signed manifest URL.
7. The player fetches the manifest and segments from the CDN, adjusting quality as it goes.
8. Beacons flow to a stream job that counts views and saves progress.

## Deep dives

### How do you upload and hand off without losing videos?

**The obvious approach** posts the file to your API, which writes it to storage and then publishes a message. A 500 MB request fails at 95% and starts again. A crash between the write and the publish leaves a video nobody will ever process.

**Instead**, the bytes never pass through your services. The creator uploads parts to object storage with signed URLs. On `complete`:

```
parts = storage.list_parts(upload_id)        -- ask storage, not the client
verify every part and its checksum
storage.finish_multipart(upload_id)
BEGIN
  UPDATE videos SET status = 'processing'
   WHERE video_id = :id AND status = 'uploading'
  if one row changed:
    INSERT INTO outbox (event_id, video_id, type) VALUES (..., 'uploaded')
COMMIT
```

Change data capture publishes the outbox row to Kafka, and the workflow starts. You never save the video and then fail to announce it. This does not remove every failure: the publisher can deliver twice, so the workflow is keyed by video id and starting it again while it runs does nothing. For a repeat that arrives after it has finished, check the video's status or have the engine reject reused ids. It also depends on the capture process keeping its position in the log, so alert when it falls behind.

**What fails next:** storage finishes the upload but the transaction fails. A retry of `complete` must accept an already finished object. A scheduled job finds videos stuck in `uploading` or `processing`, and a lifecycle rule deletes abandoned parts.

> [Large Files](/system-design/playbooks/large-payload-lifecycle) and the [Microservices Patterns](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

### How do you encode a long video quickly?

**The obvious approach** gives the whole file to one worker. A two hour film in five qualities takes hours, and a crash near the end throws all of it away.

**Instead**, cut the source into chunks of about 4 seconds **at keyframes**, then encode every chunk in every quality independently. A two hour film becomes thousands of small tasks that run side by side.

```diagram
source --> split --> chunk 1 --> [360p] [720p] [1080p] --+
                    chunk 2 --> [360p] [720p] [1080p] --+--> manifest
                    chunk 3 --> [360p] [720p] [1080p] --+
```

All qualities come from the same source chunks and place keyframes at exactly the same timestamps. Otherwise the player glitches when it switches. Encode the audio as one continuous track, because independently encoded pieces can click at the joins.

```
task (video, rendition, chunk):
  download the source chunk
  encode, write to v/{video}/{encode_version}/{rendition}/{chunk}.m4s
  mark the task done
```

The output name is fixed by the task identity, so a retry after a worker crash simply overwrites. A workflow engine tracks which tasks are done and assembles the manifest. Group tasks into a child workflow per quality, since one workflow history with tens of thousands of events becomes slow or hits the engine's limit.

Publish a **minimum set** first, say 360p and 720p, so the video is watchable early. Give those tasks higher priority. Add higher qualities later as a new manifest version. If the minimum cannot be produced, the video fails visibly.

**What fails next:** one corrupt chunk crashes the encoder every time. After a few attempts, stop, mark the video failed and tell the creator, so it does not occupy the fleet for ever.

> Why a workflow engine and not a queue alone: [Temporal](/system-design/technologies/temporal-for-durable-workflows).

### How does playback start fast and stay smooth?

**The obvious approach** downloads one large file at one quality. A viewer on a train either waits or watches something needlessly poor.

**Instead**, the player fetches a master manifest listing the qualities:

```
#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
360p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720
720p/index.m3u8
```

Then it fetches segments one at a time and chooses each quality from measured throughput and how full its buffer is:

```
pick the highest bitrate below about 0.8 × recent throughput
if buffer is under 5 s:   drop to a lower quality now
if buffer is over 20 s:   allow one step up
```

It starts at a modest quality, so the first frame arrives quickly. Segments never change, so cache them for a long time. Manifests can gain new versions, so give them a short life.

**What fails next:** the network estimate is wrong, for example on a phone moving between cells. Keep a few seconds of buffer before stepping up, and remember the last good bitrate so the next video starts sensibly.

### What happens when a new video goes viral?

**The obvious approach** trusts the CDN to absorb it. A CDN caches what it already has, and a new release is exactly what it does not have. A hundred edge locations each miss the same segment, and each may send thousands of waiting requests back to storage.

**Instead**, collapse the misses in two steps. Each edge holds concurrent requests for one segment and sends a single fetch upstream. All edges fetch through an **origin shield**, which does the same again:

```
on request for segment s:
  if s in cache: serve it
  if a fetch for s is already running: wait for it
  else: fetch s from the next layer, store it, answer every waiter
```

Thousands of viewers then cost storage about one read per segment. For a release you can predict, push the manifests and the first few segments to the edges beforehand, which protects the first frame.

**What fails next:** the shield is now the thing everyone depends on. Run one per region, and let edges go to storage with a rate limit if it fails. Rarely watched video misses at the edge anyway, so size storage reads for the long tail too.

> [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery), or design one in [content delivery network](/system-design/problems/17-cdn).

### Who is allowed to watch?

**The obvious approach** routes every segment request through your service to check permission. At 25 million viewers fetching a 4 second segment each, that is over 6 million checks a second.

**Instead**, check once and sign. The playback call reads the database and returns a token:

```
token = HMAC(secret, path_prefix = "/v/{video}/", expires = now + 4 h)
```

The edge verifies the signature and expiry without calling you. Sign the path prefix, so one token covers every segment, and prefer a signed cookie so segment URLs stay identical for everyone. Leave the token out of the cache key, or every viewer gets a private cache entry.

Deleting a video means: mark it deleted, stop issuing tokens, then purge the CDN. Existing tokens expire on their own, so their lifetime is how long a removed video can linger. Shorten it for risky content and let the player renew it. Studio content also needs DRM, which encrypts segments and issues licences. A signed URL alone does not stop copying.

### How do you count 25 million viewers?

**The obvious approach** increments a column on the video row. A popular video turns into one row lock with hundreds of thousands of writers behind it.

**Instead**, send heartbeats to Kafka, keyed by session, and let a stream job decide what counts:

```
on beacon, state per (user, video):
  watched += seconds actually played since the last beacon
  if not counted today and watched >= min(30 s, 25% of duration):
      upsert qualified_views (video, day, user)     -- repeat is harmless
      mark counted, add 1 to the display counter
```

Count played time, not position, or dragging the slider to the end makes a view. The counter for display is approximate. The stored views are the record, so if the fast counter is lost or drifts, recompute it from them. The same stream writes watch progress, keeping the newest report by event time.

**What fails next:** bots. Weigh views by account and device signals in the same stream, and allow counts to be corrected downwards later.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Upload drops | Progress pauses | Send only the missing parts |
| Encoder dies | Slightly later publish | The task is retried and overwrites |
| Workflow engine down | Videos stay processing | Events wait in Kafka, resume later |
| One CDN degrades | Stalls in some regions | Players switch to another CDN |
| Metadata database down | New plays fail, current ones continue | Promote a replica and fence the old one |
| Stream job lags | View counts freeze | Replay from Kafka, playback unaffected |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Short segments | Faster adaptation and start | More requests and slightly worse compression |
| Many renditions | Smooth play everywhere | Storage and encoding cost |
| H.264 first | Plays on nearly everything | More bandwidth than HEVC or AV1 |
| Signed URLs checked at the edge | No origin call per segment | Revocation waits for expiry |
| Asynchronous view counts | Playback never waits | Counts lag and need reconciling |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Upload through the API server" | Signed multipart upload straight to storage |
| "Store the video in the database" | Metadata in the database, bytes in object storage |
| "The server picks the quality" | The player picks from the manifest |
| "Queue the video to a transcoder" | Fan out by chunk and quality, with idempotent tasks |
| "Increment the view count in MySQL" | Stream beacons and aggregate |

**How deep to go:** with one to two years of experience, direct upload, asynchronous transcoding and CDN playback is strong. Senior candidates are expected to discuss chunked parallel encoding, origin protection and authorisation.

## 60-second recall

- **Two systems:** processing pipeline and delivery.
- **Upload:** multipart to object storage, then status plus outbox.
- **Encode:** keyframe-aligned chunks, parallel, idempotent, minimum set first.
- **Play:** manifest, segments, player adapts.
- **Cache:** segments long, manifests short, shield the origin.
- **Numbers:** 125 Tbps at peak, about 1 PB of new data a day.
- **Line to remember:** your servers never carry the video bytes.

:::depth Senior | Choosing codecs | Better compression costs more to encode, so spend it on popular videos.
H.264 plays almost everywhere. HEVC and AV1 give similar quality at noticeably lower bitrates, but take far more compute to encode and are not decoded by every device. HEVC also has awkward licensing.

Encode everything in H.264 first. When a video proves popular, queue an extra AV1 ladder for it. The bandwidth saved on millions of views pays for the encoding, while the long tail never earns it back.

The manifest lists both, and each player chooses what it can decode. You can also tune the bitrate ladder per title, since a cartoon needs fewer bits than a football match.
:::

:::depth Senior | Where 1 PB a day goes | Most video is rarely watched after the first weeks.
Keeping everything in the fastest tier for ever is the expensive default. At 1 PB a day you add about 365 PB a year, before replication.

- Keep popular segments in standard object storage.
- Move originals to an archive tier once encoding has succeeded. You need them again only to re-encode.
- For very old, unwatched videos, keep fewer renditions and recreate the rest on demand.

Restoring from an archive can take hours, so never put anything a viewer needs right away there. Drive the moves from real access data, not only age, because an old video can suddenly become popular again.
:::

:::depth Senior | Watch progress | A tiny write that happens extremely often.
The beacons already carry the position. Keep the latest position per user and video in a key-value store, written from the stream rather than on each heartbeat request.

Two devices can report out of order. Compare the client session and event time so that an old report does not move the position backwards, while still allowing someone to rewind on purpose.

Losing the last few seconds after a failure is acceptable here. Say so, and do not spend a transaction on it.
:::

:::depth Staff | When a CDN fails | Delivery needs a second path you have actually tested.
Use at least two CDNs and steer players between them. The manifest or the playback call can list fallback hosts, and the player switches after repeated segment errors.

Steer on real player measurements, such as start time and stall rate by region and network, not on the provider's status page.

A second CDN starts with a cold cache, so sending all traffic to it at once can flood the origin. Keep a steady share on each, protect storage with the shield and rate limits, and prefer lower qualities over errors during a failover.
:::

:::depth Staff | What live streaming changes | You can no longer wait to encode.
The source arrives continuously, so encoders work in real time and publish segments as they appear. The manifest keeps growing, which means very short cache lifetimes on it while segments stay immutable.

Delay is roughly the player's buffer in segments, so lower latency needs shorter or partial segments and leaves less room for network hiccups.

A failed encoder cannot retry later. Run redundant encoders on the same feed with aligned timestamps. Afterwards, the recorded segments can go through the normal pipeline for a better on-demand version.
:::
