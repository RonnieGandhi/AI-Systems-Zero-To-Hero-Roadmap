import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula, FormulaList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, processingPipelineAscii, rssDistributionAscii } from "./ascii";

const capacityRows = [
  { metric: "Total shows", calculation: "Given (assumption documented in value)", value: "5M" },
  { metric: "Total episodes", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "New episodes / day", calculation: "Given (assumption documented in value)", value: "100K" },
  { metric: "Avg episode duration", calculation: "Given (typical workload assumption)", value: "45 minutes" },
  { metric: "Avg episode size", calculation: "Given (typical workload assumption)", value: "50 MB (128 kbps MP3)" },
  { metric: "Upload storage / day", calculation: "100K x 50 MB", value: "5 TB" },
  { metric: "Total storage", calculation: "Given (assumption documented in value)", value: "5 PB" },
  { metric: "Daily active listeners", calculation: "Given (assumption documented in value)", value: "30M" },
  { metric: "Concurrent streams", calculation: "Given (peak load assumption)", value: "5M" },
  { metric: "Stream bandwidth", calculation: "5M x 128 kbps", value: "640 Gbps" },
  { metric: "Downloads / day", calculation: "Given (assumption documented in value)", value: "500M (including RSS aggregators)" },
  { metric: "Download bandwidth", calculation: "500M x 50 MB", value: "25 PB / day" },
];

