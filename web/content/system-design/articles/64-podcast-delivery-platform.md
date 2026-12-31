Podcasting is unusual: much of your audience listens in apps you did not write. Those apps poll an RSS file and download an audio file, so your most important API is a document from the early web, and you cannot upgrade its clients.

> **The answer in 30 seconds.** Creators upload to object storage, workers normalise and encode, and only a fully processed episode is published. Publishing regenerates a static RSS feed. Audio and feeds are served from a CDN. Listening progress has its own write path, and download numbers come from delivery logs, cleaned before anyone is billed.

## Functional requirements

1. Upload and schedule episodes.
2. Publish an RSS feed for each show.
3. Stream and download audio.
4. Follow shows and sync listening progress across devices.
5. Report downloads to creators and advertisers.

**Out of scope:** recommendations and payments. Music has different rights and playback needs, covered in [music streaming](/system-design/problems/18-music-streaming).

**Ask before designing:** must third-party podcast apps work, are ads inserted per listener, and what are download numbers used for?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Start time | Playback within 2 seconds | Audio on a CDN with range requests |
| Processing time | Published within 10 minutes of upload | An asynchronous worker pipeline |
| Availability | Playback and feeds 99.99% | Static files that survive a database outage |
| Compatibility | Any podcast app can subscribe | Standard RSS and plain MP3 |
| Count accuracy | Within about 1% of the true filtered count | Logs as the source, replayable processing |
| Scale | 30 million daily listeners | Edge delivery for almost all reads |

## Capacity estimates

Assume 5 million shows, 100,000 new episodes a day of about 50 MB each, 100 million downloads a day and 5 million people listening at once at peak.

| Estimate | Working | So what |
|---|---|---|
| Downloads | 100M a day × 50 MB = 5 PB, about 460 Gbps average | This is a CDN problem |
| Streams | 5M listeners at once × 128 kbps = 640 Gbps at peak | Also a CDN problem |
| Feed polls | 5M shows × 10 aggregators every 15 min = 55,000/s | Static feeds that answer "not modified" |
| Feed bytes | 55,000/s × assumed 200 KB = 88 Gbps if every poll got the whole file | Conditional requests matter |
| Processing | 100,000 episodes a day, about 1 a second, at an assumed 3 CPU-minutes each = 210 cores | A modest worker fleet |
| New storage | 100,000 × 50 MB = 5 TB of MP3 a day | Originals and extra formats add to it |
| Progress writes | 5M listeners every 30 s = 170,000/s | Buffer and collapse before the database |

Say this aloud: **feeds are polled 55,000 times a second before anyone presses play.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Show | Owner, permanent feed URL | Show ID |
| Episode (truth) | Permanent GUID, state, audio files, chapters | `(show_id, publish_at)` |
| Subscription | Who follows which show | By user, and by show |
| Progress | Position and the time it was recorded | `(user_id, episode_id)` |
| Download plan | The pinned list of audio pieces | Download ID |
| Delivery log | Each request the CDN served | Show, episode and time |

```
shows     (show_id PK, owner_id, feed_url UNIQUE, revision)
episodes  (episode_id PK, show_id, guid, state, publish_at,
           audio_keys, bytes, duration_s, chapters)
          UNIQUE (show_id, guid)
          INDEX (show_id, publish_at DESC)
          INDEX (publish_at) WHERE state = 'scheduled'
follows   (user_id, show_id)   PK, plus INDEX (show_id)
progress  (user_id, episode_id, position_s, recorded_at)   PK (user, episode)
outbox    (id, episode_id, event, published_at)
```

`state` moves `draft → processing → scheduled → published`, or to `failed`. PostgreSQL is the truth. Feeds, caches and counts are all derived.

## API design

```
GET  /feeds/{showId}.xml        ETag, Last-Modified, 304
GET  /d/{episodeId}.mp3         redirect to CDN, supports Range
PUT  /v1/me/progress/{episodeId}   { positionSec, recordedAt }
POST /v1/episodes  { showId, publishAt } -> { episodeId, uploadUrl }
PUT  /v1/me/follows/{showId}
GET  /v1/shows/{showId}/stats   downloads, provisional or final
```

## High-level design

### One file per episode, or one per listener?

Advertising forces this choice, and it shapes delivery, caching and counting.

| | Static file, ads baked in | Ads stitched per listener |
|---|---|---|
| CDN caching | The whole file | The pieces, not the result |
| Ads in old episodes | Frozen forever | Replaceable |
| Targeting | None | By region, time, device |
| Resumed downloads | Trivial | Must get identical bytes |
| Choose it for | A first version, ad-free shows | Ad revenue |

