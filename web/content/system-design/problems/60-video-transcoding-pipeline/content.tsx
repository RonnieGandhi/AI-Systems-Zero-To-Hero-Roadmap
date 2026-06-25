import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Videos uploaded / hour", calculation: "Given (assumption documented in value)", value: "10,000" },
  { metric: "Avg original video duration", calculation: "Given (typical workload assumption)", value: "10 minutes" },
  { metric: "Avg original file size", calculation: "Given (typical workload assumption)", value: "1 GB" },
  { metric: "Upload storage / day", calculation: "Derived from upstream throughput × size", value: "240 TB" },
  { metric: "Transcoded variants per video", calculation: "6 resolutions × 2 codecs", value: "12" },
  { metric: "Expansion factor (transcoded/original)", calculation: "Given", value: "~3×" },
  { metric: "Transcoded storage / day", calculation: "Derived from upstream throughput × size", value: "720 TB" },
  { metric: "CPU-hours per video (H.264)", calculation: "Given", value: "~2 CPU-hours" },
  { metric: "GPU-hours per video (H.265/AV1)", calculation: "Given", value: "~0.5 GPU-hours" },
  { metric: "Total compute / day", calculation: "240K videos × (2 CPU-h + 0.5 GPU-h)", value: "~480K CPU-hours + ~120K GPU-hours" },
];



