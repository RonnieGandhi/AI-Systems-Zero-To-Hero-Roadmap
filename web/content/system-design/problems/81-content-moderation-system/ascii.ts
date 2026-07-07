export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    CONTENT INGESTION                                   │
│                                                                        │
│  Post/Comment/Story/Message Upload                                     │
│       │                                                                │
│  ┌────▼───────────┐                                                    │
│  │ Content        │  (text extracted, media URLs resolved,             │
│  │ Pre-Processor  │   user trust score fetched from Redis,             │
│  │ Service        │   content hash computed for dedup)                 │
│  └────┼───────────┘                                                    │
│       │                                                                │
│  ┌────▼───────────┐                                                    │
│  │    Kafka       │ (moderation-requests topic,                        │
│  │                │  partitioned by content_type)                      │
│  └────┬───────────┘                                                    │
└───────│────────────────────────────────────────────────────────────────┘
        │
┌───────│────────────────────────────────────────────────────────────────┐
│       │           MODERATION PIPELINE                                  │
│       │                                                                │
│  ┌────▼───────────┐                                                    │
│  │ Router         │ (route to appropriate moderation pipeline          │
│  │ Service        │  based on content_type: text/image/video/audio)    │
│  └────┼───────────┘                                                    │
│       │                                                                │
│  ┌────│────────────────────┬────────────────────┐                      │
│  │    │                    │                    │                      │
│  │   TEXT PIPELINE         │  IMAGE PIPELINE    │  VIDEO PIPELINE      │
│  │    │                    │                    │                      │
│  │ ┌──▼───────────┐  ┌─────▼──────────┐  ┌──────▼─────────┐            │
│  │ │ Keyword/     │  │ PhotoDNA /     │  │ Key Frame      │            │
│  │ │ Bloom Filter │  │ pHash Match    │  │ Extraction     │            │
│  │ │ (< 1ms)      │  │ (CSAM check,   │  │ (every 2s +    │            │
│  │ └──┬───────────┘  │  < 10ms,       │  │  scene change) │            │
│  │    │              │  MANDATORY)    │  └────┬───────────┘            │
│  │ ┌──▼───────────┐  ├────▼───────────│       │                        │
│  │ │ BERT/        │  │ EfficientNet   │  ┌────▼───────────┐            │
│  │ │ DistilBERT   │  │ (nudity,       │  │ Image pipeline │            │
│  │ │ Multi-label  │  │  violence,     │  │ per frame      │            │
│  │ │ (hate, spam, │  │  weapons,      │  └────┬───────────┘            │
│  │ │  sexual,     │  │  hate symbols) │       │                        │
│  │ │  violence,   │  └────┬───────────┘  ┌────▼───────────┐            │
│  │ │  self_harm)  │       │              │ Audio Pipeline │            │
│  │ └──┬───────────┘  ┌────▼───────────┐  │ (Whisper STT   │            │
│  │    │              │ OCR (text in   │  │  -> text pipe, │            │
│  │    │              │  image ->      │  │  audio event   │            │
│  │    │              │  text pipeline)│  │  classifier)   │            │
│  │    │              └────┬───────────┘  └────┬───────────┘            │
│  │ ┌──▼───────────┐       │                   │                        │
│  │ │ LLM (border- │       │                   │                        │
│  │ │  line only,  │       │                   │                        │
│  │ │  score 0.3-  │       │                   │                        │
│  │ │  0.7, < 2s)  │       │                   │                        │
│  │ └──────────────┘       │                   │                        │
│  │                        │                   │                        │
│  └────┬───────────────────┴───────────────────┘                        │
│       │                                                                │
│  ┌────▼───────────┐                                                    │
│  │ Score          │ (combine all model outputs into                    │
│  │ Aggregator     │  per-category violation scores)                    │
│  └────┬───────────┘                                                    │
│       │                                                                │
│  ┌────▼───────────┐                                                    │
│  │ Policy Engine  │ (apply region + content_type + user_age            │
│  │ (configurable  │  specific thresholds from policy table)            │
│  │  rules per     │                                                    │
│  │  region)       │                                                    │
│  └────┬───────────┘                                                    │
│       │                                                                │
└───────│────────────────────────────────────────────────────────────────┘
        │
