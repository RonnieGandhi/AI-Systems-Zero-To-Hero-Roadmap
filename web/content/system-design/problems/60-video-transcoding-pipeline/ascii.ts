export const architectureAscii = `
┌──────────────┐
│   Upload     │
│   Client     │
└──────┬───────┘
       │ Pre-signed multipart S3 URL (ACK < 200ms)
┌──────▼───────┐
│   Object     │
│   Store (S3) │ ← Originals (NEVER deleted, cross-region replicated)
│   /originals │
└──────┬───────┘
       │ S3 event notification (enriched by the upload API)
┌──────▼───────┐
│    Kafka     │  video-uploaded (128 partitions, key video_id)
│  Event Bus   │  groups: orchestrator, status-updater, cdn-purger
└──────┬───────┘  transcode-failed-dlq: poison jobs after 3 retries
       │
┌──────▼─────────────────────────────────────────────────────┐
│                    Pipeline Orchestrator                   │
│               (Temporal workflow, one run per video)       │
│                                                            │
│   ┌─────────┐    ┌──────────┐    ┌─────────┐    ┌──────┐   │
│   │  Probe  │    │ Transcode│    │ Package │    │ Post │   │
│   │  + GOP  │───►│ 60 x 6   │───►│ HLS /   │───►│ proc │   │
│   │  split  │    │ = 360    │    │ DASH    │    │      │   │
│   └─────────┘    └──────────┘    └─────────┘    └──────┘   │
│                                                            │
│   H.264: 60 segments x 6 res = 360 tasks of ~20 s each     │
│   40 workers: 9 waves x ~20 s = ~3 min for a 10 min video  │
│   Phase budget ~5 min incl. queue wait, S3 I/O, retries    │
│   Post proc: thumbnails, audio, moderation, subtitles, DRM │
│                                                            │
│   DAG Execution Engine (per-task retry, heartbeat timeout) │
└──────┬─────────────────────────────────────────────────────┘
       │ enqueue segment tasks (score = priority)
┌──────▼────────────────────────────────────┐
│   Redis priority queues (sorted sets)     │
│   task_queue:transcode:cpu and :gpu       │
│   pipeline:{video_id} progress hash       │
└──────┬────────────────────────────────────┘
       │ workers pull tasks and send heartbeats
┌──────▼────────────────────────────────────┐
│         Worker Pool (Auto-scaling)        │
│                                           │
│  ┌─────────────┐  ┌─────────────────────┐ │
│  │ CPU Workers │  │  GPU Workers        │ │
│  │ (H.264,     │  │  (H.265, AV1,       │ │
│  │  audio,     │  │   ML tasks)         │ │
│  │  thumbnail) │  │                     │ │
│  │             │  │  EC2 g6 / g6e       │ │
│  │ EC2 c6i     │  │  (L4 / L40S NVENC,  │ │
│  │ (compute    │  │   20% reserved for  │ │
│  │  optimized, │  │   priority)         │ │
│  │  spot)      │  │                     │ │
│  └─────────────┘  └─────────────────────┘ │
└───────────────────────────────────────────┘
       │
┌──────▼───────┐    ┌──────────────┐    ┌──────────────┐
│   Object     │    │  Metadata    │    │  CDN Origin  │
│   Store (S3) │    │  DB (MySQL)  │    │  (serve      │
│   /transcoded│    │  (video      │    │   completed  │
│   /segments  │    │   status,    │    │   videos)    │
│   (7 days)   │    │   tasks,     │    │              │
│              │    │   manifests) │    │              │
└──────────────┘    └──────────────┘    └──────────────┘
`;
