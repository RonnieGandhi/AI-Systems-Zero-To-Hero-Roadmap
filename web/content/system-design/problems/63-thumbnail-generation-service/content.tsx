import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Videos uploaded / hour", value: "50K" },
  { metric: "Images uploaded / hour", value: "500K" },
  { metric: "Thumbnails per video", value: "6 (5 candidates + sprite)" },
  { metric: "Total thumbnails / hour", value: "1.8M" },
  { metric: "Thumbnails / sec", value: "500" },
  { metric: "Avg thumbnail size", value: "20 KB" },
  { metric: "Thumbnail storage / day", value: "864 GB" },
  { metric: "CDN bandwidth", value: "~100 Gbps" },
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

export const content: ProblemContent = {
  slug: "63-thumbnail-generation-service",
  title: "Design a Thumbnail Generation Service",
  order: 63,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "\u2726",
      content: (
        <ul>
          <li><strong>Auto-generate thumbnails</strong>: From videos, images, PDFs, documents</li>
          <li><strong>Multiple sizes</strong>: Small 150Ã—150, medium 300Ã—200, large 640Ã—360</li>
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
      icon: "\u25C8",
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
      icon: "\u229E",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "\u2A21",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "\u21CC",
      content: (
        <div className="stack-md">
          <section>
            <h3>Video Thumbnail Selection â€” Finding the Best Frame</h3>
            <p>Multi-criteria scoring: extract N candidate frames (uniform sampling + scene changes), score each on sharpness (25%), brightness (15%), contrast (10%), face presence (30%), aesthetic quality (20%). Select top 3-5 candidates.</p>
          </section>
          <section>
            <h3>Sprite Sheet Generation</h3>
            <p>Extract 1 frame per 5 seconds, resize to 160Ã—90, arrange in grid (10 cols Ã— 12 rows). Generate VTT metadata file for client-side seek preview. Single HTTP request vs 120 individual requests.</p>
          </section>
          <section>
            <h3>Animated Thumbnail (Hover Preview)</h3>
            <p>Select 3 interesting segments (2 seconds each), extract at 10fps, combine into animated WebP (~200-400 KB). Only generate for top 10% most-viewed videos.</p>
          </section>
          <section>
            <h3>A/B Testing Thumbnails</h3>
            <p>Generate 3 candidates. Consistent variant assignment via user hash. Measure CTR + watch time (avoid clickbait). Auto-promote winner when statistically significant (Chi-squared test, &gt;10K impressions per variant).</p>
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
      icon: "\u25EB",
      content: (
        <div className="stack-md">
          <section>
            <h3>MySQL â€” Thumbnail Metadata</h3>
            <CodeBlock language="sql" code={thumbnailsSchema} />
          </section>
          <section>
            <h3>S3 + Redis</h3>
            <CodeBlock language="text" code={`S3 Bucket: thumbnails
  /{content_id}/default_640x360.webp
  /{content_id}/sprite_sheet.jpg
  /{content_id}/animated_preview.webp

Redis: thumb:{content_id} â†’ CDN URL (TTL: 86400)
       thumb_ab:{content_id}:{user_hash} â†’ variant_index (TTL: 7d)`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "\u26E8",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "FFmpeg crash", solution: "Retry 3Ã— with exponential backoff; DLQ" },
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
      icon: "\u25CE",
      content: (
        <div className="stack-md">
          <section>
            <h3>Content-Addressable Thumbnails</h3>
            <p>Hash thumbnail content: <code>sha256(thumbnail_bytes)</code> â†’ S3 key. Duplicate uploads â†’ same hash â†’ no extra storage. Immutable URL: <code>Cache-Control: max-age=31536000, immutable</code>. Near 100% CDN hit rate.</p>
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
      icon: "\u21C6",
      content: (
        <div className="stack-md">
          <section>
            <h3>FFmpeg Seek: Input vs Output Seeking</h3>
            <p><strong>Input seeking</strong> (-ss before -i): very fast (~50 ms), may be off by &lt;2 sec. Good for thumbnails. <strong>Output seeking</strong> (-ss after -i): frame-exact but slow (decodes from start). Use input seeking for thumbnails, single decode pass for sprite sheets.</p>
          </section>
          <section>
            <h3>CDN Format Negotiation</h3>
            <p>URL-based format selection recommended over Accept header negotiation. Client requests correct format URL. CDN caches per URL â†’ near 100% hit rate. No <code>Vary: Accept</code> cache efficiency loss.</p>
          </section>
        </div>
      ),
    },
  ],
};

