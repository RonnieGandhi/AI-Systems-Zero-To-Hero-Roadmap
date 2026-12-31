A video call is two systems that share a meeting id. One sets the call up and must be reliable. The other carries sound and picture, and would rather drop a packet than wait for it.

> **The answer in 30 seconds.** Set up the call over a WebSocket. Send media over UDP to a server that forwards packets without decoding them (an SFU). Each sender uploads a few quality layers, and the SFU picks one per viewer. Fall back to a relay (TURN) when a network blocks UDP. If a media server dies, give the room to another one with a higher epoch and let clients reconnect.

## Functional requirements

1. Create a meeting and join it from a link.
2. Group audio, video and screen sharing, up to 100 interactive participants.
3. Quality adapts to each participant's network.
4. Host controls: waiting room, mute, remove.
5. Record a meeting to the cloud.

**Out of scope:** calendar, billing, codec internals and virtual backgrounds (they run on the client). Offer phone dial-in, 1,000-person webinars and end-to-end encryption as follow-ups.

**Ask before designing:** how big is a typical meeting and the largest one, must the server be able to read the media (recording, transcripts) or must it be end-to-end encrypted, and do people join from locked-down corporate networks?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | Under 150 ms from camera to screen | UDP, a nearby server, no server transcoding |
| Join | 99th percentile under 2 s, over 99.5% succeed | A relay path on port 443 |
| Scale | 10 million meetings at peak, 5 people each | A large fleet of media servers |
| Poor networks | Audio stays usable at 5% packet loss | Loss repair and several quality layers |
| Availability | Media returns within about 5 s of a server death | Fast detection and spare capacity |

## Capacity estimates

Take 50 million people in calls. Each downloads about 2 Mbps and uploads 1.5 Mbps. The download figure assumes one large tile (about 1 Mbps) and a few thumbnails (150 Kbps each), with headroom for screen share.

| Estimate | Working | So what |
|---|---|---|
| Server egress | 50M × 2 Mbps = 100 Tbps | Bandwidth, not requests, sizes the system |
| Media servers | 100 Tbps ÷ 17.5 Gbps (25 Gbps card at 70%) | About 5,700 nodes, before spares |
| Meetings per server | 17.5 Gbps ÷ (5 people × 2 Mbps) = 1,750 | One node death disturbs about 1,750 meetings |
| Packets per server | 17.5 Gbps at about 1 KB a packet = 2 million a second | Per-packet encryption may run out before the card |
| Relay traffic | 30% of 50M × 3.5 Mbps = about 52 Tbps | A deliberately high guess, so place relays near users |
| Signaling sockets | 50M ÷ 100K per node = 500 nodes | A large but cheap fleet |
| Recordings | 5M a day × 30 min × 500 MB per hour = 1.25 PB a day | Object storage with a retention policy |

The sentence to say: **media is 100 Tbps of forwarding, so it can never pass through application servers.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Meeting | Host, settings, passcode hash, room epoch | Meeting id, in PostgreSQL |
| Participant | Role, join and leave times | Meeting id and participant id |
| Room assignment | Which SFU serves the room, and its epoch | Meeting id, in Redis with expiry |
| Track | A sender's audio, video layers or screen | Packet stream id (SSRC), in SFU memory |
| Recording | Status and chunk list | Recording id, with files in object storage |

```
PostgreSQL (durable)
  meetings   (id PK, host_id, passcode_hash, settings, status, epoch)
  attendance (meeting_id, participant_id, user_id, role, joined_at, left_at)
  chunks     (recording_id, track_id, seq, object_key, started_at, ms)
             UNIQUE (recording_id, track_id, seq)

Redis (live, rebuilt when clients rejoin)
  room:{meeting}    sfu_id, epoch            expires unless refreshed
  roster:{meeting}  participant -> signaling node, role, muted

SFU memory
  ssrc -> publisher, layer
  subscriber -> wanted tracks, chosen layer, sequence number offsets
```

The epoch counter lives in PostgreSQL so it never goes backwards when Redis is wiped. Nothing per packet is ever written to a database.

## API design

