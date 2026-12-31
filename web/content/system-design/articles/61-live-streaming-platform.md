You cannot transcode tonight and publish tomorrow. Video has to reach millions of screens a few seconds after it happens, while the chat beside it moves even faster. Two very different systems share one page.

> **The answer in 30 seconds.** The streamer pushes RTMP or SRT to a nearby ingest server. Transcoders make a few qualities, a packager cuts them into very short HTTP chunks (Low-Latency HLS), and CDNs deliver them. Chat is a separate path: WebSocket gateways and a log partitioned by channel, with batching and sampling for huge rooms.

## Functional requirements

1. Accept a live broadcast from a streamer.
2. Play it in adaptive quality.
3. Run a chat for each channel.
4. Show who is live, with viewer counts.
5. Record streams for rewind, later viewing and clips.

**Out of scope:** payments, subscriptions and recommendations.

**Ask before designing:** how many seconds of delay are acceptable, how big is the biggest chat room, and are all streams recorded?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Glass-to-glass delay | 2 to 5 seconds | Low-latency HTTP delivery |
| Start time | First frame within 1.5 seconds | Short parts served from the edge |
| Chat latency | Under 200 ms for 95% of messages | A path separate from video |
| Smoothness | Rebuffering under 0.5% of watch time | Adaptive quality and a small buffer |
| Scale | 100,000 live channels, 50M viewers | CDNs for video, fan-out trees for chat |
| Availability | 99.99% for video | Standbys and more than one CDN |

## Capacity estimates

Take 4 Mbps average playback and 6 Mbps per incoming stream.

| Estimate | Working | So what |
|---|---|---|
| Ingest | 100,000 × 6 Mbps = 600 Gbps | Manageable with regional ingest |
| Egress | 50M × 4 Mbps = 200 Tbps | CDN capacity, probably several. It dominates the bill |
| Edge requests | 50M viewers × (playlist + 1 s part) = 100M a second | 200 ms parts make it five times that |
| Transcoding | Assume 8 ladders per hardware encoder: 100,000 channels = 12,500 cards | A ladder for the top 10% needs 1,250 |
| Archive | 1.2M stream-hours a day × 2.7 GB = 3 PB a day | Record only some channels, and expire them |
| Biggest room | 500 messages a second × 500,000 viewers = 250M deliveries a second | You cannot send everything |

The archive figure assumes average concurrency is half the peak and counts the source quality alone. Say this aloud: **egress dominates, so the latency choice is really a cost choice.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Channel | Owner, hashed stream key, current session number | Channel ID |
| Live session (truth) | Session number, status, renditions | Channel ID |
| Segment and part | Encoded video bytes | Channel, session, rendition, sequence |
| Chat message | Text, sender, `clientMsgId` | Log partition by channel ID |
| Recording or clip | A playlist of segments | Recording ID |
| Viewer count | An approximate number | Channel ID, in Redis |

```
PostgreSQL
  channels      (channel_id PK, owner_id, key_hash UNIQUE, session_no)
  live_sessions (channel_id, session_no, status, ingest_node, started_at)
                PRIMARY KEY (channel_id, session_no)
                UNIQUE (channel_id) WHERE status = 'live'
  clips         (clip_id PK, channel_id, creator_id, request_key, segments)
                UNIQUE (creator_id, request_key)

Object storage
  live/{channelId}/{sessionNo}/{rendition}/{seq}.{part}.m4s

Redis (derived)
  live:{category}              sorted set, channel -> viewers
  viewers:{channelId}:{window} HyperLogLog of playback sessions
  bans:{channelId}             set of user ids
  rate:{channelId}:{userId}    chat token bucket
```

## API design

```
rtmp://ingest/live/{streamKey}              (rtmps or SRT where possible)
GET  /v1/channels/{id}/playback             -> signed manifest URL
WS   /v1/channels/{id}/chat                 send {clientMsgId, text}
POST /v1/channels/{id}/clips                {programTime, duration}
GET  /v1/channels?live=true&category=       -> channels + viewer counts
POST /v1/channels/{id}/heartbeat            every 30 s
```

