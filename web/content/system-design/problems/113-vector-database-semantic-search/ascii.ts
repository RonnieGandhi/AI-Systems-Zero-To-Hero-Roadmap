export const architectureAscii = `
┌─────────────────────────────────────────────────────────────┐
│                    Control Plane (API)                       │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐   │
│  │ Namespace /  │  │ Index Config │  │ API Key & Quota  │   │
│  │ Tenant Mgmt  │  │ (dims, metric│  │ Management       │   │
│  └──────┬───────┘  └──────┬───────┘  └────────┬─────────┘   │
└─────────┼─────────────────┼───────────────────┼─────────────┘
          │                 │                   │
┌─────────▼─────────────────▼───────────────────▼─────────────┐
│                     Data Plane                               │
│                                                              │
│  INGEST PATH (async)              QUERY PATH (sync)          │
│  ┌─────────────┐                  ┌─────────────┐           │
│  │ Upsert API  │                  │ Query API   │           │
│  └──────┬──────┘                  └──────┬──────┘           │
│         │                                │                   │
│  ┌──────▼──────┐                  ┌──────▼──────┐           │
│  │ Ingest      │                  │ Query       │           │
│  │ Coordinator │                  │ Router      │           │
│  └──────┬──────┘                  └──────┬──────┘           │
│         │                                │                   │
│  ┌──────▼────────────────────────────────▼──────────────┐   │
│  │              Shard Router (consistent hash)           │   │
│  │         namespace_id → shard_id → replica set         │   │
│  └──────┬────────────────────────────────┬──────────────┘   │
│         │                                │                   │
│  ┌──────▼──────┐  ┌──────────────┐  ┌───▼──────────┐       │
│  │ Kafka       │  │ HNSW Index   │  │ Sparse Index │       │
│  │ vector-     │  │ (dense ANN)  │  │ (BM25 /      │       │
│  │ upsert      │  │ per shard    │  │  inverted)   │       │
│  └─────────────┘  └──────────────┘  └──────────────┘       │
└─────────────────────────────────────────────────────────────┘
         ▲                                    │
         │                                    ▼
   Embedding clients              Downstream: #111 RAG, #48 RecSys
`;

export const hnswIndexAscii = `
HNSW (Hierarchical Navigable Small World) — multi-layer graph

Layer 2 (sparse):     [A] ─────────────── [D]
                       │                    │
Layer 1:          [A]─[B]─[C]         [D]─[E]
                       │    │              │
Layer 0 (dense):  [A][B][C][D][E][F][G][H][I]...

Query vector Q enters at top layer → greedy nearest-neighbor walk
  → descend to next layer → repeat until Layer 0
  → return Top-K nearest vectors

Trade-off knobs:
  efConstruction (build quality) vs index build time
  efSearch (recall) vs query latency
  M (edges per node) vs memory footprint
`;

export const filteredAnnAscii = `
Pre-filtered ANN query (namespace: org_123, category: "legal")

  Step 1: Apply metadata filter FIRST
    WHERE namespace_id = 'org_123' AND category = 'legal'
    → candidate set shrinks from 2B → 50M vectors

  Step 2: HNSW search within filtered subset
    ANN(query_vector, top_k=10, ef=128)
    → 10 nearest neighbors in ~15ms

  Anti-pattern — Post-filter:
    ANN top-100 globally → discard 99 unauthorized
    → may return 0 results if all top-100 were wrong tenant
`;
