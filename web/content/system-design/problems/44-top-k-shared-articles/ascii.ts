export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│                                SHARE EVENT SOURCES                                        │
│  Social Share   Messaging Share   Email Share   Copy-Link / In-App Share                  │
└──────────────────────────────────────┬────────────────────────────────────────────────────┘
                                       │
                         ┌─────────────▼────────────────┐
                         │ Share API / Validation       │
                         │                              │
                         │ • Auth + validate request    │
                         │ • Deterministic URL          │
                         │   normalization              │
                         │ • Async shortener / alias    │
                         │   resolution + reconciliation│
                         │ • Produce canonical hash /   │
                         │   article_id                 │
                         │ • Idempotency-Key → event_id │
                         │ • Enqueue and return 202     │
                         └─────────────┬────────────────┘
                                       │
┌──────────────────────────────────────▼───────────────────────────────────────────────────┐
│                                   Kafka: share-events                                    │
│  64 partitions • RF=3 • min.insync.replicas=2 • acks=all • idempotence                   │
│  event_id • article_id • canonical_url_hash • user_id • platform • region • category     │
│  server_timestamp                                                                        │
│  Baseline key: article_id → preserves per-article order                                  │
│  Hot-key mode: article_id + deterministic shard → relaxed global order                   │
│  DLQ: share-events-dlq                                                                   │
└──────────────────────────────────────┬───────────────────────────────────────────────────┘
                                       │
                 ┌─────────────────────┼──────────────────────┐
                 │                     │                      │
        ┌────────▼──────────┐  ┌───────▼──────────────┐  ┌────▼─────────────────┐
        │ Window / Pane     │  │ Top-K Aggregator     │  │ ClickHouse           │
        │ Counter (Flink)   │  │ (Flink)              │  │ Ingest Worker        │
        │                   │  │                      │  │                      │
        │ • 5-min panes     │  │ • Bounded candidates │  │ • Durable raw share  │
        │   by article,     │  │   per leaderboard    │  │   event history      │
        │   region,         │  │   context            │  │ • event_id           │
        │   category        │  │ • Space-Saving /     │  │   idempotency        │
        │                   │  │   Count-Min + heap   │  │ • Micro-batch every  │
        │ Windows:          │  │   refinement         │  │   10 seconds         │
        │ 1h  = 12 panes    │  │ • Merge recent pane  │  │ • Hourly exact MV    │
        │ 24h = 288         │  │   candidates         │  │   for reconciliation │
        │ 7d  = 2,016       │  │ • Flush ranked views │  │   and audit          │
        │ 30d = 8,640       │  │   every 60 seconds   │  │                      │
        │                   │  │ • Hot article: 8     │  └──────────┬───────────┘
        │ • Watermarks      │  │   deterministic      │             │ raw events
        │ • Allowed lateness│  │   shards + stage-2   │             ▼
        │ • Corrections     │  │   merge              │  ┌─────────────────────┐
        └────────┬──────────┘  └──────────┬───────────┘  │    ClickHouse       │
                 │ pane summaries         │ ranked views │ share_events + MV   │
                 └───────────────────────►└──────┬──────►│ exact reconciliation│
                                                 │       │ + historical audit  │
                                                 │       └─────────┬───────────┘
                                                 │                 │ corrective refresh
                                                 ▼                 └─────────────┐
                                       ┌────────────────────┐                    │
                                       │      Redis         │◄───────────────────┘
                                       │                    │
                                       │ ZSET leaderboards  │
                                       │ topk:{window}:     │
                                       │ {region}:{category}│
                                       │ member = article_id│
                                       │ score = share_count│
                                       │   + fractional     │
                                       │   tie-break        │
                                       │ TTL = 2 x window   │
                                       │ + trim / rebuild   │
                                       │   every 60 seconds │
                                       │                    │
                                       │ Hash: article_meta:│
                                       │   {article_id}     │
                                       │ title / URL / image│
                                       │ publisher /category│
                                       │ TTL = 7 days       │
                                       └──────────┬─────────┘
                                                  │
                                                  │ regional leaderboard copies
                                                  ▼
                                       ┌────────────────────┐
                                       │ Regional Redis     │
                                       │ leaderboard copies │
                                       └──────────┬─────────┘
                                                  │
                                                  ▼
                                       ┌────────────────────┐
                                       │      Top-K API     │
                                       │                    │
                                       │ GET /top-articles  │
                                       │ ZREVRANGE 0 99     │
                                       │ WITHSCORES         │
                                       │ Redis lookup <5ms  │
                                       │ API p99 <50ms      │
                                       └────────────────────┘

        Hot article path: hash(event_id) % 8 → deterministic counter shards → stage-2 merge.
        Raw share events remain durable in Kafka for replay, and ClickHouse reconciliation can
        trigger corrective Redis leaderboard refreshes.
`;
