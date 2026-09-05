export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────┐
│                      VIDEO STREAMING PLATFORM CLIENTS                      │
│                                                                            │
│       Upload Client (Creator)                   Viewer Client (Consumer)   │
│   ┌───────────────────────────────┐         ┌──────────────────────────┐   │
│   │ • Direct S3 multipart upload  │         │ • ABR HLS / DASH player  │   │
│   │ • Metadata & Complete API     │         │ • 10s playback telemetry │   │
│   └───────┬───────────────┬───────┘         └─────┬──────────────┬─────┘   │
└───────────┼───────────────┼───────────────────────┼──────────────┼─────────┘
            │ Direct S3     │ REST API (init/compl) │ HLS/DASH     │ 10s Playback
            ▼ Multipart     ▼                       ▼ Streaming    ▼ Beacons
┌─────────────────┐ ┌───────────────────┐ ┌─────────────────┐ ┌───────────┐
│ Object Store    │ │ Upload Service    │ │ Multi-CDN Edges │ │ Playback  │
│ (S3: Raw)       │ │                   │ │ (Edge PoPs      │ │ Beacon    │
│ • Original      │ │ • Pre-signed URLs │ │  worldwide;     │ │ API       │
│   video masters │ │ • CompleteUpload  │ │  failover)      │ │ (Ingest)  │
│ • 30d Glacier   │ │ • Atomic txn to   │ └────────┬────────┘ └────┬──────┘
│   archive tier  │ │   MySQL metadata  │          │ miss(>95% hit)│
└────────┬────────┘ └─────────┬─────────┘ ┌────────▼────────┐      │
         │                    │ atomic    │ Origin Shield   │      │
         │                    │ ACID txn  │ • Req coalesce  │      │
         │          ┌─────────▼─────────┐ │ • Anti-stampede │      │
         │          │ MySQL Primary DB  │ └────────┬────────┘      │
         │          │ • videos metadata │          │ shield miss   │
         │          │ • outbox_events   │ ┌────────▼────────┐      │
         │          └─────────┬─────────┘ │ S3 Origin Store │      │
         │                    │ binlog    │ (Transcoded     │      │
         │          ┌─────────▼─────────┐ │  CMAF assets:   │      │
         │          │ Debezium CDC      │ │  HLS/DASH/CENC) │      │
         │          └─────────┬─────────┘ └────────▲────────┘      │
         │                    │                    │               │
         │          ┌─────────▼─────────┐          │ Upload        │
         │          │ Kafka             │          │ Packaged      │
         │          │ (video-uploaded)  │          │ Media &       │
         │          └─────────┬─────────┘          │ Manifests     │
         │                    │                    │               │
┌────────▼────────────────────▼────────────────────┴────────┐      │
│     Video Processing Pipeline (Temporal DAG + GPU Fleet)  │      │
│                                                           │      │
│   Demux & Split at GOP/IDR Keyframe Boundaries (4s chunks)│      │
│     ├─► Transcode 240p, 360p, 480p  (H.264 + HEVC/AV1) ─┐ │      │
│     ├─► Transcode 720p, 1080p       (H.264 + HEVC/AV1) ─┤ │      │
│     ├─► Transcode 4K (conditional: native 4K only) ─────┤ │      │
│     ├─► Extract Audio ──► Transcode Audio (128k AAC) ───┤ │      │
│     ├─► Generate Thumbnails (poster + scrubbing sprites)┤ │      │
│     ├─► Content Moderation (ML: NSFW, copyright filter) ┤ │      │
│     └─► Speech-to-Text (automated WebVTT subtitles) ────┤ │      │
│                                                         │ │      │
│   Merge + CMAF Packaging (HLS/DASH) + CENC AES-128 DRM◄─┘ │      │
│   State Machine: Checkpoints, DLQ retries, 720p fallback  │      │
└─────────────────────┬─────────────────────────────────────┘      │
                      │                                            │
                      │ video-ready                                │ view-events
                      ▼                                            ▼
