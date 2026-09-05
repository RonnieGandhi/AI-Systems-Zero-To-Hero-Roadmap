export const architectureAscii = `
                                ┌─────────────────────────────────────────┐
                                │                 Client                  │  ← Debounce 100-200ms; client-side cache & prefetch
                                └────────────────────┬────────────────────┘
                                                     │ keystroke query
                                ┌────────────────────▼────────────────────┐
                                │                Edge CDN                 │  ← 1h TTL for stable prefixes; ≤5m / bypass
                                │          (absorbs 30%-50% QPS)          │    for trending / personalization
                                └────────────────────┬────────────────────┘
                                                     │ cache miss
                                ┌────────────────────▼────────────────────┐
                                │               API Gateway               │  ← Rate limiting, auth (<5ms)
                                │      (1-in-10 fixed-rate sampling)      │    Samples queries for offline log pipeline
                                └────────────────────┬────────────────────┘
                                                     │
                                ┌────────────────────▼────────────────────┐
                                │              Prefix Router              │  ← Consistent-hash routing on prefix (<5ms)
                                │        (Consistent Hash Routing)        │    Routes to shard tier; manages hot splits
                                └────────────────────┬────────────────────┘
                                                     │
            ┌────────────────────────────────────────▼────────────────────────────────────────┐
            │                     Autocomplete Service Fleet (Stateless)                      │
            │          Canonical: 6 shard tiers × ~50 GB, 3 replicas (~900 GB RAM)            │
            │          (Scale-out alternative: 256–4,096 fine-grained prefix shards)          │
            │                                                                                 │
            │  ┌───────────────────────────────────┐   ┌───────────────────────────────────┐  │
            │  │  Main Immutable Trie (~50 GB/tier)│   │  In-Memory Trending Trie Overlay  │  │
            │  │ • 6 shard tiers × 3 replicas      │   │ • Lightweight local overlay       │  │
            │  │ • Precomputed top-10 per node     │   │ • Real-time breaking spike lookup │  │
            │  │ • O(prefix len) zero-lock lookup  │   │ • Synced every 5m from Redis      │  │
            │  │ • Hourly hot swap from S3         │   │ • Sub-millisecond prefix lookup   │  │
            │  └─────────────────┬─────────────────┘   └─────────────────┬─────────────────┘  │
            │                    │                                       │                    │
            │                    └───────────────────┬───────────────────┘                    │
            │                                        ▼                                        │
            │                     In-Memory Merge & Deduplication (<15ms)                     │
            │                     main_trie.search ∪ trending_trie.search                     │
            │                     Boost trending, deduplicate, return top-10                  │
            └─────────────────────────────────────────────────────────────────────────────────┘

══════════════════════════════════════ Offline Data Pipelines ══════════════════════════════════════════

     [ Real-Time Streaming: 5-Min Trending ]             [ Batch Rebuild: Hourly Core Trie ]

               Search Logs (1-in-10 sampled)                       Search Logs (1-in-10 sampled)
                                 │                                       │
               ┌─────────────────▼─────────────────┐   ┌─────────────────▼─────────────────┐
               │           Apache Kafka            │   │     Data Lake / Object Store      │
               │       topic: search-events        │   │ (durable long-term logs archive)  │
               │    64 partitions (key=query)      │   │  Raw search logs (1-in-10 sample) │
               │   7-day retention (raw events)    │   │  Partitioned by date & hour       │
               └─────────────────┬─────────────────┘   └─────────────────┬─────────────────┘
                                 │                                       │
               ┌─────────────────▼─────────────────┐   ┌─────────────────▼─────────────────┐
               │           Apache Flink            │   │           Apache Spark            │
               │  Parallelism: 64 (matches Kafka)  │   │   Historical query aggregation    │
               │   Sliding(size=1h, slide=5min)    │   │  Exponential decay: Σ count×0.97^t│
               │  Compare vs 24h baseline velocity │   │   Noise, spam & PII filtering     │
               │  Watermark: 30s | Checkpoint: 30s │   │   Dictionary curation & pruning   │
               └─────────────────┬─────────────────┘   └─────────────────┬─────────────────┘
                                 │                                       │
               ┌─────────────────▼─────────────────┐   ┌─────────────────▼─────────────────┐
               │       Redis Prefix Buckets        │   │        Aggregated Query DB        │
               │    trending:prefix:{pfx} (ZSET)   │   │      (Cassandra / ScyllaDB)       │
               │    trending:global (TTL: 1 hour)  │   │   query_text → frequency score    │
               │Prefix bucket narrows candidate set│   │   Partitioned by normalized query │
               └─────────────────┬─────────────────┘   └─────────────────┬─────────────────┘
                                 │                                       │
                                 │ syncs every 5 min   ┌─────────────────▼─────────────────┐
                                 │ to local overlay    │           Trie Builder            │
                                 ▼                     │      (Offline Batch Indexer)      │
               ┌───────────────────────────────────┐   │  Precomputes top-10 per node      │
               │      In-Memory Trending Trie      │   │  Builds compact binary trie blobs │
               │  (on Autocomplete serving nodes)  │   └─────────────────┬─────────────────┘
               │  Lightweight local overlay (RAM)  │                     │
               │  Sub-ms query on breakout terms   │   ┌─────────────────▼─────────────────┐
               └───────────────────────────────────┘   │         Amazon S3 Buckets         │
                                                       │     Immutable Trie Snapshots      │
                                                       │  6 shard tiers × ~50 GB (~300 GB) │
                                                       │  Versioned immutable artifacts    │
                                                       └─────────────────┬─────────────────┘
                                                                         │
                                                                         │ hourly double-buffered
                                                                         │ atomic pointer swap
                                                                         ▼
                                                       ┌───────────────────────────────────┐
                                                       │        Main Immutable Trie        │
                                                       │  (on Autocomplete serving nodes)  │
                                                       │  Hourly hot swap, zero downtime   │
                                                       │  Zero lock contention on lookups  │
                                                       └───────────────────────────────────┘
`;