The `clientMsgId` lets a reconnecting client resend a message without it showing twice. A clip request names the moment the viewer **saw**, taken from the timestamps in the playlist, because every viewer is a few seconds behind the streamer.

## High-level design

### How low must the latency be?

This single answer picks the delivery protocol, and the protocol picks your costs.

| | Standard HLS or DASH | Low-Latency HLS | WebRTC |
|---|---|---|---|
| Delay, roughly | 10 to 30 s | 2 to 5 s | Under 1 s |
| Delivery | Any CDN | CDN with blocking request support | Media servers holding state per viewer |
| Cost at millions | Lowest | Moderate | High |
| Choose it for | Sports replays, webinars without chat | Live creators with chat | Calls, auctions, co-hosting |

**My advice:** Low-Latency HLS. A few seconds is fine for a streamer reading chat, and you keep CDN economics. Offer WebRTC only for the small group who talk on stream.

> Refresh [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery) if segments and origins are new to you.

### Draw this

```board
group green Video in: ingest transcode pack
group blue Video out: cdn shield origin
group purple Chat path: gateway log

streamer [0,0] white: Streamer | keyframe every 2 s
ingest [1,0] blue: Ingest server | checks stream key | stamps a session number
transcode [2,0] blue: Transcoder | full ladder if popular | else repackage only
pack [3,0] blue: Packager | short parts | rejects old sessions
viewers [0,1] white: Viewers | hold about 3 parts | heartbeat every 30 s
cdn [1,1] white: CDN | collapses requests | absorbs 200 Tbps
shield [2,1] white: Origin shield | one fetch per part
origin [3,1] yellow: Segment storage | live window | recordings and clips
counts [0,2] yellow: Viewer counts | Redis, approximate | from heartbeats
gateway [1,2] white: Chat gateway | bans, rate limits | batch and sample
log [2,2] purple: Chat log | partitioned by channel | one order per room

streamer -> ingest: RTMP
ingest -> transcode
transcode -> pack
pack -> origin: parts
viewers -> cdn: HLS
cdn -> shield: miss
shield -> origin
viewers -> gateway: WebSocket
viewers ..> counts
gateway -> log
log ..> gateway
```

Build the video path first, then add chat beside it. They share a channel ID and nothing else, so a chat meltdown must never stall video.

### One stream, end to end

1. The streamer's software connects to the nearest ingest server with the stream key.
2. Ingest checks the key hash, raises the channel's session number and marks the session live.
3. The transcoder produces the qualities, all with keyframes at the same instants.
4. The packager writes each part to storage as it completes and updates the playlist.
5. A viewer asks the playback API for a signed URL and fetches the playlist from a CDN.
6. The player requests the next part before it exists, and receives it the moment it is written.
7. Chat messages travel by WebSocket into the log, then out to every gateway with viewers in that room.
8. When the stream ends, the playlist is closed and becomes the recording.

## Deep dives

### Where do the seconds go?

**The obvious approach** is ordinary HLS: 6 second segments, and a player that buffers three of them before starting. That is 18 seconds before you count anything else.

**Instead**, Low-Latency HLS publishes each segment in small **parts** before the segment is finished, and lets the player wait for the next one:

```board
title: Waiting for the next part
player [0,0] white: Player | asks for part 57.2 | before it exists
edge [1,0] blue: CDN edge | holds all waiters | one upstream call
shield [2,0] blue: Origin shield | collapses edges
pack [3,0] blue: Packager | answers when the | part is written

player -> edge
edge -> shield
shield -> pack
pack ..> player
```

The request names the segment and part it wants, so each hop can hold it until that version exists. When the packager writes the part, the one answer fans back out to everyone waiting. The playlist also hints at the next part's address, so the player can ask early.

A budget with 500 ms parts, as targets to measure:

