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
                              │ Query Service│  ← Parse, spell-check, understand intent
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │  Index       │  ← Distributed inverted index
                              │  Service     │
                              │  (Sharded)   │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │  Ranking     │  ← PageRank + TF-IDF + ML
                              │  Service     │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │  Snippet     │  ← Generate result snippets
                              │  Generator   │
                              └──────────────┘

═══════════════ Offline: Crawl & Index Pipeline ═══════════════

┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐
│  Web     │──►│  URL     │──►│  Crawler │──►│  Content │
│  (WWW)   │   │ Frontier │   │  Workers │   │  Store   │
└──────────┘   └──────────┘   └──────────┘   │ (GFS/S3) │
                                             └────┬─────┘
                                                  │
                                    ┌─────────────┼─────────────┐
                                    │             │             │
                              ┌─────▼────┐  ┌─────▼────┐  ┌─────▼────┐
                              │ Parser / │  │ PageRank │  │ Index    │
                              │ Extractor│  │ Computer │  │ Builder  │
                              └────┬─────┘  └──────────┘  └────┬─────┘
                                   │                           │
                                   │                    ┌──────▼──────┐
                                   │                    │   Kafka     │
                                   │                    │(index-events│
                                   │                    │  topic)     │
                                   │                    └──────┬──────┘
                                   │                           │
                                   │                    ┌──────▼──────┐
                                   │                    │  Inverted   │
                                   │                    │  Index      │
                                   │                    │  (Sharded)  │
                                   │                    └─────────────┘
                                   ▼
═══════════════ Data Layer ═══════════════
┌──────────────────────┐  ┌──────────────────────┐
│ Document Store       │  │ PageRank Store       │
│ (GFS/S3 + Bigtable)  │  │ (doc_id → score)     │
│ raw HTML + metadata  │  │ offline MapReduce    │
└──────────────────────┘  └──────────────────────┘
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
  ├─ Tier 0 index: 100 shards (top 1B pages, document-sharded)
  ├─ Query coordinator broadcasts query to ALL 100 shards in parallel
  ├─ Each shard receives query within ~5 ms (datacenter RTT)
  └─ Timeout: 150 ms — if a shard doesn't respond, skip it

Step 3: Per-Shard Processing (25 ms per shard, in parallel)
  ├─ Each shard independently:
  │   ├─ Posting list intersection: AND("system", "design", "interview")
  │   │   Bloom filter: skip SSTables that definitely don't contain terms
  │   │   Compressed posting lists: delta-decoded, PForDelta
  │   │   Intersection: two-pointer merge on sorted doc_id lists → O(n+m)
  │   │   → ~500 candidate docs on this shard (20 ms)
  │   ├─ BM25 scoring: score all 500 candidates (3 ms)
  │   ├─ Local top-K: priority queue → top 100 by BM25 score (2 ms)
  │   └─ Return {doc_id, bm25_score, pagerank} × 100 to coordinator
  └─ All 100 shards complete in ~25 ms (parallel)

Step 4: Gather + Merge (5 ms)
  ├─ Coordinator receives 100 × top-100 = 10,000 candidates
  ├─ K-way merge using min-heap (size 100) → global top-1000
  ├─ BM25 scores ARE globally comparable (IDF precomputed globally)
  └─ 5 ms for merge

Step 5: ML Re-ranking (50 ms)
  ├─ Top 1,000 candidates → feature extraction (20 ms)
  │   Features: BM25 score, PageRank, freshness, domain authority, 
  │   historical CTR, BERT cross-encoder score (for top 200 only)
  ├─ LambdaMART model inference: score all 1000 (15 ms)
  ├─ Re-rank top 200 with BERT cross-encoder (expensive, 15 ms)
  └─ Return top 50 after diversity/dedup

Step 6: Snippet Generation (10 ms)
  ├─ For top 10 results: fetch document content from Document Store
  ├─ Find best passage (highest query term density)
  ├─ Highlight matching terms: <b>system design</b> <b>interview</b>
  └─ Truncate to ~160 chars

Step 7: Response Assembly (5 ms)
  ├─ Add related searches, knowledge panel (if entity match)
  ├─ Serialize JSON response
  └─ Return to client

TOTAL: 10 + 5 + 25 + 5 + 50 + 10 + 5 = 110 ms (within 200ms budget)
`;

export const scatterGatherAscii = `
  Query Coordinator (stateless, horizontally scaled)
      │
      ├──→ Shard 1 (docs 0-10M)
      ├──→ Shard 2 (docs 10M-20M)
      ├──→ ...
      └──→ Shard 100 (docs 990M-1B)
`;

export const resultMergingAscii = `
  [ Shard 1: Top 100 ]   [ Shard 2: Top 100 ] ... [ Shard 100: Top 100 ]
            │                      │                       │
            └──────────────┐       │       ┌───────────────┘
                           ▼       ▼       ▼
                    ┌─────────────────────────────┐
                    │    Min-Heap (Size 100)      │
                    │    (Pops global max next)   │
                    └──────────────┬──────────────┘
                                   │
                                   ▼
                          [ Global Top-K List ]
`;
