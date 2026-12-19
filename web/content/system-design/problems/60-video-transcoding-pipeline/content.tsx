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
  { metric: "Upload storage / day", calculation: "10,000 videos/hour x 24 hours x 1 GB", value: "240 TB" },
  { metric: "Transcoded variants per video", calculation: "6 resolutions x 2 codecs", value: "12" },
  { metric: "Expansion factor (transcoded/original)", calculation: "Given", value: "~3x" },
  { metric: "Transcoded storage / day", calculation: "240 TB x ~3x expansion", value: "720 TB" },
  { metric: "CPU-hours per video (H.264)", calculation: "Given (6 resolutions x 20 minutes unsplit)", value: "~2 CPU-hours" },
  { metric: "GPU-hours per video (H.265/AV1)", calculation: "Given", value: "~0.5 GPU-hours" },
  { metric: "Total compute / day (ceiling)", calculation: "240K videos x (2 CPU-h + 0.5 GPU-h)", value: "~480K CPU-hours + ~120K GPU-hours" },
  { metric: "H.264 segment tasks per video", calculation: "60 segments x 6 resolutions", value: "360" },
  { metric: "CPU time per segment task", calculation: "2 CPU-hours = 7,200 CPU-seconds / 360 tasks", value: "~20 seconds" },
  { metric: "Busy CPU cores (average)", calculation: "480K CPU-hours / 24 hours", value: "~20,000" },
  { metric: "Busy GPUs (average)", calculation: "120K GPU-hours / 24 hours", value: "~5,000" },
];



