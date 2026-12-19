import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, dagPipelineAscii } from "./ascii";

const capacityRows = [
  { metric: "Daily Active Users (DAU)", calculation: "Given (product assumption)", value: "200M users" },
  { metric: "Videos watched / day", calculation: "200M DAU x ~6 videos / user", value: "1.2B views/day (~13,888 views/sec avg, ~50,000 views/sec peak)" },
  { metric: "Avg video duration", calculation: "Given (typical workload assumption)", value: "10 min" },
  { metric: "Average streaming bitrate", calculation: "Blended global average across resolutions and network profiles", value: "2.5 Mbps" },
  { metric: "Peak 1080p bitrate", calculation: "Baseline full-HD video profile (highest standard rendition)", value: "5 Mbps" },
  { metric: "Peak concurrent viewers", calculation: "Primary peak concurrency assumption (evening peak)", value: "25M viewers" },
  { metric: "Peak CDN edge egress bandwidth", calculation: "25M concurrent viewers x 5 Mbps peak bitrate", value: "125 Tbps" },
  { metric: "Peak origin egress bandwidth", calculation: "Logical origin-bound bandwidth before additional origin-shield coalescing: 125 Tbps x 5% edge miss", value: "6.25 Tbps" },
  { metric: "Daily CDN edge egress volume", calculation: "200M DAU x 1 hr/day x 2.5 Mbps blended bitrate", value: "225 PB/day (~6.75 EB/month)" },
  { metric: "Daily origin egress volume", calculation: "225 PB/day x 5% cache miss (logical upper bound before shield coalescing)", value: "11.25 PB/day (~337 PB/month)" },
  { metric: "Videos uploaded / day", calculation: "Given baseline workload (~5.8 uploads/sec avg, ~25 uploads/sec peak)", value: "500K uploads/day" },
  { metric: "Avg original video size", calculation: "10 min video at ~6.6 Mbps master ingest bitrate", value: "500 MB" },
  { metric: "Raw master storage / day", calculation: "500K uploads/day x 500 MB", value: "250 TB/day" },
  { metric: "Transcoded storage / day", calculation: "250 TB x 3 assumed encoded/packaged-media expansion factor covering rendition ladders, codecs, audio, and packaging overhead", value: "750 TB/day" },
  { metric: "Total new media storage growth", calculation: "250 TB raw masters + 750 TB packaged renditions", value: "1 PB/day (1,000 TB/day)" },
  { metric: "Existing catalog storage", calculation: "Cumulative multi-year video archive", value: "~1 EB (exabyte)" },
  { metric: "Transcoding baseline workload", calculation: "500K uploads/day x 10 min = 5M min/day ≈ 83,333 hours/day", value: "58 video-hours/min" },
  { metric: "Platform ingest capacity headroom", calculation: "Peak ingest capacity target (~8.6x average baseline workload)", value: "500 video-hours/min" },
  { metric: "Playback beacon ingestion rate", calculation: "25M peak viewers emitting heartbeats every 10 seconds", value: "2.5M events/sec" },
];

const ftRows = [
  { concern: "Upload failure", solution: "Resumable S3 multipart upload where the client retries from the last verified chunk with idempotent part numbers" },
  { concern: "Transcoding failure", solution: "Task-level retries on GOP-aligned chunks with dead-letter queue routing, with optional degraded publish of ready renditions while failed tiers retry" },
  { concern: "CDN edge failure", solution: "Anycast routing and DNS health checks redirect viewer traffic to adjacent healthy edge PoPs or alternate CDN providers" },
  { concern: "Origin failure", solution: "S3 cross-region replication with multi-region origin shield caches absorbing traffic during regional failover" },
  { concern: "Video corruption", solution: "End-to-end cryptographic checksum verification at each ingest and transcode stage, re-transcoding from preserved raw source on mismatch" },
  { concern: "Popularity surge", solution: "Predictive CDN pre-warming of manifests and initial segments, request coalescing at origin shield, and sharded counter buckets" },
];

const kafkaEventDesign = `# Kafka Event Bus Architecture for Video Ingestion and Telemetry
topics:
  video-uploaded:
    partitions: 64 # Partitioned by video_id: preserves sequential job dispatch per video
    retention_days: 7
    producers:
      - "Upload Service via MySQL Transactional Outbox + Debezium CDC (eliminates dual-write failure window)"
    consumers:
      - "DAG Scheduler / transcode worker fleet (initiates distributed transcode pipeline)"

  video-ready:
    partitions: 64 # Partitioned by video_id
    retention_days: 7
    producers:
      - "HLS/DASH packaging task (emitted only after all baseline renditions and manifests are durably committed in S3 and MySQL)"
    consumers:
      - "Video Metadata cache warmers"
      - "Elasticsearch indexer"
      - "CDN pre-warm worker"

  view-events:
    partitions: 512 # Partitioned by composite key (video_id:shard_bucket) to prevent viral video broker hotspots
    retention_hours: 24 # High-volume telemetry stream (2.5M events/sec peak)
    producers:
      - "Stateless Playback Beacon Ingestion API (client heartbeats sent every 10 seconds)"
    consumers:
      - "Apache Flink streaming job (deduplicates views, flushes approximate counts to Redis INCRBY, and writes durable records to Cassandra/ClickHouse)"
    deduplication: "Qualified view after 30 seconds watch time or 25% duration; unique view per (user_id, video_id) per 24-hour sliding window"

  search-index-updates:
    partitions: 32 # Partitioned by video_id
    producers:
      - "Debezium CDC connector on MySQL videos table (captures inserts, metadata updates, and deletion tombstones)"
    consumers:
      - "Elasticsearch synchronizer (asynchronously indexes or deletes documents within 2 seconds)"

operational_guarantees:
  replication_factor: 3
  min_insync_replicas: 2
  synchronous_path: "Upload negotiation -> S3 multipart direct upload -> atomic MySQL transaction (videos row + outbox_events row) -> HTTP 200/201"
  asynchronous_path: "MySQL CDC -> Kafka video-uploaded -> transcode pipeline -> S3 packaging -> video-ready -> search and CDN; playback beacons -> view-events -> Flink -> Redis and ClickHouse"`;

const videoApiSignatures = `// Core video streaming platform client contracts and service signatures
interface InitiateUploadRequest {
  title: string;
  fileSizeBytes: number;
  format: "mp4" | "mov" | "mkv";
}

interface InitiateUploadResponse {
  videoId: string;
  uploadId: string;
  partUploadUrls: { partNumber: number; uploadUrl: string }[];
  expiresInSeconds: number;
}

interface CompletePartItem {
  partNumber: number;
  etag: string;
}

interface CompleteUploadRequest {
  parts: CompletePartItem[];
}

interface CompleteUploadResponse {
  videoId: string;
  status: "processing";
}

interface UpdateMetadataRequest {
  title: string;
  description: string;
  tags: string[];
  category: string;
  visibility: "public" | "unlisted" | "private";
}

interface ManifestResponse {
  videoId: string;
  masterManifestUrl: string;
  thumbnailUrl: string;
  durationSeconds: number;
  // availableResolutions contains the 5 baseline renditions; 4K appears only when a native-4K source has successfully produced the optional 4K rendition.
  availableResolutions: ("240p" | "360p" | "480p" | "720p" | "1080p" | "4k")[];
  audioTracks: { language: string; codec: "aac" | "opus"; bitrateKbps: number }[];
}

interface PlaybackBeaconRequest {
  userId: string;
  videoId: string;
  sessionToken: string;
  watchDurationSeconds: number;
  playbackPositionSeconds: number;
  renderedQuality: "240p" | "360p" | "480p" | "720p" | "1080p" | "4k";
  deviceType: "mobile" | "desktop" | "tv";
}

interface DeleteVideoResponse {
  videoId: string;
  status: "removed";
  tombstone: true;
}

// Client streaming and upload service contracts
interface VideoStreamingService {
  initiateUpload(request: InitiateUploadRequest): Promise<InitiateUploadResponse>;
  completeUpload(videoId: string, request: CompleteUploadRequest): Promise<CompleteUploadResponse>;
  updateMetadata(videoId: string, metadata: UpdateMetadataRequest): Promise<{ status: "processing" | "ready" }>;
  deleteVideo(videoId: string): Promise<DeleteVideoResponse>;
  getStreamManifest(videoId: string): Promise<ManifestResponse>;
  sendPlaybackBeacon(beacon: PlaybackBeaconRequest): Promise<void>;
}`;

