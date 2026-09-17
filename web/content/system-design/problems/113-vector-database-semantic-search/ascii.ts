export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      CONTROL PLANE                                                        │
│                                                                                                           │
│  ┌───────────────────────┐  ┌───────────────────────┐  ┌────────────────────────────────────────────────┐ │
│  │ Namespace / Tenant    │  │ Index Configuration   │  │ API Key, Quota, and Placement Management       │ │
│  │ • create / delete     │  │ • dimension           │  │ • API key → namespace authorization            │ │
│  │ • tenant isolation    │  │ • metric              │  │ • QPS / upsert limits                          │ │
│  │ • SLA tiers           │  │ • replica count       │  │ • primary + multi-shard placement              │ │
│  └───────────────────────┘  └───────────────────────┘  └────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────┬────────────────────────────────────────────┘
                                                               │ config / placement
                                                               ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                           DATA PLANE                                                         │
│                                                                                                              │
│  UPSTREAM CLIENTS                    INGEST PATH (ASYNC)                         QUERY PATH (SYNC)           │
│                                                                                                              │
│  RAG / RecSys / Embedding            ┌─────────────────┐   ┌─────────────────┐   ┌──────────────────────┐    │
│  services                            │ Upsert / Delete │──►│ Ingest          │   │ Query / Hybrid Query │    │
│  → vector payloads                   │ API             │   │ Coordinator     │   │ API                  │    │
│                                      └─────────────────┘   │ • auth / quota  │   └───────────┬──────────┘    │
│                                                            │ • idempotency   │               │               │
│                                                            │ • versioning    │               ▼               │
│                                                            └───────┬─────────┘   ┌──────────────────────┐    │
│                                                                    │             │ Auth / Version       │    │
│                                                                    ▼             │ Visibility           │    │
│                                                           ┌─────────────────┐    │ • namespace auth     │    │
│                                                           │ Kafka           │    │ • eventual or        │    │
│                                                           │ vector-upsert   │    │   version-bound read │    │
│                                                           │ 64 partitions   │    └───────────┬──────────┘    │
│                                                           │ vector-delete   │                │               │
│                                                           │ 32 partitions   │                ▼               │
│                                                           └────────┬────────┘    ┌────────────────────────┐  │
│                                                                    │             │ Shard Router /         │  │
│                                                                    ▼             │ Placement Directory    │  │
│                                                           ┌─────────────────┐    │ • namespace → shard(s) │  │
│                                                           │ Index Builder   │    │ • replica selection    │  │
│                                                           │ Worker Pool     │    │ • multi-shard fan-out  │  │
│                                                           │ • batch 100ms   │    └───────────┬────────────┘  │
│                                                           │   or 10K        │                │               │
│                                                           │ • upserts       │                │               │
│                                                           │ • tombstones    │                │               │
│                                                           └───────┬─────────┘                │               │
│                                                                   │                          │               │
│                     WRITE → leader                                │             QUERY → replica(s)           │
│                                                                   │                          │               │
│                                                                   ▼                          ▼               │
│  ┌──────────────────────────────────────────────────────────────────────────────┐  ┌──────────────────────┐  │
│  │                         PER-SHARD VECTOR INDEX                               │  │ Sparse Search        │  │
│  │                                                                              │  │ BM25 / Elasticsearch │  │
│  │  HNSW Dense ANN          Metadata Inverted Index         WAL + Tombstones    │  │ optional sparse leg  │  │
│  │  • index segments        • namespace / category / docs  • per-vector         │  │ for hybrid search    │  │
│  │  • exact version state   • pre-filter candidates         versions            │  └──────────┬───────────┘  │
│  │                                                                              │             │              │
│  │  Query: metadata pre-filter → HNSW ANN traversal → local dense Top-K         │             │              │
│  └──────────────────────────────────────────────┬───────────────────────────────┘             │              │
│                                                 │ replication                                 │              │
│                          ┌──────────────────────▼─────────────────────┐                       │              │
│                          │ 1 Leader + 2 Read Replicas per shard       │                       │              │
│                          │ • leader receives writes                   │                       │              │
│                          │ • replicas provide reads / failover        │                       │              │
│                          │ • version-bound reads require visibility   │                       │              │
│                          └──────────────────────────┬─────────────────┘                       │              │
│                                                     │                                         │              │
│                                                     └──────────────────────┬──────────────────┘              │
│                                                                            │                                 │
│                                  Hybrid query: dense + sparse candidates   │                                 │
│                                                                            ▼                                 │
│                                             ┌─────────────────────────────────────────────┐                  │
│                                             │ Query Fusion / Routing                      │                  │
│                                             │ • RRF fuses dense + BM25 candidates         │                  │
│                                             │ • multi-shard requests gather local Top-K   │                  │
│                                             │   then perform a global k-way Top-K merge   │                  │
│                                             └──────────────────────────┬──────────────────┘                  │
│                                                                        │                                     │
│                                                                        ▼                                     │
│                                             ┌─────────────────────────────────────────────┐                  │
│                                             │ Final Top-K + index visibility version      │                  │
│                                             │ → Query API response                        │                  │
│                                             └─────────────────────────────────────────────┘                  │
│                                                                                                              │
│  LARGE NAMESPACE: vector_id hash → multiple shard placements → parallel fan-out → local Top-K → global Top-K │
│  HOT TENANT: dedicated placement + quotas reduce noisy-neighbor impact                                       │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                      DURABILITY / RECOVERY                                                   │
│                                                                                                              │
│  Per-shard WAL + immutable HNSW segment snapshots → S3                                                       │
│  Index Builder emits snapshot events for archival and cross-region replication.                              │
│  Replica copies provide read scaling and failover. WAL + snapshots support node recovery and rebuild.        │
│  Kafka buffering provides durable async ingest. Redis is not required for vector durability.                 │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

