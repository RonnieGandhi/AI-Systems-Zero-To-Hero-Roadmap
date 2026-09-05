export const architectureAscii = `
                              ┌──────────────┐
                              │   User       │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │ API Gateway  │  ← Rate limit, auth
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │Query Service │  ← Query parser, spell check, intent
                              │(Coordinator) │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐      [Cache Hit: ~25% popular queries]
                              │ Query Result ├─────────────────────────────────────────┐
                              │ Cache (Redis)│                                         │
                              └──────┬───────┘                                         │
                                     │ (Cache Miss)                                    │
                                     ▼                                                 │
                     ┌──────────────────────────────┐                                  │
                     │ Tier 0 Index (Top 1B Docs)   │  ← 100 logical shards (3× repl)  │
                     │ Document-Sharded Inverted Idx│    unconditional parallel search │
                     └──────────────┬───────────────┘                                  │
                                    │                                                  │
                       [Sufficient Candidates?]                                        │
                         ├── Yes ────────────────────────────────┐                     │
                         └── No (Fallback Cascade)               │                     │
                                    ▼                            │                     │
                     ┌──────────────────────────────┐            │                     │
                     │ Tier 1 Index (Top 10B Cumul) │            │                     │
                     │ (+9B Docs, Sharded & Replic) │            │                     │
                     └──────────────┬───────────────┘            │                     │
                                    │                            │                     │
                       [Still Insufficient?]                     │                     │
                         ├── Yes ──────────────────────────┐     │                     │
                         └── No (Rare/Deep Tail)           │     │                     │
                                    ▼                      │     │                     │
                     ┌──────────────────────────────┐      │     │                     │
                     │ Tier 2 Index (Full 100B Web) │      │     │                     │
                     │ (+90B Cold Long-Tail Pages)  │      │     │                     │
                     └──────────────┬───────────────┘      │     │                     │
                                    │                      │     │                     │
                                    └──────────────┬───────┴─────┘                     │
                                                   │ Local Top-1,000 merged            │
                                                   ▼                                   │
                                            ┌──────────────┐                           │
                                            │Ranking Serv. │ ← BM25 + PageRank features│
                                            │(Two-Stage)   │   + ML/LTR (LambdaMART)   │
                                            └──────┬───────┘                           │
                                                   │ Top 10 documents                  │
                                                   ▼                                   │
                                            ┌──────────────┐                           │
                                            │Snippet Gen.  │ ← Extract & highlight     │
                                            │& Response    │   passages; assemble JSON │
                                            └──────┬───────┘                           │
                                                   │                                   │
                                                   ▼ ◄─────────────────────────────────┘
                                            [Return Results]

═══════════════ Offline: Crawl & Ingestion Pipeline ═══════════════

┌──────────┐   ┌──────────┐   ┌──────────┐ ──► ┌──────────────────────┐
│  Web     │──►│  URL     │──►│ Crawler  │     │ Content Store        │
│  (WWW)   │   │ Frontier │   │ Workers  │     │ (GFS/S3 + Bigtable)  │
└──────────┘   └──────────┘   └────┬─────┘     │ raw HTML + metadata  │
                                   │           └──────────────────────┘
                                   │ Emits document crawl events
                                   ▼
                        ┌──────────────────────┐
                        │ Kafka: index-events  │  ← Partitioned by doc_id (256 parts)
                        │ (14-day retention)   │    At-least-once, idempotent replay
                        └──────┬────────┬──────┘
                               │        │
            ┌──────────────────┘        └──────────────────┐
            │ consumer: index_builder                      │ consumer: pagerank_input
            ▼                                              ▼
┌──────────────────────────────┐              ┌──────────────────────────────┐
│ Index Builder Workers        │              │ PageRank Computer            │
│ Parse, tokenize, delta encode│              │ Offline iterative MapReduce  │
└──────────────┬───────────────┘              └──────────────┬───────────────┘
               │                                             │
               ▼                                             ▼
┌──────────────────────────────┐              ┌──────────────────────────────┐
│ Sharded Inverted Index       │              │ PageRank Store               │
│ Incremental segments +       │              │ (doc_id → authority score)   │
│ background compaction        │              │ Features for ML ranker       │
└──────────────────────────────┘              └──────────────────────────────┘
`;

