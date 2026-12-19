import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, playbackRoyaltyAscii, rangeRequestsAscii } from "./ascii";

const capacityRows = [
  { metric: "Total users", calculation: "Given (product assumption)", value: "500M" },
  { metric: "DAU", calculation: "Given (product assumption)", value: "200M" },
  { metric: "Total songs", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "Avg song size (reference)", calculation: "Typical duration (~160 s) at 256 kbps: 160 s x 32 KB/s", value: "~5 MB" },
  { metric: "Single-tier catalog storage", calculation: "100M songs x ~5 MB reference", value: "500 TB" },
  { metric: "Multi-variant catalog storage (4 tiers)", calculation: "24 + 96 + 160 + 320 = 600 kbps across tiers, so 500 TB x (600 ÷ 256) ≈ 2.34x", value: "~1.17 PB (planning estimate before overhead)" },
  { metric: "Songs played / day", calculation: "200M DAU x 10 songs/day", value: "2B (10 per user)" },
  { metric: "Baseline stream rate (daily average)", calculation: "2B ÷ 86,400 seconds", value: "~23K streams/sec" },
  { metric: "Average concurrent listeners", calculation: "200M DAU x 10 songs x 160 s ÷ 86,400 s", value: "~3.7M" },
  { metric: "Concurrent listeners (egress sizing peak)", calculation: "Given stress assumption, about 13x the average above, so egress is sized for a release day or evening peak and not for the mean", value: "50M" },
  { metric: "Peak stream starts", calculation: "50M listeners ÷ ~160 s per song. This is what Kafka and Flink are sized for, not the 23K daily average", value: "~310K/sec" },
  { metric: "Aggregate streaming bandwidth", calculation: "50M x 256 kbps blended average across tiers", value: "12.8 Tbps" },
  { metric: "CDN edge chunk request rate", calculation: "50M listeners ÷ 5-second chunk duration (160 KB each at 256 kbps)", value: "~10M req/sec" },
  { metric: "Edge-to-shield request rate (sizing case, 10% miss)", calculation: "10M req/sec x 10% miss rate = 1M req/sec and ~1.28 Tbps. The steady-state target is a 95% hit ratio, and the 10% case covers a viral release or a PoP failure", value: "~1M req/sec" },
  { metric: "Listen history storage", calculation: "2B events/day x ~100 bytes = 200 GB/day, x 90-day TTL = 18 TB, x 3 replicas", value: "~54 TB" },
  { metric: "Catalog metadata size", calculation: "100M tracks x ~1 KB of rows and audio features, so one database primary is enough", value: "~100 GB" },
];

const musicStreamingApiSignatures = `// Audio streaming domain types and client service interface
export type AudioQuality = "24kbps" | "96kbps" | "160kbps" | "320kbps";
export type SearchEntityType = "track" | "artist" | "album" | "playlist";

export interface ArtistSummary {
  id: string;
  name: string;
  followerCount?: number;
}

export interface AlbumSummary {
  id: string;
  title: string;
  coverUrl: string;
  releaseDate?: string;
}

export interface TrackMetadata {
  trackId: string;
  title: string;
  artist: ArtistSummary;
  album: AlbumSummary;
  durationMs: number;
  streamUrl: string;
  previewUrl: string;
  availableQualities: AudioQuality[];
  loudnessNormalizationGainDb: number;
}

export interface SearchCatalogResponse {
  tracks: TrackMetadata[];
  artists: ArtistSummary[];
  albums: AlbumSummary[];
  hasMore: boolean;
}

export interface CreatePlaylistRequest {
  name: string;
  description?: string;
  isPublic: boolean;
}

export interface ModifyPlaylistTracksRequest {
  trackIds: string[];
  operation: "insert_after" | "append" | "delete";
  anchorTrackId?: string;
  expectedVersion: number;
}

export interface PlaybackReportEvent {
  eventId: string;
  trackId: string;
  durationListenedMs: number; // listened since the previous report for this play
  completed: boolean;
  deviceId: string;
  sessionId: string; // belongs to the user's playback session and moves with a Connect handoff
  quality: AudioQuality;
  timestamp: number; // when the play started, part of the play key
}

export interface PlaybackReportResponse {
  accepted: boolean;
  eventId: string;
  processingStatus: "pending" | "processed" | "rejected";
}

export interface MusicStreamingClient {
  getTrack(trackId: string, preferredQuality?: AudioQuality): Promise<TrackMetadata>;
  searchCatalog(query: string, types: SearchEntityType[], limit?: number): Promise<SearchCatalogResponse>;
  createPlaylist(request: CreatePlaylistRequest): Promise<{ playlistId: string; version: number }>;
  modifyPlaylistTracks(playlistId: string, request: ModifyPlaylistTracksRequest): Promise<{ version: number; trackCount: number }>;
  getRecommendations(seedTrackIds: string[], seedArtistIds: string[], limit?: number): Promise<TrackMetadata[]>;
  reportPlayback(report: PlaybackReportEvent): Promise<PlaybackReportResponse>;
}`;

const getTrackExample = `GET /api/v1/tracks/trk_9b8f2a1c HTTP/1.1
Host: api.spotify.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "track_id": "trk_9b8f2a1c",
  "title": "Bohemian Rhapsody",
  "artist": {
    "id": "art_queen_01",
    "name": "Queen"
  },
  "album": {
    "id": "alb_opera_1975",
    "title": "A Night at the Opera",
    "cover_url": "https://cdn.spotify.com/covers/alb_opera_1975.jpg"
  },
  "duration_ms": 354000,
  "stream_url": "https://cdn.spotify.com/audio/trk_9b8f2a1c/320.ogg?sig=...&exp=...",
  "preview_url": "https://cdn.spotify.com/preview/trk_9b8f2a1c.mp3",
  "available_qualities": ["24kbps", "96kbps", "160kbps", "320kbps"],
  "loudness_normalization_gain_db": -6.2
}`;

const searchExample = `GET /api/v1/search?q=bohemian+rhapsody&type=track,artist,album&limit=10 HTTP/1.1
Host: api.spotify.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "tracks": [
    {
      "track_id": "trk_9b8f2a1c",
      "title": "Bohemian Rhapsody",
      "artist": { "id": "art_queen_01", "name": "Queen" },
      "duration_ms": 354000
    }
  ]
}`;

const playlistTracksExample = `POST /api/v1/playlists HTTP/1.1
Host: api.spotify.com
Authorization: Bearer <token>
Content-Type: application/json

{
  "name": "Rock Classics",
  "description": "Essential rock tracks",
  "is_public": true
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "playlist_id": "ply_rock_01",
  "version": 1
}

POST /api/v1/playlists/ply_rock_01/tracks HTTP/1.1
Host: api.spotify.com
Authorization: Bearer <token>
Content-Type: application/json

{
  "track_ids": ["trk_9b8f2a1c", "trk_3a7b9c"],
  "operation": "append",
  "expected_version": 1
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "playlist_id": "ply_rock_01",
  "track_count": 2,
  "version": 2
}

# Stale version collision scenario (concurrent collaborator edit)
POST /api/v1/playlists/ply_rock_01/tracks HTTP/1.1
Host: api.spotify.com
Authorization: Bearer <token>
Content-Type: application/json

{
  "track_ids": ["trk_killer_queen"],
  "operation": "insert_after",
  "anchor_track_id": "trk_9b8f2a1c",
  "expected_version": 1
}

HTTP/1.1 409 Conflict
Content-Type: application/json

{
  "error": "version_conflict",
  "message": "Playlist version mismatch (current version is 2). Refetch latest tracks and retry.",
  "current_version": 2
}

GET /api/v1/playlists/ply_rock_01/tracks?offset=0&limit=50 HTTP/1.1
Host: api.spotify.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "items": [
    { "position": 10, "track_id": "trk_9b8f2a1c" },
    { "position": 20, "track_id": "trk_3a7b9c" }
  ],
  "total": 2
}`;

const getRecommendationsExample = `GET /api/v1/recommendations?seed_tracks=trk_9b8f2a1c,trk_3a7b9c&seed_artists=art_queen_01&limit=30 HTTP/1.1
Host: api.spotify.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "tracks": [
    {
      "track_id": "trk_killer_queen",
      "title": "Killer Queen",
      "artist": { "id": "art_queen_01", "name": "Queen" },
      "similarity_score": 0.94
    }
  ]
}`;

const reportPlaybackExample = `POST /api/v1/playback/report HTTP/1.1
Host: api.spotify.com
Authorization: Bearer <token>
Content-Type: application/json

{
  "event_id": "evt_9b8f2a1c_4f2b_1710000000",
  "track_id": "trk_9b8f2a1c",
  "duration_listened_ms": 32000,
  "completed": false,
  "device_id": "dev_mobile_4f2b",
  "session_id": "sess_89a12c",
  "quality": "320kbps",
  "timestamp": 1710000000
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "accepted": true,
  "event_id": "evt_9b8f2a1c_4f2b_1710000000",
  "processing_status": "pending"
}`;

const rankingsHistoryExample = `GET /api/v1/rankings/history?category=pop&date=2026-03-01&limit=10 HTTP/1.1
Host: api.spotify.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "category": "pop",
  "date": "2026-03-01",
  "rankings": [
    { "rank": 1, "track_id": "trk_9b8f2a1c", "stream_count": 14200000 }
  ]
}`;