Scenario scale: 10B vectors • 100K namespaces • 100 primary shards • ~100M vectors per primary shard
Peak load: 50K ingest QPS • 20K query QPS • ANN p99 target < 50ms, excluding client network
`;

export const hnswIndexAscii = `
HNSW (Hierarchical Navigable Small World): multi-layer graph per shard

Layer 2 (sparse):          [A] ─────────────── [D]
                             │                    │
Layer 1:                [A]─[B]─[C]       [D]─[E]
                             │    │              │
Layer 0 (dense):        [A][B][C][D][E][F][G][H][I]...

Query vector Q:
  Top layer → greedy nearest-neighbor walk → descend layer by layer → Layer 0 → Top-K

Construction and runtime trade-offs:
  M               → graph connections per node → recall / memory trade-off
  efConstruction  → build-time candidate width → index quality / build cost
  efSearch        → query-time candidate width → recall / latency trade-off

Production path:
  Kafka upserts → Index Builder → HNSW segments + metadata index + WAL / tombstones
  → leader → read replicas → periodic immutable segment snapshots → S3
`;

export const filteredAnnAscii = `
FILTERED ANN (per shard, with namespace authorization enforced independently)

  Step 1: Authorize namespace
    API key → namespace_id → verify caller may access this namespace

  Step 2: Apply metadata pre-filter
    namespace_id = 'org_123' AND category = 'legal'
    → metadata inverted index → authorized candidate set

  Step 3: Run ANN within the filtered search space
    ANN(query_vector, top_k=10, efSearch=128)
    → Top-K matching vectors from authorized candidates

  Multi-shard namespace:
    fan out the same filter + version constraint to assigned shards
    → local Top-K from each shard → global k-way Top-K merge

  Hybrid query:
    dense ANN Top-K + sparse BM25 Top-K → RRF fusion → final Top-K

  Anti-pattern: post-filtering
    ANN top-100 globally → discard vectors failing tenant / category filter
    → may return too few or zero results even when valid matches exist

IMPORTANT:
  Tenant authorization is a security boundary and is never relaxed as a recall fallback.
`;