const kafkaEventDesign = `Topic: video_transcoding_pipeline-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "video_transcoding_pipeline-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: video_transcoding_pipeline-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Video Transcoding Pipeline: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "60-video-transcoding-pipeline",
  category: "media-streaming",
  difficulty: "hard",
  companies: ["Netflix","Google","Twitch","AWS"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals","31-system-design-interview-patterns","21-storage-types-block-file-object","04-scaling-0-to-1m-users"],
  seniorDepth: {
  "slug": "60-video-transcoding-pipeline",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Video Transcoding Pipeline.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: DAG-based job orchestration, GPU worker pools, Codec selection?",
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
      "DAG-based job orchestration",
      "GPU worker pools",
      "Codec selection",
      "Chunk-level parallelism",
      "Retry & poison pill handling",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Recommendation / home feed ranking (#48, #65)",
      "Live chat and comments (#36)",
      "DRM license server internals"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for video transcoding pipeline in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design DAG-based job orchestration?",
      "answer": "DAG-based job orchestration: bucket scheduled time in Redis ZSET; workers atomic ZREM claim. Exactly-once execution = idempotent task handler + dedup key (task_id + run_date). DAG deps via counter (decrement when upstream completes). Missed fire: misfire policy (skip vs catch-up). Leader election for scheduler singleton.",
      "level": "senior"
    },
    {
      "question": "How would you design GPU worker pools?",
      "answer": "GPU worker pools: When designing gpu worker pools in video transcoding pipeline, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare gpu worker pools to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design codec selection?",
      "answer": "codec selection: When designing codec selection in video transcoding pipeline, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare codec selection to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design chunk-level parallelism?",
      "answer": "chunk-level parallelism: chunk files (4MB) with content hash — dedup identical blocks across users. Delta sync: rsync-style rolling hash for changed chunks only. Conflict: last-writer-wins vs version vectors for multi-device edit. Metadata in SQL; blobs in object store. Notify changes via long-poll or WebSocket.",
      "level": "staff"
    },
    {
      "question": "How would you design retry & poison pill handling?",
      "answer": "retry & poison pill handling: circuit opens after error rate threshold — fail fast, probe half-open. Bulkhead thread pools isolate dependencies. Retries with jitter on idempotent ops only. Timeout budget per hop (100ms × 3 hops = 300ms client budget). Shed load before retry storm collapses upstream.",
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
      "description": "Monolith or minimal services proving core video transcoding pipeline flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Video Transcoding Pipeline",
  order: 60,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Ingest videos</strong>: Accept uploaded video files in any format (MP4, AVI, MOV, MKV, WebM)</li>
          <li><strong>Multi-resolution transcoding</strong>: Convert to multiple resolutions (240p, 360p, 480p, 720p, 1080p, 4K)</li>
          <li><strong>Multi-codec support</strong>: Encode in H.264, H.265/HEVC, VP9, AV1</li>
          <li><strong>Adaptive bitrate packaging</strong>: Package into HLS (.m3u8 + .ts) and DASH (.mpd + .m4s)</li>
          <li><strong>Audio processing</strong>: Extract, normalize, and transcode audio (AAC, Opus) at multiple bitrates</li>
          <li><strong>Subtitle extraction</strong>: Auto-generate subtitles via speech-to-text; support uploaded subtitle files</li>
          <li><strong>Thumbnail generation</strong>: Extract keyframes, generate sprite sheets for seek preview</li>
          <li><strong>DRM encryption</strong>: Encrypt segments with Widevine/FairPlay/PlayReady</li>
          <li><strong>Watermarking</strong>: Forensic or visible watermarking for content protection</li>
          <li><strong>Progress tracking</strong>: Real-time progress reporting for upload → transcode → ready</li>
          <li><strong>Priority queues</strong>: Premium content (paid creators) gets transcoded faster</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Throughput</strong>: Process 10,000+ videos/hour</li>
          <li><strong>Latency</strong>: Standard video ready within 30 minutes; short videos (&lt; 5 min) within 5 minutes</li>
          <li><strong>Durability</strong>: Original uploaded file NEVER lost; transcoded outputs can be regenerated</li>
          <li><strong>Fault Tolerance</strong>: Any step failure → retry that step, not the entire pipeline</li>
          <li><strong>Cost Efficient</strong>: GPU for H.265/AV1; CPU for H.264; spot instances for non-urgent work</li>
          <li><strong>Scalability</strong>: Auto-scale based on queue depth; handle viral upload spikes</li>
          <li><strong>Quality</strong>: Output quality comparable to or better than input</li>
          <li><strong>Idempotent</strong>: Re-running a failed job produces the same output</li>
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
          <p><em>The transcoding pipeline accepts uploaded videos, probes them for format info, splits into segments, transcodes in parallel across multiple resolutions/codecs, packages into HLS/DASH, and runs post-processing (thumbnails, subtitles, moderation, DRM).</em></p>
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
            <h3>Segment-Based Parallel Transcoding: The Core Optimization</h3>
            <p><strong>Why split into segments?</strong> Without splitting: 1 video × 6 resolutions = 6 tasks at 20 minutes each = 20 min wall-clock. With splitting (10-second segments): 60 segments × 6 resolutions = 360 tasks at ~3 seconds each = ~30 seconds wall-clock with 40 workers.</p>
            <p><strong>GOP-aligned splitting</strong>: Must split at GOP boundaries (I-frame positions). FFmpeg: <code>ffmpeg -i input.mp4 -c copy -f segment -segment_time 10 -reset_timestamps 1 segment_%03d.mp4</code>. The <code>-c copy</code> flag ensures no re-encoding during split (fast, lossless).</p>
            <p><strong>Reassembly</strong>: FFmpeg concat demuxer. For HLS, segments ARE the final output: no reassembly needed! Just generate the .m3u8 playlist.</p>
          </section>

          <section>
            <h3>FFmpeg Command Breakdown</h3>
            <h4>H.264 (CPU)</h4>
            <CodeBlock language="bash" code={`ffmpeg -i segment_005.mp4 -vf "scale=1280:720" -c:v libx264 -preset medium -crf 23 -profile:v high -level 4.0 -maxrate 3M -bufsize 6M -g 48 -sc_threshold 0 -an segment_005_720p.ts`} />
            <h4>H.265 (GPU NVENC)</h4>
            <CodeBlock language="bash" code={`ffmpeg -i segment_005.mp4 -vf "scale=1280:720" -c:v hevc_nvenc -preset p5 -rc:v vbr -cq 28 -maxrate 1.5M -bufsize 3M -g 48 -tag:v hvc1 segment_005_720p_h265.ts`} />
          </section>

          <section>
            <h3>Pipeline Orchestrator: Temporal/Step Functions</h3>
            <p>Kafka consumers alone can't express complex DAG dependencies. <strong>Temporal ⭐</strong> provides DAG definition, per-step retries with exponential backoff, workflow state persistence, visibility dashboard, timeouts, and versioning. Each step has a retry policy with configurable initial interval, maximum interval, maximum attempts, and non-retryable errors.</p>
            <CodeBlock language="text" code={`@workflow
def transcode_pipeline(video_id, s3_key):
    probe_result = await probe_video(s3_key)
    segments = await split_video(s3_key, probe_result)
    resolutions = determine_resolutions(probe_result)
    transcode_futures = []
    for res in resolutions:
        for segment in segments:
            future = transcode_segment.async(segment, res, 'h264')
            transcode_futures.append(future)
    transcoded = await all(transcode_futures)
    manifest = await package_hls_dash(transcoded, video_id)
    await all(
        generate_thumbnails(s3_key, probe_result),
        extract_audio(s3_key),
        content_moderation(s3_key),
        generate_subtitles(s3_key)
    )
    await encrypt_drm(manifest, video_id)
    await update_video_status(video_id, 'ready')`} />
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
            <h3>Initiate Upload</h3>
            <CodeBlock language="http" code={`POST /api/v1/videos/upload
{
  "filename": "vacation.mp4",
  "content_type": "video/mp4",
  "file_size_bytes": 1073741824,
  "title": "Summer Vacation 2025"
}
Response: 200 OK
{
  "video_id": "vid-uuid",
  "upload_url": "https://s3.amazonaws.com/originals/vid-uuid/upload?X-Amz-...",
  "upload_id": "multipart-upload-id",
  "max_chunk_size": 104857600
}`} />
          </section>
          <section>
            <h3>Check Transcoding Status</h3>
            <CodeBlock language="http" code={`GET /api/v1/videos/{video_id}/status
