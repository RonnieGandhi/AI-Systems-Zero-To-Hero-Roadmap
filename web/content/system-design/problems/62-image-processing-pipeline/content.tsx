import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Images uploaded / day", calculation: "Given", value: "100M" },
  { metric: "Uploads / sec", calculation: "100M ÷ 86400", value: "~1,200" },
  { metric: "Avg original image size", calculation: "Given", value: "3 MB" },
  { metric: "Upload storage / day", calculation: "100M × 3 MB", value: "300 TB" },
  { metric: "Variants per image", calculation: "Given", value: "5" },
  { metric: "Variant storage / day", calculation: "300 TB × ~1.5 (5 variants × ~30% of original)", value: "~450 TB" },
  { metric: "On-demand transforms / sec", calculation: "Given (read-path cache misses)", value: "50K" },
  { metric: "CDN bandwidth", calculation: "Given", value: "~500 Gbps" },
];

const uploadImageExample = `POST /api/v1/images/upload
{
  "filename": "vacation.jpg",
  "content_type": "image/jpeg"
}
Response: 200 OK
{
  "image_id": "img-uuid",
  "upload_url": "https://s3.amazonaws.com/originals/img-uuid?X-Amz-..."
}`;

const getImageExample = `GET /api/v1/images/{image_id}?w=720&h=480&format=webp&crop=smart&quality=80
Response: 302 Redirect → CDN URL
Location: https://cdn.example.com/images/img-uuid/720x480_smart_q80.webp`;

const imagesSchema = `CREATE TABLE images (
    image_id        VARCHAR(36) PRIMARY KEY,
    user_id         VARCHAR(36) NOT NULL,
    original_s3_key TEXT NOT NULL,
    original_format VARCHAR(10),
    original_width  INT,
    original_height INT,
    file_size_bytes INT,
    exif_data       JSON,
    dominant_colors JSON,
    faces_detected  SMALLINT DEFAULT 0,
    nsfw_score      DECIMAL(4,3),
    moderation_status ENUM('pending','approved','rejected','review') DEFAULT 'pending',
    processing_status ENUM('uploaded','processing','completed','failed') DEFAULT 'uploaded',
    smart_crop_data JSON,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_user (user_id, created_at DESC)
);`;



