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
  { metric: "Total bandwidth", calculation: "50M x 2 Mbps down + 50M x 1.5 Mbps up", value: "100 Tbps down + 75 Tbps up = 175 Tbps aggregate → Edge distribution critical" },
  { metric: "Recording storage / day", calculation: "5M recorded meetings/day x 30 min x 500 MB/hr", value: "1.25 PB/day" },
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
  quickCard: {
    kind: "hld",
    archetype: "Two planes. WebSocket signaling sets up sessions, while UDP/SRTP media flows through SFUs that forward streams without transcoding and pick a layer per receiver.",
    decisions: [
      { choice: "SFU over MCU and mesh", why: "An SFU forwards packets without decoding. An MCU needs N decoders and N encoders per meeting, and mesh grows as N squared." },
      { choice: "Simulcast with 180p, 720p and 1080p layers", why: "The SFU picks a layer per subscriber from bandwidth feedback, so no per-stream server transcoding is needed." },
      { choice: "UDP with FEC and PLC for media, TCP WebSocket for signaling", why: "TCP head-of-line blocking causes 100-300ms freezes under loss. Only join, SDP and ICE traffic needs reliable delivery." },
      { choice: "ICE with STUN first and TURN as the fallback", why: "Symmetric NAT breaks direct paths. TURN relays are bandwidth heavy, so they sit at edge PoPs." },
      { choice: "Webinar tiering for 1,000 participants", why: "About 10 speakers stay on WebRTC and about 990 viewers watch a CDN HLS stream with a 5 to 10 second delay." },
    ],
    numbers: [
      { label: "concurrent meetings", value: "10M" },
      { label: "concurrent media streams", value: "50M" },
      { label: "aggregate edge bandwidth", value: "175 Tbps" },
      { label: "glass-to-glass latency target", value: "< 150ms" },
    ],
    failures: [
      { what: "TURN relay exhaustion", fix: "If 30% of participants need relays, about 52 Tbps flows through TURN. Scale the pool, use edge PoPs, and degrade to audio-only if needed." },
      { what: "SFU node dies mid-meeting", fix: "Signaling sees the missed heartbeat in under 3 sec and clients ICE-restart onto the hot standby in about 1 to 2 sec." },
      { what: "Recording pipeline backlog", fix: "Scale recording workers, prioritize paid-tier recordings, and temporarily disable recording for the free tier." },
    ],
    followUps: [
      "Participants sit in US-East, EU-West and APAC. How do they share one meeting without N squared links?",
      "Why not carry media over TCP, and what do FEC and NACK do on a lossy link?",
      "How does a phone caller join through PSTN, and where does the transcoding happen?",
    ],
  },
  category: "realtime-systems",
  difficulty: "hard",
  companies: ["Zoom", "Microsoft", "Google", "Cisco"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "03-network-protocols-http-grpc-websocket-dns", "14-load-balancing-algorithms", "04-scaling-0-to-1m-users", "39-real-time-delivery-websocket-sse-and-polling"],
  seniorDepth: {
    "slug": "83-video-conferencing-zoom",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Signaling (WebSocket) is separate from media (UDP/SRTP). SFU forwards streams. MCU is reserved for legacy interoperability.",
      "arch50": "10M concurrent meetings, 50M streams, 175 Tbps bandwidth. TURN for NAT traversal.",
      "arch75": "Simulcast 3 layers, REMB/TWCC bandwidth estimation, 1.25 PB/day recording storage."
    },
    "preamble": {
      "prompt": "Design a video conferencing system like Zoom supporting 10M concurrent meetings with 50M media streams, 175 Tbps total bandwidth, and sub-150ms end-to-end latency.",
      "clarifyingQuestions": [
        {
          "question": "SFU (forward streams) or MCU (mix audio/video server side)?",
          "why": "SFU scales with the amount of media it forwards and keeps publisher upload to one stream per sender. MCU requires server side decode and encode for each participant and is useful for legacy SIP clients."
        },
        {
          "question": "P2P fallback for 1:1 calls or always through SFU?",
          "why": "P2P can eliminate roughly half of the media relay traffic generated by an SFU for a 1:1 call, but direct connectivity can fail behind symmetric NAT without TURN."
        },
        {
          "question": "Recording in scope: cloud-side or client side?",
          "why": "Assuming 5M recorded meetings/day, 1.25 PB/day requires a dedicated ingest pipeline, object storage, and transcoding farm."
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
        "175 Tbps peak edge bandwidth. Cloud recording storage is 1.25 PB/day.",
        "< 150ms glass-to-glass latency. Availability target is 99.99% on join and media paths."
      ]
    },
    "probes": [
      {
        "question": "How would you design SFU vs MCU media servers?",
        "answer": "Invariant: every participant sees active speakers without server mixing. SFU receives N participant streams and forwards the selected streams needed by each client, such as the active speaker and thumbnails. At 50M concurrent participant streams, 2 Mbps down is 100 Tbps downstream and 1.5 Mbps up is 75 Tbps upstream, for 175 Tbps of aggregate edge bandwidth. MCU mixes server side and can become CPU bound as participant count grows because every participant media stream must be decoded and encoded. Alert on SFU egress bandwidth per node.",
        "level": "senior"
      },
      {
        "question": "How would you design WebRTC data channels?",
        "answer": "Invariant: chat and screen-share metadata are delivered independently from the media path, with ordering guarantees chosen per message type. Use an ordered data channel when the application requires reliable in-order delivery, and an unordered channel when latency matters more than ordering. WebRTC data channels use SCTP over DTLS and remain separate from SRTP media. The signaling server coordinates SDP exchange through WebSocket at 20M signals/sec. Data channels can carry chat and file-share metadata, while media uses dedicated UDP ports. Sending media over a reliable byte stream can introduce head of line blocking delays under packet loss.",
        "level": "senior"
      },
      {
        "question": "How would you design bandwidth estimation (REMB/TWCC)?",
        "answer": "Invariant: video quality adapts to available bandwidth without excessive packet loss. TWCC lets the receiver report transport feedback so the sender can adjust bitrate. REMB lets the receiver advertise an estimated maximum bitrate to the sender. Target 2 Mbps down + 1.5 Mbps up for 720p. On congestion, cap the selected video stream at around 500 Kbps before falling back further. Alert on packet loss > 5% per meeting.",
        "level": "senior"
      },
      {
        "question": "How would you design simulcast/SVC layers?",
        "answer": "Invariant: each participant receives appropriate quality without transcoding. The publisher sends 3 simulcast layers (180p/720p/1080p), and the SFU selects the appropriate layer for each subscriber based on available bandwidth. SVC (VP9/AV1) can reduce redundant publisher encodes but is harder to implement consistently. The active speaker gets the selected higher quality layer, while thumbnails get 180p. At 50M concurrent participant streams, simulcast avoids a corresponding fleet of 50M server-side transcoding jobs.",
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
        "description": "P2P WebRTC with STUN. Signaling server only. No recording.",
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
        { "metric": "End-to-end media latency", "target": "< 150ms", "rationale": "The glass-to-glass budget must stay below 150ms to support natural interactive conversation" },
        { "metric": "Signaling latency p99", "target": "< 100ms", "rationale": "20M signaling messages/sec. Join must feel instant" },
        { "metric": "Meeting join success rate", "target": "> 99.5%", "rationale": "NAT traversal + TURN fallback for 10M concurrent meetings" },
        { "metric": "Video quality (720p)", "target": "> 95% of meeting-minutes at target bitrate", "rationale": "2 Mbps down budget per participant" }
      ],
      "incidents": [
        { "scenario": "SFU node failure mid-meeting", "detection": "SFU health check fails and participant disconnects spike", "mitigation": "Clients reconnect to a backup SFU in the same region. They perform an ICE restart. Meeting state in the signaling server enables seamless rejoin" },
        { "scenario": "TURN relay exhaustion", "detection": "TURN allocation failures > 5% or relay bandwidth reaches capacity", "mitigation": "Scale the TURN pool. Redirect clients to the nearest PoP. Degrade affected participants to audio-only when necessary" },
        { "scenario": "Recording pipeline backlog", "detection": "Recording queue depth > 1 hour or S3 upload lag", "mitigation": "Scale recording workers. Prioritize paid-tier recordings. Temporarily disable recording for the free tier" }
      ],
      "costDrivers": ["Edge bandwidth (175 Tbps at peak)", "TURN relay infrastructure", "Recording storage (1.25 PB/day)", "SFU compute (media forwarding CPU)"],
      "multiRegion": "SFU and TURN at edge PoPs near users (latency < 50ms to nearest SFU). Signaling servers regional. Recording uploaded to nearest object store region."
    }
  },
  title: "Design a Video Conferencing System (like Zoom)",
  order: 83,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming meeting size, recording, and breakout room scope with your interviewer. The stated scale assumes 10M concurrent meetings, 50M concurrent participant streams, and up to 1,000 participants in a meeting. Ask whether you are designing signaling only or the full media plane including SFU topology, drawing from the real time patterns in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket & DNS</Link>.</p>
          <ul>
            <li>1:1 and group video/audio calls (up to 1,000 participants)</li>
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
          <p>Your interviewer will care most about glass-to-glass latency and the signaling versus media split. Call out sub-150 ms as the target and explain why UDP/SRTP never touches the signaling hot path.</p>
          <ul>
            <li><strong>Ultra Low Latency</strong>: &lt; 150ms glass-to-glass for acceptable experience. &lt; 400ms is tolerable</li>
            <li><strong>High Availability</strong>: 99.99%. Active calls should continue through partial failures.</li>
            <li><strong>Scalability</strong>: 100M+ concurrent connected users, 10M+ concurrent meetings, 50M concurrent media participants, and up to 1,000 participants in a meeting</li>
            <li><strong>Adaptive Quality</strong>: Gracefully degrade on poor networks</li>
            <li><strong>Global</strong>: Edge servers in 50+ regions to minimize round-trip latency</li>
            <li><strong>Reliability</strong>: No dropped frames under normal conditions. Reconnect within 2 seconds</li>
            <li><strong>Security</strong>: E2E encryption for 1:1 calls. Use DTLS-SRTP for group media and TLS for HTTP/WebSocket signaling.</li>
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
          <p>Run this math before you size SFU clusters. Concurrent meetings and streams per meeting determine the media bandwidth budget. At peak, signaling is lightweight compared with 175 Tbps of RTP forwarding. The recording estimate assumes 5M recorded meetings per day, each lasting 30 minutes at 500 MB per hour.</p>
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
            <p className="text-sm text-muted">In the room: separate signaling (WebSocket/TCP) from media (UDP/SRTP). Draw the two planes explicitly because they have different latency and reliability requirements.</p>
          </div>

          <p>
            Walk your interviewer through the signaling versus media split first. Participants connect to signaling servers over WebSocket for session orchestration such as join, SDP exchange, ICE candidate trickling, and meeting controls. They then exchange media with SFU nodes over UDP/SRTP. TURN relays are used when NAT traversal fails. Recording bots join the SFU as invisible participants and consume the required media tracks. In this design, these are two separate planes.
          </p>
          <p>
            The interview hinges on separating signaling from media. Signaling uses reliable transport and carries 20M messages/sec, while media uses loss-tolerant UDP/SRTP and carries 175 Tbps at peak. At 10M concurrent meetings and 50M streams, clients discover their SFU assignment through signaling, while media never touches the signaling hot path.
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
          <section>
            <h3>Overview</h3>
            <p>Video conferencing has two distinct planes. The signaling plane manages session state, while the media plane carries real time RTP forwarding. Signaling does not carry video packets, and the SFU forwards media without decoding or encoding. The sections below cover join flow, NAT traversal, breakout rooms, PSTN bridging, topology choices, and network adaptation.</p>
          </section>
          <section>
            <h3>Signaling Server: Session Orchestration</h3>
            <p>
              Signaling is entirely separate from media transport. Clients open a persistent WebSocket to the signaling
              cluster for join and leave events, SDP offer and answer exchange, ICE candidate trickling, and meeting controls.
              At 20M signals/sec the signaling tier is stateful but lightweight because it never touches RTP packets. Redis
              holds ephemeral meeting state such as the participant list, SFU assignment, and TURN credentials with a
              short TTL that is refreshed while the meeting is active.
            </p>
            <p>
              The join flow starts with a REST <code>POST /join</code> call. The response contains a signaling token, an assigned SFU
              endpoint, and ICE server configuration. The client then opens the WebSocket, sends a <code>join</code> message
              with its SDP offer, and receives an SDP answer through signaling. ICE candidates are exchanged in both directions
              until the media path is established over UDP/SRTP or a TURN relay.
            </p>
          </section>

          <section>
            <h3>NAT Traversal: ICE, STUN, and TURN</h3>
            <p>After signaling exchanges SDP, the client and SFU establish the media path through ICE. STUN provides server reflexive candidates so the endpoints can discover reachable public addresses. ICE connectivity checks select a viable candidate pair. When direct connectivity fails, especially behind restrictive or symmetric NAT, the client falls back to a TURN relay. TURN allocation state is kept with short lived credentials so relay access is scoped to the meeting.</p>
            <p>The scaling concern is relay bandwidth. If NAT traversal fails for 30% of participants, TURN relays 15M streams at 3.5 Mbps each, which is about 52.5 Tbps through relay infrastructure, rounded to roughly 52 Tbps at the stated planning precision. Deploy TURN at edge PoPs, prefer SFU direct paths whenever possible, and scale relay capacity horizontally.</p>
          </section>

          <section>
            <h3>Breakout Rooms</h3>
            <p>
              Breakout rooms are logical submeetings spawned from a parent webinar. The host assigns participants to
              room buckets. Signaling updates each client&apos;s <code>meeting_id</code> and triggers an ICE restart on a
              new SFU shard. Parent meeting state is preserved in Redis so participants can be recalled atomically.
              Recording and chat are scoped to the active room. Returning to the main session is another
              signaling-driven SFU reassignment, not a full page reload.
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
              Phone participants cannot run WebRTC in a browser. They connect through a SIP/PSTN media gateway that
              bridges the PSTN leg to the SFU as a synthetic participant. The gateway decodes G.711 audio from the phone
              network, transcodes it to Opus, and injects it into the SFU media path. Dial-in numbers map to meeting PINs,
              and DTMF tones authenticate the caller. This is where MCU-style processing can appear in an SFU-first
              architecture. Only the phone leg needs transcoding rather than the entire meeting.
            </p>
            <CodeBlock language="text" code={`PSTN join flow:
  1. User dials +1-800-xxx-xxxx, enters meeting PIN via DTMF
  2. SIP gateway validates PIN → looks up meeting_id in PostgreSQL
  3. Gateway registers as synthetic participant "Phone User" on SFU
  4. Audio: PSTN (G.711 64 Kbps) ↔ gateway ↔ Opus ↔ SFU ↔ other participants

Capacity: ~5K concurrent PSTN legs per gateway cluster. Scale horizontally by region.
Latency budget: PSTN adds ~100-200ms one-way vs native WebRTC`} />
          </section>

          <section>
            <h3>Why SFU Over MCU and Mesh?</h3>
            <p>
              Topology choice drives both cost and latency. Mesh works for 1:1, but peer connections grow as N². MCU
              reduces each client to one upload and one download stream, but the server must decode and re-encode the
              participants. SFU forwards packets without transcoding, which allows per-subscriber quality selection.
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
              SFU is attractive for group calls because the server forwards packets without decoding or encoding.
              Simulcast lets each receiver get an appropriate quality layer, and the SFU can forward selected streams
              rather than every available stream. In comparable workloads, this can use roughly 10x less media processing
              CPU than an MCU, although the exact ratio depends on codecs and meeting size.
            </p>
          </section>

          <section>
            <h3>Simulcast &amp; SVC</h3>
            <p>
              Receivers on 3G and gigabit fiber cannot share one bitrate. Simulcast sends three independent encodes
              (180p / 720p / 1080p), and the SFU picks the right layer per subscriber. SVC achieves a similar outcome
              with a single layered bitstream. It can use bandwidth more efficiently, but it is harder to implement
              consistently across codec vendors.
            </p>
            <p><strong>Simulcast</strong>: Sender encodes 3 independent streams (High: 1080p @ 2.5 Mbps, Medium: 720p @ 1 Mbps, Low: 180p @ 150 Kbps). The SFU selects a layer for each receiver. An active speaker can receive High from the speaker and Low from others. Gallery view can receive Medium from all, and mobile on 3G can receive Low.</p>
            <p><strong>SVC</strong>: Single layered stream (base + enhancement layers). SFU drops upper layers for constrained receivers. Advantage: single encode, seamless quality transitions. VP9 and AV1 can support SVC. Product deployments vary by codec and platform.</p>
          </section>

          <section>
            <h3>SFU Architecture &amp; Cascading</h3>
            <p>
              Each meeting pins to a primary SFU with a hot standby that already holds participant state. For global
              meetings, regional SFU nodes cascade streams so each video track crosses a region boundary exactly once.
              In the representative scenario below, this results in 30 Mbps of inter-region relay versus 870 Mbps if every
              participant connected directly.
            </p>
            <p>Each meeting has a primary SFU and a hot standby. The standby receives the participant list and ICE candidates from signaling. On primary failure, signaling detects the heartbeat miss in &lt; 3 sec, signals clients to reconnect to the backup, and clients perform an ICE restart in about 1 to 2 sec.</p>
            <p><strong>Multi-region cascading</strong>: A meeting with participants in US-East, EU-West, and APAC uses SFU-US-East, SFU-EU-West, and SFU-APAC. Each region fans out locally, so each stream crosses a region boundary once through an SFU to SFU relay. Bandwidth is 30 Mbps inter-region versus 870 Mbps if all participants connected directly, which is a 29x saving.</p>
          </section>

          <section>
            <h3>Network Quality Adaptation</h3>
            <p>
              Video quality must degrade gracefully before the call drops entirely. Clients monitor packet loss and RTT
              and then step down resolution when network conditions deteriorate. FEC adds redundant packets for recovery
              without retransmission. NACK requests retransmission from the SFU jitter buffer only when RTT stays under 100 ms.
            </p>
            <p>Client monitors packet loss, RTT, and available bandwidth. Loss &lt; 2% maps to 1080p 30fps. Loss 2-5% maps to 720p. Loss 5-10% maps to 360p 15fps. Loss &gt; 10% maps to audio-only. <strong>FEC</strong> sends redundant packets (10% overhead) for recovery without retransmission. <strong>NACK</strong> requests retransmission from the SFU jitter buffer and is useful only if RTT &lt; 100ms.</p>
          </section>

          <section>
            <h3>Large Meeting Optimization (1,000 participants)</h3>
            <p>
              A thousand WebRTC connections per client is impractical. Webinar mode keeps a small set of active speakers on the interactive SFU path, while passive viewers consume a CDN HLS stream with a 5 to 10 second delay. Viewers can be promoted to the interactive speaker role without changing the overall architecture.
            </p>
            <p>Tiered architecture: Tier 1 Speakers (5-10) use full SFU send and receive video. Tier 2 Viewers receive the webinar stream through CDN HLS with a 5-10s delay and can be promoted to an interactive speaker role when needed. In the representative 1,000 participant case, keeping about 10 speakers on WebRTC leaves about 990 viewers on CDN delivery.</p>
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
            <CodeBlock language="typescript" code={`type MeetingId = string;
type UserId = string;
type Jwt = string;
type SfuEndpoint = string;
interface CreateMeetingRequest {
  title?: string;
  scheduledStart?: string;
  maxParticipants?: number;
}

interface CreateMeetingResponse {
  meetingId: MeetingId;
}

interface JoinMeetingRequest {
  audio: boolean;
  video: boolean;
}

interface JoinMeetingResponse {
  meetingId: MeetingId;
  sfuEndpoint: SfuEndpoint;
  signalingToken: Jwt;
  iceServers: string[];
}

interface RecordingRequest {
  enabled: boolean;
}

interface BreakoutRequest {
  rooms: number;
  assignment: "manual" | "random";
  durationMinutes: number;
}`} />
            <CodeBlock language="http" code={`POST /api/meetings
GET /api/meetings/{meeting_id}
POST /api/meetings/{meeting_id}/join
POST /api/meetings/{meeting_id}/record
POST /api/meetings/{meeting_id}/breakout`} />
          </section>
          <section>
            <h3>WebSocket Signaling Protocol</h3>
            <CodeBlock language="typescript" code={`type MeetingId = string;
type UserId = string;
type Jwt = string;
type SfuEndpoint = string;

type MediaOptions = {
  audio: boolean;
  video: boolean;
};

type JoinMeetingMessage = {
  type: "join";
  meetingId: MeetingId;
  signalingToken: Jwt;
  media: MediaOptions;
};

type SdpMessage = {
  type: "offer" | "answer";
  sdp: string;
  target?: "sfu";
  from?: "sfu";
};

type IceCandidateMessage = {
  type: "ice_candidate";
  candidate: string;
  sdpMid: string;
};

type MeetingControl =
  | { type: "mute"; targetUserId: UserId; media: "audio" | "video" }
  | { type: "raise_hand" }
  | { type: "screen_share_start"; streamId: string };

type ParticipantEvent =
  | { type: "participant_joined"; user: { id: UserId; name: string } }
  | { type: "active_speaker"; userId: UserId };

type SfuAssignmentEvent = {
  type: "sfu_assignment";
  meetingId: MeetingId;
  sfuEndpoint: SfuEndpoint;
  signalingToken: Jwt;
}`} />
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
    password_hash   TEXT,
    settings        JSONB,
    max_participants INT DEFAULT 100 CHECK (max_participants <= 1000),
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
            <p>Store the meeting password as a hash rather than plaintext. The default participant limit is 100, while the product requirement permits configuration up to 1,000.</p>
          </section>
          <section>
            <h3>Redis: Active Meeting State</h3>
            <CodeBlock language="redis" code={`HSET meeting:active:{meeting_id} host "u_123" sfu_endpoint "sfu-us-east-3.zoom.us:443" participant_count 15
ZADD meeting:participants:{meeting_id} {join_timestamp} {user_id}
SET turn:alloc:{user_id}:{meeting_id} "turn-server-17:3478" EX 3600`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Call-quality telemetry and chat archives ride a separate asynchronous bus. Kafka is never on the media hot path.
              SFU nodes and client SDKs emit quality metrics without blocking RTP forwarding, which lets operations teams
              alert on regional packet-loss spikes without adding media latency.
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
            <p>Each meeting has a primary SFU and a hot standby. On primary failure, signaling detects the heartbeat miss in &lt; 3 sec, signals all clients to reconnect to the backup, and clients perform an ICE restart in about 1 to 2 sec. In the warm SFU optimization, the standby already has ICE candidates cached, so the system can skip full ICE negotiation and reconnect in &lt; 1 sec.</p>
          </section>

          <section>
            <h3>End-to-End Encryption (E2E)</h3>
            <p>Challenge: the SFU needs RTP headers for routing but should not decrypt media. Solution: Insertable Streams API (SFrame). The client encrypts the encoded media payload before RTP packetization, while the RTP headers remain available for routing. An authenticated key exchange can run through the signaling channel. In this design, E2EE is scoped to 1:1 calls. It can also be extended to group calls, but recording then requires a trusted endpoint with access to decrypted media, and server side processing features must move to the client or another trusted endpoint.</p>
          </section>

          <section>
            <h3>Recording Architecture</h3>
            <p>A recording bot joins the SFU as an invisible participant and receives the required streams. It performs real time compositing for an active speaker or gallery layout and writes chunks to local SSD. When the meeting ends, the system uploads the chunks to S3, triggers transcoding through the dedicated <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link>, and generates searchable transcripts through speech-to-text.</p>
          </section>

          <section>
            <h3>Noise Cancellation & Virtual Background</h3>
            <p>Run ML models locally on the client, such as RNNoise for audio and MediaPipe for segmentation. Processing on the client keeps these operations off the server and preserves the stated privacy goal. GPU acceleration can use WebGPU or WebGL.</p>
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
            <p>WebRTC provides NAT traversal through ICE, STUN, and TURN. It also provides encrypted media with SRTP and DTLS, adaptive bitrate with transport feedback, codec negotiation through SDP for H.264, VP8, VP9, and AV1, browser native support without plugins, and subsecond latency. An alternative is a custom UDP protocol. That can reduce protocol overhead, but it does not work directly in browsers without additional native support.</p>
          </section>
          <section>
            <h3>Meeting Quality Monitoring</h3>
            <p>Every 5 seconds, each client reports packet loss, jitter, RTT, resolution, CPU usage, encode time, and available bandwidth. The backend aggregates these metrics in ClickHouse for real time dashboards, alerts when &gt; 20% of participants have poor quality, regional analysis, and historical 95th percentile quality by region.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Signaling (WebSocket) separate from media (UDP/SRTP) (8 min)</li>
                  <li>SFU forwards streams, while MCU is used only for legacy clients (9 min)</li>
                  <li>TURN relay only when NAT traversal fails (8 min)</li>
                </ul>
              </li>
              <li>Separate signaling, which uses reliable WebSocket over TCP, from media transport, which uses loss-tolerant UDP/SRTP. Make this split immediately.</li>
              <li>Walk through signaling join as a REST token exchange followed by WebSocket SDP and ICE exchange, then the SFU media path. Use <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link> to explain SFU assignment and regional capacity balancing. Signaling at 20M messages/sec stays off the media hot path.</li>
              <li>Cover breakout rooms by showing signaling reassigning participants to submeeting SFU shards. Parent state in Redis enables atomic recall.</li>
              <li>Explain PSTN dial-in via SIP gateway, where the phone leg transcodes G.711 to Opus and joins the SFU as a synthetic participant.</li>
              <li>Recommend SFU over mesh and MCU for 2+ participants: server forwards packets without decode/encode, enabling simulcast and per-client quality selection.</li>
              <li>Explain simulcast: the sender encodes 3 layers, 1080p, 720p, and 180p. The SFU forwards the appropriate layer per receiver based on bandwidth estimation.</li>
              <li>Regional SFU cascading for global meetings, ensuring each stream crosses a region boundary once via SFU-to-SFU relay, not N² direct connections.</li>
              <li>Large meetings (1000+): tier active speakers on WebRTC, route passive viewers through CDN (HLS) to cap connection count.</li>
              <li>Network adaptation uses packet loss thresholds to trigger resolution downgrade. FEC and NACK provide recovery, and audio-only mode starts above 10% loss.</li>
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
            <p>Video conferencing balances media quality, client bandwidth, and server compute. The central architectural choice is selective forwarding with an SFU versus transcoding with an MCU.</p>
            <p><strong>P2P (Mesh)</strong> has no SFU relay cost, and direct peer media can provide end to end transport encryption. Client upload = N-1 streams. It often becomes impractical beyond 4-5 participants because bandwidth grows quickly, so use it for 1:1 calls.</p>
            <p><strong>SFU ⭐</strong> keeps client upload at 1 stream. The server forwards packets without transcoding, and near realtime latency can stay &lt; 150ms. Client download still scales with N. At 100 participants, one receiver could receive up to 99 streams. Use it for 2-1000 participants, with webinar tiering for very large meetings.</p>
            <p><strong>MCU</strong> gives each client 1 download stream, which works well on weak devices. Server compute requires N decoders + N encoders per meeting for personalized outputs (EXPENSIVE). It can add 500-1000ms of latency. Use it for PSTN integration and weak-client meetings.</p>
            <p><strong>Hybrid topology example</strong>: use SFU for interactive participants and introduce MCU only when server side composition or legacy interoperability is required. Large webinars can combine MCU for panelists with SFU and CDN delivery for attendees. The exact topology threshold is a workload and product decision.</p>
          </section>

          <section>
            <h3>UDP vs TCP for Media Transport</h3>
            <p>TCP retransmits lost packets. Under loss, head of line blocking can delay subsequent packets and produce 100-300ms audio or video freezes.</p>
            <p style={{ marginTop: "1rem" }}><strong>UDP with custom loss handling</strong>: FEC or packet skipping can keep the stream moving. A lost video packet can corrupt one macroblock for 1 frame, which is often barely noticeable. Lost audio (20ms) can be masked by PLC, and the Opus codec has built-in FEC.</p>
            <p style={{ marginTop: "1rem" }}><strong>Rule</strong>: Use UDP with FEC and PLC for media. Use reliable WebSocket over TCP, or another reliable QUIC based signaling transport, for signaling.</p>
          </section>

          <section>
            <h3>Simulcast: Serving All Clients at Their Optimal Quality</h3>
            <p>Each sender encodes 3 resolutions simultaneously (180p, 720p, 1080p). The listed layer profile is 1080p @ 2.5 Mbps, 720p @ 1 Mbps, and 180p @ 150 Kbps, which is 3.65 Mbps of aggregate encoded video before protocol overhead when all three layers are sent. The SFU forwards the appropriate layer per receiver based on bandwidth estimation through RTCP feedback. This is materially higher than the separate 1.5 Mbps single stream target used in the capacity estimate, so the two figures should not be conflated. The benefit is that each receiver gets an appropriate quality level without server side transcoding. A 360p profile can be used as an additional congestion fallback outside the three layer baseline. SVC is an alternative with a single layered bitstream and one upload stream, but the codec path is more complex. VP9 and AV1 can support SVC. A simulcast profile can also be chosen for H.264 compatibility.</p>
          </section>
        </div>
      ),
    },
  ],
};
