export const architectureAscii = `
┌──────────────┐
│   Upload     │
│   Client     │
└──────┬───────┘
       │ (Pre-signed S3 URL)
┌──────▼───────┐
│   Object     │
│   Store (S3) │ ← Original files stored here (NEVER deleted)
│   /originals │
└──────┬───────┘
       │ S3 Event Notification
┌──────▼───────┐
│    Kafka     │  video-uploaded (partition by video_id)
│  Job Queue   │  → Temporal / Step Functions workflow start
└──────┬───────┘
       │
┌──────▼─────────────────────────────────────────────────────┐
│                    Pipeline Orchestrator                   │
│              (Step Functions / Temporal / Airflow)         │
│                                                            │
│   ┌─────────┐    ┌──────────┐    ┌─────────┐    ┌──────┐   │
│   │  Pre-   │    │ Transcode│    │ Package │    │ Post │   │
│   │ process │───►│ (Parallel│───►│ HLS/    │───►│ proc │   │
│   │         │    │  per     │    │ DASH    │    │      │   │
│   │ Probe,  │    │  reso-   │    │         │    │ DRM, │   │
│   │ Split   │    │  lution) │    │         │    │ thumb│   │
│   └─────────┘    └──────────┘    └─────────┘    └──────┘   │
│                                                            │
│   DAG Execution Engine                                     │
└──────┬─────────────────────────────────────────────────────┘
       │
       │ Parallel tasks distributed to:
       │
┌──────▼────────────────────────────────────┐
│         Worker Pool (Auto-scaling)        │
│                                           │
│  ┌─────────────┐  ┌─────────────────────┐ │
│  │ CPU Workers │  │  GPU Workers        │ │
│  │ (H.264,     │  │  (H.265, AV1,       │ │
│  │  audio,     │  │   ML tasks)         │ │
│  │  thumbnail) │  │                     │ │
│  │             │  │  EC2 g5 / p4d       │ │
│  │ EC2 c6i     │  │  (GPU instances)    │ │
│  │ (compute    │  │                     │ │
│  │  optimized) │  │                     │ │
│  └─────────────┘  └─────────────────────┘ │
└───────────────────────────────────────────┘
       │
┌──────▼───────┐    ┌──────────────┐    ┌──────────────┐
│   Object     │    │  Metadata    │    │  CDN Origin  │
│   Store (S3) │    │  DB (MySQL)  │    │  (serve      │
│   /transcoded│    │  (video      │    │   completed  │
│              │    │   status,    │    │   videos)    │
│              │    │   manifests) │    │              │
└──────────────┘    └──────────────┘    └──────────────┘
`;
