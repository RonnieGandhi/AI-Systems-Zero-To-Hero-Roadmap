export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                    Instrumented Services (Data Plane)                  │
│                                                                        │
│  ┌──────────────┐         ┌──────────────┐       ┌──────────────┐    │
│  │  Service A   │  HTTP   │  Service B   │ gRPC  │  Service C   │    │
│  │  (API GW)    │────────▶│  (User Svc)  │──────▶│  (DB Proxy)  │    │
│  │              │         │              │       │              │    │
│  │ ┌──────────┐ │         │ ┌──────────┐ │       │ ┌──────────┐ │    │
│  │ │OTel SDK  │ │         │ │OTel SDK  │ │       │ │OTel SDK  │ │    │
│  │ │          │ │         │ │          │ │       │ │          │ │    │
│  │ │• Create  │ │         │ │• Extract │ │       │ │• Extract │ │    │
│  │ │  root    │ │         │ │  context │ │       │ │  context │ │    │
│  │ │  span    │ │         │ │• Create  │ │       │ │• Create  │ │    │
│  │ │• Inject  │ │         │ │  child   │ │       │ │  child   │ │    │
│  │ │  context │ │         │ │  span    │ │       │ │  span    │ │    │
│  │ │• Export  │ │         │ │• Add tags│ │       │ │• Add db  │ │    │
│  │ │  to agent│ │         │ │• Export  │ │       │ │  tags    │ │    │
│  │ └────┬─────┘ │         │ └────┬─────┘ │       │ └────┬─────┘ │    │
│  └──────┼───────┘         └──────┼───────┘       └──────┼───────┘    │
│         │  UDP/gRPC              │                       │           │
└─────────┼────────────────────────┼───────────────────────┼───────────┘
          │                        │                       │
          ▼                        ▼                       ▼
┌─────────────────────────────────────────────────────────────────────┐
│                   Agent Layer (per-host sidecar)                     │
│                                                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐              │
│  │ OTel Agent   │  │ OTel Agent   │  │ OTel Agent   │              │
│  │ (Host 1)     │  │ (Host 2)     │  │ (Host 3)     │              │
│  │              │  │              │  │              │              │
│  │ • Batch spans│  │ • Batch spans│  │ • Batch spans│              │
│  │   (5s / 500) │  │   (5s / 500) │  │   (5s / 500) │              │
│  │ • Head-based │  │ • Head-based │  │ • Head-based │              │
│  │   sampling   │  │   sampling   │  │   sampling   │              │
│  │ • Compress   │  │ • Compress   │  │ • Compress   │              │
│  │ • Retry queue│  │ • Retry queue│  │ • Retry queue│              │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘              │
└─────────┼──────────────────┼──────────────────┼─────────────────────┘
          │   gRPC/OTLP      │                  │
          ▼                  ▼                  ▼
┌─────────────────────────────────────────────────────────────────────┐
│              Collector Tier (Centralized, Auto-scaled)               │
│                                                                      │
│  ┌─────────���────────────────────────────────────────────┐           │
│  │          OTel Collector Pool (stateless)              │           │
│  │                                                       │           │
│  │  Receive → Tail-Based Sampling → Export               │           │
│  │           ┌─────────────────┐                         │           │
│  │           │ Sampling Buffer │ ← Hold spans 30s        │           │
│  │           │ (in-memory or   │   waiting for trace     │           │
│  │           │  Redis-backed)  │   completion            │           │
│  │           └─────────┬───────┘                         │           │
│  │                     │ Decision:                       │           │
│  │                     │ • Any span has error? → KEEP    │           │
│  │                     │ • Duration > p99? → KEEP        │           │
│  │                     │ • Random 10%? → KEEP            │           │
│  │                     │ • Otherwise → DROP              │           │
│  └─────────────────────┼────────────────────────────────┘           │
└─────────────────────────┼────────────────────────────────────────────┘
                          │
                   ┌──────▼──────┐
                   │    Kafka    │  ← Durable buffer between collection and storage
                   │ Topics:     │
                   │ • spans-raw │
                   │ • spans-    │
                   │   sampled   │
                   └──────┬──────┘
                          │
         ┌────────────────┼────────────────┐
         │                │                │
  ┌──────▼──────┐  ┌──────▼──────┐  ┌─────▼──────┐
  │  Span       │  │ Dependency  │  │  Metrics   │
  │  Ingester   │  │ Graph       │  │  Aggregator│
  │             │  │ Builder     │  │  (Flink)   │
  │ Batch writes│  │             │  │            │
  │ to storage  │  │ Extracts    │  │ • p50/p99  │
  │ (bulk index)│  │ parent→child│  │   latency  │
  │             │  │ relationships│ │ • Error    │
  │             │  │             │  │   rates    │
  └──────┬──────┘  └──────┬──────┘  └─────┬──────┘
         │                │                │
  ┌──────▼──────┐  ┌──────▼──────┐  ┌─────▼──────┐
  │             │  │   Redis     │  │ ClickHouse │
  │ Hot Store   │  │ (Adj. List) │  │ (Metrics   │
  │(Elasticsearch│ │             │  │  OLAP)     │
  │ last 48h)   │  │ Neo4j (deep │  │            │
  │             │  │  analysis)  │  │            │
  │ Cold Store  │  │             │  │            │
  │ (S3 Parquet │  │             │  │            │
  │  + Bloom    │  │             │  │            │
  │  filter idx)│  │             │  │            │
  └──────┬──────┘  └─────────────┘  └────────────┘
         │
  ┌──────▼──────┐
  │  Query API  │  ← Federates across hot + cold storage
  │  Service    │     Uses Bloom filter to check if trace_id is in cold
  └──────┬──────┘
         │
  ┌──────▼──────┐
  │  Trace UI   │  ← Jaeger UI / Grafana Tempo
  │             │     Waterfall view, dependency graph, service map
  └─────────────┘
`;
