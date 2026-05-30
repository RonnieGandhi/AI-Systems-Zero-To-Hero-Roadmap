import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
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



const commonApiErrors = buildApiErrorsForProblem("83-video-conferencing-zoom");
export const content: ProblemContent = {
  slug: "83-video-conferencing-zoom",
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
