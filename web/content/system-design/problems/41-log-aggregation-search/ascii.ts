export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────────┐
│                               LOG SOURCES                                     │
│                                                                               │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────────────────┐ │
│  │ Applications     │  │ Infrastructure   │  │ Cloud Platform Sources       │ │
│  │ stdout / files   │  │ syslog, kernel,  │  │ K8s, Lambda, CloudWatch      │ │
│  │ JSON / plain     │  │ systemd          │  │ and managed services         │ │
│  └────────┬─────────┘  └────────┬─────────┘  └─────────────┬────────────────┘ │
│           │                     │                          │                  │
└───────────┼─────────────────────┼──────────────────────────┼──────────────────┘
            │                     │                          │
┌───────────▼─────────────────────▼──────────────────────────▼──────────────────┐
│                          COLLECTION LAYER                                     │
│                                                                               │
│  ┌─────────────────────────────────────────────────────────────────────────┐  │
│  │ Log Agent / Collector                                                   │  │
│  │ Vector / Filebeat / Fluentd for host and container sources, plus        │  │
│  │ cloud collectors or exports for managed cloud sources                   │  │
│  │                                                                         │  │
│  │ 1. Tail files / capture stdout                                          │  │
│  │ 2. Assemble multiline stack traces                                      │  │
│  │ 3. Parse JSON, Grok regex, or custom formats                            │  │
│  │ 4. Enrich hostname, service_name, env, cluster                          │  │
│  │ 5. Redact PII at the edge                                               │  │
│  │ 6. Rate limit: 1,000 lines/sec per container/source                     │  │
│  │ 7. Buffer: memory + persistent local disk, up to 1 GB per agent         │  │
│  │ 8. Batch: 1,000 lines or 5 seconds, compressed with ZSTD                │  │
│  │ 9. Send to Kafka with retry + backoff                                   │  │
│  │                                                                         │  │
│  │ Collection SLO: acknowledge only after durable local write. Host loss   │  │
│  │ needs replicated remote buffering for the same durability guarantee.    │  │
│  └──────────────────────────────────────┬──────────────────────────────────┘  │
└─────────────────────────────────────────┼─────────────────────────────────────┘
                                          │ Kafka producer protocol
                                          │ compressed batches
                                          ▼
┌───────────────────────────────────────────────────────────────────────────────┐
│                                KAFKA CLUSTER                                  │
│                                                                               │
│  ┌────────────────────────────────────────────────────────────────────────┐   │
│  │ Topic: logs-raw                                                        │   │
│  │ 1M lines/sec baseline • 500 MB/s sustained • 43 TB/day raw             │   │
│  │ 1,024 partitions • key = hash(service_name, source_id)                 │   │
│  │ 48 hour retention for reprocessing and live tail                       │   │
│  │ RF=3 • min.insync.replicas=2 • acks=all • idempotent producer          │   │
│  │ Unclean leader election disabled to avoid acknowledged data loss       │   │
│  │                                                                        │   │
│  │ Event: timestamp, event_id, service_name, source_id, host, level,      │   │
│  │        message, trace_id, labels                                       │   │
│  │ event_id remains stable across retries and replays.                    │   │
│  └──────────────────────────────────────┬─────────────────────────────────┘   │
└─────────────────────────────────────────┼─────────────────────────────────────┘
                                          │
                         INDEPENDENT KAFKA CONSUMER GROUPS
                  ┌───────────────────────┼─────────────────────────┐
                  │                       │                         │
        ┌─────────▼──────────┐  ┌─────────▼─────────┐     ┌─────────▼──────────┐
        │ Log Processor /    │  │ Alert Evaluator   │     │ Live Tail Filter / │
        │ Indexer Workers    │  │                   │     │ Router             │
        │                    │  │ Match OOM, disk   │     │ Shared processors  │
        │ • Parse + validate │  │ full, error rate  │     │ route common       │
        │ • PII validation   │  │ and critical      │     │ filters to bounded │
        │ • Bulk index       │  │ patterns          │     │ filtered Kafka     │
        │ • 500 docs/bulk    │  │                   │     │ topics             │
        │ • 5,000 docs/5 sec │  │ → PagerDuty /     │     └─────────┬──────────┘
        │   worker equivalent│  │   Slack           │               │
        │ • ES doc ID=       │  └───────────────────┘               ▼
        │   event_id         │                          ┌─────────────────────┐
        │ • Retry failed     │                          │ Filtered Kafka      │
        │   bulk items       │                          │ topics              │
        │   before offset    │                          │ bounded set for     │
        │   acknowledgement  │                          │ live tail consumers │
        └─────────┬──────────┘                          └──────────┬──────────┘
                  │                                                │
          ┌───────┴───────────────┐                                ▼
          │                       │                   ┌──────────────────────┐
          │ success               │ permanently       │ Live Tail Service    │
          │                       │ failed            │ shared consumer pool │
          ▼                       ▼ after retries     │ + subscription       │