const faultToleranceRows = [
  { concern: "Audio file corruption", solution: "Checksum verification after upload, with a re-upload from the creator if the file is corrupt" },
  { concern: "CDN failure", solution: "Multi-CDN (CloudFront + Akamai) with DNS failover in < 30 seconds" },
  { concern: "RSS feed stale", solution: "Max TTL 15 min, a manual cache purge on publish and ETag for conditional requests" },
  { concern: "Playback sync loss", solution: "Client buffers progress locally, then retries sync when online" },
  { concern: "Ad insertion failure", solution: "Serve episode without ads (degrade gracefully, which is better than no audio)" },
  { concern: "Processing pipeline failure", solution: "Retry 3 times from Kafka, then route persistent failures to the DLQ and alert the creator" },
  { concern: "Download counter loss", solution: "Redis AOF plus batch flush to ClickHouse every hour, with ClickHouse as the source of truth" },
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

const kafkaEventDesign = `topic: episode-uploaded
  partitions: 64
  partition_key: show_id  # serialize processing per podcast show
  retention: 7 days
  replication.factor: 3
  min.insync.replicas: 2

producer: Creator Service on S3 upload complete
  event: "{ episode_id, show_id, s3_key, format, chapters[] }"

consumer_groups:
  transcode-pipeline: normalize (-16 LUFS), transcode to MP3, AAC, and Opus, and generate waveform JSON
  rss-regenerator: rebuild RSS XML, purge CDN cache, and ping aggregator webhooks
  subscriber-notifier: push new episode notifications to subscribed listeners
  stt-pipeline: Whisper transcription and Elasticsearch full-text indexing

related_topics:
  playback-events: play, seek, complete for ClickHouse analytics and IAB metrics
  ad-events: impression, 50%, complete for monetization reporting
  download-events: compliance filters in dynamic ad insertion

sync_path: upload ACK and episode status set to processing, with asynchronous publishing
dlq: episode-uploaded-dlq after 3 retries`;

export const content: ProblemContent = {
  slug: "64-podcast-delivery-platform",
  quickCard: {
    kind: "hld",
    archetype: "One catalog, two delivery paths, app streaming and RSS syndication. Aggregators pulling full files dominate bandwidth, so cacheable feeds and pre-transcoded audio win.",
    decisions: [
      { choice: "Transcode every episode to MP3, AAC and Opus", why: "MP3 128k stays in the public RSS enclosure for compatibility. Opus 48k cuts CDN egress over 50% but not all aggregators play it." },
      { choice: "RSS XML pre-generated to S3 and served by the CDN", why: "A new publish regenerates the feed and purges the cache. Max TTL is 15 minutes, behind a stable feed URL per show." },
      { choice: "Kafka `episode-uploaded` keyed by `show_id`", why: "Upload ACKs with status processing. Separate consumers transcode, rebuild RSS, notify subscribers and run Whisper transcription." },
      { choice: "Playback progress in Redis every 30 seconds", why: "Key `playback:{user_id}:{episode_id}` with a 90-day TTL gives one-tap resume. Offline clients buffer progress and sync later." },
      { choice: "Dynamic ads by stitching HLS segments", why: "Pre-encoded ad and content segments cache on the CDN separately, so no heavy real-time re-encoding is needed." },
    ],
    numbers: [
      { label: "downloads per day including aggregators", value: "500M" },
      { label: "download bandwidth", value: "25 PB / day" },
      { label: "concurrent streams", value: "5M" },
      { label: "bandwidth for those streams", value: "640 Gbps" },
    ],
    failures: [
      { what: "Aggregators poll all at once on the hour", fix: "The 15-minute CDN TTL leaves 5% at origin and ETag 304s save 90% of bandwidth. WebSub push removes about 99% of polls." },
      { what: "Download counts inflated by metadata probes", fix: "Dedup on SHA256 of ip, user agent and episode in a 24-hour Flink window, filter IAB bots and ignore downloads under 50% of the file." },
      { what: "Ad stitching fails at request time", fix: "Serve the episode ad-free. Degrading gracefully beats losing audio playback." },
    ],
    followUps: [
      "How do signed offline download URLs differ from open RSS enclosures?",
      "How do you add silence skipping without re-encoding or breaking chapters and ad breaks?",
      "How would you tier a 5 PB catalog, and which files must never be lost?",
    ],
  },
  category: "media-streaming",
  difficulty: "medium",
  companies: ["Spotify", "Apple", "Google"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["16-cdn-and-edge-delivery", "17-message-queues-fundamentals", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "64-podcast-delivery-platform",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Upload, transcode MP3/AAC/Opus, CDN plus RSS enclosure URL. Playback progress in DB.",
      "arch50": "Add dynamic ad insertion (DAI) HLS, offline download URLs, 500M downloads/day CDN math.",
      "arch75": "Staff: 5 PB catalog, 640 Gbps concurrent streams, RSS aggregator traffic, multi-CDN 25 PB/day download."
    },
    "preamble": {
      "prompt": "Design a podcast platform like Spotify/Apple Podcasts: creators upload episodes, listeners stream or download, RSS feeds syndicate to aggregators, with subscriptions and playback sync.",
      "clarifyingQuestions": [
        { "question": "Stream vs download ratio?", "why": "500M downloads/day x 50 MB = 25 PB/day CDN, which dominates total cost." },
        { "question": "RSS compatibility required?", "why": "Public rss_feed_url must stay stable, and enclosure URLs point to the CDN." },
        { "question": "Dynamic ad insertion?", "why": "DAI adds a per-user m3u8 manifest, which is separate from the static MP3." },
        { "question": "Offline listening?", "why": "Signed download URLs with expiry vs open RSS enclosures." }
      ],
      "inScope": ["Episode upload + processing", "Multi-format transcode", "CDN streaming/download", "RSS feeds", "Subscriptions + home feed", "Playback progress sync"],
      "outOfScope": ["Music catalog licensing", "Podcast discovery machine learning", "Live podcast streaming"],
      "assumptions": ["30M DAU, 5M concurrent streams, 100K new episodes/day, 5 PB total catalog"]
    },
    "probes": [
      { "question": "Episode processing pipeline?", "answer": "Upload raw WAV/MP3 to S3, publish to Kafka episode-uploaded, transcode into MP3 128k, AAC, and Opus, and generate waveform and chapters JSON. Update episode status to published in the database, purge CDN cache, and notify RSS subscribers via webhooks. This asynchronous flow allows creators to immediately see a processing state.", "level": "senior" },
      { "question": "Why 25 PB/day download bandwidth?", "answer": "500M downloads x 50 MB equals 25 PB/day, primarily driven by Apple Podcasts and Google aggregators pulling full audio files. CDN caching and HTTP byte-range requests mitigate repeated egress, while RSS ETag and If-None-Match headers prevent re-downloading unchanged feeds. By comparison, live streaming for 5M concurrent listeners at 128 kbps requires 640 Gbps, which is significantly smaller than download syndication.", "level": "senior" },
      { "question": "RSS feed design?", "answer": "Maintain a stable rss_feed_url per show where items reference CDN enclosure URLs with length and MIME type. Set a 15-minute maximum TTL on the feed XML and purge on new episode publication. Include podcast:chapters and itunes:duration metadata tags. Because aggregators poll aggressively, feeds are heavily read-skewed rather than compute-bound.", "level": "senior" },
      { "question": "Playback progress sync?", "answer": "POST /playback/progress runs every 30 seconds from the client to upsert the user episode progress record. The home feed joins this table to provide one-tap resume. When listening offline, clients buffer progress locally and synchronize upon reconnecting, resolving timestamp conflicts with a last-write-wins policy.", "level": "staff" },
      { "question": "Dynamic ad insertion?", "answer": "Ad breaks defined in episode metadata allow the DAI service to dynamically stitch targeted ads into HLS playlists per user segment. In failure scenarios, the service gracefully falls back to serving an ad-free stream rather than failing audio playback. This path remains separated from static MP3 downloads on the CDN.", "level": "staff" },
      { "question": "5 PB catalog storage tiers?", "answer": "Recent high-traffic episodes reside in S3 Standard, while episodes older than one year transition to Glacier Instant Retrieval. All transcoded renditions can be regenerated from pristine master recordings preserved with 11 nines of durability, honoring creator contracts.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Single CDN and PostgreSQL", "description": "Upload, transcode MP3, RSS XML generated on read.", "components": ["S3", "PostgreSQL", "CDN"], "trigger": "RSS polls melt the DB at 100K episodes/day" },
      { "phase": "Phase 2: Async pipeline and cached RSS", "description": "Kafka processing, Redis RSS cache, multi-format audio.", "components": ["Kafka", "Redis RSS", "AAC/Opus"], "trigger": "5M concurrent streams" },
      { "phase": "Phase 3: DAI and multi-CDN", "description": "Dynamic ads, multi-CDN failover, offline signed downloads, ClickHouse analytics.", "components": ["DAI service", "Multi-CDN", "ClickHouse plays"], "trigger": "25 PB/day download bill" }
    ],
    "operational": {
      "slos": [
        { "metric": "Stream start", "target": "< 2 s", "rationale": "302 to CDN" },
        { "metric": "Episode publish processing", "target": "< 10 min", "rationale": "Scheduled publish window" },
        { "metric": "RSS availability", "target": "99.99%", "rationale": "Aggregator poll failures drop rankings" }
      ],
      "incidents": [
        { "scenario": "CDN failure", "detection": "502 on stream", "mitigation": "DNS failover second CDN < 30s" },
        { "scenario": "Stale RSS after publish", "detection": "Aggregators miss episode", "mitigation": "Purge the feed cache and ping hubs" },
        { "scenario": "DAI failure", "detection": "Ad stitch errors", "mitigation": "Serve ad-free stream" }
      ],
      "costDrivers": ["CDN download 25 PB/day", "Stream 640 Gbps", "S3 5 PB + 5 TB/day new"],
      "multiRegion": "The CDN is global and the origin is regional. RSS and metadata are replicated."
    }
  },
  title: "Design a Podcast Delivery Platform",
  order: 64,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming RSS syndication scope with your interviewer. External aggregators poll your public feeds, so stable enclosure URLs and full-file download bandwidth dominate infrastructure cost. Audio delivery integrates closely with the <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link> and the <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link> architecture.</p>
          <ul>
            <li><strong>Upload podcasts</strong>: Creators upload audio episodes with metadata (title, description, show notes, chapters)</li>
            <li><strong>Streaming playback</strong>: Stream episodes with seeking, speed control (0.5x to 3x), skip silence</li>
            <li><strong>Downloading</strong>: Offline download for listening without internet</li>
            <li><strong>RSS feed</strong>: Generate and serve RSS/Atom feeds for distribution to Apple Podcasts, Spotify, etc.</li>
            <li><strong>Show management</strong>: Create shows (series), manage episodes, schedule future releases</li>
            <li><strong>Discovery</strong>: Browse by category, charts (top podcasts), search, recommendations</li>
            <li><strong>Subscriptions</strong>: Users subscribe to shows, and new episodes appear in their feed</li>
            <li><strong>Playback state</strong>: Sync playback position across devices (resume where you left off)</li>
            <li><strong>Analytics</strong>: Download counts, listener demographics, retention graphs per episode</li>
            <li><strong>Monetization</strong>: Dynamic ad insertion (pre-roll, mid-roll, post-roll), premium subscriptions</li>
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
          <p>Starting audio playback in under 2 seconds globally is the primary non-functional target, necessitating CDN-cached audio files and pre-transcoded bitrates. Strict RSS specification compliance is equally critical because a single malformed feed XML breaks distribution across Apple Podcasts, Spotify, and external podcast apps simultaneously.</p>
          <ul>
            <li><strong>Playback Start</strong>: Audio begins playing within 2 seconds globally</li>
            <li><strong>Availability</strong>: 99.99%: listeners can always play episodes</li>
            <li><strong>Durability</strong>: Audio files never lost</li>
            <li><strong>Scalability</strong>: 5M+ podcast shows, 100M+ episodes, 100M+ active listeners/month</li>
            <li><strong>Global</strong>: Low-latency playback worldwide via CDN</li>
            <li><strong>Bandwidth Efficiency</strong>: Adaptive bitrate and compressed audio formats (Opus, AAC)</li>
            <li><strong>Analytics Accuracy</strong>: Download/listen counts accurate within ±1%</li>
            <li><strong>RSS Compliance</strong>: Valid RSS 2.0 with iTunes podcast extensions</li>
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
          <p>RSS feed polling by aggregators creates a massive read spike independent of active listener counts: 5M shows polled by 10 platforms every 15 minutes generates tens of millions of feed requests per hour. Factor this polling load into CDN and cache sizing alongside audio egress.</p>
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
            <p className="text-sm text-muted">In the room: emphasize that RSS download syndication (25 PB/day) dominates streaming bandwidth because aggregators pull full files rather than incremental byte-range streams.</p>
          </div>

          <p>Structure the architecture around three consumers of the episode catalog: the native mobile app for streaming and playback state synchronization, RSS aggregators that continuously poll feeds, and the analytics pipeline tracking listen events. Upload and transcoding run asynchronously, ensuring nothing blocks the creator&apos;s publish response.</p>
          <p>
            Creators upload episodes that pass through an asynchronous audio pipeline, while listeners stream from edge CDNs and RSS syndicators fetch from the published episode catalog.
          </p>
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
            <p>We start with the audio processing pipeline because every downstream surface, including RSS syndication, native app playback, and dynamic ad insertion, depends on normalized, multi-bitrate files landing in object storage.</p>
            <p>Creators upload raw audio (WAV, FLAC, MP3). The pipeline normalizes loudness to industry standards, trims silence, transcodes into multiple formats and bitrates, and generates waveforms, chapters, and optional transcripts before anything is published.</p>
            <AsciiDiagram diagram={processingPipelineAscii} />
            <FlowList items={[
              { title: "Step 1: Validate + Probe", children: "FFprobe: extract duration, format, code, reject if >12 hrs or >2GB." },
              { title: "Step 2: Normalize Audio", children: "Normalize loudness to target -16 LUFS (loudness standard for podcasts), and remove > 3 seconds of silence at start/end." },
              { title: "Step 3: Transcode to Multiple Formats/Bitrates", children: "MP3 128 kbps provides universal compatibility as the RSS feed reference. AAC 128 kbps provides iOS/Android native high quality. Opus 48 kbps provides incredible compression for modern clients (50% smaller than MP3!)." },
              { title: "Step 4: Chapter Markers", children: <>Embed in ID3/M4A tags: <code>{"{ title, start_time, end_time }"}</code>.</> },
              { title: "Step 5: Generate Waveform", children: "RMS amplitude per 100ms for custom seekbars, ~50KB JSON." },
              { title: "Step 6: Speech-to-Text Transcription", children: "Whisper API, cost-optimized: only run for shows with >100 subs." },
            ]} />
            <CodeBlock language="bash" code={`ffmpeg -i input.wav -af "loudnorm=I=-16:TP=-1.5:LRA=11" normalized.wav`} />
          </section>

          <section>
            <h3>2. RSS Feed Service: The Core Distribution Mechanism</h3>
            <p>Podcasts are distributed via RSS. Every external aggregator (Spotify, Apple, Overcast) polls RSS feeds constantly.</p>
            <AsciiDiagram diagram={rssDistributionAscii} />
            <h4>Feed serving at scale</h4>
            <Formula>{String.raw`5\mathrm{M\ shows} \times \text{polled every }15\text{--}30\ \mathrm{minutes} \times 10+\ \mathrm{aggregators} \approx 30\mathrm{M\ feed\ requests/hour}`}</Formula>
            <h4>Strategy</h4>
            <FlowList items={[
              { title: "Pre-generate", children: "Pre-generate RSS XML for each show and store it in S3." },
              { title: "Cache", children: "Serve via CDN with 15-minute TTL." },
              { title: "Invalidate on publish", children: "When a new episode is published, regenerate the feed XML and invalidate the CDN cache." },
              { title: "Answer conditionally", children: "Answer conditional ETag/If-Modified-Since requests with 304 Not Modified (saves 90% bandwidth)." },
            ]} />
            <p>Stable RSS URL format: <code>https://feeds.example.com/shows/{"{show_id}"}/rss</code></p>
          </section>

          <section>
            <h3>3. Playback Sync: Resume Across Devices</h3>
            <p>Syncs playback position dynamically, allowing a seamless transition from phone commute to desktop browser.</p>
            <p>Client reports position every 30 seconds:</p>
            <CodeBlock language="http" code={`POST /api/v1/playback/progress  { episode_id, position_seconds, speed }`} />
            <p>On opening:</p>
            <CodeBlock language="http" code={`GET /api/v1/playback/progress/{episode_id}  → resumes from stored point`} />
            <h4>Storage: Redis</h4>
            <ul>
              <li><strong>Key</strong>: <code>playback:{"{user_id}"}:{"{episode_id}"}</code></li>
              <li><strong>Value</strong>: <code>Hash {"{ position, speed, duration, updated_at }"}</code></li>
              <li><strong>TTL</strong>: 90 days (auto-cleanup old progress)</li>
            </ul>
            <FormulaList items={[
              { label: "Scale: easily handled by 10 Redis Cluster shards", formula: String.raw`30\mathrm{M\ DAU} \times \text{update every }30\ \mathrm{sec} \approx 100\mathrm{K\ writes/sec}` },
            ]} />
          </section>

          <section>
            <h3>4. Dynamic Ad Insertion (DAI): The Revenue Engine</h3>
            <p>Rather than relying on static baked-in ads, Server-Side Ad Insertion (SSAI) stitches targeted commercial spots into audio streams dynamically at request time.</p>
            <FlowList items={[
              { title: "Creator marks ad breaks", children: <code>{`{ "breaks": [{"position": 0, "type": "pre-roll"}, {"position": 1200, "type": "mid-roll"}] }`}</code> },
              { title: "Select ads", children: "On request, Ad Decision Service evaluates demographics, frequency caps, and targets ads." },
              { title: "Splice on the edge", children: "Audio Stitching Service splices HLS segments dynamically on edge." },
              { title: "Build the playlist", children: <code>[segment_pre, ad_1, segment_mid, ad_2]</code> },
              { title: "Cache segments", children: "Allows pre-encoded segments cached on CDN separately. No real-time heavy CPU re-encoding." },
            ]} />
            <h4>Ad Impression Tracking</h4>
            <p>Client fires event when passing ad bounds:</p>
            <CodeBlock language="json" code={`{ ad_id, event: "impression|start|50%|complete" }`} />
            <p>Kafka sends events to ClickHouse.</p>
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
            <h3>Upload Episode</h3>
            <CodeBlock language="http" code={uploadEpisodeExample} />
          </section>
          <section>
            <h3>Stream Episode</h3>
            <CodeBlock language="http" code={streamEpisodeExample} />
          </section>
          <section>
            <h3>Get User&apos;s Subscription Feed</h3>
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
            <ContentTable
              headers={["Purpose", "Key", "Type and value", "TTL"]}
              rows={[
                { Purpose: "Playback progress", Key: "playback:{user_id}:{episode_id}", "Type and value": "Hash { position, speed, updated_at }", TTL: "90 days" },
                { Purpose: "User's episode queue", Key: "queue:{user_id}", "Type and value": "List of episode_ids (ordered)", TTL: "—" },
                { Purpose: "RSS feed cache", Key: "rss:{show_id}", "Type and value": "String (RSS XML blob)", TTL: "15 minutes" },
                { Purpose: "Podcast charts", Key: "charts:top:{category}", "Type and value": "Sorted Set { show_id: score }", TTL: "—" },
                { Purpose: "Podcast charts", Key: "charts:trending", "Type and value": "Sorted Set { show_id: growth_score }", TTL: "—" },
                { Purpose: "Episode download counter (incremented in Redis, flushed daily to ClickHouse)", Key: "downloads:{episode_id}:{date}", "Type and value": "INT (INCR)", TTL: "2 days" },
              ]}
            />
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
            <ContentTable
              headers={["Topic", "Purpose"]}
              rows={[
                { Topic: "episode-published", Purpose: "Triggers RSS regeneration and push notifications" },
                { Topic: "playback-events", Purpose: "Play, seek, complete events feeding ClickHouse analytics" },
                { Topic: "download-events", Purpose: "Download started events used for IAB compliance filters" },
                { Topic: "ad-events", Purpose: "Ad impressions feeding monetization statistics" },
              ]}
            />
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
            <FlowList items={[
              { title: "Deduplication", children: <>In Flink stream, generate <code>key = SHA256(ip + user_agent + episode_id)</code>. Window of 24 hours. Ignore matches within this window.</> },
              { title: "Bot filtering", children: "Filter out automated crawlers matching the IAB bot list." },
              { title: "Ignore metadata probes", children: "Byte-range filtering ignores byte 0-1000 requests (metadata fetching only)." },
              { title: "Ignore partial downloads", children: "Ignore downloads where total bytes served < 50% of episode size." },
            ]} />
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
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Upload, transcode MP3/AAC/Opus, and publish to CDN and RSS enclosures (5 min)</li>
                  <li>RSS feed design: stable URLs, ETag caching, and aggregator polling storms (6 min)</li>
                  <li>Playback progress synchronization across listener devices (5 min)</li>
                  <li>Download bandwidth calculations: 500M downloads at 50 MB yielding 25 PB/day (5 min)</li>
                  <li>Dynamic ad insertion architecture as an advanced staff topic (4 min)</li>
                </ul>
              </li>
              <li>Lead with the dual delivery model: RSS feeds for aggregator syndication alongside direct streaming for native apps, both backed by the same storage origin.</li>
              <li>Explain CDN edge caching with 15-minute TTL and ETag with If-None-Match headers so that 90% of aggregator polls return 304 Not Modified without hitting the origin.</li>
              <li>Cover WebSub push to eliminate the hourly RSS polling thundering herd that spikes origin servers to 55K requests per second.</li>
              <li>Walk through multi-codec storage: MP3 in RSS for universal compatibility, and Opus or AAC for native app playback to save 50% on CDN bandwidth.</li>
              <li>Describe IAB-compliant download counting: deduplication windows, bot filtering, and byte-range thresholds processed inside a real-time Flink stream.</li>
              <li>Mention silence-skipping implemented as client-side precomputed bounds JSON, avoiding audio re-encoding while preserving chapter markers and ad cues.</li>
              <li>Avoid the common pitfall of counting every byte-range request as a distinct download, because metadata probing inflates CPM figures and compromises advertiser trust.</li>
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
            <p>Podcast platforms continuously balance codec compatibility against network bandwidth, contrasting universal MP3 support for RSS syndication with Opus compression for streaming efficiency.</p>
            <ul>
              <li><strong>MP3 128k</strong>: Universal compatibility across legacy automotive systems, older browsers, and desktop podcast clients. Mandatory for public RSS enclosure feeds, though it exhibits lower compression efficiency than modern codecs.</li>
              <li><strong>AAC 128k</strong>: Native hardware support across iOS and Android mobile platforms, achieving 30% greater bandwidth efficiency than MP3 at equivalent fidelity.</li>
              <li><strong>Opus 48k</strong>: Industry-leading speech compression. Opus at 48 kbps matches the perceptual quality of 128 kbps MP3 while reducing CDN egress costs by more than 50%. While ideal for proprietary mobile apps, it is not yet universally supported by third-party RSS aggregators.</li>
            </ul>
            <p><strong>Strategy</strong>: Encode and store all three formats. Reference MP3 inside the public RSS XML feed, and configure native mobile players to negotiate optimal support: Opus first, falling back to AAC, and finally MP3.</p>
          </section>

          <section>
            <h3>2. Silence Detection and Skip</h3>
            <p>Automatically skipping silent gaps to keep podcasts fast and engaging.</p>
            <p><strong>Detection</strong>: Analyze RMS amplitude in 50ms windows. If RMS &lt; threshold for &gt; 500ms, mark as silence.</p>
            <p><strong>Adaptive threshold</strong>: Measure noise floor from first 2 seconds.</p>
            <Formula>{String.raw`\mathrm{threshold} = \mathrm{noise\_floor} + 6\ \mathrm{dB}`}</Formula>
            <ContentTable
              headers={["Approach", "Implementation", "Trade-off"]}
              rows={[
                { Approach: "Client-Side Skip (Chosen)", Implementation: "Precompute silence bounds JSON: [(start1, end1), (start2, end2)]. Client player seeks past bounds.", "Trade-off": "Extremely flexible, zero extra storage or re-encoding costs." },
                { Approach: "Server-Side Skip", Implementation: "Trim silences and save a condensed MP3.", "Trade-off": "Saves CDN bandwidth, but breaks chapter markers and dynamic ad boundaries." },
              ]}
            />
          </section>

          <section>
            <h3>3. Podcast Discovery: Charts and Recommendations</h3>
            <p>For comprehensive ranking system designs, multi-stage candidate generation, and vector retrieval, explore the <Link prefetch={false} href="/system-design/problems/65-video-recommendation-engine" className="content-internal-link">Video Recommendation Engine</Link>.</p>
            <FormulaList items={[
              { label: "Charts Ranking Formula", formula: String.raw`\mathrm{score} = w_1 \times \mathrm{new\_subscribers\_7d} + w_2 \times \mathrm{downloads\_7d} + w_3 \times \mathrm{listener\_retention} + w_4 \times \mathrm{growth\_velocity}` },
            ]} />
            <ul>
              <li>High velocity weighting allows rising trending podcasts to break into charts.</li>
              <li>Computed daily via Spark and cached in Redis Sorted Sets: <code>charts:top:{"{category}"}</code>.</li>
            </ul>
            <h4>Recommendations</h4>
            <ul>
              <li><strong>Collaborative Filtering</strong>: User-show subscription matrices factored for matching shows.</li>
              <li><strong>Content-based</strong>: Generate semantic embeddings from title, description, and STT transcripts.</li>
              <li>Serve recommendations via cosine similarity rankings, cached in Redis.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
