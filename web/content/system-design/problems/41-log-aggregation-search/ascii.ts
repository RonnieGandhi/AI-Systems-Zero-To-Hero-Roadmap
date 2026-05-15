export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│               Log Sources (Thousands of Hosts/Containers)            │
│                                                                       │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐               │
│  │ Application  │  │ Infrastructure│  │ Cloud Native │               │
│  │ (stdout/file)│  │ (syslog,     │  │ (K8s pods,   │               │
│  │              │  │  kernel,     │  │  Lambda,     │               │
│  │ JSON / plain │  │  systemd)    │  │  CloudWatch) │               │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘               │
│         │                  │                  │                       │
│  ┌──────▼──────────────────▼──────────────────▼───────────────────┐  │
│  │              Log Agent (per-host sidecar)                      │  │
│  │              Vector / Filebeat / Fluentd                       │  │
│  │                                                                │  │
│  │  Pipeline:                                                     │  │
│  │  1. Tail log files / capture stdout                           │  │
│  │  2. Multiline aggregation (stack traces → 1 entry)            │  │
│  │  3. Parse: JSON auto-detect, grok regex, custom parsers       │  │
│  │  4. Enrich: add hostname, service_name, env, cluster          │  │
│  │  5. Rate limit: max 1000 lines/sec per source                 │  │
│  │  6. Buffer: in-memory (1000 events) + disk spillover (1 GB)   │  │
│  │  7. Compress: snappy/lz4 before sending                       │  │
│  │  8. Send to Kafka with retry + backoff                        │  │
│  └──────────────────────────┬─────────────────────────────────────┘  │
└─────────────────────────────┼────────────────────────────────────────┘
                              │ gRPC / HTTP (compressed batches)
                              ▼
┌──────────────────────────────────────────────────────────────────────┐
│                         Kafka Cluster                                │
│                                                                       │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ Topic: logs-raw  (RF=3, partitioned by service_name hash)     │  │
│  │ Retention: 48 hours (buffer for reprocessing)                 │  │
│  └────────────────────────────┬───────────────────────────────────┘  │
└───────────────────────────────┼──────────────────────────────────────┘
                                │
              ┌─────────────────┼─────────────────┐
              │                 │                  │
     ┌────────▼────────┐ ┌─────▼──────────┐ ┌─────▼──────────┐
     │ Log Processor   │ │ Alert          │ │ Live Tail      │
     │ (Vector /       │ │ Evaluator      │ │ Service        │
     │  Logstash)      │ │                │ │                │
     │                 │ │ Pattern match: │ │ Kafka consumer │
     │ 1. Deep parse   │ │ • "OOM killed" │ │ per active     │
     │ 2. GeoIP lookup │ │ • "disk full"  │ │ tail session   │
     │ 3. PII redact   │ │ • error rate   │ │                │
     │    (mask emails,│ │   > threshold  │ │ Filter + push  │
     │     SSN, etc.)  │ │                │ │ via WebSocket  │
     │ 4. Route by     │ │ → PagerDuty /  │ │ to client      │
     │    severity     │ │   Slack alert  │ │                │
     └────────┬────────┘ └────────────────┘ └────────────────┘
              │
              │ Bulk index (batch 5000 docs or 5 seconds)
              ▼
┌──────────────────────────────────────────────────────────────────────┐
│                     Storage Layer (Tiered)                            │
│                                                                       │
│  ┌─────────────────────────────────────┐                             │
│  │  HOT TIER (0-48 hours)              │                             │
│  │  Elasticsearch / OpenSearch         │                             │
│  │                                     │                             │
│  │  • Full inverted index on all fields│                             │
│  │  • SSD-backed for fast queries      │                             │
│  │  • 5 shards × 1 replica per index  │                             │
│  │  • Index per day: logs-2026.03.14  │                             │
│  │  • Rolling index with ILM           │                             │
│  └────────────────┬────────────────────┘                             │
│                   │ ILM rollover after 48h                           │
│  ┌────────────────▼────────────────────┐                             │
│  │  WARM TIER (2-30 days)              │                             │
│  │  Elasticsearch (HDD) or S3 Parquet  │                             │
│  │                                     │                             │
│  │  • Force merge: 5 shards → 1 shard │                             │
│  │  • Read-only, compressed            │                             │
│  │  • Slower queries but still indexed │                             │
│  └────────────────┬────────────────────┘                             │
│                   │ ILM after 30 days                                │
│  ┌────────────────▼────────────────────┐                             │
│  │  COLD TIER (30-365 days)            │                             │
│  │  S3 / GCS (object store)            │                             │
│  │                                     │                             │
│  │  • Compressed Parquet files          │                             │
│  │  • Query via Athena / Presto        │                             │
│  │  • Cost: $0.023/GB/month            │                             │
│  │  • Access time: 2-10 seconds        │                             │
│  └────────────────┬────────────────────┘                             │
│                   │ Lifecycle after 365 days                         │
│  ┌────────────────▼────────────────────┐                             │
│  │  ARCHIVE (365+ days / compliance)   │                             │
│  │  S3 Glacier Deep Archive            │                             │
│  │  Cost: $0.00099/GB/month            │                             │
│  │  Retrieval: 12-48 hours             │                             │
│  └─────────────────────────────────────┘                             │
└──────────────────────────────────────────────────────────────────────┘
              │
     ┌────────▼───────────────────────────────────────┐
     │           Query Federation Layer                │
     │                                                 │
     │  Query: "errors from payment-service last 7d"  │
     │                                                 │
     │  1. Last 48h → query Elasticsearch (fast)      │
     │  2. 2-7 days → query warm ES / S3 Parquet      │
     │  3. Merge results, sort by timestamp            │
     │  4. Return to UI                                │
     └────────┬───────────────────────────────────────┘
              │
     ┌────────▼────────┐
     │   Kibana /      │
     │   Grafana UI    │
     │                 │
     │  • Search bar   │
     │  • Log stream   │
     │  • Dashboards   │
     │  • Live tail    │
     └─────────────────┘
`;
