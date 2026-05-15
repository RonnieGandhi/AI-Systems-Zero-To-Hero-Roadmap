import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total shows", value: "5M" },
  { metric: "Total episodes", value: "100M" },
  { metric: "New episodes / day", value: "100K" },
  { metric: "Avg episode size", value: "50 MB (128 kbps MP3)" },
  { metric: "Upload storage / day", value: "5 TB" },
  { metric: "Total storage", value: "5 PB" },
  { metric: "Daily active listeners", value: "30M" },
  { metric: "Concurrent streams", value: "5M" },
];

const uploadEpisodeExample = `POST /api/v1/shows/{show_id}/episodes
{
  "title": "Episode 42: System Design",
  "description": "In this episode...",
  "audio_file_key": "uploads/ep-42-raw.wav",
  "publish_at": "2025-03-14T08:00:00Z",
  "season": 3,
  "episode_number": 42,
  "chapters": [
    {"title": "Introduction", "start": 0},
    {"title": "Main Topic", "start": 180}
  ],
  "ad_breaks": [
    {"position": 0, "type": "pre_roll", "max_duration": 30}
  ]
}`;

const streamEpisodeExample = `GET /api/v1/episodes/{episode_id}/stream?format=aac&quality=128k
Response: 302 Redirect
Location: https://cdn.example.com/audio/ep-uuid/aac_128k.m4a`;

const showsSchema = `CREATE TABLE shows (
    show_id         UUID PRIMARY KEY,
    creator_id      UUID NOT NULL,
    title           VARCHAR(255) NOT NULL,
    description     TEXT,
    category        VARCHAR(50),
    language        CHAR(5),
    artwork_url     TEXT,
    rss_feed_url    TEXT NOT NULL,
    explicit        BOOLEAN DEFAULT FALSE,
    subscriber_count INT DEFAULT 0,
    total_episodes  INT DEFAULT 0,
    status          ENUM('active', 'paused', 'archived') DEFAULT 'active',
    created_at      TIMESTAMP,
    INDEX idx_category (category, subscriber_count DESC)
);

CREATE TABLE episodes (
    episode_id      UUID PRIMARY KEY,
    show_id         UUID NOT NULL,
    title           VARCHAR(255) NOT NULL,
    description     TEXT,
    duration_seconds INT,
    audio_url_mp3   TEXT,
    audio_url_aac   TEXT,
    audio_url_opus  TEXT,
    chapters        JSONB,
    ad_breaks       JSONB,
    transcript_url  TEXT,
    waveform_url    TEXT,
    status          ENUM('draft','processing','scheduled','published','archived'),
    published_at    TIMESTAMPTZ,
    created_at      TIMESTAMP,
    INDEX idx_show (show_id, published_at DESC)
);`;