Response: 200 OK
{
  "video_id": "vid-uuid",
  "status": "transcoding",
  "pipeline_progress": {
    "probe": "completed",
    "split": "completed",
    "transcode": { "completed": 45, "total": 60, "percent": 75 },
    "package": "pending",
    "thumbnails": "completed",
    "moderation": "pending",
    "drm": "pending"
  },
  "estimated_completion": "2025-03-14T11:15:00Z",
  "started_at": "2025-03-14T10:45:00Z"
}`} />
          </section>
          <section>
            <h3>Retry Failed Pipeline</h3>
            <CodeBlock language="http" code={`POST /api/v1/videos/{video_id}/retry
{ "from_step": "transcode" }
Response: 200 OK
{ "status": "retrying", "retry_from": "transcode" }`} />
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
            <h3>MySQL: Video and Job Metadata</h3>
            <CodeBlock language="sql" code={`CREATE TABLE videos (
    video_id        VARCHAR(36) PRIMARY KEY,
    creator_id      VARCHAR(36) NOT NULL,
    title           VARCHAR(255),
    original_s3_key TEXT NOT NULL,
    original_format VARCHAR(10),
    duration_sec    INT,
    original_width  INT,
    original_height INT,
    original_codec  VARCHAR(20),
    original_bitrate_kbps INT,
    file_size_bytes BIGINT,
    status          ENUM('uploaded','probing','transcoding','packaging',
                         'moderating','ready','failed','removed') DEFAULT 'uploaded',
    preset          VARCHAR(20) DEFAULT 'standard',
    priority        ENUM('low','normal','high','urgent') DEFAULT 'normal',
    manifest_url    TEXT,
    thumbnail_url   TEXT,
    error_message   TEXT,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    completed_at    TIMESTAMP,
    INDEX idx_status (status),
    INDEX idx_creator (creator_id, created_at DESC)
);

CREATE TABLE transcoding_tasks (
    task_id         VARCHAR(36) PRIMARY KEY,
    video_id        VARCHAR(36) NOT NULL,
    task_type       ENUM('probe','split','transcode','package','thumbnail',
                         'audio','moderation','drm','subtitle'),
    resolution      VARCHAR(10),
    codec           VARCHAR(10),
    segment_index   INT,
    status          ENUM('pending','running','completed','failed','retrying'),
    worker_id       VARCHAR(36),
    s3_input_key    TEXT,
    s3_output_key   TEXT,
    started_at      TIMESTAMP,
    completed_at    TIMESTAMP,
    duration_ms     INT,
    error_message   TEXT,
    retry_count     INT DEFAULT 0,
    INDEX idx_video (video_id, task_type),
    INDEX idx_status (status),
    INDEX idx_worker (worker_id)
);`} />
          </section>
          <section>
            <h3>S3: Storage Structure</h3>
            <CodeBlock language="text" code={`Bucket: video-originals (NEVER deleted, cross-region replicated)
  /{video_id}/original.mp4

Bucket: video-segments (temporary, auto-delete after 7 days)
  /{video_id}/segments/segment_000.mp4

Bucket: video-transcoded (long-term, lifecycle policies)
  /{video_id}/h264/720p/segment_000.ts
  /{video_id}/h264/720p/playlist.m3u8
  /{video_id}/h265/720p/segment_000.ts
  /{video_id}/manifest.m3u8
  /{video_id}/manifest.mpd
  /{video_id}/thumbnails/thumb_001.jpg
  /{video_id}/subtitles/en.vtt
  /{video_id}/audio/aac_128k.m4a`} />
          </section>
          <section>
            <h3>Redis: Pipeline State + Queue Management</h3>
            <CodeBlock language="text" code={`pipeline:{video_id}   → Hash { status, current_step, transcode_completed, transcode_total, started_at, estimated_completion }
