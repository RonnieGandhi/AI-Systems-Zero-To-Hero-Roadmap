import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, processingPipelineAscii, rssDistributionAscii } from "./ascii";

const capacityRows = [
  { metric: "Total shows", calculation: "Given (assumption documented in value)", value: "5M" },
  { metric: "Total episodes", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "New episodes / day", calculation: "Given (assumption documented in value)", value: "100K" },
  { metric: "Avg episode duration", calculation: "Given (typical workload assumption)", value: "45 minutes" },
  { metric: "Avg episode size", calculation: "Given (typical workload assumption)", value: "50 MB (128 kbps MP3)" },
  { metric: "Upload storage / day", calculation: "100K × 50 MB", value: "5 TB" },
  { metric: "Total storage", calculation: "Given (assumption documented in value)", value: "5 PB" },
  { metric: "Daily active listeners", calculation: "Given (assumption documented in value)", value: "30M" },
  { metric: "Concurrent streams", calculation: "Given (peak load assumption)", value: "5M" },
  { metric: "Stream bandwidth", calculation: "5M × 128 kbps", value: "640 Gbps" },
  { metric: "Downloads / day", calculation: "Given (assumption documented in value)", value: "500M (including RSS aggregators)" },
  { metric: "Download bandwidth", calculation: "500M × 50 MB", value: "25 PB / day" },
];

const faultToleranceRows = [
  { concern: "Audio file corruption", solution: "Checksum verification after upload; re-upload from creator if corrupt" },
  { concern: "CDN failure", solution: "Multi-CDN (CloudFront + Akamai); DNS failover in < 30 seconds" },
  { concern: "RSS feed stale", solution: "Max TTL 15 min; manual cache purge on publish; ETag for conditional requests" },
  { concern: "Playback sync loss", solution: "Client buffers progress locally → retry sync when online" },
  { concern: "Ad insertion failure", solution: "Serve episode WITHOUT ads (degrade gracefully; better than no audio)" },
  { concern: "Processing pipeline failure", solution: "Retry 3× from Kafka; DLQ for persistent failures; alert creator" },
  { concern: "Download counter loss", solution: "Redis AOF + batch flush to ClickHouse every hour; ClickHouse is source of truth" },
];

const uploadEpisodeExample = `POST /api/v1/shows/{show_id}/episodes
{
  "title": "Episode 42: System Design",
  "description": "In this episode...",
  "audio_file_key": "uploads/ep-42-raw.wav",
  "publish_at": "2025-03-14T08:00:00Z",
  "season": 3,
  "episode_number": 42,
  "explicit": false,
  "chapters": [
    {"title": "Introduction", "start": 0},
    {"title": "Main Topic", "start": 180},
    {"title": "Interview", "start": 1200}
  ],
  "ad_breaks": [
    {"position": 0, "type": "pre_roll", "max_duration": 30},
    {"position": 1200, "type": "mid_roll", "max_duration": 60}
  ]
}`;

const streamEpisodeExample = `GET /api/v1/episodes/{episode_id}/stream?format=aac&quality=128k
Response: 302 Redirect
Location: https://cdn.example.com/audio/ep-uuid/aac_128k.m4a

Or with ad insertion:
Location: https://cdn.example.com/dai/ep-uuid/playlist.m3u8`;

const getFeedExample = `GET /api/v1/feed?limit=20&cursor={last}
Response: 200 OK
{
  "episodes": [
    {
      "episode_id": "ep-uuid",
      "show": {"id": "show-uuid", "title": "Tech Talk", "art": "..."},
      "title": "Episode 42: System Design",
      "duration_seconds": 2700,
      "published_at": "2025-03-14T08:00:00Z",
      "progress": {"position": 1847, "percent": 68},
      "stream_url": "https://cdn.example.com/audio/ep-uuid/aac_128k.m4a",
      "download_url": "https://cdn.example.com/audio/ep-uuid/mp3_128k.mp3",
      "file_size_bytes": 32400000
    }
  ]
}`;

