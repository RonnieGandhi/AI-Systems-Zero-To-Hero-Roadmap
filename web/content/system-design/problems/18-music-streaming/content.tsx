import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, playbackRoyaltyAscii, rangeRequestsAscii } from "./ascii";

const capacityRows = [
  { metric: "Total users", calculation: "Given (product assumption)", value: "500M" },
  { metric: "DAU", calculation: "Given (product assumption)", value: "200M" },
  { metric: "Total songs", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "Avg song size", calculation: "Given (typical workload assumption)", value: "5 MB (compressed @ 256 kbps)" },
  { metric: "Total music storage", calculation: "100M × 5 MB", value: "500 TB" },
  { metric: "Concurrent listeners", calculation: "Given (peak load assumption)", value: "50M" },
  { metric: "Bandwidth (256 kbps per listener)", calculation: "50M × 256 Kbps", value: "12.8 Tbps" },
  { metric: "Songs played / day", calculation: "200M DAU × 10", value: "2B (10 per user)" },
  { metric: "Streams / sec", calculation: "2B ÷ 86400", value: "~23K" },
];

const getTrackExample = `GET /api/v1/tracks/{track_id}
Response: 200 OK
{
  "track_id": "track-uuid",
  "title": "Bohemian Rhapsody",
  "artist": {"id": "...", "name": "Queen"},
  "album": {"id": "...", "name": "A Night at the Opera", "cover_url": "..."},
  "duration_ms": 354000,
  "stream_url": "https://cdn.spotify.com/audio/{track_id}/320.ogg",
  "preview_url": "https://cdn.spotify.com/preview/{track_id}.mp3"
}`;

const searchExample = `GET /api/v1/search?q=bohemian+rhapsody&type=track,artist,album&limit=10`;

const playlistTracksExample = `POST /api/v1/playlists
{ "name": "My Playlist", "description": "...", "public": true }

POST /api/v1/playlists/{playlist_id}/tracks
{ "track_ids": ["track-1", "track-2"], "position": 0 }

GET /api/v1/playlists/{playlist_id}/tracks?offset=0&limit=50`;

const getRecommendationsExample = `GET /api/v1/recommendations?seed_tracks=track-1,track-2&seed_artists=artist-1&limit=30`;

const reportPlaybackExample = `POST /api/v1/playback/report
{
  "track_id": "track-uuid",
  "duration_listened_ms": 200000,
  "completed": false,
  "device_id": "device-uuid",
  "quality": "320kbps"
}`;

const tracksSchema = `CREATE TABLE tracks (
    track_id        BIGINT PRIMARY KEY,
    title           VARCHAR(256),
    artist_id       BIGINT,
    album_id        BIGINT,
    duration_ms     INT,
    genre           VARCHAR(64),
    release_date    DATE,
    popularity      INT,          -- 0-100
    explicit        BOOLEAN,
    audio_features  JSON,         -- tempo, key, energy, etc.
    cdn_path        VARCHAR(512),
    created_at      TIMESTAMP,
    INDEX idx_artist (artist_id),
    INDEX idx_album (album_id),
    FULLTEXT idx_title (title)
);

CREATE TABLE artists (
    artist_id       BIGINT PRIMARY KEY,
    name            VARCHAR(256),
    bio             TEXT,
    image_url       TEXT,
    follower_count  BIGINT,
    genre           VARCHAR(64)
);

CREATE TABLE albums (
    album_id        BIGINT PRIMARY KEY,
    title           VARCHAR(256),
    artist_id       BIGINT,
    cover_url       TEXT,
    release_date    DATE,
    track_count     INT
);`;

const userLibrarySchema = `CREATE TABLE user_library (
    user_id     UUID,
    item_type   TEXT,        -- 'track', 'album', 'artist', 'playlist'
    item_id     BIGINT,
    added_at    TIMESTAMP,
    PRIMARY KEY (user_id, item_type, added_at)
) WITH CLUSTERING ORDER BY (item_type ASC, added_at DESC);

CREATE TABLE listen_history (
    user_id         UUID,
    listened_at     TIMESTAMP,
    track_id        BIGINT,
    duration_ms     INT,
    completed       BOOLEAN,
    context_type    TEXT,     -- 'playlist', 'album', 'radio', 'search'
    context_id      TEXT,
    PRIMARY KEY (user_id, listened_at)
) WITH CLUSTERING ORDER BY (listened_at DESC)
  AND default_time_to_live = 7776000;  -- 90 days`;

const playlistsSchema = `CREATE TABLE playlists (
    playlist_id     UUID PRIMARY KEY,
    owner_id        UUID,
    name            TEXT,
    description     TEXT,
    is_public       BOOLEAN,
    follower_count  INT,
    track_count     INT,
    cover_url       TEXT,
    created_at      TIMESTAMP
);

CREATE TABLE playlist_tracks (
    playlist_id     UUID,
    position        INT,
    track_id        BIGINT,
    added_by        UUID,
    added_at        TIMESTAMP,
    PRIMARY KEY (playlist_id, position)
);`;

