import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable, FormulaList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Images uploaded / day", calculation: "Given", value: "100M" },
  { metric: "Uploads / sec", calculation: "100M ÷ 86400", value: "~1,200" },
  { metric: "Avg original image size", calculation: "Given", value: "3 MB" },
  { metric: "Upload storage / day", calculation: "100M x 3 MB", value: "300 TB" },
  { metric: "Variants per image", calculation: "Given", value: "5" },
  { metric: "Variant storage / day", calculation: "300 TB x ~1.5 (5 variants x ~30% of original)", value: "~450 TB" },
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



const kafkaEventDesign = `topic: image-processing
  partitions: 128  # scale worker pool horizontally
  partition_key: image_id  # preserves per-image processing order
  retention: 7 days  # replay failed jobs
  replication.factor: 3
  min.insync.replicas: 2

producer: S3 upload-complete event (idempotent producer)
  event: "{ image_id, s3_key, user_id, content_type, upload_timestamp }"

consumer_groups:
  image-workers: validate → format convert → resize variants → moderation → S3 /processed
  metadata-writer: UPDATE images SET status=ready, variants[] in MySQL
  cdn-warmer: pre-warm CDN edge cache for thumb/sm/md/lg variants

sync_path: presigned PUT ACK < 200ms; return image_id immediately
async_path: 5 pre-gen variants + CDN redirect on read; workers idempotent by image_id
dlq: image-processing-dlq after 3 retries. Alert when consumer lag > 120s`;