export const flinkStreamingAscii = `
    Kafka topic: search-events (64 partitions, key=normalized_query)
      │
  ┌───▼────────────────────────────────────────────────────────────┐
  │  Source: KafkaSource<SearchEvent>                              │
  │  Parallelism: 64 (matches 64 Kafka partitions)                 │
  │  Consumes 1-in-10 sampled query stream from API Gateway        │
  └───┬────────────────────────────────────────────────────────────┘
      │
  ┌───▼────────────────────────────────────────────────────────────┐
  │  KeyBy: query_string (normalized, lowercased)                  │
  │  Each query key deterministically routed to one subtask        │
  └───┬────────────────────────────────────────────────────────────┘
      │
  ┌───▼────────────────────────────────────────────────────────────┐
  │  Window: Sliding(size=1h, slide=5min)                          │
  │                                                                │
  │  Every 5 minutes, compute frequency count of each query        │
  │  over the rolling 1-hour window                                │
  │                                                                │
  │  Watermark: BoundedOutOfOrderness(30 seconds)                  │
  │  Late events: side output to dead-letter queue (DLQ)           │
  │  Checkpointing: state snapshot every 30s (idempotent sinks)    │
  └───┬────────────────────────────────────────────────────────────┘
      │
  ┌───▼────────────────────────────────────────────────────────────┐
  │  Process: Compare against 24h baseline velocity                │
  │                                                                │
  │  baseline = 24h_avg_count (from Redis/state)                   │
  │  current = 1h_window_count                                     │
  │  trending_score = current / max(baseline, 10)                  │
  │                                                                │
  │  If trending_score > 3.0  → TRENDING (breaking news / event)   │
  │  If trending_score > 10.0 → VIRAL (major breaking story)       │
  └───┬────────────────────────────────────────────────────────────┘
      │
  ┌───▼────────────────────────────────────────────────────────────┐
  │  Sink: Prefix-Aware Redis Storage                              │
  │    pfx = query.substring(0, 2)                                 │
  │    ZADD trending:prefix:{pfx} {trending_score} {query}         │
  │    EXPIRE trending:prefix:{pfx} 3600                           │
  │    ZADD trending:global {trending_score} {query}               │
  │                                                                │
  │  Prefix buckets enable O(1) prefix retrieval without scanning  │
  └───┬────────────────────────────────────────────────────────────┘
      │
      │ syncs every 5 minutes
      ▼
  ┌───▼────────────────────────────────────────────────────────────┐
  │  Serving Merge (Autocomplete Service Fleet)                    │
  │    • Sync local In-Memory Trending Trie every 5 min (Redis)    │
  │    • On each keystroke request, execute in-memory union:       │
  │        main_trie.search(prefix) ∪ trending_trie.search(prefix) │
  │    • Boost trending score, deduplicate, return top-10 in <15ms │
  └────────────────────────────────────────────────────────────────┘
`;
