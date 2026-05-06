# 82. Design a Video Conferencing System (like Zoom)

---

## 1. Functional Requirements (FR)

- One-on-one and group video/audio calls (up to 1,000 participants)
- Screen sharing with annotation support
- Real-time chat during calls (text, file sharing)
- Meeting scheduling with calendar integration
- Meeting recording with cloud storage and playback
- Virtual backgrounds, noise cancellation
- Breakout rooms for large meetings
- Waiting room with host admission control
- Raise hand, reactions, polls during meetings
- Join via browser (WebRTC), desktop app, or phone (PSTN dial-in)
- End-to-end encryption for 1:1 calls

---

## 2. Non-Functional Requirements (NFRs)

- **Ultra-Low Latency**: < 150ms glass-to-glass (camera capture to display) for acceptable experience; < 400ms tolerable
- **High Availability**: 99.99% — outages during calls are catastrophic
- **Scalability**: 100M+ concurrent users, 10M+ concurrent meetings
- **Adaptive Quality**: Gracefully degrade on poor networks (lower resolution, audio-only fallback)
- **Global**: Edge servers in 50+ regions to minimize round-trip
- **Reliability**: No dropped frames under normal conditions; reconnect within 2 seconds on network blip
- **Security**: E2E encryption for 1:1, TLS for group calls, SOC 2 compliance

---

## 3. Capacity Estimations

| Metric | Value |
|---|---|
| Concurrent meetings | 10M |
| Avg participants per meeting | 5 |
| Concurrent streams | 50M |
| Bandwidth per participant | 2 Mbps down + 1.5 Mbps up (720p) |
| Total bandwidth | 50M × 3.5 Mbps = 175 Pbps (!!) → Edge distribution critical |
| Audio-only bandwidth | 50 kbps per participant |
| Recording storage / day | 5M recorded meetings × 30 min × 500 MB/hr = 1.25 PB/day |
| Signaling messages / sec | 10M meetings × 2 signals/sec = 20M/sec |
| Chat messages / sec | 500K |

---

## 4. High-Level Design (HLD)