┌────────────────────────────────────────────────────────────────────────────┐
│            POST-PROCESSING, DISCOVERY & ASYNC SERVING DATA FLOWS           │
│                                                                            │
│   Kafka (video-ready)     MySQL Debezium CDC         Kafka (view-events)   │
│   (manifests committed)   (search-index-updates)    (video_id:shard_bucket)│
│            │                        │                          │           │
│   ┌────────┴────────┐               ▼                          ▼           │
│   ▼                 ▼       ┌───────────────┐        ┌─────────────────┐   │
│┌───────┐      ┌───────────┐ │ Elasticsearch │        │ Apache Flink    │   │
││ Redis │      │ CDN       │ │ (BM25 Search  │        │ • ≥30s/25% rule │   │
││ Meta  │      │ Pre-warm  │ │  + Tombstones)│        │ • 24h user dedup│   │
││ Cache │      │ (Trending │ └───────▲───────┘        │ • 1-min tumbling│   │
││ (TTL) │      │  openers) │         │                └────────┬────────┘   │
│└───────┘      └───────────┘         │                         │            │
│                                     │                         │            │
│       ┌─────────────────────────────┴─────┬───────────────────┼────────┐   │
│       │                                   │                   │        │   │
│┌──────▼──────────┐         ┌──────────────▼─────────┐ ┌───────▼──────┐ │   │
││ Recommend. ML   │         │ Cassandra (Durable)    │ │ Redis        │ │   │
││ (Collaborative  │         │ • Qualified view event │ │ (Serving     │ │   │
││  filtering +    │         │ • Sharded by bucket    │ │  accelerator:│ │   │
││  embeddings)    │         └───────────┬────────────┘ │  INCRBY view)│ │   │
│└─────────────────┘                     │              └──────────────┘ │   │
│                                        ▼                               │   │
│                            ┌────────────────────────┐                  │   │
│                            │ ClickHouse Analytics   │                  │   │
│                            │ • Columnar aggregation │                  │   │
│                            │ • Hourly MySQL sync    │◄─────────────────┘   │
│                            └────────────────────────┘  (Rehydrate on loss) │
|                                                                            │
│   - Recommendation consumes watch telemetry asynchronously.                │
│   - ML ranking internals and offline training remain outside the core      │
│     VOD architecture.                                                      │
│   - Redis is a serving accelerator                                         │
│   - Cassandra/ClickHouse remain durable sources for view data and counter  │
│     reconstruction.                                                        │
└────────────────────────────────────────────────────────────────────────────┘
`;

export const dagPipelineAscii = `Raw Video Master (S3: bucket_video_originals)
         │
         ▼
Demux & Split at GOP / IDR-Aligned Keyframe Boundaries (4s chunks)
  ├─► Transcode 240p  (H.264 + HEVC/AV1)      ───────────┐
  ├─► Transcode 360p  (H.264 + HEVC/AV1)─────────────────┤
  ├─► Transcode 480p  (H.264 + HEVC/AV1)─────────────────┤ [5 Baseline
  ├─► Transcode 720p  (H.264 + HEVC/AV1)─────────────────┤  Renditions]
  ├─► Transcode 1080p (H.264 + HEVC/AV1)─────────────────┤
  ├─► Transcode 4K    (conditional: native 4K only)──────┤
  ├─► Extract Audio ──► Transcode Audio (128k AAC/Opus)──┤
  ├─► Generate Thumbnails (poster + scrubbing sprites)───┤
  ├─► Content Moderation (ML: NSFW, copyright, violence)─┤
  └─► Speech-to-Text (automated WebVTT subtitle tracks)──┘
                                 │
                                 ▼ [All Tasks Complete / Idempotent Join]
                Merge + CMAF Packaging (fMP4 containers)
                + Manifest Generation (HLS .m3u8 + DASH .mpd)
                + Common Encryption (CENC AES-128 DRM)
                                 │
                ┌────────────────┴────────────────┐
                ▼                                 ▼
Upload to Origin S3 (Packaged Assets)    Emit Kafka (video-ready)`;