const rangeRequestsExplain = `Client requests: GET /audio/{track_id}/320.ogg
But NOT as a single giant download — uses HTTP Range Requests:

Why range requests (not full download)?
  1. Instant playback: start playing after first 256 KB (< 1 second at 256 kbps)
  2. Seek support: user scrubs to 3:00 → request bytes at offset for 3:00
     No need to download 0:00-3:00 first
  3. Bandwidth savings: user skips after 30 seconds → only downloaded 30s of audio
  4. Resumable: if connection drops, resume from last byte received

Prefetch strategy:
  While playing chunk N, request chunk N+1 in background
  Buffer target: 30-60 seconds ahead of playback position
  If buffer drops below 10 seconds → reduce quality (320 → 160 kbps)`;

const adaptiveBitrateExplain = `Unlike video (which uses HLS/DASH manifests), audio streaming uses
simpler adaptive bitrate based on network probing:

  Client measures: download_time for each chunk
  Estimate bandwidth: chunk_size / download_time

  bandwidth > 500 kbps → stream 320 kbps (very high)
  bandwidth 200-500 kbps → stream 160 kbps (high)
  bandwidth 100-200 kbps → stream 96 kbps (normal)
  bandwidth < 100 kbps → stream 24 kbps (low, or pause to buffer)

Quality switch happens at chunk boundaries (not mid-chunk):
  Playing 320k chunk → bandwidth drops → next chunk requested at 160k
  Decoder handles codec switch (OGG Vorbis at any bitrate → same codec)
  User hears brief quality change but no interruption

Pre-encoded files:
  Each track stored as 4 separate files on S3:
    {track_id}/24.ogg, 96.ogg, 160.ogg, 320.ogg
  CDN caches all quality levels (most traffic hits 160 and 320)
  
  Why not dynamic transcoding?
    Audio transcoding is cheap (~0.1s per track) but:
    - Adds latency to first chunk
    - CDN can't cache dynamically generated content efficiently
    - Pre-encoded: S3 storage is cheaper than real-time compute`;

const shuffleAlgorithmExplain = `Naive random shuffle (Fisher-Yates):
  Randomly permute the queue → play in that order
  
  Problem: pure random can produce "clumpy" sequences
    12 songs, 4 by Artist A, 4 by Artist B, 4 by Artist C
    Random shuffle might produce: A, A, A, B, C, B, A, C, C, B, B, C
    → Three Artist A songs in a row → feels "not shuffled" to humans
  
  Humans expect "random" to mean "evenly spread" (not truly random)

Spotify's dithered shuffle algorithm:
  1. Group songs by artist
  2. Place each artist's songs evenly spaced across the queue:
     Artist A (4 songs): positions 0, 3, 6, 9
     Artist B (4 songs): positions 1, 4, 7, 10
     Artist C (4 songs): positions 2, 5, 8, 11
  3. Add small random jitter to each position (±1 position)
  4. Sort by jittered position → final shuffle order
  
  Result: A, B, C, A, B, C, A, B, C, A, B, C (with slight variation)
  → No artist clumping → feels "more random" to users
  
  Also spreads by: genre, tempo, mood
    Avoid: two slow ballads back-to-back
    Avoid: three hip-hop tracks then three classical
    
  This is why Spotify shuffle "sounds right" while true random doesn't.`;

const collaborativePlaylistExplain = `Two users edit the same playlist simultaneously:

  User A: adds "Song X" at position 3
  User B: removes song at position 2

  Without coordination:
    Original: [S1, S2, S3, S4]
    User A sees: [S1, S2, S3, S4] → inserts at 3 → [S1, S2, Song X, S3, S4]
    User B sees: [S1, S2, S3, S4] → removes at 2 → [S1, S3, S4]
    
    Server receives both → which one wins? Depends on order.
    If A first: [S1, S2, Song X, S3, S4] → B removes pos 2 → removes Song X (WRONG!)
    B intended to remove S2, not Song X.

Solution: Operate on track IDs, not positions

  User A: INSERT track_id="song-x" AFTER track_id="s2"
  User B: DELETE track_id="s2"
  
  Regardless of order:
    Result: [S1, Song X, S3, S4] (S2 removed, Song X inserted after where S2 was)
    OR: [S1, S3, S4, Song X] (Song X appended since its anchor S2 was deleted)
  
  Implementation in Cassandra:
    playlist_tracks keyed by (playlist_id, position)
    Each modification: read current state → compute new state → batch write
    Optimistic concurrency: IF version = expected_version (lightweight transaction)
    On conflict: re-read, re-apply, retry

  For real-time sync (multiple users viewing playlist):
    WebSocket: server pushes playlist diff to all connected viewers
    Clients apply diff to local state → instant UI update`;