```
┌──────────────────────────────────────────────────────────────────────┐
│                            CLIENTS                                    │
│   Desktop App / Browser (WebRTC) / Mobile App / PSTN Phone           │
│                                                                       │
│   ┌───────────────────────────────────────────┐                       │
│   │  Media Engine (per client)                │                       │
│   │  - Camera/mic capture                     │                       │
│   │  - VP8/VP9/H.264/AV1 encode               │                       │
│   │  - Opus audio encode                      │                       │
│   │  - Jitter buffer, FEC, NACK               │                       │
│   │  - Adaptive bitrate (sender-side)         │                       │
│   │  - Echo cancellation, noise suppression   │                       │
│   │  - Virtual background (local ML)          │                       │
│   └──────────────────────┬────────────────────┘                       │
│                          │ SRTP/DTLS (encrypted media)                │
│                          │ + WebSocket (signaling)                     │
└──────────────────────────│────────────────────────────────────────────┘
                           │
┌──────────────────────────│────────────────────────────────────────────┐
│              SIGNALING LAYER                                          │
│                          │                                            │
│              ┌───────────▼───────────┐                                │
│              │  Signaling Server     │  (Stateless, horizontally      │
│              │                       │   scalable)                     │
│              │  - SDP exchange       │                                │
│              │    (offer/answer)     │                                │
│              │  - ICE candidate      │                                │
│              │    exchange           │                                │
│              │  - Room management    │                                │
│              │  - Participant join/  │                                │
│              │    leave events       │                                │
│              │  - Chat relay         │                                │
│              │  - Meeting controls   │                                │
│              │    (mute, kick, etc.) │                                │
│              └───────────┬───────────┘                                │
│                          │                                            │
└──────────────────────────│────────────────────────────────────────────┘
                           │
┌──────────────────────────│────────────────────────────────────────────┐
│              MEDIA LAYER  (Global Edge Network)                       │
│                          │                                            │
│    ┌─────────────────────▼─────────────────────┐                      │
│    │          SFU (Selective Forwarding Unit)   │                      │
│    │          One SFU cluster per meeting       │                      │
│    │                                            │                      │
│    │  How SFU works:                            │                      │
│    │  - Each participant sends ONE stream to SFU│                      │
│    │  - SFU selectively forwards streams to     │                      │
│    │    each participant based on:              │                      │
│    │    · Layout (who's visible)                │                      │
│    │    · Bandwidth (send lower quality to       │                      │
│    │      constrained clients)                  │                      │
│    │    · Speaking (active speaker gets HD,      │                      │
│    │      others get thumbnail)                 │                      │
│    │  - Simulcast: sender encodes 3 qualities   │                      │
│    │    (1080p, 720p, 180p) → SFU picks per     │                      │
│    │    receiver                                │                      │
│    │  - SVC: Scalable Video Coding — single     │                      │
│    │    layered stream, SFU drops layers         │                      │
│    └──────────┬──────────────────┬──────────────┘                      │
│               │                  │                                      │
│    ┌──────────▼──────┐  ┌───────▼──────────┐                           │
│    │  TURN/STUN      │  │  Cascaded SFU    │                           │
│    │  Server         │  │  (for multi-     │                           │
│    │                 │  │   region)         │                           │
│    │  - NAT traversal│  │                  │                           │
│    │  - Relay for    │  │  SFU in US-East  │                           │
│    │    symmetric NAT│  │  ←── relay ──►   │                           │
│    │  - Allocated per│  │  SFU in EU-West  │                           │
│    │    edge region  │  │                  │                           │
│    └─────────────────┘  │  Only 1 copy of  │                           │
│                         │  each stream     │                           │
│                         │  crosses regions │                           │
│                         └──────────────────┘                           │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    BACKEND SERVICES                                    │
│                                                                        │
│  ┌────────────┐  ┌─────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │ Meeting    │  │ Recording   │  │ Auth &       │  │ Analytics    │  │
│  │ Service    │  │ Service     │  │ Identity     │  │ Service      │  │
│  │            │  │             │  │              │  │              │  │
│  │ - Create   │  │ - Composite │  │ - SSO/OAuth  │  │ - Call       │  │
│  │   meeting  │  │   recording │  │ - JWT tokens │  │   quality    │  │
│  │ - Schedule │  │   (mix all  │  │ - E2E key    │  │   metrics    │  │
│  │ - Join/    │  │   streams)  │  │   exchange   │  │ - Usage      │  │
│  │   leave    │  │ - Store to  │  │ - Meeting    │  │   stats      │  │
│  │ - Controls │  │   S3/GCS    │  │   passwords  │  │ - Network    │  │
│  │ - Breakout │  │ - Transcode │  │ - Waiting    │  │   quality    │  │
│  │   rooms    │  │   to MP4    │  │   room auth  │  │   per region │  │
│  └─────┬──────┘  └──────┬──────┘  └──────────────┘  └──────┬───────┘  │
│        │                │                                    │          │
│  ┌─────▼────────────────▼────────────────────────────────────▼───────┐  │
│  │                     DATA LAYER                                    │  │
│  │                                                                   │  │
│  │  PostgreSQL          Redis              S3 / GCS      Kafka       │  │
│  │  - Meetings          - Active rooms     - Recordings  - Call      │  │
│  │  - Users             - Participants     - Shared      quality     │  │
│  │  - Schedules         - TURN allocations   files       events     │  │
│  │  - Chat history      - Rate limits                    - Chat      │  │
│  │  - Billing           - Session tokens                   events    │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

### Why SFU Over MCU and Mesh?

| Topology | How It Works | Pros | Cons | Use When |
|---|---|---|---|---|
| **Mesh** | Each participant sends to every other (P2P) | No server cost, lowest latency for 1:1 | N² streams, unscalable past 4-5 users | 1:1 calls |
| **MCU** | Server decodes all, composites into one stream, re-encodes | Client uploads 1, downloads 1 stream | Massive server CPU (decode+encode), no per-client quality | Legacy telephony |
| **SFU** ✅ | Server forwards streams without decoding | Low server CPU, per-client quality selection, simulcast | More downstream bandwidth than MCU | 2+ participant calls |

**Zoom/Google Meet/Teams all use SFU** because:
1. Server doesn't decode → 10× less CPU than MCU
2. Simulcast allows per-client quality adaptation
3. Can selectively forward only visible/speaking participants

### Simulcast & SVC

```
Simulcast (used by most):
  Sender encodes 3 independent streams:
    High:   1080p @ 2.5 Mbps
    Medium:  720p @ 1.0 Mbps  
    Low:     180p @ 150 kbps
  
  SFU selects per receiver:
    - Active speaker → receives High from speaker, Low from others
    - Gallery view → receives Medium from all
    - Mobile on 3G → receives Low from all

