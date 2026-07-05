import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, dagPipelineAscii } from "./ascii";

const capacityRows = [
  { metric: "DAU", calculation: "Given (product assumption)", value: "200M" },
  { metric: "Videos watched / day", calculation: "200M DAU \u00d7 ~6 videos", value: "1.2B" },
  { metric: "Avg video duration", calculation: "Given (typical workload assumption)", value: "10 min" },
  { metric: "Streaming bandwidth / video", calculation: "Given (assumption documented in value)", value: "5 Mbps (avg bitrate)" },
  { metric: "Concurrent viewers", calculation: "Given (peak load assumption)", value: "25M" },
  { metric: "Peak bandwidth", calculation: "25M \u00d7 5 Mbps", value: "125 Tbps" },
  { metric: "Videos uploaded / day", calculation: "Given (product assumption)", value: "500K" },
  { metric: "Avg original video size", calculation: "Given (typical workload assumption)", value: "500 MB" },
  { metric: "Upload storage / day", calculation: "500K \u00d7 500 MB", value: "250 TB" },
  { metric: "Transcoded versions (6 resolutions)", calculation: "250 TB \u00d7 3", value: "~750 TB/day" },
  { metric: "Total storage (existing)", calculation: "Given", value: "~1 EB (exabyte)" },
];

const ftRows = [
  { concern: "Upload failure", solution: "S3 multipart upload (resumable); client retries from last chunk" },
  { concern: "Transcoding failure", solution: "Retry failed segments; DLQ for persistent failures" },
  { concern: "CDN edge failure", solution: "CDN automatically routes to next closest PoP" },
  { concern: "Origin failure", solution: "S3 cross-region replication; CDN caches absorb the load" },
  { concern: "Video corruption", solution: "Checksum verification at each stage; re-transcode from original" },
  { concern: "Popularity surge", solution: "CDN pre-warming for predicted viral content; auto-scale origin" },
];



