export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                        DATA SOURCES                                    │
│  Prometheus agents, Telegraf, StatsD, IoT devices, App metrics        │
│  Write protocol: HTTP, gRPC, UDP (StatsD), Prometheus remote_write    │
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
│  │  Kafka (Optional — Buffer & Replication)                    │       │
│  │  Topic: metrics-raw (partitioned by metric hash)            │       │
│  │  - Decouples ingestion from storage                         │       │
│  │  - Replay capability for reprocessing                       │       │
│  │  - Retention: 24h                                           │       │
│  └──────────────────────┬──────────────────────────────────────┘       │
│                         │                                              │
└─────────────────────────│──────────────────────────────────────────────┘
                          │
┌─────────────────────────│──────────────────────────────────────────────┐
│                  STORAGE ENGINE LAYER                                   │
│                         │                                              │
│    ┌────────────────────▼─────────────────────┐                        │
│    │  Ingester / Storage Node                 │                        │
│    │  (Multiple nodes, each owns a shard)     │                        │
│    │                                          │                        │
│    │  ┌──────────────────────────────────┐    │                        │
│    │  │  In-Memory Buffer (Write Buffer) │    │                        │
│    │  │  - Current 2-hour block           │    │                        │
│    │  │  - Head chunk per series          │    │                        │
│    │  │  - Gorilla-compressed in memory   │    │                        │
│    │  │  - WAL for durability             │    │                        │
│    │  └──────────────┬───────────────────┘    │                        │
│    │                 │ (every 2 hours)         │                        │
│    │  ┌──────────────▼───────────────────┐    │                        │
│    │  │  Block Compactor                  │    │                        │
│    │  │  - Flush memory → immutable block │    │                        │
│    │  │  - Compact: merge small blocks    │    │                        │
│    │  │    into larger blocks             │    │                        │
│    │  │  - Create index for block         │    │                        │
│    │  └──────────────┬───────────────────┘    │                        │
│    │                 │                         │                        │
│    │  ┌──────────────▼───────────────────┐    │                        │
│    │  │  Block Storage (Local Disk/S3)    │    │                        │
│    │  │                                  │    │                        │
│    │  │  Block structure:                │    │                        │
│    │  │  /block-001/                     │    │                        │
│    │  │    meta.json    (time range,     │    │                        │
│    │  │                  series count)   │    │                        │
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
│    │  - Read raw 15s data → compute 1min agg  │                        │
│    │  - Read 1min data → compute 1hour agg    │                        │
│    │  - Read 1hour data → compute 1day agg    │                        │
│    │  - Store downsampled data as separate    │                        │
│    │    time series                           │                        │
│    └──────────────────────────────────────────┘                        │
│                                                                        │
│    ┌──────────────────────────────────────────┐                        │
│    │  Retention Manager                       │                        │
│    │  - Delete blocks older than retention    │                        │
│    │  - Raw (15s): 7 days                     │                        │
│    │  - 1-min: 30 days                        │                        │
│    │  - 1-hour: 1 year                        │                        │
│    │  - 1-day: forever                        │                        │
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
│    └──────────────────────┬───────────────────┘                        │
│                           │                                            │
│    ┌──────────────────────▼───────────────────┐                        │
│    │  Query Engine (Distributed)              │                        │
│    │  - Scatter query to relevant shards      │                        │
│    │  - Each shard scans local blocks         │                        │
│    │  - Merge results from all shards         │                        │
│    │  - Apply aggregation functions            │                        │
│    │  - Stream large results                   │                        │
│    └──────────────────────────────────────────┘                        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
