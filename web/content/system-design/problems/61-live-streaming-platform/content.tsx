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



const kafkaEventDesign = `Topic: live_streaming_platform-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "live_streaming_platform-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: live_streaming_platform-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Live Streaming Platform like Twitch: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["realtime","queue"], []);
export const content: ProblemContent = {
  slug: "61-live-streaming-platform",
  category: "media-streaming",
  difficulty: "hard",
  companies: ["Amazon","Google","Meta","ByteDance"],
  apiErrorDomains: ["realtime","queue"],
  relatedConcepts: ["03-network-protocols-http-grpc-websocket-dns","16-cdn-and-edge-delivery","31-system-design-interview-patterns","17-message-queues-fundamentals"],
  seniorDepth: {
  "slug": "61-live-streaming-platform",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Live Streaming Platform like Twitch.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Ingest → transcode → distribute pipeline, WebRTC vs RTMP, Low-latency HLS?",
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
      "Ingest → transcode → distribute pipeline",
      "WebRTC vs RTMP",
      "Low-latency HLS",
      "Chat overlay at scale",
      "DVR functionality"
    ],
    "outOfScope": [
      "Recommendation / home feed ranking (#48, #65)",
      "Live chat and comments (#36)",
      "DRM license server internals"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for live streaming platform in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Ingest → transcode → distribute pipeline?",
      "answer": "Ingest → transcode → distribute pipeline: upload → queue → transcode ladder (360p–1080p) → CDN. ABR switches on buffer health + throughput estimate. Chunked/resumable upload for large files. View counts via Kafka aggregate — not synchronous on play path. Segments immutable with long Cache-Control.",
      "level": "senior"
    },
    {
      "question": "How would you design WebRTC vs RTMP?",
      "answer": "WebRTC vs RTMP: SFU forwards streams; TURN for NAT. Simulcast for adaptive quality. Signaling for SDP; media on UDP.",
      "level": "senior"
    },
    {
      "question": "How would you design low-latency HLS?",
      "answer": "low-latency HLS: upload → queue → transcode ladder (360p–1080p) → CDN. ABR switches on buffer health + throughput estimate. Chunked/resumable upload for large files. View counts via Kafka aggregate — not synchronous on play path. Segments immutable with long Cache-Control.",
      "level": "senior"
    },
    {
      "question": "How would you design chat overlay at scale?",
      "answer": "chat overlay at scale: When designing chat overlay at scale in live streaming platform, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare chat overlay at scale to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design DVR functionality?",
      "answer": "DVR functionality: When designing dvr functionality in live streaming platform, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare dvr functionality to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Consumer lag and state backend size — partition skew leaves hot keys processing 10× events while others idle. Checkpoint duration exceeds interval, so recovery never catches up. Fix: rebalance partitions, increase parallelism on hot operators, tune RocksDB compaction, and alert on lag p99 before SLO breach.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core live streaming platform flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Live Streaming Platform like Twitch",
  order: 61,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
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
          <p><em>High-level architecture of the live streaming platform, from streamer ingest through CDN delivery to viewers, with the chat system running in parallel.</em></p>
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
