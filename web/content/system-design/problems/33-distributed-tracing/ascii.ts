export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────┐
│                         INSTRUMENTED SERVICES                                    │
│                              (DATA PLANE)                                        │
│                                                                                  │
│  ┌──────────────┐        ┌──────────────┐        ┌──────────────┐                │
│  │  Service A   │ HTTP   │  Service B   │  gRPC  │  Service C   │                │
│  │   (API GW)   │───────►│  (User Svc)  │───────►│  (DB Proxy)  │                │
│  │              │        │              │        │              │                │
│  │ ┌──────────┐ │        │ ┌──────────┐ │        │ ┌──────────┐ │                │
│  │ │ OTel SDK │ │        │ │ OTel SDK │ │        │ │ OTel SDK │ │                │
│  │ │          │ │        │ │          │ │        │ │          │ │                │
│  │ │ • Create │ │        │ │ • Extract│ │        │ │ • Extract│ │                │
│  │ │   root   │ │        │ │   context│ │        │ │   context│ │                │
│  │ │   span   │ │        │ │ • Create │ │        │ │ • Create │ │                │
│  │ │ • Inject │ │        │ │   child  │ │        │ │   child  │ │                │
│  │ │   context│ │        │ │   span   │ │        │ │   span   │ │                │
│  │ │ • Export │ │        │ │ • Add    │ │        │ │ • Add DB │ │                │
│  │ │   to     │ │        │ │   tags   │ │        │ │   tags   │ │                │
│  │ │   agent  │ │        │ │ • Export │ │        │ │ • Export │ │                │
│  │ └────┬─────┘ │        │ └────┬─────┘ │        │ └────┬─────┘ │                │
│  └──────┼───────┘        └──────┼───────┘        └──────┼───────┘                │
│         │ OTLP / local          │ OTLP / local          │ OTLP / local           │
└─────────┼───────────────────────┼───────────────────────┼────────────────────────┘
          │                       │                       │
          ▼                       ▼                       ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│                    NODE LOCAL AGENT LAYER (DAEMONSET)                            │
│                                                                                  │
│  ┌───────────────┐    ┌───────────────┐    ┌───────────────┐                     │
│  │ OTel Agent H1 │    │ OTel Agent H2 │    │ OTel Agent H3 │                     │
│  │               │    │               │    │               │                     │
│  │ • Batch spans │    │ • Batch spans │    │ • Batch spans │                     │
│  │   (5s / 500)  │    │   (5s / 500)  │    │   (5s / 500)  │                     │
│  │ • Optional    │    │ • Optional    │    │ • Optional    │                     │
│  │   10% head    │    │   10% head    │    │   10% head    │                     │
│  │   sampling    │    │   sampling    │    │   sampling    │                     │
│  │   lower-cost  │    │   lower-cost  │    │   lower-cost  │                     │
│  │   mode only   │    │   mode only   │    │   mode only   │                     │
│  │ • Compress    │    │ • Compress    │    │ • Compress    │                     │
│  │ • Bounded     │    │ • Bounded     │    │ • Bounded     │                     │
│  │   retry queue │    │   retry queue │    │   retry queue │                     │
│  └───────┬───────┘    └───────┬───────┘    └───────┬───────┘                     │
└──────────┼────────────────────┼────────────────────┼─────────────────────────────┘
           │ OTLP / gRPC
           └───────────────────────┐
                                   ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                CENTRAL COLLECTOR TIER (HORIZONTALLY SCALED)                     │