export const queryExecutionFlowAscii = `
Query: "system design interview"
Total budget: < 200 ms

Step 1: Query Understanding (10 ms)
  ├─ Tokenize: ["system", "design", "interview"]
  ├─ Spell check: no corrections needed
  ├─ Query expansion: + "system architecture interview" (synonym)
  ├─ Intent classification: informational
  └─ 10 ms total

Step 2: Scatter to Index Shards (5 ms network)
  ├─ Tier 0 index: 100 logical shards (top 1B pages, document-sharded, 3× replicas)
  ├─ Query coordinator broadcasts query to ALL 100 shards in parallel
  ├─ Each shard receives query within ~5 ms (datacenter RTT)
  └─ Timeout: 150 ms — if a shard doesn't respond, dispatch hedged request / skip

Step 3: Per-Shard Processing (25 ms per shard, in parallel across 100 shards)
  ├─ Each document shard independently:
  │   ├─ Posting list retrieval: candidate generation (AND intersection / WAND)
  │   │   Bloom filter: skip SSTables that definitely don't contain terms
  │   │   Compressed posting lists: delta-decoded, Variable-Byte / PForDelta
  │   │   Intersection: two-pointer merge on sorted doc_id lists → O(n+m)
  │   │   → Candidate docs evaluated on this shard (~500 to thousands) (18 ms)
  │   ├─ BM25 scoring: evaluate candidate documents using global IDF (5 ms)
  │   ├─ Local top-K: min-heap priority queue maintains local Top-1,000 (2 ms)
  │   └─ Return {doc_id, bm25_score, pagerank} × up to 1,000 to coordinator
  └─ All 100 shards complete in ~25 ms (parallel execution)

Step 4: Gather + Merge (5 ms)
  ├─ Coordinator receives up to 100 shards × 1,000 = 100,000 candidates
  ├─ K-way merge using Max-Heap (size 100, one entry per shard) → global Top-1,000
  ├─ BM25 scores are globally comparable (IDF precomputed globally via MapReduce)
  └─ 5 ms for merge (O(K × log(num_shards)) ≈ 7,000 comparisons for K=1,000)

Step 5: ML Re-ranking (50 ms)
  ├─ Global Top-1,000 candidates → feature extraction (20 ms)
  │   Features: normalized BM25, PageRank, freshness, domain authority, CTR
  ├─ LambdaMART model inference: score all 1,000 candidates (15 ms)
  ├─ Neural cross-encoder (BERT): rescore top 100–200 candidates (15 ms)
  └─ Select final Top-10 results for user display (with near-duplicate deduplication)

Step 6: Snippet Generation (10 ms)
  ├─ For final Top-10 results: fetch document content from Document Store
  ├─ Find best passage (highest query term density and proximity)
  ├─ Highlight matching terms: <b>system design</b> <b>interview</b>
  └─ Truncate to ~160 chars

Step 7: Response Assembly (5 ms)
  ├─ Add related searches, knowledge panel (if entity match)
  ├─ Serialize JSON response with pagination metadata and cursor
  └─ Return to client

TOTAL: 10 + 5 + 25 + 5 + 50 + 10 + 5 = 110 ms target budget (< 200 ms p99 external SLO)
`;

export const scatterGatherAscii = `
                     Query Coordinator (Stateless, Horizontally Scaled)
                                            │
           ┌────────────────────────────────┴────────────────────────────────┐
           │                                                                 │
           ▼                                                                 ▼
[ Tier 0: Primary Search (Top 1B Docs) ]               [ Fallback Cascade (If Insufficient) ]
Broadcast to 100 Logical Shards in Parallel             Query subsequent tier only if candidate
(Document-Sharded, 3× Physical Replicas)                count or relevance score falls below threshold:
    │                                                       │
    ├───► Shard 1   (Docs 0 - 10M)   [3 Replicas]           ├─► Tier 1: Top 10B Cumulative (+9B Docs)
    ├───► Shard 2   (Docs 10M - 20M) [3 Replicas]           │   (Document-sharded cluster)
    ├───► Shard 3   (Docs 20M - 30M) [3 Replicas]           │
    ├───► ...                                               └─► Tier 2: Full 100B Corpus (+90B Docs)
    └───► Shard 100 (Docs 990M - 1B) [3 Replicas]               (Cold long-tail sharded storage)
            │
            ▼
    Each Shard Computes Local Top-1,000 by BM25
    Returns {doc_id, bm25, pagerank} to Coordinator
`;

export const resultMergingAscii = `
  [ Shard 1: Top 1,000 ]   [ Shard 2: Top 1,000 ] ... [ Shard 100: Top 1,000 ]
  (Precomputed Global IDF) (Precomputed Global IDF)   (Precomputed Global IDF)
             │                        │                          │
             │           (Up to 100,000 total candidates)        │
             └────────────────┐       │       ┌──────────────────┘
                              ▼       ▼       ▼
                       ┌─────────────────────────────┐
                       │     Max-Heap (Size 100)     │  ← 1 candidate per shard
                       │   Pop global maximum item   │    BM25 scores comparable
                       │   Push next from that shard │    via global offline IDF
                       └──────────────┬──────────────┘
                                      │
                                      ▼ (Extract 1,000 items)
                           ┌─────────────────────┐
                           │  Global Top-1,000   │
                           │  Candidates by BM25 │
                           └──────────┬──────────┘
                                      │
                                      ▼
                           [ Stage 4: ML Reranking ]
                           (LambdaMART → Final Top 10)
`;
