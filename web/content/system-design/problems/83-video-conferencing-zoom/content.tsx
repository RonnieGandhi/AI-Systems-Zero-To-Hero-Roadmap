import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Concurrent meetings", calculation: "Given (peak load assumption)", value: "10M" },
  { metric: "Avg participants per meeting", calculation: "Given (typical workload assumption)", value: "5" },
  { metric: "Concurrent streams", calculation: "Given (peak load assumption)", value: "50M" },
  { metric: "Bandwidth per participant", calculation: "Given (assumption documented in value)", value: "2 Mbps down + 1.5 Mbps up (720p)" },
  { metric: "Total bandwidth", calculation: "50M x 3.5 Mbps", value: "175 Tbps → Edge distribution critical" },
  { metric: "Recording storage / day", calculation: "5M meetings x 30 min x 500 MB/hr", value: "1.25 PB/day" },
  { metric: "Signaling messages / sec", calculation: "10M meetings x 2 signals/sec", value: "20M/sec" },
];



const commonApiErrors = buildApiErrors(["realtime"], []);

const kafkaEventDesign = `Topic: call-quality-events
  Partitions: 64
  Partition key: meeting_id
  Retention: 30 days

Topic: chat-events
  Partition key: meeting_id

Producer: SFU + client SDK (async, non-blocking)
  Event: { meeting_id, user_id, metric: "packet_loss"|"jitter"|"bitrate", value, timestamp }

Consumer groups:
  1. analytics: ClickHouse call quality per region, network diagnostics
  2. alerting: packet_loss > 5% sustained triggers notification to host
  3. chat-archive: persist chat history to PostgreSQL

Media path is WebRTC/SRTP: Kafka is analytics only, never on media hot path
DLQ: call-quality-events-dlq`;
export const content: ProblemContent = {
  slug: "83-video-conferencing-zoom",
  category: "realtime-systems",
  difficulty: "hard",
  companies: ["Zoom", "Microsoft", "Google", "Cisco"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "03-network-protocols-http-grpc-websocket-dns", "14-load-balancing-algorithms", "04-scaling-0-to-1m-users"],
  seniorDepth: {
    "slug": "83-video-conferencing-zoom",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Signaling (WebSocket) separate from media (UDP/SRTP). SFU forwards streams; MCU only for legacy.",
      "arch50": "10M concurrent meetings, 50M streams, 175 Tbps bandwidth. TURN for NAT traversal.",
      "arch75": "Simulcast 3 layers, REMB/TWCC bandwidth estimation, 1.25 PB/day recording storage."
    },
    "preamble": {
      "prompt": "Design a video conferencing system like Zoom supporting 10M concurrent meetings with 50M media streams, 175 Tbps total bandwidth, and sub-150ms end-to-end latency.",
      "clarifyingQuestions": [
        {
          "question": "SFU (forward streams) or MCU (mix audio/video server-side)?",
          "why": "SFU scales linearly; MCU is O(n²) bandwidth but works for legacy SIP clients."
        },
        {
          "question": "P2P fallback for 1:1 calls or always through SFU?",
          "why": "P2P saves 50% bandwidth for 1:1 but fails behind symmetric NAT without TURN."
        },
        {
          "question": "Recording in scope: cloud-side or client-side?",
          "why": "1.25 PB/day recording needs dedicated ingest pipeline and transcoding farm."
        },
        {
          "question": "Max participants per meeting: 10, 100, or 1,000?",
          "why": "Drives simulcast layers, active speaker detection, and SFU fan-out design."
        }
      ],
      "inScope": [
        "SFU vs MCU media servers",
        "WebRTC data channels",
        "Bandwidth estimation (REMB/TWCC)",
        "Simulcast/SVC layers",
        "Screen sharing",
        "Recording pipeline"
      ],
      "outOfScope": [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      "assumptions": [
        "10M concurrent meetings, 50M concurrent media streams, ~5 participants per meeting",
        "175 Tbps peak edge bandwidth; 1.25 PB/day cloud recording storage",
        "< 150ms glass-to-glass latency; 99.99% availability on join and media paths"
      ]
    },
    "probes": [
      {
        "question": "How would you design SFU vs MCU media servers?",
        "answer": "Invariant: every participant sees active speakers without server mixing. SFU receives N streams, forwards M streams per client (active speaker + thumbnails). 50M streams at 2 Mbps down = 175 Tbps edge distribution. MCU mixes server-side, which breaks at 50+ participants because it becomes CPU bound. Alert on SFU egress bandwidth per node.",
        "level": "senior"
      },
      {
        "question": "How would you design WebRTC data channels?",
        "answer": "Invariant: chat and screen-share metadata arrive in-order with media. SCTP over DTLS for data channels; separate from SRTP media path. Signaling server coordinates SDP exchange via WebSocket (20M signals/sec). Data channel for chat/file-share; media on dedicated UDP ports. Alternative (TCP for everything) adds 100ms+ head-of-line blocking.",
        "level": "senior"
      },
      {
        "question": "How would you design bandwidth estimation (REMB/TWCC)?",
        "answer": "Invariant: video quality adapts to available bandwidth without packet loss. TWCC: receiver reports inter-arrival times; sender adjusts bitrate. REMB: receiver estimates max bitrate, sends to sender. Target 2 Mbps down + 1.5 Mbps up for 720p. Drop to 500 Kbps layer on congestion. Alert on packet loss > 5% per meeting.",
        "level": "senior"
      },
      {
        "question": "How would you design simulcast/SVC layers?",
        "answer": "Invariant: each participant receives appropriate quality without transcoding. Publisher sends 3 simulcast layers (180p/360p/720p); SFU selects layer per subscriber bandwidth. SVC (VP9/AV1) is more efficient but harder to implement. Active speaker gets 720p; thumbnails get 180p. At 50M streams, simulcast avoids 50M transcoding jobs.",
        "level": "staff"
      },
      {
        "question": "How would you design screen sharing?",
        "answer": "Invariant: screen content is readable at full resolution. Screen share uses separate simulcast track at higher bitrate (4 Mbps) with content-hint encoding (text-optimized). SFU prioritizes screen share over camera when both active. Recording bot captures screen track separately. Alternative (same encoding as camera) makes text unreadable.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "TURN relay capacity: when NAT traversal fails for 30% of participants, TURN relays 15M streams at 3.5 Mbps each = 52 Tbps through relay servers. Fix: deploy TURN at edge PoPs, prefer SFU-direct paths, scale TURN horizontally. Alert on TURN relay bandwidth > 80% capacity.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: 1:1 MVP",
        "description": "P2P WebRTC with STUN; signaling server only. No recording.",
        "components": ["WebSocket signaling", "STUN server", "Basic WebRTC client"],
        "trigger": "Users need group calls > 2 participants"
      },
      {
        "phase": "Phase 2: SFU at scale",
        "description": "SFU media servers, TURN relay, simulcast. 10M concurrent meetings.",
        "components": ["SFU cluster", "TURN servers", "Simulcast encoding", "Active speaker detection"],
        "trigger": "Bandwidth exceeds 10 Tbps or P2P failure rate > 30%"
      },
      {
        "phase": "Phase 3: Enterprise features",
        "description": "Cloud recording (1.25 PB/day), screen share, 1,000-participant webinars. Edge SFU distribution.",
        "components": ["Recording pipeline", "Edge SFU PoPs", "Webinar mode (receive-only)", "Bandwidth estimation (TWCC)"],
        "trigger": "Recording demand or global latency SLO"
      }
    ],
    "operational": {
      "slos": [
        { "metric": "End-to-end media latency", "target": "< 150ms", "rationale": "Conversational video requires < 150ms one-way for natural interaction" },
        { "metric": "Signaling latency p99", "target": "< 100ms", "rationale": "20M signaling messages/sec; join must feel instant" },
        { "metric": "Meeting join success rate", "target": "> 99.5%", "rationale": "NAT traversal + TURN fallback for 10M concurrent meetings" },
        { "metric": "Video quality (720p)", "target": "> 95% of meeting-minutes at target bitrate", "rationale": "2 Mbps down budget per participant" }
      ],
      "incidents": [
        { "scenario": "SFU node failure mid-meeting", "detection": "SFU health check failure; participant disconnect spike", "mitigation": "Clients reconnect to backup SFU in same region; ICE restart; meeting state in signaling server enables seamless rejoin" },
        { "scenario": "TURN relay exhaustion", "detection": "TURN allocation failures > 5%; relay bandwidth at capacity", "mitigation": "Scale TURN pool; redirect to nearest PoP; degrade to audio-only for affected participants" },
        { "scenario": "Recording pipeline backlog", "detection": "Recording queue depth > 1 hour; S3 upload lag", "mitigation": "Scale recording workers; prioritize paid-tier recordings; temporarily disable recording for free tier" }
      ],
      "costDrivers": ["Edge bandwidth (175 Tbps at peak)", "TURN relay infrastructure", "Recording storage (1.25 PB/day)", "SFU compute (media forwarding CPU)"],
      "multiRegion": "SFU and TURN at edge PoPs near users (latency < 50ms to nearest SFU). Signaling servers regional. Recording uploaded to nearest object store region."
    }
  } as any,
  title: "Design a Video Conferencing System (like Zoom)",
  order: 83,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming meeting size, recording, and breakout room scope with your interviewer. Ask whether you are designing signaling only or the full media plane including SFU topology, drawing from the real-time patterns in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket & DNS</Link>.</p>
          <ul>
            <li>One-on-one and group video/audio calls (up to 1,000 participants)</li>
            <li>Screen sharing with annotation support</li>
            <li>Real-time chat during calls (text, file sharing)</li>
            <li>Meeting scheduling with calendar integration</li>
            <li>Meeting recording with cloud storage and playback</li>
            <li>Virtual backgrounds, noise cancellation</li>
            <li>Breakout rooms for large meetings</li>
            <li>Waiting room with host admission control</li>
            <li>Raise hand, reactions, polls during meetings</li>
            <li>Join via browser (WebRTC), desktop app, or phone (PSTN dial-in)</li>
            <li>End-to-end encryption for 1:1 calls</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about glass-to-glass latency and the signaling vs media split. Call out sub-150 ms as the target and why UDP/SRTP never touches the signaling hot path.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: &lt; 150ms glass-to-glass for acceptable experience; &lt; 400ms tolerable</li>
            <li><strong>High Availability</strong>: 99.99%: outages during calls are catastrophic</li>
            <li><strong>Scalability</strong>: 100M+ concurrent users, 10M+ concurrent meetings</li>
            <li><strong>Adaptive Quality</strong>: Gracefully degrade on poor networks</li>
            <li><strong>Global</strong>: Edge servers in 50+ regions to minimize round-trip</li>
            <li><strong>Reliability</strong>: No dropped frames under normal conditions; reconnect within 2 seconds</li>
            <li><strong>Security</strong>: E2E encryption for 1:1, TLS for group calls</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Run this math before you size SFU clusters. Concurrent meetings and streams per meeting tell you media bandwidth: at peak, signaling is lightweight compared to 175 Tbps of RTP forwarding.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: separate signaling (WebSocket/TCP) from media (UDP/SRTP); interviewers conflate these, so draw two planes explicitly.</p>
          </div>

          <p>
            Walk your interviewer through the signaling vs media split first. Participants connect to signaling servers over WebSocket for session orchestration (join, SDP exchange, ICE candidate trickling, and meeting controls), then exchange media directly with SFU nodes via UDP/SRTP. TURN relays kick in only when NAT traversal fails; recording bots join as invisible participants on the SFU. In this design, I draw these as two completely separate planes.
          </p>
          <p>
            The interview hinges on separating signaling (reliable TCP, 20M messages/sec) from media (loss-tolerant UDP,
            175 Tbps at peak). At 10M concurrent meetings and 50M streams, the diagram below shows how clients discover
            their SFU assignment through signaling while media never touches the signaling hot path.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Next we walk through each box on the diagram. Video conferencing is two systems pretending to be one: a lightweight signaling plane for session state and a
            heavyweight media plane for real-time RTP forwarding. Signaling never touches video packets; the SFU forwards
            without decode/encode. The sections below walk through join flow, breakout rooms, PSTN bridging, topology
            choices, and the adaptations that keep 720p smooth on a congested home Wi-Fi link.
          </p>
          <section>
            <h3>Signaling Server: Session Orchestration</h3>
            <p>
              Signaling is entirely separate from media transport. Clients open a persistent WebSocket to the signaling
              cluster for join/leave, SDP offer/answer exchange, ICE candidate trickling, and meeting controls. At 20M
              signals/sec the signaling tier is stateful but lightweight because it never touches RTP packets. Redis holds
              ephemeral meeting state (participant list, SFU assignment, TURN credentials) with sub-second TTL refresh.
            </p>
            <p>
              Join flow: client calls REST <code>POST /join</code> → receives JWT + assigned SFU endpoint → opens
              WebSocket → sends <code>join</code> with SDP offer → signaling forwards to SFU → SFU returns SDP answer
              → ICE candidates trickle bidirectionally until media path establishes over UDP/SRTP (or TURN relay).
            </p>
          </section>

          <section>
            <h3>Breakout Rooms</h3>
            <p>
              Breakout rooms are logical sub-meetings spawned from a parent webinar. The host assigns participants to
              room buckets; signaling updates each client&apos;s <code>meeting_id</code> and triggers ICE restart on a
              new SFU shard. Parent meeting state is preserved in Redis so participants can be recalled atomically.
              Recording and chat scope to the active room, and returning to the main session is another signaling-driven
              SFU reassignment, not a full page reload.
            </p>
            <CodeBlock language="text" code={`Host: POST /api/meetings/{id}/breakout
  { "rooms": 4, "assignment": "manual" | "random", "duration_minutes": 15 }

Signaling broadcasts to each participant:
  { "type": "breakout_assign", "room_id": "br-2", "sfu_endpoint": "sfu-us-east-7...", "token": "..." }

On recall:
  { "type": "breakout_close", "return_sfu": "sfu-us-east-3...", "main_meeting_id": "m_123" }

State in Redis:
  breakout:{parent_meeting_id} → Hash { room_id → [user_ids], timer_expires_at }`} />
          </section>

          <section>
            <h3>PSTN Dial-In (SIP Gateway)</h3>
            <p>
              Phone participants cannot run WebRTC in a browser; instead, they connect via a SIP/PSTN media gateway that bridges
              the PSTN leg to the SFU as a synthetic participant. The gateway decodes G.711 audio from the phone network,
              transcodes to Opus, and injects into the SFU mix path. Dial-in numbers map to meeting PINs; DTMF tones
              authenticate the caller. This is where MCU-style mixing sometimes appears even in SFU-first architectures:
              one PSTN leg still needs transcoding, but only for phone participants, not the entire meeting.
            </p>
            <CodeBlock language="text" code={`PSTN join flow:
  1. User dials +1-800-xxx-xxxx, enters meeting PIN via DTMF
  2. SIP gateway validates PIN → looks up meeting_id in PostgreSQL
  3. Gateway registers as synthetic participant "Phone User" on SFU
  4. Audio: PSTN (G.711 64 Kbps) ↔ gateway ↔ Opus ↔ SFU ↔ other participants

Capacity: ~5K concurrent PSTN legs per gateway cluster; scale horizontally by region
Latency budget: PSTN adds ~100-200ms one-way vs native WebRTC`} />
          </section>

          <section>
            <h3>Why SFU Over MCU and Mesh?</h3>
            <p>
              Topology choice drives both cost and latency. Mesh works for 1:1 but explodes to N² streams; MCU collapses
              upload to one stream but forces the server to decode and re-encode every participant. SFU forwards packets
              without transcoding: the pattern Zoom, Meet, and Teams all use for group calls.
            </p>
            <ContentTable
              headers={["Topology", "Pros", "Cons", "Use When"]}
              rows={[
                { topo: "Mesh", pros: "No server cost, lowest latency for 1:1", cons: "N² streams, unscalable past 4-5 users", use: "1:1 calls" },
                { topo: "MCU", pros: "Client uploads 1, downloads 1 stream", cons: "Massive server CPU (decode+encode), no per-client quality", use: "Legacy telephony" },
                { topo: "SFU ✅", pros: "Low server CPU (no decode), per-client quality selection, simulcast", cons: "More downstream bandwidth than MCU", use: "2+ participant calls" },
              ]}
            />
            <p>
              SFU wins at scale because the server never decodes (roughly 10x less CPU than MCU), simulcast lets each
              receiver get an appropriate quality layer, and the SFU can forward only active speakers instead of every
              participant&apos;s full stream.
            </p>
          </section>

          <section>
            <h3>Simulcast &amp; SVC</h3>
            <p>
              Receivers on 3G and gigabit fiber cannot share one bitrate. Simulcast sends three independent encodes
              (180p / 720p / 1080p); the SFU picks the right layer per subscriber. SVC achieves a similar outcome with
              a single layered bitstream, which is more bandwidth-efficient but harder to implement across codec vendors.
            </p>
            <p><strong>Simulcast (used by most)</strong>: Sender encodes 3 independent streams (High: 1080p @ 2.5 Mbps, Medium: 720p @ 1 Mbps, Low: 180p @ 150 Kbps). SFU selects per receiver: active speaker gets High from speaker, Low from others; gallery view gets Medium from all; mobile on 3G gets Low.</p>
            <p><strong>SVC</strong>: Single layered stream (base + enhancement layers). SFU drops upper layers for constrained receivers. Advantage: single encode, seamless quality transitions. Used by Google Meet (VP9-SVC), Zoom (newer versions).</p>
          </section>

          <section>
            <h3>SFU Architecture &amp; Cascading</h3>
            <p>
              Each meeting pins to a primary SFU with a hot-standby that already holds participant state. For global
              meetings, regional SFU nodes cascade streams so each video track crosses a region boundary exactly once, resulting in
              30 Mbps inter-region relay vs 870 Mbps if every participant connected directly.
            </p>
            <p>Each meeting has a primary SFU and hot-standby. Hot-standby receives participant list + ICE candidates from signaling. On primary failure: signaling detects (heartbeat miss, &lt; 3 sec), signals clients to reconnect to backup, clients perform ICE restart (~1-2 sec).</p>
            <p><strong>Multi-region cascading</strong>: Meeting with participants in US-East, EU-West, APAC → SFU-US-East, SFU-EU-West, SFU-APAC each fan-out locally. Each stream crosses region ONCE via SFU-to-SFU relay. Bandwidth: 30 Mbps inter-region vs 870 Mbps if all direct (29x saving).</p>
          </section>

          <section>
            <h3>Network Quality Adaptation</h3>
            <p>
              Video quality must degrade gracefully before the call drops entirely. Clients monitor packet loss and RTT,
              then step down resolution; FEC adds redundant packets for recovery without retransmission, and NACK requests
              retransmission from the SFU jitter buffer only when RTT stays under 100 ms.
            </p>
            <p>Client monitors packet loss, RTT, and available bandwidth. Loss &lt; 2% → 1080p 30fps. Loss 2-5% → 720p. Loss 5-10% → 360p 15fps. Loss &gt; 10% → audio-only. <strong>FEC</strong>: Send redundant packets (10% overhead) for recovery without retransmission. <strong>NACK</strong>: Request retransmission from SFU jitter buffer (only useful if RTT &lt; 100ms).</p>
          </section>

          <section>
            <h3>Large Meeting Optimization (1000+ participants)</h3>
            <p>
              A thousand WebRTC connections per client is impossible; webinar mode tiers participants so only active
              speakers maintain full-duplex media while passive viewers consume a CDN HLS stream with a 5 to 10 second delay.
            </p>
            <p>Tiered architecture: Tier 1 Speakers (5-10) → Full SFU mesh, send+receive video. Tier 2 Active participants → Receive video, can unmute. Tier 3 Viewers → Receive-only via CDN (HLS, 5-10s delay). Reduces from 1000 WebRTC connections to ~10 WebRTC + 990 CDN viewers.</p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>REST APIs</h3>
            <CodeBlock language="text" code={`POST   /api/meetings                        → Create/schedule meeting
GET    /api/meetings/{meeting_id}           → Get meeting details
POST   /api/meetings/{meeting_id}/join      → Join meeting (get SFU endpoint)
POST   /api/meetings/{meeting_id}/record    → Start/stop recording
POST   /api/meetings/{meeting_id}/breakout  → Create breakout rooms`} />
          </section>
          <section>
            <h3>WebSocket Signaling Protocol</h3>
            <CodeBlock language="json" code={`// Join meeting
{ "type": "join", "meeting_id": "m_123", "token": "jwt...", "media": {"audio": true, "video": true} }

// SDP Offer/Answer (WebRTC handshake)
{ "type": "offer", "sdp": "v=0...", "target": "sfu" }
{ "type": "answer", "sdp": "...", "from": "sfu" }

// ICE candidate exchange
{ "type": "ice_candidate", "candidate": "candidate:... udp ...", "sdpMid": "0" }

// Meeting controls
{ "type": "mute", "target_user": "u_456", "media": "audio" }
{ "type": "raise_hand" }
{ "type": "screen_share_start", "stream_id": "screen_1" }

// Participant events (server → client)
{ "type": "participant_joined", "user": {"id": "u_789", "name": "Alice"} }
{ "type": "active_speaker", "user_id": "u_456" }`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL</h3>
            <CodeBlock language="sql" code={`CREATE TABLE meetings (
    meeting_id      UUID PRIMARY KEY,
    host_id         UUID NOT NULL,
    title           TEXT,
    scheduled_start TIMESTAMPTZ,
    actual_start    TIMESTAMPTZ,
    actual_end      TIMESTAMPTZ,
    status          TEXT DEFAULT 'scheduled',
    password        TEXT,
    settings        JSONB,
    max_participants INT DEFAULT 100,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE meeting_participants (
    meeting_id   UUID REFERENCES meetings(meeting_id),
    user_id      UUID,
    display_name TEXT,
    join_time    TIMESTAMPTZ,
    leave_time   TIMESTAMPTZ,
    role         TEXT DEFAULT 'participant',
    PRIMARY KEY (meeting_id, user_id, join_time)
);`} />
          </section>
          <section>
            <h3>Redis: Active Meeting State</h3>
            <CodeBlock language="text" code={`HSET meeting:active:{meeting_id} host "u_123" sfu_endpoint "sfu-us-east-3.zoom.us:443" participant_count 15
ZADD meeting:participants:{meeting_id} {join_timestamp} {user_id}
SET turn:alloc:{user_id}:{meeting_id} "turn-server-17:3478" EX 3600`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Call-quality telemetry and chat archives ride a separate async bus; Kafka is never on the media hot path.
              SFU nodes and client SDKs fire-and-forget quality metrics so ops can alert on regional packet-loss spikes
              without adding latency to RTP forwarding.
            </p>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <section>
            <h3>SFU Failure Recovery</h3>
            <p>Each meeting has a primary SFU and hot-standby. On primary failure: signaling detects (heartbeat miss, &lt; 3 sec), signals all clients to reconnect to backup, clients perform ICE restart (~1-2s). &quot;Warm&quot; SFU optimization: standby already has ICE candidates cached → skip full ICE negotiation → reconnect in &lt; 1 sec.</p>
          </section>

          <section>
            <h3>End-to-End Encryption (E2E)</h3>
            <p>Challenge: SFU needs RTP headers for routing but shouldn&apos;t decrypt media. Solution: Insertable Streams API (SFrame): client encrypts media payload before RTP encoding. RTP headers remain unencrypted for routing. Key exchange via Diffie-Hellman over signaling channel. Limitation: only works for small meetings, recording impossible without trusted recorder, server-side features must be client-side.</p>
          </section>

          <section>
            <h3>Recording Architecture</h3>
            <p>Recording bot joins as invisible participant on SFU, receives all streams, performs real-time compositing (active speaker layout or gallery view), writes chunks to local SSD. On meeting end: upload to S3, trigger transcoding via a dedicated <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link>, and generate searchable transcripts via speech-to-text.</p>
          </section>

          <section>
            <h3>Noise Cancellation & Virtual Background</h3>
            <p>Run ML models locally on client (RNNoise for audio, MediaPipe for segmentation). Client-side processing: no server involvement, privacy preserved. GPU acceleration via WebGPU/WebGL.</p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Why WebRTC Specifically?</h3>
            <p>WebRTC provides: NAT traversal (ICE/STUN/TURN), encrypted media (SRTP/DTLS), adaptive bitrate (built-in bandwidth estimation), codec negotiation (H.264/VP8/VP9/AV1 via SDP), browser-native (no plugins), and sub-second latency. Alternative: custom UDP protocol (Zoom&apos;s original approach): even lower latency but doesn&apos;t work in browsers without plugin.</p>
          </section>
          <section>
            <h3>Meeting Quality Monitoring</h3>
            <p>Every 5 seconds, each client reports packet loss, jitter, RTT, resolution, CPU usage, encode time, and available bandwidth. Backend aggregates in ClickHouse for real-time dashboards, alerts (if &gt; 20% participants have poor quality), regional analysis, and historical 95th percentile quality by region.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Signaling (WebSocket) separate from media (UDP/SRTP) (8 min)</li>
                  <li>SFU forwards streams; MCU only for legacy clients (9 min)</li>
                  <li>TURN relay only when NAT traversal fails (8 min)</li>
                </ul>
              </li>
              <li>Separate signaling (WebSocket over TCP, which must be reliable) from media transport (UDP/SRTP, loss-tolerant); interviewers expect this split immediately.</li>
              <li>Walk through signaling join: REST token → WebSocket SDP/ICE exchange → SFU media path; signaling at 20M msg/sec stays off the media hot path.</li>
              <li>Cover breakout rooms: signaling reassigns participants to sub-meeting SFU shards; parent state in Redis enables atomic recall.</li>
              <li>Explain PSTN dial-in via SIP gateway, where the phone leg transcodes G.711 to Opus and joins the SFU as a synthetic participant.</li>
              <li>Recommend SFU over mesh and MCU for 2+ participants: server forwards packets without decode/encode, enabling simulcast and per-client quality selection.</li>
              <li>Explain simulcast: sender encodes 3 layers (1080p/720p/180p); SFU forwards the appropriate layer per receiver based on bandwidth estimation and <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link>.</li>
              <li>Regional SFU cascading for global meetings, ensuring each stream crosses a region boundary once via SFU-to-SFU relay, not N² direct connections.</li>
              <li>Large meetings (1000+): tier active speakers on WebRTC, route passive viewers through CDN (HLS) to cap connection count.</li>
              <li>Network adaptation: packet loss thresholds trigger resolution downgrade; FEC and NACK for recovery; audio-only fallback above 10% loss.</li>
              <li>Common pitfall: choosing MCU because clients upload only one stream, even though the server must decode and re-encode N streams, making CPU the bottleneck at scale.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>P2P (Mesh) vs SFU vs MCU: Media Routing Architecture</h3>
            <p>Video conferencing trades media quality against bandwidth; SFU selective forwarding vs MCU transcoding is the central decision.</p>
            <p><strong>P2P (Mesh)</strong>: Zero server cost, true E2E encryption. Client upload = N-1 streams. Fails at &gt; 4-5 participants (bandwidth explosion). Use for 1:1 calls.</p>
            <p><strong>SFU ⭐</strong>: Client upload = 1 stream (fixed). Server just forwards packets (no transcoding). Near-realtime (&lt; 150ms). Client download still scales with N (at 100 participants → 99 streams). Use for 2-1000 participants.</p>
            <p><strong>MCU</strong>: Client download = 1 stream (works on weak devices). Server compute: N decoders + N encoders per meeting (EXPENSIVE). Adds 500-1000ms latency. Use for PSTN integration and weak-client meetings.</p>
            <p><strong>Zoom&apos;s hybrid</strong>: &lt; 25 participants → SFU (high quality). &gt; 25 participants → MCU for compositing. Large webinars → MCU for panelists, SFU for attendees.</p>
          </section>

          <section>
            <h3>UDP vs TCP for Media Transport</h3>
            <p>TCP retransmits lost packets, which blocks subsequent packets → audio/video FREEZES for 100-300ms.</p>
            <p style={{ marginTop: "1rem" }}><strong>UDP with custom loss handling</strong>: FEC or just skip! Lost video packet = one macroblock corrupted for 1 frame (barely noticeable). Lost audio (20ms) → PLC fills in (inaudible). Opus codec has built-in FEC.</p>
            <p style={{ marginTop: "1rem" }}><strong>Rule</strong>: Use UDP with application-level FEC and PLC for media. Use TCP/QUIC for signaling (must be reliable).</p>
          </section>

          <section>
            <h3>Simulcast: Serving All Clients at Their Optimal Quality</h3>
            <p>Each sender encodes 3 resolutions simultaneously (180p, 360p, 720p). SFU forwards appropriate layer per receiver based on bandwidth estimation (RTCP feedback). Sender uploads ~50% more (2.2 Mbps vs 1.5 Mbps). Benefit: each receiver gets optimal quality. SVC alternative: single layered bitstream, one upload stream, but more complex codec. VP9/AV1 support SVC natively. Zoom uses simulcast (H.264 compatibility).</p>
          </section>
        </div>
      ),
    },
  ],
};
