export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                     Metric Sources (500K Hosts)                      │
│                                                                       │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌──────────────┐  │
│  │ Host Agent │  │ Host Agent │  │ K8s Pods   │  │ Cloud        │  │
│  │ (StatsD /  │  │ (Prom      │  │ (OTel      │  │ Services     │  │
│  │  OTel)     │  │  Exporter) │  │  sidecar)  │  │ (CloudWatch) │  │
│  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘  └──────┬───────┘  │
└────────┼────────────────┼────────────────┼───────────────┼──────────┘
         │  Push           │  Pull          │  Push         │  Pull
         ▼                 ▼                ▼               ▼
┌──────────────────────────────────────────────────────────────────────┐
│                    Distributor / Ingestion Gateway                    │
│  (Stateless, horizontally scaled)                                    │
│                                                                       │
│  1. Validate: reject malformed metrics, enforce label limits          │
│  2. Rate limit: per-tenant quota (max series, max samples/sec)       │
│  3. Hash: consistent hash(metric_labels) → select target Ingester   │
│  4. Replicate: write to N ingesters (RF=3) for durability            │
│  5. HA dedup: if two distributors write same sample → dedup at query │
└───────────────────────────┬──────────────────────────────────────────┘
                            │
         ┌──────────────────┼──────────────────┐
         │                  │                  │
┌────────▼────────┐ ┌───────▼───────┐ ┌───────▼───────┐
│  Ingester 1     │ │  Ingester 2   │ │  Ingester N   │
│                 │ │               │ │               │
│  In-memory:     │ │               │ │               │
│  ┌────────────┐ │ │               │ │               │
│  │ Active     │ │ │  Same         │ │  Same         │
│  │ Series Map │ │ │  structure    │ │  structure    │
│  │ (hash →    │ │ │               │ │               │
│  │  time-ser.)│ │ │               │ │               │
│  ├────────────┤ │ │               │ │               │
│  │ WAL        │ │ │               │ │               │
│  │ (Write-    │ │ │               │ │               │
│  │  Ahead Log)│ │ │               │ │               │
│  ├────────────┤ │ │               │ │               │
│  │ 2-hour     │ │ │               │ │               │
│  │ chunks     │ │ │               │ │               │
│  │ (in-mem)   │ │ │               │ │               │
│  └─────┬──────┘ │ │               │ │               │
│        │ flush  │ │               │ │               │
│        │ every  │ │               │ │               │
│        │ 2 hours│ │               │ │               │
└────────┼────────┘ └───────┬───────┘ └───────┬───────┘
         │                  │                  │
         ▼                  ▼                  ▼
┌──────────────────────────────────────────────────────────────────────┐
│                  Object Store (S3 / GCS)                             │
│                                                                       │
│  Block format (Prometheus TSDB):                                     │
│  ┌────────────────────┐                                              │
│  │ Block: 2h window   │  Each block:                                 │
│  │ ├── chunks/        │  • chunks: compressed time-series data       │
│  │ │   ├── 000001     │  • index: inverted index (label → series)    │
│  │ │   └── 000002     │  • meta.json: block metadata                 │
│  │ ├── index          │                                              │
│  │ └── meta.json      │  Stored as immutable objects in S3           │
│  └────────────────────┘                                              │
└───────────────────────────┬──────────────────────────────────────────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
     ┌────────▼───────┐ ┌──▼──────────┐  │
     │  Compactor     │ │  Querier    │  │
     │                │ │             │  │
     │  Merges small  │ │  Receives   │  │
     │  blocks into   │ │  PromQL     │  │
     │  larger ones   │ │  query      │  │
     │                │ │             │  │
     │  Downsamples:  │ │  Fan-out:   │  │
     │  raw → 5m avg  │ │  query ALL  │  │
     │  5m → 1h avg   │ │  ingesters  │  │
     │  1h → 1d avg   │ │  (in-mem)   │  │
     │                │ │  + S3 blocks│  │
     │  Dedup:        │ │             │  │
     │  remove HA     │ │  Merge &    │  │
     │  duplicates    │ │  dedup      │  │
     └────────────────┘ │  results    │  │
                        └──────┬──────┘  │
                        ┌──────▼──────┐  │
                        │  Query      │  │
                        │  Frontend   │  │
                        │ (Caching)   │  │
                        └──────┬──────┘  │
                        ┌──────▼──────┐  │
                        │  Grafana    │  │
                        └─────────────┘  │
                                         │
                        ┌────────────────▼┐
                        │  Store Gateway  │ ← Serves older blocks from S3
                        │  (caches block  │   without loading into Ingesters
                        │   index in mem) │
                        └─────────────────┘
`;