| Step | Time |
|---|---|
| Encoder and upload | 0.5 s |
| Transcode | 0.3 s |
| Wait for the part to complete | 0.5 s |
| CDN and network | 0.3 s |
| Player holds about 3 parts | 1.5 s |
| Total | About 3 s |

Part length sets the floor, and also the request rate. At 1 second parts the same budget is about 5 seconds with 100M requests a second. At 500 ms it is about 3 seconds with 200M.

**What fails next:** a viewer on a bad network cannot keep a 1.5 second buffer full and stalls repeatedly. Let the player fall back to a longer delay, or a lower quality, for that viewer alone.

### How does the origin survive a popular channel?

**The obvious approach** puts a CDN in front and assumes a high hit rate. But every viewer of a live stream asks for the same part at the same moment, **before any cache has it**. A channel with 500,000 viewers would send a wall of misses every half second.

**Instead**, collapse twice. Each edge server sends one request upstream and queues the rest behind it. An origin shield does the same for all the edges. The origin then serves a handful of fetches per part, whatever the audience.

Set cache lifetimes by type. Parts and segments have unique names and never change, so cache them long. Playlists change constantly, but a URL that names the part it wants is stable once answered, so it can be cached briefly.

A 2 hour rewind is 3,600 segments of 2 seconds. Sending that whole playlist every second would cost more than the video. Use playlist delta updates, which skip the old entries, or serve the rewind playlist only to viewers who scroll back.

**What fails next:** one CDN degrades. Choose the CDN per session, and have players report errors so you can move new and existing viewers.

### Do you transcode every stream?

**The obvious approach** gives every channel a full ladder. Live encoding cannot wait for off-peak hours, so by the estimate above that means about 12,500 hardware encoders, mostly serving channels with a handful of viewers.

**Instead:**

- **Popular or partnered channels:** a full ladder (1080p, 720p, 480p, audio only), usually on hardware encoders.
- **Everyone else:** repackage the source without re-encoding. Viewers get one quality.
- **A small channel gets busy:** add the ladder while it runs.

Adding a ladder mid-stream must be invisible. Start the transcoder, wait until its renditions are aligned on a keyframe, then add them to the master playlist. Players pick them up on reload.

Ask streamers for a keyframe every 2 seconds. Every rendition must cut at the same instants, or quality switching stutters. A repackaged source with a 10 second keyframe interval cannot make short segments at all.

**The trap:** a transcoder that runs slightly slower than real time never catches up. Alert on output lag, and drop a rung before the delay grows.

### What if an ingest server dies mid-stream?

**The obvious approach** lets the streaming software reconnect to another server and carry on. That works when the old server is dead.

**It breaks** when the old one was only cut off or paused. Now two servers publish the same channel, their sequence numbers collide, and viewers see the picture jump between two copies.

**Instead**, give every connection a session number from the database:

```sql
BEGIN;
UPDATE channels SET session_no = session_no + 1
 WHERE channel_id = :c RETURNING session_no;          -- :n
UPDATE live_sessions SET status = 'ended'
 WHERE channel_id = :c AND status = 'live';          -- or the insert fails
INSERT INTO live_sessions (channel_id, session_no, status, ingest_node, started_at)
VALUES (:c, :n, 'live', :node, now());
COMMIT;
```

Parts are written under that number, and the packager refuses to add parts from a lower session to the playlist. If two packagers can write one playlist, that write must be conditional too, so the lower number loses in storage. The old server can upload all it likes, and nobody sees it. This is [fencing](/system-design/playbooks/control-plane-and-fencing).

The new session continues the playlist's sequence numbers and marks a discontinuity, so players reset their decoders cleanly. Reconnecting typically takes a few seconds, and a 1.5 second buffer cannot hide that. Promise a short stall, not zero interruption.

A warm standby transcoder shortens the gap when a transcoder dies, but costs double, so keep it for the biggest channels.

