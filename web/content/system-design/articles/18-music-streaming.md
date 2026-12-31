A music service looks like a file server with a search box. The interesting parts are that audio must start almost instantly without ever passing through your servers, and that every play is money owed to someone.

> **The answer in 30 seconds.** Encode each track once at a few bitrates, keep the files in object storage and serve byte ranges through a CDN with signed URLs. Keep the small catalog in a cached relational database. Guard shared playlists with a version number. Buffer play reports on the device, then deduplicate and qualify them away from the playback path.

## Functional requirements

1. Search the catalog and play tracks, with seek and gapless transitions.
2. Download tracks for offline listening.
3. Create and edit shared playlists.
4. Hand playback from one device to another.
5. Count plays, for history and royalties.

**Out of scope:** training recommendation models, designing DRM cryptography and the label upload pipeline.

**Ask before designing:** do royalties have to come out of this system, is offline listening required, and are live shows included or only recorded tracks?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Start time | First audio within 200 ms at p99 on a warm connection | Files at the CDN edge |
| Smoothness | Rebuffering under 0.1% | A deep client buffer and several bitrates |
| Scale | 50 million listening at once on a big night | App servers never touch audio |
| Search | Under 100 ms at p99 | A separate search index |
| Royalty accuracy | A play is paid at most once | Immutable events and a unique key |
| Royalty lag | Under 5 minutes | A streaming pipeline beside playback |

## Capacity estimates

Assume 200 million daily users playing 10 songs each, 100 million tracks, a blended 256 kbps, songs of about 160 seconds and four stored bitrates of 24, 96, 160 and 320 kbps.

| Estimate | Working | So what |
|---|---|---|
| Egress | 50 million × 256 kbps = 12.8 Tbps | The CDN is the product, likely more than one |
| Storage | 100 million × 5 MB × 600/256 = 1.17 PB | Cheap next to egress, so pre-encode |
| Play starts | 50 million ÷ 160 s = 310,000 per second | Peak, not the 23,000 daily average, sizes the pipeline |
| Catalog rows | 100 million × about 1 KB = 100 GB | One database with replicas and a cache, no sharding |

The sentence to say aloud: **no origin serves this, so the CDN does**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Track | Metadata and a time-to-byte index | Track id, relational truth with a cache |
| Audio file | One encoded file per bitrate | `{track_id}/{version}/{quality}` in object storage |
| Playlist entry | Track, sparse position, playlist version | `(playlist_id, position)` |
| Device session | Active device and a generation number | `user_id` in Redis, not durable |
| Play event | Event id, play key, milliseconds heard | `event_id` in a durable log |
| Royalty entry | One qualified play | Unique play key, the truth for money |

Each store is chosen by how it is read:

```
Relational (catalog, small, read heavy)
  tracks(id PK, album_id, title, duration_ms, territories)
  track_artists(track_id, artist_id)     index on (artist_id)
  seek_index(track_id, quality, offsets) PRIMARY KEY (track_id, quality)

Object storage (immutable)
  audio/{track_id}/{version}/{quality}.ogg

Cassandra (per user and per playlist, write heavy)
  library        PRIMARY KEY ((user_id), item_type, item_id)
  history        PRIMARY KEY ((user_id, day), played_at, play_key)
  playlist_rows  PRIMARY KEY ((playlist_id), position, entry_id)
                 version bigint STATIC

Ledger (relational, append only)
  royalty_entries(play_key UNIQUE, track_id, territory, ms_heard, played_at)
```

The **play key** is `(user, track, session, play start time)`. It is what stops one listen being paid twice. The history partition includes the day, so a heavy listener's partition cannot grow without limit.

## API design

```
GET  /v1/search?q=
GET  /v1/tracks/{id}       metadata, audio URLs, seek index
POST /v1/tracks/{id}/licence   offline, expires
PUT  /v1/me/active-device      {deviceId, generation}
GET  /v1/me/history
GET  {audioUrl}  Range: bytes=...     to the CDN
POST /v1/playlists/{id}/changes
     mutationId, anchorEntryId,
     expectedVersion
POST /v1/playback/reports
     eventId, playKey, msListened      202
```