task_queue:transcode:cpu  → Sorted Set { task_id: priority_score }
task_queue:transcode:gpu  → Sorted Set { task_id: priority_score }
worker:{worker_id}  → Hash { status, current_task, last_heartbeat }`} />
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
              { concern: "Original file lost", solution: "S3 cross-region replication; 11 nines durability; versioning enabled" },
              { concern: "Transcode worker crash", solution: "Temporal detects heartbeat timeout → re-schedule on another worker" },
              { concern: "Segment transcode failure", solution: "Retry 3 times with backoff; after 3 failures → DLQ, alert ops" },
              { concern: "S3 upload failure", solution: "Retry with exponential backoff; S3 multipart for large segments" },
              { concern: "Worker pool exhaustion", solution: "Auto-scaling based on queue depth; alert if depth > 1000 for > 10 min" },
              { concern: "Corrupt input video", solution: "Probe step detects invalid file → fail fast, notify creator" },
              { concern: "Spot instance preemption", solution: "Task checkpointing; preempted task re-queued automatically" },
            ]}
          />
          <section>
            <h3>Handle Spot Instance Preemption</h3>
            <p>GPU instances are expensive. Spot instances save 60-80%. Strategy: use spot for transcoding workers (segment-based, each takes 3-10s, usually finishes before preemption). If preempted: worker marks task as "interrupted", Temporal re-schedules on another worker. Critical path (probe, package, publish) uses on-demand instances.</p>
          </section>
          <section>
            <h3>Quality Verification After Transcoding</h3>
            <p>Automated checks: duration match (±0.5s), frame count match, VMAF score (&gt; 80 for 720p, &gt; 85 for 1080p), audio-video sync (&lt; 50ms drift), black frame/freeze detection, and bitrate compliance (±20% of target). These checks add ~5 seconds per video but catch 0.1% of errors.</p>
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
              <li>Frame upload as async: accept the file to S3, return a job ID immediately — transcoding is minutes-long and must not block the API.</li>
              <li>Walk through the pipeline stages: probe → segment split → parallel transcode (CPU/GPU queues) → package HLS/DASH → publish to CDN origin.</li>
              <li>Explain why Temporal (or similar) orchestrates the workflow — heartbeat timeouts re-schedule failed segments on another worker automatically.</li>
              <li>Cover priority queues in Redis sorted sets: premium creators and trending videos jump ahead of long-tail backlog.</li>
              <li>Mention tiered codec strategy — H.264 for all uploads immediately, H.265/AV1 added only when view counts justify the GPU cost.</li>
              <li>Discuss spot instances for segment workers with checkpointing, keeping probe/package steps on on-demand instances.</li>
              <li>Common pitfall: monolithic FFmpeg on a single worker for a 2-hour 4K video — one crash loses all progress instead of retrying individual segments.</li>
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
            <h3>CRF vs CBR vs VBR: Bitrate Control Strategies</h3>
            <ContentTable
              headers={["Strategy", "Description", "Best For"]}
              rows={[
                { strategy: "CBR (Constant Bitrate)", description: "Every second uses same bitrate. Predictable but wastes bits on simple scenes.", best: "Live streaming (consistent bandwidth)" },
                { strategy: "VBR (Variable Bitrate)", description: "Bitrate varies by scene complexity. Better perceptual quality.", best: "VOD (pre-recorded)" },
                { strategy: "CRF ⭐ (Constant Rate Factor)", description: "Target constant QUALITY, let bitrate vary. Best quality for given size.", best: "VOD transcoding (YouTube, Netflix). Use CRF + maxrate for best of both worlds." },
              ]}
            />
            <p>Netflix's per-title encoding: Encode test segment at multiple CRFs → measure VMAF → pick optimal CRF per video. Animated content (CRF 28) vs action movie (CRF 20). Result: 20-40% bitrate savings over fixed-CRF.</p>
          </section>

          <section>
            <h3>Per-Title vs Per-Shot Encoding</h3>
            <p><strong>Per-Title</strong>: For each video, run convex hull analysis across CRF values and resolutions. Select optimal CRF per resolution maximizing VMAF/bitrate ratio. Up to 40% bandwidth savings.</p>
            <p><strong>Per-Shot (state of the art)</strong>: Split video into shots (scene changes). Each shot gets its own encoding parameters. Dialogue (static): CRF 28, car chase (motion): CRF 20, credits: CRF 30. Additional 10-20% savings over per-title.</p>
          </section>

          <section>
            <h3>Cost Optimization: When to Encode Which Codec</h3>
            <p><strong>Tier 1 (all videos)</strong>: H.264 at 480p, 720p, 1080p. Cost: ~$0.02/video.</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 2 (&gt; 100 views in first hour)</strong>: Add H.265. Cost: ~$0.08/video (GPU).</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 3 (&gt; 10K views)</strong>: Add AV1. Cost: ~$0.50/video but saves 30% more bandwidth than H.265. At 10K views, ROI: 330×. Implementation: upload → immediate H.264; hourly cron checks view counts → queue H.265; daily cron queues AV1 for very popular videos.</p>
          </section>
        </div>
      ),
    },
  ],
};
