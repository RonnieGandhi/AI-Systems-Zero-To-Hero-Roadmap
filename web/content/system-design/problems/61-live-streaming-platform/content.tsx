import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent streamers", calculation: "Given", value: "100,000" },
  { metric: "Concurrent viewers", calculation: "Given", value: "50,000,000" },
  { metric: "Avg viewer stream bitrate", calculation: "Given", value: "4 Mbps" },
  { metric: "Total egress bandwidth", calculation: "50M viewers x 4 Mbps", value: "200 Tbps" },
  { metric: "Total ingest bandwidth", calculation: "100K streamers x 6 Mbps", value: "600 Gbps" },
  { metric: "Chat messages / sec (peak)", calculation: "Given", value: "5,000,000/sec" },
  { metric: "VOD storage / day", calculation: "100K streams x 4 hrs x 2 GB/hr", value: "~800 TB/day" },
  { metric: "Target latency", calculation: "Given", value: "2-5 seconds (LL-HLS)" },
];

const kafkaEventDesign = `topic: live-stream-events
  partitions: 64
  partition_key: stream_id
  retention: 3 days

producer: Ingest server → publishes stream-started, stream-stopped, quality-dropped
consumer_groups:
  chat-fanout: Flink 100ms tumbling window batch → push to WS subscribers
  moderation: auto-flag banned words, spam velocity → moderation-events
  vod-archive: persist chat alongside VOD recording in S3

related_topics:
  chat-messages: partition by channel_id, 256 partitions
  clip-requests: async highlight clip generation
  stream-metrics: ingest bitrate, dropped frames, viewer count`;