A stale playlist change returns 409. A 202 means the report is stored, not that the play counts. Each report carries only the milliseconds heard since the last one, with its own `eventId`, so reports can be added up after duplicates are dropped.

## High-level design

### Whole files or packaged segments?

This choice decides what your storage, CDN and player look like.

| | Whole file per bitrate, read by byte range | Packaged segments (HLS or DASH) |
|---|---|---|
| Before launch | Encode only | Encode, segment and write manifests |
| Switching quality | Player needs a time-to-byte index per bitrate | Built into the manifest |
| Standard players and DRM | You write more of the player | Widely supported |
| Choose it for | Short files played by your own app | Live audio, video, third-party players |

**My advice:** whole files with range requests. A song is a few megabytes, you control the player, and there is nothing to package. Say that you would switch to segments for live shows or if you had to rely on platform DRM and players.

> CDN behaviour carries this whole design. Refresh it with [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery).

### Draw this

```board
group green Audio path: cdn shield
group purple Money path: queue counter ledger

player [0,0] white: Player | buffers 30 to 60 s | saves play reports
api [1,0] blue: API services | catalog, playlists | handoff, signed URLs
meta [2,0] green: Metadata databases | tracks and playlists
search [3,0] yellow: Search index
cdn [0,1] white: CDN | checks the signature | caches by byte range
queue [1,1] purple: Event queue | replicated log
counter [2,1] blue: Play counter | dedupe | 30 s and fraud checks
ledger [3,1] green: Royalty ledger | unique play key
shield [0,2] white: Shield | one origin read per miss
store [1,2] yellow: Object storage | one file per bitrate

player -> api
api -> meta
meta ..> search: CDC
player -> cdn: byte ranges
api -> queue: reports
queue ..> counter
counter -> ledger
cdn -> shield: miss
shield -> store
```

Build it up in this order:

1. **Play one song:** ask the API for a track, get a signed URL, read the file.
2. **Play it for millions:** put a CDN in front, with a shield tier so a miss reaches storage once.
3. **Let people organise:** catalog, search index and playlists behind the API.
4. **Get paid correctly:** play reports into a durable log, processed later.

### One play, end to end

1. The listener taps a song. The API checks the subscription and the territory rights.
2. It returns short-lived signed URLs for each bitrate, plus the seek index.
3. The player picks a bitrate from its recent download speed and asks the CDN for the first range.
4. The edge checks the signature. On a hit it answers, and on a miss it asks the shield, which reads object storage once.
5. Decoding starts on the first frames. The player keeps filling a buffer of 30 to 60 seconds.
6. Near the end it fetches the URL and first range of the next track.
7. As audio plays, the app records milliseconds heard in local storage and uploads reports.
8. The API writes each report to the event log. A stream job adds up the play, and once it passes 30 seconds the ledger records it under the play key.

## Deep dives

### How does a song start in under 200 ms?

**The obvious approach** is tap, call the API, download the file, play. A 5 MB file on a 10 Mbps link takes 4 seconds.

**Instead**, never wait for anything you do not need yet. Spend the 200 ms like this:

| Step | Rough budget | How you keep it |
|---|---|---|
| Get the URL | 0 to 50 ms | Already fetched for tracks visible on screen |
| First bytes from the edge | 20 to 50 ms | Warm connection, nearby point of presence |
| Enough audio to decode | 50 to 100 ms | Start on the first 16 KB, not the whole range |

At 256 kbps one second of audio is 32 KB, so a 5-second range is 160 KB. On a 2 Mbps link that takes over half a second to finish, while the first 16 KB arrive in about 64 ms. So the player **decodes while the range is still arriving**.

After that it keeps the buffer full and fetches the start of the next track before this one ends, which is what makes gapless playback possible.

**Seeking and switching quality** need one extra piece. The same second sits at a different byte in each bitrate, so the player looks the time up in the seek index. One offset per second for a 160-second song is about 640 bytes per bitrate, small enough to send with the track.