const streamCountingExplain = `A "stream" counts for royalties ONLY if:
  1. Song played for ≥ 30 seconds
  2. User is authenticated (not anonymous/preview)
  3. Not detected as bot/fraud playback

This is critical financial data — accuracy directly affects artist payments.

Data flow:
  Client sends playback report every 30 seconds:
    POST /playback/report
    { track_id, duration_listened_ms, quality, device_id, session_id }
  
  API Gateway → Kafka topic: playback-events (partitioned by user_id)
  
  Flink streaming job:
    1. Deduplicate: same (user_id, track_id, session_id) within 5 min → count once
    2. Validate: duration ≥ 30,000 ms
    3. Fraud detection:
       - Same user playing 500+ tracks/hour → bot
       - Same track on repeat 100+ times → fraud farm
       - Device fingerprint → known bot device → reject
    4. Aggregate: per-track daily stream count → write to PostgreSQL
    5. Publish: validated stream events → Kafka: royalty-events
  
  Nightly batch job:
    1. Read daily aggregates from PostgreSQL
    2. Compute per-artist, per-label stream share
    3. Pro-rata calculation:
       artist_payment = (artist_streams / total_streams) × total_revenue_pool
    4. Write to royalty ledger → finance team processes payouts

Race condition in deduplication:
  User plays song on phone → playback report sent
  User switches to laptop (Spotify Connect) → same song continues
  Laptop also sends playback report → same (user, track, session)
  
  Flink deduplication window: 5-minute session window per (user, track)
  First report counted, second suppressed
  Key: session_id changes on device switch → separate sessions → both count
  (This is correct: user deliberately chose to listen on two devices)`;