const kafkaEventDesign = `Topic: video-uploaded
  Partitions: 64 (partition by video_id — one upload job per partition)
  Retention: 7 days
  Producers: Upload Service (on S3 multipart complete + metadata insert)
  Consumers: DAG Scheduler / transcode workers (start pipeline)

Topic: video-ready
  Partitions: 64 (partition by video_id)
  Retention: 7 days
  Producers: Merge + HLS/DASH packaging task (manifest URL + rendition list)
  Consumers: Video Metadata DB updater, Elasticsearch indexer, CDN pre-warm worker

Topic: view-events
  Partitions: 256 (partition by video_id — aggregate per video)
  Retention: 24h (high-volume telemetry)
  Producers: Playback beacon API (client heartbeats every 10s, batched)
  Consumers: Flink view-aggregation job → Redis INCR + ClickHouse sink
  Dedup: (user_id, video_id) per 24h rolling window

Topic: search-index-updates (CDC)
  Partitions: 32 (partition by video_id)
  Producers: Debezium on MySQL videos table
  Consumers: Elasticsearch sync (title, tags, transcript, status)

Replication factor: 3, min.insync.replicas: 2 on all topics
Sync path: upload-url / metadata → MySQL row (status=processing) → video-uploaded → 201
Async path: transcode → video-ready → index + CDN; playback beacons → view-events → counters`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "15-video-streaming-platform",
      stars: 4,
  category: "media-streaming",
  difficulty: "medium",
  companies: ["Netflix","Google","Amazon","Disney"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["16-cdn-and-edge-delivery","03-network-protocols-http-grpc-websocket-dns","04-scaling-0-to-1m-users","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "15-video-streaming-platform",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "VOD-first (YouTube/Netflix style). Nail HLS vs DASH segment model, transcoding ladder, CDN edge caching with pre-signed URLs, and view-count aggregation without blocking playback.",
    "arch50": "Add live streaming (LL-HLS), DRM key delivery, per-title encoding, and cold-start / viral video hot-key mitigation on origin.",
    "arch75": "Staff: multi-CDN failover, cost of egress at 1B hours/month, and how to migrate encoding profiles without re-transcoding the entire library."
  },
  "preamble": {
    "prompt": "Design a video streaming platform like YouTube or Netflix. Users upload videos, the platform transcodes them into multiple quality levels, and viewers stream with adaptive bitrate playback. Support upload, playback, and view count analytics.",
    "clarifyingQuestions": [
      {
        "question": "VOD, live, or both?",
        "why": "VOD is upload → transcode → CDN cache. Live adds ingest RTMP/SRT, low-latency segment publishing, and no full-file pre-transcode."
      },
      {
        "question": "What's the average video length and upload volume?",
        "why": "10-min avg × 500K uploads/day = transcoding farm sizing. 1-hour 4K uploads dominate queue depth."
      },
      {
        "question": "Do we need DRM or is signed URLs enough?",
        "why": "Premium content needs Widevine/FairPlay license server. User-generated content often uses time-limited pre-signed CDN URLs."
      },
      {
        "question": "View counts — real-time or eventually consistent?",
        "why": "Real-time counters create hot keys on viral videos. Batch aggregation (Kafka → Flink) is standard for display counts."
      }
    ],
    "inScope": [
      "Video upload, transcoding pipeline, and metadata storage",
      "Adaptive bitrate playback (HLS/DASH)",
      "CDN edge delivery with pre-signed URLs",
      "View count aggregation",
      "Capacity estimation for storage and egress"
    ],
    "outOfScope": [
      "Recommendation / home feed ranking (#48, #65)",
      "Live chat and comments (#36)",
      "Full DRM license server internals",
      "Content moderation pipeline (#81)"
    ],
    "assumptions": [
      "500K new uploads/day, avg 10 min, 1080p source",
      "200M DAU, avg 1 hour watch time/day",
      "99.9% playback availability; upload can retry",
      "5 renditions per video: 360p–1080p + audio-only"
    ]
  },
  "probes": [
    {
      "question": "HLS or DASH — and how does adaptive bitrate actually work?",
      "answer": "HLS (Apple) uses MPEG-TS or fMP4 segments + m3u8 manifest listing variant playlists. DASH (ISO) uses MPD manifest with SegmentTemplate. Both expose a bitrate ladder; the player monitors buffer fill rate and switches renditions. Choose HLS for Apple/TV ecosystem; DASH for broader codec flexibility (AV1). Segment size: 2–6 sec — smaller = faster adaptation but more HTTP requests. Player logic: if buffer < 5 sec, downgrade; if buffer > 15 sec and bandwidth headroom, upgrade. Never switch mid-segment — wait for next keyframe-aligned boundary.",
      "level": "senior"
    },
    {
      "question": "Walk through the transcoding pipeline for a 10-minute 1080p upload.",
      "answer": "Upload → S3 multipart (client direct or via upload proxy) → SQS/Kafka event triggers transcode job. Worker pulls source, runs FFmpeg pipeline: probe → decode → scale to 5 renditions (360/480/720/1080 + audio) → encode (H.264/HEVC per device policy) → package into 4-sec fMP4 segments + generate master manifest. Output to S3 origin bucket partitioned by video_id/rendition/. Metadata service records renditions, duration, checksums. Typical 10-min 1080p: ~15 min wall-clock on 1 GPU worker for 5 renditions. Priority queue: premium creators and shorter videos first. Spot instances for batch; on-demand for SLA tier.",
      "level": "senior"
    },
    {
      "question": "How do pre-signed URLs work at the CDN edge?",
      "answer": "Origin (S3) is private. Playback API returns manifest URL signed with CloudFront/Fastly signed URL or signed cookie: HMAC over resource path + expiry + optional IP restriction. Edge validates signature locally — no origin round-trip for auth. Short TTL (1–4 hours) limits leak window. For segment URLs, sign the wildcard path /video/{id}/* once via cookie rather than per-segment signing (1000+ segments per video). Key rotation via dual active signing keys. Staff depth: mention token binding to session ID to prevent URL sharing on premium content.",
      "level": "senior"
    },
    {
      "question": "A video goes viral — 500K concurrent viewers. What breaks?",
      "answer": "Origin egress, not CDN — if cache hit ratio is healthy. Mitigations: (1) CDN cache segments with long TTL (immutable content — segment URL never changes); (2) origin shield PoP collapses origin fetches to 1 per segment globally; (3) pre-warm top segments on publish for trending feed; (4) separate 'hot video' bucket with higher CDN priority. View count aggregation breaks first: 500K/sec increments on one video_id. Fix: partition counter by viewer shard (video_id + random_bucket) → aggregate in Flink every 10 sec → display approximate count. Accept ±5% on display; exact count in analytics warehouse.",
      "level": "staff"
    },
    {
      "question": "How do you aggregate view counts without lying about 'views'?",
      "answer": "Define view: ≥30 sec watched or ≥25% of video (YouTube-style). Player beacons heartbeat every 10 sec to ingest API (batched, fire-and-forget). Kafka topic partitioned by video_id. Flink session window: dedupe by (user_id, video_id) per 24h — one counted view per user per day. Increment Redis HyperLogLog for unique viewers + separate counter for total watch-minutes. Display count: read Redis aggregate; flush to Cassandra/Postgres hourly for durability. Don't synchronously increment on every play start — that's a hot-key trap and counts scrubbed bots.",
      "level": "senior"
    },
    {
      "question": "Upload finishes but transcoding fails halfway. User experience?",
      "answer": "State machine: UPLOADING → UPLOADED → TRANSCODING → READY | FAILED. On partial failure (e.g., 1080p encode OOM): publish best-effort — ship 720p/480p renditions that succeeded, mark 1080p 'pending retry'. Player gets master manifest with available renditions only. Dead-letter queue for failed jobs; exponential backoff retry 3×. After 3 failures: notify creator, keep source in S3 for manual re-trigger. Idempotent job IDs (video_id + rendition) prevent duplicate encode on retry.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (single region, HLS only)",
      "description": "Monolith handles upload metadata + playback URLs. S3 origin, single FFmpeg worker pool, CloudFront CDN. PostgreSQL for video metadata. Synchronous transcode on upload (works up to ~1K uploads/day).",
      "components": [
        "Monolith",
        "S3",
        "FFmpeg workers",
        "CloudFront",
        "PostgreSQL"
      ],
      "trigger": "Transcode queue backlog exceeds 2 hours; playback stalls on upload spike"
    },
    {
      "phase": "Phase 2 — Scale (async transcode, ABR ladder)",
      "description": "Kafka job queue + GPU worker autoscaling. Multi-rendition HLS with master manifest. Pre-signed CDN URLs. Redis for view count aggregates. Separate upload service (multipart) from playback API.",
      "components": [
        "Kafka",
        "GPU transcode fleet",
        "Redis counters",
        "Signed CDN URLs",
        "Metadata service"
      ],
      "trigger": "Viral video origin egress spike; view count Redis hot key"
    },
    {
      "phase": "Phase 3 — Global (multi-CDN, per-title encoding)",
      "description": "Multi-region S3 with cross-region replication. Origin shield + secondary CDN failover. Per-title encoding (skip 1080p for low-complexity content). Flink view aggregation. AV1 renditions for supported devices.",
      "components": [
        "Multi-CDN",
        "Origin shield",
        "Flink analytics",
        "Per-title encoding",
        "Cross-region replication"
      ],
      "trigger": "Single CDN outage causes 30-min playback blackout; encoding cost exceeds storage cost"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Playback start p99 latency",
        "target": "< 2 sec",
        "rationale": "Manifest fetch + first segment from edge"
      },
      {
        "metric": "Playback availability",
        "target": "99.9%",
        "rationale": "Core product — ~43 min downtime/month"
      },
      {
        "metric": "Transcode completion p95",
        "target": "< 30 min",
        "rationale": "Upload-to-ready for 10-min 1080p video"
      },
      {
        "metric": "CDN cache hit ratio",
        "target": "> 95%",
        "rationale": "Origin egress cost control"
      }
    ],
    "incidents": [
      {
        "scenario": "CDN cache miss storm on new viral video",
        "detection": "Origin egress 10× baseline; CloudFront origin error rate spikes",
        "mitigation": "Enable origin shield; pre-warm top 50 segments via cache-prefetch API; temporarily extend segment TTL; rate-limit manifest requests per IP"
      },
      {
        "scenario": "Transcode worker pool exhausted during upload spike",
        "detection": "Kafka consumer lag > 100K; upload-to-ready SLA breach alerts",
        "mitigation": "Autoscale GPU workers; deprioritize re-transcode jobs; serve 720p-only for new uploads until backlog clears"
      },
      {
        "scenario": "Signed URL key compromise",
        "detection": "Abnormal bandwidth on premium content; URLs shared on forums",
        "mitigation": "Rotate signing key immediately; shorten TTL to 15 min; enable IP/session binding; audit access logs for pattern"
      }
    ],
    "costDrivers": [
      "CDN egress: 200M DAU × 1 hr/day × 2 Mbps avg ≈ 4.3 EB/month raw — CDN reduces origin cost but egress dominates",
      "Transcoding: 500K uploads × 5 renditions × ~$0.03/min GPU ≈ $750K/day at scale",
      "S3 storage: 500K × 10 min × 5 renditions × ~50 MB avg ≈ 1.25 PB/day ingested (lifecycle to Glacier for old renditions)"
    ],
    "multiRegion": "Active-active playback via geo-routed CDN (content replicated to regional origins). Upload lands in nearest region; async cross-region replication for popular content. Transcode runs in upload region; remote regions pull on first cache miss via origin shield."
  }
} as any,
  title: "Design a Video Streaming Platform (YouTube / Netflix)",
  order: 15,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about VOD vs live streaming, upload/transcode scope, and whether recommendations are in-band. Adaptive bitrate and CDN delivery are almost always core.</p>
          <ul>
          <li><strong>Upload videos</strong>: Users upload videos with title, description, tags, thumbnails</li>
          <li><strong>Stream videos</strong>: Adaptive bitrate streaming (adjust quality based on bandwidth)</li>
          <li><strong>Search videos</strong>: By title, description, tags, channel</li>
          <li><strong>Recommendations</strong>: Personalized "what to watch next"</li>
          <li><strong>Channels/Subscriptions</strong>: Subscribe to channels, receive updates</li>
          <li><strong>Engagement</strong>: Like, dislike, comment, share</li>
          <li><strong>Watch history</strong> and resume playback</li>
          <li><strong>Live streaming</strong> (optional: YouTube Live)</li>
          <li><strong>Monetization</strong>: Ads, premium subscriptions</li>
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
          <p>Your interviewer will care most about startup latency and buffering ratio on this problem. Video egress cost drives CDN placement — mention that before you draw boxes.</p>
          <ul>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Low Startup Latency</strong>: Video starts playing within 2 seconds</li>
          <li><strong>Smooth Playback</strong>: No buffering under normal network conditions</li>
          <li><strong>Scalability</strong>: 2B+ monthly active users, 500 hours of video uploaded per minute</li>
          <li><strong>Durability</strong>: Uploaded videos must never be lost</li>
          <li><strong>Global</strong>: Low latency streaming worldwide (CDN)</li>
          <li><strong>Cost Efficient</strong>: Video storage and bandwidth are the biggest costs</li>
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
        <p>Run this math before you size the CDN. Video bitrate and concurrent viewers tell you egress bandwidth; storage per hour of uploaded content drives origin cost.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: clarify VOD vs live upfront — live adds real-time transcoding and sub-5s glass-to-glass latency constraints.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by write vs read path. We split upload and playback because they have very different latency budgets.
            Uploads land in object storage, get transcoded into multiple bitrates, packaged as HLS/DASH segments, and distributed through a CDN with origin shielding.
            Metadata and engagement events flow through Kafka to async pipelines for search indexing and view counting.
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
            Next we walk through each box on the diagram. Cover the upload/transcode pipeline first, then CDN delivery, then async features like recommendations.
          </p>
          <section>
            <p>Keep the upload path off your API servers — clients write directly to object storage via pre-signed URLs.</p>
            <h3>Upload Flow</h3>
            <ol>
              <li>Client requests a pre-signed upload URL from Upload Service</li>
              <li>Client uploads video directly to S3 (chunked upload for large files)</li>
              <li>Upload Service creates a metadata record (status = "processing")</li>
              <li>Publishes video-uploaded event to Kafka</li>
              <li>Video Processing Pipeline picks up the event</li>
            </ol>
          </section>
          <section>
            <p>Transcoding is the expensive write-path step — parallelize by segment and package for adaptive bitrate switching.</p>
            <h3>Video Processing Pipeline: The Most Complex Part</h3>
            <p><strong>Step 1: Transcoding</strong>: Convert original video to multiple resolutions and bitrates: 240p (400 Kbps) through 4K (20 Mbps). Codec: H.264 (broad compatibility), H.265/HEVC (50% better compression), or AV1 (royalty-free, best compression). Parallel processing: split video into 10-second segments, transcode each in parallel, then reassemble.</p>
            <p><strong>Step 2: Adaptive Bitrate Streaming Packaging</strong>: HLS (HTTP Live Streaming) uses Master Playlist (.m3u8) referencing quality playlists. Client downloads master playlist, selects quality based on available bandwidth. If bandwidth drops, client switches to lower quality seamlessly. Each segment is 2-10 seconds, independently cacheable by CDN. DASH is the open standard alternative using .mpd manifest and .m4s segments.</p>
            <p><strong>Step 3: DRM Encryption</strong>: Widevine (Google/Android), FairPlay (Apple), PlayReady (Microsoft). Each segment encrypted with AES-128. License server provides decryption keys to authenticated clients.</p>
          </section>
          <section>
            <p>Edge caching is what makes global delivery feasible.</p>
            <h3>CDN (Content Delivery Network)</h3>
            <ul>
              <li>Popular videos (top 20%) cached at edge {'\u2192'} serve 80% of traffic</li>
              <li>Less popular {'\u2192'} fetch from origin, cache with shorter TTL</li>
              <li>Long tail {'\u2192'} direct from origin, no caching</li>
              <li>Global deployment: 200+ edge locations (PoPs) worldwide</li>
              <li>Origin shield: Intermediate cache layer reduces origin load</li>
              <li>Popular content: Push to edge proactively; Long tail: Pull on first request</li>
            </ul>
          </section>
          <section>
            <p>Recommendations are offline-computed — never block playback on ML inference.</p>
            <h3>Recommendation Service</h3>
            <ul>
              <li><strong>Collaborative filtering</strong>: "Users who watched X also watched Y"</li>
              <li><strong>Content-based</strong>: Similar genre, director, actors, tags</li>
              <li><strong>Deep learning</strong>: Video embeddings (analyze visual/audio content)</li>
              <li><strong>Serving</strong>: Pre-compute recommendations offline (Spark) {'\u2192'} cache in Redis {'\u2192'} serve in {'<'} 50 ms</li>
            </ul>
          </section>
          <section>
            <p>View counts are a classic async aggregation problem — buffer writes through Kafka so viral videos do not hammer a single counter.</p>
            <h3>View Count Aggregation Pipeline</h3>
            <p>Real-time view counting at scale: Client sends "view" event {'\u2192'} buffered on API server for 5 seconds {'\u2192'} Kafka topic view-events absorbs the write burst {'\u2192'} Flink streaming job aggregates per video per minute {'\u2192'} Redis INCR for real-time approximate display count {'\u2192'} ClickHouse stores granular view data for analytics. Hourly reconciliation batch job: exact count from ClickHouse {'\u2192'} update Redis and MySQL metadata.</p>
          </section>
          <section>
            <p>The scheduler leader assigns work — HA here prevents lost jobs.</p>
            <h3>DAG Scheduler (Pipeline Orchestrator)</h3>
            <p>The video processing pipeline has task dependencies that form a DAG. Orchestrator options: Temporal (recommended), AWS Step Functions, Apache Airflow. Tasks can run in parallel but merge must wait for ALL to complete. Each task retries independently: if 720p transcode fails, only that task retries.</p>
            <AsciiDiagram diagram={dagPipelineAscii} />
          </section>
          <section>
            <p>Video search reuses the inverted-index pattern from problem #12 — index metadata, not raw video bytes.</p>
            <h3>Search Service (Elasticsearch)</h3>
            <ul>
              <li>Indexed fields: Video title, description, tags, channel name, transcript</li>
              <li>Features: Full-text search with BM25 ranking, fuzzy matching, autocomplete</li>
              <li>Sync: Video metadata changes in MySQL {'\u2192'} Kafka CDC {'\u2192'} Elasticsearch consumer updates index ({'<'} 2 second lag)</li>
            </ul>
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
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
          <p>Sketch upload, playback manifest fetch, and watch-progress endpoints on the whiteboard — those three cover the core user journey.</p>
          <section>
            <h3>Upload Video</h3>
            <CodeBlock language="http" code={"POST /api/v1/videos/upload-url\nResponse: 200 OK\n{\n  \"upload_url\": \"https://s3.amazonaws.com/uploads/...\",\n  \"video_id\": \"video-uuid\"\n}\n\nPOST /api/v1/videos/{video_id}/metadata\n{\n  \"title\": \"System Design in 10 Minutes\",\n  \"description\": \"...\",\n  \"tags\": [\"system design\", \"tutorial\"],\n  \"category\": \"education\",\n  \"visibility\": \"public\"\n}"} />
          </section>
          <section>
            <h3>Stream Video</h3>
            <CodeBlock language="http" code={"GET /api/v1/videos/{video_id}/manifest\nResponse: 200 OK (redirects to CDN)\n{\n  \"manifest_url\": \"https://cdn.example.com/videos/{video_id}/manifest.m3u8\",\n  \"thumbnail_url\": \"https://cdn.example.com/videos/{video_id}/thumb.jpg\"\n}"} />
          </section>
          <section>
            <h3>Search</h3>
            <CodeBlock language="http" code={"GET /api/v1/search?q=system+design&type=video&sort=relevance"} />
          </section>
          <section>
            <h3>Get Recommendations</h3>
            <CodeBlock language="http" code={"GET /api/v1/recommendations?limit=20"} />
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
          <p>Your data model splits hot metadata in a relational DB from cold video segments in object storage — view events flow async to analytics.</p>
          <section>
            <h3>MySQL: Video Metadata (Sharded by video_id)</h3>
            <CodeBlock language="sql" code={"CREATE TABLE videos (\n    video_id        BIGINT PRIMARY KEY,\n    channel_id      BIGINT NOT NULL,\n    title           VARCHAR(100),\n    description     TEXT,\n    tags            JSON,\n    category        VARCHAR(50),\n    duration_sec    INT,\n    status          ENUM('processing', 'ready', 'failed', 'removed'),\n    visibility      ENUM('public', 'unlisted', 'private'),\n    view_count      BIGINT DEFAULT 0,\n    like_count      INT DEFAULT 0,\n    dislike_count   INT DEFAULT 0,\n    manifest_url    TEXT,\n    thumbnail_url   TEXT,\n    upload_date     TIMESTAMP,\n    INDEX idx_channel (channel_id, upload_date DESC)\n);"} />
          </section>
          <section>
            <h3>S3: Video Storage Structure</h3>
            <CodeBlock language="text" code={"Bucket: video-originals\n  /{video_id}/original.mp4\n\nBucket: video-transcoded\n  /{video_id}/manifest.m3u8\n  /{video_id}/240p/playlist.m3u8\n  /{video_id}/240p/segment_001.ts\n  ..."} />
          </section>
          <section>
            <h3>Cassandra: View Events</h3>
            <CodeBlock language="sql" code={"CREATE TABLE view_events (\n    video_id        BIGINT,\n    view_date       DATE,\n    view_hour       INT,\n    user_id         UUID,\n    watch_duration  INT,\n    quality         VARCHAR,\n    device          VARCHAR,\n    country         VARCHAR,\n    PRIMARY KEY ((video_id, view_date), view_hour, user_id)\n);"} />
          </section>
          <section>
            <h3>Redis: View Counters + Hot Video Cache</h3>
            <CodeBlock language="text" code={"Key:    views:{video_id}\nValue:  counter (INCR)\n\nKey:    video:meta:{video_id}\nValue:  Hash { title, channel, manifest_url, thumbnail_url }\nTTL:    3600"} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={"Topic: video-uploaded      → transcode pipeline trigger\nTopic: video-ready         → metadata + search index + CDN pre-warm\nTopic: view-events          → Flink → Redis view counters + ClickHouse\nTopic: search-index-updates → Elasticsearch sync (CDC from MySQL)"} />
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
          <p>Transcode backlog, CDN origin overload on viral videos, and segment delivery failures.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Specific: Handling a Viral Video</h3>
            <ol>
              <li>Video starts getting 10M views/minute</li>
              <li>CDN edge caches fill up {'\u2192'} 90% of requests served from edge</li>
              <li>View counter: Don't write to DB for every view. Batch in memory {'\u2192'} flush every 5 seconds</li>
              <li>Comment section: Rate limit comments per user; paginate aggressively</li>
            </ol>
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
          <p>DRM, live streaming, and recommendation ranking are stretch goals.</p>
          <section>
            <h3>Video Segment Prefetching</h3>
            <ul>
              <li>Client prefetches next 2-3 segments while playing current segment</li>
              <li>If user seeks to a new position {'\u2192'} cancel prefetch, start buffering from seek point</li>
              <li>Adaptive: if bandwidth is high, prefetch more; if low, prefetch less</li>
            </ul>
          </section>
          <section>
            <h3>Thumbnail Generation</h3>
            <ul>
              <li>Extract frames at 10% intervals {'\u2192'} pick the most "interesting" frame (highest entropy, face detection)</li>
              <li>Or: generate "video preview" (6-second animated summary) shown on hover</li>
            </ul>
          </section>
          <section>
            <h3>Copyright / Content ID</h3>
            <ul>
              <li><strong>Audio fingerprinting</strong>: Match audio against copyrighted music database</li>
              <li><strong>Video fingerprinting</strong>: Perceptual hashing to detect re-uploads</li>
              <li><strong>Action</strong>: Block upload, mute audio, add ads, or allow with claim</li>
            </ul>
          </section>
          <section>
            <h3>Cost Optimization</h3>
            <ul>
              <li><strong>Storage tiering</strong>: Frequently accessed videos on SSD-backed S3; rarely viewed on S3 Glacier</li>
              <li><strong>Encoding optimization</strong>: Only transcode to 4K if original is 4K; don't upscale</li>
              <li><strong>CDN cost</strong>: Negotiate bandwidth tiers; use multi-CDN for cost and resilience</li>
              <li><strong>Keep original</strong>: Always keep the original file: codecs improve, and you can re-transcode later</li>
            </ul>
          </section>
          <section>
            <h3>Live Streaming Architecture</h3>
            <ul>
              <li>Ingest: RTMP from broadcaster {'\u2192'} transcoding server</li>
              <li>Real-time transcoding: Must be fast ({'<'} 1 second per segment)</li>
              <li>Delivery: HLS/DASH with very short segments (2 seconds) for low latency</li>
              <li>Glass-to-glass latency: Target {'<'} 5 seconds (use LL-HLS for {'<'} 3s)</li>
              <li>DVR: Store live segments for rewind/replay</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and VOD vs live scope (3 min)</li>
                <li>Upload and transcode pipeline (7 min)</li>
                <li>HLS/DASH adaptive streaming (6 min)</li>
                <li>CDN placement and origin shield (6 min)</li>
                <li>Async view counting sketch (3 min)</li>
              </ul>
            </li>
              <li>Clarify VOD vs live upfront — live adds real-time transcoding, short HLS segments, and glass-to-glass latency constraints.</li>
              <li>Walk the upload path: ingest {'\u2192'} transcode to multiple bitrates/resolutions {'\u2192'} package as HLS/DASH segments {'\u2192'} store in object storage.</li>
              <li>Place a CDN in front of segment delivery; discuss adaptive bitrate switching based on client bandwidth measurements.</li>
              <li>For VOD-only scope, state that live/LL-HLS is out of scope — segments are 6–10s, glass-to-glass latency is not a constraint.</li>
              <li>For live scope, target &lt;5s latency with 2-second segments and LL-HLS (partial segments + blocking playlist updates); trade segment size against CDN cache efficiency.</li>
              <li>Separate metadata (title, thumbnails, view counts) in a database from video blobs in S3 — never serve video through the API tier.</li>
              <li>Quantify bandwidth with Back-of-the-Envelope Estimation: 1M concurrent viewers × 5 Mbps = 5 Tbps peak egress — CDN is mandatory.</li>
              <li>Common pitfall: serving video files directly from origin without CDN — a viral video takes down the entire platform.</li>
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
          <p>Your interviewer will push on HLS vs DASH and where transcoding runs. Walk through each trade-off and state what you&apos;d pick for a YouTube-scale VOD platform.</p>
          <section>
            <h3>HLS vs DASH vs WebRTC: Choosing the Streaming Protocol</h3>
            <p>HLS is the most widely compatible (all browsers + native iOS/Android). DASH is the open standard. WebRTC offers {'<'} 500ms latency but no DRM and doesn't scale to millions of viewers. YouTube/Netflix choose HLS + DASH leveraging existing CDN infrastructure. CMAF is the future standard unifying both.</p>
          </section>
          <section>
            <h3>Codec Selection: H.264 vs H.265 vs AV1</h3>
            <p>H.264 has universal support. H.265 is 50% better compression but expensive licensing. AV1 is 30% better than H.265, royalty-free, but 50-100x slower encoding. Netflix's actual approach: encode in multiple codecs per resolution, serve the best codec the client supports.</p>
          </section>
          <section>
            <h3>Pre-Signed Upload URL: Why Upload Directly to S3?</h3>
            <p>Naive approach (Client {'\u2192'} API Server {'\u2192'} S3) makes the API server a bottleneck proxying gigabytes of video with double bandwidth cost. Direct upload via pre-signed S3 URL: API server handles only metadata, S3 handles the heavy lifting, resumable via multipart upload.</p>
          </section>
          <section>
            <h3>View Count: Why Not Just INCREMENT a Database Counter?</h3>
            <p>At 1M concurrent viewers, naively incrementing a DB counter would cause lock contention. YouTube's actual approach: client sends "view" event {'\u2192'} buffered in memory {'\u2192'} batch flush to Kafka {'\u2192'} Flink aggregates per video per minute {'\u2192'} Redis INCR for approximate real-time count {'\u2192'} exact counts reconciled hourly.</p>
          </section>
          <section>
            <h3>Storage Tiering: The 80/20 Rule for Video</h3>
            <p>20% of videos account for 80% of views (power law). Hot Storage: top 20% most-viewed + all videos uploaded in last 7 days. Warm Storage: videos with {'>'} 10 views/month. Cold Storage (Glacier): videos with {'<'} 10 views/month and older than 1 year. Auto-tiering monitors access patterns and moves content between tiers. At Netflix scale, this saves hundreds of millions per year.</p>
          </section>
          <section>
            <h3>Why MySQL for Video Metadata</h3>
            <p>Video metadata access patterns (listing by channel sorted by date, complex admin queries with JOINs) need relational queries: MySQL excels. Video metadata is small ({'<'} 1KB per video, even at 1B videos = 1TB). Cassandra has no JOINs and known issues with counter columns.</p>
          </section>
        </div>
      ),
    },
  ],
};