const uploadApiExample = `POST /api/v1/videos/upload-url HTTP/1.1
Host: api.streamplatform.com
Content-Type: application/json

{
  "title": "System Design in 10 Minutes",
  "file_size_bytes": 524288000,
  "format": "mp4"
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "video_id": "video-uuid",
  "upload_id": "s3-multipart-upload-xyz",
  "part_upload_urls": [
    { "part_number": 1, "upload_url": "https://s3.amazonaws.com/video-originals/video-uuid/part-1?signature=..." },
    { "part_number": 2, "upload_url": "https://s3.amazonaws.com/video-originals/video-uuid/part-2?signature=..." }
  ],
  "expires_in_seconds": 3600
}

POST /api/v1/videos/video-uuid/complete-upload HTTP/1.1
Host: api.streamplatform.com
Content-Type: application/json

{
  "parts": [
    { "part_number": 1, "etag": "\\"d41d8cd98f00b204e9800998ecf8427e\\"" },
    { "part_number": 2, "etag": "\\"0cc175b9c0f1b6a831c399e269772661\\"" }
  ]
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "video_id": "video-uuid",
  "status": "processing"
}

POST /api/v1/videos/video-uuid/metadata HTTP/1.1
Host: api.streamplatform.com
Content-Type: application/json

{
  "title": "System Design in 10 Minutes",
  "description": "Comprehensive high-level architecture walkthrough",
  "tags": ["system design", "tutorial"],
  "category": "education",
  "visibility": "public"
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "video_id": "video-uuid",
  "status": "processing"
}

DELETE /api/v1/videos/video-uuid HTTP/1.1
Host: api.streamplatform.com
Authorization: Bearer creator-session-token

HTTP/1.1 200 OK
Content-Type: application/json

{
  "video_id": "video-uuid",
  "status": "removed",
  "tombstone": true
}`;

const streamApiExample = `GET /api/v1/videos/video-uuid/manifest HTTP/1.1
Host: api.streamplatform.com
Authorization: Bearer session-token

HTTP/1.1 200 OK
Content-Type: application/json

{
  "manifest_url": "https://cdn.example.com/videos/video-uuid/master.m3u8?token=hmac-signature",
  "thumbnail_url": "https://cdn.example.com/videos/video-uuid/thumb.jpg",
  "duration_seconds": 600
}`;

const searchAndRecsApiExample = `GET /api/v1/search?q=system+design&type=video&sort=relevance HTTP/1.1
Host: api.streamplatform.com

HTTP/1.1 200 OK
Content-Type: application/json

{
  "query": "system design",
  "total_results": 14200,
  "results": [
    {
      "video_id": "video-uuid-1",
      "title": "System Design in 10 Minutes",
      "channel_id": "channel-101",
      "duration_sec": 600,
      "thumbnail_url": "https://cdn.example.com/videos/video-uuid-1/thumb.jpg"
    }
  ]
}

GET /api/v1/recommendations?limit=20 HTTP/1.1
Host: api.streamplatform.com
Authorization: Bearer session-token

HTTP/1.1 200 OK
Content-Type: application/json

{
  "recommendations": [
    {
      "video_id": "video-uuid-2",
      "title": "Kafka Internals Deep Dive",
      "score": 0.94
    }
  ]
}`;

const s3StorageStructure = `# S3 Bucket Hierarchy for Raw Masters and Packaged Assets
bucket_video_originals:
  structure: "/{video_id}/original.mp4"
  lifecycle: "Normally retained as raw source in Glacier Flexible Retrieval after 30 days for future codec re-transcoding; creator deletion, copyright takedown, or legal-erasure tombstones override normal retention and trigger permanent purge after the 30-day safety window"

bucket_video_transcoded:
  structure:
    - "/{video_id}/master.m3u8" # Master HLS manifest referencing variant playlists
    - "/{video_id}/manifest.mpd" # Master DASH manifest referencing adaptation sets
    - "/{video_id}/audio/playlist.m3u8" # Independent 128 Kbps AAC / Opus audio track
    - "/{video_id}/audio/segment_001.mp4"
    - "/{video_id}/240p/playlist.m3u8" # 240p (400 Kbps) video rendition
    - "/{video_id}/240p/segment_001.mp4"
    - "/{video_id}/360p/playlist.m3u8" # 360p (800 Kbps) video rendition
    - "/{video_id}/360p/segment_001.mp4"
    - "/{video_id}/480p/playlist.m3u8" # 480p (1.5 Mbps) video rendition
    - "/{video_id}/480p/segment_001.mp4"
    - "/{video_id}/720p/playlist.m3u8" # 720p (3 Mbps) video rendition
    - "/{video_id}/720p/segment_001.mp4"
    - "/{video_id}/1080p/playlist.m3u8" # 1080p (5 Mbps) video rendition
    - "/{video_id}/1080p/segment_001.mp4"
    - "/{video_id}/4k/playlist.m3u8" # Conditional 4K (15-20 Mbps, only if uploaded master is native 4K)
    - "/{video_id}/4k/segment_001.mp4"`;

const redisCacheDesign = `# Increment approximate real-time view counter (flushed from Flink 1-minute tumbling windows)
INCRBY views:{video_id} 42

# Cache video metadata for hot playback paths
HSET video:meta:{video_id} title "System Design in 10 Minutes" channel_id "1002" status "ready" manifest_url "https://cdn.example.com/videos/xyz/master.m3u8" thumbnail_url "https://cdn.example.com/videos/xyz/thumb.jpg"
EXPIRE video:meta:{video_id} 3600

# Rebuilding Redis counters on cache loss:
# 1. Query authoritative aggregated view counts from ClickHouse or Cassandra
# 2. SET views:{video_id} <authoritative_count> (retained Kafka events may also be replayed while available within the 24-hour window)`;

const kafkaTopicSummary = `topics:
  video-uploaded: "Emitted via MySQL Transactional Outbox + CDC to trigger distributed worker nodes for transcoding"
  video-ready: "Emitted once all baseline renditions and manifests are committed, notifying cache warmers and search"
  view-events: "High-throughput stream (partitioned by video_id:shard_bucket) ingesting 10s playback heartbeats into Flink"
  search-index-updates: "Captures MySQL CDC stream via Debezium to synchronize or tombstone Elasticsearch documents"`;

