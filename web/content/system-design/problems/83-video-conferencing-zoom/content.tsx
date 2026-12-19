import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Concurrent meetings", calculation: "Given (peak load assumption)", value: "10M" },
  { metric: "Avg participants per meeting", calculation: "Given (typical workload assumption)", value: "5" },
  { metric: "Concurrent streams", calculation: "10M meetings x 5 participants", value: "50M" },
  { metric: "Bandwidth per participant", calculation: "Given (planning average for 720p)", value: "2 Mbps down + 1.5 Mbps up" },
  { metric: "Total bandwidth", calculation: "50M x 2 Mbps down + 50M x 1.5 Mbps up", value: "100 Tbps down + 75 Tbps up = 175 Tbps aggregate, so the edge carries the load" },
  { metric: "SFU egress nodes", calculation: "100 Tbps / (25 Gbps NIC x 70% target utilization = 17.5 Gbps)", value: "about 5,700 nodes if the NIC binds first, more if per-packet SRTP encryption binds CPU first" },
  { metric: "Meetings per SFU node", calculation: "17.5 Gbps / (5 receivers x 2 Mbps = 10 Mbps per meeting)", value: "about 1,750" },
  { metric: "Recording storage / day", calculation: "5M recorded meetings/day x 30 min x 500 MB/hr", value: "1.25 PB/day" },
  { metric: "Signaling messages / sec", calculation: "10M meetings x 2 messages/sec (assumed, mostly heartbeats and active speaker updates)", value: "20M/sec" },
  { metric: "Quality reports", calculation: "50M clients / 5 s = 10M raw reports/sec, batched by the SFU into one record per meeting every 10 s", value: "1M Kafka records/sec, about 200 MB/sec at 200 B each" },
];

