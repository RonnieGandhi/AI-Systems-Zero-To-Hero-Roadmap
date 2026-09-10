import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent streamers", calculation: "Given (peak load assumption)", value: "100K" },
  { metric: "Concurrent viewers", calculation: "Given (peak load assumption)", value: "50M" },
  { metric: "Avg viewers per stream", calculation: "Given (typical workload assumption)", value: "500 (power law: top 1% have 100K+)" },
  { metric: "Ingest bandwidth", calculation: "100K streams × 6 Mbps", value: "600 Gbps" },
  { metric: "Egress bandwidth", calculation: "50M viewers × 4 Mbps avg", value: "200 Tbps" },
  { metric: "Chat messages / sec", calculation: "From Chat messages / day ÷ 86400 (+ peak factor in value)", value: "500K (global); top stream: 50K/sec" },
  { metric: "VOD storage / day", calculation: "100K streams × 4 hrs avg × 2 GB/hr", value: "800 TB" },
  { metric: "Latency target", calculation: "Given (assumption documented in value)", value: "< 5 seconds (standard HLS); < 2 seconds (LL-HLS)" },
];



const kafkaEventDesign = `Topic: chat-messages
  Partitions: 256 (top channels get dedicated partitions)
  Partition key: channel_id (preserves message ordering per stream)
  Retention: 24h (replay on WS reconnect)
  Replication factor: 3, min.insync.replicas: 2

Producer: Chat Gateway (WebSocket servers, idempotent producer)
  Event: { message_id, channel_id, user_id, body, timestamp, badges[] }

Consumer groups:
  1. chat-fanout — Flink: 100ms tumbling window batch → push to WS subscribers
  2. moderation — auto-flag banned words, spam velocity → moderation-events
  3. vod-archive — persist chat alongside VOD recording in S3

Topic: stream-events (started, ended, title changed) → viewer count, discovery
Topic: viewer-events (join, leave) → real-time concurrent viewer metrics
Topic: clip-requests — async highlight clip generation

Sync path: chat message ACK < 50ms after Kafka publish
Async path: fan-out, moderation, and VOD archive never block message send
DLQ: chat-messages-dlq; alert when consumer lag > 10s on viral channels`;