const updatePlaybackExample = `POST /api/v1/playback/progress
{
  "episode_id": "ep-uuid",
  "position_seconds": 1847,
  "speed": 1.5,
  "duration_seconds": 2700
}`;

const rssExample = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0">
  <channel>
    <title>My Podcast Show</title>
    <link>https://example.com/shows/my-podcast</link>
    <itunes:author>John Doe</itunes:author>
    <itunes:category text="Technology"/>
    <itunes:image href="https://cdn.example.com/art/show-123.jpg"/>
    
    <item>
      <title>Episode 42: System Design</title>
      <enclosure url="https://cdn.example.com/audio/ep-42.mp3" length="57000000" type="audio/mpeg"/>
      <pubDate>Fri, 14 Mar 2025 08:00:00 GMT</pubDate>
      <itunes:duration>3600</itunes:duration>
      <description>In this episode we discuss...</description>
      <podcast:chapters url="https://cdn.example.com/chapters/ep-42.json"/>
    </item>
  </channel>
</rss>`;

const showsSchema = `CREATE TABLE shows (
    show_id         UUID PRIMARY KEY,
    creator_id      UUID NOT NULL,
    title           VARCHAR(255) NOT NULL,
    description     TEXT,
    category        VARCHAR(50),
    subcategory     VARCHAR(50),
    language        CHAR(5),
    artwork_url     TEXT,
    website_url     TEXT,
    rss_feed_url    TEXT NOT NULL,          -- public feed URL (stable, permanent)
    explicit        BOOLEAN DEFAULT FALSE,
    subscriber_count INT DEFAULT 0,
    total_episodes  INT DEFAULT 0,
    status          ENUM('active', 'paused', 'archived') DEFAULT 'active',
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP,
    INDEX idx_category (category, subscriber_count DESC),
    INDEX idx_creator (creator_id)
);

CREATE TABLE episodes (
    episode_id      UUID PRIMARY KEY,
    show_id         UUID NOT NULL,
    title           VARCHAR(255) NOT NULL,
    description     TEXT,
    show_notes      TEXT,
    season          SMALLINT,
    episode_number  SMALLINT,
    duration_seconds INT,
    audio_url_mp3   TEXT,                  -- CDN URL for MP3
    audio_url_aac   TEXT,                  -- CDN URL for AAC
    audio_url_opus  TEXT,                  -- CDN URL for Opus
    original_s3_key TEXT,
    file_size_bytes INT,
    chapters        JSONB,
    ad_breaks       JSONB,
    transcript_url  TEXT,
    waveform_url    TEXT,
    explicit        BOOLEAN DEFAULT FALSE,
    status          ENUM('draft','processing','scheduled','published','archived'),
    published_at    TIMESTAMPTZ,
    created_at      TIMESTAMP,
    INDEX idx_show (show_id, published_at DESC),
    INDEX idx_published (status, published_at DESC)
);