**What breaks:** the network drops from 2 Mbps to 100 kbps in a tunnel. The player steps down to 24 or 96 kbps for later ranges, and the 30 to 60 seconds already buffered hide the change.

### What exactly does the CDN cache, and who may fetch it?

**The obvious approach** is a signed URL per listener, cached like any URL. The signature differs for every listener, so every request is a miss and object storage takes the full 12.8 Tbps.

**Instead**, separate permission from identity of the content:

```
url = /audio/{trackId}/{version}/{quality}?expires=...&sig=HMAC(path, expires, secret)

at the edge:
  reject if expired or sig does not verify
  cache_key = path / block number                  # signature dropped
```

The **block number** matters too. If players ask for arbitrary ranges, the edge stores thousands of overlapping fragments. Have the player and edge align to fixed blocks, say 256 KB, so everyone listening to a song asks for the same objects.

**The trap:** a signed URL proves only that someone was allowed to get it. Anyone holding the link can use it until it expires, and you cannot take one back. Keep lifetimes to minutes, and let the player ask for a fresh URL mid-song when needed. A territory or subscription change then takes effect within one lifetime.

### What happens on a big release night?

Start with what a normal peak looks like. 50 million listeners each asking for a range every 5 seconds is 10 million requests a second at the edge. At a 95% hit ratio, 500,000 a second go past it.

**Do not size for the good day.** A new release is content nobody has cached yet, and a lost point of presence sends its users to a cold neighbour. Size the shields for a 10% miss, which is 1 million requests a second and about 1.28 Tbps.

- **Before:** push the first blocks of the expected hits to the edges ahead of the release time. A 12-track album at four bitrates is only about 150 MB, so warming it everywhere is cheap.
- **During:** the shield lets the first miss for a block fetch it and holds the rest, so a million listeners cause one origin read per block.
- **Metadata too:** the track and album rows are read by everyone at once. Cache them in Redis and in each API server for a few seconds, and let one request refill an expired key.
- **If it still hurts:** lower the bitrate for some listeners. A lower quality beats a stalled song.

**What fails next:** one CDN has a regional problem. The API chooses which CDN's host name goes into the URL, so you can shift new URLs to another provider, and the player retries a failed block on the second host. Its caches are cold, so the shield must be able to absorb that too.

### Why do shared playlists delete the wrong song?

Because edits sent by index go stale. You ask to delete item 2 while a friend inserts above it, and a different song disappears.

**The design** names things, not positions:

- "Insert after entry X" and "remove entry Y".
- Sparse positions (10, 20, 30), so an insert between 10 and 20 takes 15 and moves no rows.
- An `expectedVersion` on every change. On a mismatch the client gets 409, refetches and reapplies.

In Cassandra the whole playlist is one partition and the version is a static column in it, so one conditional batch checks the version and writes the rows together:

```
BEGIN BATCH
  UPDATE playlist_rows SET version = 42
   WHERE playlist_id = ? IF version = 41;
  INSERT INTO playlist_rows (playlist_id, position, entry_id, track_id)
   VALUES (?, 15, ?, ?);
APPLY BATCH;
```

A conditional write costs several round trips between replicas, so it suits a few edits per second per playlist, not hundreds. Rate limit a playlist that everyone is editing.

**Two edge cases.** The anchor entry may have been deleted, so define a fallback such as "insert at its old position". And a reply can be lost after the batch applied. Keep recent `mutationId` values in the same partition, or the retry adds the song twice. When positions run out between two neighbours, renumber the playlist in one versioned change.

> The same pattern is in [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state). Partition design is covered in [Sharding](/system-design/core-concepts/09-sharding-and-partitioning).

### How do you pay for each play once?

**The obvious approach** is to increment a counter when a song starts. A retry increments it twice, a crash loses it, a skip after 2 seconds counts, and nobody can audit the number.

**Instead**, record immutable events and derive money from them. A lost report underpays an artist and a repeated one overpays. You cannot stop repeats, so make them harmless.

