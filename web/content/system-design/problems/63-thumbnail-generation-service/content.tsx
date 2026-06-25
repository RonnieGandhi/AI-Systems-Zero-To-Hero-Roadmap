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



const kafkaEventDesign = `Topic: thumbnail_generation_service-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "thumbnail_generation_service-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: thumbnail_generation_service-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Thumbnail Generation Service: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "63-thumbnail-generation-service",
  category: "media-streaming",
  difficulty: "medium",
  companies: ["Pinterest","Netflix","Dropbox","AWS"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["17-message-queues-fundamentals","31-system-design-interview-patterns","12-caching-patterns-and-invalidation","21-storage-types-block-file-object"],
  seniorDepth: {
  "slug": "63-thumbnail-generation-service",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Thumbnail Generation Service.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Async job queue, Image resizing, Format conversion?",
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
      "Async job queue",
      "Image resizing",
      "Format conversion",
      "CDN caching",
      "Idempotent generation",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for thumbnail generation service in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Async job queue?",
      "answer": "Async job queue: When designing async job queue in thumbnail generation service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare async job queue to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design image resizing?",
      "answer": "image resizing: When designing image resizing in thumbnail generation service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare image resizing to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design format conversion?",
      "answer": "format conversion: When designing format conversion in thumbnail generation service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare format conversion to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design CDN caching?",
      "answer": "CDN caching: When designing cdn caching in thumbnail generation service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare cdn caching to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design idempotent generation?",
      "answer": "idempotent generation: When designing idempotent generation in thumbnail generation service, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare idempotent generation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core thumbnail generation service flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Thumbnail Generation Service",
  order: 63,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Speed</strong>: Thumbnails ready within 30 seconds of upload</li>
          <li><strong>Quality</strong>: Visually appealing, representative frames</li>
          <li><strong>Scale</strong>: Process 50K+ videos/hour and 500K+ images/hour</li>
          <li><strong>Cacheability</strong>: Highly cacheable on CDN (immutable URLs)</li>
          <li><strong>Cost Efficient</strong>: Avoid unnecessary regeneration</li>
          <li><strong>Availability</strong>: 99.9%</li>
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