**What fails next:** the streamer's own connection is the weak link. After, say, 30 seconds with no data, end the session and close the recording.

### How does chat survive a huge channel?

**The obvious approach** has each gateway forward every message to every viewer. In a room of 500,000 at 500 messages a second, that is 250 million deliveries a second, for text nobody can read.

**Instead**, separate accepting from delivering. A gateway checks bans and a per-user token bucket, then appends the message to a [log](/system-design/core-concepts/18-kafka-architecture-and-guarantees) keyed by channel, which gives the room one order. A fan-out worker owns that partition and:

1. Collects messages for 100 ms.
2. **Samples** ordinary ones down to about 20 a second.
3. Never samples moderator or streamer messages, deletions or bans.
4. Sends **one copy** of the batch to each gateway with viewers in the room.

The gateway writes it to its own sockets. With sampling, the same room needs 10 million message deliveries a second, sent as 5 million batched frames. The sender's client shows its own message immediately, whether or not it survives sampling.

Retrying a send can append the message twice. Clients drop a `clientMsgId` they have already shown.

**What fails next:** a gateway dies and its viewers reconnect. Add a random delay, and have each rejoin by fetching a short filtered history, then the live flow.

> Details in [Real-Time Updates](/system-design/playbooks/live-state-delivery), and the chat problem on its own in [live comments](/system-design/problems/36-live-comments-system).

### How do recordings, clips and viewer counts work?

**Do not encode twice.** The packager's segments are already in object storage, so a recording is a playlist that lists them, and rewind is a longer live playlist. A clip copies the chosen segments and writes its own playlist, so it outlives the recording. Cuts fall on segment boundaries, and a finer cut needs re-encoding the two end segments.

**The obvious way to count viewers** increments on join and decrements on leave. Every crashed app or gateway loses a "leave", so the number climbs forever.

**Instead**, players send a heartbeat every 30 seconds, about 1.7M a second in total. For each channel and time window, add the playback session ID to a HyperLogLog in [Redis](/system-design/core-concepts/13-redis-patterns-for-interview-systems). It uses at most about 12 KB with under 1% typical error, and counting a session twice changes nothing. Publish the last complete window.

### What breaks, and what happens next?

| Failure | What the viewer sees | How you recover |
|---|---|---|
| Ingest server dies | A stall of a few seconds | Reconnect, new session number, discontinuity |
| Transcoder dies | A stall, or one quality for a while | Standby or restart, source rendition keeps playing |
| CDN degrades | Rebuffering in a region | Move sessions to another CDN |
| Origin storage errors | Playlist stops advancing | Retry writes, write live parts to a second region |
| Chat log or worker down | Chat freezes, video plays on | Fail over the partition, resume from the offset |
| Gateway dies | Chat reconnects | Random delay, fetch recent history |
| Count pipeline lags | Stale viewer numbers | Show the last value, never block playback |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Low-Latency HLS | CDN delivery at a few seconds of delay | More requests than standard HLS |
| Shorter parts | Lower delay | Higher request rate and less buffer safety |
| Ladders only for popular channels | Far less encoding hardware | Small channels offer one quality |
| Warm standby transcoder | A shorter stall | Double cost for those streams |
| Chat on its own path | A chat meltdown never stalls video | Chat and picture are not exactly in step |
| Sampled chat | Fan-out stays bounded | Viewers miss some messages |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Use WebSockets to send the video" | HTTP chunks cache at the edge, which is how 200 Tbps is affordable |
| "Add a CDN" and move on | Talk about request rate, request collapsing and the origin shield |
| "Transcode every stream into five qualities" | Spend encoder capacity where the viewers are |
| "Failover is seamless" | A short stall, a discontinuity, and a session number |
| "Broadcast every chat message to everyone" | One copy per gateway, batched and sampled |
| "Count viewers with INCR and DECR" | Count heartbeats in a window, and call it approximate |