┌───────│────────────────────────────────────────────────────────────────┐
│       │              ACTION & FEEDBACK LAYER                           │
│       │                                                                │
│  ┌────┴──────────────┬───────────────────┐                             │
│  │                   │                   │                             │
│  ▼                   ▼                   ▼                             │
│  AUTO-ALLOW       FLAG FOR REVIEW     AUTO-REMOVE                      │
│  (score < 0.3)    (0.3 - 0.9)        (score > 0.9)                     │
│  │                   │                   │                             │
│  │              ┌────▼───────────┐       │                             │
│  │              │ Human Review   │  ┌────▼───────────┐                 │
│  │              │ Queue (Redis   │  │ Content        │                 │
│  │              │  sorted set,   │  │ Removal        │                 │
│  │              │  priority =    │  │ Service        │                 │
│  │              │  severity x    │  │ (hide content, │                 │
│  │              │  reach x       │  │  increment     │                 │
│  │              │  time_sens.)   │  │  user strikes, │                 │
│  │              └────┬───────────┘  │  notify user)  │                 │
│  │                   │              └────┬───────────┘                 │
│  │              ┌────▼───────────┐       │                             │
│  │              │ Analyst        │       │                             │
│  │              │ Dashboard      │       │                             │
│  │              │ (review tool,  │       │                             │
│  │              │  context,      │       │                             │
│  │              │  precedents,   │       │                             │
│  │              │  one-click     │       │                             │
│  │              │  actions)      │       │                             │
│  │              └────┬───────────┘       │                             │
│  │                   │                   │                             │
│  │              ┌────▼───────────┐       │                             │
│  │              │ Decision:      │       │                             │
│  │              │ approve/remove/│       │                             │
│  │              │ escalate/warn  │       │                             │
│  │              └────┬───────────┘       │                             │
│  │                   │                   │                             │
│  └───────────────────┼───────────────────┘                             │
│                      │                                                 │
│               ┌──────▼──────┐                                          │
│               │    Kafka    │ (moderation-decisions topic)             │
│               └──────┬──────┘                                          │
│                      │                                                 │
│    ┌─────────────────┼─────────────────┬──────────────────┐            │
│    │                 │                 │                  │            │
│ ┌──▼──────┐   ┌──────▼──────┐   ┌──────▼──────┐   ┌───────▼──────┐     │
│ │User     │   │Model        │   │Strike       │   │Analytics     │     │
│ │Notif    │   │Feedback     │   │Service      │   │(ClickHouse:  │     │
│ │(removal │   │Pipeline     │   │(progressive │   │ precision,   │     │
│ │ reason, │   │(reviewer    │   │ enforcement:│   │ recall,      │     │
│ │ appeal  │   │ decisions   │   │ warn->ban)  │   │ review time, │     │
│ │ link)   │   │ -> retrain  │   │             │   │ model drift) │     │
│ └─────────┘   │ ML weekly)  │   └─────────────┘   └──────────────┘     │
│               └─────────────┘                                          │
│                                                                        │
│  DATA STORES:                                                          │
│  ┌─────────────┐ ┌────────┐ ┌───────┐ ┌───────────┐ ┌─────────┐        │
│  │ PostgreSQL  │ │ Redis  │ │ Kafka │ │ ClickHouse│ │ S3      │        │
│  │ (decisions, │ │ (review│ │ (all  │ │ (analytics│ │ (content│        │
│  │  policies,  │ │  queue,│ │ events│ │  model    │ │  for    │        │
│  │  strikes,   │ │  trust │ │ async)│ │  metrics) │ │  review)│        │
│  │  appeals)   │ │  score)│ │       │ │           │ │         │        │
│  └─────────────┘ └────────┘ └───────┘ └───────────┘ └─────────┘        │
└────────────────────────────────────────────────────────────────────────┘
`;