const commonApiErrors = buildApiErrors(["realtime", "queue"], []);
export const content: ProblemContent = {
  slug: "61-live-streaming-platform",
  category: "media-streaming",
  difficulty: "hard",
  companies: ["Amazon", "Google", "Meta", "ByteDance"],
  apiErrorDomains: ["realtime", "queue"],
  relatedConcepts: ["03-network-protocols-http-grpc-websocket-dns", "16-cdn-and-edge-delivery", "31-system-design-interview-patterns", "17-message-queues-fundamentals"],
  seniorDepth: {
    "slug": "61-live-streaming-platform",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with RTMP ingest → transcode ladder → CDN HLS. Call out 200 Tbps egress as the dominant cost.",
      "arch50": "Add LL-HLS for <2s latency, chat at 50K msg/sec on top streams, WebSocket fan-out architecture.",
      "arch75": "Staff: 100K concurrent streamers × 600 Gbps ingest, DVR window storage, raid/host redirect, multi-CDN failover."
    },
    "preamble": {
      "prompt": "Design a live streaming platform like Twitch. Streamers broadcast video, viewers watch with low latency, chat runs alongside, and past broadcasts become VOD automatically.",
      "clarifyingQuestions": [
        { "question": "What glass-to-glass latency target?", "why": "Standard HLS ~5s vs LL-HLS ~2s changes segment duration and CDN caching." },
        { "question": "Peak concurrent viewers and streamers?", "why": "50M viewers × 4 Mbps = 200 Tbps egress — CDN is the entire architecture." },
        { "question": "Chat scale for top streams?", "why": "Top stream at 50K messages/sec needs sharded chat, not one WebSocket room." },
        { "question": "DVR rewind in scope?", "why": "2-hour rewind buffer adds continuous segment write to S3 during live." }
      ],
      "inScope": ["RTMP/SRT ingest", "Live transcode ladder", "CDN HLS/LL-HLS delivery", "Live chat at scale", "VOD from broadcast", "Stream discovery and follow"],
      "outOfScope": ["Video recommendation ranking (#65)", "Payment/subscription billing internals", "Content moderation ML"],
      "assumptions": ["100K concurrent streamers, 50M concurrent viewers", "Glass-to-glass < 5s standard, < 2s low-latency mode", "800 TB VOD storage per day from recordings"]
    },
    "probes": [
      { "question": "Why is egress 200 Tbps the hard problem?", "answer": "Ingest: 100K streams × 6 Mbps = 600 Gbps — large but regional. Egress: 50M viewers × 4 Mbps avg = 200 Tbps — no origin can serve that. Entire design pushes bytes to CDN edge POPs. Each viewer pulls HLS segments from nearest POP. Origin only feeds CDN mid-tier on cache miss. Multi-CDN (CloudFront + Fastly) for failover and rate negotiation.", "level": "senior" },
      { "question": "Walk through ingest to viewer playback.", "answer": "OBS sends RTMP to ingest (stream key auth via Redis). Ingest validates bitrate/keyframe interval, forwards to transcode cluster. Transcode produces 360p–1080p ladder + 2s segments. Segments push to CDN origin. Viewer player polls m3u8, downloads .ts/.m4s segments, ABR switches on buffer health. Chat runs parallel WebSocket path — never blocks video.", "level": "senior" },
      { "question": "How does chat scale to 50K messages/sec on one channel?", "answer": "Partition chat by channel_id. Kafka topic chat-events, partition per channel. Chat service instances subscribe to channel partitions. Viewers connect WebSocket to chat gateway sharded by channel hash. Messages batched 100ms before push to reduce frame overhead. Slow mode and subscriber-only mode reduce effective rate. Top 1% channels get dedicated chat cluster nodes.", "level": "senior" },
      { "question": "Standard HLS vs LL-HLS trade-off?", "answer": "Standard: 6s segments, 3-segment buffer = ~18s minimum latency, simple CDN caching. LL-HLS: 1s partial segments, blocking playlist updates, CDN must support LL-HLS spec — ~2s latency. Cost: LL-HLS doubles origin request rate (more frequent playlist polls). Use LL-HLS only for interactive streams; standard for 99% of viewers.", "level": "staff" },
      { "question": "How does DVR work for a 4-hour stream?", "answer": "While live, segments also write to S3 DVR bucket with rolling 2-hour window (delete older via lifecycle). Viewer rewind requests segments from DVR path instead of live edge. Same transcode output, dual write. Storage: 4 hr × 2 GB/hr × 100K streams max theoretical — most streams tiny; capacity plan on P99 concurrent per streamer.", "level": "staff" },
      { "question": "What breaks when a 500K-viewer raid hits a small channel?", "answer": "CDN may lack pre-warmed segments for destination channel. Chat partition hot. Transcode may not have enough ladder variants. Mitigation: raid pre-warms CDN cache for target stream key; chat auto-enables slow mode; redirect viewers with 302 to CDN POP with capacity.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1 — Single-region RTMP + HLS", "description": "One ingest cluster, FFmpeg transcode, single CDN. Chat on one Redis pub/sub.", "components": ["RTMP ingest", "FFmpeg ladder", "CDN", "Basic WebSocket chat"], "trigger": "10K concurrent streams; chat melts Redis at 5K msg/sec" },
      { "phase": "Phase 2 — Sharded chat + multi-CDN", "description": "Kafka chat pipeline, channel sharding, multi-CDN egress. VOD auto-save to S3.", "components": ["Kafka chat", "Multi-CDN", "S3 VOD", "Stream discovery service"], "trigger": "50M viewers; 200 Tbps egress quote; 50K msg/sec top channel" },
      { "phase": "Phase 3 — LL-HLS + global ingest", "description": "Regional ingest POPs, LL-HLS mode, DVR buffer, raid/host redirect, subscriber emotes CDN.", "components": ["Regional ingest", "LL-HLS", "DVR S3 window", "Raid redirect service"], "trigger": "<2s latency product requirement; global streamer base" }
    ],
    "operational": {
      "slos": [
        { "metric": "Playback start time", "target": "< 3 s", "rationale": "Viewer click to first frame" },
        { "metric": "Glass-to-glass latency (standard)", "target": "< 5 s", "rationale": "Interactive streamer-viewer experience" },
        { "metric": "Stream uptime during broadcast", "target": "99.99%", "rationale": "Drop loses viewers permanently" },
        { "metric": "Chat delivery p99", "target": "< 500 ms", "rationale": "Chat feels broken above 1s lag" }
      ],
      "incidents": [
        { "scenario": "CDN origin overload on viral stream", "detection": "Segment 5xx; rebuffer rate spikes", "mitigation": "Emergency CDN capacity request; reduce ladder to 720p max; enable subscriber-only" },
        { "scenario": "Ingest node loses stream key validation Redis", "detection": "All RTMP rejects; streamers cannot go live", "mitigation": "Redis replica promote; cached stream keys in ingest memory 60s" },
        { "scenario": "Transcode cluster lag", "detection": "Viewer sees frozen quality; segment age > 30s", "mitigation": "Pass-through source quality only; scale transcode workers" }
      ],
      "costDrivers": [
        "CDN egress: 200 Tbps dominant line item",
        "Ingest bandwidth: 600 Gbps",
        "VOD storage: 800 TB/day",
        "Transcode compute for 100K concurrent encodes"
      ],
      "multiRegion": "Ingest regional — streamer connects to nearest POP. CDN global by nature. Chat channel state in regional Kafka; cross-region raids route viewers via geo-DNS. VOD replicated to multi-region S3 for playback."
    }
  } as any,
  title: "Design a Live Streaming Platform like Twitch",
  order: 61,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming scope with your interviewer: live video ingest and playback are the core, but chat scale, VOD archival, and DVR rewind each change the architecture. Ask whether LL-HLS (&lt;2s latency) is required or standard HLS (~5s) is acceptable — that single answer shapes segment duration and CDN caching.</p>
          <ul>
            <li><strong>Go live</strong>: Streamers broadcast live video/audio from OBS, mobile app, or webcam</li>
            <li><strong>Watch live</strong>: Viewers watch live streams with minimal delay (&lt; 5 seconds glass-to-glass latency)</li>
            <li><strong>Live chat</strong>: Real-time chat alongside the stream (thousands of messages/sec for popular streams)</li>
            <li><strong>Stream discovery</strong>: Browse by category/game, recommended streams, search</li>
            <li><strong>Follow/Subscribe</strong>: Follow streamers for notifications; paid subscriptions for perks</li>
            <li><strong>VOD</strong>: Automatically save past broadcasts for on-demand viewing</li>
            <li><strong>Clips</strong>: Viewers create short clips (30-60 sec) from live streams</li>
            <li><strong>Emotes</strong>: Custom emoji/emotes per channel (subscriber-only emotes)</li>
            <li><strong>Stream quality</strong>: Adaptive bitrate: viewer selects or auto-adjusts quality</li>
            <li><strong>Raids/Hosts</strong>: Streamer redirects their audience to another channel</li>
            <li><strong>Moderation</strong>: Chat moderation tools (ban, timeout, slow mode, subscriber-only chat)</li>
            <li><strong>Monetization</strong>: Subscriptions, bits/donations, ads</li>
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
          <p>Your interviewer will probe whether you understand that egress bandwidth — not ingest — is the hard problem here. Call out the 200 Tbps viewer-side number early; it justifies CDN-first delivery and why chat must run on a completely separate real-time path from video segments.</p>
          <ul>
            <li><strong>Low Latency</strong>: Glass-to-glass latency &lt; 5 seconds (standard); &lt; 2 seconds (low-latency mode)</li>
            <li><strong>Scale</strong>: Support 100K+ concurrent streams; 50M+ concurrent viewers globally</li>
            <li><strong>Reliability</strong>: Stream must not drop: even momentary interruption loses viewers</li>
            <li><strong>Chat Performance</strong>: Handle 100K+ messages/sec across popular channels</li>
            <li><strong>Availability</strong>: 99.99%</li>
            <li><strong>Global Distribution</strong>: Low-latency viewing from any country</li>
            <li><strong>Cost Efficient</strong>: Video bandwidth is the #1 cost center; optimize CDN usage</li>
            <li><strong>DVR</strong>: Viewers can rewind live streams up to 2 hours</li>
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
          <p>Run this math aloud before drawing boxes — the 200 Tbps egress line item is what makes interviewers lean in. Compare it to 600 Gbps ingest: origin can handle ingest regionally, but no single datacenter serves 50M concurrent viewers. That gap is why every byte must terminate at a CDN edge POP.</p>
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
            <p className="text-sm text-muted">In the room: ask HLS vs WebRTC early — segment latency (2–10s) vs sub-second interaction changes your entire ingest path.</p>
          </div>
          <p>Walk your interviewer through two parallel pipelines: video flows RTMP ingest → transcode → HLS segments → CDN, while chat flows WebSocket → Kafka → fan-out per channel. Never let chat backpressure block segment generation — they share a viewer experience but not infrastructure.</p>
          <p>Ingest and transcode run in the origin region; CDN carries 200 Tbps to viewers while chat shards by channel on a separate real-time path.</p>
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
          <p>Next we walk through each box on the diagram. Work left to right on the video path first — ingest and transcode are where latency accumulates — then cover chat fan-out, which is a separate scaling problem disguised as a feature.</p>
          <section>
            <p>Every streamer connects with a stream key; treat ingest as your authentication and quality gate before bytes hit expensive transcode GPUs.</p>
            <h3>Ingest: Receiving the Live Stream</h3>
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
                { quality: "Audio only", resolution: "—", fps: "—", bitrate: "128 Kbps", encoder: "AAC" },
              ]}
            />
            <p><strong>Real-time constraint</strong>: 1 second of 1080p 60fps must encode 60 frames across 4 qualities. x264 (CPU) takes ~5ms per frame → 60 × 4 = 1.2s (too slow sequentially). Solution: <strong>Parallel encoding</strong>: each quality on its own CPU core/GPU stream. GPU (NVENC): ~1ms per frame → 240ms total. At 100K concurrent streams: GPU approach needs ~17K GPUs vs 50K servers for CPU. GPU is 3× more cost-effective for live encoding.</p>
            <h4>HLS Segment Generation</h4>
            <p>Every 2 seconds, the encoded stream is cut into a segment (segment_000001.ts). The live playlist is updated with a sliding window of the last 3-5 segments. Clients poll the playlist every 1-2 seconds, discover new segments, and download them.</p>
          </section>

          <section>
            <h3>Low-Latency HLS (LL-HLS): Getting Below 3 Seconds</h3>
            <p><strong>Standard HLS latency breakdown</strong>: Encoder buffer (2s) + Segment duration (6s) + Player buffer (18s) + CDN propagation (1s) = ~25-30 seconds.</p>
            <p><strong>How to reduce</strong>:</p>
            <ol>
              <li><strong>Shorter segments</strong> (2s instead of 6): Reduces segment wait from 6s → 2s, but more HTTP requests and less CDN cache efficiency.</li>
              <li><strong>LL-HLS with Partial Segments ⭐</strong>: Push 200ms "partial" segments instead of waiting for full 2-second segments. Client downloads partials as produced. Latency: encoder buffer (2s) + partial (0.2s) + CDN (0.5s) + player (0.5s) = ~3 seconds.</li>
              <li><strong>HTTP/2 Server Push</strong>: Server pushes new partials without client polling.</li>
              <li><strong>Preload hints</strong>: Client pre-connects and waits for the next partial before it's ready.</li>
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
            <p><strong>Architecture</strong>: Client → WebSocket → Chat Gateway → Kafka → Chat Processor (Flink) → Fan-out.</p>
            <p>Chat Gateway (WebSocket servers): Each server handles 100K WebSocket connections. 50M viewers → 500 WS servers. Viewer sends message → WS server validates → publishes to Kafka topic <code>chat-messages</code> keyed by channel_id.</p>
            <p>Chat Processor (Flink) handles: rate limiting (max 1 msg per 1.5s per user), spam filter, banned words, subscriber checks, and emote parsing.</p>
            <p><strong>Fan-out: The Scaling Challenge</strong>: 200K viewers × 50K msgs/sec = 10B pushes/sec (impossible). Solutions:</p>
            <ul>
              <li><strong>Message batching</strong>: Batch messages per 100ms window → 1 batch per 100ms.</li>
              <li><strong>Message sampling</strong>: Show only 20 msgs/sec to each viewer (randomly sampled); highlighted messages always shown. Result: 200K × 20 = 4M pushes/sec (manageable).</li>
              <li><strong>Redis Pub/Sub</strong>: Each WS server subscribes to Redis Pub/Sub for channels its clients watch. 1 Redis publish → 500 server deliveries → each delivers to ~400 local clients.</li>
              <li><strong>Sharding hot channels</strong>: Top 10 channels get dedicated chat infrastructure.</li>
            </ul>
          </section>

          <section>
            <h3>VOD: Automatic Stream Archive</h3>
            <p>During live stream: HLS segments are copied to S3 "vod-archive" bucket. After stream ends: generate complete HLS manifest, DASH manifest, thumbnail, optionally split into chapters, run content moderation, and make available for on-demand playback.</p>
            <p>Storage: 800 TB/day. Retention: 60 days (Twitch standard). Cost optimization: first 7 days on S3 Standard, 7-60 days on S3 Infrequent Access (50% cheaper).</p>
            <p><strong>Clips</strong>: Viewer clicks "Clip" → capture last 60 seconds from HLS segments → concatenate into MP4 → transcode to clip format → store permanently.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
            <CodeBlock language="text" code={`stream:{channel_id}    → Hash { stream_id, title, category, started_at, ingest_server, manifest_url, status }
viewers:{stream_id}    → INT (INCR/DECR on connect/disconnect)
stream_key:{key}       → channel_id
chat_rate:{user_id}:{channel_id}  → INT (INCR, check < 1 per 1.5 sec)
chat_banned:{channel_id}  → SET of user_ids
live_streams:{category}  → Sorted Set { channel_id: viewer_count }`} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={`Topic: stream-events         (stream started, ended, title changed)
Topic: chat-messages          (partitioned by channel_id for ordering)
Topic: viewer-events          (join, leave — for viewer count)
Topic: clip-requests          (async clip generation)
Topic: moderation-events      (ban, timeout, message delete)`} />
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
              { concern: "Ingest server crash", solution: "Streamer's software auto-reconnects to backup ingest server; 2-5 sec gap" },
              { concern: "Transcoder crash", solution: "Hot standby transcoder per stream; failover in < 1 second" },
              { concern: "CDN edge failure", solution: "CDN auto-routes to next nearest PoP; viewer sees brief rebuffer" },
              { concern: "Origin storage failure", solution: "S3 11 nines durability; origin shield with multiple backends" },
              { concern: "Chat server crash", solution: "WS reconnect → new server; message history replayed from Kafka" },
              { concern: "Viewer count drift", solution: "Periodic reconciliation: count actual WS connections per stream" },
              { concern: "Stream key leaked", solution: "Streamer can regenerate stream key instantly; invalidate old key" },
            ]}
          />
          <section>
            <h3>Handling a Stream That Goes Viral (1K → 500K Viewers in Minutes)</h3>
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
                  <li>Bandwidth dominates cost — size CDN egress before compute (5 min)</li>
                  <li>Live path: RTMP ingest → GPU transcode → ABR HLS ladder (6 min)</li>
                  <li>Transcoder hot standby per stream for GPU failover (5 min)</li>
                  <li>Viewer count via periodic WebSocket sweeps, not per-segment (5 min)</li>
                  <li>Separate chat onto Kafka-backed cluster with rate limits (4 min)</li>
                </ul>
              </li>
              <li>Lead with the cost reality: bandwidth dominates — 50M viewers at 4 Mbps is hundreds of Tbps egress, so CDN architecture is the centerpiece.</li>
              <li>Walk the live path: RTMP ingest → GPU transcode (ABR ladder) → LL-HLS segment packaging → CDN edge with origin shield.</li>
              <li>Explain transcoder failover: hot standby per stream so a GPU crash causes &lt;1 s gap, not a dead broadcast.</li>
              <li>Cover viewer count via periodic WebSocket server sweeps — not a central Redis counter that breaks on connection drops.</li>
              <li>Separate chat onto its own Kafka-backed cluster with slow mode and message sampling when a stream goes viral.</li>
              <li>Mention VOD capture: same ingest feeds a parallel recording pipeline for replay/clips after the stream ends.</li>
              <li>Common pitfall: trying WebRTC for mass delivery — it has no CDN support and cannot scale to millions of concurrent viewers.</li>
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
          <p>Live delivery trades latency against scale — these are the protocol and CDN choices your interviewer will ask you to justify.</p>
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
            <h3>Viewer Count: Why It's Harder Than You Think</h3>
            <p><strong>Approach 1: Central counter (Redis INCR/DECR)</strong>: 50M viewers connecting/disconnecting causes millions of Redis ops/sec. WebSocket crashes inflate count (no DECR). Not recommended.</p>
            <p><strong>Approach 2: Periodic sweep ⭐ (Twitch's approach)</strong>: Each WS server reports per-stream count every 10 seconds. Aggregator sums reports. Self-correcting (if server crashes, it stops reporting). 10-second staleness is acceptable ("145K viewers" doesn't need to be exact).</p>
            <p><strong>Approach 3: HyperLogLog</strong>: For unique viewer count (not concurrent). 12 KB per stream regardless of viewer count, ±0.81% error.</p>
          </section>

          <section>
            <h3>Cost Analysis: Bandwidth Is Everything</h3>
            <p>50M concurrent viewers × 4 Mbps avg = 200 Tbps egress. 200 Tbps ÷ 8 = 25 TB/s × 3600 = 90M GB/hour. At $0.03/GB CDN cost: ~$2.7M per hour. This is why Twitch operates at a loss on bandwidth alone.</p>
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