**My advice:** start with static files, but make the URL in the feed point at your own download endpoint, which redirects to the CDN. You can then add stitching later without changing a single feed.

### Draw this

```board
group green Publish path: orig workers catalog
group blue Delivery: audio rss cdn
group purple Counting: logs stats

creator [0,0] white: Creator | schedules episodes
orig [1,0] yellow: Originals | object storage
workers [2,0] blue: Audio workers | loudness, encode | chapters, waveform
catalog [3,0] green: Catalog database | publish state, GUIDs | outbox on publish
redirect [1,1] white: Download endpoint | pins the ad plan | redirects to CDN
audio [2,1] yellow: Audio files | MP3, AAC, Opus
rss [3,1] yellow: RSS files | static XML | rebuilt on publish
progress [0,2] yellow: Progress store | cache + database | newest time wins
apps [1,2] white: Apps and aggregators | poll feeds | fetch byte ranges
cdn [2,2] white: CDN | ETag and 304 | byte ranges
logs [2,3] purple: Log pipeline | drop bots | dedupe per 24 h
stats [3,3] blue: Analytics | provisional, then final

creator -> orig: PUT
orig -> workers
workers -> catalog: done
workers -> audio
catalog -> rss: publish
apps -> redirect: get
apps -> progress: save
apps -> cdn: GET
cdn -> audio
cdn -> rss
cdn ..> logs
logs -> stats
```

Build it up:

1. **Upload, process, publish:** files in storage, episodes in a catalog.
2. **Feeds:** generate static RSS and put a CDN in front.
3. **Your own apps:** follows and progress sync.
4. **Money:** counting from logs, then ad stitching.

### One episode, end to end

1. The creator creates an episode with a release time and uploads the audio straight to storage.
2. A job probes the file, normalises loudness, encodes the formats and builds chapters.
3. The catalog marks it `scheduled`. Nothing public mentions it yet.
4. At release time one update flips it to `published` and writes an outbox row.
5. The feed is rebuilt, the CDN copy purged and followers notified.
6. An aggregator polls, gets the new feed and lists the episode.
7. A listener's app asks your download URL, is redirected to the CDN and fetches byte ranges.
8. The CDN's logs flow into the counting pipeline.

## Deep dives

### Why is the RSS feed the hard API?

**The obvious approach** builds the XML from database queries on each request. That is 55,000 queries a second for content that changes a few times a week, and a database outage takes down every subscription.

**Instead**, generate each feed when something changes, store it as a file and serve it from the CDN.

```
GET /feeds/42.xml
If-None-Match: "a1f3"        ->  304 Not Modified, no body
```

- **Never change an episode's GUID.** Apps use it to recognise episodes. Change it, say during a migration, and listeners get every old episode again as new.
- **Derive the ETag from the content,** so a rebuild that changes nothing keeps it and polls stay cheap.
- **Keep the edge lifetime short,** around 15 minutes, and purge on publish. Aggregators still poll on their own schedule, so never promise instant delivery.
- **Validate the XML** before replacing a feed. One bad character in a show note can break the whole show. Keep the last good file if the new one fails.

**The trap:** two edits arrive close together and the slower, older build overwrites the newer file. Read the show's `revision` with the data, and replace the feed only if your revision is higher, using a conditional write. See [caching](/system-design/core-concepts/12-caching-patterns-and-invalidation).

**What fails next:** a show with thousands of episodes has a feed of several megabytes. Compress it, trim long show notes on old items, and let the creator cap how many episodes are listed.

### How does an upload become a published episode?

**The obvious approach** processes during the upload request and publishes when the bytes arrive. A two-hour file times out, and listeners can fetch half-processed audio.

**Instead**, the upload goes straight to object storage, as in [large payload lifecycle](/system-design/playbooks/large-payload-lifecycle). A queued job then:

1. Probes the file and rejects what it cannot use.
2. Normalises loudness (around -16 LUFS is the usual podcast target).
3. Encodes MP3 for everyone, and AAC or Opus for your own apps.
4. Builds chapters, a waveform and optionally a transcript.

Publishing is one conditional state change, so a retried scheduler cannot publish twice:

```sql
UPDATE episodes SET state = 'published'
 WHERE episode_id = :id AND state = 'scheduled' AND publish_at <= now();
```

```board
title: Episode states
draft [0,0] white: DRAFT | no audio yet
proc [1.5,0] blue: PROCESSING | encode, chapters
sched [3,0] yellow: SCHEDULED | ready, hidden
fail [1.5,1] red: FAILED | creator told
pub [3,1] green: PUBLISHED | feed rebuilt

draft -> proc: uploaded
proc -> sched: encoded
sched -> pub: due
proc !> fail: bad file
```

