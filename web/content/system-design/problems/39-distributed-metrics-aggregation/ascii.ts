export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────┐
│                         METRIC SOURCES (500K HOSTS + CLOUD)                │
│                                                                            │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌──────────────────────┐  │
│  │ Host Agent │  │ Prometheus │  │ K8s Pods   │  │ Cloud Services /     │  │
│  │ (StatsD /  │  │  Scraper   │  │ (OTel      │  │ Exporters            │  │
│  │  OTel)     │  │            │  │  sidecar)  │  │ (CloudWatch adapter) │  │
│  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘  └──────────┬───────────┘  │
└────────┼───────────────┼───────────────┼────────────────────┼──────────────┘
         │ Push          │ Pull          │ Push               │ Pull
         └───────────────┴───────────────┴────────────────────┘
                                  │
                                  ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                    DISTRIBUTOR / INGESTION GATEWAY                          │
│                        (Stateless, scaled horizontally)                     │
│                                                                             │
│  1. Validate: authenticate, reject malformed samples, enforce label limits  │
│  2. Rate limit: per-tenant samples/sec and active-series quotas             │
│  3. Pre-aggregation: accept agent-side summaries where configured           │
│  4. Route: hash(tenant_id + canonical labels) → target ingester             │
│  5. HA / dedup: preserve replica identity for downstream sample dedup       │
└────────────────────────────────┬────────────────────────────────────────────┘
                                 │
                    ┌────────────┴─────────────┐
                    │                          │
          steady state / healthy       burst / backpressure
                    │                          │
                    ▼                          ▼
          ┌──────────────────┐      ┌──────────────────────┐
          │ Clustered        │      │ Regional Kafka       │
          │ Ingester Path    │      │ Burst Buffer         │
          │ Direct write     │      │ RF=3, min ISR=2      │
          └────────┬─────────┘      └──────────┬───────────┘
                   │                           │
                   │                           │ Kafka consumers
                   │                           │ forward samples
                   │                           ▼
                   └───────────────────────────┘
                               │
                               ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                         CLUSTERED INGESTERS                                  │
│                                                                              │
│  ┌────────────────┐   ┌────────────────┐       ┌────────────────┐            │
│  │   Ingester 1   │   │   Ingester 2   │       │   Ingester N   │            │
│  │                │   │                │       │                │            │
│  │ Active series  │   │ Active series  │       │ Active series  │            │
│  │ map + chunks   │   │ map + chunks   │       │ map + chunks   │            │
│  │                │   │                │       │                │            │
│  │ WAL before     │   │ WAL before     │       │ WAL before     │            │
│  │ durability ACK │   │ durability ACK │       │ durability ACK │            │
│  │                │   │                │       │                │            │
│  │ 2h logical     │   │ 2h logical     │       │ 2h logical     │            │
│  │ blocks / active│   │ blocks / active│       │ blocks / active│            │
│  │ chunks         │   │ chunks         │ ....  │ chunks         │            │
│  └───────┬────────┘   └───────┬────────┘       └───────┬────────┘            │
│          │                    │                        │                     │
│          └──── replicated active state (quorum mode, RF=3)                   │
└──────────────────────────────────┬───────────────────────────────────────────┘
                                   │ seal + upload
                                   ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                         OBJECT STORE (S3 / GCS)                              │
│                                                                              │
│  Prometheus-style immutable logical blocks:                                  │
│  ┌─────────────────────────────┐                                             │
│  │ Block: 2h logical window    │                                             │
│  │ ├── chunks / compressed TS  │                                             │
│  │ ├── index / postings        │                                             │
│  │ └── meta.json               │                                             │
│  └─────────────────────────────┘                                             │
│                                                                              │
│  Retention: raw 30d → 1m 6mo → 1h 2y → optional 1d 5y                        │
│  Durable historical source for long-term retention and recovery              │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │
                 ┌──────────────┴──────────────┐
                 │                             │
                 ▼                             ▼
      ┌─────────────────────┐        ┌─────────────────────┐
      │     Compactor       │        │    Store Gateway    │
      │                     │        │                     │
      │ Merge / compact     │        │ Serves historical   │
      │ immutable blocks    │        │ blocks from S3      │
      │                     │        │                     │
      │ Type-aware rollups: │        │ Caches block        │
      │ raw → 1m → 1h → 1d  │        │ indexes / metadata  │
      │                     │        │ for query workers   │
      │ Writes compacted /  │        └──────────┬──────────┘
      │ rollup blocks back  │                   │
      │ to Object Store     │                   │ reads
      └─────────────────────┘                   │
                                                │
                                 historical reads from S3/GCS

┌──────────────────────────────────────────────────────────────────────────────┐
│                             QUERY PATH                                       │
│                                                                              │
│  ┌─────────────────────────┐      ┌─────────────────────────────┐            │
│  │     Query Frontend      │ ───► │          Querier            │            │
│  │ cache / split / limits  │      │ PromQL evaluation + merge   │            │
│  │ tenant isolation        │      │ + HA dedup                  │            │
│  └─────────────────────────┘      └──────────────┬──────────────┘            │
│                                                  │                           │
│                         ┌────────────────────────┴─────────────────┐         │
│                         │                                          │         │
│                         ▼                                          ▼         │
│                ┌─────────────────┐                    ┌─────────────────┐    │
│                │ Recent data     │                    │ Historical data │    │
│                │ Active ingesters│                    │ Store Gateway   │    │
│                │ memory + chunks │                    │ → S3 / GCS      │    │
│                └─────────────────┘                    └─────────────────┘    │
└──────────────────────────────────────────────────────────────────────────────┘

                         ┌─────────────────────────────────────┐
                         │ Query Consumers                     │
                         │                                     │
                         │  ┌─────────────┐  ┌───────────────┐ │
                         │  │   Grafana   │  │ Alert         │ │
                         │  │ Dashboards  │  │ Evaluator     │ │
                         │  └─────────────┘  │ / Rule Engine │ │
                         │                   │               │ │
                         │                   │ Recording +   │ │
                         │                   │ alert rules   │ │
                         │                   │               │ │
                         │                   │ Recording     │ │
                         │                   │ results write │ │
                         │                   │ via ingest    │ │
                         │                   └───────┬───────┘ │
                         └───────────────────────────┼─────────┘
                                                     │
                                                     ▼
                                            ┌──────────────────┐
                                            │ Notification /   │
                                            │ Alert Routing    │
                                            │ (silences,       │
                                            │  escalation)     │
                                            └──────────────────┘

                         ┌─────────────────────┐
                         │    Query Frontend   │
                         │ cache / split /     │
                         │ concurrency limits  │
                         └──────────┬──────────┘
                                    │ PromQL
                                    ▼
                         ┌─────────────────────┐
                         │       Querier       │
                         │ merge + HA dedup    │
                         └──────────┬──────────┘
                                    │
                     ┌──────────────┴──────────────┐
                     │                             │
                     ▼                             ▼
           ┌──────────────────┐          ┌──────────────────┐
           │ Recent data      │          │ Historical data  │
           │ Active Ingester  │          │ Store Gateway    │
           │ memory + chunks  │          │ → S3 / GCS       │
           └────────┬─────────┘          └────────┬─────────┘
                    │                             │
                    └──────────────┬──────────────┘
                                   ▼
                         ┌─────────────────────┐
                         │ Aggregate results   │
                         │ + HA dedup + return │
                         └─────────────────────┘
`;