const tracksSchema = `CREATE TABLE tracks (
    track_id        BIGINT PRIMARY KEY AUTO_INCREMENT, -- Internal surrogate primary key
    public_id       VARCHAR(32) NOT NULL UNIQUE,       -- String-safe external API ID (e.g. 'trk_9b8f2a1c')
    title           VARCHAR(256) NOT NULL,
    artist_id       BIGINT NOT NULL,
    album_id        BIGINT NOT NULL,
    duration_ms     INT NOT NULL,
    genre           VARCHAR(64),
    release_date    DATE,
    popularity      INT DEFAULT 0,                     -- 0-100
    explicit        BOOLEAN DEFAULT FALSE,
    audio_features  JSON,                              -- tempo, key, energy, etc.
    cdn_path        VARCHAR(512),
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_artist (artist_id),
    INDEX idx_album (album_id)
    -- No FULLTEXT index: text search is served by Elasticsearch, fed by CDC.
    -- The UNIQUE constraint on public_id already creates its lookup index.
);

CREATE TABLE artists (
    artist_id       BIGINT PRIMARY KEY AUTO_INCREMENT,
    public_id       VARCHAR(32) NOT NULL UNIQUE,       -- String-safe external ID (e.g. 'art_queen_01')
    name            VARCHAR(256) NOT NULL,
    bio             TEXT,
    image_url       TEXT,
    follower_count  BIGINT DEFAULT 0,
    genre           VARCHAR(64)
);

CREATE TABLE albums (
    album_id        BIGINT PRIMARY KEY AUTO_INCREMENT,
    public_id       VARCHAR(32) NOT NULL UNIQUE,       -- String-safe external ID (e.g. 'alb_opera_1975')
    title           VARCHAR(256) NOT NULL,
    artist_id       BIGINT NOT NULL,
    cover_url       TEXT,
    release_date    DATE,
    track_count     INT DEFAULT 0
);`;

const userLibrarySchema = `-- Idempotent user library keying around user_id + item_type + item_id
CREATE TABLE user_library (
    user_id     UUID,
    item_type   TEXT,        -- 'track', 'album', 'artist', 'playlist'
    item_id     TEXT,        -- String-safe external ID (e.g. 'trk_9b8f2a1c')
    added_at    TIMESTAMP,
    PRIMARY KEY ((user_id), item_type, item_id)
);

-- Time-bucketed listen history to prevent unbounded partition growth (>100MB)
CREATE TABLE listen_history (
    user_id         UUID,
    day_bucket      TEXT,        -- 'YYYY-MM-DD' bucket to bound partition size under 100MB
    listened_at     TIMESTAMP,
    track_id        TEXT,        -- String-safe external ID (e.g. 'trk_9b8f2a1c')
    duration_ms     INT,
    completed       BOOLEAN,
    context_type    TEXT,        -- 'playlist', 'album', 'radio', 'search'
    context_id      TEXT,
    PRIMARY KEY ((user_id, day_bucket), listened_at)
) WITH CLUSTERING ORDER BY (listened_at DESC)
  AND default_time_to_live = 7776000;  -- 90 days`;

const playlistsSchema = `CREATE TABLE playlists (
    playlist_id     UUID PRIMARY KEY,
    owner_id        UUID,
    name            TEXT,
    description     TEXT,
    is_public       BOOLEAN,
    follower_count  INT,
    cover_url       TEXT,
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP
);

-- version and track_count are STATIC columns, stored once per partition. That puts them in the
-- same partition and table as the rows they guard, so one conditional batch can check the
-- version and write the track rows atomically (Cassandra rejects conditional batches that span tables).
CREATE TABLE playlist_tracks (
    playlist_id     UUID,
    position        INT,         -- Sparse gap indexing (e.g. 10, 20, 30) with local renumbering
    track_id        TEXT,        -- String-safe external ID (e.g. 'trk_9b8f2a1c')
    added_by        UUID,
    added_at        TIMESTAMP,
    version         INT STATIC,  -- Authoritative version counter for optimistic concurrency
    track_count     INT STATIC,
    PRIMARY KEY (playlist_id, position)
);`;

const s3AudioFilesYaml = `# S3 object storage layout for multi-bitrate audio assets
bucket: "spotify-audio"
key_pattern: "/{track_id}/{quality}.ogg"
objects:
  - path: "/{track_id}/24.ogg"
    bitrate: "24 kbps"
    format: "OGG Vorbis"
    target: "Ultra-low bandwidth cellular or preview"
  - path: "/{track_id}/96.ogg"
    bitrate: "96 kbps"
    format: "OGG Vorbis"
    target: "Default cellular streaming tier"
  - path: "/{track_id}/160.ogg"
    bitrate: "160 kbps"
    format: "OGG Vorbis"
    target: "Standard Wi-Fi streaming tier"
  - path: "/{track_id}/320.ogg"
    bitrate: "320 kbps"
    format: "OGG Vorbis"
    target: "High fidelity premium tier"
  - path: "/{track_id}/preview.mp3"
    duration: "30 seconds"
    format: "MP3"
    target: "Unauthenticated catalog browsing preview"`;

const redisRecoCacheYaml = `# Redis cache layout for pre-computed user recommendations
key_pattern: "reco:{user_id}:{feed_type}"
data_type: "LIST"
item_type: "track_id (public string ID, e.g. trk_9b8f2a1c)"
ttl_seconds: 604800  # 7 days (refreshes on weekly batch generation)
example_key: "reco:usr_8921a:discover_weekly"
retrieval_command: "LRANGE reco:{user_id}:discover_weekly 0 29"`;

const kafkaTopicsYaml = `# Kafka event topics, partition keys, and consuming services
topics:
  - topic: "playback-events"
    partitions: 128
    partition_key: "user_id"
    retention: "7 days"
    target_consumer: "Flink royalty aggregation, duration qualification, and deduplication"
  - topic: "royalty-events"
    partitions: 64
    partition_key: "artist_id"
    retention: "30 days"
    target_consumer: "Royalty Ledger Database writer and financial payout settlement"
  - topic: "listen-history"
    partitions: 128
    partition_key: "user_id"
    retention: "90 days"
    target_consumer: "Cassandra listen_history writer (bucketed) and Spark recommendation batch pipeline"`;

const kafkaEventDesign = `# Playback event bus topic specifications and consumer topology
topics:
  playback_events:
    name: "playback-events"
    partitions: 128
    partition_key: "user_id (guarantees per-user FIFO ordering)"
    retention: "7 days (replay window, the Royalty Ledger is the audit record)"
    replication_factor: 3
    min_insync_replicas: 2
    producers:
      - "Playback Report Ingestion API (receives durable client uploads backed by local device buffer)"
    consumers:
      - name: "Flink royalty-aggregation"
        idempotency: "Authoritative idempotency deduplicates retried uploads using immutable event_id"
        deduplication: "Reports for one play share the key (user_id, track_id, session_id, timestamp of the play start). Their durations are summed, and the aggregate closes after 5 minutes without a new report"
        validation: "summed duration_listened_ms >= 30000 per play required for royalty qualification"
        fraud_filter: "Bot velocity tracking and repeat-loop detection"
        dead_letter_queue: "playback-events-dlq after 3 retries"
        lag_alert_threshold: "Consumer lag > 300 seconds pages on-call"

  royalty_events:
    name: "royalty-events"
    partitions: 64
    partition_key: "artist_id"
    producers:
      - "Flink royalty-aggregation (emits only validated, fraud-cleared, royalty-qualified streams)"
    consumers:
      - "Royalty Ledger Database Writer"
      - "ClickHouse Listening Analytics"

  listen_history:
    name: "listen-history"
    partitions: 128
    partition_key: "user_id"
    producers:
      - "Playback Service (track start, skip, and completion events)"
    consumers:
      - "Cassandra listen_history Writer (writes to time-bucketed user partitions)"
      - "Spark Recommendation Batch Pipeline"

execution_paths:
  synchronous: "Client requests track metadata, receives signed CDN URL, and starts playback upon first playable audio (< 200 ms under normal networks)"
  asynchronous: "Client flushes durable playback events while the API responds with 202 Accepted ('pending'), and downstream Flink validates >=30s listens to emit qualified royalty events (2B daily streams, ~23K/sec on average and ~310K/sec at the peak)"`;

const rangeRequestsHttpExample = `GET /audio/trk_9b8f2a1c/320.ogg HTTP/1.1
Host: cdn.spotify.com
Range: bytes=0-262143
User-Agent: SpotifyMobile/8.8.0

HTTP/1.1 206 Partial Content
Content-Range: bytes 0-262143/14160000
Content-Length: 262144
Content-Type: audio/ogg
Cache-Control: public, max-age=31536000, immutable
ETag: "trk_9b8f2a1c_320_p0"`;

const rangeRequestsExplainYaml = `# HTTP byte-range streaming mechanics vs monolithic downloads
range_request_rationale:
  byte_to_duration_math: "At 256 kbps, 1 second of audio is 32 KB, so a 5-second chunk is 160 KB. At 320 kbps a second is 40 KB, so the 256 KB range in the example below is about 6.6 seconds, close to the 5-second design chunk"
  seek_index: "The same second sits at a different byte offset in each tier, so track metadata carries a small per-tier index from time to byte offset, and a scrub to 3:00 looks up the offset instead of guessing"
  startup_latency_reconciliation: "Playback begins as soon as initial frame headers and first playable data arrive, targeting < 200 ms time-to-first-playable-audio on normal networks rather than waiting for a full 5-second chunk"
  steady_state_buffering: "Once playback begins, the client issues sequential 5-second range requests in the background, maintaining a 30 to 60 second steady-state buffer"
  arbitrary_seeking: "When a user scrubs to 3:00, the player directly requests the byte offset corresponding to 3:00 without downloading earlier audio"
  egress_cost_control: "When users skip tracks after 30 seconds, only audio buffered to date is transferred from CDN edge nodes"
  fault_tolerance: "Network dropouts resume downloading from the exact last byte received without restarting the song"

client_prefetch_policy:
  concurrency_model: "While playing chunk N, dispatch background HTTP range requests for chunk N+1"
  headroom_target: "Maintain 30 to 60 seconds of buffered audio ahead of current playhead"
  degradation_threshold: "If buffer headroom falls below 10 seconds, downshift to lower bitrate tier (such as 320 kbps down to 160 kbps)"`;