```board
title: From a tap to money
phone [0,0] white: Player | event saved on device | retried until accepted
log [1,0] purple: Event log | 202 after replication
job [2,0] blue: Stream job | drops repeated eventId | sums time per play key
led [3,0] green: Ledger | UNIQUE play_key
raw [1,1] yellow: Raw event archive | kept for audit
check [2,1] red: Nightly reconcile | finds late and missed

phone -> log
log -> job
job -> led: 30 s
log ..> raw
raw ..> check
check !> led: add missing
```

1. The player writes each report to local storage with a fixed `eventId`, then uploads until accepted.
2. The API returns 202 only after the log has replicated the event.
3. The stream job drops repeated `eventId`s, then sums listening time per play key.
4. A play with 30 seconds or more that passes fraud checks goes to the ledger with `INSERT ... ON CONFLICT DO NOTHING` on the play key.

Retries and the durable log make sure a play arrives. **The unique constraint makes sure it is paid at most once.** The job's memory of seen ids is only an optimisation. As a planning figure, 2 billion ids a day × 7 days × 16 bytes is about 220 GB of state, and it expires.

**What fails next:** a phone offline for two weeks uploads old reports after that state is gone. The ledger key still blocks a double payment, but a sum built from partial state can fall short, so the nightly job recomputes from the archived raw events.

