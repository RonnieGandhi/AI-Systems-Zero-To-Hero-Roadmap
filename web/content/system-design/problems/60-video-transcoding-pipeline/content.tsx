import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Videos uploaded / hour", calculation: "Given (assumption documented in value)", value: "10,000" },
  { metric: "Avg original video duration", calculation: "Given (typical workload assumption)", value: "10 minutes" },
  { metric: "Avg original file size", calculation: "Given (typical workload assumption)", value: "1 GB" },
  { metric: "Upload storage / day", calculation: "Derived from upstream throughput x size", value: "240 TB" },
  { metric: "Transcoded variants per video", calculation: "6 resolutions x 2 codecs", value: "12" },
  { metric: "Expansion factor (transcoded/original)", calculation: "Given", value: "~3x" },
  { metric: "Transcoded storage / day", calculation: "Derived from upstream throughput x size", value: "720 TB" },
  { metric: "CPU-hours per video (H.264)", calculation: "Given", value: "~2 CPU-hours" },
  { metric: "GPU-hours per video (H.265/AV1)", calculation: "Given", value: "~0.5 GPU-hours" },
  { metric: "Total compute / day", calculation: "240K videos x (2 CPU-h + 0.5 GPU-h)", value: "~480K CPU-hours + ~120K GPU-hours" },
];



