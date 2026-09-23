export const architectureAscii = `
┌──────────────┐    ┌──────────────┐
│  Podcast     │    │  Listener    │
│  Creator     │    │  App         │
│  Dashboard   │    │              │
└──────┬───────┘    └──────┬───────┘
       │                   │
┌──────▼───────┐    ┌──────▼───────┐
│  Creator     │    │   CDN        │ ← Audio served from edge
│  Service     │    │  (CloudFront │
│  (Upload,    │    │   / Akamai)  │
│   Manage)    │    └──────┬───────┘
└──────┬───────┘           │ (cache miss)
       │            ┌──────▼───────┐
       │            │  Audio       │
       │            │  Origin      │
       │            │  (S3)        │
       │            └──────────────┘
       │
┌──────▼─────────────────────────────────────────┐
│                Core Services                   │
│                                                │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐  │
│  │ Catalog  │  │ Feed     │  │ Subscription │  │
│  │ Service  │  │ Service  │  │ Service      │  │
│  │ (Shows,  │  │ (RSS     │  │ (User subs,  │  │
│  │ Episodes)│  │  gen +   │  │  new episode │  │
│  │          │  │  serve)  │  │  delivery)   │  │
│  └──────────┘  └──────────┘  └──────────────┘  │
│                                                │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐  │
│  │ Playback │  │ Search   │  │ Analytics    │  │
│  │ Sync     │  │ Service  │  │ Service      │  │
│  │ Service  │  │ (Elastic │  │ (ClickHouse) │  │
│  │ (position│  │  search) │  │              │  │
│  │  sync)   │  │          │  │              │  │ 
│  └──────────┘  └──────────┘  └──────────────┘  │
│                                                │
│  ┌──────────────────────────────────────────┐  │
│  │  Ad Insertion Service (VAST/VMAP)        │  │
│  │  Dynamic ad stitching per listener       │  │
│  └──────────────────────────────────────────┘  │
└────────────────────────────────────────────────┘

Data Stores:
┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│  PostgreSQL  │  │    Redis     │  │ Elasticsearch│  │  ClickHouse  │
│ (Shows, Eps, │  │  (Playback   │  │ (Search)     │  │ (Analytics)  │
│  Users, Subs)│  │   state,     │  │              │  │              │
│              │  │   feed cache,│  │              │  │              │
│              │  │   charts)    │  │              │  │              │
└──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘
`;

export const processingPipelineAscii = `
Audio Processing Pipeline:

┌──────────┐    ┌──────────┐    ┌─────────────┐    ┌────────────┐
│ Upload   │───►│ Normalize│───►│ Transcode   │───►│ Generate   │
│ (S3)     │    │ (-16LUFS)│    │ (Opus/AAC)  │    │ Waveform   │
└────┬─────┘    └──────────┘    └──────┬──────┘    └────────────┘
     │ Kafka episode-uploaded           │
     └──────────────────────────────────┘
                                       │
                                       ▼
                                ┌─────────────┐    ┌────────────┐
                                │ STT Trans-  │───►│ RSS Feed   │
                                │ cription    │    │ Update     │
                                └─────────────┘    └────────────┘
`;

export const rssDistributionAscii = `
RSS Distribution & Polling Strategy:

Aggregators (Spotify, Apple, Overcast)
   │               │               │
   ▼               ▼               ▼
┌───────────────────────────────────────┐
│            Global CDN Edge            │
│  (Cache RSS feeds, handle ETag/304)   │
└──────────────────┬────────────────────┘
                   │ (Cache Miss)
           ┌───────▼───────┐
           │ Feed Service  │
           │ (Pre-gen XML) │
           └───────┬───────┘
                   │
           ┌───────▼───────┐
           │   S3 Bucket   │
           │ (Stable RSS)  │
           └───────────────┘
`;