const kafkaEventDesign = `topics:
  call-quality-events:
    partitions: 256
    partition_key: meeting_id
    retention: 3 days  # long-term history lives in ClickHouse
    volume: 1M records/sec x 200 B = 200 MB/sec, about 17 TB/day before replication
  chat-events:
    partition_key: meeting_id

producer: SFU (async, non-blocking). Clients report to their SFU every 5 s, and the SFU sends one aggregated record per meeting every 10 s
  event: "{ meeting_id, metric: packet_loss|jitter|bitrate, per-participant p50/p95, timestamp }"

consumer_groups:
  analytics: ClickHouse call quality per region, network diagnostics
  alerting: packet_loss > 5% sustained triggers notification to host
  chat-archive: persist chat history to PostgreSQL

media_path: WebRTC/SRTP. Kafka is analytics only, never on media hot path
dlq: call-quality-events-dlq`;
export const content: ProblemContent = {
  slug: "83-video-conferencing-zoom",
  quickCard: {
    kind: "hld",
    archetype: "Two planes. WebSocket signaling sets up sessions, while UDP/SRTP media flows through SFUs that forward streams without transcoding and pick a layer per receiver.",
    decisions: [
      { choice: "SFU over MCU and mesh", why: "An SFU forwards packets without decoding. An MCU needs N decoders and N encoders, and mesh makes every client upload N-1 copies." },
      { choice: "Simulcast with 180p, 720p and 1080p layers", why: "The SFU picks a layer per subscriber from bandwidth feedback, so no per-stream server transcoding is needed." },
      { choice: "UDP with FEC and PLC for media, TCP WebSocket for signaling", why: "A TCP retransmit stalls every packet behind it for at least one round trip. Only join, SDP and ICE traffic needs reliable delivery." },
      { choice: "ICE with STUN first and TURN as the fallback", why: "Most clients reach the public SFU directly. Symmetric NAT and UDP-blocking firewalls force a TURN relay, which sits at edge PoPs." },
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
      { what: "Recording pipeline backlog", fix: "Scale recording workers, prioritize paid tiers, and pause free-tier recording." },
    ],
    followUps: [
      "Participants sit in three regions. How do they share one meeting without N squared links?",
      "Why not carry media over TCP, and what do FEC and NACK do on a lossy link?",
      "How does a phone caller join through PSTN, and where does the transcoding happen?",
    ],
  },
  category: "realtime-systems",
  difficulty: "hard",
  companies: ["Zoom", "Microsoft", "Google", "Cisco"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "03-network-protocols-http-grpc-websocket-dns", "14-load-balancing-algorithms", "04-scaling-0-to-1m-users", "39-real-time-delivery-websocket-sse-and-polling", "02-client-server-vs-peer-to-peer"],
  seniorDepth: {
    "slug": "83-video-conferencing-zoom",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Split signaling (WebSocket over TCP) from media (UDP/SRTP). Media goes through SFUs that forward packets without decoding. TURN is the fallback when UDP is blocked. MCU appears only at the phone edge.",
      "arch50": "10M meetings with 5 participants each is 50M streams and 175 Tbps at the edge, which is about 5,700 SFU nodes at 17.5 Gbps each. Simulcast layers let the SFU serve each receiver without transcoding, and a heartbeat plus hot standby recovers a dead SFU in a few seconds.",
      "arch75": "Cascade SFUs across regions so each stream crosses a boundary once per remote region, tier a 1,000 person webinar into 10 WebRTC speakers and an HLS audience, size TURN for the 30% stress case at about 52 Tbps, and say what breaks first at 10x."
    },
    "preamble": {
      "prompt": "Design a video conferencing system like Zoom. It supports 10M concurrent meetings with about 5 participants each (50M media streams), up to 1,000 participants in one meeting, 175 Tbps of edge bandwidth, and under 150 ms glass-to-glass latency.",
      "clarifyingQuestions": [
        {
          "question": "How many people can be in one meeting, and how many of them send video?",
          "why": "Up to 100 interactive participants fit on SFUs with simulcast. A 1,000 person meeting only works if about 10 speakers use WebRTC and the other 990 watch a CDN HLS stream, so the answer decides whether we need webinar tiering."
        },
        {
          "question": "Should a 1:1 call go peer to peer, or does everything go through the SFU?",
          "why": "Peer to peer removes server bandwidth and gives a direct DTLS-SRTP path, but it fails behind symmetric NAT and cannot be recorded server side. We go peer to peer for 2 people when ICE succeeds and move to an SFU when a third person joins or recording starts."
        },
        {
          "question": "Is recording cloud side, and how many meetings are recorded?",
          "why": "At 5M recorded meetings a day, 30 minutes each at 500 MB per hour, cloud recording writes 1.25 PB per day. That needs a recording bot, local chunking, object storage and a transcoding pipeline, none of which sit on the live media path."
        },
        {
          "question": "Must phone callers (PSTN) and end-to-end encryption be supported?",
          "why": "Phone callers force a gateway that transcodes G.711 to Opus for that one leg. End-to-end encryption with an SFU means encrypting the payload with SFrame so the SFU can route on RTP headers, and it disables server side features such as cloud transcripts."
        }
      ],
      "inScope": [
        "Signaling and media plane split, with the REST join and WebSocket SDP and ICE flow",
        "SFU topology, simulcast layers and bandwidth estimation with TWCC",
        "NAT traversal with ICE, STUN and TURN, and TURN capacity",
        "Regional SFU cascading and SFU failover",
        "Screen sharing, breakout rooms and PSTN dial-in",
        "Cloud recording and 1,000 participant webinar tiering"
      ],
      "outOfScope": [
        "Codec internals such as how VP9 or AV1 encode a frame",
        "Chat message storage and search beyond the event bus",
        "Calendar integration, billing and licensing",
        "Client UI work such as layouts and virtual background models"
      ],
      "assumptions": [
        "10M concurrent meetings with 5 participants on average, so 50M concurrent streams, plus about 100M connected users holding a signaling WebSocket",
        "Planning average of 2 Mbps down and 1.5 Mbps up per participant, which gives 100 Tbps down, 75 Tbps up and 175 Tbps aggregate",
        "SFU nodes with a 25 Gbps NIC planned at 70% utilization (17.5 Gbps), so about 1,750 meetings and about 5,700 nodes",
        "Signaling at an assumed 2 messages per second per meeting (20M per second), and the target is under 150 ms glass-to-glass with 99.99% availability on join and media"
      ]
    },
    "probes": [
      {
        "question": "Why an SFU, and not a mesh or an MCU, for a 5 person meeting?",
        "answer": "In a mesh each client uploads one copy per peer, so 5 people upload 4 streams at 1.5 Mbps each, which is 6 Mbps up and breaks on home links past 4 or 5 people. An MCU gives each client one stream, but the server must decode every sender, compose, and re-encode a stream per receiver layout, which makes CPU the bottleneck and adds hundreds of ms of latency. An SFU keeps upload at one stream and forwards packets without decoding, picking a layer per receiver. The cost is download that grows with participants, which simulcast and showing only a few active tiles control. At 2 Mbps down per participant a meeting egresses about 10 Mbps, so a 17.5 Gbps node serves about 1,750 meetings and 10M meetings need about 5,700 nodes. The failure mode is a node whose NIC or SRTP encryption CPU saturates, so we alert on egress above 70% and stop placing new meetings there.",
        "level": "senior"
      },
      {
        "question": "Walk through joining a meeting. Why are signaling and media separate planes?",
        "answer": "The client calls REST POST /join and gets back a signaling token, an assigned SFU endpoint, and ICE server config. It then opens a WebSocket to a regional signaling node, sends its SDP offer, receives the answer, and trickles ICE candidates in both directions until a UDP/SRTP path to the SFU is up. Signaling needs reliable, ordered delivery and carries about 20M messages per second across about 100M sockets, so it scales by connections and memory. Media tolerates loss, needs low delay, and carries 175 Tbps, so it rides UDP and never touches the signaling servers. The planes fail independently. If signaling goes down, calls in progress keep their media and only joins and controls fail. Redis keeps the participant list and SFU assignment with a TTL so a signaling node restart loses nothing, and clients reconnect with jittered backoff to avoid a reconnect storm.",
        "level": "senior"
      },
      {
        "question": "A participant sits behind a corporate firewall that blocks UDP. How does media still flow, and what does it cost?",
        "answer": "The SFU has a public address, so a client behind an ordinary NAT just sends UDP outbound and it works. ICE gathers host, STUN server reflexive, and TURN relay candidates and picks the best working pair. A firewall that blocks UDP, or symmetric NAT on a 1:1 peer to peer call, kills the direct pair, so the client falls back to a TURN relay over UDP and then TURN over TCP or TLS on port 443. The relay copies every packet, so a relayed participant adds 3.5 Mbps (2 down plus 1.5 up) of relay bandwidth. If 30% of the 50M participants need relays, that is 15M streams x 3.5 Mbps, about 52 Tbps through TURN, so relays run at edge PoPs and credentials are short lived and scoped to the meeting. The TCP fallback also brings head of line blocking back, so we expect worse quality there. We alert when allocation failures exceed 5% or relay bandwidth passes 80% of capacity.",
        "level": "senior"
      },
      {
        "question": "Why UDP for media, and how do you survive 5% packet loss?",
        "answer": "TCP retransmits in order, so one lost packet holds back every packet behind it and a freeze lasts at least one round trip and often hundreds of ms. UDP lets the receiver skip what it cannot wait for. Audio uses Opus, whose in-band FEC and packet loss concealment mask lost 20 ms frames. Video uses NACK to ask the SFU to resend a packet only when RTT is under about 100 ms, FEC with about 10% overhead for recovery without a round trip, and a keyframe request (PLI) when the decoder is lost, because a lost video packet corrupts later frames until the next keyframe. The client steps down by measured loss: under 2% keeps 1080p, 2 to 5% moves to 720p, 5 to 10% to 360p at 15 fps, and over 10% to audio only. We alert when sustained loss exceeds 5% for a meeting.",
        "level": "senior"
      },
      {
        "question": "How do simulcast and bandwidth estimation let one SFU serve a gigabit laptop and a 3G phone?",
        "answer": "Each sender encodes three independent layers: 1080p at about 2.5 Mbps, 720p at about 1 Mbps, and 180p at about 150 Kbps. The SFU picks one layer per receiver, such as 720p for the active speaker and 180p for thumbnails, without any transcoding. The receiver reports arrival times through TWCC feedback (REMB is the older receiver side estimate), and the sender side estimator derives available bandwidth. On congestion the SFU caps the selected stream near 500 Kbps before dropping further, and it only upgrades after a sustained stable period to avoid flapping between layers. Sending all three layers costs 3.65 Mbps up, which is more than the 1.5 Mbps planning average, so the SFU tells the sender to pause layers nobody subscribes to. The failure mode is estimator oscillation, which shows up as layer switches per minute. SVC with VP9 or AV1 needs one encode instead, but support varies by client.",
        "level": "staff"
      },
      {
        "question": "How is screen sharing different from camera video?",
        "answer": "Screen content is text and sharp edges, so we send it as a separate track with a detail content hint. That favors resolution over frame rate, so it runs at low frame rates (about 5 to 15 fps) and a higher bitrate of about 4 Mbps, so text stays readable. Camera encoding at the same settings smears small text. The SFU gives the screen track priority over cameras when bandwidth is short, so under congestion we shrink camera layers first. A late joiner needs a fresh keyframe, which the SFU requests from the sharer with PLI. The recording bot subscribes to the screen track separately so the composite can show it at full size. The cost is that a presenter may upload 4 Mbps on top of camera layers, so the sender estimator must budget both.",
        "level": "staff"
      },
      {
        "question": "The SFU hosting a meeting dies mid-call. What does the user see?",
        "answer": "Each SFU heartbeats to signaling every second and is declared dead after two misses, so detection takes under 3 seconds, and clients also notice the media stall themselves. Each meeting has a hot standby SFU that already holds the participant list and cached ICE candidates from signaling. Signaling pushes an sfu_assignment event, and clients ICE-restart onto the standby in about 1 to 2 seconds, or under 1 second when candidates are cached. The user sees a freeze of roughly 3 to 5 seconds, then recovery with no re-login. Meeting state in Redis survives, but in-flight media and any recording chunks on the dead node are lost, so the recording bot reattaches and the recording gets a gap. We alert on SFU deaths per minute per region, because a spike usually means a bad deploy and not random hardware failures.",
        "level": "senior"
      },
      {
        "question": "Participants sit in US-East, EU-West and APAC. How do you avoid sending every stream across oceans?",
        "answer": "Each region runs its own SFU for the meeting, and SFUs cascade to each other so a stream crosses to each remote region once. Take 30 participants split 10 per region, each publishing 1 Mbps. With one SFU in US-East, the 20 remote participants upload 20 Mbps across oceans and download 29 streams each, which is 580 Mbps, about 600 Mbps of inter-region traffic. With cascading, each region sends its 10 streams to the 2 other SFUs once, which is 60 Mbps, a 10x saving, and local fan-out stays in region. Users also get under 50 ms to their nearest SFU. The costs are one more hop (about the inter-region RTT) and more state, because SFU to SFU links must be established and kept alive. Failure of an inter-region link isolates that region's participants, so signaling reassigns them to a surviving SFU.",
        "level": "staff"
      },
      {
        "question": "How would you run a 1,000 participant webinar?",
        "answer": "A thousand WebRTC subscribers per stream would need a thousand encrypted SRTP sessions per SFU and a 1,000 way fan-out. Instead about 10 speakers stay on the interactive SFU, and a compositor joins as a hidden participant, mixes their tracks into one stream, and publishes it to a packager that creates HLS segments served through a CDN. The roughly 990 viewers pull cached segments with a 5 to 10 second delay. The trade-off is that viewers cannot talk without delay and chat and polls must run on a separate path. Promoting a viewer to speaker means issuing a signaling token, joining the SFU through the normal join flow, and dropping the HLS player, which takes a few seconds. If the compositor fails, viewers stall but speakers do not, so we run a standby compositor and alert on HLS segment lag above 2 segments.",
        "level": "staff"
      },
      {
        "question": "What breaks first when traffic grows 10x?",
        "answer": "SFU egress capacity breaks first, not signaling. At 10x, 100 Tbps down becomes 1,000 Tbps, which is about 57,000 SFU nodes at 17.5 Gbps, and per-packet SRTP encryption may exhaust CPU before the NIC fills. The mitigations are placing meetings by measured node load instead of round robin, using cascading so each region adds capacity independently, capping gallery view to the 9 to 25 most relevant tiles, forcing lower simulcast layers for thumbnails, and degrading new joins to audio only when a region passes 85% of capacity. TURN is next, because 30% relayed participants would grow from about 52 Tbps to about 525 Tbps. Signaling scales more easily, since 20M messages per second shards by meeting id across more nodes. We alert on regional egress headroom and join success rate.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: 1:1 MVP",
        "description": "Peer to peer WebRTC with a STUN server and a signaling WebSocket. Calls that fail ICE use a small TURN pool. No recording and no group calls.",
        "components": ["WebSocket signaling", "STUN server", "Small TURN pool", "Basic WebRTC client"],
        "trigger": "Users need group calls with more than 2 participants"
      },
      {
        "phase": "Phase 2: SFU at scale",
        "description": "SFU clusters with simulcast and TWCC bandwidth estimation, hot standby per meeting, TURN at edge PoPs, and Redis for meeting state. Grow toward 10M concurrent meetings.",
        "components": ["SFU cluster", "Hot standby SFUs", "TURN servers", "Simulcast", "Active speaker detection", "Redis meeting state"],
        "trigger": "Mesh upload exceeds client uplinks at 4 or 5 participants, or the relay share passes about 30% and TURN bandwidth becomes the cost driver"
      },
      {
        "phase": "Phase 3: Global and enterprise features",
        "description": "Regional SFU cascading, cloud recording at 1.25 PB per day, PSTN gateway, breakout rooms, and 1,000 participant webinars with a compositor and CDN HLS.",
        "components": ["Cascading SFUs", "Recording bots and pipeline", "SIP gateway", "Webinar compositor and HLS packager", "Edge SFU PoPs"],
        "trigger": "Global meetings with high inter-region traffic, recording demand, or webinar audiences above 100 viewers"
      }
    ],
    "operational": {
      "slos": [
        { "metric": "End-to-end media latency", "target": "< 150ms glass-to-glass", "rationale": "Conversation breaks down once one-way delay exceeds about 150 ms, so the budget covers capture, encode, network, jitter buffer and decode" },
        { "metric": "Join latency p99", "target": "< 2 s from click to first media", "rationale": "Covers the REST join, WebSocket setup, SDP exchange and ICE checks, with signaling alone under 100 ms per message" },
        { "metric": "Meeting join success rate", "target": "> 99.5%", "rationale": "Direct ICE with TURN fallback must cover firewalls that block UDP" },
        { "metric": "SFU failure recovery", "target": "Media resumes within about 5 s", "rationale": "Detection under 3 s plus an ICE restart of 1 to 2 s onto the hot standby" },
        { "metric": "Video quality (720p)", "target": "> 95% of meeting-minutes at target bitrate", "rationale": "Measured against the 2 Mbps down planning budget per participant" }
      ],
      "incidents": [
        { "scenario": "SFU node failure mid-meeting", "detection": "SFU heartbeat misses reach signaling and participant disconnects spike", "mitigation": "Signaling pushes the standby assignment and clients ICE-restart onto it within seconds. Meeting state in Redis enables the rejoin, and the recording bot reattaches" },
        { "scenario": "TURN relay exhaustion", "detection": "TURN allocation failures exceed 5% or relay bandwidth passes 80% of capacity", "mitigation": "Scale the TURN pool, redirect clients to the nearest PoP with headroom, and degrade affected participants to audio-only when necessary" },
        { "scenario": "Recording pipeline backlog", "detection": "Recording queue depth exceeds 1 hour or object store upload lag grows", "mitigation": "Scale recording workers, prioritize paid-tier recordings, and temporarily disable recording for the free tier" },
        { "scenario": "Regional SFU capacity exhausted", "detection": "Egress above 85% of regional capacity or join success rate falling", "mitigation": "Place new meetings in a neighboring region, reduce thumbnail layers, and degrade new joins to audio only" }
      ],
      "costDrivers": ["Edge bandwidth (175 Tbps at peak)", "SFU compute for SRTP forwarding (about 5,700 nodes)", "TURN relay bandwidth (about 52 Tbps in the 30% case)", "Recording storage (1.25 PB/day)"],
      "multiRegion": "SFUs and TURN run at edge PoPs so most users have under 50 ms to the nearest SFU, and signaling is regional. Meetings that span regions cascade SFUs so each stream crosses to each remote region once. Recordings upload to the nearest object store region."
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
          <p>Start by confirming meeting size, recording, and breakout room scope with your interviewer. The stated scale assumes 10M concurrent meetings, 50M concurrent participant streams, and up to 1,000 participants in a meeting. Interactive meetings default to 100 participants on SFUs, and the 1,000 limit is reached only through webinar tiering. Ask whether you are designing signaling only or the full media plane including SFU topology, drawing from the real time patterns in <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">Network Protocols: HTTP, gRPC, WebSocket & DNS</Link>.</p>
          <ul>
            <li>1:1 and group video/audio calls (100 interactive participants by default, up to 1,000 with webinar tiering)</li>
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
          <p>Your interviewer will care most about glass-to-glass latency and the signaling vs media split. Call out sub-150 ms as the target and explain why UDP/SRTP never touches the signaling hot path.</p>
          <ul>
            <li><strong>Ultra Low Latency</strong>: under 150 ms glass-to-glass for a natural conversation. Up to 400 ms is tolerable</li>
            <li><strong>High Availability</strong>: 99.99%. Active calls should continue through partial failures.</li>
            <li><strong>Scalability</strong>: 100M+ concurrent connected users, 10M+ concurrent meetings, 50M concurrent media participants, and up to 1,000 participants in a meeting</li>
            <li><strong>Adaptive Quality</strong>: Gracefully degrade on poor networks</li>
            <li><strong>Global</strong>: Edge servers in 50+ regions to minimize round-trip latency</li>
            <li><strong>Reliability</strong>: No dropped frames under normal conditions. After an SFU failure, media resumes within about 5 seconds (under 3 seconds to detect and 1 to 2 seconds for the ICE restart)</li>
            <li><strong>Security</strong>: Peer to peer 1:1 calls are end-to-end encrypted. Group media uses DTLS-SRTP, which the SFU terminates, so group calls are encrypted to the SFU unless SFrame end-to-end encryption is enabled. Signaling uses TLS.</li>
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
          <p>Run this math before you size SFU clusters. Concurrent meetings and streams per meeting determine the media bandwidth budget. The 1.5 Mbps upload figure is an average, because a sender may encode three simulcast layers (3.65 Mbps in total) but the SFU asks it to pause layers that nobody subscribes to. At peak, signaling is lightweight compared with 175 Tbps of RTP forwarding. The recording estimate assumes 5M recorded meetings per day, each lasting 30 minutes at 500 MB per hour. Quality telemetry would be 10M reports per second if every client wrote to Kafka directly, so each SFU batches its meetings into one record per meeting every 10 seconds.</p>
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
            Walk your interviewer through the signaling vs media split first. Participants connect to signaling servers over WebSocket for session orchestration such as join, SDP exchange, ICE candidate trickling, and meeting controls. They then exchange media with SFU nodes over UDP/SRTP. TURN relays carry the media when UDP is blocked or a direct path fails. Recording bots join the SFU as invisible participants and consume the required media tracks. WebRTC is the open standard we design with, and commercial products such as Zoom use their own client stacks, so treat the exact wire protocol as an implementation choice.
          </p>
          <p>
            The interview hinges on separating signaling from media. Signaling uses reliable transport and carries 20M messages/sec across about 100M sockets, so it scales by connection count and memory in the way described in <Link prefetch={false} href="/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling" className="content-internal-link">Real-Time Delivery: WebSocket, SSE and Polling</Link>. Media uses loss-tolerant UDP/SRTP and carries 175 Tbps at peak. Clients discover their SFU assignment through signaling, while media never touches the signaling hot path.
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
            <p>Video conferencing has two distinct planes. The signaling plane manages session state, while the media plane carries real time RTP forwarding. Signaling does not carry video packets, and the SFU forwards media without decoding or encoding. The sections below cover the join flow, NAT traversal, breakout rooms, PSTN bridging, topology choices, and network adaptation.</p>
          </section>
          <section>
            <h3>Signaling Server: Session Orchestration</h3>
            <p>
              Signaling is entirely separate from media transport. Clients open a persistent WebSocket to the signaling
              cluster for join and leave events, SDP offer and answer exchange, ICE candidate trickling, and meeting controls.
              At 20M messages/sec the signaling tier is stateful but lightweight because it never touches RTP packets. Each node holds many sockets, so a fleet of a thousand or more nodes is expected, and a missed heartbeat expires a client as described in the real-time delivery concept. Redis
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
            <p>After signaling exchanges SDP, the client and SFU establish the media path through ICE. The SFU has a public address, so a client behind an ordinary NAT simply sends UDP outbound and the path works. STUN gives the client its server reflexive address, and ICE connectivity checks select a working candidate pair. A TURN relay is needed in two cases. A firewall may block UDP entirely, and the client then uses TURN over UDP or over TCP and TLS on port 443. Symmetric NAT also breaks the direct path of a peer to peer 1:1 call. TURN credentials are short lived and scoped to the meeting.</p>
            <p>The scaling concern is relay bandwidth. As a stress case, if 30% of participants need a relay, TURN carries 15M streams at 3.5 Mbps each (2 down plus 1.5 up), which is 52.5 Tbps and rounds to about 52 Tbps. Deploy TURN at edge PoPs, prefer direct SFU paths whenever possible, and scale relay capacity horizontally. The real relay share is a measurement, so alert on allocation failures and relay bandwidth instead of trusting the 30% figure.</p>
          </section>

          <section>
            <h3>Breakout Rooms</h3>
            <p>
              Breakout rooms are logical submeetings spawned from a parent meeting. The host assigns participants to
              room buckets. Signaling updates each client&apos;s <code>meeting_id</code> and triggers an ICE restart on a
              new SFU shard. Parent meeting state is preserved in Redis so participants can be recalled atomically.
              Recording and chat are scoped to the active room. Returning to the main session is another
              signaling-driven SFU reassignment, not a full page reload.
            </p>
            <p>Host request:</p>
            <CodeBlock language="http" code={`POST /api/meetings/{id}/breakout
{ "rooms": 4, "assignment": "manual" | "random", "duration_minutes": 15 }`} />
            <p>Signaling broadcasts to each participant:</p>
            <CodeBlock language="json" code={`{ "type": "breakout_assign", "room_id": "br-2", "sfu_endpoint": "sfu-us-east-7...", "token": "..." }`} />
            <p>On recall:</p>
            <CodeBlock language="json" code={`{ "type": "breakout_close", "return_sfu": "sfu-us-east-3...", "main_meeting_id": "m_123" }`} />
            <p>State in Redis: <code>breakout:{"{parent_meeting_id}"}</code> is a Hash containing <code>room_id</code> mapped to <code>[user_ids]</code>, plus <code>timer_expires_at</code>.</p>
          </section>

          <section>
            <h3>PSTN Dial-In (SIP Gateway)</h3>
            <p>
              Phone participants cannot run WebRTC in a browser. They connect through a SIP/PSTN media gateway that
              bridges the PSTN leg to the SFU as a synthetic participant. The gateway decodes G.711 audio from the phone
              network, transcodes it to Opus, and injects it into the SFU media path. Dial-in numbers map to meeting PINs,
              and DTMF tones authenticate the caller. This is the one place where MCU-style processing appears in an SFU-first
              architecture, because only the phone leg needs transcoding rather than the entire meeting.
            </p>
            <FlowList items={[
              { title: "Dial and authenticate", children: "User dials +1-800-xxx-xxxx, enters meeting PIN via DTMF." },
              { title: "Resolve the meeting", children: <>SIP gateway validates PIN and looks up <code>meeting_id</code> in PostgreSQL.</> },
              { title: "Join the SFU", children: "Gateway registers as synthetic participant \"Phone User\" on SFU." },
              { title: "Bridge the audio", children: "Audio: PSTN (G.711 64 Kbps) ↔ gateway ↔ Opus ↔ SFU ↔ other participants." },
            ]} />
            <p><strong>Capacity</strong>: assume about 5K concurrent PSTN legs per gateway cluster. Scale horizontally by region.</p>
            <p><strong>Latency budget</strong>: the PSTN leg and transcoding add roughly 100 ms or more one-way compared with native WebRTC.</p>
          </section>

          <section>
            <h3>Why SFU Over MCU and Mesh?</h3>
            <p>
              Topology choice drives both cost and latency. Mesh works for 1:1, but each client uploads N-1 copies and the total number of peer connections grows as N². MCU
              reduces each client to one upload and one download stream, but the server must decode and re-encode the
              participants. SFU forwards packets without transcoding, which allows per-subscriber quality selection. We use
              peer to peer for 2 people when ICE succeeds and move to an SFU when a third person joins or recording starts.
            </p>
            <ContentTable
              headers={["Topology", "Pros", "Cons", "Use When"]}
              rows={[
                { topo: "Mesh", pros: "No server cost, lowest latency for 1:1", cons: "N-1 uploads per client, unscalable past 4-5 users", use: "1:1 calls" },
                { topo: "MCU", pros: "Client uploads 1, downloads 1 stream", cons: "Massive server CPU (decode+encode), no per-client quality", use: "Legacy telephony" },
                { topo: "SFU ✅", pros: "Low server CPU (no decode), per-client quality selection, simulcast", cons: "More downstream bandwidth than MCU", use: "3+ participant calls, or any recorded call" },
              ]}
            />
            <p>
              SFU is attractive for group calls because the server forwards packets without decoding or encoding.
              Simulcast lets each receiver get an appropriate quality layer, and the SFU can forward selected streams
              rather than every available stream. This uses far less media processing CPU than an MCU, although the exact
              ratio depends on codecs and meeting size.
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
            <p><strong>Simulcast</strong>: The sender encodes 3 independent streams (High: 1080p @ 2.5 Mbps, Medium: 720p @ 1 Mbps, Low: 180p @ 150 Kbps), which is 3.65 Mbps if all three are sent. The SFU selects a layer for each receiver and tells the sender to pause layers that nobody subscribes to, which is why the capacity table uses a 1.5 Mbps average upload. A receiver in speaker view can get High from the active speaker and Low from everyone else. Gallery view can receive Medium from all, and a phone on 3G can receive Low.</p>
            <p><strong>SVC</strong>: Single layered stream (base + enhancement layers). SFU drops upper layers for constrained receivers. Advantage: single encode, seamless quality transitions. VP9 and AV1 can support SVC, and product support varies by codec and platform.</p>
          </section>

          <section>
            <h3>SFU Architecture &amp; Cascading</h3>
            <p>
              Each meeting pins to a primary SFU with a hot standby that already holds participant state. For global
              meetings, regional SFU nodes cascade streams so each video track crosses to each remote region once.
              In the scenario below, this results in 60 Mbps of inter-region relay vs about 600 Mbps if every
              participant connected to one distant SFU.
            </p>
            <p>Each meeting has a primary SFU and a hot standby. The standby receives the participant list and ICE candidates from signaling. Each SFU heartbeats to signaling every second and is declared dead after two misses, so detection takes under 3 sec. Signaling then tells clients to reconnect to the backup, and clients perform an ICE restart in about 1 to 2 sec.</p>
            <p><strong>Multi-region cascading</strong>: Take 30 participants split 10 per region across US-East, EU-West and APAC, each publishing a 1 Mbps stream. With a single SFU in US-East, the 20 remote participants upload 20 Mbps across oceans and each downloads 29 streams, which is 580 Mbps, for about 600 Mbps of inter-region traffic. With an SFU in each region, each region forwards its 10 streams once to each of the 2 other SFUs, which is 60 Mbps, a 10x saving. Each region then fans out locally.</p>
          </section>

          <section>
            <h3>Network Quality Adaptation</h3>
            <p>
              Video quality must degrade gracefully before the call drops entirely. Clients monitor packet loss and RTT
              and then step down resolution when network conditions deteriorate. FEC adds redundant packets for recovery
              without retransmission. NACK requests retransmission from the SFU jitter buffer only when RTT stays under 100 ms.
            </p>
            <p>The client monitors packet loss, RTT, and available bandwidth. Loss under 2% keeps 1080p at 30 fps. Loss of 2 to 5% moves to 720p. Loss of 5 to 10% moves to 360p at 15 fps. Loss over 10% moves to audio only. <strong>FEC</strong> sends redundant packets (about 10% overhead) for recovery without retransmission. <strong>NACK</strong> requests retransmission from the SFU and is useful only if RTT is under 100 ms. These thresholds are policy choices to tune against real traffic, and a short stable period is required before stepping back up so quality does not flap.</p>
          </section>

          <section>
            <h3>Large Meeting Optimization (1,000 participants)</h3>
            <p>
              A thousand WebRTC subscribers per stream is impractical. Webinar mode keeps a small set of active speakers on the interactive SFU path, while passive viewers consume a CDN HLS stream with a 5 to 10 second delay. A viewer can be promoted to speaker by joining the SFU through the normal join flow, which takes a few seconds.
            </p>
            <p>Tier 1 holds 5 to 10 speakers who use full SFU send and receive video. A compositor joins the SFU as a hidden participant, mixes the speaker tracks into one stream, and hands it to an HLS packager that publishes segments to the CDN. Tier 2 viewers pull those cached segments with a 5 to 10 second delay. In the representative 1,000 participant case, keeping about 10 speakers on WebRTC leaves about 990 viewers on CDN delivery. The price is that viewers cannot interact in real time, so chat and polls travel on a separate path.</p>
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
            <CodeBlock language="redis" code={`HSET meeting:active:{meeting_id} host "u_123" sfu_endpoint "sfu-us-east-3.example.com:443" participant_count 15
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
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <p>Each meeting has a primary SFU and a hot standby. On primary failure, signaling detects the missed heartbeats in under 3 sec and signals all clients to reconnect to the backup, and clients perform an ICE restart in about 1 to 2 sec. Clients also notice the media stall on their own. In the warm SFU optimization, the standby already has ICE candidates cached, so the system can skip full ICE negotiation and reconnect in under 1 sec. Media in flight on the dead node is lost, so the user sees a freeze of about 3 to 5 seconds.</p>
          </section>

          <section>
            <h3>End-to-End Encryption (E2E)</h3>
            <p>DTLS-SRTP is hop by hop, so an SFU terminates it and could read the media. For true end-to-end encryption the SFU must route on RTP headers without decrypting the payload. The solution is the WebRTC encoded transform (insertable streams) with SFrame. The client encrypts the encoded media payload before RTP packetization, while the RTP headers remain available for routing. An authenticated key exchange can run through the signaling channel. In this design, peer to peer 1:1 calls are end-to-end encrypted by default. Group calls can use SFrame too, but then recording and transcripts require a trusted endpoint with access to decrypted media, and server side processing features must move to the client or another trusted endpoint.</p>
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
            <p>Every 5 seconds, each client reports packet loss, jitter, RTT, resolution, CPU usage, encode time, and available bandwidth to its SFU. That is 10M reports per second across 50M clients, so each SFU batches them into one record per meeting every 10 seconds, which becomes 1M Kafka records per second. The backend aggregates these metrics in ClickHouse for real time dashboards, alerts when more than 20% of participants have poor quality, regional analysis, and historical 95th percentile quality by region.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the cascading and webinar depth unless the interview targets staff level.</p>
                <ul className="minute-cut-list">
                  <li>Signaling (WebSocket) separate from media (UDP/SRTP) (8 min)</li>
                  <li>SFU forwards streams, while MCU is used only for the phone leg (9 min)</li>
                  <li>TURN relay only when UDP or the direct path fails (8 min)</li>
                </ul>
              </li>
              <li>Separate signaling, which uses reliable WebSocket over TCP, from media transport, which uses loss-tolerant UDP/SRTP. Make this split immediately.</li>
              <li>Walk through the join as a REST token exchange followed by WebSocket SDP and ICE exchange, then the SFU media path. Use <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link> to explain SFU assignment and regional capacity balancing. Signaling at 20M messages/sec stays off the media hot path.</li>
              <li>Cover breakout rooms by showing signaling reassigning participants to submeeting SFU shards. Parent state in Redis enables atomic recall.</li>
              <li>Explain PSTN dial-in via a SIP gateway, where the phone leg transcodes G.711 to Opus and joins the SFU as a synthetic participant.</li>
              <li>Recommend peer to peer for 1:1 and an SFU from 3 participants up, because the server forwards packets without decode and encode, which enables simulcast and per-client quality selection.</li>
              <li>Explain simulcast. The sender encodes 3 layers (1080p, 720p and 180p), and the SFU forwards the appropriate layer per receiver based on bandwidth estimation.</li>
              <li>Cascade regional SFUs for global meetings so each stream crosses to each remote region once, instead of every participant connecting to one distant SFU.</li>
              <li>For large meetings, keep about 10 active speakers on WebRTC and route about 990 passive viewers through CDN HLS to cap connection count.</li>
              <li>Network adaptation uses packet loss thresholds to trigger a resolution downgrade. FEC and NACK provide recovery, and audio-only mode starts above 10% loss.</li>
              <li>Common pitfall: choosing MCU because clients upload only one stream, even though the server must decode every sender and re-encode per receiver, making CPU the bottleneck at scale.</li>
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
            <p>Video conferencing balances media quality, client bandwidth, and server compute. The central architectural choice is selective forwarding with an SFU vs transcoding with an MCU.</p>
            <p><strong>P2P (Mesh)</strong> has no SFU relay cost, and direct peer media can provide end to end encryption. Each client uploads N-1 streams, so it often becomes impractical beyond 4 or 5 participants. Use it for 1:1 calls.</p>
            <p><strong>SFU ⭐</strong> keeps client upload at 1 stream. The server forwards packets without transcoding, and latency can stay under 150 ms. Client download still scales with N, so at 100 participants one receiver could receive up to 99 streams unless the SFU limits which tiles it forwards. Use it from 3 to about 100 interactive participants, with webinar tiering for very large meetings.</p>
            <p><strong>MCU</strong> gives each client 1 download stream, which works well on weak devices. Server compute requires a decoder per sender and an encoder per distinct output layout, which is expensive. The decode, mix and re-encode steps add hundreds of ms of latency. Use it for the PSTN leg and for weak-client meetings.</p>
            <p><strong>Hybrid topology example</strong>: use an SFU for interactive participants and introduce an MCU only when server side composition or legacy interoperability is required. The exact topology threshold is a workload and product decision.</p>
          </section>

          <section>
            <h3>UDP vs TCP for Media Transport</h3>
            <p>TCP retransmits lost packets in order. Under loss, head of line blocking holds back every later packet, so a freeze lasts at least one round trip and often several hundred ms.</p>
            <p style={{ marginTop: "1rem" }}><strong>UDP with custom loss handling</strong>: FEC or packet skipping can keep the stream moving. A lost video packet can corrupt the frames that depend on it until the next keyframe, so the receiver uses NACK or a keyframe request (PLI) to repair it. Lost audio (20 ms) can be masked by PLC, and the Opus codec has built-in FEC.</p>
            <p style={{ marginTop: "1rem" }}><strong>Rule</strong>: Use UDP with FEC and PLC for media. Use reliable WebSocket over TCP, or another reliable QUIC based signaling transport, for signaling.</p>
          </section>

          <section>
            <h3>Simulcast: Serving All Clients at Their Optimal Quality</h3>
            <p>Each sender encodes 3 resolutions simultaneously (180p, 720p, 1080p). The listed layer profile is 1080p @ 2.5 Mbps, 720p @ 1 Mbps, and 180p @ 150 Kbps, which is 3.65 Mbps of aggregate encoded video before protocol overhead when all three layers are sent. The SFU forwards the appropriate layer per receiver based on bandwidth estimation through RTCP feedback. The capacity estimate uses a 1.5 Mbps average upload because the SFU asks the sender to pause layers that no receiver needs, so a sender uploads all three only when subscribers want all three. The benefit is that each receiver gets an appropriate quality level without server side transcoding. A 360p profile can be used as an additional congestion fallback outside the three layer baseline. SVC is an alternative with a single layered bitstream and one upload stream, but the codec path is more complex. VP9 and AV1 can support SVC. A simulcast profile can also be chosen for H.264 compatibility.</p>
          </section>
        </div>
      ),
    },
  ],
};