The outbox row is written in the same transaction, so the feed rebuild and notifications cannot be silently skipped. See [ordered facts and derived views](/system-design/playbooks/ordered-facts-and-derived-views).

Key processing jobs by episode ID. Keying the queue by show makes one creator's bulk import process one file at a time.

**What fails next:** the job fails at 7:55 for an 8:00 release. Process at upload, not at release, so the creator hears about a bad file hours early.

### How do you stitch ads without breaking downloads?

In your own app you can hand the player a playlist (HLS) that mixes content and ad segments. Third-party podcast apps expect **one audio file**.

**The obvious approach** builds a fresh file per request. Apps fetch a file in several range requests, so each request can pick different ads. The second half no longer lines up with the first, and the audio is corrupt.

**Instead**, decide once and save the plan:

```
plan d81 = [ intro.mp3  480,000 B ]
           [ ad_17.mp3  640,000 B ]
           [ part2.mp3  52,000,000 B ]

Range: bytes=900000-  ->  ad_17 from byte 420,000, then part2
```

The redirected URL carries the download ID. Any server can answer any range from the plan by adding up piece lengths, without storing a stitched file, and the pieces stay cached. The pieces must be encoded with identical MP3 settings, with per-file headers removed, or the join clicks or reports the wrong length.

An app may also restart from the feed URL to resume. So remember the decision by episode, IP address and user agent for a day, and give each stitched version its own `ETag`. A client that sends `If-Range` then starts over instead of splicing two versions.

**What fails next:** the ad server is slow. After a short deadline, choose "no ads" and save that decision too. Advertising must never stop the episode.

### How do you count a download?

**The obvious approach** counts GET requests. One listener creates many: ranges, retries, probes, automatic pre-downloads and bots. Counting requests inflates the number advertisers pay for.

**Instead**, use CDN logs as the source, because other apps never send you events:

1. Drop known bots and data-centre addresses.
2. Group requests by episode, IP address and user agent within 24 hours.
3. Take the **union** of the byte ranges served, so a retried range counts once.
4. Count the group only if it covers about a minute of audio, close to 1 MB at 128 kbps.

This follows the industry (IAB) approach, and it is still an estimate, since many people can share an address.

Process logs as a stream that is safe to replay: record each counted download under a unique key of episode, listener hash and window. A replay then inserts nothing new. Late logs revise recent totals, so mark them provisional. See [event time and aggregation](/system-design/playbooks/event-time-and-aggregation).

**What fails next:** logs from one CDN region arrive hours late, or never. Track log volume per edge, and do not close a billing day with a gap in it.

### How do you sync progress?

**The obvious approach** writes every update straight to the database, and lets the last write win. It is 170,000 writes a second, and a phone that was offline for a day uploads an old position last.

**Instead**, the client saves locally, sends every 30 seconds and on pause, and catches up after being offline. Each update carries the time the position was **recorded**:

```sql
INSERT INTO progress (...) VALUES (...)
ON CONFLICT (user_id, episode_id) DO UPDATE
   SET position_s = excluded.position_s, recorded_at = excluded.recorded_at
 WHERE excluded.recorded_at > progress.recorded_at;
```

Cap timestamps that claim to be in the future. Do not use "furthest position wins", because people rewind.

Apply the same rule in Redis, serve reads from it, and flush changed entries to the database every few minutes. Flushing every 5 minutes turns 170,000 writes a second into at most about 17,000, in batches.

**What fails next:** a Redis node dies and loses unflushed positions. Listeners resume a few minutes back, and the next update from the device repairs it.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Catalog database down | Feeds and audio still work, no publishing | Fail over, static files carry on |
| Processing worker crashes | Publish is delayed | Job is redelivered, outputs overwritten under the same keys |
| Feed builder fails | Old feed for longer | Retry from the outbox, keep the last good file |
| CDN outage | Playback fails | Switch providers at the download endpoint |
| Ad decision service down | No ads | Save the ad-free plan |
| Log pipeline lags | Stats are late | Replay from stored logs |
| Progress cache lost | Resume is slightly behind | Reload from the database and the devices |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Static feed files | Cheap polling that survives a database outage | New episodes appear after a delay |
| Your own redirect URL | Add stitching or a second CDN later | One more request per download |
| Stitched ads | Fresh, targeted ads in old episodes | Whole-file caching, plus state to pin |
| Counting from CDN logs | Works for apps you did not write | Numbers are late and estimated |
| Periodic progress flush | A bounded write load | A cache loss can cost a few minutes |
| Extra AAC and Opus formats | Fewer bytes to your own apps | More storage and processing |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Clients call our API for new episodes" | Most apps poll RSS, so design the feed |
| "Use HLS for everything" | Open podcast apps want a plain file with range support |
| "Count every GET" | Filter, require minimum bytes, deduplicate |
| "Insert ads on each request" | Pin the decision for the whole download |
| "Progress lives in Redis" | Redis is the cache, and history needs a database |
| "The last write wins" | The newest recorded time wins |