const kafkaEventDesign = `Topic: playback-events
  Partitions: 128 (partition by user_id for per-user ordering)
  Partition key: user_id
  Retention: 7 days (royalty audit trail)
  Replication factor: 3, min.insync.replicas: 2
  Producers: Playback report API (fire-and-forget after stream starts)
  Consumers: Flink job "royalty-aggregation"
    - Dedup: (user_id, track_id, session_id) within 5 min
    - Validate: duration_listened_ms ≥ 30,000
    - Fraud filter: bot velocity, repeat-loop patterns
    - DLQ: playback-events-dlq after 3 retries
    - Lag alert: consumer lag > 300s → royalty report stale

Topic: royalty-events
  Partitions: 64 (partition by artist_id)
  Producers: Flink royalty-aggregation (validated streams only)
  Consumers: Royalty Ledger DB writer, ClickHouse listening analytics

Topic: listen-history
  Partitions: 128 (partition by user_id)
  Producers: Playback Service (on track start/skip/complete)
  Consumers: Cassandra listen_history writer, Recommendation batch (Spark)

Sync path: client starts playback → return CDN range URL immediately (< 200 ms)
Async path: playback-events → Flink → royalty-events + stream counts (2B events/day, ~23K/sec)`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "18-music-streaming",
      stars: 3,
  category: "media-streaming",
  difficulty: "easy",
  companies: ["Spotify","Apple","Amazon","Netflix"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["16-cdn-and-edge-delivery","12-caching-patterns-and-invalidation","09-sharding-and-partitioning","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "18-music-streaming",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Separate the playback path (CDN byte-range streaming) from metadata (MySQL catalog, Cassandra playlists). State 50M concurrent listeners and 12.8 Tbps peak bandwidth.",
    "arch50": "Add offline sync (pre-signed download URLs), Spotify Connect (Redis device sessions), and playback-events Kafka pipeline for royalty aggregation.",
    "arch75": "Staff: codec ladder (24/96/160/320 kbps), multi-region CDN origin shielding, and Flink royalty ledger at 23K streams/sec."
  },
  "preamble": {
    "prompt": "Design Spotify — on-demand music streaming with search, playlists, offline downloads, and cross-device playback for 200M DAU and 50M concurrent listeners.",
    "clarifyingQuestions": [
      {
        "question": "How do we deliver audio — pre-encoded bitrates via CDN, or adaptive streaming like HLS?",
        "why": "At 12.8 Tbps peak (50M × 256 kbps), pre-encoded files with HTTP range requests are simpler than live transcoding. Adaptive bitrate matters more for video."
      },
      {
        "question": "Where do playlists live and how do collaborative edits work?",
        "why": "200M DAU creating playlists drives write patterns. Cassandra handles high-cardinality playlist rows; conflict resolution matters for collaborative playlists."
      },
      {
        "question": "How does offline sync work — full download or progressive cache?",
        "why": "Offline mode pre-downloads encoded files to device storage. At 5 MB per song, a 50-song playlist is 250 MB — needs resumable download and DRM token expiry."
      },
      {
        "question": "How do we track plays for royalty payments?",
        "why": "2B streams/day (~23K/sec) must feed a royalty ledger. Batching through Kafka avoids writing every play synchronously to PostgreSQL."
      }
    ],
    "inScope": [
      "Audio streaming protocols",
      "Playlist service",
      "Offline sync",
      "Codec selection",
      "CDN delivery",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Recommendation / home feed ranking (#48, #65)",
      "Live chat and comments (#36)",
      "DRM license server internals"
    ],
    "assumptions": [
      "200M DAU, 50M concurrent listeners, 2B song plays/day (~23K streams/sec)",
      "100M songs at 5 MB each (256 kbps) = 500 TB catalog in S3 behind CDN",
      "Peak bandwidth 12.8 Tbps; song start latency target under 200 ms",
      "Pre-encoded bitrates (24/96/160/320 kbps OGG) — no live transcoding on playback path"
    ]
  },
  "probes": [
    {
      "question": "How would you design audio streaming delivery?",
      "answer": "The invariant is uninterrupted playback: audio bytes must arrive faster than real-time decode rate. Client requests song metadata from Music Catalog Service (MySQL), gets a CDN URL for the chosen bitrate (24/96/160/320 kbps OGG). HTTP range requests fetch 5-second chunks; client buffers ahead while playing. At 50M concurrent listeners × 256 kbps that's 12.8 Tbps — almost all traffic hits CDN edge, never origin S3. Gapless playback prefetches the next track's first 5 seconds during the current song's final bars. Alert on CDN origin miss rate exceeding 5%; a viral album without edge warming saturates origin.",
      "level": "senior"
    },
    {
      "question": "How would you design the playlist service?",
      "answer": "Playlists must survive concurrent edits from owner and collaborators without lost updates. Cassandra stores playlist_songs (playlist_id, position, song_id) with LWW on updated_at for conflict resolution. Playlist metadata (name, cover, follower count) lives in a separate partition keyed by playlist_id. Creating a 500-song playlist is one batch write; reordering uses position integers with gaps (10, 20, 30) to avoid rewriting all rows. At 200M DAU, even 10% with 5 playlists each is 100M playlist partitions — Cassandra scales horizontally. Alternative: PostgreSQL JSONB column works under 10M playlists but hot-spots on viral collaborative playlists. First alert: p99 playlist read latency exceeding 50 ms.",
      "level": "senior"
    },
    {
      "question": "How would you design offline sync?",
      "answer": "Offline mode guarantees playback without network — the invariant is that downloaded songs play from local storage even in airplane mode. Client requests a pre-signed S3 URL for the chosen bitrate file, downloads with resumable multipart (checkpoint on disconnect), and stores an encrypted local copy with a DRM license token (30-day expiry, refreshed on reconnect). Playlist sync diffs server state vs local cache: only missing or updated songs re-download. A 50-song offline playlist at 5 MB each is 250 MB — cap per-device storage at 10 GB for free tier. At 2B plays/day, assume 5% offline downloads = 100M downloads/day (~1,200/sec). Without resumable downloads, flaky mobile networks cause support churn.",
      "level": "senior"
    },
    {
      "question": "How would you design codec selection?",
      "answer": "Codec choice trades audio quality against bandwidth and storage. Four pre-encoded OGG tiers: 24 kbps (preview), 96 kbps (cellular default), 160 kbps (Wi-Fi default), 320 kbps (premium). Selection is client-side based on network type, user preference, and subscription tier — no server-side transcoding on the playback path. Catalog stores all four files per song in S3 (100M songs × 4 × ~5 MB avg = ~2 PB total, tiered to Glacier for rarely played tracks). Alternative: single 128 kbps file simplifies storage but wastes bandwidth on Wi-Fi and sounds poor on premium headphones. Staff angle: loudness normalization (ReplayGain metadata) prevents volume jumps between tracks.",
      "level": "staff"
    },
    {
      "question": "How would you design CDN delivery at 12.8 Tbps?",
      "answer": "CDN is the cost and latency backbone — 95%+ of bytes must be served from edge PoPs, not S3 origin. Song files are immutable (content-addressed by song_id + bitrate), so Cache-Control: max-age=31536000, immutable. Origin shield PoP aggregates cache misses from 300+ edge PoPs, reducing S3 GETs from 50M concurrent streams to ~5M/sec origin requests (10% miss rate). New releases get proactive CDN warming: upload pipeline pushes top 1000 tracks to all PoPs before launch. At 12.8 Tbps peak, a single-region origin outage without shield means global playback failure — multi-region S3 replication with geo-routed origin shield is mandatory.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "CDN origin egress and Music Catalog MySQL read replicas. At 500M concurrent listeners (10×), origin miss rate of even 2% means 10M requests/sec hitting S3 — unsustainable. Fix: lower TTL on popularity-based edge caching, add regional origin shields, and move hot catalog metadata (top 10K songs) to Redis. Second bottleneck: playback-events Kafka at 230K events/sec for royalty tracking — partition count and Flink consumer parallelism must scale linearly.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Monolith with direct S3 streaming (under 1M DAU)",
      "description": "Single service serves catalog from PostgreSQL, streams audio directly from S3. Playlists in JSONB columns. No CDN, no offline mode — prove catalog and playback work.",
      "components": [
        "Monolith (catalog + playback API)",
        "PostgreSQL (songs, artists, playlists)",
        "S3 (audio files)",
        "Client-side buffering"
      ],
      "trigger": "Song start latency exceeds 2s; S3 egress costs spike at 100K concurrent listeners"
    },
    {
      "phase": "Phase 2 — CDN + service split (1M to 50M DAU)",
      "description": "CloudFront CDN in front of S3 with four pre-encoded bitrates. Split into Music Catalog, Playlist (Cassandra), Search (Elasticsearch), and Device Session (Redis) services. Kafka playback-events feed royalty aggregation.",
      "components": [
        "CloudFront CDN + S3 origin",
        "Cassandra (playlists)",
        "Elasticsearch (search)",
        "Redis (device sessions, Spotify Connect)",
        "Kafka (playback-events → Flink royalty pipeline)"
      ],
      "trigger": "50M concurrent listeners hit 12.8 Tbps; playlist writes saturate PostgreSQL; need offline downloads"
    },
    {
      "phase": "Phase 3 — Spotify scale (50M to 200M DAU)",
      "description": "Multi-region CDN with origin shield, offline sync with DRM tokens, recommendation cache in Redis, and ClickHouse royalty ledger. Catalog tiering: Glacier for tracks with under 1000 plays/month.",
      "components": [
        "Multi-region CDN + origin shield",
        "Offline sync (pre-signed resumable downloads)",
        "Flink royalty aggregation (2B plays/day)",
        "Redis recommendation cache",
        "S3 storage tiering (Standard → Glacier)"
      ],
      "trigger": "12.8 Tbps CDN cost unsustainable without tiering; royalty reporting requires exact play counts with audit trail"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Song start latency (tap to first audio)",
        "target": "< 200 ms p99",
        "rationale": "Client buffers first 5 seconds from CDN; metadata lookup must complete under 50 ms"
      },
      {
        "metric": "Playback continuity (rebuffer rate)",
        "target": "< 0.1% of listening sessions",
        "rationale": "At 50M concurrent listeners, even 0.1% rebuffer affects 50K users simultaneously"
      },
      {
        "metric": "CDN cache hit ratio",
        "target": "> 95%",
        "rationale": "Origin at 12.8 Tbps × 5% miss = 640 Gbps to S3 — must stay under origin capacity"
      },
      {
        "metric": "Catalog search p99",
        "target": "< 100 ms",
        "rationale": "Elasticsearch serves 200M DAU search; autocomplete adds 30B queries/day on top"
      }
    ],
    "incidents": [
      {
        "scenario": "Viral album release overwhelms CDN origin",
        "detection": "Origin egress spikes 10×; cache hit ratio drops below 80%; song start latency exceeds 2s",
        "mitigation": "Proactive CDN warming before release; origin shield absorbs miss burst; throttle non-premium bitrate to 96 kbps temporarily"
      },
      {
        "scenario": "Playlist service hot partition on collaborative playlist",
        "detection": "Cassandra p99 write latency on single playlist_id partition exceeds 500 ms",
        "mitigation": "Rate-limit reorder operations; batch position updates client-side; split viral playlists into shard sub-partitions"
      },
      {
        "scenario": "Royalty pipeline lag after New Year's Eve spike",
        "detection": "Kafka consumer lag on playback-events exceeds 1 hour; Flink checkpoint incomplete",
        "mitigation": "Scale Flink task managers; increase Kafka partitions; serve stale royalty dashboard with staleness header"
      }
    ],
    "costDrivers": [
      "CDN bandwidth: 12.8 Tbps peak dominates — $0.02/GB egress × 2B streams/day × 5 MB avg",
      "S3 storage: 500 TB catalog growing ~5 TB/month; Glacier tiering for long-tail tracks",
      "Cassandra: playlist storage scales with 200M DAU × avg 10 playlists",
      "Elasticsearch: 100M song index + 30B autocomplete queries/day"
    ],
    "multiRegion": "Catalog is globally replicated (S3 cross-region). CDN PoPs serve audio locally. Playlist writes go to regional Cassandra DC with async cross-DC replication (eventual consistency for collaborative edits). Royalty aggregation runs in primary region with daily export to label payment systems."
  }
} as any,
  title: "Design a Music Streaming Service (Spotify)",
  order: 18,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about catalog browse, on-demand playback, playlists, and offline download scope. Recommendations and royalty tracking are common follow-ups.</p>
          <ul>
          <li><strong>Stream music</strong>: Play songs on-demand with continuous playback</li>
          <li><strong>Search</strong>: Search by song, artist, album, genre, lyrics</li>
          <li><strong>Playlists</strong>: Create, edit, share, follow playlists (personal + editorial + algorithmic)</li>
          <li><strong>Library</strong>: Save songs, albums, artists to personal library</li>
          <li><strong>Recommendations</strong>: Discover Weekly, Daily Mix, Release Radar (personalized)</li>
          <li><strong>Social</strong>: Follow friends, see what they're listening to, collaborative playlists</li>
          <li><strong>Offline mode</strong>: Download songs for offline playback</li>
          <li><strong>Podcasts</strong>: Stream and download podcast episodes</li>
          <li><strong>Queue</strong>: Manage playback queue, shuffle, repeat</li>
          <li><strong>Cross-device</strong>: Seamlessly switch playback between devices (Spotify Connect)</li>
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
          <p>Your interviewer will care most about playback startup latency and gapless streaming on this problem. CDN placement for audio chunks follows directly from the global user base.</p>
          <ul>
          <li><strong>Low Latency</strong>: Song starts playing in &lt; 200 ms (buffer first 5 seconds)</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: 500M+ users, 100M+ songs</li>
          <li><strong>Smooth Playback</strong>: No buffering interruptions under normal network conditions</li>
          <li><strong>Content Protection</strong>: DRM to prevent unauthorized copying</li>
          <li><strong>Global</strong>: Low latency worldwide via CDN</li>
          <li><strong>Personalization</strong>: Real-time recommendation updates</li>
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
        <p>Run this math before you size the CDN. Catalog size, concurrent listeners, and audio bitrate tell you egress bandwidth and metadata store requirements.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: separate discovery/browse (read-heavy, cacheable) from playback delivery (CDN, range requests) early.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by concern. We split catalog metadata from audio delivery because they have different caching profiles.
            Song metadata and playlists live in a relational store with search indexing; audio files sit in object storage and stream through a CDN via HTTP range requests.
            Listening history feeds an offline recommendation pipeline, and play events flow async to a royalty counting system.
          </p>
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
          <p>
            Next we walk through each box on the diagram. Cover audio delivery first, then catalog services, then async pipelines like recommendations and royalties.
          </p>
          <section>
            <p>Playback is CDN-backed with chunked range requests — keep your API servers out of the audio byte path.</p>
            <h3>Audio Streaming Architecture</h3>
            <ol>
              <li>Client requests song → API returns song metadata + CDN URL</li>
              <li>Client downloads audio from CDN in chunks (HTTP range requests)</li>
              <li><strong>Gapless playback</strong>: Client prefetches next song's first 5 seconds while current song plays</li>
              <li><strong>Crossfade</strong>: Overlap end of current song with start of next song</li>
              <li><strong>Audio format</strong>: OGG Vorbis (free) at multiple bitrates (24, 96, 160, 320 kbps)</li>
              <li><strong>Normalization</strong>: ReplayGain / loudness normalization so songs play at consistent volume</li>
            </ol>
          </section>
          <section>
            <p>The catalog service owns song, artist, and album metadata — read-heavy and aggressively cached.</p>
            <h3>Music Catalog Service</h3>
            <ul>
              <li>Master database of all songs, albums, artists, metadata</li>
              <li><strong>Data source</strong>: Record labels provide metadata via ingestion pipelines</li>
              <li><strong>Relationships</strong>: Song → Album → Artist, Song → Genre, Song ↔ Song (features/remixes)</li>
              <li><strong>MySQL</strong> sharded by artist_id or song_id</li>
            </ul>
          </section>
          <section>
            <p>Search reuses the inverted-index pattern — index metadata fields, not audio bytes.</p>
            <h3>Search Service (Elasticsearch)</h3>
            <ul>
              <li>Full-text search across songs, artists, albums, playlists, podcasts</li>
              <li><strong>Features</strong>: Fuzzy matching ("bettles" → "Beatles"), autocomplete, did-you-mean</li>
              <li><strong>Index fields</strong>: title, artist_name, album_name, genre, lyrics (if available), popularity_score</li>
              <li><strong>Ranking</strong>: BM25 text relevance × popularity × recency</li>
            </ul>
          </section>
          <section>
            <p>Playlists are write-light, read-heavy — a good fit for cache-aside on user library data.</p>
            <h3>Playlist Service</h3>
            <ul>
              <li><strong>Personal playlists</strong>: User-created, stored in Cassandra</li>
              <li><strong>Collaborative playlists</strong>: Multiple users can add/remove songs</li>
              <li><strong>Algorithmic playlists</strong>: Generated by recommendation engine (Discover Weekly, Daily Mix, Release Radar)</li>
            </ul>
          </section>
          <section>
            <p>Recommendations are offline-computed and cached — never block playback on ML inference.</p>
            <h3>Recommendation Engine: Deep Dive</h3>
            <p><strong>Collaborative Filtering</strong>:</p>
            <ul>
              <li>User-user: "Users with similar listening habits liked song X"</li>
              <li>Item-item: "Users who listened to song A also listened to song B"</li>
              <li>Matrix factorization (ALS: Alternating Least Squares) on user-song interaction matrix</li>
            </ul>
            <p><strong>Content-Based Filtering</strong>:</p>
            <ul>
              <li>Audio features: tempo, key, energy, danceability, acousticness (extracted via audio analysis ML models)</li>
              <li>Genre, artist similarity</li>
            </ul>
            <p><strong>Spotify's Actual Approach</strong> (simplified):</p>
            <ul>
              <li><strong>Audio embeddings</strong>: CNN analyzes raw audio → 128-dim embedding vector</li>
              <li><strong>NLP on playlists</strong>: Word2Vec-like model trained on playlist track sequences (playlist = "sentence", song = "word")</li>
              <li><strong>Graph-based</strong>: Artist/song knowledge graph</li>
              <li><strong>Bandit exploration</strong>: Deliberately recommend new/unfamiliar music to explore user preferences</li>
            </ul>
            <p><strong>Serving</strong>: Pre-compute top 100 recommendations per user (Spark batch job → Redis cache) served in &lt; 50 ms</p>
          </section>
          <section>
            <p>Cross-device handoff needs a session registry so playback state transfers without re-buffering.</p>
            <h3>Spotify Connect (Cross-Device)</h3>
            <ul>
              <li>Each device registers with the Device Session Service</li>
              <li>User can see all active devices and transfer playback</li>
              <li><strong>How</strong>: Current device sends "transfer" command to server → server notifies target device → target device starts streaming from the same position</li>
              <li>Uses MQTT or WebSocket for real-time device communication</li>
            </ul>
          </section>
          <section>
            <p>Device sessions track which client is actively playing — needed for Connect and concurrent-stream limits.</p>
            <h3>Device Session Service</h3>
            <ul>
              <li>Tracks which devices a user has and which one is currently active</li>
              <li><strong>Redis storage</strong>:
                <ul>
                  <li><code>session:{"{user_id}"}:active</code> → <code>{"{device_id}"}</code> (currently playing device)</li>
                  <li><code>session:{"{user_id}"}:devices</code> → SET of <code>{"{device_id: {type, name, last_seen}}"}</code></li>
                </ul>
              </li>
              <li>On playback transfer: update active key → push notification to target device via MQTT/WebSocket</li>
              <li>On device disconnect (no heartbeat for 60s): remove from devices set</li>
              <li>Ensures only ONE device plays at a time (free tier restriction): check active device before allowing playback start</li>
            </ul>
          </section>
          <section>
            <p>Royalty counting is async — every play event flows through Kafka before hitting the billing pipeline.</p>
            <h3>Playback & Royalty Pipeline</h3>
            <p>Tracks every stream for analytics, billing, and royalty payments to rights holders:</p>
            <ol>
              <li>Client reports playback: <code>POST /api/v1/playback/report</code> with track_id, duration_listened_ms, completed, quality, device_id</li>
              <li>API Server publishes to Kafka topic <code>playback-events</code> (partitioned by user_id)</li>
              <li>Flink streaming job processes events:
                <ul>
                  <li><strong>Deduplication</strong>: Same user + same track + same timestamp → drop duplicate (client retry)</li>
                  <li><strong>Validation</strong>: Duration ≥ 30 seconds to count as a "stream" (industry standard for royalty)</li>
                  <li><strong>Fraud filtering</strong>: Bot detection: inhuman patterns (1000 plays/hour, zero skip rate, same track on loop from fresh accounts)</li>
                  <li><strong>Enrichment</strong>: Join with track metadata (artist_id, label_id, territory)</li>
                </ul>
              </li>
              <li>Outputs: PostgreSQL (stream counts), ClickHouse (listening analytics), Royalty Ledger DB</li>
              <li>Monthly royalty calculation (batch Spark job): Total revenue pool for the month split per contractual agreement: label gets X%, artist gets Y%, songwriter gets Z%</li>
            </ol>
            <AsciiDiagram diagram={playbackRoyaltyAscii} />
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Playback Event Bus (Kafka)</h3>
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
          <p>Search, stream URL generation, and playlist CRUD are the endpoints to sketch.</p>
          <section>
            <h3>Get Track / Stream</h3>
            <CodeBlock language="http" code={getTrackExample} />
          </section>
          <section>
            <h3>Search</h3>
            <CodeBlock language="http" code={searchExample} />
          </section>
          <section>
            <h3>Playlist Operations</h3>
            <CodeBlock language="http" code={playlistTracksExample} />
          </section>
          <section>
            <h3>Get Recommendations</h3>
            <CodeBlock language="http" code={getRecommendationsExample} />
          </section>
          <section>
            <h3>Report Playback</h3>
            <CodeBlock language="http" code={reportPlaybackExample} />
          </section>
          <section>
            <h3>Get Historical Rankings</h3>
            <CodeBlock language="http" code={"GET /api/v1/rankings/history?category=pop&date=2026-03-01&limit=10"} />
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
          <p>Songs/artists in relational DB, audio files in object storage, play history in Cassandra.</p>
          <section>
            <h3>MySQL: Song Metadata</h3>
            <CodeBlock language="sql" code={tracksSchema} />
          </section>
          <section>
            <h3>Cassandra: User Library & Listen History</h3>
            <CodeBlock language="sql" code={userLibrarySchema} />
          </section>
          <section>
            <h3>Cassandra: Playlists</h3>
            <CodeBlock language="sql" code={playlistsSchema} />
          </section>
          <section>
            <h3>S3: Audio Files</h3>
            <CodeBlock language="text" code={`Bucket: spotify-audio
Path:   /{track_id}/
Files:  24.ogg, 96.ogg, 160.ogg, 320.ogg
        preview.mp3 (30-second preview)`} />
          </section>
          <section>
            <h3>Redis: Recommendation Cache</h3>
            <CodeBlock language="text" code={`Key:    reco:{user_id}:discover_weekly
Value:  List of track_ids
TTL:    604800 (7 days, until next Monday)`} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={"Topic: playback-events  → Flink royalty aggregation (partition by user_id)\nTopic: royalty-events   → Royalty Ledger DB + finance payouts (partition by artist_id)\nTopic: listen-history   → Cassandra history + Spark recommendation batch"} />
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
          <p>CDN miss storms, licensing geo-blocks, and playlist sync conflicts.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "CDN failure", solution: "Multi-CDN setup; fallback to alternate CDN or direct-from-origin" },
              { concern: "Playback interruption", solution: "Client buffers 30+ seconds ahead; can survive short outages" },
              { concern: "Metadata DB failure", solution: "MySQL read replicas; client caches metadata locally" },
              { concern: "Recommendation service down", solution: "Serve pre-cached recommendations from Redis; fallback to popularity-based" },
              { concern: "Audio file corruption", solution: "Checksum verification; original master files always preserved" },
            ]}
          />
          <section>
            <h3>Specific: Seamless Playback During Issues</h3>
            <ul>
              <li>Client downloads 30-60 seconds of audio ahead of playback position</li>
              <li>If CDN is slow, quality auto-downgrades (320k → 160k → 96k)</li>
              <li>If CDN is unreachable, play from local cache/offline downloads</li>
              <li>"Offline mode" allows downloaded content to play without any network</li>
            </ul>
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
          <p>Collaborative playlists, lyrics sync, and audio fingerprinting are stretch topics.</p>
          <section>
            <h3>Audio Fingerprinting (Content ID)</h3>
            <ul>
              <li>When labels upload new music, generate audio fingerprint (Chromaprint / Shazam-like)</li>
              <li>Detect duplicates, covers, unauthorized uploads</li>
              <li>Also used for "What song is this?" feature</li>
            </ul>
          </section>
          <section>
            <h3>Royalty Payment System</h3>
            <ul>
              <li>Every stream &gt; 30 seconds counts for royalty calculation</li>
              <li><strong>Pro-rata model</strong>: Pool all subscription revenue → distribute based on share of total streams</li>
              <li>Data pipeline: Listen events → Kafka → Flink aggregation → royalty DB → payment system</li>
            </ul>
          </section>
          <section>
            <h3>Audio Quality and Encoding</h3>
            <ul>
              <li><strong>Codec comparison</strong>: OGG Vorbis (Spotify) vs AAC (Apple Music) vs FLAC (lossless)</li>
              <li>Spotify HiFi (lossless): FLAC at 1411 kbps → 4× bandwidth increase</li>
              <li><strong>Normalization</strong>: Apply ReplayGain to ensure consistent volume across tracks</li>
            </ul>
          </section>
          <section>
            <h3>Offline Downloads</h3>
            <ul>
              <li>Encrypted audio files stored on device</li>
              <li>License check every 30 days (must connect to internet)</li>
              <li>DRM: Widevine (Android) / FairPlay (iOS): prevent extraction of audio files</li>
              <li>Storage management: Auto-remove downloaded songs not played in 30 days</li>
            </ul>
          </section>
          <section>
            <h3>Queue and Playback State</h3>
            <ul>
              <li>User's current queue, playback position, shuffle state stored server-side</li>
              <li>Synced across devices in near real-time</li>
              <li>When switching devices (Spotify Connect), transfer the entire playback state</li>
            </ul>
          </section>

          <section>
            <h3>Royalty aggregation pipeline</h3>
            <p>
              Every validated stream (&gt;30s listen) publishes to <code>playback-events</code> Kafka. Flink aggregates
              by (track_id, territory, day) into royalty-eligible counts, applies label contract splits, and writes
              to the royalty ledger for finance payout. This path is fully async — playback never waits on ledger writes.
              Dedup by (user_id, track_id, session_id) prevents refresh-spam inflation.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and discovery vs playback scope (3 min)</li>
                <li>CDN chunked audio delivery with range requests (7 min)</li>
                <li>Catalog metadata and playlist caching (6 min)</li>
                <li>Async royalty event pipeline (5 min)</li>
                <li>Offline recommendations sketch (4 min)</li>
              </ul>
            </li>
              <li>Separate discovery/browse (read-heavy, cacheable) from playback (latency-sensitive streaming) using Interview Patterns.</li>
              <li>Explain chunked audio delivery via CDN with range requests and adaptive bitrate for mobile vs desktop.</li>
              <li>Cover playlist and listening history as write-light, read-heavy data stored in a KV store with Caching Patterns.</li>
              <li>Discuss royalty stream counting: async event pipeline with deduplication (30-second rule) rather than per-play DB writes.</li>
              <li>Mention recommendation as offline batch + online re-ranking — don&apos;t block playback on ML inference.</li>
              <li>Common pitfall: storing full audio files on app servers — origin must be Blob Storage + CDN, never the API tier.</li>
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
          <p>Your interviewer will push on streaming format and caching strategy. Walk through each trade-off and state what you&apos;d pick for a Spotify-scale music platform.</p>
          <section>
            <h3>Audio Streaming: How Chunks Are Delivered</h3>
            <CodeBlock language="text" code={rangeRequestsExplain} />
            <AsciiDiagram diagram={rangeRequestsAscii} />
          </section>
          <section>
            <h3>Adaptive Bitrate for Audio</h3>
            <CodeBlock language="text" code={adaptiveBitrateExplain} />
          </section>
          <section>
            <h3>Shuffle Algorithm: Why Naive Random Is Wrong</h3>
            <CodeBlock language="text" code={shuffleAlgorithmExplain} />
          </section>
          <section>
            <h3>Collaborative Playlist: Concurrency Challenges</h3>
            <CodeBlock language="text" code={collaborativePlaylistExplain} />
          </section>
          <section>
            <h3>Stream Counting for Royalty Payments</h3>
            <CodeBlock language="text" code={streamCountingExplain} />
          </section>
        </div>
      ),
    },
  ],
};
