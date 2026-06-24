import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "12-search-engine",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "The indexing + retrieval core. Draw inverted index structure, explain BM25 scoring with intuition (not just formula), sharding by term/document, and the full query pipeline from parse → retrieve → rank → snippet.",
    arch50: "Add query parsing (boolean, phrase, operators), spell correction, and two-stage ranking (cheap retrieval → expensive rerank).",
    arch75: "Staff: index freshness vs rebuild, tail query handling, adversarial SEO spam, and cost of serving 1B queries/day.",
  },
  preamble: {
    prompt:
      "Design a web search engine like Google. Crawl and index billions of web pages. Given a search query, return the top 10 most relevant results with snippets in under 200ms.",
    clarifyingQuestions: [
      {
        question: "How many documents and what's the query QPS?",
        why: "1B docs × 10K QPS drives sharding strategy; 100M docs fits on fewer shards.",
      },
      {
        question: "Full web crawl or search over a fixed corpus?",
        why: "Full crawl adds crawler, index freshness, and incremental update — assume we have crawled docs.",
      },
      {
        question: "Simple keyword search or also phrase/boolean operators?",
        why: "Query parser complexity — 'apple AND juice' vs 'apple juice' need different index lookups.",
      },
      {
        question: "Personalized ranking or global relevance only?",
        why: "Personalization adds user profile lookup in ranking stage — separate from core retrieval.",
      },
    ],
    inScope: [
      "Inverted index design and sharding",
      "TF-IDF / BM25 scoring",
      "Query parsing and execution",
      "Ranking pipeline (retrieval + rerank)",
      "Snippet generation",
      "Capacity estimation",
    ],
    outOfScope: [
      "Web crawler internals (separate problem)",
      "Ad auction and sponsored results",
      "Full PageRank iterative computation",
      "Image/video search",
    ],
    assumptions: [
      "1B indexed documents, avg 10 KB text each",
      "10K queries/sec peak, 1K avg",
      "Return top 10 results per query",
      "Index update latency: new docs searchable within 1 hour",
    ],
  },
  probes: [
    {
      question: "Explain the inverted index — structure and why it's fast.",
      answer:
        "Map: term → list of (doc_id, term_frequency, positions[]). Query 'apple juice': look up 'apple' posting list AND 'juice' posting list, intersect doc_ids. Intersection of two sorted lists is O(n+m). Positions enable phrase queries ('apple juice' adjacent). Storage: 1B docs × 500 unique terms/doc × 12 bytes (doc_id + tf + pos) ≈ 6 TB posting lists. Dictionary (term → pointer to posting list) in memory: ~50M unique terms × 20 bytes ≈ 1 GB. Posting lists on SSD with memory-mapped access. Why fast: no full document scan — jump directly to docs containing query terms. Skip pointers in posting lists accelerate AND queries on rare+common term pairs.",
      level: "senior",
    },
    {
      question: "TF-IDF vs BM25 — which and why?",
      answer:
        "BM25 (best practice). TF-IDF: score = tf × log(N/df). Problem: tf grows linearly — a doc mentioning 'apple' 100× scores 10× one mentioning 10×. BM25 saturates term frequency: score contribution plateaus after ~3-5 occurrences (prevents keyword stuffing). Formula intuition: IDF(term) = log((N - df + 0.5)/(df + 0.5)) — rare terms weigh more. BM25 doc score = Σ IDF(term) × (tf × (k1+1)) / (tf + k1 × (1 - b + b × docLen/avgDocLen)). Parameters k1=1.2, b=0.75 (tuned empirically). docLen normalization penalizes long docs that mention term incidentally. At interview: explain saturation intuition, don't derive formula. Production: BM25 for stage-1 retrieval, ML ranker (LambdaMART) for stage-2 rerank on top-100.",
      level: "senior",
    },
    {
      question: "How do you shard the inverted index?",
      answer:
        "Two strategies, often combined. Document-based sharding: doc_id hash → shard. Each shard has complete inverted index for its doc subset. Query: broadcast to all shards, merge top-K locally, global merge top-K. Pro: incremental index update affects one shard. Con: every query hits every shard. Term-based sharding: term hash → shard. 'apple' posting list lives entirely on shard 3. Query: route to shards owning query terms only, intersect locally. Pro: single-term queries hit one shard. Con: hot terms ('the', 'a') create hot shards — solved by stopword removal (don't index) and term partitioning with sub-sharding for high-df terms. Production (Google/Bing): hybrid — shard by document, replicate hot term posting lists to all shards. 1B docs / 100 shards = 10M docs/shard. 10K QPS × 100 shards = 1M internal lookups/sec — parallelized.",
      level: "senior",
    },
    {
      question: "Walk through the query parsing and execution pipeline.",
      answer:
        "Query ' \"apple juice\" site:example.com': (1) Tokenizer: lowercase, split on whitespace/punctuation → ['apple', 'juice']. (2) Stopword removal: drop 'the', 'a', 'is' (don't index, don't query). (3) Stemmer: 'running' → 'run' (Porter stemmer). (4) Parser: detect phrase query (quotes), site operator → filter doc_id set by domain. (5) Spell correction: if 'aplle' → suggest 'apple' via edit distance on term dictionary (SymSpell). (6) Retrieval: fetch posting lists for each term from index shards; intersect for AND (default); union for OR (explicit). Phrase: intersect + verify adjacent positions. (7) Scoring: BM25 on candidate doc set (max 10K docs after intersection). (8) Rerank: ML model on top-100 (200+ features: BM25 score, PageRank, click-through rate, freshness). (9) Snippet: extract best passage from doc containing query terms. Total budget: 200ms — retrieval 50ms, scoring 80ms, rerank 50ms, snippet 20ms.",
      level: "senior",
    },
    {
      question: "How do you generate snippets?",
      answer:
        "Not just first 160 chars. Algorithm: (1) find all query term occurrences in doc (using position index); (2) slide a window of ~160 chars across occurrences; (3) score each window by query term density + proximity; (4) pick highest-scoring window; (5) bold query terms in snippet. Cache snippet for (doc_id, query_hash) in Redis — same doc appears for many queries. Dynamic snippets: if doc has structured data (schema.org), prefer meta description when it contains query terms. Precompute static snippet (first meaningful paragraph) at index time for fallback. Cost: snippet generation is CPU-bound — only run on top-10 after rerank, not on 10K candidates.",
      level: "senior",
    },
    {
      question: "Index freshness — new page crawled, how soon is it searchable?",
      answer:
        "Incremental index update pipeline: crawler → Kafka (new doc event) → indexer workers → merge into live index segment. Lucene model: in-memory segment (searchable in seconds) → background merge into larger segments → periodic full compaction. Document-based shard: new doc hashes to shard N → indexer for shard N adds to segment. Near-real-time (NRT): refresh every 1-60s (configurable). Trade-off: smaller refresh interval = more segment files = slower queries. 1-hour freshness target: batch incremental updates every 15 min, merge segments hourly. Deleted pages: tombstone in index, purged on next segment merge. Full rebuild: weekly for major schema changes; blue-green swap like autocomplete index.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — MVP (single-node Lucene)",
      description:
        "Single Elasticsearch/Lucene instance. 10M documents. BM25 scoring. No query parser (simple AND). Precomputed snippets. Serves 100 QPS.",
      components: ["Lucene/Elasticsearch", "Simple tokenizer", "BM25", "Static snippets"],
      trigger: "Index exceeds 64 GB RAM; query latency >500ms; need >100 QPS",
    },
    {
      phase: "Phase 2 — Sharded index + ranking pipeline",
      description:
        "100 document-sharded index servers. Query coordinator broadcasts and merges. Two-stage rank: BM25 retrieval → LambdaMART rerank on top-100. Query parser with phrase/operator support. Kafka incremental indexer.",
      components: ["Sharded Lucene", "Query coordinator", "ML reranker", "Kafka indexer", "Spell checker"],
      trigger: "1B documents; need global deployment; ML ranking requires feature store",
    },
    {
      phase: "Phase 3 — Global scale (1B docs, 10K QPS)",
      description:
        "Multi-region index replicas. Term-based routing for single-term queries. Feature store (PageRank, click logs, freshness). Personalized rerank layer. Snippet cache in Redis. Query understanding (intent classification) pre-parser.",
      components: ["Multi-region shards", "Feature store", "Personalization", "Query understanding", "Snippet cache"],
      trigger: "Tail latency SLO breach; or need sub-100ms p99 globally",
    },
  ],
  operational: {
    slos: [
      { metric: "Search p99 latency", target: "< 200ms", rationale: "Users abandon after 300ms — Google internal benchmark" },
      { metric: "Index freshness", target: "< 1 hour", rationale: "News and ecommerce need recent content" },
      { metric: "Query success rate (non-empty results)", target: "> 95%", rationale: "Empty results = bad experience; spell correction helps" },
      { metric: "Index availability", target: "99.99%", rationale: "Search downtime is total product outage" },
    ],
    incidents: [
      {
        scenario: "Hot term shard overload ('superbowl' during event)",
        detection: "Single shard p99 >2s; posting list for term exceeds memory cache; other shards normal",
        mitigation: "Replicate hot term posting list to all shards (pre-warmed for known events); enable query result cache for exact query string; rate-limit autocomplete separately from search",
      },
      {
        scenario: "Bad segment merge corrupts index shard",
        detection: "Query results missing known docs; shard N doc count drops 30%; merge job error logs",
        mitigation: "Take shard offline; restore from replica; replay Kafka index events from last checkpoint; disable auto-merge until root cause fixed",
      },
      {
        scenario: "SEO spam flood indexes 10M junk pages in 1 hour",
        detection: "Index growth rate 100× normal; avg BM25 scores drop; user click-through rate plummets",
        mitigation: "Emergency crawl policy tightening; bulk delete by domain pattern; reindex affected shards; add domain authority threshold to indexer gate",
      },
    ],
    costDrivers: [
      "Index storage: 1B docs × 10 KB text × 3× index overhead ≈ 30 TB (compressed posting lists + stored fields)",
      "Query serving: 10K QPS × 100 shards × 50 ms CPU = ~500 core-shards always active",
      "ML reranker: GPU inference on top-100 × 10K QPS = significant if not batched (batch to 50ms windows)",
      "Kafka indexer pipeline: proportional to crawl rate, not query rate",
    ],
    multiRegion:
      "Full index replicated to 3+ regions (read-only replicas). Query served locally — no cross-region index lookup. Incremental updates originate from primary crawl region, replicated via Kafka mirroring. User-specific ranking features (click history) stored regionally. Global signals (PageRank) synced daily.",
  },
};
