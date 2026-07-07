export const architectureAscii = `
┌──────────────┐
│    Client    │  ← Debounce: only send request after 100ms of no typing
└──────┬───────┘
       │
┌──────▼───────┐
│    CDN       │  ← Cache popular prefixes at edge
└──────┬───────┘
       │
┌──────▼───────┐
│ API Gateway  │
└──────┬───────┘
       │
┌──────▼───────────────┐
│  Autocomplete        │
│  Service             │  ← In-memory Trie lookup
│  (Stateless Servers) │
└──────┬───────────────┘
       │
       ├──────────────────┐
       │                  │
┌──────▼──────┐    ┌──────▼──────┐
│  Trie       │    │  Redis      │
│  (In-Memory)│    │ (Trending   │
│  refreshed  │    │  Overlay    │
│  from S3    │    │  ZSET)      │
└─────────────┘    └─────────────┘

════════════════════ Offline Data Pipeline ════════════════════

┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  Search Logs │     │   Kafka      │     │  Flink /     │
│  (raw query  │────►│ (search-     │────►│  Spark       │
│   events)    │     │  events)     │     │ (Aggregate)  │
└──────────────┘     └──────────────┘     └──────┬───────┘
                                                 │
                                          ┌──────▼───────┐
                                          │  Aggregated  │
                                          │  Query DB    │
                                          │ (query→count)│
                                          └───────┬──────┘
                                                  │
                                          ┌───────▼───────┐
                                          │  Trie Builder │
                                          │  (Offline)    │
                                          └───────┬───────┘
                                                  │
                    ┌─────────────────────────────┼──────────────────┐
                    │                             │                  │
            ┌───────▼───────┐             ┌───────▼───────┐    ┌─────▼──────┐
            │  Trie Blob    │             │  Redis        │    │ Aggregated │
            │  (S3 / HDFS)  │             │ trending:     │    │ Query DB   │
            └───────────────┘             │ queries ZSET  │    └────────────┘
                    │                     └───────────────┘
           (pulled by autocomplete
            servers on refresh)
`;

export const flinkStreamingAscii = `
    Kafka (search-events)
      │
  ┌───▼────────────────────────────────────────────┐
  │  Source: KafkaSource<SearchEvent>              │
  │  Parallelism: 16 (matches Kafka partitions)    │
  └───┬────────────────────────────────────────────┘
      │
  ┌───▼────────────────────────────────────────────┐
  │  KeyBy: query_string (normalized, lowercased)  │
  │  Each unique query processed by one subtask    │
  └───┬────────────────────────────────────────────┘
      │
  ┌───▼────────────────────────────────────────────┐
  │  Window: Sliding(size=1h, slide=5min)          │
  │                                                │
  │  Every 5 minutes, compute count of each query  │
  │  in the last 1 hour                            │
  │                                                │
  │  Watermark: BoundedOutOfOrderness(30 seconds)  │
  │  Late events: side output to late-events topic │
  └───┬────────────────────────────────────────────┘
      │
  ┌───▼────────────────────────────────────────────┐
  │  Process: Compare against 24h baseline         │
  │                                                │
  │  baseline = 24h_avg_count (from Redis/state)   │
  │  current = 1h_window_count                     │
  │  trending_score = current / max(baseline, 10)  │
  │                                                │
  │  If trending_score > 3.0 → TRENDING            │
  │  If trending_score > 10.0 → VIRAL              │
  └───┬────────────────────────────────────────────┘
      │
  ┌───▼────────────────────────────────────────────┐
  │  Sink: Write trending queries to Redis         │
  │    ZADD trending:queries {trending_score} {q}  │
  │    EXPIRE trending:queries 3600                │
  │                                                │
  │  Autocomplete Service: on each request, merge: │
  │    main_trie.search(prefix) ∪ trending.search  │
  │    → Combined top-10, trending queries boosted │
  └────────────────────────────────────────────────┘
`;
