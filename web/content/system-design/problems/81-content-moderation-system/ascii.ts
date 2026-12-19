export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    INGEST (upload gateway)                             │
│                                                                        │
│  Post / Comment / Story / Message upload                               │
│       │                                                                │
│  ┌────▼───────────────────────────────────────────────┐                │
│  │ Content Pre-Processor                              │                │
│  │ - extract text, resolve media URLs                 │                │
│  │ - author trust score from Redis (down = untrusted) │                │
│  │ - content hash for dedup (mod_score cache)         │                │
│  │ - PhotoDNA hash check on every image               │                │
│  │   (< 10 ms, in-memory replica)                     │                │
│  └────┬───────────────────────────┬───────────────────┘                │
│       │                           │ known CSAM / terror hash match     │
│       │                           ▼                                    │
│       │                  BLOCK + preserve evidence + NCMEC report      │
│       │ one Kafka topic per modality, key = content_id                 │
└───────│────────────────────────────────────────────────────────────────┘
        │
┌───────│────────────────────────────────────────────────────────────────┐
│       │           MODERATION PIPELINES                                 │
│       │                                                                │
│  ┌────┴────────────────┬────────────────────┬──────────────────────┐   │
│  │ moderation-text     │ moderation-image   │ moderation-video     │   │
│  │ 64 partitions       │ 32 partitions      │ 16 partitions        │   │
│  └────┬────────────────┴─────────┬──────────┴──────────┬───────────┘   │
│       │                          │                     │               │
│  ┌────▼───────────┐       ┌──────▼─────────┐    ┌──────▼─────────┐     │
│  │ Keyword /      │       │ EfficientNet   │    │ Key frames     │     │
│  │ Bloom + AC     │       │ (nudity,       │    │ every 2 s,     │     │
│  │ (< 1 ms)       │       │  violence,     │    │ first pass on  │     │
│  └────┬───────────┘       │  hate symbols) │    │ 10 frames      │     │
│       │                   └──────┬─────────┘    └──────┬─────────┘     │
│  ┌────▼───────────┐       ┌──────▼─────────┐    ┌──────▼─────────┐     │
│  │ DistilBERT     │       │ OCR (text in   │    │ Image pipeline │     │
│  │ batch of 32    │       │ image goes to  │    │ per frame, plus│     │
│  │ (< 100 ms p99  │       │ text pipeline) │    │ Whisper STT    │     │
│  │  sync path)    │       └──────┬─────────┘    │ into text      │     │
│  └────┬───────────┘              │              └──────┬─────────┘     │
│       │                          │                     │               │
│  ┌────▼───────────┐              │                     │               │
│  │ LLM stage      │              │                     │               │
│  │ score 0.3-0.9  │              │                     │               │
│  │ about 10% of   │              │                     │               │
│  │ text, < 2 s    │              │                     │               │
│  └────┬───────────┘              │                     │               │
│       │                          │                     │               │
│  ┌────▼──────────────────────────▼─────────────────────▼───────────┐   │
│  │ Score Aggregator (per-category scores from all model outputs)   │   │
│  └────┬────────────────────────────────────────────────────────────┘   │
│       │                                                                │
│  ┌────▼───────────────────────────────────────────────┐                │
│  │ Policy Engine (region, content_type, category      │                │
│  │ thresholds and removal scope, reloaded every 60 s) │                │
│  └────┬───────────────────────────────────────────────┘                │
└───────│────────────────────────────────────────────────────────────────┘
        │
┌───────│────────────────────────────────────────────────────────────────┐
│       │              ACTION AND FEEDBACK                               │
│       │                                                                │
│  ┌────┴──────────────┬───────────────────┐                             │
│  ▼                   ▼                   ▼                             │
│  AUTO-ALLOW       HUMAN REVIEW        AUTO-REMOVE                      │
│  (score < 0.3)    (0.3 to 0.9 left    (score >= 0.9)                   │
│  │                 after the LLM)        │                             │
│  │              ┌────▼───────────┐  ┌────▼───────────┐                 │
│  │              │ Redis sorted   │  │ Content Removal│                 │
│  │              │ set per        │  │ Service        │                 │
│  │              │ category       │  │ (hide, strike, │                 │
│  │              │ priority =     │  │  notify user)  │                 │
│  │              │ severity x     │  └────┬───────────┘                 │
│  │              │ reach x time   │       │                             │
│  │              │ 15 min lease   │       │                             │
│  │              └────┬───────────┘       │                             │
│  │              ┌────▼───────────┐       │                             │
│  │              │ Analyst tool   │       │                             │
│  │              │ approve/remove/│       │                             │
│  │              │ escalate/warn  │       │                             │
│  │              │ (appeals go to │       │                             │
│  │              │ a separate pool│       │                             │
│  │              └────┬───────────┘       │                             │
│  └───────────────────┼───────────────────┘                             │
│                      │                                                 │
│               ┌──────▼──────────────────────────┐                      │
│               │ Kafka: moderation-decisions     │                      │
│               │ 64 partitions, key = content_id │                      │
│               └──────┬──────────────────────────┘                      │
│                      │                                                 │
│    ┌─────────────────┼─────────────────┬──────────────────┐            │
│    │                 │                 │                  │            │
│ ┌──▼──────┐   ┌──────▼──────┐   ┌──────▼──────┐   ┌───────▼──────┐     │
│ │User     │   │Model        │   │Strike       │   │Analytics     │     │
│ │Notif    │   │Feedback     │   │Service      │   │(ClickHouse:  │     │
│ │(reason, │   │(reviewer    │   │(warn,       │   │ precision,   │     │
│ │ appeal  │   │ decisions   │   │ restrict,   │   │ recall,      │     │
│ │ link)   │   │ to weekly   │   │ ban)        │   │ review time, │     │
│ └─────────┘   │ retrain)    │   └─────────────┘   │ model drift) │     │
│               └─────────────┘                     └──────────────┘     │
│                                                                        │
│  DATA STORES:                                                          │
│  ┌─────────────┐ ┌────────┐ ┌───────┐ ┌───────────┐ ┌─────────┐        │
│  │ PostgreSQL  │ │ Redis  │ │ Kafka │ │ ClickHouse│ │ S3      │        │
│  │ (decisions, │ │ (queue,│ │ (all  │ │ (analytics│ │ (content│        │
│  │  policies,  │ │ leases,│ │ events│ │  model    │ │  for    │        │
│  │  appeals)   │ │ trust, │ │ async)│ │  metrics) │ │  review)│        │
│  │             │ │ strikes│ │       │ │           │ │         │        │
│  └─────────────┘ └────────┘ └───────┘ └───────────┘ └─────────┘        │
└────────────────────────────────────────────────────────────────────────┘
`;