export const content: ProblemContent = {
  slug: "61-live-streaming-platform",
  quickCard: {
    kind: "hld",
    archetype: "Two separate pipelines, video through ingest, transcode and CDN, chat through WebSocket and Kafka. Egress dominates, so every viewer byte must come from an edge POP.",
    decisions: [
      { choice: "LL-HLS with 200ms partial segments", why: "Gets latency down to 2-5s, but the CDN must support the spec and frequent playlist polling raises origin request rate." },
      { choice: "Encode every quality in parallel on GPUs", why: "Sequential x264 at about 5ms a frame misses real time. NVENC at about 1ms needs 17K GPUs vs 50K CPU servers." },
      { choice: "Chat on Kafka and Flink, apart from video", why: "Backpressure in chat never blocks segment generation. Flink rate limits, filters spam and batches per 100ms." },
      { choice: "Sample chat for hot channels", why: "200K viewers x 50K msgs/sec is 10B pushes/sec. Showing 20 msgs/sec per viewer drops it to 4M pushes/sec." },
      { choice: "Viewer count from periodic server sweeps", why: "Each WebSocket server reports every 10 seconds. A central Redis INCR/DECR drifts upward when sockets crash." },
    ],
    numbers: [
      { label: "concurrent viewers", value: "50,000,000" },
      { label: "total egress bandwidth", value: "200 Tbps" },
      { label: "peak chat messages per second", value: "5,000,000/sec" },
      { label: "target glass-to-glass latency", value: "2-5 seconds" },
    ],
    failures: [
      { what: "Primary CDN provider outage", fix: "A multi-CDN DNS switch sends 100% to the secondary within 30s while the origin shield absorbs the miss surge." },
      { what: "Chat gateway connection surge", fix: "Turn on aggressive message sampling, shed non-subscriber connections and autoscale the WebSocket pods." },
      { what: "Transcoder GPU node dies mid-stream", fix: "A per-stream hot standby takes over in under 1s and the player buffer hides the gap in the playlist." },
    ],
    followUps: [
      "How does 2-hour DVR rewind work without a second transcode of the stream?",
      "Why not use WebRTC for mass delivery, and where would it still fit?",
      "How do you cut a clip of the last 30-60 seconds without touching the live path?",
    ],
  },
  category: "media-streaming",
  difficulty: "hard",
  companies: ["Amazon", "Google", "Meta", "ByteDance"],
  apiErrorDomains: ["realtime", "queue"],
  relatedConcepts: ["03-network-protocols-http-grpc-websocket-dns", "16-cdn-and-edge-delivery", "31-system-design-interview-patterns", "17-message-queues-fundamentals"],
  seniorDepth: {
    "slug": "61-live-streaming-platform",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with RTMP ingest, which feeds the transcode ladder, which in turn feeds CDN HLS delivery. Call out 200 Tbps egress as the dominant cost.",
      "arch50": "Add LL-HLS for <2s latency, chat at 50K msg/sec on top streams, WebSocket fan-out architecture.",
      "arch75": "Staff: 100K concurrent streamers x 600 Gbps ingest, DVR window storage, raid/host redirect, multi-CDN failover."
    },
    "preamble": {
      "prompt": "Design a live video streaming platform supporting 100K concurrent streamers and 50M concurrent viewers with low latency (2-5s), interactive chat, and automatic VOD recording.",
      "clarifyingQuestions": [
        { "question": "What's the end-to-end latency target?", "why": "LL-HLS (2-5s) vs standard HLS (15-30s) vs WebRTC (<1s) fundamentally alters ingest and CDN architecture." },
        { "question": "Peak concurrent viewers and streamers?", "why": "50M viewers x 4 Mbps = 200 Tbps egress: CDN is the entire architecture." },
        { "question": "Is chat required at the same scale?", "why": "5M msg/sec peak with viral channels (50K msg/sec) requires dedicated fan-out pipeline separate from video." },
        { "question": "Are streams archived for VOD?", "why": "800 TB/day archive storage with dual-write during transcode vs post-stream processing." }
      ],
      "inScope": ["RTMP/SRT video ingest", "Real-time transcoding ladder", "LL-HLS packaging & CDN distribution", "Chat infrastructure with fan-out", "VOD archival & clip creation"],
      "outOfScope": ["Video recommendation ranking (see Video Recommendation Engine)", "Payment/subscription billing internals", "Content moderation ML"],
      "assumptions": ["100K concurrent streams, 50M concurrent viewers, 4 Mbps avg bitrate", "200 Tbps total egress bandwidth (multi-CDN)", "Top channel has 200K concurrent viewers and 50K chat msgs/sec"]
    },
    "probes": [
      { "question": "Why is egress 200 Tbps the hard problem?", "answer": "Ingest: 100K streams x 6 Mbps = 600 Gbps, which is large but regional. Egress: 50M viewers x 4 Mbps avg = 200 Tbps, which no origin can serve directly. The entire design pushes bytes to CDN edge POPs. Each viewer pulls HLS segments from the nearest POP, while the origin only feeds the CDN mid-tier on cache misses. Multi-CDN (CloudFront and Fastly) provides failover and rate negotiation.", "level": "senior" },
      { "question": "Walk through ingest to viewer playback.", "answer": "OBS sends RTMP to ingest (stream key auth via Redis). Ingest validates bitrate and keyframe interval, then forwards to the transcode cluster. Transcoding produces a 360p to 1080p ladder and 2s segments. Segments push to the CDN origin. Viewer players poll m3u8 playlists and download .ts or .m4s segments, with ABR switching on buffer health. Chat runs a parallel WebSocket path and never blocks video.", "level": "senior" },
      { "question": "How do you handle a viral channel (200K viewers, 50K msgs/sec)?", "answer": "Video: origin shield + CDN handles scale naturally (same segment served to 200K viewers = 99.9% cache hit). Chat: dedicated WS cluster, message sampling (display 20 msgs/sec max per viewer), 100ms batching via Flink, slow mode (1 msg per 5s per user). Streamer sees priority/moderated messages only.", "level": "senior" },
      { "question": "Standard HLS vs LL-HLS trade-off?", "answer": "Standard: 6s segments, 3-segment buffer = ~18s minimum latency, simple CDN caching. LL-HLS: 1s partial segments, blocking playlist updates, and the CDN must support the LL-HLS spec, yielding ~2s latency. Cost: LL-HLS doubles the origin request rate due to more frequent playlist polls. Use LL-HLS only for interactive streams and standard HLS for 99% of viewers.", "level": "staff" },
      { "question": "How does DVR work for a 4-hour stream?", "answer": "While live, segments also write to an S3 DVR bucket with a rolling 2-hour window, deleting older files via lifecycle policies. Viewer rewind requests segments from the DVR path instead of the live edge. Both use the same transcode output via dual writes. Storage: 4 hr x 2 GB/hr x 100K streams maximum theoretical, though most streams are tiny. Capacity is planned on P99 concurrent per streamer.", "level": "staff" },
      { "question": "What breaks when an ingest server crashes?", "answer": "OBS disconnects. Auto-reconnect to backup ingest POP in 2-5s. Transcoder hot standby resumes. Viewer player buffers 3-5s (absorbs the blip without freeze). If the streamer doesn't reconnect in 30s, mark the stream offline and trigger VOD packaging.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Single-region RTMP and HLS", "description": "One ingest cluster, FFmpeg transcode, single CDN. Chat on one Redis pub/sub.", "components": ["RTMP ingest", "FFmpeg ladder", "CDN", "Basic WebSocket chat"], "trigger": "10K concurrent streams. Chat melts Redis at 5K msg/sec" },
      { "phase": "Phase 2: Sharded chat and multi-CDN", "description": "Kafka chat pipeline, channel sharding, multi-CDN egress. VOD auto-save to S3.", "components": ["Kafka chat", "Multi-CDN", "S3 VOD", "Stream discovery service"], "trigger": "50M viewers; 200 Tbps egress quote; 50K msg/sec top channel" },
      { "phase": "Phase 3: LL-HLS and global ingest", "description": "Regional ingest POPs, LL-HLS mode, DVR buffer, raid/host redirect, subscriber emotes CDN.", "components": ["Regional ingest", "LL-HLS", "DVR S3 window", "Raid redirect service"], "trigger": "<2s latency product requirement. Global streamer base" }
    ],
    "operational": {
      "slos": [
        { "metric": "Live stream latency (LL-HLS)", "target": "< 3s end-to-end", "rationale": "Chat interaction requires near real-time" },
        { "metric": "Video rebuffer rate", "target": "< 0.5% of playback time", "rationale": "Viewer retention drops sharply above 1%" },
        { "metric": "Stream start-up time", "target": "< 1.5s to first frame", "rationale": "Channel surfing experience" },
        { "metric": "Chat message delivery latency", "target": "< 200ms p95", "rationale": "Reaction sync with stream events" }
      ],
      "incidents": [
        { "scenario": "Primary CDN provider outage", "detection": "Edge 5xx spike. Origin fetch surge", "mitigation": "Multi-CDN DNS switch (route 100% to secondary within 30s). Origin shield absorbs load" },
        { "scenario": "Chat gateway connection surge", "detection": "WebSocket handshake latency > 2s", "mitigation": "Enable aggressive message sampling. Shed non-subscriber connections. Autoscale WS pods" },
        { "scenario": "Transcoder GPU node failure", "detection": "Missing segments in HLS playlist. Health probe", "mitigation": "Hot standby transcoder takes over (< 1s). Player buffer hides the gap" }
      ],
      "costDrivers": [
        "Egress bandwidth: 200 Tbps via multi-CDN (dominant cost)",
        "Transcoding GPU fleet: ~17K GPUs for 100K concurrent streams",
        "Origin shield storage and egress",
        "VOD archive: 800 TB/day in S3 standard, later moved to Infrequent Access"
      ],
      "multiRegion": "Ingest is regional where each streamer connects to the nearest POP. The CDN is global by nature. Chat channel state resides in regional Kafka, and cross-region raids route viewers via geo-DNS. VOD archives replicate to multi-region S3 for playback."
    }
  },
  title: "Design a Live Streaming Platform like Twitch",
  order: 61,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming scope with your interviewer: live video ingest and playback are the core, but chat scale, VOD archival, and DVR rewind each change the architecture. Ask whether LL-HLS (&lt;2s latency) is required or standard HLS (~5s) is acceptable, because that single answer shapes segment duration and CDN caching.</p>
          <ul>
            <li><strong>Live video ingest</strong>: Ingest RTMP/SRT streams from OBS Studio or mobile apps</li>
            <li><strong>Adaptive bitrate transcoding</strong>: Transcode live stream to 1080p, 720p, 480p, 360p + audio-only</li>
            <li><strong>Low-latency playback</strong>: Deliver via LL-HLS/HLS with 2-5 second glass-to-glass latency</li>
            <li><strong>Chat system</strong>: Real-time chat per channel (up to 50K msgs/sec for top channels)</li>
            <li><strong>VOD recording</strong>: Automatically save completed streams for on-demand playback</li>
            <li><strong>Clips generation</strong>: Allow viewers to clip the last 30-60 seconds of a live stream</li>
            <li><strong>Stream discovery</strong>: Browse by category, search, live viewer count ranking</li>
            <li><strong>DVR capability</strong>: Allow viewers to pause and rewind up to 2 hours of live content</li>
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
          <p>Your interviewer will probe whether you understand that egress bandwidth, rather than ingest, is the primary scaling challenge. Call out the 200 Tbps viewer-side number early, as it justifies CDN-first delivery and why chat must run on a completely separate real-time path from video segments.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: 2-5 seconds glass-to-glass (streamer camera to viewer screen)</li>
            <li><strong>High Availability</strong>: 99.99% for video playback. Stream MUST NOT drop during failover</li>
            <li><strong>Massive Scalability</strong>: 100K concurrent streams, 50M concurrent viewers</li>
            <li><strong>Cost Efficient</strong>: Video bandwidth is the primary cost center. Optimize CDN usage</li>
            <li><strong>Smooth Playback</strong>: Zero buffering, with ABR smoothly adapts to viewer&apos;s network</li>
            <li><strong>Chat Consistency</strong>: Chat messages in chronological order. Rate-limited per user</li>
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
          <p>Run this math aloud before drawing boxes, because the 200 Tbps egress line item is what makes interviewers lean in. Compare it to 600 Gbps ingest: origin can handle ingest regionally, but no single datacenter serves 50M concurrent viewers. That gap is why every byte must terminate at a CDN edge POP.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel">
            <p className="text-sm text-muted">In the room: ask HLS vs WebRTC early, because segment latency (2s to 10s) vs sub-second interaction changes your entire ingest path.</p>
          </div>
          <p>Walk your interviewer through two parallel pipelines: video flows from RTMP ingest to transcode to HLS segments to CDN, while chat flows WebSocket to Kafka to fan-out per channel. Never let chat backpressure block segment generation, because they share a viewer experience but not infrastructure.</p>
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
          <p>Work left to right on the video path first, where ingest and transcode accumulate latency, then cover chat fan-out, which is a separate scaling problem disguised as a feature.</p>
          <section>
            <h3>Ingest: Receiving the Live Stream</h3>
            <p>Every streamer connects with a stream key. Treat ingest as your authentication and quality gate before bytes hit expensive transcode GPUs.</p>
            <p>Streamer uses OBS Studio to broadcast via RTMP (Real-Time Messaging Protocol) to the ingest server. The stream key is unique per channel and acts as authentication. Typical settings: 1080p 60fps, 6 Mbps bitrate, x264 encoder, keyframe interval 2s.</p>
            <p>The RTMP Ingest Server receives the RTMP stream, decodes it, and validates the stream key (Redis lookup), bitrate limits, and correct keyframe interval. If valid, it forwards raw frames to the transcoding cluster.</p>
            <h4>RTMP vs SRT vs WebRTC for Ingest</h4>
            <ContentTable
              headers={["Protocol", "Pros", "Cons"]}
              rows={[
                { protocol: "RTMP", pros: "Universal, mature, every streaming software supports it", cons: "TCP-based (higher latency), no built-in encryption, technically deprecated" },
                { protocol: "SRT ⭐", pros: "UDP-based (lower latency), built-in AES encryption, forward error correction", cons: "Less universal than RTMP (growing adoption)" },
                { protocol: "WebRTC", pros: "No software needed (browser), ultra-low latency (< 500ms)", cons: "Complex at scale (STUN/TURN), quality/bitrate constraints" },
              ]}
            />
            <p>Twitch uses RTMP for ingest (compatibility) + internal SRT transport. Future: migrating to SRT or QUIC-based protocols.</p>
          </section>

          <section>
            <h3>Real-Time Transcoding: The Hardest Part</h3>
            <p>Unlike VOD transcoding, live transcoding must be <strong>real-time</strong>. Each second of video must be transcoded in &lt; 1 second (otherwise latency accumulates).</p>
            <h4>Pipeline per stream</h4>
            <ol>
              <li>Receive raw frames from ingest (1080p 60fps = 60 frames/sec)</li>
              <li>Transcode to multiple qualities IN PARALLEL:</li>
            </ol>
            <ContentTable
              headers={["Quality", "Resolution", "FPS", "Bitrate", "Encoder"]}
              rows={[
                { quality: "Source", resolution: "1080p", fps: "60", bitrate: "6 Mbps", encoder: "passthrough" },
                { quality: "High", resolution: "720p", fps: "60", bitrate: "3 Mbps", encoder: "x264/NVENC" },
                { quality: "Medium", resolution: "480p", fps: "30", bitrate: "1.5 Mbps", encoder: "x264/NVENC" },
                { quality: "Low", resolution: "360p", fps: "30", bitrate: "0.8 Mbps", encoder: "x264" },
                { quality: "Audio only", resolution: "N/A", fps: "N/A", bitrate: "128 Kbps", encoder: "AAC" },
              ]}
            />
            <p><strong>Real-time constraint</strong>: 1 second of 1080p 60fps must encode 60 frames across 4 qualities. x264 (CPU) takes ~5ms per frame, so 60 x 4 = 1.2s (too slow sequentially). Solution: <strong>Parallel encoding</strong>: each quality on its own CPU core/GPU stream. GPU (NVENC) takes ~1ms per frame, which gives 240ms total. At 100K concurrent streams: GPU approach needs ~17K GPUs vs 50K servers for CPU. GPU is 3x more cost-effective for live encoding.</p>
            <h4>HLS Segment Generation</h4>
            <p>Every 2 seconds, the encoded stream is cut into a segment (segment_000001.ts). The live playlist is updated with a sliding window of the last 3-5 segments. Clients poll the playlist every 1-2 seconds, discover new segments, and download them.</p>
          </section>

          <section>
            <h3>Low-Latency HLS (LL-HLS): Getting Below 3 Seconds</h3>
            <p><strong>Standard HLS latency breakdown</strong>: Encoder buffer (2s) + Segment duration (6s) + Player buffer (18s) + CDN propagation (1s) = ~25-30 seconds.</p>
            <p><strong>How to reduce</strong>:</p>
            <ol>
              <li><strong>Shorter segments</strong> (2s instead of 6): Reduces segment wait from 6s to 2s, but adds more HTTP requests and less CDN cache efficiency.</li>
              <li><strong>LL-HLS with Partial Segments ⭐</strong>: Push 200ms &quot;partial&quot; segments instead of waiting for full 2-second segments. Client downloads partials as produced. Latency: encoder buffer (2s) + partial (0.2s) + CDN (0.5s) + player (0.5s) = ~3 seconds.</li>
              <li><strong>HTTP/2 Server Push</strong>: Server pushes new partials without client polling.</li>
              <li><strong>Preload hints</strong>: Client pre-connects and waits for the next partial before it&apos;s ready.</li>
            </ol>
            <ContentTable
              headers={["Method", "Latency"]}
              rows={[
                { method: "Standard HLS", latency: "25-30 seconds" },
                { method: "Short segments", latency: "6-10 seconds" },
                { method: "LL-HLS ⭐", latency: "2-5 seconds" },
                { method: "WebRTC", latency: "< 1 second (but doesn't scale)" },
              ]}
            />
          </section>

          <section>
            <h3>Chat System: 50K Messages/Second Per Channel</h3>
            <p><strong>Architecture</strong>: The client sends over a WebSocket to the Chat Gateway, which publishes to Kafka, from which the Chat Processor (Flink) consumes and hands off to Fan-out.</p>
            <p>Chat Gateway (WebSocket servers): Each server handles 100K WebSocket connections. 50M viewers therefore need 500 WS servers. When a viewer sends a message, the WS server validates it and then publishes it to Kafka topic <code>chat-messages</code> keyed by channel_id.</p>
            <p>Chat Processor (Flink) handles: rate limiting (max 1 msg per 1.5s per user), spam filter, banned words, subscriber checks, and emote parsing.</p>
            <p><strong>Fan-out: The Scaling Challenge</strong>: 200K viewers x 50K msgs/sec = 10B pushes/sec (impossible). Solutions:</p>
            <ul>
              <li><strong>Message batching</strong>: Batch messages per 100ms window, giving 1 batch per 100ms.</li>
              <li><strong>Message sampling</strong>: Show only 20 msgs/sec to each viewer (randomly sampled), while highlighted messages are always shown. Result: 200K x 20 = 4M pushes/sec (manageable).</li>
              <li><strong>Redis Pub/Sub</strong>: Each WS server subscribes to Redis Pub/Sub for channels its clients watch. 1 Redis publish fans out to 500 server deliveries, and each delivers to ~400 local clients.</li>
              <li><strong>Sharding hot channels</strong>: Top 10 channels get dedicated chat infrastructure.</li>
            </ul>
          </section>

          <section>
            <h3>VOD: Automatic Stream Archive</h3>
            <p>During live stream: HLS segments are copied to S3 &quot;vod-archive&quot; bucket. After stream ends: generate complete HLS manifest, DASH manifest, thumbnail, optionally split into chapters, run content moderation, and make available for on-demand playback.</p>
            <p>Storage: 800 TB/day. Retention: 60 days (Twitch standard). Cost optimization: first 7 days on S3 Standard, 7-60 days on S3 Infrequent Access (50% cheaper).</p>
            <p><strong>Clips</strong>: When a viewer clicks &quot;Clip&quot;, the system captures the last 60 seconds from the HLS segments, concatenates them into an MP4, transcodes it to the clip format, and stores it permanently.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <h3>Start Stream</h3>
            <CodeBlock language="http" code={`POST /api/v1/streams/start
{
  "channel_id": "ch-uuid",
  "title": "Friday Night Gaming",
  "category": "Fortnite",
  "tags": ["English", "Competitive"],
  "language": "en"
}
Response: 200 OK
{
  "stream_id": "stream-uuid",
  "ingest_url": "rtmp://ingest-us-east.example.com/live",
  "stream_key": "live_sk_abc123def456",
  "recommended_settings": {
    "resolution": "1920x1080",
    "fps": 60,
    "bitrate": "6000 kbps",
    "keyframe_interval": 2,
    "encoder": "x264",
    "rate_control": "CBR"
  }
}`} />
          </section>
          <section>
            <h3>Get Live Stream (Viewer)</h3>
            <CodeBlock language="http" code={`GET /api/v1/streams/{channel_id}/live
Response: 200 OK
{
  "stream_id": "stream-uuid",
  "channel": {"name": "Ninja", "avatar": "..."},
  "title": "Friday Night Gaming",
  "viewer_count": 145230,
  "started_at": "2025-03-14T20:00:00Z",
  "manifest_url": "https://cdn.example.com/live/stream-uuid/master.m3u8",
  "chat_websocket": "wss://chat.example.com/ws/ch-uuid"
}`} />
          </section>
          <section>
            <h3>Send Chat Message</h3>
            <CodeBlock language="json" code={`// WebSocket message
{
  "type": "chat_message",
  "channel_id": "ch-uuid",
  "content": "PogChamp that was insane!"
}

// Server broadcast
{
  "type": "chat_message",
  "id": "msg-uuid",
  "user": {"name": "viewer123", "color": "#FF0000"},
  "content": "PogChamp that was insane!",
  "timestamp": "2025-03-14T20:15:23Z"
}`} />
          </section>
          <section>
            <h3>Create Clip</h3>
            <CodeBlock language="http" code={`POST /api/v1/clips
{
  "stream_id": "stream-uuid",
  "title": "Insane play!",
  "duration_seconds": 30,
  "offset_seconds": -30
}
Response: 201 Created
{
  "clip_id": "clip-uuid",
  "url": "https://cdn.example.com/clips/clip-uuid.mp4",
  "status": "processing"
}`} />
          </section>
          <section>
            <h3>Browse Streams</h3>
            <CodeBlock language="http" code={`GET /api/v1/streams?category=gaming&sort=viewers_desc&limit=20`} />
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
            <h3>MySQL: Stream & Channel Metadata</h3>
            <CodeBlock language="sql" code={`CREATE TABLE channels (
    channel_id      UUID PRIMARY KEY,
    user_id         UUID NOT NULL UNIQUE,
    name            VARCHAR(50) UNIQUE NOT NULL,
    display_name    VARCHAR(50),
    description     TEXT,
    avatar_url      TEXT,
    banner_url      TEXT,
    stream_key      VARCHAR(64) NOT NULL,
    follower_count  INT DEFAULT 0,
    subscriber_count INT DEFAULT 0,
    partner         BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMP
);

CREATE TABLE streams (
    stream_id       UUID PRIMARY KEY,
    channel_id      UUID NOT NULL,
    title           VARCHAR(255),
    category_id     INT,
    language        CHAR(2),
    status          ENUM('live', 'ended') DEFAULT 'live',
    viewer_count    INT DEFAULT 0,
    peak_viewers    INT DEFAULT 0,
    started_at      TIMESTAMP,
    ended_at        TIMESTAMP,
    vod_url         TEXT,
    duration_seconds INT,
    INDEX idx_channel (channel_id, started_at DESC),
    INDEX idx_category_live (category_id, status, viewer_count DESC),
    INDEX idx_live_viewers (status, viewer_count DESC)
);`} />
          </section>
          <section>
            <h3>Redis: Live State</h3>
            <ContentTable
              headers={["Key", "Type and value"]}
              rows={[
                { Key: "stream:{channel_id}", "Type and value": "Hash { stream_id, title, category, started_at, ingest_server, manifest_url, status }" },
                { Key: "viewers:{stream_id}", "Type and value": "INT (INCR/DECR on connect/disconnect)" },
                { Key: "stream_key:{key}", "Type and value": "channel_id" },
                { Key: "chat_rate:{user_id}:{channel_id}", "Type and value": "INT (INCR, check < 1 per 1.5 sec)" },
                { Key: "chat_banned:{channel_id}", "Type and value": "SET of user_ids" },
                { Key: "live_streams:{category}", "Type and value": "Sorted Set { channel_id: viewer_count }" },
              ]}
            />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <ContentTable
              headers={["Topic", "Purpose"]}
              rows={[
                { Topic: "stream-events", Purpose: "Stream started, ended, title changed" },
                { Topic: "chat-messages", Purpose: "Partitioned by channel_id for ordering" },
                { Topic: "viewer-events", Purpose: "Join, leave: for viewer count" },
                { Topic: "clip-requests", Purpose: "Async clip generation" },
                { Topic: "moderation-events", Purpose: "Ban, timeout, message delete" },
              ]}
            />
          </section>
          <section>
            <h3>S3: Video Storage</h3>
            <CodeBlock language="text" code={`Bucket: live-segments (short retention, 48 hours)
  /{stream_id}/720p/segment_000001.ts
  /{stream_id}/1080p/segment_000001.ts
  /{stream_id}/master.m3u8

Bucket: vod-archive (60-day retention)
  /{stream_id}/vod/master.m3u8
  /{stream_id}/vod/720p/segment_000001.ts

Bucket: clips (permanent)
  /{clip_id}/clip.mp4`} />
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
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Ingest server crash", solution: "Streamer's software auto-reconnects to backup ingest server, leaving a 2-5 sec gap" },
              { concern: "Transcoder crash", solution: "Hot standby transcoder per stream, with failover in < 1 second" },
              { concern: "CDN edge failure", solution: "CDN auto-routes to next nearest PoP. Viewer sees brief rebuffer" },
              { concern: "Origin storage failure", solution: "S3 11 nines durability, plus an origin shield with multiple backends" },
              { concern: "Chat server crash", solution: "The client reconnects over WS to a new server, and message history is replayed from Kafka" },
              { concern: "Viewer count drift", solution: "Periodic reconciliation: count actual WS connections per stream" },
              { concern: "Stream key leaked", solution: "Streamer can regenerate stream key instantly. Invalidate old key" },
            ]}
          />
          <section>
            <h3>Handling a Stream That Goes Viral (1K to 500K Viewers in Minutes)</h3>
            <p><strong>CDN cache</strong>: Before viral, segments cached at 2-3 PoPs. After viral, viewers from 100+ PoPs. Solution: origin shield (absorbs 90% edge misses), CDN pre-push to all PoPs when viewer count &gt; 50K, and multi-origin replication.</p>
            <p><strong>Transcoding</strong>: Migrate to dedicated transcoder (seamless, &lt; 1s gap). Add more quality options for ABR.</p>
            <p><strong>Chat</strong>: Migrate channel to dedicated chat cluster, enable message sampling, add slow mode (1 msg per 5s per user).</p>
          </section>
          <section>
            <h3>Stream Latency Optimization Budget</h3>
            <p>End-to-end: ~2.3 seconds total. Each step optimized: encoder buffer (500ms), ingest PoP (200ms), GPU transcode (200ms), LL-HLS partial segment (200ms), CDN edge (500ms), player buffer (500ms), decode+render (100ms). Trade-off: Lower latency = smaller buffer = more rebuffering. Let viewer choose.</p>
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
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Bandwidth dominates cost: size CDN egress before compute (5 min)</li>
                  <li>Live path: RTMP ingest to GPU transcode to ABR HLS ladder (6 min)</li>
                  <li>Transcoder hot standby per stream for GPU failover (5 min)</li>
                  <li>Viewer count via periodic WebSocket sweeps, not per-segment (5 min)</li>
                  <li>Separate chat onto Kafka-backed cluster with rate limits (4 min)</li>
                </ul>
              </li>
              <li>Lead with the cost reality: bandwidth dominates, since 50M viewers at 4 Mbps is hundreds of Tbps egress, making CDN architecture the centerpiece.</li>
              <li>Walk the live path: RTMP ingest to GPU transcode (ABR ladder) to LL-HLS segment packaging to CDN edge with origin shield.</li>
              <li>Explain transcoder failover: hot standby per stream so a GPU crash causes &lt;1 s gap, not a dead broadcast.</li>
              <li>Cover viewer count via periodic WebSocket server sweeps rather than a central Redis counter that breaks on connection drops.</li>
              <li>Separate chat onto its own Kafka-backed cluster with slow mode and message sampling when a stream goes viral.</li>
              <li>Mention VOD capture: same ingest feeds a parallel recording pipeline for replay/clips after the stream ends.</li>
              <li>Common pitfall: trying WebRTC for mass delivery, because it has no CDN support and cannot scale to millions of concurrent viewers.</li>
              <li>Related systems: for VOD file chunking and multi-resolution encoding pipelines, see <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link>, and for discovery and home feed ranking, see <Link prefetch={false} href="/system-design/problems/65-video-recommendation-engine" className="content-internal-link">Video Recommendation Engine</Link>.</li>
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
          <p>Live delivery trades latency against scale. These are the protocol and CDN choices your interviewer will ask you to justify.</p>
          <section>
            <h3>HLS vs DASH vs WebRTC for Live Delivery</h3>
            <ContentTable
              headers={["Protocol", "Pros", "Cons"]}
              rows={[
                { protocol: "HLS", pros: "Universal (iOS, Android, all browsers), works with CDN, LL-HLS brings latency to 2-5s", cons: "Higher latency than WebRTC" },
                { protocol: "DASH", pros: "Open standard (no Apple dependency), LL-DASH similar to LL-HLS", cons: "iOS Safari requires CMAF" },
                { protocol: "WebRTC", pros: "Ultra-low latency (< 500ms)", cons: "P2P doesn't scale to millions, no CDN support, no DRM" },
              ]}
            />
            <p>Industry moving to CMAF (unified format for HLS and DASH). Twitch uses a custom CMAF + chunked transfer encoding protocol achieving ~2-3 seconds end-to-end.</p>
          </section>

          <section>
            <h3>Viewer Count: Why It&apos;s Harder Than You Think</h3>
            <p><strong>Approach 1: Central counter (Redis INCR/DECR)</strong>: 50M viewers connecting/disconnecting causes millions of Redis ops/sec. WebSocket crashes inflate count (no DECR). Not recommended.</p>
            <p><strong>Approach 2: Periodic sweep ⭐ (Twitch&apos;s approach)</strong>: Each WS server reports per-stream count every 10 seconds. Aggregator sums reports. Self-correcting (if server crashes, it stops reporting). 10-second staleness is acceptable (&quot;145K viewers&quot; doesn&apos;t need to be exact).</p>
            <p><strong>Approach 3: HyperLogLog</strong>: For unique viewer count (not concurrent). 12 KB per stream regardless of viewer count, ±0.81% error.</p>
          </section>

          <section>
            <h3>Cost Analysis: Bandwidth Is Everything</h3>
            <p>50M concurrent viewers x 4 Mbps avg = 200 Tbps egress. 200 Tbps ÷ 8 = 25 TB/s x 3600 = 90M GB/hour. At $0.03/GB CDN cost: ~$2.7M per hour. This is why Twitch operates at a loss on bandwidth alone.</p>
            <p><strong>Cost optimization</strong>: ABR pushes lower qualities (default to 720p), multi-CDN with volume discounts, own CDN infrastructure (Twitch/Amazon saves 50-70%), P2P CDN (experimental), and codec efficiency (HEVC/AV1 saves 30-50% bandwidth).</p>
          </section>

          <section>
            <h3>Transcoding: Dedicated Per-Stream vs Shared Pool</h3>
            <p><strong>Dedicated</strong>: Isolated, predictable, but expensive and under-utilized.</p>
            <p style={{ marginTop: "1rem" }}><strong>Shared pool</strong>: Cost-efficient (6-8 streams per GPU), but noisy neighbor problem.</p>
            <p style={{ marginTop: "1rem" }}><strong>Hybrid ⭐ (Twitch)</strong>: Tier 1 partners (&gt; 1000 avg viewers) get dedicated. Tier 2 affiliates get shared pool (4 streams/instance). Tier 3 (&lt; 10 viewers): source quality only (no transcoding).</p>
          </section>
        </div>
      ),
    },
  ],
};