```
POST /v1/meetings                      -> {meeting_id, join_url}
POST /v1/meetings/{id}/join  passcode  -> {signal_url, token, ice_servers}
POST /v1/meetings/{id}/recording       {action: start | stop}

WebSocket /signal?token=...
  offer, answer, candidate             set up the media path
  publish   {kind, layers}             what I can send
  subscribe {track, max_layer}         what this screen needs
  host      {action, participant}      mute, remove, admit
  room_moved {sfu, epoch}              reconnect your media here
```

A reconnect reuses the participant id, so it replaces the old session instead of adding a ghost to the room. The token is scoped to one meeting and expires quickly. TURN credentials are short lived too, or your relays become a free proxy for strangers. Host actions are checked against the role on the server, and removing someone also closes their transport at the SFU, not only their WebSocket.

## High-level design

### Who copies the video?

| | Mesh | SFU (forwards) | MCU (mixes) |
|---|---|---|---|
| Each client uploads | One copy per other person | One copy | One copy |
| Each client downloads | N − 1 streams | Only the tiles it shows | One mixed stream |
| Server work | None | Forward and encrypt packets | Decode, compose, encode |
| Choose it for | 1:1 calls | Group calls | Phone bridges, webinar output |

**My advice:** use an SFU. Mesh stops working around 4 or 5 people because upload grows with every person. An MCU spends heavy CPU and adds delay. Peer to peer for 1:1 calls saves bandwidth, but you then have to switch paths when a third person joins, so add it later.

### Draw this

```board
group blue Control plane: api signal state
group green Media plane: turn sfu remote rec store

api [0,0] blue: Meeting API | create and join | PostgreSQL, scoped tokens
signal [1,0] blue: Signaling | WebSocket | SDP, ICE, host controls
state [2,0] yellow: Room state | Redis | meeting -> SFU, epoch
client [0,1] white: Client | sends simulcast layers | picks tiles to show
sfu [2,1] green: SFU, home region | forwards packets | one layer per viewer
remote [3,1] green: SFU, other region | serves nearby people
turn [1,2] white: TURN relay | UDP, or TLS on 443
rec [2,2] blue: Recording bot | hidden participant
store [3,2] yellow: Object storage | recording chunks

client -> api: join
client -> signal
signal -> state
client -> sfu: SRTP
client ..> turn
turn ..> sfu
sfu -> remote
sfu ..> rec
rec -> store
```

Build it in this order:

1. **Two people:** signaling to swap addresses, then media between them.
2. **More people:** an SFU in the middle, and a record of which one holds the room.
3. **Hostile networks:** a TURN relay.
4. **Global meetings:** one SFU per region, linked together.
5. **Recording:** a bot that subscribes like any participant.

### One join, end to end

1. The client posts the passcode. The API checks it and returns a meeting-scoped token and the relay servers to try.
2. It opens a WebSocket to a signaling node and sends an offer describing its codecs and tracks.
3. If the room has no SFU, signaling picks the least loaded one in the region and creates `room:{meeting}` only if it does not already exist. Two first joiners cannot get two servers.
4. The SFU answers. Both sides list their candidate network addresses.
5. The client tests the paths, runs the encryption handshake (DTLS) and starts sending encrypted media (SRTP).
6. The SFU tells the room about the new tracks. Each client subscribes to the ones its screen shows.
7. The first video arrives after the SFU asks each sender for a fresh full frame.

## Deep dives

### How does a client connect, and why two planes?

**The obvious approach** is to push audio and video through the same WebSocket as everything else. It runs over TCP, so one lost packet holds back every packet behind it, and your application servers would carry 100 Tbps.

**Instead**, split them:

```diagram
Client            Meeting API        Signaling           SFU
  |--- join -------->|                   |                 |
  |<-- token --------|                   |                 |
  |--- open WebSocket, send offer ------>|--- add peer --->|
  |<-- answer, ICE candidates -----------|                 |
  |=== connectivity checks, then encrypted media over UDP =|
```

Clients learn their public address from a STUN server, then ICE tries the candidate pairs and keeps the best one that answers: direct UDP first, then a TURN relay over UDP, then TURN over TCP, then TLS on port 443. Because the SFU has a public address, ordinary home routers are fine. A firewall that blocks UDP forces the relay.

Signaling needs ordered, reliable delivery and scales by open sockets. Media tolerates loss and scales by bits. Keeping them apart means a signaling outage blocks new joins and host controls, while calls in progress keep talking.

