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
┌──────▼──────┐
│  Trie       │  ← Pre-built, periodically refreshed
│  (In-Memory)│
└─────────────┘

════════════════════ Offline Data Pipeline ════════════════════

┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  Search Logs │     │   Kafka      │     │  Flink /     │
│  (raw query  │────▶│ (search-     │────▶│  Spark       │
│   events)    │     │  events)     │     │ (Aggregate)  │
└──────────────┘     └──────────────┘     └──────┬───────┘
                                                  │
                                          ┌───────▼───────┐
                                          │  Aggregated   │
                                          │  Query DB     │
                                          │ (query→count) │
                                          └───────┬───────┘
                                                  │
                                          ┌───────▼───────┐
                                          │  Trie Builder │
                                          │  (Offline)    │
                                          └───────┬───────┘
                                                  │
                                          ┌───────▼───────┐
                                          │  Trie Blob    │
                                          │  (S3 / HDFS)  │  ← Serialized trie
                                          └───────────────┘
                                                  │
                                         (pulled by autocomplete
                                          servers on refresh)
`;