const kafkaEventDesign = `Topic: video-uploaded
  Partitions: 128 (headroom for orchestrator parallelism, the rate is only about 3 events/sec so a handful would carry even 10x)
  Partition key: video_id (preserves per-video job ordering)
  Retention: 7 days (replay failed transcodes)
  Replication factor: 3, min.insync.replicas: 2

Producer: a small forwarder (Lambda or an SQS consumer) that receives the S3 ObjectCreated notification,
  since S3 notifications go to SQS, SNS, Lambda or EventBridge and not to Kafka directly,
  and publishes it enriched with { video_id, s3_key, codec_hint, priority }
Consumer groups:
  1. orchestrator: start the Temporal DAG (probe, GOP split, parallel transcode, package)
  2. status-updater: UPDATE videos SET status to probing, transcoding, packaging, moderating, ready or failed in MySQL
  3. cdn-purger: invalidate the CDN manifest on transcode-complete

Topic: transcode-progress (internal): per-segment completion for DAG resume
Topic: transcode-failed-dlq: poison jobs after 3 retries, then alert ops

Sync path: presigned upload ACK < 200ms, and processing is fully async
Async path: workers pull segment jobs from the CPU/GPU pools, idempotent by segment_id
Lag alert: orchestrator consumer lag > 300s pages on-call and scales the orchestrator workers
Pool autoscaling: transcode queue depth in Redis, not Kafka lag, drives the CPU and GPU pools`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "60-video-transcoding-pipeline",
  quickCard: {
    kind: "hld",
    archetype: "An async, compute-bound pipeline at 10,000 videos/hour where GOP-aligned segmenting turns one long encode into hundreds of small retryable tasks.",
    decisions: [
      { choice: "Split at GOP boundaries into 10 second segments", why: "`ffmpeg -c copy` cuts at I-frames without re-encoding. 360 tasks of about 20 seconds finish in about 3 minutes on 40 workers." },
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
    slug: "60-video-transcoding-pipeline",
    targetLevel: "senior",
    sheetGuidance: {
      arch25:
        "Start with the async upload to S3 and a Kafka event that returns a job ID immediately. Then show why 10 second GOP-aligned segments turn one 20 minute encode into 360 small tasks of about 20 seconds each, which 40 workers finish in about 3 minutes.",
      arch50:
        "Add the Temporal DAG with per-task retry and a DLQ after 3 failures, the Redis priority queues, separate CPU and GPU pools with 20% of GPU reserved for priority, and idempotent S3 output paths so retries never duplicate output.",
      arch75:
        "At staff level, cover the cost math of about 480K CPU-hours and 120K GPU-hours per day, spot instances and the tiered codec strategy, the 240 TB ingest and 720 TB output storage lifecycle, and what breaks first at 10x.",
    },
    preamble: {
      prompt:
        "Design a video transcoding pipeline that accepts uploads in any format and produces multi-resolution adaptive streaming packages (HLS and DASH) with thumbnails, subtitles and optional DRM. Creators upload about 10,000 videos per hour, and a standard 10 minute video must be ready to watch within 30 minutes.",
      clarifyingQuestions: [
        {
          question: "What upload volume and ready-time target should we design for?",
          why: "10,000 videos per hour with a 30 minute ready time rules out one serial FFmpeg job per video, because 6 resolutions x 20 minutes is 2 hours of encode, and even six parallel resolution tasks use 20 of the 30 minutes before any queue wait.",
        },
        {
          question: "How many codec and resolution variants does each video need?",
          why: "12 variants (6 resolutions x 2 codecs) at about 3x expansion means 720 TB of transcoded output per day, which sizes storage and decides whether every video gets every variant.",
        },
        {
          question: "Must a failed step retry on its own?",
          why: "One bad 1080p segment should not restart the transcode of all 12 variants, so the design needs per-task retries, idempotent outputs and a dead letter queue for poison inputs.",
        },
        {
          question: "Which codecs run on GPU and which on CPU?",
          why: "H.264 on CPU costs about 2 CPU-hours per video while H.265 and AV1 on GPU cost about 0.5 GPU-hours, which means two autoscaling pools and a tiering policy to control GPU spend.",
        },
      ],
      inScope: [
        "Segment-based parallel transcoding at GOP boundaries",
        "DAG orchestration with per-task retry and a DLQ",
        "HLS and DASH packaging",
        "Separate CPU and GPU worker pools with priority queues",
        "Idempotent S3 output paths and storage lifecycle",
        "Tiered codec strategy and spot instance usage",
      ],
      outOfScope: [
        "Live streaming ingest (see Live Streaming Platform)",
        "Video recommendations (see Video Recommendation Engine)",
        "DRM license server and key management",
        "Player and adaptive bitrate client logic",
      ],
      assumptions: [
        "10,000 videos per hour, 10 minutes and 1 GB on average, 30 minute standard ready time",
        "6 resolutions x 2 codecs = 12 variants per video at about 3x expansion",
        "About 2 CPU-hours per video for H.264 and 0.5 GPU-hours for H.265 or AV1, so about 480K CPU-hours and 120K GPU-hours per day as a ceiling",
        "Originals are never deleted and every output can be regenerated from them",
      ],
    },
    probes: [
      {
        question: "Why split into GOP-aligned segments before transcoding?",
        answer:
          "Unsplit, a 10 minute video needs 6 resolution tasks of 20 minutes each, so the wall-clock is 20 minutes and the work totals 2 CPU-hours. Splitting at I-frames with ffmpeg -c copy costs no re-encode and yields 60 ten second segments, which across 6 resolutions become 360 tasks of about 20 seconds each. The total CPU work is the same, but 40 workers finish in 9 waves of about 20 seconds, roughly 3 minutes. The trade-off is one S3 download and upload per task, which is why the phase carries a 5 minute budget instead of the 3 minute ideal.",
        level: "senior",
      },
      {
        question: "The SLO budgets about 5 minutes for the transcode phase. How does that relate to the segment math?",
        answer:
          "The pure encode time is 360 tasks x 20 seconds divided by 40 workers, which is 180 seconds or about 3 minutes, and it drops to a single task of about 20 seconds if all 360 slots are free. The 5 minute budget adds queue wait on the shared fleet, segment transfer to and from S3, and retried tasks. Time grows linearly with duration, so a 2 hour source has 4,320 tasks and would need about 36 minutes on the same 40 workers, which means the allocation per video must scale with length. A 5 minute short video needs only 180 tasks, which is 4.5 waves and so about 100 seconds on 40 workers, comfortably inside its 5 minute target.",
        level: "senior",
      },
      {
        question: "How does the DAG handle a single failed transcode task?",
        answer:
          "The workflow runs probe, split, one transcode task per segment and resolution, package and post-process. Every task writes to S3 at a deterministic path built from video_id, segment and variant, so a retry overwrites the same object and produces identical output. A failure retries that task only with backoff, and after 3 failures it goes to the DLQ. The orchestrator counts completed children and the package step waits for all of them, while progress is exposed through Redis for the upload UI.",
        level: "senior",
      },
      {
        question: "How do you schedule GPU versus CPU workers?",
        answer:
          "Jobs are tagged by codec. H.264 runs on a CPU spot fleet at about 2 CPU-hours per 10 minute video, and H.265 and AV1 run on a GPU pool at about 0.5 GPU-hours. At 10,000 videos per hour x 12 variants the system receives 120K variant jobs per hour, so even a one hour backlog would hold about 120K of them, which is why autoscaling keys off queue depth rather than CPU utilization. Reserve 20% of GPU for the priority queue so premium creators never wait behind the long tail, and note that CPU spot saves about 70% compared with on-demand for batch backlog. The instance family matters because hardware AV1 encoding needs an Ada generation card such as the L4 (EC2 g6) or L40S (g6e), while the A10G in g5 can only decode AV1 and the A100 in p4d has no NVENC encoder at all.",
        level: "senior",
      },
      {
        question: "What happens during a 10x viral upload spike?",
        answer:
          "Queue depth outruns autoscaling, and GPU capacity runs out first, which stalls AV1 tasks. The mitigation is to temporarily ship 1080p H.264 only, scale CPU spot 10x and extend the SLA notification to creators. Originals are safe in S3 regardless, and the priority queue is still drained first. Kafka retention of 7 days and idempotent tasks mean nothing is lost while the backlog drains.",
        level: "senior",
      },
      {
        question: "What breaks first at 10x steady-state load?",
        answer:
          "At 100,000 videos per hour the ceiling math becomes about 4.8M CPU-hours and 1.2M GPU-hours per day, which is 200,000 busy CPU cores and 50,000 busy GPUs on average. GPU supply breaks first because spot GPU capacity at that size is not guaranteed, so H.265 and AV1 must be limited to videos that earn them under the tiered codec policy. The control plane is next, because today's 1,000 task rows per second become 10,000, so per-task state should stay in Temporal history and Redis while MySQL keeps per-video status and failed tasks. Storage then grows to 2.4 PB of originals and 7.2 PB of output per day, which makes lifecycle rules a cost lever rather than housekeeping.",
        level: "staff",
      },
      {
        question: "Walk through the daily storage numbers and what is kept.",
        answer:
          "Uploads are 10,000 per hour x 24 x 1 GB = 240 TB per day of originals in S3, and they are never deleted. Transcoded output is 240 TB x 3x expansion = 720 TB per day across the variants. Originals can move to Glacier after 30 days if a re-transcode is unlikely, and the temporary segment bucket auto-deletes after 7 days. The CDN serves HLS and cold variants expire from the edge after 90 days, so the origin keeps the long-term copies under lifecycle policies.",
        level: "staff",
      },
      {
        question: "How are poison inputs handled?",
        answer:
          "A corrupt file fails the probe or crashes FFmpeg on segment 0. After 3 retries the job moves to the DLQ, the status becomes failed and the uploader is notified. The DLQ consumer never blocks the main queue, and a probe that detects an invalid file fails fast before any segment work is scheduled. Idempotent S3 paths mean the retries cannot leave duplicate outputs behind.",
        level: "staff",
      },
      {
        question: "Why Temporal instead of plain Kafka consumers for orchestration?",
        answer:
          "Kafka consumers cannot express the dependency that packaging must wait for all 360 transcode tasks. Temporal adds per-step retries with exponential backoff, persisted workflow state and heartbeat timeouts that re-schedule a task on another worker after a crash. Kafka still carries the video-uploaded event on 128 partitions keyed by video_id with 7 day retention, so the orchestrator, status-updater and cdn-purger consume it independently. The trade-off is running a Temporal cluster and versioning workflow code, which a managed service such as Step Functions would offload.",
        level: "staff",
      },
      {
        question: "Which videos earn H.265 or AV1 encodes?",
        answer:
          "Every upload gets H.264 immediately at about $0.02 per video. An hourly job adds H.265 at about $0.08 per video for videos above 100 views in the first hour, and a daily job adds AV1 at about $0.50 per video for videos above 10K views. AV1 typically saves on the order of 20% to 30% more bandwidth than H.265 at equal quality, and with the assumptions in the trade-offs section (a view delivers about 150 MB at $0.05 per GB, and AV1 saves 30%) 10K views save about $22 against $0.50 of encoding, a return of about 45x. This keeps the GPU pool, which is the dominant cost, for videos where bandwidth savings repay it.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Serial FFmpeg worker",
        description:
          "An S3 upload triggers a single worker that runs all resolutions sequentially, and MySQL tracks job status. This is simple and fine at low volume, but a 10 minute video takes 6 x 20 minutes of CPU time and any failure restarts everything.",
        components: ["S3", "Monolithic FFmpeg worker", "MySQL job status"],
        trigger: "The SLA is missed above 1K videos per hour, or a single failure forces a full restart",
      },
      {
        phase: "Phase 2: Segment DAG and worker pools",
        description:
          "Split at GOP boundaries into 10 second segments and run a Temporal DAG with per-task retry. Kafka carries the upload event, Redis sorted sets hold the priority queues, and separate CPU and GPU pools autoscale on queue depth.",
        components: ["Temporal DAG orchestrator", "Kafka event bus", "Redis priority queues", "CPU and GPU autoscale pools"],
        trigger: "The bill reaches about 480K CPU-hours and 120K GPU-hours per day, or uploads arrive from several regions",
      },
      {
        phase: "Phase 3: Cost-optimized global pipeline",
        description:
          "Run CPU on spot instances with idempotent tasks, separate priority and standard queues, apply S3 lifecycle rules and a tiered codec policy, and transcode in the region of the upload bucket.",
        components: ["Spot fleet", "Priority queues", "Glacier lifecycle", "Regional workers"],
        trigger: "Per-title encoding can save roughly 20% of bitrate on suitable content, which repays its extra test encodes on popular videos",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Standard video ready time",
          target: "< 30 min (10-min source)",
          rationale:
            "Creator publish expectation. The transcode phase is budgeted at about 5 minutes, which is about 3 minutes of encode on 40 workers plus queue wait, S3 transfer and retries, and the rest covers probe, packaging and post-processing",
        },
        {
          metric: "Short video ready time",
          target: "< 5 min (< 5 min source)",
          rationale: "Social clips need fast feedback, and 180 tasks x 20 seconds on 40 workers is only about 100 seconds of encode (4.5 waves round up to 5)",
        },
        {
          metric: "Original durability",
          target: "S3 11-nines",
          rationale: "An upload is irreplaceable, whereas every transcoded output can be regenerated from it",
        },
        {
          metric: "Task success after retry",
          target: "> 99.5%",
          rationale: "Poison pills are isolated to the DLQ after 3 retries so they never block the main queue",
        },
        {
          metric: "video-uploaded consumer lag",
          target: "< 300 s",
          rationale: "Above this the orchestrator is falling behind, so on-call is paged and orchestrator capacity is scaled out before ready times slip. The CPU and GPU worker pools scale on transcode queue depth instead",
        },
      ],
      incidents: [
        {
          scenario: "GPU cluster outage",
          detection: "GPU queue depth above 5,000 and priority SLA burn alerts",
          mitigation: "Route H.265 to the CPU pool in a degraded mode, defer AV1 and burst CPU spot capacity",
        },
        {
          scenario: "Worker S3 egress throttle",
          detection: "Segment download p99 spikes and transcode throughput stalls",
          mitigation: "Co-locate workers with the bucket AZ and enable transfer acceleration",
        },
        {
          scenario: "DAG orchestrator bug double-packages a video",
          detection: "Duplicate HLS manifests and CDN hash mismatches",
          mitigation: "Make the package step idempotent and roll back the orchestrator version",
        },
        {
          scenario: "Corrupt upload crashes FFmpeg on segment 0",
          detection: "DLQ depth rises and tasks reach retry_count 3 on the first segment",
          mitigation: "Send the job to the DLQ, mark the video failed and notify the uploader without blocking the main queue",
        },
      ],
      costDrivers: [
        "Compute of about 480K CPU-hours and 120K GPU-hours per day, with GPU dominating the cost per video",
        "Storage of 240 TB of originals and 720 TB of transcoded output per day",
        "Cross-AZ S3 fetches from workers to segment buckets",
        "Reserved GPU headroom (20%) for the priority SLA",
      ],
      multiRegion:
        "Upload in the nearest region and run transcode workers in the same region. Originals are replicated across regions, and HLS output is replicated to the global CDN. Job state remains regional, with no cross-region DAG coordination.",
    },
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
          <p>Clarify input formats, output renditions (the ABR ladder), and the SLA. You&apos;ll want upload, probe, transcode to multiple bitrates, and packaging for HLS and DASH, and you should confirm whether the scope is live or VOD.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: spot instances save 60% to 80% on compute costs but require idempotent segment jobs. Highlight that tradeoff when discussing operational expense.</p>
          </div>
          <ul>
            <li><strong>Ingest videos</strong>: Accept uploaded video files in any format (MP4, AVI, MOV, MKV, WebM)</li>
            <li><strong>Multi-resolution transcoding</strong>: Convert to multiple resolutions (240p, 360p, 480p, 720p, 1080p, 4K)</li>
            <li><strong>Multi-codec support</strong>: Encode in H.264, H.265/HEVC, VP9, and AV1, while the capacity estimate prices two codecs per video (H.264 on CPU plus one GPU codec)</li>
            <li><strong>Adaptive bitrate packaging</strong>: Package into HLS (.m3u8) and DASH (.mpd) manifests that share one set of CMAF fragmented MP4 segments</li>
            <li><strong>Audio processing</strong>: Extract, normalize, and transcode audio (AAC, Opus) at multiple bitrates</li>
            <li><strong>Subtitle extraction</strong>: Auto-generate subtitles via speech-to-text, and support uploaded subtitle files</li>
            <li><strong>Thumbnail generation</strong>: Extract keyframes and generate sprite sheets for seek preview</li>
            <li><strong>DRM encryption</strong>: Encrypt segments with Widevine/FairPlay/PlayReady</li>
            <li><strong>Watermarking</strong>: Forensic or visible watermarking for content protection</li>
            <li><strong>Progress tracking</strong>: Real-time progress reporting from upload through transcode to ready</li>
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
          <p>Transcode jobs complete within minutes for VOD, and the pipeline must survive worker preemption. GPU cost dominates.</p>
          <ul>
            <li><strong>Throughput</strong>: Process 10,000+ videos/hour</li>
            <li><strong>Latency</strong>: Standard video ready within 30 minutes, with a transcode phase budget of about 5 minutes, and short videos (&lt; 5 min) ready within 5 minutes</li>
            <li><strong>Durability</strong>: The original uploaded file is NEVER lost, while transcoded outputs can be regenerated</li>
            <li><strong>Fault Tolerance</strong>: When any step fails, retry only that step rather than the entire pipeline</li>
            <li><strong>Cost Efficient</strong>: GPU for H.265 and AV1, CPU for H.264, and spot instances for non-urgent work</li>
            <li><strong>Scalability</strong>: Auto-scale based on queue depth, and handle viral upload spikes</li>
            <li><strong>Quality</strong>: Output visually close to the source at every rung of the ladder, measured with VMAF (a transcode cannot add detail the source lacks)</li>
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
          <h4>Reading the Compute Numbers</h4>
          <p>The daily compute total is a ceiling that assumes every upload receives all 12 variants. The tiered codec strategy in the trade-offs section lowers the GPU share by adding H.265 and AV1 only for videos that earn them. The 2 CPU-hours per video equals 6 resolutions x 20 minutes of unsplit encoding, and splitting changes the wall-clock time rather than the total work, so each of the 360 segment tasks costs about 20 CPU-seconds (7,200 / 360). That 20 seconds is an average across the ladder, because encode cost grows roughly with pixel count, so the 1080p and 4K tasks run well above it and the 240p task well below it. A real ladder is also capped at the source resolution, so a 1080p upload never gets a 4K rung and the per-video work is often smaller than the ceiling. Little&apos;s law confirms the fleet size: 10,000 videos/hour x 360 tasks is 3.6M tasks/hour, or 1,000 tasks/second, and at about 20 seconds each that keeps about 20,000 tasks in flight, which matches the ~20,000 busy cores derived from 480K CPU-hours/day.</p>
          <h4>Reading the Storage Numbers</h4>
          <p>The storage figures are estimates built from stated assumptions, and the transcoded one is a ceiling rather than a floor. Recompute them in three steps. Originals are 10,000 uploads per hour x 24 hours x 1 GB = 240 TB per day, where 1 GB for a 10 minute video assumes a high bitrate source of roughly 13 Mbps. Transcoded output is 240 TB x 3 = 720 TB per day, where the 3x expansion assumes all 12 variants (6 resolutions x 2 codecs) are stored for every upload. Because a real ladder stops at the source resolution and the tiered codec policy adds H.265 and AV1 only to videos that earn them, actual output is usually below 720 TB per day, so use it as an upper bound for sizing. If the average source is 500 MB, or only 6 of the 12 variants are kept, halve the matching figure, and the original storage figure scales linearly with upload count and file size.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>The upload API returns a pre-signed S3 URL and the S3 event lands on a Kafka topic. A Temporal workflow then splits the video, fans out parallel segment encodes through Redis priority queues to CPU and GPU workers, packages the manifests, and pushes the result to the CDN origin.</p>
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
            <p><strong>Why split into segments?</strong> Without splitting, 1 video x 6 resolutions = 6 tasks at 20 minutes each, so the wall-clock is 20 min. With splitting (10-second segments), 60 segments x 6 resolutions = 360 tasks at ~20 seconds each (20 minutes / 60 segments). With 40 workers that is 9 waves x ~20 seconds = ~180 seconds, or ~3 min of wall-clock for a 10-minute video.</p>
            <p>The total CPU work stays at 2 CPU-hours, because splitting only changes how it is spread across workers. The table below shows how the same math plays out for different scenarios, and each row is labeled with its own worker count and source length.</p>
            <ContentTable
              headers={["Scenario", "Tasks", "Time per task", "Workers", "Wall-clock"]}
              rows={[
                { scenario: "Unsplit 10-minute source", tasks: "6 (one per resolution)", timepertask: "20 min", workers: "6", wallclock: "20 min" },
                { scenario: "Segmented 10-minute source", tasks: "360 (60 x 6)", timepertask: "~20 s", workers: "40", wallclock: "9 waves x ~20 s = ~3 min" },
                { scenario: "Segmented 10-minute source, all slots free", tasks: "360", timepertask: "~20 s", workers: "360", wallclock: "~20 s (one task)" },
                { scenario: "Segmented 5-minute short video", tasks: "180 (30 x 6)", timepertask: "~20 s", workers: "40", wallclock: "4.5 waves, so 5 x ~20 s = ~100 s" },
                { scenario: "Segmented 2-hour source", tasks: "4,320 (720 x 6)", timepertask: "~20 s", workers: "40", wallclock: "~36 min, so allocate ~290 workers for a 5 min phase" },
              ]}
            />
            <p>The SLO budgets about 5 minutes for the transcode phase of a 10-minute video. That is the ~3 minutes of pure encode on 40 workers plus queue wait on the shared fleet, a segment download and upload to S3 for every task, and retried tasks. The ready-time path is the H.264 ladder, because H.265 and AV1 are added later by the tiered codec policy.</p>
            <p><strong>GOP-aligned splitting</strong>: Split at GOP boundaries (I-frame positions) with <code>ffmpeg -i input.mp4 -c copy -f segment -segment_time 10 -reset_timestamps 1 segment_%03d.mp4</code>. The <code>-c copy</code> flag ensures no re-encoding during the split, which makes it fast and lossless. The segment muxer cuts at the first keyframe after each 10 second mark, so every segment is at least 10 seconds and a source with sparse keyframes yields uneven ones. Such a source needs a short keyframe-forcing pass before the split, and the figure of 60 segments for a 10 minute video is therefore approximate.</p>
            <p><strong>Reassembly</strong>: The FFmpeg concat demuxer can rejoin segments, but the encoded segments are the final output here, so no reassembly is needed. Each task writes its segment as a fragmented MP4 in the CMAF style, so the HLS playlists and the DASH manifest can reference the same files, and the package step only writes the manifests plus one init segment per rendition. H.265 requires this anyway, because Apple&apos;s HLS authoring specification allows MPEG-TS for H.264 but requires fragmented MP4 for HEVC. Because every task encodes independently, each one shifts its output timestamps by its segment start with <code>-output_ts_offset</code>, otherwise every segment would restart at time zero and players would see a discontinuity at each boundary. The playback side of this packaging is covered in <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming Platform</Link>.</p>
          </section>

          <section>
            <h3>FFmpeg Command Breakdown</h3>
            <p>Each task encodes one segment at one resolution. The fixed GOP length (<code>-g 48</code>) with scene-cut keyframes disabled keeps keyframes aligned across renditions, and <code>-an</code> drops audio because audio is processed in its own step. The <code>-f mp4 -movflags</code> flags write a fragmented MP4 segment, and <code>-output_ts_offset 50</code> places segment 005 at its start time of 50 seconds. NVENC ignores <code>-sc_threshold</code>, so the GPU command uses <code>-no-scenecut 1</code> to keep its keyframe grid fixed as well.</p>
            <h4>H.264 (CPU)</h4>
            <CodeBlock language="bash" code={`ffmpeg -i segment_005.mp4 -vf "scale=1280:720" -c:v libx264 -preset medium -crf 23 -profile:v high -level 4.0 -maxrate 3M -bufsize 6M -g 48 -sc_threshold 0 -an -output_ts_offset 50 -f mp4 -movflags +frag_keyframe+empty_moov+default_base_moof segment_005_720p.mp4`} />
            <h4>H.265 (GPU NVENC)</h4>
            <CodeBlock language="bash" code={`ffmpeg -i segment_005.mp4 -vf "scale=1280:720" -c:v hevc_nvenc -preset p5 -rc:v vbr -cq 28 -maxrate 1.5M -bufsize 3M -g 48 -no-scenecut 1 -tag:v hvc1 -an -output_ts_offset 50 -f mp4 -movflags +frag_keyframe+empty_moov+default_base_moof segment_005_720p_h265.mp4`} />
          </section>

          <section>
            <h3>Pipeline Orchestrator: Temporal/Step Functions</h3>
            <p>Kafka consumers alone can&apos;t express complex DAG dependencies, such as packaging waiting for all 360 transcode tasks. <strong>Temporal ⭐</strong> provides DAG definition, per-step retries with exponential backoff, workflow state persistence, a visibility dashboard, timeouts, and versioning, and AWS Step Functions is the managed equivalent. Each step has a retry policy with a configurable initial interval, maximum interval, maximum attempts, and non-retryable errors. For a deeper treatment of this style of engine, see <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration Engine</Link>.</p>
            <p>One Temporal limit shapes the fan out. A workflow&apos;s event history is capped at 51,200 events or 50 MB, with a warning at 10,240 events. Each activity adds a few events, so the 360 activities of a 10 minute source use roughly 1,000 to 2,000 events, but the 4,320 activities of a 2 hour source would need roughly 13,000 to 26,000 and cross the warning level. For long sources the workflow therefore fans out one child workflow per resolution (720 activities each) or batches several segments into one activity.</p>
            <CodeBlock language="typescript" code={`// One workflow run per video. Each await is a separately retried, persisted step.
async function transcodePipeline(videoId: string, s3Key: string): Promise<void> {
  const probeResult = await probeVideo(s3Key);
  const segments = await splitVideo(s3Key, probeResult);
  const resolutions = determineResolutions(probeResult);

  // Fan out one task per (resolution, segment), for example 6 x 60 = 360 tasks
  const transcodeFutures: Promise<Segment>[] = [];
  for (const res of resolutions) {
    for (const segment of segments) {
      transcodeFutures.push(transcodeSegment(segment, res, "h264"));
    }
  }
  const transcoded = await Promise.all(transcodeFutures);

  const manifest = await packageHlsDash(transcoded, videoId);
  await Promise.all([
    generateThumbnails(s3Key, probeResult),
    extractAudio(s3Key),
    contentModeration(s3Key),
    generateSubtitles(s3Key),
  ]);
  await encryptDrm(manifest, videoId);
  await updateVideoStatus(videoId, "ready");
}`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka carries the <code>video-uploaded</code> event to three independent consumer groups, so the orchestrator, the status updater, and the CDN purger never block one another. See <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link> for the partitioning and replication background.</p>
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
          <p>Show upload initiation, job status, and playback URL endpoints. The status response counts transcode tasks (60 segments x 6 resolutions = 360) rather than segments, so the progress percentage matches the work the workers actually do.</p>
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
    "transcode": { "completed": 270, "total": 360, "percent": 75 },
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
            <p>Three buckets separate the lifecycles: originals are kept forever, segments are scratch space, and transcoded output is long-term with lifecycle policies. Output keys are deterministic per video, segment and variant, which is what makes retries idempotent. See <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types: Block, File, and Object</Link> for why object storage fits this workload.</p>
            <CodeBlock language="text" code={`Bucket: video-originals (NEVER deleted, cross-region replicated)
  /{video_id}/original.mp4

Bucket: video-segments (temporary, auto-delete after 7 days)
  /{video_id}/segments/segment_000.mp4

Bucket: video-transcoded (long-term, lifecycle policies)
  /{video_id}/h264/720p/init.mp4
  /{video_id}/h264/720p/segment_000.mp4
  /{video_id}/h264/720p/playlist.m3u8
  /{video_id}/h265/720p/init.mp4
  /{video_id}/h265/720p/segment_000.mp4
  /{video_id}/manifest.m3u8
  /{video_id}/manifest.mpd
  /{video_id}/thumbnails/thumb_001.jpg
  /{video_id}/subtitles/en.vtt
  /{video_id}/audio/aac_128k.m4a`} />
          </section>
          <section>
            <h3>Redis: Pipeline State and Queue Management</h3>
            <p>Redis holds the hot, short-lived state: a progress hash per video for the upload UI, one priority sorted set per worker pool, and a heartbeat hash per worker.</p>
            <CodeBlock language="text" code={`pipeline:{video_id}       (Hash) { status, current_step, transcode_completed, transcode_total, started_at, estimated_completion }
task_queue:transcode:cpu  (Sorted Set) { task_id: priority_score }
task_queue:transcode:gpu  (Sorted Set) { task_id: priority_score }
worker:{worker_id}        (Hash) { status, current_task, last_heartbeat }`} />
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
          <p>Every failure is handled by retrying one small task, never the whole pipeline. See <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, and Bulkheads</Link> and <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> for the patterns behind these rows.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Original file lost", solution: "S3 cross-region replication with 11 nines durability and versioning enabled" },
              { concern: "Transcode worker crash", solution: "Temporal detects the heartbeat timeout and re-schedules the task on another worker" },
              { concern: "Segment transcode failure", solution: "Retry 3 times with backoff, and after 3 failures send the task to the DLQ and alert ops" },
              { concern: "S3 upload failure", solution: "Retry with exponential backoff. Large originals use multipart upload so only the failed part is re-sent, and a segment output is small enough to simply rewrite to the same deterministic key" },
              { concern: "Worker pool exhaustion", solution: "Auto-scaling based on queue depth, with an alert if depth stays above 1000 for more than 10 min (a GPU queue above 5000 signals an outage)" },
              { concern: "Corrupt input video", solution: "The probe step detects the invalid file, fails fast and notifies the creator" },
              { concern: "Spot instance preemption", solution: "Segment-level checkpointing, and the preempted task is re-queued automatically" },
            ]}
          />
          <section>
            <h3>Handle Spot Instance Preemption</h3>
            <p>GPU instances are expensive, and spot instances save 60% to 80%. Use spot for transcoding workers, because each task is one segment of about 20 seconds and usually finishes before preemption. If a worker is preempted, it marks the task as &quot;interrupted&quot; and Temporal re-schedules it on another worker, with the idempotent S3 output path guaranteeing no duplicates. The critical path (probe, package, publish) uses on-demand instances.</p>
          </section>
          <section>
            <h3>Quality Verification After Transcoding</h3>
            <p>Automated checks: duration match (±0.5s), frame count match, VMAF score against the source (example thresholds of &gt; 80 for 720p and &gt; 85 for 1080p, tuned per catalog), audio-video sync (&lt; 50ms drift), black frame/freeze detection, and bitrate compliance (±20% of target). Full-reference VMAF is expensive, so run it on a few sampled segments per rendition, and run the cheap checks (duration, frame count, black frames) on every output.</p>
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the arch50 and arch75 depth unless the interviewer pushes toward staff level.</p>
                <ul className="minute-cut-list">
                  <li>Start with the upload to S3 and the Kafka event, returning a job ID immediately without blocking on transcode (5 min)</li>
                  <li>Cover the pipeline stages: probe metadata, GOP segment split, parallel FFmpeg workers, and manifest assembly (6 min)</li>
                  <li>Explain why 10-second segments cut the wall-clock from ~20 min to ~3 min on 40 workers through parallelism (5 min)</li>
                  <li>Show the priority queues in Redis sorted sets, where premium creators and live replays jump the line (5 min)</li>
                  <li>Staff only: spot-instance idempotency, Temporal-style workflow compensation, and CDN propagation (4 min)</li>
                </ul>
              </li>
              <li>Frame upload as async: accept the file to S3, return a job ID immediately, because transcoding takes minutes and must never block the API.</li>
              <li>Walk through the pipeline stages: probe, segment split, parallel transcode on the CPU and GPU queues, HLS and DASH packaging, and publishing to the CDN origin.</li>
              <li>Explain why Temporal (or similar) orchestrates the workflow, because heartbeat timeouts re-schedule failed segments on another worker automatically.</li>
              <li>Cover priority queues in Redis sorted sets, where premium creators and trending videos jump ahead of the long-tail backlog.</li>
              <li>Mention a tiered codec strategy: encode H.264 for all uploads immediately, and add H.265 or AV1 only when view counts justify the higher GPU cost.</li>
              <li>Discuss spot instances for segment workers with checkpointing, keeping the probe and package steps on on-demand instances.</li>
              <li>Reconcile the numbers out loud: 360 tasks of about 20 seconds take about 3 minutes on 40 workers, and the 5 minute phase budget leaves room for queue wait, S3 transfer and retries.</li>
              <li>Common pitfall: running monolithic FFmpeg on a single worker for a 2-hour 4K video, where one crash loses all progress instead of retrying individual segments.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              For continuous real-time broadcast instead of VOD chunking, see <Link prefetch={false} href="/system-design/problems/61-live-streaming-platform" className="content-internal-link">Live Streaming Platform</Link>, and for discovery on top of the encoded catalog, see <Link prefetch={false} href="/system-design/problems/65-video-recommendation-engine" className="content-internal-link">Video Recommendation Engine</Link>. The playback side of this pipeline is covered in <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming Platform</Link>, the post-processing steps resemble <Link prefetch={false} href="/system-design/problems/63-thumbnail-generation-service" className="content-internal-link">Thumbnail Generation Service</Link> and <Link prefetch={false} href="/system-design/problems/81-content-moderation-system" className="content-internal-link">Content Moderation System</Link>, and HLS output reaches viewers through a <Link prefetch={false} href="/system-design/problems/17-cdn" className="content-internal-link">Content Delivery Network</Link>. For background, review <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>, <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN, Edge Caching, and Content Delivery</Link>, and <Link prefetch={false} href="/system-design/core-concepts/04-scaling-0-to-1m-users" className="content-internal-link">Scaling 0 to 1M Users</Link>.
            </p>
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
          <p>Compare segment-based against whole-file transcoding, spot against on-demand worker pools, and the codec trade-offs between H.264 and AV1.</p>
          <section>
            <h3>CRF vs CBR vs VBR: Bitrate Control Strategies</h3>
            <p>Bitrate control decides how many bits each scene receives, which trades predictable bandwidth against perceptual quality per byte.</p>
            <ContentTable
              headers={["Strategy", "Description", "Best For"]}
              rows={[
                { strategy: "CBR (Constant Bitrate)", description: "Every second uses the same bitrate, which is predictable but wastes bits on simple scenes.", best: "Live streaming (consistent bandwidth)" },
                { strategy: "VBR (Variable Bitrate)", description: "Bitrate varies by scene complexity, which gives better perceptual quality.", best: "VOD (pre-recorded)" },
                { strategy: "CRF ⭐ (Constant Rate Factor)", description: "Target constant QUALITY and let the bitrate vary, which gives the best quality for a given size.", best: "VOD transcoding where consistent quality matters. Use CRF together with maxrate and bufsize (capped CRF) so streaming bandwidth stays bounded." },
              ]}
            />
            <p>Netflix&apos;s per-title encoding runs trial encodes of each title across several resolutions and bitrates, measures quality for every trial, and builds the bitrate ladder from the best quality per bitrate points. A flat animated title reaches the same quality at a far lower bitrate than a grainy action film, so a fixed ladder either wastes bits on the first or starves the second. In Netflix&apos;s first published example the top 1080p rung dropped from 5800 kbps to 4640 kbps, about 20% less, and the savings vary a lot with the content.</p>
          </section>

          <section>
            <h3>Per-Title vs Per-Shot Encoding</h3>
            <p>Per-title tunes encoding once per video, whereas per-shot tunes it for every scene change inside the video.</p>
            <p><strong>Per-Title</strong>: For each video, encode trial points across a grid of resolutions and CRF or bitrate values, plot quality (VMAF) against bitrate for each resolution, and take the upper envelope of those curves, which is the convex hull. The ladder rungs are then picked along that hull, so each rung uses the resolution that gives the best quality at its bitrate. The cost is many extra trial encodes per title, which is why it pays off for popular videos.</p>
            <p><strong>Per-Shot (state of the art)</strong>: Split the video into shots (scene changes) and choose encoding parameters for each shot separately, again from trial encodes. A static dialogue shot needs far fewer bits for the same quality than a car chase, so the optimizer spends bits where they raise quality most. Netflix reported about 17% average bitrate savings from this shot-based dynamic optimizer over the best fixed quantizer encode of the whole video, measured with its HVMAF metric, at the price of more encodes and more orchestration.</p>
          </section>

          <section>
            <h3>Cost Optimization: When to Encode Which Codec</h3>
            <p>The capacity table sizes the ceiling where every upload gets all 12 variants, whereas the tiers below price what a video actually earns. The tier costs use a three-rung ladder (480p, 720p and 1080p) as the unit price.</p>
            <p><strong>Tier 1 (all videos)</strong>: H.264 at 480p, 720p, and 1080p, at a cost of ~$0.02/video.</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 2 (&gt; 100 views in first hour)</strong>: Add H.265 at a cost of ~$0.08/video (GPU).</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 3 (&gt; 10K views)</strong>: Add AV1 at a cost of ~$0.50/video, which typically saves on the order of 20% to 30% more bandwidth than H.265 at equal quality. The return depends on delivered bytes. Assume a view delivers about 150 MB of H.265 (10 minutes at about 2 Mbps), CDN egress costs $0.05 per GB, and AV1 saves 30%. Then each view costs $0.0075 and AV1 saves $0.00225 of it, so 10K views save about $22 against $0.50 of encoding, a return of about 45x. Halve the savings or the price and the return halves too, which is why the threshold is a view count and not a flat rule.</p>
            <p style={{ marginTop: "1rem" }}>Uploads trigger immediate H.264 encoding. An hourly job inspects view counts to schedule H.265 encoding, while a daily job schedules AV1 encoding for highly popular videos.</p>
          </section>
        </div>
      ),
    },
  ],
};