**How deep to go:** with one to two years of experience, a clean processing pipeline, static feeds and CDN delivery are a strong answer. Senior candidates are expected to handle download counting and ad stitching.

## 60-second recall

- **Shape:** upload, process, publish, static RSS, CDN.
- **Feeds:** stable GUIDs, conditional requests, short edge lifetime.
- **Audio:** range requests, MP3 for compatibility.
- **Ads:** stitched, with the plan pinned per download.
- **Counts:** from logs, filtered and deduplicated.
- **Progress:** newest recorded time wins, cached then flushed.
- **Numbers:** about 460 Gbps of downloads on average, 55,000 feed polls a second.

:::depth Senior | Private and paid feeds | An RSS app cannot log in, so the URL is the credential.
Give each subscriber a unique feed URL containing a secret token. The feed lists audio URLs that carry the same identity, and your download endpoint checks the subscription before redirecting to a short-lived signed CDN URL.

The signed URL must live long enough for a large download on a slow link, including resumes, so hours rather than seconds. A resume after expiry goes back to your endpoint and gets a fresh one.

This gives up feed caching across users. A paid show with 100,000 subscribers would have 100,000 feeds. Store one shared body and fill in the token at the edge, rather than building and storing each one.

Tokens leak when people share links or when a directory indexes one. Ask directories not to list these feeds, watch for one token used from many places, and let users rotate it. Cancelling stops new downloads. Apps may keep files already on the device, so promise nothing about those.
:::

:::depth Senior | Trimming silence without moving chapters | Editing the audio shifts every timestamp after the cut.
Chapters, ad break positions and saved progress are all offsets into the file. If the server removes long pauses, each one moves. A chapter at 20:00 might now be at 18:40, and a resumed listener lands in the wrong place.

Prefer storing the silent ranges as metadata, a list of start and end times, and letting your own player skip them. Detect them by measuring volume in short windows and marking stretches that stay near the noise floor for more than about half a second.

The file and its offsets stay fixed, the listener can switch the feature off, and you can improve detection later without re-encoding. The cost is that you save no bandwidth, and third-party apps do not use your list.

If you do trim on the server, do it once before publication and compute chapters and ad breaks from the trimmed file, never afterwards. Changing audio that is already published also breaks resumed downloads.
:::

:::depth Senior | A multi-CDN plan for release morning | A hit show releasing an episode is a synchronised stampede.
Auto-downloading apps fetch a big new episode within minutes. If 5 million apps fetch 50 MB over 10 minutes, that is about 3.3 Tbps, several times your daily average.

Warm the CDN before you flip the episode to published, using a URL that cannot be guessed, and use an origin shield so the edges do not all hit storage. Spread notifications to followers over a few minutes to flatten the peak.

With two providers, the download endpoint picks one per request by region and health, which is another reason to own that URL. Keep file paths identical on both. Make sure both handle range requests and ETags the same way, or a resumed download that switches provider fails or splices two versions.

Keep a download on the provider it started with when you can. Send both providers' logs to the same counting pipeline, or your numbers will change whenever you move traffic.
:::

:::depth Staff | Making analytics defensible | Someone is paid from this number, so you must be able to explain it.
Keep raw delivery logs for a fixed period, version the filtering rules, and make every report traceable to a rule version. A rule change then produces a recomputation, not a mystery jump in last month's figures. Recompute into a new column and switch over, so you can show the difference.

The "within 1%" target is about processing your own logs correctly: nothing lost, nothing counted twice. It cannot mean 1% of real humans, because shared addresses and pre-downloads that nobody plays are invisible to a server. Say that plainly to advertisers.

IP addresses and user agents are personal data. Hash them with a rotating secret after grouping, set a retention limit, and support deletion.

Separate provisional dashboard numbers from the closed figures used for billing, with a clear cut-off for late logs and an explicit adjustment afterwards. Never edit a closed figure in place. Post a correction beside it, so both the creator and the advertiser can see what changed and why.
:::
