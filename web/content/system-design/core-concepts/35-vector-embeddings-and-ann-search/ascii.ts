export const diagram1 = `
  Vector ANN search — query embedding → HNSW graph traversal

  Query: "wireless noise cancelling headphones"
       │
       ▼
  Embedding model (768-dim)
       │
       ▼
  q = [0.12, -0.34, 0.08, ...]     (cosine similarity vs catalog vectors)
       │
       ▼
  HNSW index (approximate nearest neighbors)
  ┌─────────────────────────────────────────────────────────────┐
  │  Layer 2 (sparse):  A ─────── B                             │
  │                      \\       /                              │
  │  Layer 1:            C ─ D ─ E ─ F                          │
  │                       \\   /   \\                            │
  │  Layer 0 (dense):  ... nearest-neighbor links per node ...  │
  └─────────────────────────────────────────────────────────────┘
       │
       ▼
  Top-K candidates: doc_42 (0.91), doc_17 (0.87), doc_88 (0.84)
       │
       ▼
  Optional rerank: BM25 sparse score + dense cosine → hybrid score
       │
       ▼
  Final ranked results to client`;