const adaptiveBitrateExplainYaml = `# Adaptive bitrate mechanics for audio streaming based on network probing
bandwidth_measurement:
  heuristic: "Client calculates effective throughput as chunk_size divided by download_time"
  switching_ladder:
    - condition: "Measured throughput exceeds 500 kbps"
      stream_target: "320 kbps (Very High fidelity tier)"
    - condition: "Measured throughput between 200 kbps and 500 kbps"
      stream_target: "160 kbps (High quality default tier)"
    - condition: "Measured throughput between 100 kbps and 200 kbps"
      stream_target: "96 kbps (Normal quality cellular tier)"
    - condition: "Measured throughput falls below 100 kbps"
      stream_target: "24 kbps (Low quality preview tier or pause to rebuffer)"

switching_invariants:
  transition_boundary: "Quality shifts occur strictly at chunk boundaries and never mid-chunk"
  decoder_continuity: "Each tier is a separate Vorbis file with its own headers, so the player starts a new decoder with the next file's headers at the chunk boundary, with tiers aligned so the switch has no audible gap, and never switches mid-chunk"
  listener_experience: "The user experiences subtle acoustic refinement without audible gaps or playback stalls"

pre_encoded_catalog_storage:
  stored_variants_per_track:
    - "{track_id}/24.ogg"
    - "{track_id}/96.ogg"
    - "{track_id}/160.ogg"
    - "{track_id}/320.ogg"
  caching_profile: "CDN edge PoPs cache pre-encoded files, and popular tracks reach very high hit ratios on every tier"
  architectural_tradeoff:
    dynamic_transcoding: "Adds latency to initial chunk delivery and prevents efficient CDN edge caching"
    static_pre_encoding: "Trading inexpensive S3 storage for deterministic latency and optimal edge cacheability"`;

const shuffleAlgorithmCode = `// Spotify dithered shuffle algorithm to avoid artist clustering
interface QueueTrack {
  id: string;
  artistId: string;
  genre: string;
}

function shuffleInPlace<T>(items: T[]): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}

export function ditheredShuffle(tracks: QueueTrack[]): QueueTrack[] {
  // 1. Group tracks by artist to prevent consecutive clustering
  const artistMap = new Map<string, QueueTrack[]>();
  for (const track of tracks) {
    const group = artistMap.get(track.artistId) ?? [];
    group.push(track);
    artistMap.set(track.artistId, group);
  }

  // 2. Distribute each artist's songs evenly across the total queue length
  const total = tracks.length;
  const positioned: { track: QueueTrack; position: number }[] = [];

  for (const [, group] of artistMap.entries()) {
    const interval = total / group.length;
    const offset = Math.random() * interval; // random start so artists do not all lead the queue
    shuffleInPlace(group); // order inside one artist is random
    group.forEach((track, index) => {
      // 3. Apply bounded random jitter (+/- 0.2 interval) to avoid rigid predictability
      const jitter = (Math.random() - 0.5) * (interval * 0.4);
      positioned.push({ track, position: offset + index * interval + jitter });
    });
  }

  // 4. Sort by jittered position to produce balanced, human-perceived randomness
  positioned.sort((a, b) => a.position - b.position);
  return positioned.map((item) => item.track);
}`;

const shuffleAlgorithmYaml = `# Comparison of naive random shuffle vs Spotify dithered shuffle
fisher_yates_naive_random:
  implementation: "Pure uniform permutation of queue elements"
  flaw: "Produces statistical clusters where tracks by the same artist play consecutively"
  user_perception: "Users perceive consecutive artist tracks as non-random behavior"

spotify_dithered_shuffle:
  step_1: "Group tracks by artist and shuffle the tracks inside each group"
  step_2: "Calculate equal interval spacing across the entire queue length, with a random start offset per artist"
  step_3: "Apply bounded random jitter (+/- 0.2 interval, matching the code) to prevent rigid repetition"
  step_4: "Sort tracks by their jittered coordinates to establish final queue order"
  outcome: "Evenly distributed artists and moods matching human expectations of randomness"`;

const collaborativePlaylistExplainYaml = `# Collaborative playlist mutation models, concurrency resolution, and multi-region writes
concurrency_conflict_scenario:
  initial_state: ["Track A", "Track B", "Track C", "Track D"]
  user_1_action: "Insert 'Track X' at index 2 (zero-based, between Track B and Track C)"
  user_2_action: "Remove the element at index 2 (aiming to delete 'Track C')"
  index_based_failure:
    step_1: "User 1 write executes first: ['Track A', 'Track B', 'Track X', 'Track C', 'Track D']"
    step_2: "User 2 removes index 2: accidentally deletes newly inserted 'Track X' instead of intended 'Track C'"

intent_based_anchor_resolution:
  principle: "Mutations reference relative track identifiers rather than volatile absolute array indices"
  user_1_mutation: "INSERT track_id='Track X' AFTER anchor_id='Track B'"
  user_2_mutation: "DELETE track_id='Track C'"
  deterministic_reconciliation:
    primary_result: "['Track A', 'Track B', 'Track X', 'Track D']"
    orphaned_anchor_fallback: "If anchor 'Track B' is deleted prior to insertion, append 'Track X' to playlist tail"

positional_indexing_strategy:
  sparse_gaps: "Positions use sparse integer gaps (10, 20, 30, 40) so insertions (e.g. 15) avoid re-indexing neighboring tracks"
  gap_exhaustion_handling: "When repeated insertions between adjacent tracks exhaust available integer gaps, the service locally renumbers a bounded window of adjacent items or falls back to fractional/lexicographic ordering"

optimistic_concurrency_and_multi_region:
  home_write_region: "Each playlist is assigned an authoritative home write region where all mutation requests are routed"
  optimistic_locking_flow:
    step_1: "Client reads playlist state and its authoritative version (e.g., version 2)"
    step_2: "Client submits mutation with expectedVersion: 2"
    step_3: "Home region executes one conditional batch on the playlist partition (UPDATE playlist_tracks SET version = 3 WHERE playlist_id = ? IF version = 2, plus the track row writes). Version is a static column, so the check and the writes share a partition and commit atomically"
    step_4: "If the condition holds, the batch applies the positional track delta and the new version together. A lightweight transaction costs about four round trips, so one playlist sustains only a few edits per second, which is fine for humans and not for bots"
    step_5: "On version conflict, abort mutation, return 409 Conflict, and prompt the client to refetch latest state, re-anchor, and retry"
  cross_region_replication: "Committed updates asynchronously replicate to follower Cassandra clusters for low-latency read caching without split-brain anomalies"
  realtime_fanout: "API Gateway pushes JSON playlist patches over active WebSockets to synchronize connected viewers"`;

const streamCountingExplainYaml = `# Stream qualification criteria, fraud mitigation, durable delivery, and royalty settlement
stream_qualification_rules:
  minimum_playback_duration_ms: 30000
  authentication_requirement: "Authenticated user session required (unauthenticated previews excluded)"
  fraud_clearance: "Must pass real-time automated bot and streaming farm detection"

ingestion_and_processing_stages:
  stage_1_client_durable_buffer:
    resilience_model: "Client logs events to an encrypted local SQLite/LevelDB event buffer with an immutable event_id"
    retry_policy: "Dispatches retryable asynchronous uploads with exponential backoff, ensuring network failures never silently drop royalty events"
    synchronous_ack:
      status: "202 Accepted"
      response: "accepted: true, event_id: evt_..., processing_status: pending"
      semantics: "Server explicitly does not claim royalty_eligible: true synchronously, as qualification occurs downstream"
    payload:
      event_id: "evt_9b8f2a1c_4f2b_1710000000"
      track_id: "trk_9b8f2a1c"
      duration_listened_ms: 32000
      quality: "320kbps"
      device_id: "dev_mobile_4f2b"
      session_id: "sess_89a12c"
      timestamp: 1710000000
  stage_2_event_stream:
    broker: "Apache Kafka topic 'playback-events'"
    partition_key: "user_id to guarantee in-order delivery per listener"
  stage_3_flink_stream_processing:
    idempotency_and_deduplication: "Authoritative idempotency deduplicates retried uploads using immutable event_id, kept in Flink state for 7 days (about 14B ids, roughly 220 GB when each id is stored as a 16-byte hash). Reports for one play share the play key (user_id, track_id, session_id, play start timestamp), and a session window that closes after 5 minutes without a report sums their durations. A repeat of the same song later in the session has a new start time, so it counts as a new play"
    duration_verification: "Validates that the summed duration_listened_ms for a play is >= 30000 before qualifying it as a payable stream, and emits at most one royalty event per play key"
    fraud_mitigation:
      velocity_rule: "A single device cannot produce more than 120 qualifying streams per hour (30 s each), so anything above that is flagged outright and sustained high rates go to review"
      loop_detection: "Detect repeated track play loops exceeding 100 iterations from identical subnets"
      hardware_fingerprinting: "Reject simulated emulators and known scraper user-agents"
    aggregation_sink: "Emit hourly counts to PostgreSQL and publish qualified streams to Kafka 'royalty-events'"
  stage_4_financial_settlement:
    frequency: "Nightly Spark batch writes daily per-territory counts to the ledger, and a monthly run applies the pro-rata split once the revenue pool is known"
    pro_rata_formula: "artist_payment = (artist_streams / total_platform_streams) * net_territory_revenue_pool"
    ledger_persistence: "Write finalized debits and credits to immutable Royalty Ledger DB"

device_handoff_reconciliation:
  scenario: "User starts listening on smartphone and transfers stream to laptop via Spotify Connect"
  resolution: "The playback session_id and the play start timestamp travel with the handoff, so reports from the phone and the laptop share one play key. Flink sums their durations, counts one stream once the total reaches 30 seconds, and never double counts"`;