**What breaks:** the client moves from Wi-Fi to mobile data and its address changes. Restart ICE over signaling and keep the same participant id, so the room sees a short freeze and not a leave and rejoin.

> The transports are compared in [Networking](/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns), and the socket fleet in [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### How does one server suit both a fast laptop and a weak phone?

**The obvious approach** is to have the server re-encode each stream to suit each viewer. Video encoding costs far more CPU than forwarding, and it adds delay to every frame.

**Instead**, use **simulcast**. The sender encodes the same picture several times: about 2.5 Mbps at 1080p, 1 Mbps at 720p and 150 Kbps at 180p. The SFU forwards one layer to each viewer and never re-encodes.

For every packet the SFU does a small job:

```
decrypt with the sender's key
subscribers = who wants this stream id
for each subscriber:
    if this is not their chosen layer: skip
    rewrite stream id, sequence number and timestamp
    encrypt with that subscriber's key and send
```

The rewrite matters. Layers are separate streams with their own numbering, so without it a switch looks like a burst of lost packets to the receiver.

It picks the layer from two signals. The client says how big the tile is. Congestion feedback (transport-wide congestion control, where the receiver reports when each packet arrived) says how much the downlink can take: arrival delay that keeps growing means a queue is filling. Step down quickly and step up slowly, or the picture flickers between layers. A layer switch can only happen on a full frame (a keyframe), so the SFU asks the sender for one.

**The trap:** all three layers cost about 3.65 Mbps of upload, far above the 1.5 Mbps budget. The SFU must tell senders to pause layers nobody is watching. Also rate limit keyframe requests, because 50 viewers asking at once makes the sender emit large frames that cause the very congestion you were fixing.

### What happens with 100 people in one room?

**The obvious approach** forwards every stream to everyone. That is 100 × 99 = 9,900 video streams out of one room. Even thumbnails at 150 Kbps give each person about 15 Mbps.

**Instead**, forward only what can be seen or heard:

| Media | Rule | Download per person |
|---|---|---|
| Audio | Only the 3 loudest speakers | 3 × 40 Kbps, not 99 × 40 Kbps |
| Video | Only tiles on screen, such as 9 | 9 × 150 Kbps = 1.35 Mbps |
| Active speaker | One larger layer | About 1 Mbps |
| Screen share | High resolution, low frame rate | Protected over camera tiles |

The SFU finds the loudest speakers without decoding audio. Each audio packet carries its volume level in a header field, so the server only reads headers. Add a short hold time, or a cough swaps the main tile. Scrolling the gallery sends a new `subscribe`.

**What breaks:** someone new enters the top three and their first syllable is cut. Forward a few more audio streams than you play, or switch with a small overlap. Muting is cheap: a muted sender stops sending and there is nothing to filter.

### What happens when packets get lost?

Do not say "use TCP". One lost packet would hold back every packet behind it, and the call freezes for a round trip or more. Over UDP you choose what is worth repairing:

| Tool | Works like | Use when |
|---|---|---|
| Concealment | The audio decoder guesses the missing 20 ms | Short audio gaps |
| Forward error correction | Extra data sent in advance | Round trip is long |
| Retransmit request (NACK) | Ask the SFU for that packet again | Round trip is short, under about 100 ms |
| Keyframe request | Restart the picture from a full frame | The decoder is lost |

The SFU keeps a short buffer of recent packets for each stream, so it answers a retransmit request itself instead of going back to the sender. The receiver holds packets briefly in a **jitter buffer** to put them in order. A bigger buffer hides more loss and jitter but eats into the 150 ms budget, so it grows and shrinks with the network.

When loss stays high, lower the video layer and finally drop video. A sensible starting policy is 720p above 2% loss, a small layer above 5% and audio only above 10%, tuned from real calls. Protect audio first, because people forgive a frozen face and not a broken sentence.

**What breaks:** repair adds traffic to a link that is already full. Treat loss with rising delay as congestion and reduce the rate first. Add redundancy only for random loss, such as poor Wi-Fi.

### What happens when an SFU dies?

**The obvious approach** is a hot standby for each meeting. Standbys for 10 million meetings would need a second fleet.

**Instead**, keep spare capacity across the fleet and reassign. Each SFU heartbeats every second. After about 3 seconds of silence:

1. The control plane raises the meeting's epoch with `UPDATE meetings SET epoch = epoch + 1 ... RETURNING epoch`.
2. It writes the new node and epoch to `room:{meeting}` and sends `room_moved`.
3. Clients reconnect their media in 1 to 2 seconds, republish and resubscribe.

People see a freeze of about 5 seconds and do not log in again. Media in flight on the dead node is gone, which is fine for a live call.

**The trap:** a silent node may be alive and only cut off from the control plane, with clients still talking through it. The higher epoch settles who owns the room: clients follow the newest one, and the old node drops the room once it learns of it. If the control plane itself is down, nodes keep forwarding. If many nodes go silent together, suspect your own monitoring before you move every meeting.

**What fails next:** 1,750 meetings, about 9,000 people, arrive at once. Spread them over many nodes by measured load, and let clients retry with random delay.

> The ownership rule is [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing), and the registry itself is covered in [coordination and discovery](/system-design/technologies/coordination-and-discovery).

### How do people on three continents share a meeting?

**The obvious approach** sends everyone to one SFU. The people far from it get high delay, and every stream they watch crosses an ocean separately.

**Instead**, give each region its own SFU and link them, so each stream crosses an ocean **once per remote region**.

Take 30 people, 10 in each of three regions, each sending 1 Mbps, all watching all. With one SFU in the US, the 20 remote people upload 20 Mbps and download 29 streams each, about 600 Mbps across oceans. With three linked SFUs, each region sends its 10 streams to the two others: 60 Mbps in total.

The linking SFU acts as one subscriber on behalf of its local people. It asks for the highest layer anyone local needs and fans it out. Loss repair on the long link happens between the servers. You pay with more state and one more hop, and the delay is still bounded by physics: a one-way trip between Europe and Asia can use most of the 150 ms on its own.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| SFU dies | About 5 s freeze | New assignment with a higher epoch, clients reconnect |
| Signaling node dies | Controls pause, media continues | Reconnect with backoff, resend state |
| Redis room state lost | Nothing for live calls | SFUs report the rooms they hold, next epoch from PostgreSQL |
| TURN relay dies | Relayed users freeze | ICE restart picks another relay |
| Region lost | Calls there drop for seconds | New joins and rooms go to a neighbour region |
| Recording bot dies | Call unaffected | Start another, mark the gap in the manifest |
| Region at capacity | Fewer tiles, lower quality | Degrade, then place new meetings elsewhere |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| SFU over MCU | Low delay and cheap servers | Clients download and decode more streams |
| Simulcast | Per-viewer quality without transcoding | More upload bandwidth |
| UDP over TCP | No stalls on loss | You build loss repair yourself |
| TURN fallback | Almost everyone can join | Relay bandwidth cost |
| Pooled spare capacity | No idle standby fleet | A visible freeze on failover |
| Linked regional SFUs | Far less cross-ocean traffic | Extra hop and more moving parts |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Video goes over the WebSocket" | WebSocket for setup, UDP for media |
| "The server merges the videos" | It forwards them, and mixing is kept for phone and webinar output |
| "Kafka carries the streams" | Media never enters a queue or a database |
| "Everyone receives everyone" | Subscribe to visible tiles and the loudest voices |
| "DTLS-SRTP makes it end-to-end encrypted" | The SFU terminates it, so it is encrypted to the server only |
| "A standby server for every meeting" | Spare capacity in the pool, then reassign |

**How deep to go:** with one to two years of experience, explain the two planes, why an SFU, and TURN. Senior candidates add simulcast, loss repair, failover and multiple regions without being asked.

## 60-second recall

- **Two planes:** WebSocket signaling, UDP media.
- **SFU:** forwards, never transcodes.
- **Simulcast:** several layers up, one layer down per viewer.
- **Big rooms:** visible tiles and the three loudest voices only.
- **Networks:** STUN and ICE first, TURN on 443 as the last resort.
- **Failure:** detect in 3 s, reassign with a higher epoch, reconnect.
- **Line to remember:** a late packet is worse than a lost one.

:::depth Senior | End-to-end encryption with a server in the middle | The SFU can route packets it cannot read, but you lose features.
Normal WebRTC encryption ends at the SFU, which could read the media. For true end-to-end encryption, the sender encrypts each encoded frame with a meeting key before the usual transport encryption (SFrame is the standard for this). Routing headers stay readable, so the SFU can still forward, pick simulcast layers and read audio levels.

The hard part is keys. Each participant needs the current key without the server learning it, so clients exchange it over an authenticated key agreement. Rotate when someone joins or leaves, so a newcomer cannot read the past and a removed person cannot read the future. In a large meeting with churn, batch rotations over a few seconds.

The price: server recording, cloud transcripts and phone dial-in all need plaintext. Either disable them, or add them as a visible participant that holds the key. Say that out loud, because "encrypted and recorded in our cloud" is a contradiction unless the server is trusted.

Also give users a way to compare a short security code, or a dishonest server could hand out its own keys.
:::

:::depth Senior | Recording without hurting the call | The recorder is just another subscriber, and it is allowed to fall behind.
A recording bot joins the room, subscribes to the tracks, and writes chunks of a few seconds to local disk and then to object storage. Each chunk gets a row keyed by recording, track and sequence, so a retried upload does not duplicate it. Composition into one video happens later from those chunks.

The live call never waits for the recorder. If the bot dies, start another one and **mark the gap** in the recording's manifest. Media is not replayed, so pretending the file is complete is the real bug.

Separate tracks cost more storage but let you produce gallery or speaker layouts afterwards. Audio and video need a shared clock mapping, taken from the sender reports, or lips drift over an hour.

Under backlog, delay transcoding first. Raw chunks are safe and can wait. Scale workers on queue age, not CPU alone. See [object storage and edge delivery](/system-design/technologies/object-storage-and-edge).

Tell participants that recording is on, and have the server enforce who may start or stop it.
:::

:::depth Senior | Phone dial-in and breakout rooms | Both are small features that test whether you understand the planes.
A phone cannot run WebRTC, so a gateway terminates the phone call, converts its G.711 audio to Opus, and joins the SFU as an ordinary participant. In the other direction it must mix the loudest speakers into one stream, which makes it a small MCU for that caller only. The caller types the meeting code on the keypad, and the gateway checks it like any join. Expect an extra 100 ms or more of delay.

A breakout room is a child room id with its own assignment. The host's action updates the roster, signaling tells each moved client to resubscribe or reconnect to the child room's SFU, and the parent keeps the list of who belongs to it. Recall is the reverse, driven by that list, so nobody is stranded if one message is lost: a client that reconnects reads its current room from the server.

Recording and chat follow the room, so say whether breakouts are recorded.
:::

:::depth Staff | A 1,000-person webinar | Stop treating viewers as participants.
Keep about 10 speakers on the interactive SFU. A compositor subscribes to them, mixes one picture, and feeds a packager that writes HLS segments to a CDN. The other 990 people watch cached segments about 5 to 10 seconds behind.

The cost changes shape. On the SFU, 990 viewers at 2 Mbps are about 2 Gbps of encrypted, per-person sessions. On a CDN they are identical cached files.

You give up interaction: a viewer's chat and polls travel a separate path and refer to video they saw seconds ago. Promoting a viewer means joining them to the SFU and switching their player, which takes a few seconds. Run a spare compositor, because one failure stalls every viewer while speakers notice nothing.

If lower delay matters, cascade SFUs into a tree and keep viewers on WebRTC. It costs much more per viewer. The CDN side is the same problem as [live streaming](/system-design/problems/61-live-streaming-platform).
:::

:::depth Staff | What breaks first at 10x | Egress and relays, long before the database.
Place new meetings by measured load (egress, packet rate, CPU), never round robin. One large meeting weighs as much as many small ones, and a meeting can grow after you placed it. Leave headroom, or move the room to a bigger node at a quiet moment.

When a region runs hot, degrade in order: cap gallery tiles, force smaller thumbnail layers, send new meetings to a neighbouring region, then join new people with audio only. Never cut calls already running to admit new ones.

Relay traffic grows with everything else, so track the relayed share per region. A jump usually means a routing or firewall change, not user growth.

Quality data is its own pipeline. 50 million clients reporting every 5 seconds is 10 million reports a second, so aggregate at the SFU before anything is stored. Alert on the share of participants with poor audio, not on server averages.

See [backpressure and load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).
:::
