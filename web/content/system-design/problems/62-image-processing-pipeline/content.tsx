import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Images uploaded / day", calculation: "100M ÷ 86400", value: "100M" },
  { metric: "Images / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~1,200" },
  { metric: "Avg original image size", calculation: "Given", value: "3 MB" },
  { metric: "Upload storage / day", calculation: "300 TB ÷ 86400", value: "300 TB" },
  { metric: "Variants per image", calculation: "Given", value: "5" },
  { metric: "Variant storage / day", calculation: "450 TB ÷ 86400", value: "450 TB" },
  { metric: "On-demand transforms / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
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



const kafkaEventDesign = `Topic: image_processing_pipeline-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "image_processing_pipeline-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: image_processing_pipeline-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design an Image Processing Pipeline: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "62-image-processing-pipeline",
  category: "media-streaming",
  difficulty: "medium",
  companies: ["Pinterest","Snap","Instagram","Google"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals","31-system-design-interview-patterns","21-storage-types-block-file-object","04-scaling-0-to-1m-users"],
  seniorDepth: {
  "slug": "62-image-processing-pipeline",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Image Processing Pipeline.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Multi-step pipeline, Worker pools, Retry logic?",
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
      "Multi-step pipeline",
      "Worker pools",
      "Retry logic",
      "Output storage",
      "Webhook callbacks",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for image processing pipeline in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Multi-step pipeline?",
      "answer": "Multi-step pipeline: When designing multi-step pipeline in image processing pipeline, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare multi-step pipeline to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design worker pools?",
      "answer": "worker pools: When designing worker pools in image processing pipeline, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare worker pools to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design retry logic?",
      "answer": "retry logic: circuit opens after error rate threshold — fail fast, probe half-open. Bulkhead thread pools isolate dependencies. Retries with jitter on idempotent ops only. Timeout budget per hop (100ms × 3 hops = 300ms client budget). Shed load before retry storm collapses upstream.",
      "level": "senior"
    },
    {
      "question": "How would you design output storage?",
      "answer": "output storage: When designing output storage in image processing pipeline, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare output storage to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design webhook callbacks?",
      "answer": "webhook callbacks: When designing webhook callbacks in image processing pipeline, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare webhook callbacks to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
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
      "description": "Monolith or minimal services proving core image processing pipeline flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design an Image Processing Pipeline",
  order: 62,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Throughput</strong>: Process 50K+ images/sec</li>
          <li><strong>Latency</strong>: Pre-processed variants ready in &lt; 30s; on-demand in &lt; 200ms</li>
          <li><strong>Durability</strong>: Original images NEVER lost (11 nines)</li>
          <li><strong>Quality</strong>: SSIM &gt; 0.95</li>
          <li><strong>Security</strong>: Strip sensitive EXIF (GPS) before serving public images</li>
          <li><strong>Idempotent</strong>: Re-processing same image produces identical output</li>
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
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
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
