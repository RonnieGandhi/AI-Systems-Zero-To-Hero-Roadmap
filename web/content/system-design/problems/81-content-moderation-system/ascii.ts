export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    CONTENT INGESTION                                   │
│                                                                        │
│  Post/Comment/Story/Message Upload                                     │
│       |                                                                │
│  ┌────v───────────┐                                                    │
│  | Content        |  (text extracted, media URLs resolved,             │
│  | Pre-Processor  |   user trust score fetched from Redis,             │
│  | Service        |   content hash computed for dedup)                 │
│  └────┼───────────┘                                                    │
│       |                                                                │
│  ┌────v───────────┐                                                    │
│  |    Kafka       | (moderation-requests topic,                        │
│  |                |  partitioned by content_type)                      │
│  └────┬───────────┘                                                    │
└───────|────────────────────────────────────────────────────────────────┘
        |
┌───────|────────────────────────────────────────────────────────────────┐
│       |           MODERATION PIPELINE                                  │
│       |                                                                │
│  ┌────v───────────┐                                                    │
│  | Router         | (route to appropriate moderation pipeline          │
│  | Service        |  based on content_type: text/image/video/audio)    │
│  └────┼───────────┘                                                    │
│       |                                                                │
│  ┌────┴────────────────────┬────────────────────┐                      │
│  |                         |                    |                      │
│  |   TEXT PIPELINE         |  IMAGE PIPELINE    |  VIDEO PIPELINE      │
│  |                         |                    |                      │
│  | ┌──v───────────┐  ┌────v───────────┐  ┌────v───────────┐           │
│  | | Keyword/     |  | PhotoDNA /     |  | Key Frame      |           │
│  | | Bloom Filter |  | pHash Match    |  | Extraction     |           │
│  | | (< 1ms)      |  | (CSAM check,  |  | (every 2s ┼    |           │
│  | └──v───────────┘  |  < 10ms,       |  |  scene change) |           │
│  |    |              |  MANDATORY)     |  ┌────v───────────┘           │
│  | ┌──v───────────┐  ├────v───────────┘       |                       │
│  | | BERT/        |  | EfficientNet  |  ┌────v───────────┐           │
│  | | DistilBERT   |  | (nudity,      |  | Image pipeline |           │
│  | | Multi-label  |  |  violence,    |  | per frame      |           │
│  | | (hate, spam, |  |  weapons,     |  └────v───────────┘           │
│  | |  sexual,     |  |  hate symbols)|       |                       │
│  | |  violence,   |  └────v───────────┘  ┌────v───────────┐           │
│  | |  self_harm)  |       |              | Audio Pipeline |           │
│  | └──v───────────┘  ┌────v───────────┐  | (Whisper STT   |           │
│  |    |              | OCR (text in   |  |  -> text pipe, |           │
│  |    |              |  image ->      |  |  audio event   |           │
│  |    |              |  text pipeline)|  |  classifier)   |           │
│  |    |              └────v───────────┘  └────v───────────┘           │
│  |    |                   |                   |                       │
│  | ┌──v───────────┐       |                   |                       │
│  | | LLM (border- |       |                   |                       │
│  | |  line only,  |       |                   |                       │
│  | |  score 0.3-  |       |                   |                       │
│  | |  0.7, < 2s)  |       |                   |                       │
│  | └──────────────┘       |                   |                       │
│  └────┬────────────────────┼───────────────────┘                      │
│       |                                                                │
│  ┌────v───────────┐                                                    │
│  | Score          | (combine all model outputs into                    │
│  | Aggregator     |  per-category violation scores)                    │
│  └────┬───────────┘                                                    │
│       |                                                                │
│  ┌────v───────────┐                                                    │
│  | Policy Engine  | (apply region ┼ content_type ┼ user_age            │
│  | (configurable  |  specific thresholds from policy table)            │
│  |  rules per     |                                                    │
│  |  region)       |                                                    │
│  └────┬───────────┘                                                    │
│       |                                                                │
└───────|────────────────────────────────────────────────────────────────┘
        |
┌───────|────────────────────────────────────────────────────────────────┐
│       |              ACTION & FEEDBACK LAYER                           │
│       |                                                                │
│  ┌────┴─────────────┼───────────────────┘                              │
│  |                   |                   |                              │
│  v                   v                   v                              │
│  AUTO-ALLOW       FLAG FOR REVIEW     AUTO-REMOVE                      │
│  (score < 0.3)    (0.3 - 0.9)        (score > 0.9)                    │
│  |                   |                   |                              │
│  |              ┌────v───────────┐       |                              │
│  |              | Human Review   |  ┌────v───────────┐                 │
│  |              | Queue (Redis   |  | Content        |                 │
│  |              |  sorted set,   |  | Removal        |                 │
│  |              |  priority =    |  | Service        |                 │
│  |              |  severity ×    |  | (hide content, |                 │
│  |              |  reach ×       |  |  increment     |                 │
│  |              |  time_sens.)   |  |  user strikes, |                 │
│  |              └────┬───────────┘  |  notify user)  |                 │
│  |                   |              └────┬───────────┘                 │
│  |              ┌────v───────────┐       |                              │
│  |              | Analyst        |       |                              │
│  |              | Dashboard      |       |                              │
│  |              | (review tool,  |       |                              │
│  |              |  context,      |       |                              │
│  |              |  precedents,   |       |                              │
│  |              |  one-click     |       |                              │
│  |              |  actions)      |       |                              │
│  |              └────┬───────────┘       |                              │
│  |                   |                   |                              │
│  |              ┌────v───────────┐       |                              │
│  |              | Decision:      |       |                              │
│  |              | approve/remove/|       |                              │
│  |              | escalate/warn  |       |                              │
│  |              └────┬───────────┘       |                              │
│  |                   |                   |                              │
│  └───────────────────┼───────────────────┘                              │
│                      |                                                  │
│               ┌──────v──────┐                                          │
│               |    Kafka    | (moderation-decisions topic)              │
│               └──────┬──────┘                                          │
│                      |                                                  │
│    ┌─────────────────┼──────────────────┬───────────────────┐          │
│    |                 |                  |                   |          │
│ ┌──v──────┐   ┌──────v──────┐   ┌──────v──────┐   ┌───────v──────┐   │
│ |User     |   |Model        |   |Strike       |   |Analytics     |   │
│ |Notif    |   |Feedback     |   |Service      |   |(ClickHouse:  |   │
│ |(removal |   |Pipeline     |   |(progressive |   | precision,   |   │
│ | reason, |   |(reviewer    |   | enforcement:|   | recall,      |   │
│ | appeal  |   | decisions   |   | warn->ban)  |   | review time, |   │
│ | link)   |   | -> retrain  |   |             |   | model drift) |   │
│ └─────────┘   | ML weekly)  |   └─────────────┘   └──────────────┘   │
│               └─────────────┘                                          │
│                                                                        │
│  DATA STORES:                                                          │
│  ┌─────────────┐ ┌────────┐ ┌───────┐ ┌───────────┐ ┌────────┐       │
│  | PostgreSQL  | | Redis  | | Kafka | | ClickHouse| | S3     |       │
│  | (decisions, | | (review| | (all  | | (analytics| | (content|      │
│  |  policies,  | |  queue,| | events| |  model    | |  for   |       │
│  |  strikes,   | |  trust | | async)| |  metrics) | |  review)|      │
│  |  appeals)   | |  score)| |       | |           | |        |       │
│  └─────────────┘ └────────┘ └───────┘ └───────────┘ └────────┘       │
└────────────────────────────────────────────────────────────────────────┘
`;
