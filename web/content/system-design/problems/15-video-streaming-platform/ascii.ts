export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                     Upload Client                 Viewer Client      │
│                     ┌───────────┐                  ┌──────────┐      │
│                     │ pre-signed│                  │ HLS/DASH │      │
│                     │ S3 upload │                  │ player   │      │
│                     └─────┬─────┘                  └─────┬────┘      │
└───────────────────────────┼──────────────────────────────┼───────────┘
                            │                              │
                     ┌──────▼───────┐               ┌──────▼───────┐
                     │  Upload      │               │     CDN      │
                     │  Service     │               │ (Edge Servers│
                     │              │               │  worldwide)  │
                     │ • Pre-signed │               └──────┬───────┘
                     │   URL gen    │                      │ cache miss
                     │ • Metadata   │               ┌──────▼───────┐
                     │   insert     │               │  Origin      │
                     │ • Publish    │               │  Storage (S3)│
                     │   event      │               │ (Transcoded  │
                     └──────┬───────┘               │  HLS/DASH)   │
                            │                       └──────────────┘
                     ┌──────▼───────┐                      ▲
                     │ Object Store │                      │
                     │ (S3 — Raw)   │                      │
                     └──────┬───────┘                      │
                            │ S3 event                     │
                     ┌──────▼───────┐                      │
                     │    Kafka     │                      │
                     │ (video-      │                      │
                     │  uploaded)   │                      │
                     └──────┬───────┘                      │
                            │                              │
┌───────────────────────────▼──────────────────────────────┤────────────┐
│          Video Processing Pipeline (DAG Scheduler)       │            │
│                                                          │            │ 
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  │            │
│  │ Split    │  │Transcode │  │Transcode │  │Transcode │  │            │
│  │ into     │─►│ 240p     │  │ 720p     │  │ 4K       │  │            │
│  │ segments │  │ 360p     │  │ 1080p    │  │ (if src  │  │            │
│  │ (10s)    │  │ 480p     │  │          │  │  is 4K)  │  │            │
│  └────┬─────┘  └──────────┘  └──────────┘  └──────────┘  │            │ 
│       │                                                  │            │
│       ├───► Thumbnail Gen ───┐                           │            │
│       ├───► Content Moderation (ML: NSFW, violence) ─┐   │            │
│       ├───► Audio Extraction → Audio Transcode ──┐   │   │            │
│       └───► Subtitle (speech-to-text) ──┐        │   │   │            │
│                                         │        │   │   │            │
│  ┌──────────────────────────────────────▼────────▼───▼───▼─┐          │
│  │ Merge + HLS/DASH Packaging + DRM Encryption             │          │
│  │ (.m3u8 manifest + .ts segments + Widevine/FairPlay)     │──upload─►│
│  └─────────────────────────────────────────────────────────┘          │
│                                                                       │
│  DAG Scheduler: Temporal / Airflow / Step Functions                   │
│  Orchestrates task dependencies, retries, parallel fanout             │
└───────────────────────────────────────────────────────────────────────┘
                            │
                     ┌──────▼───────┐
                     │    Kafka     │
                     │ (video-ready,│
                     │  view-events)│
                     └──────┬───────┘
                            │
         ┌──────────────────┼────────────────────┐
         │                  │                    │
  ┌──────▼───────┐   ┌──────▼────────┐    ┌──────▼───────┐
  │  Video       │   │ Search        │    │ View Count   │
  │  Metadata DB │   │ Service       │    │ Aggregation  │
  │  (MySQL)     │   │(Elasticsearch)│    │ (Kafka→Flink │
  │              │   │               │    │  →Redis INCR │
  │  title, desc,│   │ full-text     │    │  →ClickHouse)│
  │  tags, status│   │ + filters     │    │              │
  └──────────────┘   └───────────────┘    └──────────────┘
                                       
  ┌──────────────┐     (consumes view-events +
  │ Recommend.   │◄──── listen-history batch)
  │ Service (ML) │
  │ collab filter│
  │ + content    │
  │ embeddings   │
  └──────────────┘
`;

export const dagPipelineAscii = `Split video into segments
  ├─► Transcode 240p ──┐
  ├─► Transcode 360p ──┤
  ├─► Transcode 720p ──┤
  ├─► Transcode 1080p ─┤
  ├─► Transcode 4K ────┤
  ├─► Generate Thumbnails ──┐
  ├─► Content Moderation ───┤
  ├─► Extract Audio ─► Transcode Audio ───┐
  └─► Speech-to-Text (Subtitles) ─────────┤
                                          ▼
                               Merge + HLS/DASH Package + DRM Encrypt
                                          │
                                    Upload to Origin S3`;

