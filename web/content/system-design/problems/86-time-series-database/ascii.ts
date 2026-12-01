export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                        DATA SOURCES                                    │
│  Prometheus agents, Telegraf, StatsD, IoT devices, App metrics         │
│  Write protocol: HTTP, gRPC, UDP (StatsD), Prometheus remote_write     │
└───────────────────────────┬────────────────────────────────────────────┘
                            │
┌───────────────────────────▼────────────────────────────────────────────┐
│                     INGESTION LAYER                                    │
│                                                                        │
│  ┌─────────────────────────────────────────────────────────────┐       │
│  │  Write Gateway (Stateless, horizontally scalable)           │       │
│  │  - Parse incoming data points                               │       │
│  │  - Validate metric names, tag cardinality                   │       │
│  │  - Assign to partition (by metric + tags hash)              │       │
│  │  - Write to WAL (local disk)                                │       │
│  │  - Batch and forward to storage nodes                       │       │
│  └──────────────────────┬──────────────────────────────────────┘       │
│                         │                                              │
│  ┌──────────────────────▼──────────────────────────────────────┐       │
│  │  Kafka (Buffer & Replication, skipped at 1 node)            │       │
│  │  Topic: metrics-raw (256 partitions, hash of metric+tags)   │       │
│  │  - Decouples ingestion from storage                         │       │
│  │  - Replay capability for reprocessing                       │       │
│  │  - Retention: 24h                                           │       │
│  └──────────────────────┬──────────────────────────────────────┘       │
│                         │                                              │
└─────────────────────────│──────────────────────────────────────────────┘
                          │
┌─────────────────────────│──────────────────────────────────────────────┐
│                  STORAGE ENGINE LAYER                                  │
│                         │                                              │
│    ┌────────────────────▼─────────────────────┐                        │
│    │  Ingester / Storage Node                 │                        │
│    │  (Multiple nodes, each owns a shard)     │                        │
│    │                                          │                        │
│    │  ┌──────────────────────────────────┐    │                        │
│    │  │  In-Memory Buffer (Write Buffer) │    │                        │
│    │  │  - Current 2-hour block          │    │                        │
│    │  │  - Head chunk per series         │    │                        │
│    │  │  - Gorilla-compressed in memory  │    │                        │
│    │  │  - WAL for durability            │    │                        │
│    │  │  - Out-of-order window: 30 min   │    │                        │
│    │  └──────────────┬───────────────────┘    │                        │
│    │                 │ (every 2 hours)        │                        │
│    │  ┌──────────────▼───────────────────┐    │                        │
│    │  │  Block Compactor                 │    │                        │
│    │  │  - Flush memory → immutable block│    │                        │
│    │  │  - Compact: merge small blocks   │    │                        │
│    │  │    into larger blocks            │    │                        │
│    │  │  - Create index for block        │    │                        │
│    │  └──────────────┬───────────────────┘    │                        │
│    │                 │                        │                        │
│    │  ┌──────────────▼───────────────────┐    │                        │
│    │  │  Block Storage (Local Disk/S3)   │    │                        │
│    │  │                                  │    │                        │
│    │  │  Block structure:                │    │                        │
│    │  │  /block-001/                     │    │                        │
│    │  │    meta.json    (time range,     │    │                        │
│    │  │                  sample counts)  │    │                        │
│    │  │    index         (inverted index │    │                        │
│    │  │                  label → series) │    │                        │
│    │  │    chunks/       (compressed     │    │                        │
│    │  │                  time-value data)│    │                        │
│    │  │    tombstones    (deletions)     │    │                        │
│    │  └──────────────────────────────────┘    │                        │
│    └──────────────────────────────────────────┘                        │
│                                                                        │
│    ┌──────────────────────────────────────────┐                        │
│    │  Downsampler (Background Process)        │                        │
│    │  - Read raw data → compute 1min agg      │                        │
│    │  - Read 1min data → compute 1hour agg    │                        │
│    │  - Aggregates: MAX, AVG, MIN, P95        │                        │
│    │  - Store downsampled data as separate    │                        │
│    │    time series                           │                        │
│    └──────────────────────────────────────────┘                        │
│                                                                        │
│    ┌──────────────────────────────────────────┐                        │
│    │  Retention Manager                       │                        │
│    │  - Delete blocks older than retention    │                        │
│    │  - Raw: 7 days                           │                        │
│    │  - 1-min: 90 days                        │                        │
│    │  - 1-hour: 2 years                       │                        │
│    │  - Beyond 2 years: blocks deleted        │                        │
│    └──────────────────────────────────────────┘                        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                       QUERY LAYER                                      │
│                                                                        │
│    ┌──────────────────────────────────────────┐                        │
│    │  Query Frontend                          │                        │
│    │  - Parse PromQL / InfluxQL / SQL         │                        │
│    │  - Query splitting (time range → blocks) │                        │
│    │  - Results cache (Redis, query → result) │                        │
│    │  - Query deduplication                   │                        │
│    │  - Pick tier by range (raw/1m/1h)        │                        │
│    └──────────────────────┬───────────────────┘                        │
│                           │                                            │
│    ┌──────────────────────▼───────────────────┐                        │
│    │  Query Engine (Distributed)              │                        │
│    │  - Scatter query to relevant shards      │                        │
│    │  - Each shard scans local blocks         │                        │
│    │  - Merge results from all shards         │                        │
│    │  - Apply aggregation functions           │                        │
│    │  - Stream large results                  │                        │
│    └──────────────────────────────────────────┘                        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