const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "18-music-streaming",
  quickCard: {
    kind: "hld",
    archetype: "A read-heavy audio delivery problem where bytes bypass app servers through CDN range requests, and a durable client buffer plus Kafka keeps royalty counts exact.",
    decisions: [
      { choice: "Pre-encoded OGG Vorbis tiers at 24, 96, 160 and 320 kbps", why: "Static files stay edge-cacheable with deterministic latency, and the client picks the tier, so no transcoding sits on the playback path." },
      { choice: "Range requests on 5-second chunks behind signed CDN URLs", why: "Playback starts on the first playable frames while a 30 to 60 second buffer builds, and app servers never touch audio bytes." },
      { choice: "Cassandra playlists with sparse positions and a version counter", why: "Gaps like 10, 20, 30 avoid rewriting rows, and a conditional update on `expectedVersion` rejects stale collaborator edits." },
      { choice: "Client SQLite buffer, 202 Accepted, then Kafka and Flink", why: "Retries reuse an immutable `event_id`, and Flink dedupes then qualifies only listens of at least 30 seconds." },
    ],
    numbers: [
      { label: "peak bandwidth, 50M concurrent listeners", value: "12.8 Tbps" },
      { label: "shield requests at a 10% edge miss", value: "~1M req/sec" },
      { label: "baseline stream ingestion rate", value: "~23K streams/sec" },
      { label: "tap to first audio, normal network", value: "< 200 ms" },
    ],
    failures: [
      { what: "A viral album release overwhelms the CDN origin", fix: "Warm the top 1,000 tracks to edge PoPs before launch, let origin shields absorb misses, and throttle non-premium bitrates to 96 kbps." },
      { what: "Index-based playlist edits delete the wrong track", fix: "Anchor each mutation to a track id and commit with `expectedVersion`. A stale write gets 409, refetches and retries." },
      { what: "Royalty pipeline lags after a New Year's Eve spike", fix: "Scale Flink task managers and Kafka partitions, and serve the royalty dashboard with an explicit data staleness header." },
    ],
    followUps: [
      "How does a phone hand playback to a laptop without double counting the royalty stream?",
      "What breaks first at 10x listeners, and how do you protect the origin?",
      "How do offline downloads work, and when does the DRM license expire?",
    ],
  },
  stars: 3,
  category: "media-streaming",
  difficulty: "easy",
  companies: ["Spotify", "Apple", "Amazon", "Netflix"],
  apiErrorDomains: ["queue"],
  relatedConcepts: [
    "16-cdn-and-edge-delivery",
    "12-caching-patterns-and-invalidation",
    "09-sharding-and-partitioning",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "18-music-streaming",
    targetLevel: "staff",
    sheetGuidance: {
      arch25: "Separate the playback path (CDN byte-range streaming of pre-encoded files) from metadata (MySQL catalog, Cassandra playlists). State 50M concurrent listeners at peak, 10M chunk requests per second, and 12.8 Tbps of edge bandwidth.",
      arch50: "Add offline sync with short-lived signed download URLs, Spotify Connect device sessions in Redis, and the playback-events Kafka pipeline that qualifies 30 second listens for royalties.",
      arch75: "Staff level: size the codec ladder (~1.17 PB across four tiers), the shield tier (1M requests per second at a 10% miss sizing case), and Flink for about 310K plays per second at the peak against 23K per second on average, and explain what breaks first at 10x.",
    },
    preamble: {
      prompt: "Design Spotify for on-demand music streaming with search, playlists, offline downloads, and cross-device playback supporting 200M DAU, 100M tracks, and a peak of 50M concurrent listeners.",
      clarifyingQuestions: [
        {
          question: "Do we need adaptive streaming manifests like HLS, or can the client pick from pre-encoded files?",
          why: "Audio at 24 to 320 kbps is small enough that four pre-encoded files per track and plain HTTP range requests are simpler than manifests. The same files stay edge-cacheable at 12.8 Tbps, and a client chooses a tier from measured throughput at chunk boundaries.",
        },
        {
          question: "How many playlists and collaborators are there, and do collaborative edits need to be real time?",
          why: "Playlists are about 100M partitions in this sizing, and a shared playlist needs a rule for concurrent edits. Anchored inserts plus a version check give deterministic merges without OT, at the price of a few edits per second per playlist.",
        },
        {
          question: "What does offline mode promise, and how often must a device check in?",
          why: "A 50 song playlist is about 250 MB at 5 MB per song, so downloads must resume. A device-bound license that must be renewed every 30 days limits how long a cancelled subscriber can keep listening.",
        },
        {
          question: "How exact must stream counts be, and who pays based on them?",
          why: "Counts drive royalties, so a lost event is lost money for an artist and a duplicate is overpayment. That forces a durable client buffer, an immutable event_id, and downstream deduplication, with the 30 second rule evaluated off the playback path.",
        },
      ],
      inScope: [
        "Range-request audio delivery, bitrate ladder, and the first-audio latency budget",
        "CDN edge and origin shield sizing, including the miss-rate sizing case",
        "Playlist storage in Cassandra with anchored inserts and version checks",
        "Offline downloads with device-bound licenses",
        "Spotify Connect device sessions in Redis",
        "The playback to royalty pipeline through Kafka and Flink",
      ],
      outOfScope: [
        "Recommendation and home feed ranking models, covered in Recommendation System and Video Recommendation Engine",
        "Live chat and real-time text comments, covered in Live Comments System",
        "DRM license server internals and key exchange cryptography",
        "Podcast ingestion internals such as RSS polling and ad insertion, covered in Podcast Delivery Platform",
      ],
      assumptions: [
        "200M DAU playing 10 songs each, so 2B plays per day and about 23K streams per second on average",
        "A 50M concurrent peak, which is about 13x the 3.7M average, used to size egress, and about 310K stream starts per second at that peak",
        "100M songs at 5 MB reference, 500 TB in one tier or about 1.17 PB across four OGG Vorbis tiers (24, 96, 160, 320 kbps)",
        "12.8 Tbps of edge bandwidth, 10M chunk requests per second at the edge, and a 10% miss sizing case that sends ~1M requests per second to the shield tier",
      ],
    },
    probes: [
      {
        question: "Walk me through how audio gets from the catalog to the speaker, and where the 200 ms to first audio goes.",
        answer: "App servers never touch audio bytes. The client asks the API for track metadata, which returns a signed CDN URL for the chosen tier, then pulls the file with HTTP range requests. At 256 kbps a second of audio is 32 KB, so a 5-second chunk is 160 KB. To start in under 200 ms on a warm connection, the player decodes as soon as the first frames arrive instead of waiting for a full chunk. Metadata takes about 50 ms and the first range comes from a nearby edge. The player then keeps requesting 5-second ranges until it holds 30 to 60 seconds of buffer. Seeking works because track metadata carries a small per-tier index from time to byte offset, since the same second sits at a different byte offset in each tier. Gapless playback prefetches the first 5 seconds of the next track near the end of the current one. A cold connection with DNS and TLS takes longer, so the SLO is stated for a warm one.",
        level: "senior",
      },
      {
        question: "Two collaborators edit one playlist at the same time. One inserts a track, the other deletes one. How do you avoid deleting the wrong song?",
        answer: "Index-based edits break because an insert shifts every later index, so a delete aimed at index 2 hits the newly inserted track. Instead each mutation names a track, either insert after track X or delete track Y. Positions are sparse integers (10, 20, 30), so an insert between two tracks takes 15 and rewrites nothing, and when a gap is used up the service renumbers a bounded window of neighbours. Every mutation carries expectedVersion and goes to the playlist's home region. There a lightweight transaction on a static version column checks and bumps the version in one batch with the row writes, which works because the version and the track rows share a partition. A stale writer gets 409, refetches and retries. If the anchor was deleted meanwhile, the track is appended at the tail. A lightweight transaction costs about four round trips, so one playlist handles only a few edits per second, which is why a viral playlist is rate-limited and not allowed to hold its partition hostage.",
        level: "senior",
      },
      {
        question: "How do offline downloads work, and what stops a cancelled subscriber from listening forever?",
        answer: "The client requests a short-lived signed CDN URL for the chosen tier and downloads with resumable range requests that checkpoint on disconnect. The file is stored encrypted, and a device-bound license token decides whether it can be decrypted. The token expires after 30 days, and the app refreshes it on reconnect, which also re-checks the subscription, so a cancelled user loses access at the next expiry. A 50 song playlist at 5 MB per song is 250 MB, and a per-device cap of 10 GB for standard users bounds the storage. Sync diffs the server playlist against the local copy, so only missing or changed songs download. If 5% of the 2B daily plays correspond to download or refresh requests, that is about 100M requests per day, or roughly 1,200 per second, which is small next to streaming. The trade-off is the 30 day window itself. A shorter window cuts abuse but strands travellers.",
        level: "senior",
      },
      {
        question: "How does a play become a royalty payment exactly once, even with retries and a phone-to-laptop handoff?",
        answer: "The client writes each report to a local SQLite buffer with an immutable event_id and uploads with exponential backoff, so a network failure never drops a report. The API validates the token, writes to the playback-events topic, partitioned by user_id, and returns 202 with processing_status pending. It never claims royalty eligibility, because that is decided downstream. Flink deduplicates by event_id, keeps those ids in state for 7 days (about 14B ids, roughly 220 GB when each id is stored as a 16-byte hash), and groups reports by a play key of user, track, session and play start time. It sums their durations and emits one royalty event once the total reaches 30 seconds, then applies fraud rules. A Connect handoff keeps the session id and start time, so the phone's 20 seconds and the laptop's 20 seconds add up to one qualifying stream and not two. A repeat of the same song later in the session has a new start time, so it counts as a new play. The failure mode is a report arriving after the 7 days of state, which a nightly reconciliation against the ledger catches.",
        level: "senior",
      },
      {
        question: "How do Spotify Connect and single-stream enforcement work, and what if two devices both think they are active?",
        answer: "Each device registers with the Device Session Service and sends a heartbeat. Redis holds session:{user}:active with the device_id that is decoding audio, a hash of device payloads, and a sorted set scored by last heartbeat, so a reaper removes devices with no heartbeat for 60 seconds using one range delete. A transfer is a compare-and-set on the active key with a generation number, and the target device is told over its WebSocket or MQTT connection and resumes at the exact millisecond offset. CDN range tokens carry the device_id, and the service refuses to issue tokens to a non-active device on a standard account, so a stale device stops at the next chunk. If the compare-and-set loses a race, the loser is told it is no longer active. Redis is a cache of liveness and not an authority for billing, so losing it only makes devices reregister.",
        level: "senior",
      },
      {
        question: "Why 4 tiers at 24, 96, 160 and 320 kbps, what does that cost in storage, and how do you keep it affordable?",
        answer: "A single 128 kbps file would waste cellular data and sound poor on good headphones, and live transcoding would add latency and defeat edge caching. Four pre-encoded OGG Vorbis files per track cost 24 + 96 + 160 + 320 = 600 kbps against the 256 kbps reference, so 2.34x the 500 TB reference, about 1.17 PB before replication. The client picks a tier from measured throughput (above 500 kbps takes 320, 200 to 500 takes 160, 100 to 200 takes 96, below that 24) and switches only at chunk boundaries. About 30K new tracks per day at roughly 11.7 MB each is around 10 TB per month of growth. Long-tail tracks, such as those under 1,000 plays a month, move to S3 Infrequent Access or Glacier Instant Retrieval, which still serve a read in milliseconds, and original masters sit in a deep archive for re-encoding. Glacier Flexible Retrieval is not acceptable for playable audio, because a restore takes minutes to hours.",
        level: "staff",
      },
      {
        question: "Size the CDN. What does 12.8 Tbps mean for edge, shield, and origin?",
        answer: "The 50M concurrent listeners at a blended 256 kbps are 12.8 Tbps, and in 5-second chunks of 160 KB they make 10M requests per second at the edge. The steady-state target is a 95% edge hit ratio, but we size the shield and origin for a 10% miss, which is 1M requests per second and about 1.28 Tbps. That case is a viral release or a PoP failure, and it is the one that hurts. Regional origin shields collapse misses for the same chunk from many edges into one fetch, so S3 sees well below 1M requests per second. Files are immutable and keyed by track and bitrate, so they carry Cache-Control max-age 31536000 immutable and never need invalidation. Before a big release, the top 1,000 tracks are warmed to edge PoPs. A multi-CDN setup with DNS failover covers an edge provider failure. The cost anchor is 2B plays x 5 MB = 10 PB a day, which at an illustrative $0.02 per GB is about $200K a day, so hit ratio is a cost lever as much as a latency one.",
        level: "staff",
      },
      {
        question: "The royalty pipeline averages 23K events per second. What do you actually provision for?",
        answer: "The average hides the peak. At 50M concurrent listeners and about 160 seconds per song there are around 310K stream starts per second, so playback-events is sized for that, which is about 2.4K events per second on each of its 128 partitions. Producers use acks=all with min.insync.replicas 2 so a 202 is only returned after the event is durable. Flink needs enough parallelism to keep up with the peak and to drain a backlog faster than it arrives, and consumer lag above 300 seconds pages on-call. The 7 day Kafka retention gives a replay window if Flink is down. The royalty ledger writer is idempotent on the play key, so replays cannot double pay. The incident to plan for is a New Year's Eve spike, handled by scaling Flink task managers and partitions, while the dashboard shows an explicit staleness header. The trade-off is cost, since over-provisioning for a 13x peak that lasts hours is expensive, and a lag of minutes is acceptable because royalties settle monthly.",
        level: "staff",
      },
      {
        question: "The catalog serves metadata for every play start. Do you shard MySQL?",
        answer: "Not at first. 100M tracks at roughly 1 KB each is about 100 GB, which fits one primary with read replicas, and writes are tiny, around 30K new tracks a day. The read side is the issue, because playback starts reach about 310K per second at peak. A hot set of popular tracks is small, so an in-process cache plus Redis absorbs nearly all reads, and the database sees only misses. Release day stampedes are handled with request coalescing and jittered TTLs. Elasticsearch gets updates through CDC from MySQL, so search is eventually consistent by a second or two, which is fine for a catalog. The sharding trigger is write volume or size growth that a single primary cannot back up, and neither is near. Sharding earlier would add cross-shard joins between tracks, albums and artists for no benefit.",
        level: "staff",
      },
      {
        question: "What breaks first at 10x, which is 500M concurrent streams?",
        answer: "That figure is a capacity exercise, since it exceeds the DAU, but it shows where the design bends. Edge bandwidth becomes 128 Tbps and 100M chunk requests per second. At the same 10% miss rate the shield tier would see 10M requests per second and about 12.8 Tbps, so the shield and origin egress break first, and the CDN bill breaks with them. The remedies are a higher hit ratio through larger edge storage for popular tracks, popularity-based TTLs, and caches deployed inside ISP networks. The second break is playback-events at about 3.1M events per second, which needs roughly ten times the partitions and Flink parallelism. The catalog database stays fine behind caches. Cassandra playlists scale by adding nodes, since partitions are independent.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Monolith with Direct S3 Streaming (under 1M DAU)",
        description: "A single service serves catalog metadata from PostgreSQL and streams audio files directly from S3. Playlists live in JSONB columns without CDN caching or offline mode, which proves the core catalog and playback mechanics first.",
        components: [
          "Monolith (catalog and playback API)",
          "PostgreSQL (songs, artists, playlists)",
          "S3 (audio file storage)",
          "Client-side buffer manager",
        ],
        trigger: "Song start latency exceeds 2 seconds and S3 egress costs spike at 100K concurrent listeners.",
      },
      {
        phase: "Phase 2: CDN and Service Decomposition (1M to 50M DAU)",
        description: "CloudFront CDN sits in front of S3 with four pre-encoded bitrates. The monolith splits into Music Catalog, Playlist in Cassandra, Search in Elasticsearch, and Device Session services in Redis. Kafka playback events feed the royalty aggregation pipeline.",
        components: [
          "CloudFront CDN with S3 origin",
          "Cassandra (playlists and listen history)",
          "Elasticsearch (catalog search)",
          "Redis (device sessions, Spotify Connect)",
          "Kafka (playback-events feeding Flink royalty pipeline)",
        ],
        trigger: "Peak concurrency approaches the 50M design point (12.8 Tbps, 10M chunk requests per second), playlist writes saturate PostgreSQL, and users require offline downloads.",
      },
      {
        phase: "Phase 3: Global Multi-Region Architecture (50M to 200M DAU)",
        description: "Multi-CDN deployment with origin shields, offline synchronization with device-bound license tokens, Redis recommendation caching, ClickHouse listening analytics, and an immutable Royalty Ledger DB. Long-tail tracks tier to S3 Infrequent Access or Glacier Instant Retrieval to control the ~1.17 PB multi-variant catalog.",
        components: [
          "Multi-CDN with regional origin shields",
          "Offline sync (signed CDN resumable downloads)",
          "Flink royalty aggregation (2B plays per day)",
          "Redis recommendation cache",
          "S3 storage tiering (Standard, Infrequent Access, Glacier Instant Retrieval)",
        ],
        trigger: "CDN egress costs become unsustainable without a tiered cache hierarchy, and royalty reporting demands exact play counts with an immutable audit trail.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Song start latency (tap to first audio)",
          target: "< 200 ms p99 (normal network, warm connection)",
          rationale: "The budget is about 50 ms for metadata, one range request to a nearby edge, and decoding of the first frames, since the player does not wait for a full 5-second chunk.",
        },
        {
          metric: "Playback continuity (rebuffer rate)",
          target: "< 0.1% of listening sessions",
          rationale: "At 50M concurrent listeners, even a 0.1% rebuffer rate disrupts 50,000 users simultaneously.",
        },
        {
          metric: "CDN cache hit ratio",
          target: "> 95%",
          rationale: "At 12.8 Tbps total bandwidth (10M chunk requests/sec), a 5% miss routes 500K requests/sec and 640 Gbps to the shield tier. Capacity is planned for 10% (1M requests/sec) so a viral release does not take the origin down.",
        },
        {
          metric: "Catalog search p99",
          target: "< 100 ms",
          rationale: "Elasticsearch serves search for 200M DAU, and autocomplete at an assumed 30B queries per day is about 350K queries per second.",
        },
        {
          metric: "Royalty pipeline lag",
          target: "< 300 seconds consumer lag",
          rationale: "Royalties settle daily and monthly, so minutes of lag cost nothing as long as no event is lost and the lag is visible.",
        },
      ],
      incidents: [
        {
          scenario: "Viral album release overwhelms CDN origin",
          detection: "Origin egress surges 10x, the cache hit ratio drops below 80%, and song start latency exceeds 2 seconds.",
          mitigation: "Trigger proactive CDN warming prior to release, rely on origin shields to absorb miss bursts, and temporarily throttle non-premium bitrates to 96 kbps.",
        },
        {
          scenario: "Playlist service hot partition on collaborative playlist",
          detection: "Cassandra p99 write latency on a single playlist_id partition exceeds 500 ms.",
          mitigation: "Rate-limit rapid reorder operations, batch position updates client-side, and cap collaborator edits per second, since each edit is a lightweight transaction.",
        },
        {
          scenario: "Royalty pipeline lag after New Year's Eve spike",
          detection: "Consumer lag on playback-events passes the 300 second alert and then exceeds 1 hour while Flink checkpoints struggle to complete.",
          mitigation: "Scale Flink task managers horizontally, increase Kafka partition counts, and serve the royalty dashboard with an explicit data staleness header. The 7 day retention leaves room to catch up.",
        },
        {
          scenario: "Device session store loses state",
          detection: "Heartbeat registrations drop to zero and Connect transfers fail.",
          mitigation: "Devices reregister on their next heartbeat. Playback in progress is unaffected, because audio flows from the CDN and not through the session store.",
        },
      ],
      costDrivers: [
        "CDN egress dominates at 12.8 Tbps peak. An illustrative $0.02 per GB across 2B daily streams averaging 5 MB is 10 PB a day, so about $200K a day.",
        "S3 storage holds ~1.17 PB across four pre-encoded variants, growing by about 10 TB per month from roughly 30K new tracks a day, with Infrequent Access and Glacier Instant Retrieval for the long tail.",
        "Cassandra stores about 100M playlist partitions and 18 TB of listen history (about 54 TB with 3 replicas).",
        "Elasticsearch hosts 100M song documents and serves autocomplete at an assumed 30B queries per day.",
      ],
      multiRegion: "Audio objects in S3 are replicated across regions with S3 cross-region replication, and the MySQL catalog replicates asynchronously to regional read replicas. CDN PoPs serve audio close to users, so playback is effectively active-active, which suits immutable files. Each playlist has a home write region where conditional updates run, and committed changes replicate asynchronously across Cassandra data centers for local reads. The royalty pipeline runs in one primary region with daily settlement exports to rights-holder systems, because a single ordered ledger avoids cross-region conflicts.",
    },
  },
  title: "Design a Music Streaming Service (Spotify)",
  order: 18,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by asking your interviewer about catalog browsing, on-demand playback, playlist management, and offline download scope. Recommendations and royalty tracking serve as common architectural follow-ups.
          </p>
          <ul>
            <li><strong>Stream music</strong>: Play songs on demand with continuous gapless playback.</li>
            <li><strong>Search</strong>: Search across tracks, artists, albums, genres, and lyrics.</li>
            <li><strong>Playlists</strong>: Create, edit, share, and follow personal, editorial, and algorithmic playlists.</li>
            <li><strong>Library</strong>: Save songs, albums, and artists to a user&apos;s personal library.</li>
            <li><strong>Recommendations</strong>: Deliver personalized recommendations such as Discover Weekly, Daily Mix, and Release Radar.</li>
            <li><strong>Social</strong>: Follow friends, monitor live listening activities, and contribute to collaborative playlists.</li>
            <li><strong>Offline mode</strong>: Download encrypted songs for playback without network connectivity.</li>
            <li><strong>Podcasts</strong>: Stream and download audio podcast episodes.</li>
            <li><strong>Queue management</strong>: Control playback queues with smart dithered shuffle and repeat.</li>
            <li><strong>Cross-device playback</strong>: Seamlessly transfer playback between active devices using Spotify Connect.</li>
          </ul>
          <p className="text-sm text-muted mt-2">
            Scope alignment: Podcasts and social listening share underlying audio delivery primitives (HTTP range streaming, CDN edge caching, and Kafka event ingestion). Specialized podcast features (such as RSS polling and dynamic server-side ad stitching) and real-time friend activity feeds reuse these shared platform primitives while their dedicated domain internals are explored in focused companion designs.
          </p>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>
            Your interviewer will care most about playback startup latency and gapless streaming continuity. CDN placement for audio chunks follows directly from serving a global user base.
          </p>
          <ul>
            <li><strong>Low latency startup</strong>: Achieve time-to-first-playable-audio under 200 ms on normal networks with a warm connection by decoding initial audio frames immediately, while concurrently buffering ahead using 5-second range requests to maintain a steady-state buffer.</li>
            <li><strong>High availability</strong>: 99.99% uptime for core audio streaming and catalog discovery paths.</li>
            <li><strong>Scalability</strong>: Scale to 500M registered users, 200M DAU, 100M catalog tracks, and a 50M concurrent listener peak.</li>
            <li><strong>Smooth playback</strong>: Eliminate buffering interruptions under standard network conditions through adaptive prefetching.</li>
            <li><strong>Content protection</strong>: Enforce digital rights management (DRM) to prevent unauthorized stream ripping and file extraction.</li>
            <li><strong>Global distribution</strong>: Deliver low-latency audio worldwide through geo-distributed CDN edge locations.</li>
            <li><strong>Personalization freshness</strong>: Update recommendation feeds and discovery playlists on weekly and daily cadences.</li>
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
          <p>
            Run this math before sizing the CDN infrastructure. Catalog size, concurrent listener volume, and target audio bitrates establish egress bandwidth and metadata storage requirements. The 50M concurrent peak is about 13 times the average, so egress and the CDN are sized for the peak, and the Kafka pipeline is sized for the roughly 310K stream starts per second that peak produces, not for the 23K daily average.
          </p>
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
            <p className="text-sm text-muted">
              In the room: separate discovery and browse queries from audio playback delivery early in the interview.
            </p>
          </div>
          <p>
            Walk your interviewer through the architecture by separation of concerns. We decouple catalog metadata from audio streaming delivery because they exhibit fundamentally different caching profiles. Song metadata and playlists reside in relational and NoSQL stores with dedicated search indexing, whereas audio files are stored in object storage and streamed through CDN edge PoPs using HTTP range requests. Listening history feeds an offline batch recommendation pipeline, while playback events stream asynchronously into Apache Kafka for royalty calculation.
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
            We examine each building block across the architecture, covering audio delivery first, followed by catalog storage, session registries, and asynchronous processing pipelines.
          </p>

          <section>
            <h3>Audio Streaming Architecture</h3>
            <p>
              Audio playback is CDN-backed with chunked HTTP range requests so that application API servers remain completely decoupled from the audio byte transfer path.
            </p>
            <ol>
              <li>The client requests song metadata from the API server, which validates access and returns track metadata along with a CDN signed URL for the requested bitrate.</li>
              <li>The client downloads audio chunks incrementally from the nearest CDN edge node using HTTP range requests rather than streaming a single monolithic file. The player begins decoding immediately upon receiving initial playable audio data and builds a steady-state buffer of 30 to 60 seconds ahead in the background.</li>
              <li><strong>Gapless playback</strong>: The client engine prefetches the initial 5 seconds of the subsequent track while the current song is finishing its final bars.</li>
              <li><strong>Crossfade transitions</strong>: The playback engine overlaps the trailing decibels of the current song with the rising audio curve of the next song based on user preferences.</li>
              <li><strong>Audio codec format</strong>: Tracks are pre-encoded in OGG Vorbis across four fixed bitrates (24, 96, 160, and 320 kbps) to support diverse network conditions.</li>
              <li><strong>Loudness normalization</strong>: ReplayGain metadata adjusts track gain client-side to ensure consistent perceived loudness across albums without re-encoding masters.</li>
            </ol>
          </section>

          <section>
            <h3>Music Catalog Service</h3>
            <p>
              The catalog service owns song, artist, and album metadata, serving a read-heavy workload that is aggressively cached across edge layers and in-memory stores.
            </p>
            <ul>
              <li>It maintains the authoritative master database for all songs, albums, artists, genres, and associated copyright metadata.</li>
              <li><strong>Ingestion pipelines</strong>: Record labels and digital distributors submit tracks and metadata through automated batch ingestion workflows with format validation.</li>
              <li><strong>Relational hierarchies</strong>: Models structured relationships linking songs to albums and artists, tagging tracks with genres, and connecting remix or featured artist references.</li>
              <li><strong>Database topology</strong>: 100M tracks at about 1 KB each is only about 100 GB, so one MySQL primary per region with multi-AZ read replicas is enough, and writes are tiny (about 30K new tracks a day). Reads, which reach about 310K playback starts per second at peak, are absorbed by an in-process cache and Redis. Sharding would add cross-shard joins between tracks, albums and artists and is deferred until size or write volume demands it.</li>
            </ul>
          </section>

          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <p>
              The search service maintains an inverted index in Elasticsearch that is populated asynchronously from authoritative MySQL catalog writes via change data capture (CDC), providing fast full-text discovery with eventual consistency.
            </p>
            <ul>
              <li>Provides full-text search across tracks, artists, albums, user playlists, and podcast episodes.</li>
              <li><strong>Query capabilities</strong>: Supports fuzzy matching (such as mapping &quot;bettles&quot; to &quot;Beatles&quot;), instantaneous prefix autocomplete, and did-you-mean spell correction.</li>
              <li><strong>Indexed document fields</strong>: Indexes title, artist name, album name, genre, synchronized lyrics where available, and popularity scores.</li>
              <li><strong>Search ranking function</strong>: Combines BM25 text relevance scores with global track popularity multipliers and recency decay curves.</li>
            </ul>
          </section>

          <section>
            <h3>Playlist Service</h3>
            <p>
              Playlists exhibit write-light and read-heavy access patterns, making them suitable for cache-aside architectures layered over distributed columnar storage.
            </p>
            <ul>
              <li><strong>Personal playlists</strong>: Created and modified by individual users, stored partitioned by user and playlist identifiers in Cassandra.</li>
              <li><strong>Collaborative playlists</strong>: Shared playlists where multiple authorized collaborators append, remove, and reorder songs using optimistic concurrency controls. Each playlist has an authoritative <code>version</code>, stored as a static column in the same Cassandra partition as its track rows. Mutations route to the playlist&apos;s authoritative home write region: read version, submit mutation with <code>expectedVersion</code>, run one conditional batch (a lightweight transaction) that checks the version and writes the track rows together, and replicate asynchronously to follower read regions. When gaps in sparse position ordering (10, 20, 30) become exhausted, the service locally renumbers a bounded window of neighboring tracks.</li>
              <li><strong>Algorithmic playlists</strong>: Dynamic collections generated by the recommendation engine, including Discover Weekly, Daily Mix, and Release Radar.</li>
            </ul>
          </section>

          <section>
            <h3>Recommendation Engine: Deep Dive</h3>
            <p>
              Recommendations are pre-computed offline and cached in memory so that machine learning inference never blocks the synchronous audio playback path.
            </p>
            <h4>Collaborative Filtering</h4>
            <p>
              The system analyzes collective user activity through both user-user filtering (identifying listeners with similar playback patterns) and item-item filtering (connecting tracks frequently co-listened across sessions). Alternating Least Squares (ALS) matrix factorization decomposes the sparse user-song interaction matrix into latent preference vectors.
            </p>
            <h4>Content-Based Filtering</h4>
            <p>
              Deep learning models analyze raw audio features including tempo, musical key, acoustic energy, danceability, and acousticness. These acoustic profiles combine with genre classifications and artist graph metadata to recommend acoustically similar tracks regardless of existing stream volume.
            </p>
            <h4>Production Recommendation Ensemble</h4>
            <p>
              The recommendation stack blends multiple algorithmic signals into a coherent candidate generation pipeline:
            </p>
            <ul>
              <li><strong>Audio embeddings</strong>: Convolutional neural networks analyze raw spectrogram waveforms to generate 128-dimensional acoustic embedding vectors for new and cold-start tracks.</li>
              <li><strong>Natural language processing on playlists</strong>: Word2Vec-style sequence models treat playlists as sentences and tracks as words to learn implicit contextual similarities.</li>
              <li><strong>Knowledge graph traversal</strong>: Multi-hop graph networks capture relationships between artists, record labels, collaborators, and shared genres.</li>
              <li><strong>Multi-armed bandit exploration</strong>: The system deliberately introduces unfamiliar tracks to balance exploitation of known user preferences with ongoing taste discovery.</li>
            </ul>
            <p>
              Offline Apache Spark batch jobs pre-compute the top 100 candidate recommendations per user and populate Redis clusters, allowing client feed requests to be served in under 50 milliseconds.
            </p>
          </section>

          <section>
            <h3>Spotify Connect (Cross-Device Playback)</h3>
            <p>
              Cross-device playback handoff relies on a centralized session registry so that audio state transfers smoothly between hardware endpoints without re-buffering delays.
            </p>
            <ul>
              <li>Every connected device (mobile phone, desktop client, smart speaker, web player) maintains an active registration with the Device Session Service.</li>
              <li>The user interface renders an active device selector allowing the user to redirect audio streams dynamically across local and remote hardware.</li>
              <li><strong>Transfer protocol</strong>: The controlling device issues a transfer command to the API Gateway, which notifies the target device over an open WebSocket or MQTT connection. The target device immediately resumes chunked streaming from the exact millisecond offset.</li>
              <li><strong>Bidirectional control</strong>: Any authenticated client can act as a remote control, adjusting volume, scrub positions, and playback queues on the active hardware target.</li>
            </ul>
          </section>

          <section>
            <h3>Device Session Service</h3>
            <p>
              The device session service tracks all active hardware endpoints per account, coordinating real-time Connect transfers while enforcing concurrency boundaries.
            </p>
            <ul>
              <li>It maintains the active hardware state per account to distinguish between passive controllers and the single active streaming endpoint.</li>
              <li><strong>Redis session store</strong>:
                <ul>
                  <li><code>session:{"{user_id}"}:active</code> stores the <code>device_id</code> of the hardware currently receiving and decoding audio bytes.</li>
                  <li><code>session:{"{user_id}"}:devices</code> is a Redis hash of device payloads (type and human-readable name), and <code>session:{"{user_id}"}:seen</code> is a sorted set scored by last heartbeat time.</li>
                </ul>
              </li>
              <li>When playback transfers to a new device, the service updates the active key and dispatches an asynchronous notification to the destination hardware over MQTT or WebSocket.</li>
              <li>If a device fails to transmit a heartbeat for 60 seconds, a background reaper removes every entry in the sorted set scored older than 60 seconds and deletes the matching hash fields. A transfer is a compare-and-set on the active key with a generation number.</li>
              <li>The service strictly enforces single-stream playback policies for standard accounts by validating the active key before issuing CDN range tokens to a new device.</li>
            </ul>
          </section>

          <section>
            <h3>Playback and Royalty Pipeline</h3>
            <p>
              Royalty accounting is processed asynchronously where playback events flow through distributed Kafka topics before feeding financial ledger systems.
            </p>
            <p>
              The streaming pipeline tracks every listened second to power user analytics, billboard charts, and rights-holder royalty disbursements:
            </p>
            <ol>
              <li>The client writes playback events to a local durable SQLite buffer on the device. An asynchronous background worker transmits periodic retryable reports to <code>POST /api/v1/playback/report</code> with an immutable <code>event_id</code>, <code>track_id</code>, <code>duration_listened_ms</code>, completion status, bitrate quality, <code>device_id</code>, and <code>session_id</code>. If a network request fails, the client retries with exponential backoff, ensuring network dropouts never silently lose royalty records. Live audio decoding remains completely asynchronous and decoupled from ingestion.</li>
              <li>The API Gateway validates tokens, acknowledges the upload with an HTTP 202 status indicating pending processing (<code>accepted: true, event_id: ..., processing_status: &apos;pending&apos;</code>), and produces the event to the Kafka topic <code>playback-events</code>, partitioned by <code>user_id</code> to maintain sequential FIFO ordering. The synchronous API intentionally does not declare royalty eligibility prior to asynchronous processing.</li>
              <li>An Apache Flink stateful streaming job processes incoming event streams:
                <ul>
                  <li><strong>Deduplication and idempotency</strong>: Downstream processing is idempotent. Flink enforces authoritative idempotency using the immutable <code>event_id</code> to deduplicate retried uploads, while reports for one play share the key <code>(user_id, track_id, session_id, timestamp)</code>, and a session window that closes after 5 minutes without a report sums their durations, so a repeat of the song later in the session still counts as a new play.</li>
                  <li><strong>Duration validation</strong>: Enforces the industry standard rule requiring at least 30 seconds of playback for a play, summed across the reports that share one play key, before qualifying it as a payable stream.</li>
                  <li><strong>Fraud filtering</strong>: Identifies and filters bot behavior including inhuman velocities (a single device cannot produce more than 120 qualifying streams per hour), zero-skip loops, and rapid repeat plays from unverified accounts.</li>
                  <li><strong>Eligibility determination and enrichment</strong>: Once an event passes duration, deduplication, and fraud verification, Flink marks it as royalty-eligible, joins against catalog caches to append artist IDs and record label licensing terms, and emits to <code>royalty-events</code>.</li>
                </ul>
              </li>
              <li>Dedicated consumers of <code>royalty-events</code> distribute qualified records to PostgreSQL for hourly track counts, ClickHouse for the daily chart rankings and for high-cardinality listening analytics, and the authoritative Royalty Ledger Database for financial auditing and payout settlement.</li>
              <li>A nightly Spark job writes daily per-territory counts to the ledger, and a monthly Apache Spark batch job executes pro-rata calculations across the platform revenue pool, distributing royalties to record labels, publishers, and performing artists according to contractual ownership splits.</li>
            </ol>
            <AsciiDiagram diagram={playbackRoyaltyAscii} />
          </section>

          <section>
            <h3>Playback Event Bus (Kafka)</h3>
            <p>
              The event bus decouples event producers from consumers, buffering traffic spikes and establishing an immutable audit log for rights-holder reconciliation.
            </p>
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
          <p>
            The API design specifies contracts for track metadata retrieval, catalog search, playlist mutations with collaborative reordering, personalized recommendations, and asynchronous playback reporting.
          </p>

          <section>
            <h3>Client API Type Definitions</h3>
            <p>TypeScript domain interfaces defining audio models, playlist operations, and playback reporting structures:</p>
            <CodeBlock language="typescript" code={musicStreamingApiSignatures} />
          </section>

          <section>
            <h3>Get Track and Stream URL Endpoint</h3>
            <p>Fetches metadata and resolves the signed CDN byte-range URL for the requested audio asset:</p>
            <CodeBlock language="http" code={getTrackExample} />
          </section>

          <section>
            <h3>Search Catalog Endpoint</h3>
            <p>Executes multi-entity fuzzy search across tracks, artists, and albums:</p>
            <CodeBlock language="http" code={searchExample} />
          </section>

          <section>
            <h3>Playlist CRUD and Track Ordering Endpoints</h3>
            <p>Manages playlist creation and positional track insertions:</p>
            <CodeBlock language="http" code={playlistTracksExample} />
          </section>

          <section>
            <h3>Get Recommendations Endpoint</h3>
            <p>Retrieves candidate recommendations generated from seed tracks and artists:</p>
            <CodeBlock language="http" code={getRecommendationsExample} />
          </section>

          <section>
            <h3>Report Playback Beacon Endpoint</h3>
            <p>Transmits client playback metrics for royalty accounting and history tracking:</p>
            <CodeBlock language="http" code={reportPlaybackExample} />
          </section>

          <section>
            <h3>Historical Chart Rankings Endpoint</h3>
            <p>Fetches historical billboard rankings by category and date:</p>
            <CodeBlock language="http" code={rankingsHistoryExample} />
          </section>

          <section>
            <h3>Common Error Responses</h3>
            <p>Standardized error payloads returned during authentication or queue processing faults:</p>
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
          <p>
            The data layer separates relational catalog records, high-write Cassandra columnar tables for user libraries and playlists, and immutable S3 object storage for multi-bitrate audio chunks.
          </p>

          <section>
            <h3>MySQL: Song and Artist Catalog Metadata</h3>
            <p>Relational tables storing catalog items, indexed for relational joins and text search:</p>
            <CodeBlock language="sql" code={tracksSchema} />
          </section>

          <section>
            <h3>Cassandra: User Library and Listen History</h3>
            <p>Columnar storage partitioned by user ID with clustering columns for chronological retrieval:</p>
            <CodeBlock language="sql" code={userLibrarySchema} />
          </section>

          <section>
            <h3>Cassandra: Playlists and Positional Tracks</h3>
            <p>High-cardinality playlist partitions supporting rapid position lookups and reordering:</p>
            <CodeBlock language="sql" code={playlistsSchema} />
          </section>

          <section>
            <h3>S3: Multi-Bitrate Audio Storage Layout</h3>
            <p>Object storage key convention and bitrate ladder per catalog track:</p>
            <CodeBlock language="yaml" code={s3AudioFilesYaml} />
          </section>

          <section>
            <h3>Redis: Pre-Computed Recommendation Cache</h3>
            <p>In-memory cache structures storing weekly Discover lists with TTL expirations:</p>
            <CodeBlock language="yaml" code={redisRecoCacheYaml} />
          </section>

          <section>
            <h3>Kafka: Partition Topology Specifications</h3>
            <p>Topic partitioning strategies ensuring per-user ordering and consumer isolation:</p>
            <CodeBlock language="yaml" code={kafkaTopicsYaml} />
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
          <p>
            Audio streaming architectures must survive CDN edge outages, database failovers, and transient network disconnects without interrupting active playback.
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              {
                concern: "CDN edge failure",
                solution: "Deploy a multi-CDN strategy with automatic DNS routing to an alternate CDN or regional origin shield",
              },
              {
                concern: "Playback interruption",
                solution: "Client buffers 30 to 60 seconds ahead to absorb transient network drops without stuttering",
              },
              {
                concern: "Metadata database failure",
                solution: "Promote a read replica to primary while caches and client applications keep serving catalog records",
              },
              {
                concern: "Recommendation service outage",
                solution: "Fall back to pre-cached recommendations in Redis or default to global top-K popularity lists",
              },
              {
                concern: "Audio file corruption",
                solution: "Verify chunk SHA-256 checksums at ingest and pull from immutable master audio files in cold storage",
              },
            ]}
          />

          <section>
            <h3>Resilient Client Playback Controls</h3>
            <p>
              The client audio player implements defensive strategies to guarantee uninterrupted sound during degraded network conditions:
            </p>
            <ul>
              <li>The player downloads 30 to 60 seconds of audio ahead of the active playback scrub position.</li>
              <li>When CDN bandwidth degrades, the client adaptive bitrate algorithm steps down progressively across chunk boundaries from 320 kbps to 160 kbps and 96 kbps.</li>
              <li>If the network connection drops entirely, the player continues streaming from local buffer storage.</li>
              <li>Dedicated offline mode enables users to play pre-downloaded, DRM-licensed albums without any active cellular or Wi-Fi connection.</li>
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
          <p>
            Advanced system design interviews explore content identification, royalty distribution fairness, lossless compression codecs, offline cryptographic license checks, and cross-system architectural linkages.
          </p>

          <section>
            <h3>Audio Fingerprinting and Content Identification</h3>
            <p>
              When record labels and independent creators upload new tracks, the ingestion pipeline generates unique acoustic fingerprints to enforce licensing compliance and prevent copyright violations.
            </p>
            <ul>
              <li>The system computes robust acoustic hashes using Chromaprint or peak spectrogram landmarks to identify duplicate uploads, unauthorized covers, and modified audio masters.</li>
              <li>Ingestion workers compare new fingerprints against indexed rights catalogs to flag licensing conflicts before tracks publish to search indices.</li>
              <li>The same acoustic fingerprint index powers mobile recognition features allowing users to identify unknown songs playing in ambient environments.</li>
            </ul>
          </section>

          <section>
            <h3>Royalty Calculation and Settlement System</h3>
            <p>
              Royalty systems enforce strict financial auditing rules to convert raw stream events into legally compliant creator payouts.
            </p>
            <ul>
              <li>Every validated play with at least 30 seconds of listening qualifies for pro-rata royalty calculation.</li>
              <li><strong>Pro-rata pool model</strong>: The platform pools subscription and advertising revenues within each regional territory, allocating funds based on an artist&apos;s exact proportion of total qualified platform streams.</li>
              <li><strong>Audited data pipeline</strong>: Client play events stream through Kafka into stateful Apache Flink jobs that validate listens and write immutable accounting rows to the authoritative Royalty Ledger Database.</li>
            </ul>
          </section>

          <section>
            <h3>Audio Codecs and Transcoding Formats</h3>
            <p>
              Selecting the appropriate audio compression codec balances perceived acoustic quality, decoding CPU overhead on mobile devices, and CDN bandwidth expenditures.
            </p>
            <ul>
              <li><strong>Codec trade-offs</strong>: OGG Vorbis provides open royalty-free encoding for standard tiers, AAC ensures optimal hardware decoding across iOS devices, and FLAC provides lossless bit-for-bit fidelity.</li>
              <li><strong>High-fidelity lossless streaming</strong>: Uncompressed CD audio is 1,411 kbps and FLAC typically shrinks that to roughly half, so a lossless stream still costs about 2x to 3x the egress of a 320 kbps lossy stream.</li>
              <li><strong>Dynamic loudness normalization</strong>: Ingestion workers calculate ReplayGain metadata, enabling client decoders to maintain uniform sound pressure across disparate musical eras and mastering styles.</li>
            </ul>
          </section>

          <section>
            <h3>Offline Downloads and Content Protection</h3>
            <p>
              Offline mode enables authenticated users to download full audio files to local storage while enforcing strict DRM expiration policies.
            </p>
            <ul>
              <li>Downloaded tracks are retrieved via short-lived signed CDN download URLs backed by origin S3 and stored encrypted on the device filesystem using AES-128 or AES-256 encryption, with a per-device cap of 10 GB for standard users.</li>
              <li>Client applications acquire a device-bound DRM license token (renewed every 30 days via network check-in) governing local hardware decryption and active subscription entitlement verification.</li>
              <li>Native DRM integrations such as Google Widevine on Android and Apple FairPlay on iOS prevent extraction of raw audio streams from hardware decoders.</li>
              <li>The local storage manager monitors disk usage and automatically purges downloaded tracks that have not been played for over 30 days.</li>
            </ul>
          </section>

          <section>
            <h3>Playback Queue and Cross-Device Synchronization</h3>
            <p>
              The user&apos;s upcoming play queue, shuffle seeds, repeat settings, and elapsed playhead position are persisted server-side in Redis.
            </p>
            <ul>
              <li>Queue state synchronizes across client devices in near real-time using persistent WebSocket connections.</li>
              <li>When a user initiates Spotify Connect to hand off playback between hardware targets, the server transfers the full playback state to resume decoding at the identical millisecond offset.</li>
              <li>Collaborative queue sessions allow multiple users on the same Wi-Fi network to add tracks to a shared playback sequence.</li>
            </ul>
          </section>

          <section>
            <h3>Royalty Stream Aggregation Pipeline</h3>
            <p>
              Client devices record listening metrics to a local durable buffer and flush reports to the ingestion API, which writes them directly to the <code>playback-events</code> Kafka topic. Apache Flink validates that the summed listening time for a play reached at least 30 seconds, deduplicates retries via the immutable <code>event_id</code>, applies contractual record label splits, and publishes qualified streams to <code>royalty-events</code> before writing audit records to the authoritative Royalty Ledger Database for financial payouts. This workflow operates completely asynchronously so that live audio playback never waits on ledger writes. Authoritative event deduplication using the immutable <code>event_id</code>, paired with a 5-minute session window over the play key <code>(user_id, track_id, session_id, timestamp)</code>, prevents client retry inflation and duplicate beacons from skewing accounting totals.
            </p>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Music streaming shares large-scale media delivery and edge caching principles with <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming Platform (YouTube/Netflix)</Link> and <Link prefetch={false} href="/system-design/problems/64-podcast-delivery-platform" className="content-internal-link">Podcast Delivery Platform</Link>. Asynchronous event ingestion and stream deduplication closely mirror architectures explored in <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Distributed Message Broker</Link> and <Link prefetch={false} href="/system-design/problems/16-distributed-stream-processing" className="content-internal-link">Distributed Stream Processing</Link>. Hardware device session synchronization and presence tracking align with <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">User Presence System</Link>, while candidate generation connects to <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">Recommendation System</Link> and <Link prefetch={false} href="/system-design/problems/65-video-recommendation-engine" className="content-internal-link">Video Recommendation Engine</Link>. For foundational mechanics, explore <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link>, <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>, <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>, <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>, and <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-Minute Interview Strategy</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">
                  Prioritize CDN chunked delivery and catalog separation before exploring multi-region origin shields or ClickHouse listening analytics and immutable royalty ledgers.
                </p>
                <ul className="minute-cut-list">
                  <li>Functional and Non-Functional Requirements (3 min)</li>
                  <li>CDN Chunked Audio Delivery with Range Requests (7 min)</li>
                  <li>Catalog Metadata and Playlist Caching Architecture (6 min)</li>
                  <li>Asynchronous Royalty Stream Pipeline (5 min)</li>
                  <li>Pre-Computed Recommendation Serving Strategy (4 min)</li>
                </ul>
              </li>
              <li>Separate discovery and catalog browsing from audio playback delivery early in the discussion using <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>, emphasizing their fundamentally different latency and caching profiles.</li>
              <li>Detail chunked audio delivery through <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link> using HTTP range requests and adaptive bitrate stepping, explaining how 5-second chunk prefetching guarantees smooth playback under fluctuating mobile connectivity.</li>
              <li>Structure playlist and user library persistence across horizontally sharded Cassandra tables combined with Redis cache-aside layers referenced in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>.</li>
              <li>Walk through royalty stream aggregation using <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link> and stateful Flink workers to enforce the 30-second listening threshold and deduplicate client retries asynchronously, sized for about 310K plays per second at the peak.</li>
              <li>Explain that recommendations follow the candidate generation pattern explored in <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">Recommendation System</Link>, using offline Spark batch matrix factorization and Redis caching so ML inference never blocks the synchronous audio playback path.</li>
              <li>Address the common architectural anti-pattern of routing audio bytes through backend application servers, demonstrating that origin storage belongs in object storage shielded by multi-region CDN edge PoPs.</li>
              <li>Quantify aggregate network egress using <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>, calculating that 50M concurrent listeners streaming at 256 kbps generate 12.8 Tbps of peak edge throughput and roughly 10M chunk requests per second at 5-second intervals, with a 95% hit ratio as the target and the shield tier sized for a 10% miss, which is ~1M requests per second.</li>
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
          <p>
            Interviewers will probe your choices on streaming protocols, adaptive quality switching, shuffle randomness, and collaborative state reconciliation.
          </p>

          <section>
            <h3>Audio Streaming: How Chunks Are Delivered</h3>
            <p>
              Audio clients rely on HTTP byte-range requests to begin decoding immediately after downloading initial playable audio, eliminating the delay of monolithic file downloads:
            </p>
            <CodeBlock language="http" code={rangeRequestsHttpExample} />
            <CodeBlock language="yaml" code={rangeRequestsExplainYaml} />
            <AsciiDiagram diagram={rangeRequestsAscii} />
          </section>

          <section>
            <h3>Adaptive Bitrate for Audio</h3>
            <p>
              Unlike video streaming which uses complex HLS or DASH manifests with server-side packaging, audio streaming relies on lightweight client-side network probing to transition across pre-encoded variant files at chunk boundaries:
            </p>
            <CodeBlock language="yaml" code={adaptiveBitrateExplainYaml} />
          </section>

          <section>
            <h3>Shuffle Algorithm: Why Naive Random Is Wrong</h3>
            <p>
              True uniform random shuffles (such as Fisher-Yates) frequently produce consecutive clustering of songs by the same artist or genre, violating human expectations of randomness. Spotify implements a dithered shuffle algorithm that spaces artists evenly with small random offsets:
            </p>
            <CodeBlock language="typescript" code={shuffleAlgorithmCode} />
            <CodeBlock language="yaml" code={shuffleAlgorithmYaml} />
          </section>

          <section>
            <h3>Collaborative Playlist: Concurrency Challenges</h3>
            <p>
              When multiple users edit a shared playlist concurrently, index-based positional mutations lead to corrupted positions and inadvertent song deletions. Anchored mutations resolve conflicts deterministically:
            </p>
            <CodeBlock language="yaml" code={collaborativePlaylistExplainYaml} />
          </section>

          <section>
            <h3>Stream Counting for Royalty Payments</h3>
            <p>
              Accurate playhead measurement directly governs artist compensation. Streaming platforms require distributed event deduplication and fraud verification pipelines before qualifying a listen for payment:
            </p>
            <CodeBlock language="yaml" code={streamCountingExplainYaml} />
          </section>
        </div>
      ),
    },
  ],
};