const commonApiErrors = buildApiErrors(["queue"], [
  "403 Forbidden (PLAYBACK_UNAUTHORIZED): expired CDN signature, invalid HMAC token, or geo-restricted content",
  "409 Conflict (INVALID_UPLOAD_STATE): multipart upload was already completed, aborted, or expired",
  "410 Gone (VIDEO_DELETED): video catalog asset was permanently removed by creator or copyright tombstone",
  "423 Locked (VIDEO_PROCESSING): transcoding pipeline has not yet completed baseline playback manifests",
]);
export const content: ProblemContent = {
  slug: "15-video-streaming-platform",
  quickCard: {
    kind: "hld",
    archetype: "A write-once, read-massively pipeline. Direct-to-S3 upload and parallel chunk transcoding feed a CDN with an origin shield, because egress is the main cost.",
    decisions: [
      { choice: "Pre-signed S3 multipart upload from the client", why: "Video bytes never cross API servers, and a failed 5 MB to 10 MB part retries without restarting the upload." },
      { choice: "MySQL transactional outbox plus Debezium CDC", why: "The `videos` row and outbox event commit atomically, then CDC publishes `video-uploaded`, closing the dual-write gap." },
      { choice: "Split at GOP and IDR keyframes into 4-second chunks", why: "Chunks transcode in parallel across the 5 renditions. Cutting at arbitrary byte offsets would corrupt temporal references." },
      { choice: "CMAF segments shared by HLS and DASH manifests", why: "One set of fMP4 segments serves both protocols, halving origin storage versus separate MPEG-TS and fMP4 copies." },
      { choice: "Origin shield with request coalescing behind the CDN", why: "Concurrent edge misses for one segment collapse into a few origin fetches, so a viral video cannot flood S3." },
    ],
    numbers: [
      { label: "peak concurrent viewers", value: "25M viewers" },
      { label: "peak CDN edge egress", value: "125 Tbps" },
      { label: "new uploads per day", value: "500K uploads/day" },
      { label: "playback start latency p95", value: "< 1.5s" },
    ],
    failures: [
      { what: "Cache miss storm on a new viral video", fix: "Enable origin shield, pre-warm the top 50 segments, extend segment TTL and rate-limit manifest requests per IP." },
      { what: "Transcode pool exhausted during an upload spike", fix: "Autoscale GPU workers, deprioritize re-transcodes and serve 720p-only for new uploads until the Kafka backlog clears." },
      { what: "One rendition fails while the others succeed", fix: "Retry only that task up to 3 times via a dead-letter queue, idempotent per video, rendition and chunk. Optionally publish the ready tiers." },
    ],
    followUps: [
      "How do you count views at 2.5M heartbeats per second without a hot row, and recover lost Redis counters?",
      "A creator deletes a video. What must happen so it stops playing everywhere?",
      "What changes if you add live streaming with LL-HLS and under 5 seconds of glass-to-glass latency?",
    ],
  },
  stars: 4,
  category: "media-streaming",
  difficulty: "medium",
  companies: ["Netflix", "Google", "Amazon", "Disney"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["16-cdn-and-edge-delivery", "03-network-protocols-http-grpc-websocket-dns", "04-scaling-0-to-1m-users", "31-system-design-interview-patterns", "38-multi-region-and-disaster-recovery"],
  seniorDepth: {
    slug: "15-video-streaming-platform",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "VOD-first YouTube and Netflix style architecture. Master HLS vs DASH segment models, canonical 5-rendition transcoding ladders, CDN edge caching with signed URLs and origin shielding, and view count aggregation without blocking playback.",
      arch50: "Add live streaming with LL-HLS, CENC DRM key delivery, per-title encoding ladders, and cold-start viral video hot-key mitigations on origin storage.",
      arch75: "Staff level: multi-CDN failover routing, egress cost modeling at 200M DAU scale, and migration strategies for encoding profiles without re-transcoding the full media library."
    },
    preamble: {
      prompt: "Design a video streaming platform like YouTube or Netflix. Users upload videos, the platform transcodes them into multiple quality levels, and viewers stream with adaptive bitrate playback. Support upload, playback, and view count analytics.",
      clarifyingQuestions: [
        {
          question: "Should the platform support VOD, live streaming, or both?",
          why: "VOD follows an ingest, transcode, and CDN edge caching workflow, whereas live streaming introduces RTMP or SRT ingest, low-latency segment publishing, and no full-file pre-transcoding."
        },
        {
          question: "What is the expected average video duration and daily upload volume?",
          why: "A 10-minute average across 500,000 uploads per day dictates an average ingest workload of 58 video-hours per minute, while sizing transcoding worker farms for a peak platform capacity headroom of 500 video-hours per minute."
        },
        {
          question: "Do we need digital rights management or are signed URLs sufficient?",
          why: "Premium subscription catalogs require Widevine or FairPlay license servers with CENC encryption, whereas user-generated platforms often rely on time-bounded pre-signed CDN cookies or URLs."
        },
        {
          question: "View counts: should updates be real-time or eventually consistent?",
          why: "Synchronous updates against a relational table cause database lock exhaustion on viral videos, making stream processing in Apache Flink and Redis serving accelerators the industry standard for low-latency display counts."
        }
      ],
      inScope: [
        "Video upload with resumable S3 multipart ingest and transactional outbox",
        "Adaptive bitrate playback (HLS and DASH with CMAF packaging)",
        "CDN edge delivery with edge signed URLs and origin shielding",
        "High-throughput view count aggregation pipeline (Kafka, Flink, Redis, Cassandra)",
        "Capacity estimation for storage growth and peak egress bandwidth",
        "Recommendation integration (candidate feed API and watch telemetry ingestion)"
      ],
      outOfScope: [
        "Recommendation ranking ML models and offline deep learning training pipelines (covered in Recommendation System and Video Recommendation Engine)",
        "Live chat and comments (covered in Live Comments System)",
        "Full DRM license server internals and key exchange cryptography",
        "Content moderation computer vision pipeline (covered in Content Moderation System)"
      ],
      assumptions: [
        "500K new uploads/day (~5.8/sec avg, ~25/sec peak), average 10 minutes duration, 1080p master source (~500 MB)",
        "Baseline transcode workload: 58 video-hours/minute, with 500 video-hours/minute platform peak ingest capacity headroom (~8.6x average)",
        "200M DAU, 25M peak concurrent viewers, 1 hour average watch time/day",
        "Platform SLOs: 99.99% metadata/control-plane API availability, 99.9% playback streaming success, < 0.5% rebuffer ratio, p95 startup latency < 1.5s (p99 < 2.0s)",
        "Canonical rendition ladder: 5 baseline video renditions (240p, 360p, 480p, 720p, 1080p) plus 1 independent 128 Kbps audio track, and conditional 4K produced only if source is native 4K",
        "Storage: 250 TB/day raw master ingest, 750 TB/day transcoded assets, 1 PB/day total new media growth before multi-region replication (~1 EB cumulative archive)",
        "Egress: 25M peak concurrent viewers x 5 Mbps = 125 Tbps peak CDN egress, 6.25 Tbps logical origin-bound bandwidth at 5% edge cache miss before origin-shield coalescing, and 225 PB/day (~6.75 EB/month) total edge egress"
      ]
    },
    probes: [
      {
        question: "Comparing HLS and DASH: how does adaptive bitrate streaming function in production?",
        answer: "HLS utilizes fragmented MP4 (fMP4) or legacy MPEG-TS segments accompanied by an m3u8 master playlist referencing variant playlists. DASH operates as an open ISO standard using an MPD manifest structured with Period and AdaptationSet descriptors. Both protocols expose a bitrate ladder where the client player monitors buffer occupancy and throughput to switch renditions dynamically. Native Apple ecosystems support HLS directly, while modern desktop browsers implement both HLS and DASH using Media Source Extensions (MSE) through JavaScript players such as hls.js and dash.js. Common Media Application Format (CMAF) standardizes fragmented MP4 media containers so a single set of media chunks can be referenced by both HLS and DASH manifests, saving significant origin storage. Segments range from 2 to 6 seconds to balance adaptation agility with HTTP request overhead. Player adaptation logic typically steps down quality when buffer occupancy drops below 5 seconds and steps up when buffer exceeds 15 seconds with verified bandwidth headroom, always switching at keyframe-aligned segment boundaries to ensure artifact-free playback.",
        level: "senior"
      },
      {
        question: "Walk through the transcoding pipeline for a 10-minute 1080p upload.",
        answer: "The client uploads raw video chunks directly to S3 via multipart upload. Once all parts are uploaded, the client calls the completion endpoint where the Upload Service atomically inserts a video row with status 'processing' and records an outbox event in MySQL. Debezium Change Data Capture reads the binlog and publishes a 'video-uploaded' event to Kafka, eliminating dual-write failure windows. A distributed workflow orchestrator dispatches tasks to GPU worker fleets. The pipeline demuxes audio and video, splits the video along Group of Pictures (GOP) and IDR keyframe boundaries into 4-second chunks, and transcodes them in parallel across the canonical 5 video renditions (240p, 360p, 480p, 720p, 1080p) while encoding an independent 128 Kbps AAC/Opus audio track. Dual codecs (H.264 for universal compatibility and HEVC or AV1 for high-efficiency devices) are generated. The packager encrypts segments via Common Encryption (CENC) and generates CMAF-compliant HLS and DASH manifests. Once all baseline renditions are durably written to S3 and metadata is committed, a 'video-ready' event is published to Kafka to trigger search indexing and CDN pre-warming.",
        level: "senior"
      },
      {
        question: "How do pre-signed URLs work at the CDN edge vs origin and DRM?",
        answer: "Three distinct security mechanisms protect the media lifecycle. For upload, the client obtains a short-lived S3 pre-signed multipart upload URL scoped strictly to the target object path with size and MIME type constraints, valid for 1 hour. For playback authorization, the API issues a time-bounded CDN signed URL or signed cookie containing an HMAC signature evaluated over a wildcard path such as /videos/{id}/*, which the CDN edge PoP verifies locally without contacting origin. For premium or licensed catalog content, Common Encryption (CENC AES-128 in CTR 'cenc' or CBC 'cbcs' mode) encrypts the media samples. The player acquires decryption keys by presenting an authenticated entitlement token to a dedicated DRM license server supporting Google Widevine, Apple FairPlay, or Microsoft PlayReady. This three-tier model prevents API gateways from proxying video payloads while ensuring secure edge delivery and cryptographic content protection.",
        level: "senior"
      },
      {
        question: "A video goes viral with 25M peak concurrent viewers: what breaks first in the system?",
        answer: "Origin egress and telemetry ingestion are the primary failure points if unmitigated. Without protection, millions of concurrent player requests for initial segments can exhaust origin network bandwidth. The architecture protects origin storage through CDN edge caching that retains hot segments based on access frequency and TTL, coupled with an origin shield tier that collapses concurrent regional misses into coalesced origin fetches. In addition, trending video manifests and opening segments are proactively pre-warmed to regional PoPs. Telemetry breaks next under 2.5 million view heartbeats per second. Direct database increments will immediately lock rows and crash relational instances. Instead, the ingest API streams heartbeats to Kafka using composite partition keys (video_id combined with a hash bucket index from 0 to 99) to prevent broker partition hotspots. Apache Flink aggregates events across tumbling windows and updates Redis approximate counters via INCRBY, while ClickHouse stores durable records for hourly reconciliation.",
        level: "staff"
      },
      {
        question: "How do you aggregate view counts without lying about 'views'?",
        answer: "For this design, a qualified/countable view is defined as continuous playback exceeding 30 seconds or 25% of total video duration (whichever is shorter), filtering out accidental clicks and immediate bounces. The client player transmits lightweight telemetry beacons every 10 seconds to a stateless ingest API that forwards records directly to Kafka. Apache Flink processes these partition streams and evaluates session state per user and video, deduplicating records across a 24-hour sliding window so repeated plays within a day count as one qualified view. Flink flushes 1-minute aggregated increments to Redis via INCRBY, providing a low-latency serving accelerator for frontend presentation. Authoritative view events are written durably to Cassandra and ClickHouse with shard bucket keys to prevent wide partition hot keys. If Redis data is lost, serving counters are rehydrated from authoritative Cassandra and ClickHouse aggregates, with retained Kafka events replayed when catching up from a recent window, while an hourly reconciliation batch job synchronizes MySQL display counters with ClickHouse totals.",
        level: "senior"
      },
      {
        question: "Upload finishes but transcoding fails halfway. User experience?",
        answer: "The system models transcoding states using a durable workflow state machine tracking individual rendition progress. If a transient error causes a 1080p transcode task to fail while 240p, 360p, 480p, and 720p succeed, the failed task is automatically retried up to 3 times with exponential backoff via a dead-letter queue. All worker tasks are strictly idempotent based on composite keys of video ID, rendition name, and chunk index. If the product policy permits graceful degradation, the platform publishes a baseline manifest containing the ready renditions so viewers can begin streaming up to 720p immediately, while a background worker completes the remaining 1080p tier. Once the 1080p task finishes, the packager updates the master manifest in S3 and issues a lightweight CDN cache purge for the master playlist. If all retries fail, the orchestrator preserves raw source files in S3 and alerts operations without losing creator uploads.",
        level: "staff"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: MVP (Single Region, HLS Delivery)",
        description: "Monolith handles upload metadata and playback URLs. S3 origin, single FFmpeg worker pool, and CloudFront CDN. PostgreSQL stores video metadata, and transcoding runs synchronously upon upload for up to 1,000 uploads per day.",
        components: [
          "Monolith",
          "S3",
          "FFmpeg workers",
          "CloudFront",
          "PostgreSQL"
        ],
        trigger: "Transcode queue backlog exceeds 2 hours and playback stalls during upload spikes"
      },
      {
        phase: "Phase 2: Scale (Asynchronous Transcoding and ABR Ladder)",
        description: "Kafka job queue with autoscaled GPU worker fleet. Multi-rendition HLS with master manifest. Pre-signed CDN URLs. Redis for view count aggregates. Dedicated upload service handles multipart transfer separate from the playback API.",
        components: [
          "Kafka",
          "GPU transcode fleet",
          "Redis counters",
          "Signed CDN URLs",
          "Metadata service"
        ],
        trigger: "Viral video origin egress spike and view count Redis hot key contention"
      },
      {
        phase: "Phase 3: Global (Multi-CDN and Per-Title Encoding)",
        description: "Multi-region S3 with cross-region replication. Origin shield plus secondary CDN automated failover. Per-title encoding optimizes bitrates by skipping 1080p for low-complexity video. Apache Flink view aggregation with AV1 renditions for supported modern devices.",
        components: [
          "Multi-CDN",
          "Origin shield",
          "Flink analytics",
          "Per-title encoding",
          "Cross-region replication"
        ],
        trigger: "Single CDN outage causes 30-min playback blackout or encoding cost exceeds storage cost"
      }
    ],
    operational: {
      slos: [
        {
          metric: "Playback start latency (TTFF)",
          target: "< 1.5s p95 (< 2.0s p99)",
          rationale: "Manifest fetch and first segment delivery from nearest edge PoP"
        },
        {
          metric: "Playback streaming success",
          target: "99.9%",
          rationale: "User-perceived playback availability allowing at most 43.8 minutes of cumulative degradation per month"
        },
        {
          metric: "Metadata and Control-Plane API",
          target: "99.99%",
          rationale: "Upload initiation, user authentication, and video metadata CRUD availability (~4.3 minutes downtime/month)"
        },
        {
          metric: "Rebuffer ratio",
          target: "< 0.5%",
          rationale: "Total buffering pause duration divided by total watch duration"
        },
        {
          metric: "Upload completion success",
          target: "99.95%",
          rationale: "Resumable multipart upload completion and transactional outbox processing"
        },
        {
          metric: "Transcode completion p95",
          target: "< 30 min",
          rationale: "End-to-end processing for a 10-minute 1080p video across all 5 baseline renditions"
        },
        {
          metric: "CDN edge cache hit ratio",
          target: "> 95%",
          rationale: "Origin egress cost containment and latency optimization"
        },
        {
          metric: "Search indexing latency p95",
          target: "< 2 sec",
          rationale: "Binlog CDC capture to Elasticsearch document visibility"
        }
      ],
      incidents: [
        {
          scenario: "CDN cache miss storm on new viral video",
          detection: "Origin egress 10x baseline accompanied by spiking CloudFront origin error rates",
          mitigation: "Enable origin shield, pre-warm top 50 segments via cache-prefetch API, temporarily extend segment TTL, and rate-limit manifest requests per IP"
        },
        {
          scenario: "Transcode worker pool exhausted during upload spike",
          detection: "Kafka consumer lag > 100K with upload-to-ready SLA breach alerts",
          mitigation: "Autoscale GPU workers, deprioritize re-transcode jobs, and serve 720p-only for new uploads until backlog clears"
        },
        {
          scenario: "Signed URL key compromise",
          detection: "Abnormal bandwidth on premium content and unauthorized URL sharing detected on external forums",
          mitigation: "Rotate signing key immediately, shorten TTL to 15 minutes, enable IP and session binding, and audit access logs for suspicious patterns"
        }
      ],
      costDrivers: [
        "CDN edge egress: 200M DAU x 1 hr/day x 2.5 Mbps blended global bitrate = 225 PB/day (~6.75 EB/month) edge egress. With a >95% edge cache hit ratio, origin egress represents <11.25 PB/day (<337 PB/month) logical miss volume before additional shield savings, drastically lowering origin bandwidth costs.",
        "Transcoding compute: 500K uploads/day x 10 min avg = 5M video-minutes/day. At ~$0.015 to $0.03 total GPU compute cost per source video-minute across the 5 baseline rendition pipeline on worker pools ≈ $75,000 to $150,000 daily.",
        "Storage growth: 500K uploads/day x 500 MB avg master size = 250 TB/day raw source, plus ~750 TB/day multi-rendition packaged assets = ~1 PB/day total new media storage before replication. S3 lifecycle policies transition cold assets to Glacier Flexible Retrieval after 30 days to reduce storage spend."
      ],
      multiRegion: "Active-active playback delivery via geo-routed Anycast and DNS to the nearest CDN edge PoPs. Master video metadata uses single-primary MySQL (or primary per creator geo) with read replicas across regional datacenters. Uploads land in the geographically nearest S3 bucket, followed by asynchronous cross-region replication (CRR) with eventual consistency. Transcoding executes in the ingest region, while remote regional origin shields pull packaged segments on first cache miss with local caching."
    }
  },
  title: "Design a Video Streaming Platform (YouTube / Netflix)",
  order: 15,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by clarifying video-on-demand vs live streaming, upload and transcoding scope, and whether recommendations operate in-band. Video-on-demand adaptive bitrate streaming and global CDN delivery are core to the platform architecture.
          </p>
          <ul>
            <li><strong>Upload videos</strong>: Users upload videos with title, description, tags, and thumbnails via direct-to-storage resumable multipart upload.</li>
            <li><strong>Stream videos</strong>: Adaptive bitrate streaming (HLS and DASH with CMAF) dynamically adjusts playback quality based on network throughput.</li>
            <li><strong>Search videos</strong>: Full-text search across titles, descriptions, creator tags, and channels powered by inverted indexes.</li>
            <li><strong>Recommendations</strong>: Personalized candidate video feeds and watch telemetry ingestion (ranking model internals and offline training are out of scope).</li>
            <li><strong>Channels and Subscriptions</strong>: Subscribe to creator channels and receive new content notifications.</li>
            <li><strong>Engagement and History</strong>: Likes, comments, sharing, and watch history with seamless cross-device playback resumption.</li>
            <li><strong>Live Streaming Architecture</strong>: Architecture extension supporting low-latency ingest, real-time chunk transcoding, and LL-HLS delivery.</li>
            <li><strong>Monetization and Content Protection</strong>: Premium subscription access, dynamic ad insertion markers, and Common Encryption (CENC) digital rights management.</li>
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
          <p>
            Interviewers focus heavily on video startup latency and rebuffering ratios. Because egress bandwidth constitutes the primary ongoing operational expense, edge caching and origin shielding strategies must be established before designing individual microservices.
          </p>
          <ul>
            <li><strong>Platform Control-Plane Availability</strong>: 99.99% uptime for upload initiation, user authentication, and video metadata CRUD services (at most 4.3 minutes of cumulative downtime per month).</li>
            <li><strong>Playback Streaming Success</strong>: 99.9% availability for user-perceived playback delivery (at most 43.8 minutes of cumulative streaming degradation per month).</li>
            <li><strong>Low Startup Latency (TTFF)</strong>: Time-to-first-frame under 1.5 seconds at p95 and under 2.0 seconds at p99 from nearest edge PoP.</li>
            <li><strong>Smooth Playback</strong>: Rebuffer ratio under 0.5% of total watch duration under standard network conditions.</li>
            <li><strong>Scalability</strong>: Support 200M DAU, 25M peak concurrent viewers, and 500K daily uploads (58 video-hours per minute baseline workload, with 500 video-hours per minute platform peak ingest capacity headroom).</li>
            <li><strong>Data Durability</strong>: 99.999999999% (11 9&apos;s) durability for uploaded master source videos and transcoded media chunks across multi-region object storage.</li>
            <li><strong>Global Edge Delivery</strong>: Worldwide low-latency manifest resolution and segment delivery via distributed multi-PoP Content Delivery Networks.</li>
            <li><strong>Cost Efficiency</strong>: Automated S3 lifecycle tiering from Standard to Glacier, combined with greater than 95% edge cache hit ratios to minimize origin egress charges.</li>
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
            Calculate network bandwidth and storage volume before sizing CDN edge distributions and origin storage. Video bitrate and peak concurrent viewers dictate edge egress bandwidth, while daily upload volume and multi-rendition ladders govern storage growth.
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
              In the room: clarify video-on-demand vs live streaming upfront, because live video introduces sub-5-second glass-to-glass latency constraints and real-time segment transcoding.
            </p>
          </div>
          <p>
            Walk your interviewer through the architecture by contrasting write and read paths, because video upload and video playback have fundamentally different latency and throughput budgets.
            Uploads land directly in raw object storage via S3 multipart URLs, record processing state through an atomic MySQL Transactional Outbox, and stream into Kafka via Debezium CDC to trigger distributed transcoding.
            Worker fleets transcode chunks in parallel across the canonical 5-rendition ladder, packaging files into CMAF-compliant HLS and DASH segments stored in S3 origin buckets.
            Viewers stream media globally through edge CDNs backed by origin shielding, while lightweight playback heartbeats flow into Kafka and Apache Flink to drive real-time Redis counters and durable ClickHouse analytics without stressing database tables.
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
            Each core component addresses distinct challenges across the media lifecycle, starting with the upload and transcoding pipeline, moving to CDN edge distribution, and concluding with asynchronous telemetry and discovery services.
          </p>
          <section>
            <h3>Upload Flow (Transactional Outbox Pattern)</h3>
            <p>
              Keep the upload data path completely decoupled from application API servers so video payloads never traverse API gateways. Direct-to-storage transfers prevent application servers from becoming high-bandwidth bottlenecks.
            </p>
            <ol>
              <li>The client requests a pre-signed multipart upload URL from the Upload Service, specifying file size, MIME type, and expected chunk count.</li>
              <li>The Upload Service validates creator permissions and generates short-lived pre-signed S3 upload URLs with scoped object keys.</li>
              <li>The client uploads raw video chunks directly to S3 in 5 MB to 10 MB parts using S3 multipart upload, allowing retries of failed parts without restarting the upload.</li>
              <li>Upon completing all chunk uploads, the client invokes the complete-upload endpoint, supplying part numbers and S3 entity tags (ETags).</li>
              <li>The Upload Service verifies S3 chunk completeness and executes an atomic MySQL transaction: updating the video record status to processing and inserting an event into the <code>outbox_events</code> table.</li>
              <li>Debezium Change Data Capture reads the MySQL binary log and streams the <code>video-uploaded</code> event to Kafka with at-least-once durability, completely eliminating dual-write failure windows between MySQL and Kafka.</li>
              <li>The distributed workflow orchestrator consumes the event from Kafka to schedule the transcoding Directed Acyclic Graph (DAG).</li>
            </ol>
          </section>
          <section>
            <h3>Video Processing Pipeline: Codecs, GOP Chunking, and Packaging</h3>
            <p>
              Transcoding represents the most computationally intensive write-path stage, requiring keyframe-aligned segment parallelization and adaptive bitrate packaging.
            </p>
            <p>
              <strong>GOP Alignment and Parallel Chunking</strong>: Workers probe the master container and split the video strictly along Group of Pictures (GOP) and Instantaneous Decoder Refresh (IDR) keyframe boundaries into 4-second chunks. Splitting at arbitrary byte offsets is avoided because it corrupts temporal compression references. Distributed GPU workers pull chunks from S3 and transcode them in parallel across the canonical 5 baseline video renditions: 240p (400 Kbps), 360p (800 Kbps), 480p (1.5 Mbps), 720p (3 Mbps), and 1080p (5 Mbps), while extracting and encoding an independent 128 Kbps AAC and Opus audio track. A conditional 4K rendition (15 to 20 Mbps) is generated only when the uploaded master file supplies native 4K resolution, strictly prohibiting artificial upscaling. Workloads produce dual codec ladders: H.264 for universal device playback, alongside HEVC or AV1 for modern hardware to achieve 30% to 50% bandwidth savings.
            </p>
            <p>
              <strong>Adaptive Bitrate Packaging with CMAF</strong>: Common Media Application Format (CMAF) standardizes fragmented MP4 (fMP4) containers across streaming protocols. Packagers encapsulate chunked media so a single set of media segments is referenced simultaneously by HLS master playlists (<code>master.m3u8</code>) and DASH manifest descriptors (<code>manifest.mpd</code>), cutting origin storage requirements in half compared to storing separate MPEG-TS and fMP4 assets. Client players monitor buffer occupancy and network throughput: downgrading quality when the buffer falls below 5 seconds, and upgrading when buffer occupancy exceeds 15 seconds with verified bandwidth headroom. Switching occurs strictly at keyframe boundaries to guarantee artifact-free transitions.
            </p>
            <p>
              <strong>Digital Rights Management (DRM) and CENC</strong>: Protected catalog content is secured using ISO Common Encryption (CENC AES-128). Video chunks are encrypted using CTR mode (<code>cenc</code>) for DASH, Google Widevine, and Microsoft PlayReady, or CBC mode (<code>cbcs</code>) for HLS and Apple FairPlay. Protection System Specific Header (PSSH) metadata is written directly into media container headers. Authenticated client players exchange session entitlement tokens with a dedicated DRM license server to acquire decryption keys before decoding frames.
            </p>
          </section>
          <section>
            <h3>CDN and Edge Delivery Architecture</h3>
            <p>
              Edge caching is the foundational layer that makes low-latency global video streaming economically viable by absorbing over 95% of traffic before it reaches origin storage.
            </p>
            <ul>
              <li><strong>Tiered Caching</strong>: Popular videos in the top 20% are preferentially retained across edge PoPs based on access frequency, LRU eviction policies, and cache TTL headers, serving over 80% of streaming bytes directly from edge memory and NVMe drives.</li>
              <li><strong>Warm Content Handling</strong>: Less frequently viewed content is fetched from origin upon first request and cached at edge PoPs with standard time-to-live intervals.</li>
              <li><strong>Long-Tail Content</strong>: Rarely accessed archive assets stream from origin storage through pass-through streaming to prevent cache thrashing and preserve edge capacity for active titles.</li>
              <li><strong>Global Edge Footprint</strong>: Over 200 edge locations (Points of Presence) terminate TLS connections close to viewers worldwide, minimizing round-trip latency.</li>
              <li><strong>Origin Shielding and Request Coalescing</strong>: An intermediate centralized caching layer aggregates regional edge cache misses. Origin shield nodes coalesce concurrent requests for identical missing segments into one or a small number of upstream origin fetches, protecting origin storage from thundering herds.</li>
              <li><strong>Cache Ingestion Modes</strong>: Highly anticipated releases are proactively pre-warmed to regional edge PoPs, while catalog titles use lazy pull-on-demand fetching.</li>
            </ul>
          </section>
          <section>
            <h3>Recommendation Service Integration</h3>
            <p>
              Recommendation integration supplies personalized candidate feeds and ingests watch telemetry asynchronously, while machine learning ranking model internals and offline training pipelines remain out of scope.
            </p>
            <ul>
              <li><strong>Collaborative Filtering</strong>: Analyzes cross-user consumption patterns to identify videos frequently co-watched across similar user cohorts.</li>
              <li><strong>Content-Based Filtering</strong>: Recommends media sharing similar metadata attributes including genre, creator, tags, language, and duration.</li>
              <li><strong>Deep Learning Embeddings</strong>: Ingests audio and video frame embeddings to discover latent visual and acoustic similarities across catalog items.</li>
              <li><strong>Low-Latency Serving</strong>: Pre-computes candidate recommendations using offline Spark pipelines, hydrates results into Redis clusters, and serves recommendations to clients in under 50 milliseconds.</li>
            </ul>
          </section>
          <section>
            <h3>View Count Aggregation Pipeline</h3>
            <p>
              View count aggregation buffers high-velocity telemetry writes through Kafka and Apache Flink so viral video playback surges never overwhelm database counters.
            </p>
            <p>
              For this design, a qualified/countable view is defined as continuous playback exceeding 30 seconds or 25% of total video duration (whichever is shorter), filtering out accidental clicks and immediate bounces. The client video player transmits lightweight telemetry beacons every 10 seconds to a stateless ingestion API that forwards events directly to the <code>view-events</code> Kafka topic. The topic uses composite partition keys (video ID combined with a shard bucket index from 0 to 99) to prevent viral videos from overloading individual Kafka brokers. Downstream Apache Flink applications process partition streams across tumbling windows, deduplicating records by user ID and video ID across 24-hour sliding windows. Flink flushes 1-minute aggregated increments to Redis via atomic <code>INCRBY</code> commands against <code>views:&#123;video_id&#125;</code>, providing an approximate serving counter for frontend display. Authoritative view events are written durably to Cassandra and ClickHouse. An hourly reconciliation batch job recomputes deduplicated totals from ClickHouse, synchronizing MySQL display counters and resetting Redis keys to prevent counter drift.
            </p>
          </section>
          <section>
            <h3>DAG Scheduler and Workflow Orchestration</h3>
            <p>
              The workflow orchestrator coordinates complex task dependencies across distributed worker pools using durable state machines.
            </p>
            <p>
              The video processing pipeline involves complex dependencies naturally structured as a Directed Acyclic Graph (DAG). Production architectures employ durable workflow engines like Temporal or cadence-based distributed orchestrators with built-in leader election, state checkpointing, and automatic worker failover rather than single-point-of-failure leaders. Independent tasks such as audio extraction, thumbnail generation, and multi-resolution chunk transcoding run concurrently across GPU workers, while the packager waits for all constituent video and audio tracks to complete. Every task is idempotent based on composite keys of video ID, rendition name, and chunk index. If a 1080p transcode task experiences a transient failure while 240p through 720p succeed, the orchestrator retries only the 1080p task up to 3 times via a dead-letter queue. If product policy permits graceful degradation, the platform publishes a baseline manifest containing the available renditions so viewers can begin streaming immediately, updating the master manifest once the 1080p task finishes.
            </p>
            <AsciiDiagram diagram={dagPipelineAscii} />
          </section>
          <section>
            <h3>Search Service (Elasticsearch)</h3>
            <p>
              Video search leverages inverted index architectures established in{" "}
              <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">
                Search Engine
              </Link>
              , indexing rich textual metadata rather than raw video bytes.
            </p>
            <ul>
              <li><strong>Indexed Documents</strong>: Inverted indices cover video titles, full descriptions, creator tags, channel identifiers, and timestamped speech-to-text transcripts.</li>
              <li><strong>Query Capabilities</strong>: Supports full-text search evaluated via BM25 relevance scoring, n-gram prefix autocomplete suggestions, and edit-distance fuzzy matching for spelling mistakes.</li>
              <li><strong>Asynchronous Synchronization</strong>: Metadata mutations committed to MySQL are captured via Debezium Change Data Capture (CDC), streamed through Kafka, and indexed into Elasticsearch within 2 seconds of publication.</li>
              <li><strong>Tombstone Processing</strong>: When a video is soft-deleted in MySQL, CDC propagates a deletion event that purges the document from Elasticsearch, while playback authorization checks verify current database status.</li>
            </ul>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The distributed event bus decouples producers from asynchronous consumer fleets and buffers high-volume traffic bursts.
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
            Establish clear API contracts for video chunk upload negotiation, adaptive manifest fetching, and asynchronous watch-progress telemetry across the core viewer lifecycle. Note that <code>availableResolutions</code> contains the 5 baseline renditions; 4K appears only when a native-4K source has successfully produced the optional 4K rendition.
          </p>
          <section>
            <h3>Video Streaming Client API Contracts</h3>
            <CodeBlock language="typescript" code={videoApiSignatures} />
          </section>
          <section>
            <h3>Upload Video Endpoints</h3>
            <CodeBlock language="http" code={uploadApiExample} />
          </section>
          <section>
            <h3>Stream Video Manifest Endpoint</h3>
            <CodeBlock language="http" code={streamApiExample} />
          </section>
          <section>
            <h3>Search and Recommendation Endpoints</h3>
            <CodeBlock language="http" code={searchAndRecsApiExample} />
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
          <p>
            The data model separates relational transactional metadata and outbox records in MySQL from unstructured media blobs in S3, while streaming high-velocity view events into Cassandra and ClickHouse for durability and analytics.
          </p>
          <section>
            <h3>MySQL: Video Metadata and Transactional Outbox (Sharded by video_id)</h3>
            <CodeBlock language="sql" code={"-- Authoritative video catalog metadata\nCREATE TABLE videos (\n    video_id        BIGINT PRIMARY KEY,\n    channel_id      BIGINT NOT NULL,\n    title           VARCHAR(100) NOT NULL,\n    description     TEXT,\n    tags            JSON,\n    category        VARCHAR(50),\n    duration_sec    INT,\n    status          ENUM('uploading', 'processing', 'ready', 'failed', 'removed') NOT NULL DEFAULT 'uploading',\n    visibility      ENUM('public', 'unlisted', 'private') NOT NULL DEFAULT 'public',\n    view_count      BIGINT DEFAULT 0, -- Periodically materialized display count\n    like_count      INT DEFAULT 0,\n    dislike_count   INT DEFAULT 0,\n    manifest_url    TEXT,\n    thumbnail_url   TEXT,\n    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n    updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n    deleted_at      TIMESTAMP NULL DEFAULT NULL,\n    INDEX idx_channel_created (channel_id, created_at DESC)\n);\n\n-- Transactional outbox table ensuring dual-write safety\nCREATE TABLE outbox_events (\n    event_id        BIGINT AUTO_INCREMENT PRIMARY KEY,\n    aggregate_type  VARCHAR(50) NOT NULL,\n    aggregate_id    BIGINT NOT NULL,\n    event_type      VARCHAR(50) NOT NULL,\n    payload         JSON NOT NULL,\n    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,\n    INDEX idx_created (created_at)\n);"} />
          </section>
          <section>
            <h3>S3: Video Storage Structure</h3>
            <CodeBlock language="yaml" code={s3StorageStructure} />
          </section>
          <section>
            <h3>Cassandra: Durable Qualified View Events</h3>
            <p className="text-sm text-muted">
              To prevent viral video playback events from saturating individual partitions, the composite partition key includes a <code>shard_bucket</code> derived from <code>hash(user_id) % 100</code>. Cassandra stores deduplicated, qualified view records rather than raw 10-second playback heartbeats.
            </p>
            <CodeBlock language="sql" code={"CREATE TABLE view_events (\n    video_id        BIGINT,\n    view_date       DATE,\n    shard_bucket    INT,\n    view_hour       INT,\n    user_id         UUID,\n    session_id      UUID,\n    watch_duration  INT,\n    quality         VARCHAR,\n    device          VARCHAR,\n    country         VARCHAR,\n    PRIMARY KEY ((video_id, view_date, shard_bucket), view_hour, user_id, session_id)\n);"} />
          </section>
          <section>
            <h3>Redis: View Counters and Hot Video Cache</h3>
            <p className="text-sm text-muted">
              Redis serves as an ephemeral low-latency read accelerator, while the authoritative source of truth resides in Cassandra and ClickHouse. If Redis loses state, serving counters are rehydrated from authoritative Cassandra and ClickHouse aggregates, with retained Kafka events replayed when catching up from a recent window.
            </p>
            <CodeBlock language="redis" code={redisCacheDesign} />
          </section>
          <section>
            <h3>Kafka Topics Summary</h3>
            <CodeBlock language="yaml" code={kafkaTopicSummary} />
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
            The system is designed to maintain high playback availability and reliable uploads across transcoding worker crashes, CDN edge anomalies, and viral view surges.
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Specific: Handling a Viral Video Surge</h3>
            <ol>
              <li><strong>Cold vs Hot Asset Behavior</strong>: On first access, an edge cache miss routes through the origin shield to S3 origin storage. Once popular, edge PoPs retain immutable segments, serving over 95% of reads directly from edge memory and NVMe caches without contacting origin.</li>
              <li><strong>Origin Shield Request Coalescing</strong>: For residual edge misses, the intermediate origin shield consolidates concurrent requests for the identical segment into one or a small number of upstream origin fetches, preventing origin saturation during traffic spikes.</li>
              <li><strong>Manifest vs Segment Hotness</strong>: Manifests have shorter TTLs (1 to 2 hours once finalized, or 5 to 30 seconds during live streaming) to allow dynamic variant updates, while media segments are immutable and cached with long TTLs (days to months).</li>
              <li><strong>Predictive Pre-warming</strong>: Trending videos and promoted content have their master manifests and opening segments pre-warmed to regional CDN edge PoPs prior to broadcast.</li>
              <li><strong>Sharded Counter Updates</strong>: View count telemetry is sharded across random bucket keys in Kafka and Cassandra to prevent partition hotspots, aggregated in Flink, and flushed to Redis counters.</li>
            </ol>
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
            Digital rights management, live streaming architectures, deletion lifecycles, and recommendation ranking represent advanced operational considerations.
          </p>
          <section>
            <h3>Video Segment Prefetching</h3>
            <ul>
              <li><strong>Proactive Buffering</strong>: The client video player prefetches the upcoming 2 to 3 segments while actively rendering the current chunk, preventing playback starvation.</li>
              <li><strong>Seek Cancellation</strong>: If the user scrubs forward or backward to an unbuffered timestamp, the player immediately cancels outstanding prefetch requests and begins buffering from the new seek offset.</li>
              <li><strong>Adaptive Buffer Sizing</strong>: When observed network bandwidth is high, the player expands the prefetch window, whereas on constrained links it reduces lookahead buffering to preserve memory.</li>
            </ul>
          </section>
          <section>
            <h3>Thumbnail Generation</h3>
            <ul>
              <li><strong>Automated Extraction</strong>: Worker nodes extract candidate frames at 10% timeline intervals and score them using computer vision models to select the most visually engaging frame based on entropy and facial detection.</li>
              <li><strong>Hover Previews</strong>: The pipeline stitches together a lightweight 6-second animated storyboard preview rendered when viewers hover over video thumbnails in navigation feeds.</li>
            </ul>
          </section>
          <section>
            <h3>Copyright and Content ID</h3>
            <ul>
              <li><strong>Audio Fingerprinting</strong>: Generates acoustic fingerprints from the extracted audio stream to match waveforms against indexed catalogs of copyrighted musical recordings.</li>
              <li><strong>Video Fingerprinting</strong>: Computes perceptual hashes across video keyframes to detect near-duplicate re-uploads and edited versions.</li>
              <li><strong>Policy Enforcement</strong>: Automated policy rules enforce copyright decisions by blocking public uploads, muting unlicensed audio tracks, monetizing through ad injection, or routing disputes to rights holders.</li>
            </ul>
          </section>
          <section>
            <h3>Multi-Tier Authorization and DRM Security</h3>
            <ul>
              <li><strong>Upload Security</strong>: Short-lived S3 pre-signed multipart upload URLs scoped to specific object keys with size and MIME type constraints, valid for 1 hour.</li>
              <li><strong>Edge Playback Authorization</strong>: Time-bounded CDN signed URLs or signed cookies containing an HMAC signature evaluated over wildcard paths like <code>/videos/&#123;id&#125;/*</code>, validated at the edge PoP without contacting origin.</li>
              <li><strong>Digital Rights Management (DRM)</strong>: Common Encryption (CENC AES-128) protects licensed content. Video players acquire decryption keys from dedicated Widevine, FairPlay, or PlayReady license servers upon presenting authenticated session tokens.</li>
            </ul>
          </section>
          <section>
            <h3>Cost Optimization and Storage Tiering</h3>
            <ul>
              <li><strong>Storage Tiering</strong>: High-traffic videos remain in Standard S3 storage, while assets with fewer than 10 monthly views transition automatically to Glacier Flexible Retrieval.</li>
              <li><strong>Encoding Efficiency</strong>: Transcoding engines avoid upscaling, encoding up to 4K only when the uploaded master file supplies native 4K resolution.</li>
              <li><strong>Multi-CDN Arbitrage</strong>: Directing traffic across multiple CDN vendors reduces egress pricing tiers while safeguarding uptime against vendor-specific edge outages.</li>
              <li><strong>Source Preservation</strong>: Raw masters are normally retained in archival storage so future codec upgrades can be re-transcoded without requesting new uploads from creators. However, creator deletion, copyright takedown, or legal-erasure tombstones override this retention policy, triggering a permanent purge after the 30-day safety window.</li>
            </ul>
          </section>
          <section>
            <h3>Live Streaming Architecture</h3>
            <ul>
              <li><strong>Live Ingest</strong>: Broadcasters stream raw video feeds over RTMP or SRT directly into live transcoding gateway servers.</li>
              <li><strong>Real-Time Transcoding</strong>: Live encoding nodes process incoming chunks within sub-second deadlines to keep pace with real-time video feeds.</li>
              <li><strong>Low-Latency Packaging</strong>: Packaging engines generate 2-second segments using Low-Latency HLS (LL-HLS) or chunked transfer DASH to minimize transmission lag.</li>
              <li><strong>Glass-to-Glass Latency</strong>: Architectures maintain end-to-end latency below 5 seconds for standard streams, and under 3 seconds when using LL-HLS partial segments.</li>
              <li><strong>Live DVR Capabilities</strong>: The ingest pipeline continuously persists live video segments into object storage to enable rewind and instant replay functionalities.</li>
            </ul>
          </section>
          <section>
            <h3>Delete and Tombstone Semantics</h3>
            <p>
              Video deletion follows a strict lifecycle starting from authoritative catalog state and propagating through derived caches, search indexes, and media storage.
            </p>
            <ol>
              <li>The creator issues a deletion request via the API, which updates the video record in MySQL with status set to <code>removed</code> and records an outbox event.</li>
              <li>Debezium CDC streams the deletion tombstone to Kafka.</li>
              <li>The metadata service purges cached metadata from Redis (<code>video:meta:&#123;video_id&#125;</code>) and removes the video identifier from recommendation candidate sets.</li>
              <li>The search synchronizer receives the event and deletes the corresponding document from the Elasticsearch index.</li>
              <li>The CDN invalidation worker submits a cache purge request for the master manifest URL (<code>master.m3u8</code>), while playback authorization endpoints immediately reject new token requests.</li>
              <li>An asynchronous cleanup worker purges original master files and packaged media segments from S3 following a 30-day retention safety window.</li>
            </ol>
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              Video ingestion and chunked transformation pipelines connect directly to{" "}
              <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">
                Video Transcoding Pipeline
              </Link>.
              Global edge caching strategies, origin shielding, and pre-signed token validation are explored in detail in{" "}
              <Link prefetch={false} href="/system-design/problems/17-cdn" className="content-internal-link">
                Content Delivery Network (CDN)
              </Link>.
              Personalized video suggestions and candidate generation models link to{" "}
              <Link prefetch={false} href="/system-design/problems/65-video-recommendation-engine" className="content-internal-link">
                Video Recommendation Engine
              </Link>{" "}
              and{" "}
              <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">
                Recommendation System
              </Link>.
              Full-text metadata indexing and token retrieval patterns mirror{" "}
              <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">
                Search Engine
              </Link>,
              while automated moderation of media uploads is covered in{" "}
              <Link prefetch={false} href="/system-design/problems/81-content-moderation-system" className="content-internal-link">
                Content Moderation System
              </Link>.
              For foundational distributed systems principles, review{" "}
              <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">
                CDN and Edge Delivery
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns" className="content-internal-link">
                Network Protocols (HTTP, gRPC, WebSocket, DNS)
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/04-scaling-0-to-1m-users" className="content-internal-link">
                Scaling 0 to 1M Users
              </Link>, and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">
                  Skip staff-level live streaming and DRM details unless interviewing for senior or staff roles.
                </p>
                <ul className="minute-cut-list">
                  <li>Functional and non-functional requirements with VOD vs live scope (3 min)</li>
                  <li>Upload architecture, multipart S3 ingest, and transactional outbox pipeline (7 min)</li>
                  <li>HLS and DASH adaptive bitrate delivery mechanics with CMAF packaging (6 min)</li>
                  <li>CDN placement, origin shielding, and edge signed cookie security (6 min)</li>
                  <li>Asynchronous view count aggregation architecture (3 min)</li>
                </ul>
              </li>
              <li>Clarify video-on-demand vs live streaming early, because live video introduces real-time transcoding, short HLS segments, and sub-5-second glass-to-glass latency constraints.</li>
              <li>Walk through the upload path sequentially, demonstrating how direct-to-S3 ingest triggers asynchronous workers that transcode source media into multiple resolutions, package files as HLS or DASH segments, and persist assets into partitioned object storage.</li>
              <li>Position a distributed CDN in front of video delivery, explaining how client-side adaptive bitrate algorithms dynamically switch quality levels based on measured network throughput.</li>
              <li>When scoping for VOD only, establish that low-latency live streaming is out of scope, which allows 6-to-10-second segments where glass-to-glass latency is unconstrained.</li>
              <li>If live streaming is in scope, target under 5 seconds of latency using 2-second segments and LL-HLS partial segments, discussing how segment duration trades off against CDN edge cache hit ratios.</li>
              <li>Enforce strict separation between relational metadata in MySQL and raw media segments in S3, ensuring video payloads never traverse backend API application servers.</li>
              <li>Quantify network bandwidth using <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>, demonstrating an illustrative sub-scenario where 1 million concurrent viewers streaming at 5 Mbps generate 5 Tbps of peak egress, scaling up to 125 Tbps for the primary 25 million peak concurrent assumption.</li>
              <li>Highlight the common pitfall of streaming video blobs directly from origin storage without an edge CDN, which causes viral traffic surges to exhaust origin bandwidth and take down the platform.</li>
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
            Interview discussions frequently evaluate HLS vs DASH protocol selection, multi-codec transcoding investments, and where state aggregation occurs. Walk through each trade-off and state what you would pick for a YouTube-scale platform.
          </p>
          <section>
            <h3>HLS vs DASH vs WebRTC: Choosing the Streaming Protocol</h3>
            <p>
              HLS provides universal device compatibility across Apple devices, desktop browsers, native iOS, Android, and smart TVs. DASH provides an open, vendor-neutral standard with broader codec flexibility. In contrast, WebRTC delivers sub-500-millisecond latency for bidirectional communication over UDP and SRTP, but lacks standard HTTP CDN edge caching, standardized CENC DRM, and incurs high media relay compute costs, making it economically unviable for mass-scale video-on-demand streaming to millions of concurrent viewers. Major platforms standardize on HLS and DASH because both leverage standard HTTP CDN edge caching infrastructure, while Common Media Application Format (CMAF) unifies both protocols under single-chunk fragmented MP4 containers.
            </p>
          </section>
          <section>
            <h3>Codec Selection: H.264 vs H.265 vs AV1</h3>
            <p>
              H.264 delivers universal hardware decoding across virtually every consumer device. H.265/HEVC offers 50% higher compression efficiency at equivalent quality but carries complex licensing royalties. AV1 achieves 30% greater bandwidth savings than H.265 as a royalty-free standard, but demands 50 to 100 times higher compute time during encoding. Production platforms address this trade-off through multi-codec encoding ladders, generating H.264 renditions for universal playback while serving AV1 or HEVC variants exclusively to compatible clients to optimize egress costs.
            </p>
          </section>
          <section>
            <h3>Pre-Signed Upload URL: Why Upload Directly to S3?</h3>
            <p>
              A naive approach routing video from the client through the API server into S3 turns application gateways into high-bandwidth bottlenecks and doubles ingress network costs. Direct-to-storage uploads using pre-signed S3 URLs allow the API tier to handle lightweight metadata exclusively, offloading high-volume payload transfers directly to object storage with native resumability through S3 multipart uploads.
            </p>
          </section>
          <section>
            <h3>View Count: Why Not Just INCREMENT a Database Counter?</h3>
            <p>
              At 25 million peak concurrent viewers, issuing SQL <code>UPDATE</code> statements to increment a single row causes severe row lock contention and database exhaustion. Production video architectures buffer client playback heartbeats in memory before flushing batched events to Kafka. A stream processing engine like Apache Flink aggregates view records across tumbling windows, incrementing atomic Redis counters for immediate approximate display while streaming validated counts to ClickHouse for hourly reconciliation.
            </p>
          </section>
          <section>
            <h3>Storage Tiering: The 80/20 Rule for Video</h3>
            <p>
              Video viewership follows a power-law distribution where 20% of catalog assets generate over 80% of total streaming volume. Hot storage holds this top 20% along with all newly uploaded content from the preceding 7 days in SSD-backed S3 Standard. Warm storage maintains assets receiving more than 10 views monthly in S3 Standard-Infrequent Access, while cold storage archives videos with fewer than 10 monthly views that exceed 1 year of age into S3 Glacier. Automated lifecycle rules monitor access frequency and transition segments between storage classes, reducing multi-petabyte storage expenses by millions of dollars annually.
            </p>
          </section>
          <section>
            <h3>Why MySQL for Video Metadata</h3>
            <p>
              Primary video metadata workloads require relational query capabilities such as channel listings sorted chronologically, tag filters, and administrative queries requiring joins. Video metadata payloads are compact at under 1 KB per video, which means 1 billion catalog records occupy only 1 TB of storage and easily fit into a sharded MySQL deployment. While NoSQL datastores like Cassandra excel at high-volume immutable time-series telemetry, they lack relational joining capabilities and introduce consistency complexities when managing relational catalog entities.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