SVC (Scalable Video Coding):
  Sender encodes single layered stream:
    Base layer:  180p @ 150 kbps  (always sent)
    Layer 1:     + 360p @ 500 kbps
    Layer 2:     + 720p @ 1.0 Mbps
    Layer 3:     + 1080p @ 2.5 Mbps
  
  SFU drops upper layers for constrained receivers
  Advantage: single encode, seamless quality transitions
  Used by: Google Meet (VP9-SVC), Zoom (newer versions)
```

---

## 5. APIs

### REST APIs

```
POST   /api/meetings                        → Create/schedule meeting
GET    /api/meetings/{meeting_id}           → Get meeting details
PUT    /api/meetings/{meeting_id}           → Update meeting settings
DELETE /api/meetings/{meeting_id}           → Cancel meeting
POST   /api/meetings/{meeting_id}/join      → Join meeting (get SFU endpoint)
POST   /api/meetings/{meeting_id}/leave     → Leave meeting
POST   /api/meetings/{meeting_id}/record    → Start/stop recording
GET    /api/meetings/{meeting_id}/recording → Get recording URL
POST   /api/meetings/{meeting_id}/breakout  → Create breakout rooms
GET    /api/meetings/{meeting_id}/chat      → Get chat history
```

### WebSocket Signaling Protocol

```json
// Join meeting
{ "type": "join", "meeting_id": "m_123", "token": "jwt...", "media": {"audio": true, "video": true} }

// SDP Offer/Answer (WebRTC handshake)
{ "type": "offer", "sdp": "v=0\r\n...", "target": "sfu" }
{ "type": "answer", "sdp": "v=0\r\n...", "from": "sfu" }

// ICE candidate exchange
{ "type": "ice_candidate", "candidate": "candidate:... udp 2113937151 ...", "sdpMid": "0" }

// Meeting controls
{ "type": "mute", "target_user": "u_456", "media": "audio" }
{ "type": "raise_hand" }
{ "type": "reaction", "emoji": "👍" }
{ "type": "screen_share_start", "stream_id": "screen_1" }