export const content: ProblemContent = {
  slug: "64-podcast-delivery-platform",
  title: "Design a Podcast Delivery Platform",
  order: 64,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "\u2726",
      content: (
        <ul>
          <li><strong>Upload podcasts</strong>: Upload audio with metadata, show notes, chapters</li>
          <li><strong>Streaming playback</strong>: Stream with seeking, speed control, skip silence</li>
          <li><strong>Downloading</strong>: Offline download for listening without internet</li>
          <li><strong>RSS feed</strong>: Generate RSS/Atom feeds for distribution</li>
          <li><strong>Show management</strong>: Create shows, manage episodes, schedule releases</li>
          <li><strong>Discovery</strong>: Browse by category, charts, search, recommendations</li>
          <li><strong>Subscriptions</strong>: Subscribe to shows; new episodes appear in feed</li>
          <li><strong>Analytics</strong>: Download counts, listener demographics, retention</li>
          <li><strong>Monetization</strong>: Dynamic ad insertion, premium subscriptions</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "\u25C8",
      content: (
        <ul>
          <li><strong>Playback Start</strong>: Audio begins within 2 seconds</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Durability</strong>: Audio files never lost</li>
          <li><strong>Scalability</strong>: 5M+ shows, 100M+ episodes, 100M+ listeners/month</li>
          <li><strong>Bandwidth Efficiency</strong>: Adaptive bitrate, compressed formats (Opus, AAC)</li>
          <li><strong>Analytics Accuracy</strong>: Counts accurate within ±1%</li>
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
            <h3>Audio Processing Pipeline</h3>
            <p>Upload ? Validate ? Normalize loudness to -16 LUFS ? Transcode to MP3 128k, AAC 128k, Opus 48k ? Generate chapter markers ? Generate waveform data ? Speech-to-text transcription (for popular shows only).</p>
          </section>
          <section>
            <h3>RSS Feed Service — Core Distribution</h3>
            <p>Podcasts are distributed via RSS. Pre-generate RSS XML per show ? store in S3 ? serve via CDN with 15-minute TTL. On new episode: regenerate feed ? invalidate CDN cache. Conditional requests with ETag for 304 responses.</p>
          </section>
          <section>
            <h3>Playback Sync — Resume Across Devices</h3>
            <p>Client reports position every 30 seconds to Redis. Key: <code>playback:{'\u007b'}user_id{'\u007d'}:{'{'}episode_id{'}'}</code> with 90-day TTL. On opening episode, resume from stored position. Last-write-wins conflict resolution.</p>
          </section>
          <section>
            <h3>Dynamic Ad Insertion (DAI)</h3>
            <p>Creator marks ad break points. Ad Decision Service selects targeted ads per listener. Segmented approach: split episode into segments, generate playlist with ads spliced in. CDN-cacheable segments. Client reports ad events for analytics.</p>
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
            <h3>Upload Episode</h3>
            <CodeBlock language="http" code={uploadEpisodeExample} />
          </section>
          <section>
            <h3>Stream Episode</h3>
            <CodeBlock language="http" code={streamEpisodeExample} />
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
            <h3>PostgreSQL — Core Data</h3>
            <CodeBlock language="sql" code={showsSchema} />
          </section>
          <section>
            <h3>S3 — Audio Storage</h3>
            <CodeBlock language="text" code={`Bucket: podcast-processed
  /{show_id}/{episode_id}/mp3_128k.mp3
  /{show_id}/{episode_id}/aac_128k.m4a
  /{show_id}/{episode_id}/opus_48k.ogg`} />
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
            { concern: "Audio file corruption", solution: "Checksum after upload; re-upload from creator" },
            { concern: "CDN failure", solution: "Multi-CDN (CloudFront + Akamai); DNS failover" },
            { concern: "RSS feed stale", solution: "Max TTL 15 min; ETag for conditional requests" },
            { concern: "Ad insertion failure", solution: "Serve episode WITHOUT ads (degrade gracefully)" },
            { concern: "RSS polling storm", solution: "CDN caching + conditional requests + WebSub push" },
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
            <h3>Download Counting (IAB Standard)</h3>
            <p>Podcasts use downloads as primary metric. IAB guidelines: filter bots, deduplicate by (IP + UA) within 24h, filter byte-range metadata requests. Certified IAB-compliant count is revenue basis for ads.</p>
          </section>
          <section>
            <h3>Silence Detection</h3>
            <p>Client-side skip with pre-computed silence map. Adaptive threshold based on noise floor. ~15% duration reduction typical for interview-style podcasts.</p>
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
            <h3>Audio Codec: MP3 vs AAC vs Opus</h3>
            <p><strong>MP3 128k</strong>: Universal, RSS standard. <strong>AAC 128k</strong>: Better quality, native mobile support. <strong>Opus 48k</strong>: Best compression (˜ MP3 128k quality at 37% bitrate), royalty-free. Strategy: store all three, negotiate best format per client.</p>
          </section>
          <section>
            <h3>Server-Side vs Client-Side Ad Insertion</h3>
            <p>SSAI with segmented approach: split episode into segments, generate playlist with ads. Pre-encoded segments ? no real-time processing. CDN-cacheable. Client-side simpler but allows ad blocking.</p>
          </section>
        </div>
      ),
    },
  ],
};