│                                                                                 │
│  ┌────────────────────────────────────────────────────────────────────────────┐ │
│  │ OTel Collector Pool                                                        │ │
│  │                                                                            │ │
│  │ Receive → Batch → Publish full-fidelity spans to Kafka spans-raw           │ │
│  │ Trace-keyed routing preserves trace locality at the Kafka partition level  │ │
│  │ Bounded local queues absorb brief downstream slowdowns                     │ │
│  └──────────────────────────────────────┬─────────────────────────────────────┘ │
└─────────────────────────────────────────┼───────────────────────────────────────┘
                                          │
                                   ┌──────▼───────┐
                                   │    Kafka     │
                                   │              │
                                   │ spans-raw    │
                                   │ spans-sampled│
                                   │ span-metrics │
                                   │ RF=3, ISR=2  │
                                   │              │
                                   │ Durable      │
                                   │ backpressure │
                                   │ boundary     │
                                   │              │
                                   │ spans-raw-dlq│
                                   │ after 3 retry│
                                   │ attempts     │
                                   │              │
                                   │ Lag warning  │
                                   │ >60 seconds  │
                                   └──────┬───────┘
                                          │
              ┌───────────────────────────┼────────────────────────────────┐
              │                           │                                │
        spans-raw                    span-metrics                   spans-sampled
              │                           │                                │
      ┌───────▼────────┐        ┌─────────▼─────────┐         ┌────────────▼──────────┐
      │  Tail Sampler  │        │ Span Metrics      │         │ Retained Trace        │
      │  (trace keyed) │        │ Processor         │         │ Consumer Groups       │
      │                │        │                   │         │                       │
      │ • Buffer       │        │ • 100% coverage   │         │ • Trace writer        │
      │   30 to 60s    │        │ • request/error   │         │ • Span writer         │
      │ • Keep errors  │        │   counts          │         │ • Search indexer      │
      │ • Keep latency │        │ • latency hist.   │         │                       │
      │   outliers     │        │ • parent-child    │         │ All consume only      │
      │ • Apply ~10%   │        │   edge counts     │         │ spans-sampled         │
      │   avg target   │        └─────────┬─────────┘         └─────────────┬─────────┘
      └───────┬────────┘                  │ span-metrics                    │
              │                           │                                 │
              │ emit kept spans           │                   ┌─────────────┼──────────────┐
              └──────────────► Kafka spans-sampled            │             │              │
                                      ▲                       │             │              │
                                      │                       ▼             ▼              ▼
                              ┌───────┴────────┐     ┌──────────────┐ ┌─────────────┐ ┌──────────────┐
                              │                │     │Trace Writer  │ │Span Writer  │ │Search Indexer│
                              │  Kafka topic   │     │              │ │             │ │              │
                              │  spans-sampled │     │ → Cassandra  │ │ → ClickHouse│ │ → Elastic /  │
                              │  (14d)         │     │   trace      │ │   retained  │ │   OpenSearch │
                              └────────────────┘     │   lookup     │ │   spans     │ │   curated    │
                                                     └──────┬───────┘ └─────┬───────┘ │ attributes   │
                                                            │               │         └──────┬───────┘
                                                            │               │                │
                                                            ▼               ▼                ▼
                                                     ┌────────────┐  ┌──────────────┐  ┌──────────────┐
                                                     │ Cassandra  │  │ ClickHouse   │  │ Elasticsearch│
                                                     │ Trace Store│  │ Retained     │  │ / OpenSearch │
                                                     │            │  │              │  │              │
                                                     │ • trace_id │  │ Span Store   │  │ Search Index │
                                                     │   lookup   │  │ • retained   │  │ • service /  │
                                                     │ • 14d TTL  │  │   spans      │  │   operation  │
                                                     │ • bounded  │  │ • 14d TTL    │  │ • curated    │
                                                     │   fetch    │  └──────────────┘  │   attributes │
                                                     └──────┬─────┘                    └──────┬───────┘
                                                            │                                 │
                                                            └──────────────┬──────────────────┘
                                                                           │
                                                          ┌────────────────▼───────────────┐
                                                          │          QUERY API             │
                                                          │                                │
                                                          │ • Trace ID lookup              │
                                                          │ • Service / duration filters   │
                                                          │ • Assemble parent-child tree   │
                                                          │ • Federate hot + tiered stores │
                                                          └────────────────┬───────────────┘
                                                                           │
                                                          ┌────────────────▼──────────────┐
                                                          │            TRACE UI           │
                                                          │                               │
                                                          │ • Waterfall                   │
                                                          │ • Span details                │
                                                          │ • Service map                 │
                                                          │ • Dependency graph            │
                                                          │                               │
                                                          │ Jaeger / Tempo-style UI       │
                                                          └───────────────────────────────┘

                         span-metrics
                              │
                    ┌─────────┴─────────┐
                    │                   │
          ┌─────────▼─────────┐  ┌──────▼────────────┐
          │ Dependency Graph  │  │ Metrics Aggregator│
          │ Builder           │  │ (Flink)           │
          │                   │  │                   │
          │ Parent → child    │  │ • p50 / p99       │
          │ service edges     │  │   latency         │
          └─────────┬─────────┘  │ • error rates     │
                    │            └─────────┬─────────┘
                    ▼                      ▼
             ┌──────────────┐      ┌────────────────────┐
             │    Redis     │      │ ClickHouse         │
             │              │      │ Derived Metrics    │
             │ • Service    │      │                    │
             │   adjacency  │      │ • p50 / p99        │
             │   list       │      │ • error aggregates │
             │ • Optional   │      └────────────────────┘
             │   trace_id   │
             │   index      │
             └──────────────┘

      Optional Phase 3: Span Writer can also tier retained/raw
      span blocks to S3 for long-term retention. A compact
      trace_id index can live in Redis or memory for lookup.

             ┌──────────────────────────────┐
             │              S3              │
             │       OPTIONAL PHASE 3       │
             │ • Immutable raw span blocks  │
             │ • Long-term retention        │
             │ • Compact trace_id index     │
             └──────────────┬───────────────┘
                            │
                            └──────────────► Query API (tiered lookup)

Key event paths:
  Full fidelity: SDK → Node Agent → Central Collector → Kafka spans-raw
                 → Tail Sampler → Kafka spans-sampled → Trace / Span / Search writers
  Derived metrics: Kafka span-metrics → Metrics Aggregator (Flink) → ClickHouse
  Dependency graph: Kafka span-metrics → Dependency Graph Builder → Redis
  Lower-cost mode: SDK / Agent 10% head sampling instead of full-fidelity tail sampling
  Optional long-term tier: Span Writer → S3 immutable blocks + compact trace_id index
`;