// Participant events (server → client)
{ "type": "participant_joined", "user": {"id": "u_789", "name": "Alice"} }
{ "type": "participant_left", "user_id": "u_789" }
{ "type": "active_speaker", "user_id": "u_456" }
{ "type": "quality_update", "max_quality": "720p", "reason": "bandwidth" }
```

---

## 6. Data Models

### PostgreSQL

```sql
CREATE TABLE meetings (
    meeting_id      UUID PRIMARY KEY,
    host_id         UUID NOT NULL,
    title           TEXT,
    scheduled_start TIMESTAMPTZ,
    scheduled_end   TIMESTAMPTZ,
    actual_start    TIMESTAMPTZ,
    actual_end      TIMESTAMPTZ,
    status          TEXT DEFAULT 'scheduled',  -- scheduled|active|ended
    password        TEXT,
    settings        JSONB,  -- {waiting_room, mute_on_join, allow_recording, e2e_encryption}
    max_participants INT DEFAULT 100,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE meeting_participants (
    meeting_id   UUID REFERENCES meetings(meeting_id),
    user_id      UUID,
    display_name TEXT,
    join_time    TIMESTAMPTZ,
    leave_time   TIMESTAMPTZ,
    role         TEXT DEFAULT 'participant',  -- host|co-host|participant
    device_type  TEXT,  -- desktop|mobile|phone
    PRIMARY KEY (meeting_id, user_id, join_time)
);

CREATE TABLE meeting_recordings (
    recording_id UUID PRIMARY KEY,
    meeting_id   UUID,
    storage_url  TEXT,   -- S3 URL
    duration_sec INT,
    size_bytes   BIGINT,
    format       TEXT,   -- mp4|webm
    status       TEXT,   -- recording|processing|ready|failed
    created_at   TIMESTAMPTZ
);
```

### Redis

```
# Active meeting state
HSET meeting:active:{meeting_id} 
    host "u_123"
    sfu_endpoint "sfu-us-east-3.zoom.us:443"
    participant_count 15
    started_at "2026-03-14T10:00:00Z"

# Participant list (sorted set by join time)
ZADD meeting:participants:{meeting_id} {join_timestamp} {user_id}

# TURN allocation cache
SET turn:alloc:{user_id}:{meeting_id} "turn-server-17:3478" EX 3600

# Rate limiting (meeting joins per minute)
INCR rate:join:{meeting_id} 
EXPIRE rate:join:{meeting_id} 60
```

### Kafka Topics

```
Topic: meeting-events (partitioned by meeting_id)
  - meeting.created, meeting.started, meeting.ended
  - participant.joined, participant.left

Topic: call-quality-metrics (partitioned by user_id)
  - {meeting_id, user_id, timestamp, packet_loss, jitter, rtt, bitrate, fps, resolution}
  
Topic: chat-messages (partitioned by meeting_id)
  - {meeting_id, user_id, message, timestamp}
```

---

## 7. Fault Tolerance & Deep Dives

### SFU Failure Recovery

```
Problem: SFU server handling a meeting crashes mid-call

Solution: SFU Cascading + Fast Failover
1. Each meeting has a primary SFU and a hot-standby SFU
2. Hot-standby receives participant list + ICE candidates from signaling layer
3. On primary failure:
   a. Signaling server detects (heartbeat miss, < 3 sec)
   b. Signals all clients: "reconnect to SFU-backup"
   c. Clients perform ICE restart (new DTLS handshake, ~1-2 sec)
   d. Media resumes on backup SFU
4. User experience: 2-3 second freeze, then auto-recovery

Optimization: "Warm" SFU
  - Standby SFU already has ICE candidates cached
  - On failover, skip full ICE negotiation → reconnect in < 1 sec
```

### Network Quality Adaptation

```
Client continuously monitors:
  - Packet loss rate (via RTCP receiver reports)
  - Round-trip time (via STUN binding requests)
  - Available bandwidth (via REMB / Transport-CC)

Adaptation strategy:
  Loss < 2%  → Full quality (1080p, 30fps)
  Loss 2-5%  → Reduce to 720p
  Loss 5-10% → Reduce to 360p, 15fps
  Loss > 10% → Audio-only mode, disable video
  
FEC (Forward Error Correction):
  - Send redundant packets (e.g., 10% overhead)
  - Receiver recovers lost packets without retransmission
  - Critical for audio (any gap is audible)

NACK (Negative Acknowledgement):
  - Client detects missing packet (sequence gap)
  - Requests retransmission from SFU
  - SFU retransmits from its jitter buffer
  - Only useful if RTT < 100ms (otherwise too late)
```

### Large Meeting Optimization (1000+ participants)

```
Problem: 1000 participants in a webinar

Solution: Tiered architecture
  Tier 1: Speakers (5-10) → Full SFU mesh, send+receive video
  Tier 2: Active participants → Receive video, can unmute
  Tier 3: Viewers → Receive-only via CDN (HLS/DASH, 5-10s delay)

For Tier 3 (viewers):
  - SFU composites speaker streams into single output
  - Transcodes to HLS → pushes to CDN
  - Viewers watch via regular video player
  - Chat/reactions still via WebSocket (real-time)
  
  This reduces from 1000 WebRTC connections to ~10 WebRTC + 990 CDN viewers
```

### Multi-Region Cascaded SFU

```
Meeting with participants in US-East, EU-West, APAC:

Without cascading:
  All 30 participants connect to one SFU in US-East
  EU and APAC users have 200ms+ RTT → bad experience

With cascading:
  SFU-US-East ← 10 US participants
  SFU-EU-West ← 10 EU participants  
  SFU-APAC   ← 10 APAC participants
  
  SFU-to-SFU relay: each stream crosses region ONCE
  Each SFU fan-outs locally
  
  Bandwidth: 3 × (10 streams × 1 Mbps) cross-region = 30 Mbps inter-region
  vs. 30 × (29 streams × 1 Mbps) = 870 Mbps if all direct → 29× saving
```

### End-to-End Encryption (E2E)

```
Challenge: SFU needs to read RTP headers for routing but shouldn't decrypt media

Solution: Insertable Streams API (SFrame)
1. Client encrypts media payload before encoding into RTP
2. RTP headers remain unencrypted → SFU can route
3. Media payload encrypted with per-meeting key
4. Key exchange: Diffie-Hellman via signaling channel
5. SFU cannot decrypt content — true E2E

Limitation:
  - Only works for small meetings (key management)
  - Recording impossible without a trusted recorder
  - Server-side features (noise cancellation, virtual BG) must be client-side
```

### Recording Architecture

```
1. Recording bot joins as invisible participant on SFU
2. Bot receives all streams (audio + video)
3. Bot performs real-time compositing:
   - Active speaker layout or gallery view
   - Mixes audio streams
   - Renders to single 1080p video
4. Writes chunks to temporary storage (local SSD)
5. On meeting end:
   - Upload chunks to S3/GCS
   - Trigger transcoding pipeline (MP4, subtitles, chapters)
   - Generate searchable transcript (speech-to-text)
   - Send notification with recording link

For large meetings: composite on GPU-accelerated servers (NVIDIA T4)
Storage: 1080p @ 30fps → ~500 MB/hour after H.264 encoding
```

---

## 8. Additional Considerations

### Noise Cancellation & Virtual Background
- Run ML models locally on client (RNNoise for audio, MediaPipe for segmentation)
- Client-side processing: no server involvement, privacy preserved
- GPU acceleration via WebGPU/WebGL in browser

### PSTN Integration
- SIP trunk gateway converts phone calls to WebRTC
- PSTN users: audio-only, DTMF for controls (mute = *6)
- Dial-in numbers per country, toll-free options

### Scalability of Signaling Layer
- Signaling servers are stateless — horizontal scaling behind load balancer
- Redis Pub/Sub for cross-server meeting room state
- Each meeting's signaling pinned to one server via consistent hashing (or any server can handle with Redis backing)

### Why WebRTC Specifically?
```
WebRTC provides:
1. NAT traversal (ICE/STUN/TURN) — works behind firewalls
2. Encrypted media (SRTP/DTLS) — built-in security  
3. Adaptive bitrate — bandwidth estimation built-in
4. Codec negotiation — H.264/VP8/VP9/AV1 via SDP
5. Browser-native — no plugins needed
6. Sub-second latency — unlike HLS/DASH (5-30s delay)

Alternative: Custom UDP protocol (Zoom's original approach)
  - Even lower latency
  - Full control over congestion control
  - But: doesn't work in browsers without plugin, firewall issues
  - Zoom now also supports WebRTC for browser clients
```

### Meeting Quality Monitoring
```
Every 5 seconds, each client reports:
  - Packet loss (%), jitter (ms), RTT (ms)
  - Current resolution sent/received
  - CPU usage, encode time
  - Available bandwidth (estimated)

Backend aggregates in ClickHouse:
  - Real-time dashboard: meetings with quality issues
  - Alerts: if > 20% of participants have poor quality
  - Regional analysis: identify bad PoPs or ISP issues
  - Historical analysis: 95th percentile quality by region
```

---

## 9. Deep Dive: Engineering Trade-offs

### P2P (Mesh) vs SFU vs MCU — Media Routing Architecture

```
Architecture 1: Peer-to-Peer (Mesh) — Used for 1:1 calls
  Each participant connects directly to every other participant
  N participants → N×(N-1)/2 peer connections
  
  ✓ Zero server media cost (all computation on clients)
  ✓ True E2E encryption (data never touches server)
  ✗ Upload bandwidth per client: N-1 streams × 1.5 Mbps each
    5 participants: 4 × 1.5 = 6 Mbps upload per client → exceeds mobile limits
  ✗ Fails at > 4-5 participants (bandwidth explosion)
  
  Use for: 1:1 calls, small 2-3 person calls

Architecture 2: SFU (Selective Forwarding Unit) — Zoom, Google Meet ⭐
  Each client sends ONE stream to SFU server
  SFU forwards selectively: active speaker's video to all others
  
  Client upload: 1 stream (1.5 Mbps) — constant regardless of participant count
  Client download: N-1 streams (still scales with participants, but controlled)
  Server: just forwards packets, NO decoding/encoding
  
  ✓ Client upload is fixed (1× regardless of N)
  ✓ Server is cheap (no transcoding, just forwarding)
  ✓ Near-realtime (< 150ms glass-to-glass)
  ✗ Client download still scales with N (at 100 participants → 99 streams)
  ✗ Simulcast needed: client sends 3 resolutions → SFU chooses right one per recipient
  
  Use for: 2-1000 participants with acceptable client hardware

Architecture 3: MCU (Multipoint Control Unit) — Legacy, WebEx-era
  Server decodes ALL streams, composites into single grid video, re-encodes, sends ONE stream to each client
  
  ✓ Client download = ONE stream regardless of N → works on weak devices
  ✓ Works for dial-in phone participants (server mixes audio)
  ✗ Server compute: N decoders + compositor + N encoders per meeting → EXPENSIVE
    100-participant meeting: 100 decoders + 100 encoders on server
  ✗ Transcoding adds 500-1000ms latency
  ✗ Any quality loss in composition is permanent
  
  Use for: PSTN (phone) integration, weak-client meetings (old hardware)

Zoom's hybrid:
  < 25 participants: SFU (high quality, low latency)
  > 25 participants: MCU for compositing to standard gallery view
  Large webinars: MCU for panelists, SFU for attendees (receive composite)
```

### UDP vs TCP for Media Transport

```
Why UDP and not TCP for video/audio?

TCP guarantees:
  - Ordered delivery
  - Retransmission until acknowledged
  
  Problem for real-time video:
    Packet lost at T=0: TCP retransmits → delivery delayed 100-300ms (1-2 RTTs)
    By the time retransmitted packet arrives → it's too old to play
    TCP then BLOCKS the next packets behind the retransmission
    Result: audio/video FREEZES for 100-300ms → horrible experience
    
UDP with custom loss handling:
  Packet lost? Forward Error Correction (FEC) or just skip it!
  Video: a lost packet → one macroblock corrupted for 1 frame → barely noticeable
  Audio: lost 20ms packet → PLC (Packet Loss Concealment) fills in → inaudible
  
  Opus codec (used by WebRTC):
    Built-in FEC: 10% redundancy added to each packet
    If previous packet lost → current packet contains enough to reconstruct
    15% packet loss → audio quality degrades gracefully (not silence)

  QUIC (HTTP/3):
    UDP-based but with selective reliability
    Can mark some streams as reliable (signaling) and unreliable (media)
    Netflix/Google exploring QUIC for WebRTC transport in 2024-2026

Rule: use UDP with application-level FEC and PLC for media
      Use TCP/QUIC for signaling (must be reliable)
```

### Simulcast: Serving All Clients at Their Optimal Quality

```
Problem: In a 10-person meeting, some participants have fast WiFi (720p capable),
  others are on 3G (360p only). SFU needs to serve different qualities.

Solution: Simulcast
  Each sender encodes the SAME video at 3 resolutions simultaneously:
    Layer 0: 180p, 200 Kbps (for poor networks)
    Layer 1: 360p, 500 Kbps (for average networks)
    Layer 2: 720p, 1.5 Mbps (for good networks)
  
  SFU receives all 3 layers from sender
  For each recipient, SFU forwards only the appropriate layer:
    Bandwidth available estimation: SFU monitors receiver's RTCP feedback
    If receiver reports packet loss > 5% → downgrade to lower layer
    If receiver reports good connection for 10s → try upgrading layer
  
  Cost: Sender uploads 3× more: 0.2 + 0.5 + 1.5 = 2.2 Mbps vs 1.5 Mbps
  Benefit: Each receiver gets optimal quality for their network
  
  SVC (Scalable Video Coding) as alternative to simulcast:
    Single bitstream with embedded layers (base + enhancement layers)
    ✓ One upload stream (bandwidth savings vs simulcast)
    ✗ More complex codec, higher CPU usage for encoding
    ✓ VP9/AV1 support SVC natively → adopted by Google Meet
    Zoom still uses simulcast (H.264 compatibility)
```

---

## 10. Interview Guide

### ❌ Where Candidates Fail

- **Proposing a full-mesh P2P architecture**: Saying "use WebRTC between all participants" without addressing that full mesh means each participant uploads N-1 streams and downloads N-1 streams. At N=10: each sends 9 streams. This collapses on mobile networks.
- **Not knowing SFU vs MCU**: The architecture question IS the interview question. Expected: SFU (Selective Forwarding Unit) is the modern standard. MCU (Multipoint Conferencing Unit) transcodes centrally (high server cost). Know the trade-offs cold.
- **No packet loss handling**: Real-time video must work over lossy networks. Expected: FEC (Forward Error Correction), NACK (Negative Acknowledgment + retransmit), or graceful quality degradation — not just "it works on good WiFi."
- **Using TCP for media**: Proposing to stream video over TCP. TCP's congestion control causes buffering during packet loss. Real-time media uses UDP + application-layer error correction (RTP/RTCP protocol).

### 🔥 Interviewers Will Push On

1. **"Why does Zoom use an SFU instead of P2P for calls with 3+ people?"** → In P2P full mesh: each peer uploads to every other peer. For 10 people: 9 upload streams each. SFU: each peer uploads once to the SFU; SFU selectively forwards to others. Upload bandwidth usage drops from O(N) to O(1) per participant.
2. **"How do you handle a participant on a poor mobile network (500ms latency, 20% packet loss)?"** → Adaptive bitrate: reduce video resolution for that participant specifically. Jitter buffer: hold 150-300ms of packets to smooth out arrival variance. FEC: send redundant packets to recover from single packet loss without retransmit. NACK: request retransmit for critical frames (I-frames).
3. **"How does simulcast work and why is it valuable?"** → Each sender encodes video at 3 resolutions simultaneously (e.g., 180p, 360p, 720p) and sends all three to the SFU. SFU selects which stream to forward to each receiver based on their network capacity. No SFU-side transcoding needed.
4. **"How do you achieve sub-150ms end-to-end latency?"** → WebRTC UDP path. No TCP (no head-of-line blocking). Minimal buffering (20-50ms jitter buffer). DTLS-SRTP encryption (fast). Nearest SFU region to both sender and receiver (reduce network hops). Pre-established ICE candidates.

### 🏢 Real-World References

- **Zoom's architecture**: [Zoom's technical blog](https://zoom.us/blog) covers their multimedia router (custom SFU) and how they handle 300M daily meeting participants. They built a custom media protocol on top of UDP for better performance than standard WebRTC.
- **WebRTC spec**: The IETF/W3C specification. [webrtc.org](https://webrtc.org/) — Google, Apple, and Mozilla all implement it. Understanding ICE, STUN, TURN, DTLS-SRTP is expected for this problem.
- **Discord's voice architecture**: [Discord engineering blog](https://discord.com/blog/how-discord-handles-two-and-half-million-concurrent-voice-users-using-webrtc) on how they handle 2.5M concurrent voice users. Interesting contrast to Zoom — optimized for gaming (low latency) rather than video quality.