const kafkaEventDesign = `Topic: video-uploaded
  Partitions: 128 (scale worker pools independently)
  Partition key: video_id (preserves per-video job ordering)
  Retention: 7 days (replay failed transcodes)
  Replication factor: 3, min.insync.replicas: 2

Producer: S3 event notification → API enriches with { video_id, s3_key, codec_hint, priority }
Consumer groups:
  1. orchestrator: start Temporal DAG (probe → GOP split → parallel transcode → package)
  2. status-updater: UPDATE videos SET status=processing|ready|failed in MySQL
  3. cdn-purger: invalidate CDN manifest on transcode-complete

Topic: transcode-progress (internal): per-segment completion for DAG resume
Topic: transcode-failed-dlq: poison jobs after 3 retries; alert ops

Sync path: presigned upload ACK < 200ms; processing is fully async
Async path: workers pull segment jobs from CPU/GPU pools; idempotent by segment_id
Lag alert: consumer lag > 300s → scale GPU pool`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "60-video-transcoding-pipeline",
  quickCard: {
    kind: "hld",
    archetype: "An async, compute-bound pipeline at 10,000 videos/hour where GOP-aligned segmenting turns one long encode into hundreds of small retryable tasks.",
    decisions: [
      { choice: "Split at GOP boundaries into 10 second segments", why: "`ffmpeg -c copy` cuts at I-frames without re-encoding. 360 tasks of about 3 seconds finish in about 30 seconds on 40 workers." },
      { choice: "Temporal DAG orchestrator, not bare Kafka consumers", why: "Kafka cannot express DAG dependencies. Temporal adds per-step retries with backoff, persisted state and heartbeat timeouts." },
      { choice: "H.264 on a CPU pool, H.265 and AV1 on a GPU pool", why: "Pools autoscale on queue depth and cost about 2 CPU-hours versus 0.5 GPU-hours per video. 20% of GPU is reserved for priority." },
      { choice: "Deterministic S3 output path per video, segment and variant", why: "A retry overwrites the same object, so re-running a failed task yields identical output and no duplicates." },
    ],
    numbers: [
      { label: "videos uploaded per hour", value: "10,000" },
      { label: "transcoded storage per day", value: "720 TB" },
      { label: "CPU compute per day", value: "~480K CPU-hours" },
      { label: "standard video ready time", value: "< 30 min" },
    ],
    failures: [
      { what: "A viral upload spike outruns autoscaling", fix: "GPU runs out first. Ship 1080p H.264 only, scale CPU spot 10x and extend the SLA notice. Originals stay safe in S3." },
      { what: "A corrupt file crashes FFmpeg on segment 0", fix: "After 3 retries the job goes to the DLQ, status becomes failed and the uploader is notified without blocking the main queue." },
      { what: "An orchestrator bug double-packages a video", fix: "Duplicate HLS manifests and CDN hash mismatches reveal it. Make the package step idempotent and roll back the orchestrator version." },
    ],
    followUps: [
      "How do you decide which videos earn H.265 or AV1 encodes given their higher GPU cost?",
      "What automated checks confirm a transcode is good before the video is marked ready?",
      "How do priority queues keep premium creators ahead of a long-tail backlog?",
    ],
  },
  category: "media-streaming",
  difficulty: "hard",
  companies: ["Netflix", "Google", "Twitch", "AWS"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals", "31-system-design-interview-patterns", "21-storage-types-block-file-object", "04-scaling-0-to-1m-users"],
  seniorDepth: {
    "slug": "60-video-transcoding-pipeline",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Start with upload → S3 → Kafka job → GOP segment split → parallel FFmpeg. Why 10s segments change wall-clock from 20 min to 30 sec.",
      "arch50": "Add DAG orchestrator with per-step retry, GPU pool for H.265/AV1, CPU pool for H.264, priority queues for premium creators.",
      "arch75": "Staff: 480K CPU-hours + 120K GPU-hours/day cost math, spot instances, poison pill DLQ, 240 TB ingest / 720 TB output storage."
    },
    "preamble": {
      "prompt": "Design a video transcoding pipeline that accepts uploads in any format and produces multi-resolution adaptive streaming packages (HLS/DASH) with thumbnails, subtitles, and optional DRM.",
      "clarifyingQuestions": [
        { "question": "What's the upload volume and turnaround SLA?", "why": "10K videos/hour with 30-min ready time drives segment parallelism vs one serial FFmpeg job." },
        { "question": "How many codec/resolution variants per video?", "why": "12 variants (6 resolutions x 2 codecs) with 3x expansion = 720 TB transcoded output per day." },
        { "question": "Must failed steps retry independently?", "why": "One bad 1080p segment should not restart transcode for all 12 variants." },
        { "question": "GPU or CPU for which codecs?", "why": "H.265 and AV1 run on GPU (~0.5 GPU-h per video) whereas H.264 runs on CPU (~2 CPU-h per video), requiring distinct worker pools and cost management." }
      ],
      "inScope": ["Segment-based parallel transcoding", "DAG job orchestration", "HLS/DASH packaging", "GPU/CPU worker pools", "Priority queues", "Per-step retry and DLQ"],
      "outOfScope": ["Live streaming ingest (see Live Streaming Platform)", "Video recommendations (see Video Recommendation Engine)", "DRM license server"],
      "assumptions": ["10K videos/hour, 1 GB avg upload, 30-min standard SLA", "Original never deleted; outputs regenerable", "~480K CPU-hours + ~120K GPU-hours per day"]
    },
    "probes": [
      { "question": "Why split into GOP-aligned segments before transcoding?", "answer": "Serial: 6 resolutions x 20 min = 20 min wall-clock. Segmented: 60 ten-second chunks x 6 resolutions = 360 tasks at ~3 sec each. Forty workers finish transcode in ~30 sec. ffmpeg -c copy splits at I-frames without re-encoding. HLS segments serve directly as the output without requiring a separate concatenation step.", "level": "senior" },
      { "question": "How does the DAG handle a single failed transcode task?", "answer": "Nodes: probe → split → transcode(per segmentxvariant) → package → post-process. Each task writes to S3 at deterministic path (video_id, segment, variant). Failure retries that task only. Three failures → DLQ. Orchestrator counts completed children; packaging waits for all transcode nodes. Progress exposed via Redis for upload UI.", "level": "senior" },
      { "question": "How do you schedule GPU vs CPU workers?", "answer": "Tag jobs by codec. H.264 → CPU spot fleet (~2 CPU-h per 10-min video). H.265/AV1 → GPU pool (~0.5 GPU-h). At 10K videos/hr x 12 variants, queue depth peaks at ~120K, triggering autoscaling on depth. Reserve 20% GPU for priority queue. CPU spot saves ~70% vs on-demand for batch backlog.", "level": "senior" },
      { "question": "Walk through daily storage numbers.", "answer": "Uploads: 10K/hr x 24 x 1 GB = 240 TB/day originals (S3, never delete). Transcoded: 240 TB x 3x factor = 720 TB/day across variants. Glacier originals after 30 days if re-transcode unlikely. CDN serves HLS; cold variants expire from edge after 90 days.", "level": "staff" },
      { "question": "What happens during a 10x viral upload spike?", "answer": "Queue depth outruns autoscale. GPU capacity exhausts first, which stalls AV1 tasks. Mitigation: temporarily ship 1080p H.264 only, scale CPU spot 10x, extend SLA notification to creators. Originals safe in S3 regardless. Priority queue still drained first.", "level": "senior" },
      { "question": "How are poison inputs handled?", "answer": "Corrupt file fails probe or crashes FFmpeg on segment 0. After 3 retries, job → DLQ, status failed, uploader notified. DLQ consumer never blocks main queue. Idempotent S3 paths prevent duplicate outputs on retry.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1: Serial FFmpeg worker", "description": "S3 upload triggers single worker running all resolutions sequentially. PostgreSQL job status.", "components": ["S3", "Monolithic FFmpeg worker", "PostgreSQL jobs"], "trigger": "SLA missed above 1K videos/hour; full restart on any failure" },
      { "phase": "Phase 2: Segment DAG and worker pools", "description": "GOP split, parallel workers, DAG with per-task retry. Separate CPU and GPU pools. Kafka job queue.", "components": ["DAG orchestrator", "Kafka", "CPU/GPU autoscale pools"], "trigger": "10K videos/hour; 12 variants; partial failure recovery required" },
      { "phase": "Phase 3: Cost-optimized global pipeline", "description": "Spot CPU, priority/standard queues, S3 lifecycle, regional transcode near upload bucket.", "components": ["Spot fleet", "Priority queues", "Glacier lifecycle", "Regional workers"], "trigger": "480K CPU-hours/day bill; multi-region upload footprint" }
    ],
    "operational": {
      "slos": [
        { "metric": "Standard video ready time", "target": "< 30 min (10-min source)", "rationale": "Creator publish expectation; segment parallel targets ~5 min transcode phase" },
        { "metric": "Short video ready time", "target": "< 5 min (< 5 min source)", "rationale": "Social clips need fast feedback" },
        { "metric": "Original durability", "target": "S3 11-nines", "rationale": "Irreplaceable user upload" },
        { "metric": "Task success after retry", "target": "> 99.5%", "rationale": "Poison pills isolated to DLQ" }
      ],
      "incidents": [
        { "scenario": "GPU cluster outage", "detection": "GPU queue > 5000; priority SLA burn", "mitigation": "Route H.265 to CPU degraded; defer AV1; burst CPU spot" },
        { "scenario": "Worker S3 egress throttle", "detection": "Segment download p99 spike; transcode stall", "mitigation": "Co-locate workers with bucket AZ; transfer acceleration" },
        { "scenario": "DAG orchestrator bug double-packages", "detection": "Duplicate HLS manifests; CDN hash mismatch", "mitigation": "Idempotent package step; rollback orchestrator version" }
      ],
      "costDrivers": [
        "Compute: ~480K CPU-h + ~120K GPU-h per day",
        "Storage: 240 TB originals + 720 TB transcoded/day",
        "Cross-AZ S3 fetch to workers",
        "Reserved GPU headroom for priority SLA"
      ],
      "multiRegion": "Upload in nearest region; transcode workers same region. HLS replicated to global CDN. Job state remains regional with no cross-region DAG coordination."
    }
  },
  title: "Design a Video Transcoding Pipeline",
  order: 60,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify input formats, output renditions (ABR ladder), and SLA. You&apos;ll want upload, probe, transcode to multiple bitrates, and package for HLS/DASH, and confirm live vs VOD scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: spot instances save 60% to 80% on compute costs but require idempotent segment jobs. Highlight that tradeoff when discussing operational expense.</p>
          </div>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Transcode jobs complete within minutes for VOD; pipeline must survive worker preemption. GPU cost dominates.</p>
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
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Upload volume, average video length, and rendition count drive worker pool and storage sizing.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>We queue transcode jobs on upload, fan out parallel segment encodes on workers, then package manifests and push to CDN origin.</p>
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
          <p>Walk through the upload, probe, parallel transcode, packaging, and publishing pipeline, addressing spot instance preemption and segment retries.</p>
          <section>
            <h3>Segment-Based Parallel Transcoding: The Core Optimization</h3>
            <p>Parallelism comes from segmenting before encoding, allowing the orchestrator to fan out hundreds of small FFmpeg tasks instead of a handful of long ones.</p>
            <p><strong>Why split into segments?</strong> Without splitting: 1 video x 6 resolutions = 6 tasks at 20 minutes each = 20 min wall-clock. With splitting (10-second segments): 60 segments x 6 resolutions = 360 tasks at ~3 seconds each = ~30 seconds wall-clock with 40 workers.</p>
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
          <p>Show upload initiation, job status, and playback URL endpoints.</p>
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

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Start with upload to S3 and Kafka job queue, returning job ID immediately without blocking on transcode (5 min)</li>
                  <li>Pipeline stages: probe metadata, GOP segment split, parallel FFmpeg workers, and manifest assembly (6 min)</li>
                  <li>Explain why 10-second segments cut wall-clock from ~20 min to ~30 sec via parallelism (5 min)</li>
                  <li>Priority queues in Redis sorted sets: premium creators and live replays jump the line (5 min)</li>
                  <li>Staff only: spot-instance idempotency, Temporal-style workflow compensation, and CDN propagation (4 min)</li>
                </ul>
              </li>
              <li>Frame upload as async: accept the file to S3, return a job ID immediately, because transcoding takes minutes and must never block the API.</li>
              <li>Walk through the pipeline stages: probe, segment split, parallel transcode (CPU/GPU queues), package HLS/DASH, and publish to CDN origin.</li>
              <li>Explain why Temporal (or similar) orchestrates the workflow, because heartbeat timeouts re-schedule failed segments on another worker automatically.</li>
              <li>Cover priority queues in Redis sorted sets: premium creators and trending videos jump ahead of long-tail backlog.</li>
              <li>Mention a tiered codec strategy: encode H.264 for all uploads immediately, adding H.265 or AV1 only when view counts justify the higher GPU cost.</li>
              <li>Discuss spot instances for segment workers with checkpointing, keeping probe and package steps on on-demand instances.</li>
              <li>Common pitfall: monolithic FFmpeg on a single worker for a 2-hour 4K video, where a single crash loses all progress instead of retrying individual segments.</li>
              <li>Related systems: for continuous real-time broadcast instead of VOD chunking, see <Link prefetch={false} href="/system-design/problems/61-live-streaming-platform" className="content-internal-link">Live Streaming Platform</Link>, and for discovery pipelines, see <Link prefetch={false} href="/system-design/problems/65-video-recommendation-engine" className="content-internal-link">Video Recommendation Engine</Link>.</li>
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
          <p>Compare segment-based against whole-file transcoding, spot against on-demand worker pools, and codec tradeoffs between H.264 and AV1.</p>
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
            <p>Netflix's per-title encoding: Encode test segment at multiple CRFs, measure VMAF, and pick optimal CRF per video. For instance, animated content can use CRF 28 whereas an action movie requires CRF 20, yielding 20% to 40% bitrate savings over fixed CRF.</p>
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
            <p style={{ marginTop: "1rem" }}><strong>Tier 3 (&gt; 10K views)</strong>: Add AV1. Cost: ~$0.50/video but saves 30% more bandwidth than H.265. At 10K views, ROI: 330x. Uploads trigger immediate H.264 encoding. An hourly job inspects view counts to schedule H.265 encoding, while a daily job schedules AV1 encoding for highly popular videos.</p>
          </section>
        </div>
      ),
    },
  ],
};
