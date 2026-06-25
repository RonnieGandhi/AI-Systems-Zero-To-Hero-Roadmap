import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent meetings", calculation: "Given (peak load assumption)", value: "10M" },
  { metric: "Avg participants per meeting", calculation: "Given (typical workload assumption)", value: "5" },
  { metric: "Concurrent streams", calculation: "Given (peak load assumption)", value: "50M" },
  { metric: "Bandwidth per participant", calculation: "Given (assumption documented in value)", value: "2 Mbps down + 1.5 Mbps up (720p)" },
  { metric: "Total bandwidth", calculation: "50M × 3.5 Mbps", value: "175 Tbps → Edge distribution critical" },
  { metric: "Recording storage / day", calculation: "5M meetings × 30 min × 500 MB/hr", value: "1.25 PB/day" },
  { metric: "Signaling messages / sec", calculation: "10M meetings × 2 signals/sec", value: "20M/sec" },
];



const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "83-video-conferencing-zoom",
  category: "realtime-systems",
  difficulty: "hard",
  companies: ["Zoom","Microsoft","Google","Cisco"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns","03-network-protocols-http-grpc-websocket-dns","14-load-balancing-algorithms","04-scaling-0-to-1m-users"],
  seniorDepth: {
  "slug": "83-video-conferencing-zoom",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Video Conferencing System (like Zoom).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: SFU vs MCU media servers, WebRTC data channels, Bandwidth estimation (REMB/TWCC)?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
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
      "Clarify scale (DAU, QPS, data volume) for video conferencing zoom in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design SFU vs MCU media servers?",
      "answer": "SFU vs MCU media servers: SFU forwards streams; TURN for NAT. Simulcast for adaptive quality. Signaling for SDP; media on UDP.",
      "level": "senior"
    },
    {
      "question": "How would you design WebRTC data channels?",
      "answer": "WebRTC data channels: SFU forwards streams; TURN for NAT. Simulcast for adaptive quality. Signaling for SDP; media on UDP.",
      "level": "senior"
    },
    {
      "question": "How would you design bandwidth estimation (REMB/TWCC)?",
      "answer": "bandwidth estimation (REMB/TWCC): When designing bandwidth estimation (remb/twcc) in video conferencing zoom, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare bandwidth estimation (remb/twcc) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design simulcast/SVC layers?",
      "answer": "simulcast/SVC layers: When designing simulcast/svc layers in video conferencing zoom, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare simulcast/svc layers to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design screen sharing?",
      "answer": "screen sharing: When designing screen sharing in video conferencing zoom, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare screen sharing to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core video conferencing zoom flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: &lt; 150ms glass-to-glass for acceptable experience; &lt; 400ms tolerable</li>
          <li><strong>High Availability</strong>: 99.99%: outages during calls are catastrophic</li>
          <li><strong>Scalability</strong>: 100M+ concurrent users, 10M+ concurrent meetings</li>
          <li><strong>Adaptive Quality</strong>: Gracefully degrade on poor networks</li>
          <li><strong>Global</strong>: Edge servers in 50+ regions to minimize round-trip</li>
          <li><strong>Reliability</strong>: No dropped frames under normal conditions; reconnect within 2 seconds</li>
          <li><strong>Security</strong>: E2E encryption for 1:1, TLS for group calls</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <>
          <p><em>Participants connect to signaling servers (WebSocket) for session management, then exchange media with SFU (Selective Forwarding Unit) servers via SRTP. TURN servers relay media when NAT traversal fails. Recording bots join as invisible participants.</em></p>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Why SFU Over MCU and Mesh?</h3>
            <ContentTable
              headers={["Topology", "Pros", "Cons", "Use When"]}
              rows={[
                { topo: "Mesh", pros: "No server cost, lowest latency for 1:1", cons: "N² streams, unscalable past 4-5 users", use: "1:1 calls" },
                { topo: "MCU", pros: "Client uploads 1, downloads 1 stream", cons: "Massive server CPU (decode+encode), no per-client quality", use: "Legacy telephony" },
                { topo: "SFU ✅", pros: "Low server CPU (no decode), per-client quality selection, simulcast", cons: "More downstream bandwidth than MCU", use: "2+ participant calls" },
              ]}
            />
            <p>Zoom/Google Meet/Teams all use SFU because: server doesn't decode (10× less CPU than MCU), simulcast allows per-client quality adaptation, and can selectively forward only visible/speaking participants.</p>
          </section>

          <section>
            <h3>Simulcast & SVC</h3>
            <p><strong>Simulcast (used by most)</strong>: Sender encodes 3 independent streams (High: 1080p @ 2.5 Mbps, Medium: 720p @ 1 Mbps, Low: 180p @ 150 Kbps). SFU selects per receiver: active speaker gets High from speaker, Low from others; gallery view gets Medium from all; mobile on 3G gets Low.</p>
            <p><strong>SVC</strong>: Single layered stream (base + enhancement layers). SFU drops upper layers for constrained receivers. Advantage: single encode, seamless quality transitions. Used by Google Meet (VP9-SVC), Zoom (newer versions).</p>
          </section>

          <section>
            <h3>SFU Architecture & Cascading</h3>
            <p>Each meeting has a primary SFU and hot-standby. Hot-standby receives participant list + ICE candidates from signaling. On primary failure: signaling detects (heartbeat miss, &lt; 3 sec), signals clients to reconnect to backup, clients perform ICE restart (~1-2 sec).</p>
            <p><strong>Multi-region cascading</strong>: Meeting with participants in US-East, EU-West, APAC → SFU-US-East, SFU-EU-West, SFU-APAC each fan-out locally. Each stream crosses region ONCE via SFU-to-SFU relay. Bandwidth: 30 Mbps inter-region vs 870 Mbps if all direct (29× saving).</p>
          </section>

          <section>
            <h3>Network Quality Adaptation</h3>
            <p>Client monitors packet loss, RTT, and available bandwidth. Loss &lt; 2% → 1080p 30fps. Loss 2-5% → 720p. Loss 5-10% → 360p 15fps. Loss &gt; 10% → audio-only. <strong>FEC</strong>: Send redundant packets (10% overhead) for recovery without retransmission. <strong>NACK</strong>: Request retransmission from SFU jitter buffer (only useful if RTT &lt; 100ms).</p>
          </section>

          <section>
            <h3>Large Meeting Optimization (1000+ participants)</h3>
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
            <p>Each meeting has a primary SFU and hot-standby. On primary failure: signaling detects (heartbeat miss, &lt; 3 sec), signals all clients to reconnect to backup, clients perform ICE restart (~1-2s). "Warm" SFU optimization: standby already has ICE candidates cached → skip full ICE negotiation → reconnect in &lt; 1 sec.</p>
          </section>

          <section>
            <h3>End-to-End Encryption (E2E)</h3>
            <p>Challenge: SFU needs RTP headers for routing but shouldn't decrypt media. Solution: Insertable Streams API (SFrame): client encrypts media payload before RTP encoding. RTP headers remain unencrypted for routing. Key exchange via Diffie-Hellman over signaling channel. Limitation: only works for small meetings, recording impossible without trusted recorder, server-side features must be client-side.</p>
          </section>

          <section>
            <h3>Recording Architecture</h3>
            <p>Recording bot joins as invisible participant on SFU, receives all streams, performs real-time compositing (active speaker layout or gallery view), writes chunks to local SSD. On meeting end: upload to S3, trigger transcoding, generate searchable transcript via speech-to-text.</p>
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
            <p>WebRTC provides: NAT traversal (ICE/STUN/TURN), encrypted media (SRTP/DTLS), adaptive bitrate (built-in bandwidth estimation), codec negotiation (H.264/VP8/VP9/AV1 via SDP), browser-native (no plugins), and sub-second latency. Alternative: custom UDP protocol (Zoom's original approach): even lower latency but doesn't work in browsers without plugin.</p>
          </section>
          <section>
            <h3>Meeting Quality Monitoring</h3>
            <p>Every 5 seconds, each client reports packet loss, jitter, RTT, resolution, CPU usage, encode time, and available bandwidth. Backend aggregates in ClickHouse for real-time dashboards, alerts (if &gt; 20% participants have poor quality), regional analysis, and historical 95th percentile quality by region.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Separate signaling (WebSocket over TCP, must be reliable) from media transport (UDP/SRTP, loss-tolerant) — interviewers expect this split immediately.</li>
              <li>Recommend SFU over mesh and MCU for 2+ participants: server forwards packets without decode/encode, enabling simulcast and per-client quality selection.</li>
              <li>Explain simulcast: sender encodes 3 layers (1080p/720p/180p); SFU forwards the appropriate layer per receiver based on bandwidth estimation.</li>
              <li>Regional SFU cascading for global meetings — each stream crosses a region boundary once via SFU-to-SFU relay, not N² direct connections.</li>
              <li>Large meetings (1000+): tier active speakers on WebRTC, route passive viewers through CDN (HLS) to cap connection count.</li>
              <li>Network adaptation: packet loss thresholds trigger resolution downgrade; FEC and NACK for recovery; audio-only fallback above 10% loss.</li>
              <li>Common pitfall: choosing MCU because clients upload only one stream — server must decode and re-encode N streams, making CPU the bottleneck at scale.</li>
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
            <p><strong>P2P (Mesh)</strong>: Zero server cost, true E2E encryption. Client upload = N-1 streams. Fails at &gt; 4-5 participants (bandwidth explosion). Use for 1:1 calls.</p>
            <p><strong>SFU ⭐</strong>: Client upload = 1 stream (fixed). Server just forwards packets (no transcoding). Near-realtime (&lt; 150ms). Client download still scales with N (at 100 participants → 99 streams). Use for 2-1000 participants.</p>
            <p><strong>MCU</strong>: Client download = 1 stream (works on weak devices). Server compute: N decoders + N encoders per meeting (EXPENSIVE). Adds 500-1000ms latency. Use for PSTN integration and weak-client meetings.</p>
            <p><strong>Zoom's hybrid</strong>: &lt; 25 participants → SFU (high quality). &gt; 25 participants → MCU for compositing. Large webinars → MCU for panelists, SFU for attendees.</p>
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
