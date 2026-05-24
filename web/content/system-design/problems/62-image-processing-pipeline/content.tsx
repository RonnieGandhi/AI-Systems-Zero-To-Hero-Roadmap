import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Images uploaded / day", value: "100M" },
  { metric: "Images / sec", value: "~1,200" },
  { metric: "Avg original image size", value: "3 MB" },
  { metric: "Upload storage / day", value: "300 TB" },
  { metric: "Variants per image", value: "5" },
  { metric: "Variant storage / day", value: "450 TB" },
  { metric: "On-demand transforms / sec", value: "50K" },
  { metric: "CDN bandwidth", value: "~500 Gbps" },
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

export const content: ProblemContent = {
  slug: "62-image-processing-pipeline",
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
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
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
            <h3>Pre-Processing vs On-Demand — Hybrid Architecture</h3>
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
            <h3>MySQL — Image Metadata</h3>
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