const kafkaEventDesign = `Topic: image-processing
  Partitions: 128 (scale worker pool horizontally)
  Partition key: image_id (preserves per-image processing order)
  Retention: 7 days (replay failed jobs)
  Replication factor: 3, min.insync.replicas: 2

Producer: S3 upload-complete event (idempotent producer)
  Event: { image_id, s3_key, user_id, content_type, upload_timestamp }

Consumer groups:
  1. image-workers — validate → format convert → resize variants → moderation → S3 /processed
  2. metadata-writer — UPDATE images SET status=ready, variants[] in MySQL
  3. cdn-warmer — pre-warm CDN edge cache for thumb/sm/md/lg variants

Sync path: presigned PUT ACK < 200ms; return image_id immediately
Async path: 5 pre-gen variants + CDN redirect on read; workers idempotent by image_id
DLQ: image-processing-dlq after 3 retries; alert when consumer lag > 120s`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "62-image-processing-pipeline",
  category: "media-streaming",
  difficulty: "medium",
  companies: ["Pinterest", "Snap", "Instagram", "Google"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals", "31-system-design-interview-patterns", "21-storage-types-block-file-object", "04-scaling-0-to-1m-users"],
  seniorDepth: {
    "slug": "62-image-processing-pipeline",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Presigned S3 upload, Kafka workers, 5 pre-gen variants, CDN redirect on read.",
      "arch50": "On-demand ?w=&h=&format= with CDN cache keys; async NSFW moderation gate.",
      "arch75": "Staff: 100M images/day, 50K transforms/sec, 750 TB/day storage, hot-key coalescing."
    },
    "preamble": {
      "prompt": "Design an image processing pipeline like Pinterest's backend: upload originals, generate variants, serve through CDN, support on-demand resize/format/crop.",
      "clarifyingQuestions": [
        { "question": "Upload throughput vs on-demand transform QPS?", "why": "1,200 uploads/sec vs 50K transforms/sec are different scaling problems." },
        { "question": "Pre-generate variants or only on-demand?", "why": "5 variants × 100M uploads = 450 TB/day before any custom sizes." },
        { "question": "Is NSFW moderation required?", "why": "Public CDN URLs stay gated until ML/human approval." },
        { "question": "Smart crop for thumbnails?", "why": "Face detection metadata powers crop=smart on read path." }
      ],
      "inScope": ["Presigned upload", "Async variant generation", "On-demand transforms", "CDN", "NSFW moderation", "Webhooks"],
      "outOfScope": ["Feed ranking (#65)", "Social graph", "In-app filters"],
      "assumptions": ["100M images/day, 3 MB avg, 50K on-demand transforms/sec, 500 Gbps CDN"]
    },
    "probes": [
      { "question": "Why presigned S3 upload?", "answer": "3 MB × 1,200 uploads/sec = 3.6 GB/s through API servers. Presigned PUT sends bytes direct to S3; API only authorizes and emits Kafka image-uploaded. Upload ACK < 200ms.", "level": "senior" },
      { "question": "Walk through the async pipeline.", "answer": "Worker: fetch original → strip EXIF → write 5 variants (thumb through large, WebP) → S3 variants/ prefix → UPDATE processing_status=completed → CDN purge → webhook. Idempotent on image_id. Three retries then DLQ.", "level": "senior" },
      { "question": "On-demand transforms at 50K/sec?", "answer": "GET ?w=720&format=webp → CDN cache key is full query string. Miss: transform worker resizes, stores S3, 302 to CDN. Allowlist dimensions (max 4096) blocks abuse. Target >95% CDN hit at 500 Gbps.", "level": "senior" },
      { "question": "Storage per day?", "answer": "Originals: 100M × 3 MB = 300 TB. Variants ≈ 450 TB at ~30% of original each × 5. Unbounded unique transform URLs are a cost trap — normalize to preset ladder on miss.", "level": "staff" },
      { "question": "NSFW without blocking upload?", "answer": "CDN serves placeholder until moderation_status=approved. ML nsfw_score: >0.9 auto-reject, 0.5–0.9 review queue. User sees upload success immediately.", "level": "staff" },
      { "question": "Viral image cache stampede?", "answer": "Thousands of cache misses on same image_id — coalesce: one worker generates transform, others await Redis lock. Single flyer per hot key.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1 — Sync API resize", "description": "Upload through API, inline ImageMagick.", "components": ["API proxy", "ImageMagick"], "trigger": "Cannot sustain 1,200/sec" },
      { "phase": "Phase 2 — Async + CDN", "description": "Presigned upload, Kafka, 5 variants, CloudFront.", "components": ["S3", "Kafka workers", "CDN"], "trigger": "100M images/day" },
      { "phase": "Phase 3 — On-demand + ML mod", "description": "Transform pool on miss, smart crop, moderation.", "components": ["Transform workers", "ML moderation"], "trigger": "50K transforms/sec" }
    ],
    "operational": {
      "slos": [
        { "metric": "Upload ACK", "target": "< 200 ms", "rationale": "Presigned URL generation only" },
        { "metric": "Variants ready p99", "target": "< 30 s", "rationale": "Feed needs medium variant" },
        { "metric": "CDN hit ratio", "target": "> 95%", "rationale": "500 Gbps edge vs origin" }
      ],
      "incidents": [
        { "scenario": "Worker lag", "detection": "pending > 5 min", "mitigation": "Scale pool; temporary placeholder thumb" },
        { "scenario": "Transform dimension abuse", "detection": "Miss rate spike", "mitigation": "Enforce allowlist; rate limit" }
      ],
      "costDrivers": ["S3 ~750 TB/day", "CDN 500 Gbps", "Transform workers"],
      "multiRegion": "Regional upload and processing; global CDN."
    }
  } as any,
  title: "Design an Image Processing Pipeline",
  order: 62,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether on-the-fly URL transforms (resize on cache miss) are in scope or only pre-generated variants on upload. That split determines whether you need a transform worker pool alongside the async upload pipeline — most interviewers want both.</p>
          <ul>
            <li><strong>Image upload</strong>: Accept JPEG, PNG, WebP, HEIC, RAW, TIFF, GIF</li>
            <li><strong>Format conversion</strong>: Convert to WebP, AVIF with JPEG fallback</li>
            <li><strong>Resizing</strong>: Multiple sizes for responsive serving</li>
            <li><strong>Cropping</strong>: Smart crop (face-aware, content-aware) and manual</li>
            <li><strong>Filters & transforms</strong>: Rotate, flip, brightness, blur, watermark</li>
            <li><strong>Content moderation</strong>: NSFW, violence detection via ML</li>
            <li><strong>Metadata extraction</strong>: EXIF, dominant colors, quality score</li>
            <li><strong>CDN delivery</strong>: Serve via CDN with on-the-fly transformations</li>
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
          <p>Emphasize the read/write asymmetry: uploads are bursty and async-tolerant, but CDN cache misses on transforms need sub-200ms responses. Original durability (11 nines) is non-negotiable — losing a source image is worse than slow variant generation.</p>
          <ul>
            <li><strong>Throughput</strong>: ~1,200 uploads/sec; 50K on-demand transforms/sec on cache miss</li>
            <li><strong>Latency</strong>: Pre-processed variants ready in &lt; 30s; on-demand in &lt; 200ms</li>
            <li><strong>Durability</strong>: Original images NEVER lost (11 nines)</li>
            <li><strong>Quality</strong>: SSIM &gt; 0.95</li>
            <li><strong>Security</strong>: Strip sensitive EXIF (GPS) before serving public images</li>
            <li><strong>Idempotent</strong>: Re-processing same image produces identical output</li>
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
          <p>Size your worker pool from upload rate × variants per image × processing time — not from peak read QPS. The table below separates ingest volume from transform-on-miss load; both drive different scaling knobs.</p>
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
            <p className="text-sm text-muted">In the room: say presigned S3 upload before drawing workers — never route 3 MB image bytes through API servers at 1,200/sec.</p>
          </div>

          <p>Draw the upload path and read path separately. Uploads land in object storage and fan out to async workers; reads hit immutable CDN URLs first, with transform workers only on cache miss. In the interview, say this out loud before drawing boxes — it prevents the common mistake of putting FFmpeg on the synchronous upload response.</p>
          <p>Uploads go straight to object storage; workers generate variants asynchronously while the read path serves immutable CDN URLs, with transform workers only on cache miss.</p>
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
          <p>We cover the async worker queue first because that is where throughput lives, then the hybrid pre-process vs on-demand strategy that keeps CDN hit rates high without pre-generating every possible size.</p>
          <p>Writes are async and idempotent; reads are CDN-first. Moderation and smart crop are post-upload concerns that never block the presigned PUT.</p>
          <section>
            <h3>Async Processing Queue: Kafka + Worker Pool</h3>
            <p>S3 upload completion event → Kafka topic <code>image-processing</code> (partition by image_id for ordering). Workers pull jobs, process, ACK on success.</p>
            <CodeBlock language="text" code={`Scale:
  1,200 images/sec upload × 5 variants × 200ms avg = ~1,200 workers (I/O bound)
  Moderation ML adds GPU pool: 200K inferences/sec ÷ 4 batch = 50 GPUs

Backpressure:
  Consumer lag > 60s → scale workers (K8s HPA on lag metric)
  Lag > 5 min → shed low-priority reprocessing, alert on-call

Partial failure:
  Variant 3/5 fails → mark partial, retry failed variants only
  Idempotency key = image_id + variant_spec → safe to retry

DLQ: after 3 retries → human review queue for corrupt uploads`} />
          </section>
          <section>
            <h3>Pre-Processing vs On-Demand: Hybrid Architecture</h3>
            <p><strong>Pre-process core variants</strong> on upload: thumbnail 150×150, feed 1080×1080, profile 640×640 (cover 90% of requests). <strong>On-demand</strong> for the long tail (10%): unusual sizes, formats, crops processed on first request and cached. 70% less compute than pre-processing all variants.</p>
          </section>
          <section>
            <h3>Image Format Pipeline</h3>
            <p>WebP (30% smaller than JPEG, 96% browser support), AVIF (50% smaller, growing support), JPEG (universal fallback). Adaptive quality: complex images get quality 85, simple images get quality 70. Content negotiation at CDN via Accept header or URL-based format selection.</p>
          </section>
          <section>
            <h3>Smart Cropping</h3>
            <p>Face detection (OpenCV/MTCNN, ~50ms) ? saliency/attention crop fallback ? rule of thirds. Pre-compute crop coordinates per variant on upload, apply at serving time. Lightweight face detection at 50K images/sec requires GPU acceleration.</p>
          </section>
          <section>
            <h3>Content Moderation ML Pipeline</h3>
            <p>Every image passes through: NSFW detection (ResNet/EfficientNet), violence detection, OCR + spam filter. At 50K images/sec: ~200K inferences/sec. Optimized with batch inference, model distillation (MobileNet for initial screening), TensorRT optimization. ~25 GPUs needed at scale.</p>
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
            <h3>Upload Image</h3>
            <CodeBlock language="http" code={uploadImageExample} />
          </section>
          <section>
            <h3>Get Processed Image</h3>
            <CodeBlock language="http" code={getImageExample} />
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
            <h3>MySQL: Image Metadata</h3>
            <CodeBlock language="sql" code={imagesSchema} />
          </section>
          <section>
            <h3>S3 Storage Layout</h3>
            <CodeBlock language="text" code={`Bucket: image-originals (cross-region, never deleted)
  /{image_id}/original.jpg
Bucket: image-processed (CDN-served)
  /{image_id}/thumbnail_150x150.webp
  /{image_id}/medium_640x640.webp
  /{image_id}/large_1080x1080.webp`} />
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
            { concern: "Original image lost", solution: "S3 cross-region replication; 11 nines durability" },
            { concern: "Processing worker crash", solution: "Retry from Kafka; idempotent processing" },
            { concern: "Corrupt image upload", solution: "Validate header + decode test before processing" },
            { concern: "ML moderation error", solution: "Human review queue for borderline scores" },
            { concern: "Decompression bomb", solution: "Check dimensions before decode; use libvips streaming" },
            { concern: "EXIF GPS leak", solution: "Strip GPS in all processed variants; keep in originals" },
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
                  <li>Presigned S3 upload + Kafka async pipeline (5 min)</li>
                  <li>Worker path: validate → libvips resize → 5 WebP variants (6 min)</li>
                  <li>CDN redirect on read; on-demand transform on cache miss (5 min)</li>
                  <li>ML moderation parallel step — never block resize path (5 min)</li>
                  <li>Security: strip EXIF GPS; reject decompression bombs (4 min)</li>
                </ul>
              </li>
              <li>Frame upload as fire-and-forget: store original to S3, publish a Kafka event, return immediately — processing is async.</li>
              <li>Walk through the worker pipeline: validate header dimensions → decode with libvips (streaming, low memory) → generate WebP/JPEG variants → upload to CDN origin.</li>
              <li>Explain responsive serving via URL convention (<code>/images/{'{'}id{'}'}/w_{'{'}width{'}'}.webp</code>) with long-lived CDN cache headers.</li>
              <li>Cover ML moderation as a parallel step: scores above threshold go to human review, borderline cases never block the resize path.</li>
              <li>Mention security hardening: strip EXIF GPS from all public variants, reject decompression bombs before full decode.</li>
              <li>Discuss when to self-host (imgproxy + CDN) vs Cloudinary based on daily image volume and cost crossover.</li>
              <li>Common pitfall: using ImageMagick with full in-memory decode — a 50 MB PNG ballooning to 2 GB RAM takes down the worker pool.</li>
            </ul>
          </section>
          <section>
            <h3>Image Bomb Detection</h3>
            <p>Read header ? get dimensions before full decode. Reject if width × height × 4 &gt; 1 GB. Set resource limits. Use libvips (streaming, doesn't load full image). Timeout after 30 seconds.</p>
          </section>
          <section>
            <h3>Responsive Image Serving</h3>
            <p>HTML srcset with multiple widths (300w, 600w, 1200w). Client Hints for automatic selection. URL convention: <code>/images/{'\u007b'}id{'\u007d'}/w_{'{'}width{'}'}.{'{'}format{'}'}</code>.</p>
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
          <p>Image pipelines trade memory, CPU, and storage cost — libvips vs ImageMagick and pre-gen vs on-demand are the usual pivots.</p>
          <section>
            <h3>ImageMagick vs libvips vs Pillow</h3>
            <p><strong>libvips ?</strong>: 10x faster than ImageMagick, 10× less memory (20 MB RAM for resize). Streaming architecture. Recommended for production.</p>
            <p style={{ marginTop: "1rem" }}><strong>Sharp</strong> (Node.js): good for web backends.</p>
            <p style={{ marginTop: "1rem" }}><strong>Pillow</strong>: simple but single-threaded (GIL).</p>
          </section>
          <section>
            <h3>Self-Hosted vs SaaS (Cloudinary)</h3>
            <p>&lt; 1M images/day ? Cloudinary (simpler). 1M-100M ? imgproxy + CDN (cost-effective). &gt; 100M ? custom pipeline + imgproxy for long tail. imgproxy signed URLs prevent abuse (HMAC).</p>
          </section>
          <section>
            <h3>Storage Cost Optimization</h3>
            <p>Format conversion (JPEG?WebP saves 30%), perceptual quality targeting (quality 85 vs 95 saves 40%), storage tiering (S3 Standard ? IA ? Glacier), deduplication via perceptual hash, progressive deletion of regenerable variants.</p>
          </section>
        </div>
      ),
    },
  ],
};
