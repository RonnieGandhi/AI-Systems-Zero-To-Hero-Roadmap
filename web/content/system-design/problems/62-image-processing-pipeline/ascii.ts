export const architectureAscii = `
┌──────────────┐
│   Client     │
│   Upload     │
└──────┬───────┘
       │ Pre-signed S3 URL
┌──────▼───────┐
│   S3         │ ← Original images (never modified, cross-region replicated)
│   /originals │
└──────┬───────┘
       │ S3 Event / Kafka
       │
┌──────▼─────────────────────────────────────────────────┐
│              Image Processing Pipeline                 │
│                                                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌────────┐  │
│  │ Validate │  │  Format  │  │  Resize  │  │Content │  │
│  │ + Probe  │→ │  Convert │→ │ Generate │→ │Moder-  │  │
│  │          │  │  (WebP,  │  │ Variants │  │ation   │  │
│  │ Decode,  │  │  AVIF)   │  │          │  │        │  │
│  │ EXIF     │  │          │  │ thumb,   │  │ NSFW,  │  │
│  │ extract  │  │          │  │ sm, md,  │  │ face   │  │
│  │          │  │          │  │ lg       │  │ detect │  │
│  └──────────┘  └──────────┘  └──────────┘  └────────┘  │
│                                                        │
│  Orchestrated by: Temporal / SQS + Lambda / K8s Jobs   │
└──────┬─────────────────────────────────────────────────┘
       │
┌──────▼───────┐    ┌──────────────┐    ┌──────────────┐
│   S3         │    │  Metadata    │    │   CDN        │
│   /processed │    │  DB (MySQL)  │    │  (Edge       │
│              │    │  + Redis     │    │   transform  │
│   WebP,      │    │              │    │   on miss)   │
│   thumbnails │    │              │    │              │
└──────────────┘    └──────────────┘    └──────────────┘
                                               │
                                        ┌──────▼───────┐
                                        │ On-Demand    │
                                        │ Transform    │
                                        │ Service      │
                                        │ (imgproxy /  │
                                        │  Thumbor)    │
                                        └──────────────┘
`;