CREATE TABLE subscriptions (
    user_id         UUID NOT NULL,
    show_id         UUID NOT NULL,
    subscribed_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    notifications   BOOLEAN DEFAULT TRUE,
    PRIMARY KEY (user_id, show_id),
    INDEX idx_show (show_id)               -- "who subscribes to this show"
);`;

const clickhouseSchema = `CREATE TABLE episode_plays (
    episode_id      UUID,
    show_id         UUID,
    user_id         UUID,
    event_type      Enum8('play'=0,'pause'=1,'seek'=2,'complete'=3,'download'=4),
    position_seconds UInt32,
    duration_seconds UInt32,
    speed           Float32,
    platform        Enum8('ios'=0,'android'=1,'web'=2,'rss'=3),
    country         FixedString(2),
    city            String,
    event_date      Date MATERIALIZED toDate(timestamp),
    timestamp       DateTime
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(timestamp)
ORDER BY (show_id, episode_id, timestamp);`;



const kafkaEventDesign = `Topic: podcast_delivery_platform-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "podcast_delivery_platform-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: podcast_delivery_platform-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Podcast Delivery Platform: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "64-podcast-delivery-platform",
  category: "media-streaming",
  difficulty: "medium",
  companies: ["Spotify","Apple","Google"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["16-cdn-and-edge-delivery","17-message-queues-fundamentals","12-caching-patterns-and-invalidation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "64-podcast-delivery-platform",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design Podcast Delivery Platform.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: RSS ingestion, Audio processing, CDN distribution?",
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
      "RSS ingestion",
      "Audio processing",
      "CDN distribution",
      "Subscription management",
      "Download tracking",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Recommendation / home feed ranking (#48, #65)",
      "Live chat and comments (#36)",
      "DRM license server internals"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for podcast delivery platform in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design RSS ingestion?",
      "answer": "RSS ingestion: When designing rss ingestion in podcast delivery platform, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare rss ingestion to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design audio processing?",
      "answer": "audio processing: When designing audio processing in podcast delivery platform, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare audio processing to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design CDN distribution?",
      "answer": "CDN distribution: When designing cdn distribution in podcast delivery platform, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare cdn distribution to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design subscription management?",
      "answer": "subscription management: When designing subscription management in podcast delivery platform, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare subscription management to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design download tracking?",
      "answer": "download tracking: When designing download tracking in podcast delivery platform, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare download tracking to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Location update ingestion — write QPS to geo-index exceeds single-cell capacity; matching latency degrades. Fix: partition by H3 cell, batch location pings, scale matching service independently from ingestion.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core podcast delivery platform flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Podcast Delivery Platform",
  order: 64,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Upload podcasts</strong>: Creators upload audio episodes with metadata (title, description, show notes, chapters)</li>
          <li><strong>Streaming playback</strong>: Stream episodes with seeking, speed control (0.5×–3×), skip silence</li>
          <li><strong>Downloading</strong>: Offline download for listening without internet</li>
          <li><strong>RSS feed</strong>: Generate and serve RSS/Atom feeds for distribution to Apple Podcasts, Spotify, etc.</li>
          <li><strong>Show management</strong>: Create shows (series), manage episodes, schedule future releases</li>
          <li><strong>Discovery</strong>: Browse by category, charts (top podcasts), search, recommendations</li>
          <li><strong>Subscriptions</strong>: Users subscribe to shows; new episodes appear in their feed</li>
          <li><strong>Playback state</strong>: Sync playback position across devices (resume where you left off)</li>
          <li><strong>Analytics</strong>: Download counts, listener demographics, retention graphs per episode</li>
          <li><strong>Monetization</strong>: Dynamic ad insertion (pre-roll, mid-roll, post-roll), premium subscriptions</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Playback Start</strong>: Audio begins playing within 2 seconds globally</li>
          <li><strong>Availability</strong>: 99.99%: listeners can always play episodes</li>
          <li><strong>Durability</strong>: Audio files never lost</li>
          <li><strong>Scalability</strong>: 5M+ podcast shows, 100M+ episodes, 100M+ active listeners/month</li>
          <li><strong>Global</strong>: Low-latency playback worldwide via CDN</li>
          <li><strong>Bandwidth Efficiency</strong>: Adaptive bitrate; compressed audio formats (Opus, AAC)</li>
          <li><strong>Analytics Accuracy</strong>: Download/listen counts accurate within ±1%</li>
          <li><strong>RSS Compliance</strong>: Valid RSS 2.0 with iTunes podcast extensions</li>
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
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />
          <p>The system leverages <strong>CloudFront CDN</strong> for high-availability RSS feed delivery and globally cached audio, utilizing <strong>PostgreSQL</strong> for primary transactional tables, <strong>Redis</strong> for volatile playback tracking and caching, and <strong>S3</strong> for processing files and artwork assets.</p>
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
            <h3>1. Audio Processing Pipeline</h3>
            <p>Creators upload raw audio (WAV, FLAC, MP3). The pipeline normalizes, trims, transcodes, generates waveforms, chapters, and optional transcripts.</p>
            <AsciiDiagram diagram={processingPipelineAscii} />
            <CodeBlock language="text" code={`Step 1: Validate + Probe (FFprobe: extract duration, format, code, reject if >12 hrs or >2GB)
Step 2: Normalize Audio
  - Normalize loudness: target -16 LUFS (loudness standard for podcasts)
    ffmpeg -i input.wav -af "loudnorm=I=-16:TP=-1.5:LRA=11" normalized.wav
  - Silence trimming: remove > 3 seconds of silence at start/end
Step 3: Transcode to Multiple Formats/Bitrates
  - MP3 128 kbps: Universal compatibility (RSS feed reference)
  - AAC 128 kbps: iOS/Android native high quality
  - Opus 48 kbps: Incredible compression for modern clients (50% smaller than MP3!)
Step 4: Chapter Markers (Embed in ID3/M4A tags: { title, start_time, end_time })
Step 5: Generate Waveform (RMS amplitude per 100ms for custom seekbars, ~50KB JSON)
Step 6: Speech-to-Text Transcription (Whisper API, cost-optimized: only run for shows with >100 subs)`} />
          </section>

          <section>
            <h3>2. RSS Feed Service: The Core Distribution Mechanism</h3>
            <p>Podcasts are distributed via RSS. Every external aggregator (Spotify, Apple, Overcast) polls RSS feeds constantly.</p>
            <AsciiDiagram diagram={rssDistributionAscii} />
            <CodeBlock language="text" code={`Feed serving at scale:
  5M shows × polled every 15-30 minutes by 10+ aggregators = ~30M feed requests/hour
  
Strategy:
  1. Pre-generate RSS XML for each show → store in S3
  2. Serve via CDN with 15-minute TTL
  3. On new episode publish: regenerate feed XML → invalidate CDN cache
  4. Conditional requests: ETag/If-Modified-Since → 304 Not Modified (saves 90% bandwidth)
  
Stable RSS URL format: https://feeds.example.com/shows/{show_id}/rss`} />
          </section>

          <section>
            <h3>3. Playback Sync: Resume Across Devices</h3>
            <p>Syncs playback position dynamically, allowing a seamless transition from phone commute to desktop browser.</p>
            <CodeBlock language="text" code={`Sync mechanism:
  Client reports position every 30 seconds:
    POST /api/v1/playback/progress  { episode_id, position_seconds, speed }
  On opening:
    GET /api/v1/playback/progress/{episode_id}  → resumes from stored point

Storage: Redis
  Key: playback:{user_id}:{episode_id}
  Value: Hash { position, speed, duration, updated_at }
  TTL: 90 days (auto-cleanup old progress)

Scale: 30M DAU × update every 30 sec = ~100K writes/sec (easily handled by 10 Redis Cluster shards)`} />
          </section>

          <section>
            <h3>4. Dynamic Ad Insertion (DAI): The Revenue Engine</h3>
            <p>Rather than "baked-in" static ads, Server-Side Ad Insertion (SSAI) stitches targeted ads into streams at request time.</p>
            <CodeBlock language="text" code={`SSAI Splicing Flow:
  1. Creator marks ad breaks: { "breaks": [{"position": 0, "type": "pre-roll"}, {"position": 1200, "type": "mid-roll"}] }
  2. On request, Ad Decision Service evaluates demographics, frequency caps, and targets ads.
  3. Audio Stitching Service:
     - Splicing HLS segments dynamically on edge.
     - Segmented playlist: [segment_pre, ad_1, segment_mid, ad_2]
     - Allows pre-encoded segments cached on CDN separately. No real-time heavy CPU re-encoding.

Ad Impression Tracking:
  Client fires event when passing ad bounds: { ad_id, event: "impression|start|50%|complete" } → Kafka → ClickHouse`} />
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
            <h3>Upload Episode</h3>
            <CodeBlock language="http" code={uploadEpisodeExample} />
          </section>
          <section>
            <h3>Stream Episode</h3>
            <CodeBlock language="http" code={streamEpisodeExample} />
          </section>
          <section>
            <h3>Get User's Subscription Feed</h3>
            <CodeBlock language="http" code={getFeedExample} />
          </section>
          <section>
            <h3>Update Playback Progress</h3>
            <CodeBlock language="http" code={updatePlaybackExample} />
          </section>
          <section>
            <h3>Get RSS XML (Aggregator facing)</h3>
            <CodeBlock language="xml" code={rssExample} />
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
            <h3>PostgreSQL: Core Relational Data</h3>
            <CodeBlock language="sql" code={showsSchema} />
          </section>

          <section>
            <h3>Redis Key Schemas</h3>
            <CodeBlock language="text" code={`# Playback progress
playback:{user_id}:{episode_id}  → Hash { position, speed, updated_at } (TTL: 90 days)

# User's episode queue
queue:{user_id}  → List of episode_ids (ordered)

# RSS feed cache
rss:{show_id}  → String (RSS XML blob) (TTL: 15 minutes)

# Podcast charts (Sorted Sets)
charts:top:{category}    → Sorted Set { show_id: score }
charts:trending          → Sorted Set { show_id: growth_score }

# Episode download counter (incremented in Redis, flushed daily to ClickHouse)
downloads:{episode_id}:{date}  → INT (INCR) (TTL: 2 days)`} />
          </section>

          <section>
            <h3>S3 Storage Layout</h3>
            <CodeBlock language="text" code={`Bucket: podcast-originals (cross-region replicated, permanent)
  /{show_id}/{episode_id}/original.wav

Bucket: podcast-processed (CDN-served)
  /{show_id}/{episode_id}/mp3_128k.mp3
  /{show_id}/{episode_id}/aac_128k.m4a
  /{show_id}/{episode_id}/opus_48k.ogg
  /{show_id}/{episode_id}/waveform.json
  /{show_id}/{episode_id}/transcript.json

Bucket: podcast-artwork
  /{show_id}/artwork_3000x3000.jpg
  /{show_id}/artwork_600x600.jpg`} />
          </section>

          <section>
            <h3>Kafka Message Bus Topics</h3>
            <CodeBlock language="text" code={`Topic: episode-published     (triggers RSS regeneration + push notifications)
Topic: playback-events       (play, seek, complete — feeds ClickHouse analytics)
Topic: download-events       (download started — used for IAB compliance filters)
Topic: ad-events             (ad impressions — monetization statistics)`} />
          </section>

          <section>
            <h3>ClickHouse: Analytics DB</h3>
            <CodeBlock language="sql" code={clickhouseSchema} />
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
          <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />

          <section>
            <h3>Specific: RSS Polling Storm (Thundering Herd)</h3>
            <p>Aggregators sync feeds simultaneously on the hour, triggering a massive thundering herd request spike of 55K req/sec.</p>
            <ul>
              <li><strong>CDN Edge Caching</strong>: Feeds are cached globally on CDN edges with a 15-minute TTL. Only 5% of requests hit the origin.</li>
              <li><strong>Conditional Requests</strong>: Aggregators support ETag and If-None-Match headers. 90% of requests return <code>304 Not Modified</code>, saving massive bandwidth.</li>
              <li><strong>WebSub PubSubHubbub Push</strong>: Pushes new episode announcements to aggregators in real-time webhook endpoints instead of regular polling, eliminating 99% of requests.</li>
            </ul>
          </section>

          <section>
            <h3>Specific: Download Counting Accuracy (IAB Standard)</h3>
            <p>Advertisers pay per 1000 downloads (CPM), making overcounting (fraud) or undercounting (lost revenue) highly sensitive issues.</p>
            <CodeBlock language="text" code={`IAB Podcast Measurement Guidelines:
  1. Deduplication: In Flink stream, generate key = SHA256(ip + user_agent + episode_id).
     Window of 24 hours. Ignore matches within this window.
  2. Bot filtering: Filter out automated crawlers matching the IAB bot list.
  3. Byte-range filtering:
     - Ignore byte 0-1000 requests (metadata fetching only).
     - Ignore downloads where total bytes served < 50% of episode size.`} />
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
              <li>Lead with delivery model: RSS feeds for aggregator compatibility plus direct streaming for native apps — two paths, one origin.</li>
              <li>Explain CDN edge caching with 15-minute TTL and ETag/If-None-Match so 90% of aggregator polls return 304 without hitting origin.</li>
              <li>Cover WebSub push to eliminate the hourly RSS polling thundering herd that spikes origin to 55K req/sec.</li>
              <li>Walk through multi-codec storage: MP3 in RSS for universal support, Opus/AAC for in-app playback to save 50% bandwidth.</li>
              <li>Describe IAB-compliant download counting: dedup window, bot filtering, and byte-range thresholds in a Flink stream.</li>
              <li>Mention silence-skip as client-side precomputed bounds JSON — avoids re-encoding and preserves chapter markers.</li>
              <li>Common pitfall: counting every byte-range request as a download — metadata fetches inflate CPM numbers and anger advertisers.</li>
            </ul>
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
            <h3>1. Audio Codec Choice: MP3 vs AAC vs Opus</h3>
            <ul>
              <li><strong>MP3 128k</strong>: Universal compatibility across older car players and web platforms. Mandatory for RSS enclosure feeds. Poorer compression than modern codecs.</li>
              <li><strong>AAC 128k</strong>: Native support on modern mobile platforms, 30% more efficient than MP3.</li>
              <li><strong>Opus 48k</strong>: Industry-leading speech compression. 48kbps Opus equals the quality of 128kbps MP3 while saving 50%+ on CDN bandwidth costs. Not yet accepted by RSS aggregators.</li>
            </ul>
            <p><strong>Strategy</strong>: Store all three. Reference MP3 inside the public RSS XML. In native mobile players, negotiate standard player support: Opus → AAC → MP3 fallback.</p>
          </section>

          <section>
            <h3>2. Silence Detection and Skip</h3>
            <p>Automatically skipping silent gaps to keep podcasts fast and engaging.</p>
            <CodeBlock language="text" code={`Detection: Analyze RMS amplitude in 50ms windows. If RMS < threshold for > 500ms, mark as silence.
Adaptive threshold: Measure noise floor from first 2 seconds. Set threshold = noise_floor + 6 dB.

1. Client-Side Skip (Chosen):
   - Precompute silence bounds JSON: [(start1, end1), (start2, end2)].
   - Client player seeks past bounds.
   - Extremely flexible, zero extra storage or re-encoding costs.

2. Server-Side Skip:
   - Trim silences and save a condensed MP3.
   - Saves CDN bandwidth, but breaks chapter markers and dynamic ad boundaries.`} />
          </section>

          <section>
            <h3>3. Podcast Discovery: Charts and Recommendations</h3>
            <CodeBlock language="text" code={`Charts Ranking Formula:
  score = w1 × new_subscribers_7d + w2 × downloads_7d + w3 × listener_retention + w4 × growth_velocity

  - High velocity weighting allows rising trending podcasts to break into charts.
  - Computed daily via Spark and cached in Redis Sorted Sets: charts:top:{category}.

Recommendations:
  - Collaborative Filtering: User-show subscription matrices factored for matching shows.
  - Content-based: Generate semantic embeddings from title, description, and STT transcripts.
  - Serve recommendations via cosine similarity rankings, cached in Redis.`} />
          </section>
        </div>
      ),
    },
  ],
};
