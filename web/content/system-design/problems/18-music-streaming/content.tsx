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



const kafkaEventDesign = `Topic: music_streaming-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "music_streaming-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: music_streaming-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Music Streaming Service (Spotify): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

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
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Music Streaming Service (Spotify).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Audio streaming protocols, Playlist service, Offline sync?",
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
      "Clarify scale (DAU, QPS, data volume) for music streaming in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Audio streaming protocols?",
      "answer": "Audio streaming protocols: RSS + CDN for audio bytes. Byte-range requests. Push notification on new episode.",
      "level": "senior"
    },
    {
      "question": "How would you design playlist service?",
      "answer": "playlist service: When designing playlist service in music streaming, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare playlist service to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design offline sync?",
      "answer": "offline sync: When designing offline sync in music streaming, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare offline sync to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design codec selection?",
      "answer": "codec selection: When designing codec selection in music streaming, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare codec selection to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design CDN delivery?",
      "answer": "CDN delivery: When designing cdn delivery in music streaming, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare cdn delivery to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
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
      "description": "Monolith or minimal services proving core music streaming flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Music Streaming Service (Spotify)",
  order: 18,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Song starts playing in &lt; 200 ms (buffer first 5 seconds)</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: 500M+ users, 100M+ songs</li>
          <li><strong>Smooth Playback</strong>: No buffering interruptions under normal network conditions</li>
          <li><strong>Content Protection</strong>: DRM to prevent unauthorized copying</li>
          <li><strong>Global</strong>: Low latency worldwide via CDN</li>
          <li><strong>Personalization</strong>: Real-time recommendation updates</li>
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
            <h3>Music Catalog Service</h3>
            <ul>
              <li>Master database of all songs, albums, artists, metadata</li>
              <li><strong>Data source</strong>: Record labels provide metadata via ingestion pipelines</li>
              <li><strong>Relationships</strong>: Song → Album → Artist, Song → Genre, Song ↔ Song (features/remixes)</li>
              <li><strong>MySQL</strong> sharded by artist_id or song_id</li>
            </ul>
          </section>
          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <ul>
              <li>Full-text search across songs, artists, albums, playlists, podcasts</li>
              <li><strong>Features</strong>: Fuzzy matching ("bettles" → "Beatles"), autocomplete, did-you-mean</li>
              <li><strong>Index fields</strong>: title, artist_name, album_name, genre, lyrics (if available), popularity_score</li>
              <li><strong>Ranking</strong>: BM25 text relevance × popularity × recency</li>
            </ul>
          </section>
          <section>
            <h3>Playlist Service</h3>
            <ul>
              <li><strong>Personal playlists</strong>: User-created, stored in Cassandra</li>
              <li><strong>Collaborative playlists</strong>: Multiple users can add/remove songs</li>
              <li><strong>Algorithmic playlists</strong>: Generated by recommendation engine (Discover Weekly, Daily Mix, Release Radar)</li>
            </ul>
          </section>
          <section>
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
            <h3>Spotify Connect (Cross-Device)</h3>
            <ul>
              <li>Each device registers with the Device Session Service</li>
              <li>User can see all active devices and transfer playback</li>
              <li><strong>How</strong>: Current device sends "transfer" command to server → server notifies target device → target device starts streaming from the same position</li>
              <li>Uses MQTT or WebSocket for real-time device communication</li>
            </ul>
          </section>
          <section>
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
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
