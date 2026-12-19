import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, FormulaList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Videos uploaded / hour", calculation: "Given", value: "50K" },
  { metric: "Images uploaded / hour", calculation: "Given", value: "500K" },
  { metric: "Thumbnails per video", calculation: "Given", value: "6 (5 candidates + sprite)" },
  { metric: "Total thumbnails / hour", calculation: "Given", value: "1.8M" },
  { metric: "Thumbnails / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "500" },
  { metric: "Avg thumbnail size", calculation: "Given", value: "20 KB" },
  { metric: "Thumbnail storage / day", calculation: "1.8M/hr x 24 x 20 KB", value: "864 GB" },
  { metric: "CDN bandwidth", calculation: "Given", value: "~100 Gbps" },
];

const generateVideoExample = `POST /api/v1/thumbnails/video
{
  "video_id": "vid-uuid",
  "s3_key": "originals/vid-uuid/video.mp4",
  "options": {
    "sizes": ["150x150", "300x200", "640x360"],
    "candidates": 5,
    "sprite_sheet": true,
    "animated_preview": true,
    "format": "webp"
  }
}`;

const getThumbnailsExample = `GET /api/v1/thumbnails/{content_id}
Response: 200 OK
{
  "content_id": "vid-uuid",
  "thumbnails": {
    "default": "https://cdn.example.com/thumbs/vid-uuid/default_640x360.webp",
    "small": "https://cdn.example.com/thumbs/vid-uuid/small_150x150.webp"
  },
  "candidates": [
    {"index": 0, "url": "https://cdn.example.com/thumbs/vid-uuid/candidate_0.webp", "score": 0.92}
  ],
  "sprite_sheet": {
    "url": "https://cdn.example.com/thumbs/vid-uuid/sprite.jpg",
    "vtt_url": "https://cdn.example.com/thumbs/vid-uuid/sprite.vtt",
    "columns": 10, "rows": 12
  }
}`;

const thumbnailsSchema = `CREATE TABLE thumbnails (
    thumbnail_id    BIGINT PRIMARY KEY AUTO_INCREMENT,
    content_id      VARCHAR(36) NOT NULL,
    content_type    ENUM('video', 'image', 'document') NOT NULL,
    variant_type    ENUM('default', 'candidate', 'custom', 'sprite', 'animated') NOT NULL,
    s3_key          TEXT NOT NULL,
    cdn_url         TEXT NOT NULL,
    format          VARCHAR(10) DEFAULT 'webp',
    width           INT,
    height          INT,
    file_size_bytes INT,
    quality_score   DECIMAL(4,3),
    is_default      BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_content (content_id, variant_type)
);`;

const kafkaEventDesign = `topics:
  thumbnail-requests-video:
    partitions: 64  # CPU-heavy jobs, roughly 8s each
    partition_key: content_id
    retention: 3 days
  thumbnail-requests-image:
    partitions: 256  # lightweight, roughly 200ms each, 10:1 volume ratio vs video
    partition_key: content_id

producer: upload service on S3 complete
  event: "{ content_id, s3_key, content_type, options: { count: 5, formats: [webp] } }"

consumer_groups:
  video-thumb-workers: FFmpeg frame extract + ML scene detection to yield 5 candidates
  image-thumb-workers: libvips resize to generate WebP ladder
  doc-thumb-workers: PDF/PPTX first-page render
  metadata-writer: UPDATE thumbnails SET urls[], selected_index in MySQL + Redis

sync_path: upload ACK < 200ms, while thumbnail URLs appear asynchronously within 30s p99
queue_isolation: Separate topics prevent image starvation behind video backlog
dlq: thumbnail-requests-*-dlq, with auto-scaling triggered when consumer lag exceeds 60s`;