> See [Kafka Internals](/system-design/core-concepts/18-kafka-architecture-and-guarantees) and [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### What breaks, and what happens next?

| Failure | What the user hears | How you recover |
|---|---|---|
| CDN location fails | A brief retry, hidden by the buffer | Request the block from another host or location |
| Catalog primary dies | Playback continues | Serve reads from replicas and cache, then promote |
| Redis lost | Handoff forgets the active device | Devices register again, buffered audio keeps playing |
| Event log unavailable | Nothing | Reports wait on the device until accepted |
| Stream job falls behind | Counts and history lag | It catches up from the log, show the lag |
| Bad encode published | A broken track | Publish a new file version and point the catalog at it |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Whole files with byte ranges | Nothing to package, simple storage | A custom player and seek index |
| Encode every bitrate up front | Every response is cacheable | More storage |
| Version check on playlists | No silent wrong deletes | Conflicts to retry and extra round trips |
| Count plays asynchronously | Playback never waits for money | Counts that lag |
| Short-lived signed URLs | Access can be taken back soon | More URL requests, and a window until expiry |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The server streams the song to the client" | The CDN serves ranges, and app servers never touch audio |
| "We transcode to the right quality on request" | Encode once per bitrate, so every response is cacheable |
| "Increment a play counter in the database" | Keep immutable play events and derive counts from them |
| "Redis holds the listening session, so royalties use that" | Redis is for liveness, and money comes from the durable log |
| "Offline is just downloading the file" | Encrypt it and require a licence that expires |

**How deep to go:** with one to two years of experience, nail CDN delivery, the catalog split and a durable play pipeline. Senior candidates should bring up cache keys, playlist conflicts and double counting unprompted.

## 60-second recall

- **Delivery:** pre-encoded files, byte ranges, signed URLs, CDN with shields.
- **Fast start:** decode on first frames, buffer 30 to 60 seconds, prefetch the next track.
- **Cache key:** track, bitrate and block, never the signature.
- **Numbers:** 12.8 Tbps, 1.17 PB, 310K play starts a second at peak.
- **Playlists:** anchors, sparse positions, expected version, 409.
- **Plays:** device buffer, durable log, dedupe, 30 seconds, unique play key.
- **Line to remember:** the audio path and the money path never wait for each other.

:::depth Senior | Handing playback from phone to laptop | The play key has to travel with the music, or one listen becomes two.
Each device heartbeats into a session service. Redis records `device:{user_id}` as the active device and a generation number. A transfer is a compare-and-set that bumps the generation, done in one script, so two devices pressing play at once cannot both win.

Every command carries the generation the sender believes is current. A pause sent by the old phone with generation 6 is refused once the laptop holds generation 7.

The session id and play start time move with the handoff. The phone reports 20 seconds and the laptop reports 25, both under one play key, and the sum passes 30 once. Without that, you would either pay nothing for a 45-second listen split in two halves, or pay twice for a long one.

Be honest about enforcement. Only the active device gets new signed URLs, but a URL already issued works until it expires, and a modified client can ignore commands. Keep that lifetime short. If Redis loses the session, devices register again on their next heartbeat. Audio already buffered should not stop, because nothing about playing it depends on the session store.
:::

:::depth Senior | What offline mode really promises | A licence with an expiry date is the only way to take access back.
Download with resumable ranges, so a dropped connection continues instead of restarting. An album of 12 tracks at 320 kbps and 160 seconds each is about 77 MB, so resume matters on mobile.

Store each file encrypted and issue a licence bound to the device that expires, say after 30 days. Refreshing it re-checks the subscription and the territory rights. Deleting the licence key is enough to make the files useless without touching them.

So a cancelled user can keep listening offline until the licence runs out. That is a product choice, and you should state it as one. A shorter window is stricter but punishes people who are offline for good reasons. Also guard against a user setting the device clock back, by keeping the last trusted server time and refusing to play if the clock moves behind it.

Offline plays still produce reports. They queue on the device and arrive late, sometimes weeks late, so the royalty path must accept old events and assign them to the right settlement period.
:::

:::depth Staff | From stream counts to payments | Counting is continuous, but the money is only known when the month closes.
A common model is pro-rata. Pool the revenue for a territory and month, then split it by each rights holder's share of qualified plays. If the pool is 1,000,000 and a label has 2% of plays, it gets 20,000 before contract terms.

The alternative is user-centric, which splits each subscriber's fee across what that subscriber played. A listener who plays one niche artist sends their whole share there. It is easier to explain to artists and needs per-user aggregation, which is far more data to compute and audit.

Write daily counts per track and territory, and run the split monthly. Never edit a settled entry. When late events or fraud findings change a count, add an adjusting entry in the next period.

Fraud matters because the pool is shared. A bot farm looping one track takes money from everyone else, not only from you. Watch for accounts with round-the-clock play, identical orderings and many plays just past 30 seconds. Hold suspicious plays out of the run until reviewed, which is why raw events are kept.
:::

:::depth Staff | The long tail and ten times the load | Most tracks are rarely played, but every one must still start quickly.
Popularity is heavily skewed. A small share of tracks takes most plays and fits in edge caches. The rest miss at the edge and often at the shield, so their start time is set by object storage, which is why the first block is worth keeping in a larger, cheaper shield cache.

Move cold files to an infrequent-access class or an instant-retrieval archive class to cut storage cost. Never use an archive class with minutes or hours of restore time for anything playable, because the first listener would get an error.

At ten times the listeners, edge traffic is 128 Tbps and the same 10% miss means 12.8 Tbps behind it. The shields and the bandwidth bill break first. Bigger edge caches inside internet providers' networks, more CDN providers and better prediction of what to pre-place matter far more than any change to the API servers.

A more efficient codec is the other large lever. Cutting the blended bitrate by a quarter removes 3.2 Tbps at today's peak, but only for devices that can decode it, so you keep both sets of files for years.
:::

:::depth Senior | History and recommendations without slowing playback | Both are read from precomputed tables, never calculated while the user waits.
The same event log that feeds royalties also feeds listening history. A separate consumer writes `history` rows keyed by `(user_id, day)` with the play key as part of the primary key, so a redelivered event overwrites the same row and nothing is duplicated. "Recently played" reads today's partition and walks back a day at a time until it has enough.

Recommendations are computed offline from that history, for example nightly, and written as a ready list per user into Redis with an expiry a little longer than the batch interval. The app reads one key.

Plan for the list being missing. If Redis loses it, or the batch is late, serve yesterday's list, then a popularity list for the user's territory. Nobody notices a slightly old mix, while a spinner on the home screen is noticed at once.

The point to make in an interview is isolation. History and recommendation consumers have their own consumer groups, so a slow or broken one never delays the royalty job, and neither of them sits on the path that starts a song.
:::