┌──────────────────────┐   ┌─────────────────────┐    │   registry           │
│ TIERED STORAGE       │   │ logs-raw-dlq        │    │ + event_id dedup     │
│                      │   │ alert on DLQ growth │    │ + WebSocket push     │
│ HOT: 0–2 days        │   └─────────────────────┘    │ to clients           │
│ Elasticsearch / SSD  │                              │ Cap: 50 concurrent   │
│ • 5 primary + 1 rep  │                              │ sessions/cluster     │
│ • Full text fields   │                              │ Beyond cap: 5s       │
│ • Keyword filters    │                              │ polling fallback     │
│ • message_wildcard   │                              └──────────────────────┘
│ • event_id document  │
│   ID for idempotency │
│                      │
│        │ ILM rollover│
│        ▼             │
│ WARM: 2–30 days      │
│ Elasticsearch / HDD  │
│ • Read only          │
│ • Shrink 5 → 1       │
│ • Force merge after  │
│   rollover           │
│                      │
│        │ after 30d   │
│        ▼             │
│ COLD: 30–90 days     │
│ Searchable snapshots │
│ in regional S3       │
│ • No dedicated       │
│   snapshot replicas  │
│ • Optional Parquet   │
│   export             │
│                      │
│        │ after 90d   │
│        ▼             │
│ ARCHIVE: 90d–1 year  │
│ Glacier              │
│ • Long term storage  │
│ • Outside normal     │
│   recent search path │
│                      │
│ Recovery: restore    │
│ Elasticsearch snaps  │
│ from regional S3 and │
│ replay recent Kafka  │
│ data after snapshot. │
└──────────┬───────────┘
           │
           │ search federation
           ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                           QUERY / ACCESS LAYER                                  │
│                                                                                 │
│  Search API / Query Federation                                                  │
│                                                                                 │
│  1. Last 48h    → Elasticsearch hot tier                                        │
│  2. 2–30 days   → Elasticsearch warm tier                                       │
│  3. 30–90 days  → searchable cold snapshots when requested                      │
│  4. Merge matching results and sort by timestamp                                │
│  5. Last-24-hour bounded queries target <5s latency                             │
│                                                                                 │
│  Pagination: search_after + deterministic event_id tie-breaker, with optional   │
│  PIT for stable pagination with bounded cursor lifetime.                        │
│                                                                                 │
│  Live Tail API → filtered Kafka topics → shared consumer pool → WebSockets      │
└──────────────────────────────────────┬──────────────────────────────────────────┘
                                       │
                              ┌────────▼─────────┐
                              │ Kibana / Grafana │
                              │                  │
                              │ • Search         │
                              │ • Dashboards     │
                              │ • Log stream     │
                              │ • Live tail      │
                              └──────────────────┘

                           REGIONAL DEPLOYMENT
      Each region runs independent Kafka + Elasticsearch clusters.
      Cross-region searches are federated and may have higher latency.
`;