export const content: ProblemContent = {
  slug: "63-thumbnail-generation-service",
  quickCard: {
    kind: "hld",
    archetype: "An upload-triggered job pipeline where video jobs cost seconds and image jobs milliseconds. Split queues by job type and serve immutable URLs from the CDN.",
    decisions: [
      { choice: "Separate Kafka topics for video and image jobs", why: "Images outnumber videos 10:1 but run about 200ms vs 8s, so one shared queue would starve images behind video backlog." },
      { choice: "FFmpeg input seeking for candidate frames", why: "Putting `-ss` before `-i` takes about 50 ms. Output seeking decodes from the start and turns a 2-hour video into minutes." },
      { choice: "Weighted ML scoring picks the default frame", why: "Face presence 30%, sharpness 25%, aesthetics 20%, brightness 15%, contrast 10%. A rule-based scorer covers model failure." },
      { choice: "Deterministic S3 keys with a DB upsert", why: "`thumbs/{content_id}/candidate_{n}.webp` is overwritten and rows upsert on content and variant type, so retries never duplicate." },
      { choice: "Format chosen by URL, not Accept header", why: "Each format URL caches on its own, avoiding `Vary: Accept` fragmentation and keeping hit rates near 100%." },
    ],
    numbers: [
      { label: "total thumbnails per hour", value: "1.8M" },
      { label: "video uploads per hour", value: "50K" },
      { label: "thumbnail storage per day", value: "864 GB" },
      { label: "CDN bandwidth", value: "~100 Gbps" },
    ],
    failures: [
      { what: "FFmpeg runs out of memory on a 4K upload", fix: "Probe the resolution first and downscale before extracting frames. A worker restart loop is the alert signal." },
      { what: "A bad ML model ships blurry defaults", fix: "Roll the model back and fall back to the middle frame, with the rule-based scorer as the standing backup." },
      { what: "Corrupt video poisons a job", fix: "Skip the bad segment and use an adjacent frame. If unrecoverable, retry 3x, then DLQ, serve a placeholder and notify the uploader." },
    ],
    followUps: [
      "How would you A/B test thumbnails and avoid rewarding clickbait?",
      "Why generate animated hover previews only for the top 10% of videos?",
      "How do you size the video worker pool differently from the image pool?",
    ],
  },
  category: "media-streaming",
  difficulty: "medium",
  companies: ["Pinterest", "Netflix", "Dropbox", "AWS"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals", "31-system-design-interview-patterns", "12-caching-patterns-and-invalidation", "21-storage-types-block-file-object"],
  seniorDepth: {
    "slug": "63-thumbnail-generation-service",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Kafka on upload, FFmpeg frame extract, 5 candidates, WebP ladder, CDN immutable URLs.",
      "arch50": "ML quality score picks default. Sprite sheet plus WebVTT for seek preview.",
      "arch75": "Staff: 1.8M thumbs/hr idempotency, separate video/image queues, 864 GB/day storage."
    },
    "preamble": {
      "prompt": "Design a thumbnail generation service: on video/image upload, produce default thumbs, candidate frames, sprite sheets, and animated previews for CDN-backed feeds.",
      "clarifyingQuestions": [
        { "question": "Video vs image upload ratio?", "why": "50K videos/hr need FFmpeg extract, while 500K images/hr need resize only." },
        { "question": "Who selects default thumbnail?", "why": "ML auto-pick vs creator manual changes UX and APIs." },
        { "question": "Sprite sheet for seek scrubbing?", "why": "Extra FFmpeg pass + VTT per video." },
        { "question": "Re-processing on same content_id?", "why": "Idempotent S3 keys prevent duplicate CDN objects." }
      ],
      "inScope": ["Async job queue", "Video frame extraction", "Image resize/WebP", "Sprite+VTT", "CDN cache", "Idempotent generation"],
      "outOfScope": ["Full video transcoding pipeline", "Feed ranking", "Creator UI"],
      "assumptions": ["1.8M thumbnails/hour, 20 KB avg, 864 GB/day, default ready < 60s"]
    },
    "probes": [
      { "question": "How do you pick 5 candidate frames?", "answer": "FFmpeg at 10%, 30%, 50%, 70%, and 90% duration avoids black frames. Resize to 640x360 WebP. ML scores sharpness and faces to set is_default on the highest scorer (around 8s CPU per video).", "level": "senior" },
      { "question": "Idempotent generation?", "answer": "S3 thumbs/{content_id}/candidate_{n}.webp overwrites. DB UPSERT on (content_id, variant_type). Skip if completed unless force=true.", "level": "senior" },
      { "question": "Sprite sheet pipeline?", "answer": "Extract 1 frame every 10s, composite into a 10x12 grid, and generate WebVTT xywh tiles for player hover preview (approximately 15s extra FFmpeg, roughly 200 KB per sprite).", "level": "staff" },
      { "question": "Daily storage/CDN?", "answer": "1.8M/hr x 24 x 20 KB ≈ 864 GB/day. CDN 100 Gbps for feed impressions. Cache-Control immutable 1 year.", "level": "senior" },
      { "question": "Separate queues for video vs image?", "answer": "Video jobs are CPU-heavy (around 8s), whereas image jobs take roughly 200ms. With a 10:1 image volume, separate Kafka topics prevent image starvation behind video backlogs.", "level": "senior" },
      { "question": "Thumb lag behind transcode?", "answer": "API returns processing status with a placeholder in the feed. A priority queue serves large channels, and alerts trigger when consumer lag exceeds 120s.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1: Inline FFmpeg", "description": "Upload API extracts synchronously.", "components": ["API", "FFmpeg"], "trigger": "Upload p99 > 5s" },
      { "phase": "Phase 2: Kafka workers", "description": "Async candidates + WebP ladder.", "components": ["Kafka", "Workers", "CDN"], "trigger": "1.8M/hour" },
      { "phase": "Phase 3: ML and sprites", "description": "Quality scorer, sprite/VTT, animated preview.", "components": ["ML scorer", "Sprite gen"], "trigger": "Seek preview feature" }
    ],
    "operational": {
      "slos": [
        { "metric": "Default thumb ready", "target": "< 60 s", "rationale": "Feed/search blocked without thumb" },
        { "metric": "Job success", "target": "> 99.5%", "rationale": "Corrupt video → DLQ" },
        { "metric": "CDN thumb p99", "target": "< 50 ms", "rationale": "Feed scroll loads many thumbs" }
      ],
      "incidents": [
        { "scenario": "FFmpeg OOM on 4K", "detection": "Worker restart loop", "mitigation": "Probe resolution. Downscale first" },
        { "scenario": "Bad ML model", "detection": "Blurry defaults", "mitigation": "Rollback. Middle frame fallback" }
      ],
      "costDrivers": ["500 workers/sec peak CPU", "864 GB/day S3", "100 Gbps CDN"],
      "multiRegion": "Process in upload region. The CDN is global."
    }
  },
  title: "Design a Thumbnail Generation Service",
  order: 63,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether thumbnails are pre-generated on upload or produced on-demand, as that single architectural decision drives queue sizing and CDN strategy. Thumbnail processing works in close coordination with the <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link> and the <Link prefetch={false} href="/system-design/problems/62-image-processing-pipeline" className="content-internal-link">Image Processing Pipeline</Link> to deliver fast asset previews.</p>
          <ul>
            <li><strong>Auto-generate thumbnails</strong>: From videos, images, PDFs, documents</li>
            <li><strong>Multiple sizes</strong>: Small 150x150, medium 300x200, large 640x360</li>
            <li><strong>Video thumbnails</strong>: Extract the &quot;best&quot; frame using ML scoring</li>
            <li><strong>Sprite sheets</strong>: Grid of thumbnails for video seek preview</li>
            <li><strong>Custom thumbnails</strong>: Upload or select from candidates</li>
            <li><strong>A/B test thumbnails</strong>: Serve variants, measure CTR</li>
            <li><strong>Animated thumbnails</strong>: Short WebP preview on hover</li>
            <li><strong>Format optimization</strong>: Serve WebP/AVIF with JPEG fallback</li>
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
          <p>Thumbnails are immutable once generated, so lean into CDN cacheability as your primary latency strategy. The 30-second generation SLA is a write-path concern, whereas reads should be &lt;50ms from edge cache with content-addressed URLs.</p>
          <ul>
            <li><strong>Speed</strong>: Thumbnails ready within 30 seconds of upload</li>
            <li><strong>Quality</strong>: Visually appealing, representative frames</li>
            <li><strong>Scale</strong>: Process 50K+ videos/hour and 500K+ images/hour</li>
            <li><strong>Cacheability</strong>: Highly cacheable on CDN (immutable URLs)</li>
            <li><strong>Cost Efficient</strong>: Avoid unnecessary regeneration</li>
            <li><strong>Availability</strong>: 99.9%</li>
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
          <p>Worker concurrency equals throughput multiplied by average job duration. Video jobs run 10 to 100 times longer than image resizes, so quoting a single worker count without separating queues will prompt pushback from your interviewer.</p>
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
            <p className="text-sm text-muted">In the room: clarify pre-generation on upload vs on-demand processing, because queue depth multiplied by processing time drives worker count rather than peak read QPS.</p>
          </div>

          <p>Walk through the trigger, queue, worker, and CDN publish loop. Upload completion events are the only entry point, while clients poll or receive webhooks as workers scale horizontally based on queue depth.</p>
          <p>Content uploads trigger thumbnail jobs that run on a scaled worker pool. Finished assets are served from a CDN while clients poll or use webhooks for readiness.</p>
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
            <h3>Worker Queue and Scaling Pipeline</h3>
            <p>Start with queue architecture and horizontal scaling to address throughput targets. ML frame scoring serves as a senior add-on that should not block the core worker pool explanation.</p>
            <p>Throughput comes from horizontal workers rather than faster FFmpeg execution. Video and image jobs use separate queues so 500K image thumbnails per hour never queue behind 50K video extraction tasks.</p>
            <p>Upload triggers an S3 event that publishes a message to Kafka with the content identifier and processing options. The worker pool auto-scales on queue depth to meet the target of processing within 30 seconds at p99.</p>
            <FormulaList items={[
              { label: "Queue sizing: FFmpeg workers", formula: String.raw`500\ \mathrm{thumbs/sec} \times 2\ \mathrm{sec\ avg\ job} \approx 1{,}000\ \mathrm{concurrent\ workers}` },
              { label: "GPU workers for ML scoring", formula: String.raw`50\ \mathrm{nodes} \times 20\ \mathrm{parallel} = 1{,}000\ \mathrm{inferences/sec}` },
            ]} />
            <p><strong>Priority queue</strong>: user-facing uploads &gt; batch backfill.</p>
            <h4>Worker lifecycle</h4>
            <FlowList items={[
              { title: "Pull the job", children: "Pull job from queue (visibility timeout = 2x expected duration)." },
              { title: "Download the source", children: "Download source from S3 to local /tmp (streaming for large videos)." },
              { title: "Generate the thumbnail", children: "FFmpeg extract frames, ML score, select best, resize, then upload to S3." },
              { title: "Publish metadata", children: "Write metadata to MySQL, invalidate Redis cache." },
              { title: "Acknowledge or retry", children: "ACK message. On failure, retry 3x, then DLQ with alert." },
            ]} />
            <p><strong>Poison messages</strong>: for a corrupt video, skip the segment and use an adjacent frame. If unrecoverable, mark failed, serve a placeholder, and notify the uploader.</p>
          </section>
          <section>
            <h3>Video Thumbnail Selection: Finding the Best Frame</h3>
            <p>Multi-criteria scoring: extract N candidate frames (uniform sampling + scene changes), score each on sharpness (25%), brightness (15%), contrast (10%), face presence (30%), aesthetic quality (20%). Select top 3-5 candidates.</p>
          </section>
          <section>
            <h3>Sprite Sheet Generation</h3>
            <p>Extract 1 frame per 5 seconds, resize to 160x90, arrange in grid (10 cols x 12 rows). Generate VTT metadata file for client-side seek preview. Single HTTP request vs 120 individual requests.</p>
          </section>
          <section>
            <h3>Animated Thumbnail (Hover Preview)</h3>
            <p>Select 3 interesting segments (2 seconds each), extract at 10fps, combine into animated WebP (~200-400 KB). Only generate for top 10% most-viewed videos.</p>
          </section>
          <section>
            <h3>A/B Testing Thumbnails</h3>
            <p>Generate 3 candidates. Consistent variant assignment via user hash. Measure CTR + watch time (avoid clickbait). Auto-promote winner when statistically significant (Chi-squared test, &gt;10K impressions per variant).</p>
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
            <h3>Generate Thumbnails for Video</h3>
            <CodeBlock language="http" code={generateVideoExample} />
          </section>
          <section>
            <h3>Get Thumbnails</h3>
            <CodeBlock language="http" code={getThumbnailsExample} />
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
            <h3>MySQL: Thumbnail Metadata</h3>
            <CodeBlock language="sql" code={thumbnailsSchema} />
          </section>
          <section>
            <h3>S3 + Redis</h3>
            <CodeBlock language="text" code={`S3 Bucket: thumbnails
  /{content_id}/default_640x360.webp
  /{content_id}/sprite_sheet.jpg
  /{content_id}/animated_preview.webp`} />
            <ContentTable
              headers={["Redis key", "Value", "TTL"]}
              rows={[
                { "Redis key": "thumb:{content_id}", Value: "CDN URL", TTL: "86400" },
                { "Redis key": "thumb_ab:{content_id}:{user_hash}", Value: "variant_index", TTL: "7d" },
              ]}
            />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "FFmpeg crash", solution: "Retry 3x with exponential backoff, then dead-letter queue" },
            { concern: "Corrupt video frame", solution: "Skip corrupt segment. Use adjacent frame" },
            { concern: "ML model failure", solution: "Fall back to rule-based scoring" },
            { concern: "Missing thumbnail", solution: "CDN serves placeholder. Queue regeneration" },
            { concern: "Worker pool exhaustion", solution: "Auto-scale based on Kafka consumer lag" },
          ]}
        />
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Async job queue: upload triggers worker, while client polls or uses webhooks (5 min)</li>
                  <li>FFmpeg input seeking at keyframes for rapid frame extraction (6 min)</li>
                  <li>ML scoring to select the best representative frame (5 min)</li>
                  <li>Perceptual hashing to deduplicate near-identical thumbnails (5 min)</li>
                  <li>Content-addressable storage keyed by hash bytes (4 min)</li>
                </ul>
              </li>
              <li>Position thumbnails as a latency-sensitive asynchronous job triggered on video upload, because the player needs a poster frame before full transcoding finishes.</li>
              <li>Walk through candidate extraction using FFmpeg input seeking at strategic timestamps, such as skipping the intro, sampling the midpoint, and capturing action peaks.</li>
              <li>Explain ML scoring to pick the best frame based on brightness, face detection, and motion blur, with a rule-based fallback if the scoring model is unavailable.</li>
              <li>Cover perceptual hashing to deduplicate near-identical candidates so the picker returns visually diverse options.</li>
              <li>Mention content-addressable storage by hashing image bytes into an immutable CDN URL with <code>Cache-Control: max-age=31536000, immutable</code> for near-100% cache hit rates.</li>
              <li>Discuss sprite sheet generation as a batch follow-up where a single decode pass replaces seeking repeatedly across timestamps.</li>
              <li>Avoid the common pitfall of FFmpeg output seeking (which decodes from the beginning for every candidate), turning a 2-hour video extraction from seconds into minutes.</li>
            </ul>
          </section>
          <section>
            <h3>Content-Addressable Thumbnails</h3>
            <p>Hash thumbnail content: <code>sha256(thumbnail_bytes)</code> into an S3 key. Duplicate uploads map to the same hash with zero extra storage. An immutable URL with <code>Cache-Control: max-age=31536000, immutable</code> ensures near 100% CDN cache hit rates.</p>
          </section>
          <section>
            <h3>Perceptual Hashing for Dedup</h3>
            <p>Compute pHash for each candidate. Skip if Hamming distance &lt; 5 bits from selected candidates. Ensures diverse, non-redundant thumbnail candidates.</p>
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
            <h3>FFmpeg Seek: Input vs Output Seeking</h3>
            <p>Thumbnail systems trade seek accuracy against worker throughput. Choosing between input seeking, output seeking, and ML scoring depth represents key architectural forks.</p>
            <p><strong>Input seeking</strong> (<code>-ss</code> before <code>-i</code>): very fast (~50 ms), though it may land on keyframes off by up to 2 seconds. This approach is ideal for thumbnail generation.</p>
            <p style={{ marginTop: "1rem" }}><strong>Output seeking</strong> (<code>-ss</code> after <code>-i</code>): frame-exact but slow because it decodes from the start. Use input seeking for candidate thumbnails, and execute a single continuous decode pass for sprite sheets.</p>
          </section>
          <section>
            <h3>CDN Format Negotiation</h3>
            <p>URL-based format selection is strongly recommended over Accept header negotiation. The client requests the format-specific URL directly, allowing the CDN to cache each URL independently for near-100% cache hit rates without suffering <code>Vary: Accept</code> cache fragmentation.</p>
          </section>
        </div>
      ),
    },
  ],
};
