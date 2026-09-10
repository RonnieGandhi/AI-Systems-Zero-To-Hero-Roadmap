import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Videos uploaded / hour", calculation: "Given", value: "50K" },
  { metric: "Images uploaded / hour", calculation: "Given", value: "500K" },
  { metric: "Thumbnails per video", calculation: "Given", value: "6 (5 candidates + sprite)" },
  { metric: "Total thumbnails / hour", calculation: "Given", value: "1.8M" },
  { metric: "Thumbnails / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "500" },
  { metric: "Avg thumbnail size", calculation: "Given", value: "20 KB" },
  { metric: "Thumbnail storage / day", calculation: "1.8M/hr × 24 × 20 KB", value: "864 GB" },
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



const kafkaEventDesign = `Topic: thumbnail-requests-video
  Partitions: 64 (CPU-heavy jobs — ~8s each)
  Partition key: content_id
  Retention: 3 days

Topic: thumbnail-requests-image
  Partitions: 256 (lightweight — ~200ms each; 10:1 volume vs video)
  Partition key: content_id

Producer: upload service on S3 complete
  Event: { content_id, s3_key, content_type, options: { count: 5, formats: ["webp"] } }

Consumer groups:
  1. video-thumb-workers — FFmpeg frame extract + ML scene detection → 5 candidates
  2. image-thumb-workers — libvips resize → WebP ladder
  3. doc-thumb-workers — PDF/PPTX first-page render
  4. metadata-writer — UPDATE thumbnails SET urls[], selected_index in MySQL + Redis

Sync path: upload ACK < 200ms; thumbnail URLs appear async within 30s p99
Separate topics prevent image starvation behind video backlog
DLQ: thumbnail-requests-*-dlq; auto-scale on consumer lag > 60s`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "63-thumbnail-generation-service",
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
      "arch50": "ML quality score picks default; sprite sheet + WebVTT for seek preview.",
      "arch75": "Staff: 1.8M thumbs/hr idempotency, separate video/image queues, 864 GB/day storage."
    },
    "preamble": {
      "prompt": "Design a thumbnail generation service: on video/image upload, produce default thumbs, candidate frames, sprite sheets, and animated previews for CDN-backed feeds.",
      "clarifyingQuestions": [
        { "question": "Video vs image upload ratio?", "why": "50K videos/hr need FFmpeg extract; 500K images/hr need resize only." },
        { "question": "Who selects default thumbnail?", "why": "ML auto-pick vs creator manual changes UX and APIs." },
        { "question": "Sprite sheet for seek scrubbing?", "why": "Extra FFmpeg pass + VTT per video." },
        { "question": "Re-processing on same content_id?", "why": "Idempotent S3 keys prevent duplicate CDN objects." }
      ],
      "inScope": ["Async job queue", "Video frame extraction", "Image resize/WebP", "Sprite+VTT", "CDN cache", "Idempotent generation"],
      "outOfScope": ["Full transcode (#60)", "Feed ranking", "Creator UI"],
      "assumptions": ["1.8M thumbnails/hour, 20 KB avg, 864 GB/day, default ready < 60s"]
    },
    "probes": [
      { "question": "How do you pick 5 candidate frames?", "answer": "FFmpeg at 10/30/50/70/90% duration avoids black frames. Resize to 640×360 WebP. ML scores sharpness/faces → is_default on highest. ~8s CPU per video.", "level": "senior" },
      { "question": "Idempotent generation?", "answer": "S3 thumbs/{content_id}/candidate_{n}.webp overwrites. DB UPSERT (content_id, variant_type). Skip if completed unless force=true.", "level": "senior" },
      { "question": "Sprite sheet pipeline?", "answer": "1 frame/10s → composite 10×12 grid → WebVTT xywh tiles for player hover preview. ~15s extra FFmpeg, ~200 KB per sprite.", "level": "staff" },
      { "question": "Daily storage/CDN?", "answer": "1.8M/hr × 24 × 20 KB ≈ 864 GB/day. CDN 100 Gbps for feed impressions. Cache-Control immutable 1 year.", "level": "senior" },
      { "question": "Separate queues for video vs image?", "answer": "Video jobs CPU-heavy (~8s); image jobs ~200ms. 10:1 image volume — separate Kafka topics prevent image starvation behind video backlog.", "level": "senior" },
      { "question": "Thumb lag behind transcode?", "answer": "API returns processing; placeholder in feed. Priority queue for large channels. Alert consumer lag > 120s.", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1 — Inline FFmpeg", "description": "Upload API extracts synchronously.", "components": ["API", "FFmpeg"], "trigger": "Upload p99 > 5s" },
      { "phase": "Phase 2 — Kafka workers", "description": "Async candidates + WebP ladder.", "components": ["Kafka", "Workers", "CDN"], "trigger": "1.8M/hour" },
      { "phase": "Phase 3 — ML + sprites", "description": "Quality scorer, sprite/VTT, animated preview.", "components": ["ML scorer", "Sprite gen"], "trigger": "Seek preview feature" }
    ],
    "operational": {
      "slos": [
        { "metric": "Default thumb ready", "target": "< 60 s", "rationale": "Feed/search blocked without thumb" },
        { "metric": "Job success", "target": "> 99.5%", "rationale": "Corrupt video → DLQ" },
        { "metric": "CDN thumb p99", "target": "< 50 ms", "rationale": "Feed scroll loads many thumbs" }
      ],
      "incidents": [
        { "scenario": "FFmpeg OOM on 4K", "detection": "Worker restart loop", "mitigation": "Probe resolution; downscale first" },
        { "scenario": "Bad ML model", "detection": "Blurry defaults", "mitigation": "Rollback; middle frame fallback" }
      ],
      "costDrivers": ["500 workers/sec peak CPU", "864 GB/day S3", "100 Gbps CDN"],
      "multiRegion": "Process in upload region; CDN global."
    }
  } as any,
  title: "Design a Thumbnail Generation Service",
  order: 63,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether thumbnails are pre-generated on upload or produced on-demand — that single decision drives queue sizing and CDN strategy.</p>
          <ul>
            <li><strong>Auto-generate thumbnails</strong>: From videos, images, PDFs, documents</li>
            <li><strong>Multiple sizes</strong>: Small 150×150, medium 300×200, large 640×360</li>
            <li><strong>Video thumbnails</strong>: Extract the "best" frame using ML scoring</li>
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
          <p>Thumbnails are immutable once generated — lean into CDN cacheability as your primary latency strategy. The 30-second generation SLA is a write-path concern; reads should be &lt;50ms from edge cache with content-addressed URLs.</p>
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
          <p>Worker concurrency = throughput × average job duration. Video jobs run 10–100× longer than image resizes — if you quote a single worker count without separating queues, your interviewer will push back.</p>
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
            <p className="text-sm text-muted">In the room: clarify pre-generate on upload vs on-demand — queue depth × processing time drives worker count, not peak read QPS.</p>
          </div>

          <p>Walk through the trigger → queue → worker → CDN publish loop. Upload completion events are the only entry point; clients poll or receive webhooks while workers scale horizontally on queue depth.</p>
          <p>Content uploads trigger thumbnail jobs that run on a scaled worker pool; finished assets are served from CDN while clients poll or webhook for readiness.</p>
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
          <p>Start with queue architecture and horizontal scaling — that is the throughput answer. ML frame scoring is a staff-level add-on; do not let it block your worker-pool explanation.</p>
          <p>Throughput comes from horizontal workers, not faster FFmpeg. Video and image jobs use separate queues so 500K image thumbs/hr never queue behind 50K video extracts.</p>
          <section>
            <h3>Worker Queue and Scaling Pipeline</h3>
            <p>Upload triggers S3 event → SQS/Kafka message with content_id and processing options. Worker pool auto-scales on queue depth (target: process within 30s p99).</p>
            <CodeBlock language="text" code={`Queue sizing:
  500 thumbs/sec × 2 sec avg FFmpeg job = ~1,000 concurrent workers
  GPU workers for ML scoring: 50 nodes × 20 parallel = 1,000 inferences/sec
  Priority queue: user-facing uploads > batch backfill

Worker lifecycle:
  1. Pull job from queue (visibility timeout = 2× expected duration)
  2. Download source from S3 to local /tmp (streaming for large videos)
  3. FFmpeg extract frames → ML score → select best → resize → upload to S3
  4. Write metadata to MySQL, invalidate Redis cache
  5. ACK message; on failure: retry 3× → DLQ with alert

Poison messages: corrupt video → skip segment, use adjacent frame;
  unrecoverable → mark failed, serve placeholder, notify uploader`} />
          </section>
          <section>
            <h3>Video Thumbnail Selection: Finding the Best Frame</h3>
            <p>Multi-criteria scoring: extract N candidate frames (uniform sampling + scene changes), score each on sharpness (25%), brightness (15%), contrast (10%), face presence (30%), aesthetic quality (20%). Select top 3-5 candidates.</p>
          </section>
          <section>
            <h3>Sprite Sheet Generation</h3>
            <p>Extract 1 frame per 5 seconds, resize to 160×90, arrange in grid (10 cols × 12 rows). Generate VTT metadata file for client-side seek preview. Single HTTP request vs 120 individual requests.</p>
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
            <h3>Generate Thumbnails for Video</h3>
            <CodeBlock language="http" code={generateVideoExample} />
          </section>
          <section>
            <h3>Get Thumbnails</h3>
            <CodeBlock language="http" code={getThumbnailsExample} />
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
            <h3>MySQL: Thumbnail Metadata</h3>
            <CodeBlock language="sql" code={thumbnailsSchema} />
          </section>
          <section>
            <h3>S3 + Redis</h3>
            <CodeBlock language="text" code={`S3 Bucket: thumbnails
  /{content_id}/default_640x360.webp
  /{content_id}/sprite_sheet.jpg
  /{content_id}/animated_preview.webp

Redis: thumb:{content_id} → CDN URL (TTL: 86400)
       thumb_ab:{content_id}:{user_hash} → variant_index (TTL: 7d)`} />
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
            { concern: "FFmpeg crash", solution: "Retry 3× with exponential backoff; DLQ" },
            { concern: "Corrupt video frame", solution: "Skip corrupt segment; use adjacent frame" },
            { concern: "ML model failure", solution: "Fall back to rule-based scoring" },
            { concern: "Missing thumbnail", solution: "CDN serves placeholder; queue regeneration" },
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Async job queue — upload triggers worker, client polls/webhooks (5 min)</li>
                  <li>FFmpeg input seeking at keyframes for frame extraction (6 min)</li>
                  <li>ML scoring to pick best representative frame (5 min)</li>
                  <li>Perceptual hashing to deduplicate near-identical thumbs (5 min)</li>
                  <li>Content-addressable storage keyed by hash bytes (4 min)</li>
                </ul>
              </li>
              <li>Position thumbnails as a latency-sensitive async job triggered on video upload — the player needs a poster frame before transcoding finishes.</li>
              <li>Walk through candidate extraction: FFmpeg input seeking at strategic timestamps (intro skip, midpoint, action peaks).</li>
              <li>Explain ML scoring to pick the best frame — brightness, face detection, motion blur — with rule-based fallback if the model is down.</li>
              <li>Cover perceptual hashing to deduplicate near-identical candidates so the picker returns visually diverse options.</li>
              <li>Mention content-addressable storage: hash the bytes → immutable CDN URL with <code>max-age=31536000</code> for near-100% hit rate.</li>
              <li>Discuss sprite sheet generation as a batch follow-up — single decode pass beats seeking repeatedly per timestamp.</li>
              <li>Common pitfall: FFmpeg output seeking (frame-exact, decodes from start) for every candidate — a 2-hour video takes minutes instead of seconds.</li>
            </ul>
          </section>
          <section>
            <h3>Content-Addressable Thumbnails</h3>
            <p>Hash thumbnail content: <code>sha256(thumbnail_bytes)</code> → S3 key. Duplicate uploads → same hash → no extra storage. Immutable URL: <code>Cache-Control: max-age=31536000, immutable</code>. Near 100% CDN hit rate.</p>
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
          <p>Thumbnail systems trade seek accuracy against worker throughput — input vs output seeking and ML scoring depth are staff-level forks.</p>
          <section>
            <h3>FFmpeg Seek: Input vs Output Seeking</h3>
            <p><strong>Input seeking</strong> (-ss before -i): very fast (~50 ms), may be off by &lt;2 sec. Good for thumbnails.</p>
            <p style={{ marginTop: "1rem" }}><strong>Output seeking</strong> (-ss after -i): frame-exact but slow (decodes from start). Use input seeking for thumbnails, single decode pass for sprite sheets.</p>
          </section>
          <section>
            <h3>CDN Format Negotiation</h3>
            <p>URL-based format selection recommended over Accept header negotiation. Client requests correct format URL. CDN caches per URL → near 100% hit rate. No <code>Vary: Accept</code> cache efficiency loss.</p>
          </section>
        </div>
      ),
    },
  ],
};