export const content: ProblemContent = {
  slug: "62-image-processing-pipeline",
  quickCard: {
    kind: "hld",
    archetype: "Bytes bypass the API via presigned S3 PUT, Kafka workers build variants, and CDN misses fall back to on-demand transforms. Memory-safe decoding keeps workers alive.",
    decisions: [
      { choice: "Presigned S3 PUT instead of proxying uploads", why: "3 MB at ~1,200 uploads/sec would be 3.6 GB/s through API servers. The API only authorizes, so the ACK stays under 200ms." },
      { choice: "Kafka `image-processing` keyed by `image_id`", why: "128 partitions scale the workers. The idempotency key is image_id plus variant spec, so retries are safe before the DLQ at 3." },
      { choice: "Pre-generate core sizes, transform the tail on demand", why: "Core variants cover 90% of requests. Resizing the other 10% on first request uses 70% less compute than pre-processing everything." },
      { choice: "libvips instead of ImageMagick", why: "Streaming decode is about 10x faster and resizes in 20 MB of RAM. Full in-memory decode can balloon a 50 MB PNG to 2 GB." },
      { choice: "Asynchronous NSFW moderation gate", why: "Upload succeeds at once and the CDN serves a placeholder until `moderation_status` is approved. Scores above 0.9 auto-reject." },
    ],
    numbers: [
      { label: "images uploaded per day", value: "100M" },
      { label: "uploads per second", value: "~1,200" },
      { label: "on-demand transforms per second", value: "50K" },
      { label: "CDN bandwidth", value: "~500 Gbps" },
    ],
    failures: [
      { what: "Viral image stampedes the transform path", fix: "Single-flight locking lets one worker generate the transform while the others wait on a Redis lock." },
      { what: "Decompression bomb upload", fix: "Read the header first and reject if width x height x 4 exceeds 1 GB. Decode with libvips and time out after 30 seconds." },
      { what: "Worker consumer lag builds", fix: "HPA scales workers once lag passes 60s. Past 5 minutes shed low-priority reprocessing, serve a placeholder thumb and page on-call." },
    ],
    followUps: [
      "How do you stop unbounded unique transform URLs from wrecking the cache hit ratio?",
      "When do you move from Cloudinary to imgproxy to a custom pipeline?",
      "How do you strip EXIF GPS from public variants and still keep the original intact?",
    ],
  },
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
      "arch50": "On-demand ?w=&h=&format= with CDN cache keys. Async NSFW moderation gate.",
      "arch75": "Staff: 100M images/day, 50K transforms/sec, 750 TB/day storage, hot-key coalescing."
    },
    "preamble": {
      "prompt": "Design an image processing pipeline like Pinterest's backend: upload originals, generate variants, serve through CDN, support on-demand resize/format/crop.",
      "clarifyingQuestions": [
        { "question": "Upload throughput vs on-demand transform QPS?", "why": "1,200 uploads/sec vs 50K transforms/sec are different scaling problems." },
        { "question": "Pre-generate variants or only on-demand?", "why": "5 variants x 100M uploads = 450 TB/day before any custom sizes." },
        { "question": "Is NSFW moderation required?", "why": "Public CDN URLs stay gated until ML/human approval." },
        { "question": "Smart crop for thumbnails?", "why": "Face detection metadata powers crop=smart on read path." }
      ],
      "inScope": ["Presigned upload", "Async variant generation", "On-demand transforms", "CDN", "NSFW moderation", "Webhooks"],
      "outOfScope": ["Feed ranking (see Video Recommendation Engine)", "Social graph", "In-app filters"],
      "assumptions": ["100M images/day, 3 MB avg, 50K on-demand transforms/sec, 500 Gbps CDN"]
    },
    "probes": [
      { "question": "Why presigned S3 upload?", "answer": "3 MB x 1,200 uploads/sec = 3.6 GB/s through API servers. Presigned PUT sends bytes direct to S3, and the API only authorizes and emits Kafka image-uploaded. Upload ACK < 200ms.", "level": "senior" },
      { "question": "Walk through the async pipeline.", "answer": "The worker fetches the original, strips EXIF, writes 5 variants (thumb through large, WebP) to the S3 variants/ prefix, runs UPDATE processing_status=completed, purges the CDN, and then fires the webhook. Idempotent on image_id. Three retries then DLQ.", "level": "senior" },
      { "question": "On-demand transforms at 50K/sec?", "answer": "GET ?w=720&format=webp goes through the CDN, whose cache key is the full query string. Miss: transform worker resizes, stores S3, 302 to CDN. Allowlist dimensions (max 4096) blocks abuse. Target >95% CDN hit at 500 Gbps.", "level": "senior" },
      { "question": "Storage per day?", "answer": "Originals: 100M x 3 MB = 300 TB. Variants ≈ 450 TB at ~30% of original each x 5. Unbounded unique transform URLs are a cost trap, so normalize requests to a preset ladder on cache misses.", "level": "staff" },
      { "question": "NSFW without blocking upload?", "answer": "CDN serves placeholder until moderation_status=approved. ML nsfw_score: >0.9 auto-reject, 0.5 to 0.9 review queue. User sees upload success immediately.", "level": "staff" },
      { "question": "Viral image cache stampede?", "answer": "Thousands of cache misses on same image_id: coalesce with single-flight locking where one worker generates transform while others await Redis lock. Single flyer per hot key.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Synchronous API resize", "description": "Upload through API, inline ImageMagick.", "components": ["API proxy", "ImageMagick"], "trigger": "Cannot sustain 1,200/sec" },
      { "phase": "Phase 2: Asynchronous processing and CDN delivery", "description": "Presigned upload, Kafka, 5 variants, CloudFront.", "components": ["S3", "Kafka workers", "CDN"], "trigger": "100M images/day" },
      { "phase": "Phase 3: On-demand transforms and ML moderation", "description": "Transform pool on miss, smart crop, moderation.", "components": ["Transform workers", "ML moderation"], "trigger": "50K transforms/sec" }
    ],
    "operational": {
      "slos": [
        { "metric": "Upload ACK", "target": "< 200 ms", "rationale": "Presigned URL generation only" },
        { "metric": "Variants ready p99", "target": "< 30 s", "rationale": "Feed needs medium variant" },
        { "metric": "CDN hit ratio", "target": "> 95%", "rationale": "500 Gbps edge vs origin" }
      ],
      "incidents": [
        { "scenario": "Worker lag", "detection": "pending > 5 min", "mitigation": "Scale pool. Temporary placeholder thumb" },
        { "scenario": "Transform dimension abuse", "detection": "Miss rate spike", "mitigation": "Enforce allowlist. Rate limit" }
      ],
      "costDrivers": ["S3 ~750 TB/day", "CDN 500 Gbps", "Transform workers"],
      "multiRegion": "Regional upload and processing. Global CDN."
    }
  },
  title: "Design an Image Processing Pipeline",
  order: 62,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether on-the-fly URL transforms (resize on cache miss) are in scope or only pre-generated variants on upload. That split determines whether you need a transform worker pool alongside the async upload pipeline, which most interviewers expect.</p>
          <ul>
            <li><strong>Upload images</strong>: Accept user image uploads via presigned S3 URLs (JPG, PNG, WebP, HEIC)</li>
            <li><strong>Generate variants</strong>: Create standard sizes (thumbnail, small, medium, large, original)</li>
            <li><strong>Format conversion</strong>: Convert to modern formats (WebP, AVIF) for bandwidth savings</li>
            <li><strong>On-demand transformation</strong>: Dynamic resize/crop via URL parameters with CDN caching</li>
            <li><strong>Content moderation</strong>: Automated NSFW detection before making images public</li>
            <li><strong>Smart cropping</strong>: Face detection and saliency-aware cropping for thumbnails</li>
            <li><strong>EXIF stripping</strong>: Remove sensitive metadata (GPS location, camera serial) for privacy</li>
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
          <p>Emphasize the read/write asymmetry: uploads are bursty and async-tolerant, but CDN cache misses on transforms need sub-200ms responses. Original durability (11 nines) is non-negotiable, because losing a source image is far worse than temporary variant generation delays.</p>
          <ul>
            <li><strong>High Throughput</strong>: Handle 100M image uploads per day (~1,200/sec avg, 3,000/sec peak)</li>
            <li><strong>Low Latency</strong>: On-demand transform &lt; 200ms p99. Upload confirmation &lt; 200ms</li>
            <li><strong>Durability</strong>: 11 nines (originals must NEVER be lost). Variants can be re-generated</li>
            <li><strong>Availability</strong>: 99.99% for image serving via CDN</li>
            <li><strong>Cost Efficiency</strong>: Minimize storage (WebP/AVIF save 30-50%) and compute (cache aggressively)</li>
            <li><strong>Scalability</strong>: Handle viral spikes with request coalescing (single-flight)</li>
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
          <p>Size your worker pool from upload rate multiplied by variants per image and processing time, rather than peak read QPS. The table below separates ingest volume from transform-on-miss load, because both drive different scaling knobs.</p>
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
            <p className="text-sm text-muted">In the room: say presigned S3 upload before drawing workers, and never route 3 MB image bytes through API servers at 1,200 requests per second.</p>
          </div>

          <p>Draw the upload path and read path separately. Uploads land in object storage and fan out to async workers. Reads hit immutable CDN URLs first, with transform workers only on cache miss. In the interview, state this out loud before drawing boxes to prevent the common mistake of placing image transformations on the synchronous upload response.</p>
          <p>Uploads go straight to object storage. Workers generate variants asynchronously while the read path serves immutable CDN URLs, with transform workers only on cache miss.</p>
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
          <p>Writes are async and idempotent. Reads are CDN-first. Moderation and smart crop are post-upload concerns that never block the presigned PUT.</p>
          <section>
            <h3>Async Processing Queue: Kafka + Worker Pool</h3>
            <p>The S3 upload completion event is published to Kafka topic <code>image-processing</code> (partition by image_id for ordering). Workers pull jobs, process, ACK on success.</p>
            <FormulaList items={[
              { label: "Scale: I/O-bound workers", formula: String.raw`1{,}200\ \mathrm{images/sec} \times 5\ \mathrm{variants} \times 200\mathrm{ms\ avg} \approx 1{,}200\ \mathrm{workers}` },
              { label: "Moderation ML GPU pool", formula: String.raw`200\mathrm{K\ inferences/sec} \div 4\ \mathrm{batch} = 50\ \mathrm{GPUs}` },
            ]} />
            <h4>Backpressure</h4>
            <ul>
              <li>Consumer lag &gt; 60s: scale workers (K8s HPA on lag metric).</li>
              <li>Lag &gt; 5 min: shed low-priority reprocessing and alert on-call.</li>
            </ul>
            <h4>Partial failure</h4>
            <p>If variant 3/5 fails, mark partial and retry failed variants only. <code>Idempotency key = image_id + variant_spec</code> makes retries safe.</p>
            <p><strong>DLQ</strong>: after 3 retries, send corrupt uploads to the human review queue.</p>
          </section>
          <section>
            <h3>Pre-Processing vs On-Demand: Hybrid Architecture</h3>
            <p><strong>Pre-process core variants</strong> on upload: thumbnail 150x150, feed 1080x1080, profile 640x640 (cover 90% of requests). <strong>On-demand</strong> for the long tail (10%): unusual sizes, formats, crops processed on first request and cached. 70% less compute than pre-processing all variants.</p>
          </section>
          <section>
            <h3>Image Format Pipeline</h3>
            <p>WebP (30% smaller than JPEG, 96% browser support), AVIF (50% smaller, growing support), JPEG (universal fallback). Adaptive quality: complex images get quality 85, simple images get quality 70. Content negotiation at CDN via Accept header or URL-based format selection.</p>
          </section>
          <section>
            <h3>Smart Cropping</h3>
            <p>Face detection (OpenCV/MTCNN, ~50ms) leads to saliency or attention crop fallback, and ultimately the rule of thirds. Pre-compute crop coordinates per variant on upload and apply them at serving time. Lightweight face detection at 50K images/sec requires GPU acceleration.</p>
          </section>
          <section>
            <h3>Content Moderation ML Pipeline</h3>
            <p>Every image passes through: NSFW detection (ResNet/EfficientNet), violence detection, OCR + spam filter. At 50K images/sec: ~200K inferences/sec. Optimized with batch inference, model distillation (MobileNet for initial screening), TensorRT optimization. ~25 GPUs needed at scale.</p>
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
            <h3>Upload Image</h3>
            <CodeBlock language="http" code={uploadImageExample} />
          </section>
          <section>
            <h3>Get Processed Image</h3>
            <CodeBlock language="http" code={getImageExample} />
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
            { concern: "Processing worker crash", solution: "Retry from Kafka. Idempotent processing" },
            { concern: "Corrupt image upload", solution: "Validate header + decode test before processing" },
            { concern: "ML moderation error", solution: "Human review queue for borderline scores" },
            { concern: "Decompression bomb", solution: "Check dimensions before decode. Use libvips streaming" },
            { concern: "EXIF GPS leak", solution: "Strip GPS in all processed variants. Keep in originals" },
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
                  <li>Presigned S3 upload and Kafka async pipeline (5 min)</li>
                  <li>Worker path: validate, libvips resize, and 5 WebP variants (6 min)</li>
                  <li>CDN redirect on read. On-demand transform on cache miss (5 min)</li>
                  <li>ML moderation parallel step: never block resize path (5 min)</li>
                  <li>Security: strip EXIF GPS and reject decompression bombs (4 min)</li>
                </ul>
              </li>
              <li>Frame upload as fire-and-forget: store original to S3, publish a Kafka event, and return immediately because processing is asynchronous.</li>
              <li>Walk through the worker pipeline: validate header dimensions, then decode with libvips (streaming, low memory), then generate WebP/JPEG variants, and finally upload to the CDN origin.</li>
              <li>Explain responsive serving via URL convention (<code>/images/{'{'}id{'}'}/w_{'{'}width{'}'}.webp</code>) with long-lived CDN cache headers.</li>
              <li>Cover ML moderation as a parallel step: scores above threshold go to human review, borderline cases never block the resize path.</li>
              <li>Mention security hardening: strip EXIF GPS from all public variants, reject decompression bombs before full decode.</li>
              <li>Discuss when to self-host (imgproxy + CDN) vs Cloudinary based on daily image volume and cost crossover.</li>
              <li>Common pitfall: using ImageMagick with full in-memory decode, where a 50 MB PNG ballooning to 2 GB RAM crashes the worker pool.</li>
              <li>Related systems: for dedicated preview assets generation, see <Link prefetch={false} href="/system-design/problems/63-thumbnail-generation-service" className="content-internal-link">Thumbnail Generation Service</Link>, and for content moderation workflows, see <Link prefetch={false} href="/system-design/problems/81-content-moderation-system" className="content-internal-link">Content Moderation System</Link>.</li>
            </ul>
          </section>
          <section>
            <h3>Image Bomb Detection</h3>
            <p>Read the header to inspect dimensions before a full decode. Reject if width x height x 4 &gt; 1 GB. Set strict resource limits. Use libvips (streaming, which does not load the full image in memory). Timeout after 30 seconds.</p>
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
          <p>Image pipelines trade memory, CPU, and storage cost. Choosing libvips vs ImageMagick and pre-generation vs on-demand are the primary pivots.</p>
          <section>
            <h3>ImageMagick vs libvips vs Pillow</h3>
            <p><strong>libvips ⭐</strong>: 10x faster than ImageMagick, 10x less memory (20 MB RAM for resize). Streaming architecture. Recommended for production.</p>
            <p style={{ marginTop: "1rem" }}><strong>Sharp</strong> (Node.js): good for web backends.</p>
            <p style={{ marginTop: "1rem" }}><strong>Pillow</strong>: simple but single-threaded (GIL).</p>
          </section>
          <section>
            <h3>Self-Hosted vs SaaS (Cloudinary)</h3>
            <p>Under 1M images/day: Cloudinary (simpler). 1M to 100M: imgproxy + CDN (cost-effective). Over 100M: custom pipeline + imgproxy for the long tail. imgproxy signed URLs prevent abuse (HMAC).</p>
          </section>
          <section>
            <h3>Storage Cost Optimization</h3>
            <p>Format conversion (JPEG to WebP saves 30%), perceptual quality targeting (quality 85 vs 95 saves 40%), storage tiering (S3 Standard to Infrequent Access to Glacier), deduplication via perceptual hash, and progressive deletion of regenerable variants.</p>
          </section>
        </div>
      ),
    },
  ],
};