**How deep to go:** with one to two years of experience, a clear video pipeline plus a separate chat path is a strong answer. Senior candidates are expected to justify the latency choice with cost.

## 60-second recall

- **Video:** RTMP or SRT in, transcode, package into parts, CDN out.
- **Latency:** about 3 seconds with 500 ms parts, and part length sets a floor.
- **Origin:** collapse requests at the edge and again at the shield.
- **Cost:** egress first, then transcoding, so ladders only where viewers are.
- **Chat:** separate path, ordered per channel, batched and sampled.
- **Failover:** reconnect, mark the discontinuity, reject the old session.
- **Numbers:** 600 Gbps in, 200 Tbps out.

:::depth Senior | Stream keys and who may go live | The ingest URL is a password that people paste into videos by accident.
The stream key maps to one channel. Check it at connection, store only a hash, let the owner rotate it, and cut the live session when they do. Plain RTMP sends the key unencrypted, so prefer RTMPS or SRT with encryption.

Allow one active session per channel and decide which wins when a second connects. Newest wins is friendly to a streamer whose laptop crashed, but lets a thief with the key take over. Rejecting the newcomer is safer but locks the owner out until the old session times out. A middle path is newest wins, plus an email and an easy key reset.

Playback needs its own short-lived signed tokens for restricted channels. The CDN checks the signature and expiry at the edge, so no request reaches your servers. Sign a path prefix rather than each part, or you will be signing millions of URLs.

Also check the incoming stream itself. Reject bitrates above your limit, and warn about long keyframe intervals before viewers feel them.
:::

:::depth Senior | Spreading load across CDNs | One provider's bad evening should not be yours.
Choose the CDN per viewer session when you hand out the manifest, weighted by region, cost and the recent playback quality that players send back. Keep segment paths identical across providers, so switching is a hostname change.

Each added CDN splits the cache, so the origin shield sees more requests. Put the shield in front of all providers, so that two CDNs still cost the origin roughly one fetch per part.

Let players fail over to a second host listed in the manifest. Test that path regularly by sending a small share of real traffic through it. A fallback that has never carried traffic tends to fail on the night it is needed.

Check capacity before you rely on it. If the primary carries 150 Tbps, the secondary cannot absorb that without warning. Agree burst capacity in advance, and be ready to cap quality during a failover. Capping at 3 Mbps cuts egress by at least a quarter against a 4 Mbps average.
:::

:::depth Senior | Moderation at chat speed | Cheap checks inline, expensive ones after.
Block lists, rate limits, account age rules and bans run before a message is accepted, because they take microseconds to a few milliseconds. Machine-learned classifiers run on the log afterwards and retract messages that fail.

Retraction is its own ordered event in the same partition as the message, so consumers of the log can never see it before the message it removes. A client that receives the message late also receives the deletion.

Keep a short recent history per channel so reconnecting viewers get context, and filter it for deleted and banned content before replaying it.

A ban must take effect at once. Write it to the ban set that gateways check, and publish a ban event that tells clients to hide that user's earlier messages. During a raid, switch the room to slow mode or followers only. Those are settings the gateway reads, so a moderator can change them in seconds with no deployment.
:::

:::depth Staff | The channel with five million viewers | One room can hold a tenth of everyone watching.
Video is the easy half: everyone asks for the same files, so the CDN hit rate is excellent. The stress is the start. A raid or a notification brings a wall of new players requesting the master playlist, the media playlist and the first parts. Request collapsing at the edge and shield is what saves the origin. Spread notification sends over tens of seconds.

The playback and heartbeat APIs feel it more than video does, since each new viewer calls them. Cache the playback response per channel and region, and batch heartbeats at the edge.

Chat needs a dedicated fan-out tier for that channel. At 100,000 connections per gateway, 5 million viewers need 50 or more gateways for one room. Add relay nodes between the fan-out worker and gateways if one worker cannot push to all of them.

Pre-warm capacity for scheduled events, and keep switches that lower the sampling rate or slow the room.
:::
