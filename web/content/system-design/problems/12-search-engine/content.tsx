import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import {
  architectureAscii,
  queryExecutionFlowAscii,
  scatterGatherAscii,
  resultMergingAscii
} from "./ascii";

const capacityRows = [
  { metric: "Indexed pages (total web)", calculation: "Given — tiered index", value: "100B" },
  { metric: "Hot tier (always searched)", calculation: "Given — interview baseline", value: "1B" },
  { metric: "Avg page size (compressed)", calculation: "Given (typical workload assumption)", value: "100 KB" },
  { metric: "Raw index size", calculation: "100B × 100 KB", value: "10 PB" },
  { metric: "Inverted index size", calculation: "~10% of raw", value: "1 PB" },
  { metric: "Queries / day", calculation: "10K peak × 86400 × ~0.1 duty cycle", value: "~86M" },
  { metric: "Queries / sec (avg)", calculation: "86M ÷ 86400", value: "~1K" },
  { metric: "Queries / sec (peak)", calculation: "Given", value: "~10K" },
  { metric: "Index servers (1TB per server)", calculation: "Given", value: "~1,000 index servers" },
  { metric: "Crawl rate", calculation: "Given (assumption documented in value)", value: "1B pages/day" },
];

const ftRows = [
  { concern: "Index server failure", solution: "Each index shard replicated 3×; query routed to healthy replica" },
  { concern: "Index corruption", solution: "Checksum verification; rebuild from content store" },
  { concern: "Query overload", solution: "Circuit breaker + graceful degradation (skip ML re-ranking, serve BM25 only)" },
  { concern: "Stale index", solution: "Incremental index updates; full rebuild weekly" },
  { concern: "Crawler politeness", solution: "Respect robots.txt, rate limit per domain (see #13)" },
];

const kafkaEventDesign = `Topic: index-events
  Partitions: 256
  Partition key: doc_id (keeps all updates for one document ordered on one partition)
  Retention: 14 days (replay for index rebuilds)
  Replication factor: 3, min.insync.replicas: 2

Producer: crawler / indexer workers (idempotent producer)
  Event: { event_id, doc_id, url, action: "add"|"update"|"delete", content_hash, crawled_at }

Consumer groups:
  1. index-builder     — merge into inverted index segments (near-real-time)
  2. snippet-cache     — precompute static snippets for new docs
  3. pagerank-input    — link graph updates for offline PageRank job

Query path is read-only — index-events feed the offline/incremental pipeline only
DLQ: index-events-dlq after 3 retries; alert when index-builder lag > 1 hour`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "12-search-engine",
      stars: 4,
  category: "search",
  difficulty: "medium",
  companies: ["Google","Microsoft","Amazon"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["10-indexing-and-query-optimization","24-distributed-file-systems-gfs-hdfs","20-stream-processing-basics","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "12-search-engine",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "The indexing + retrieval core. Draw inverted index structure, explain BM25 scoring with intuition (not just formula), sharding by term/document, and the full query pipeline from parse → retrieve → rank → snippet.",
    "arch50": "Add query parsing (boolean, phrase, operators), spell correction, and two-stage ranking (cheap retrieval → expensive rerank).",
    "arch75": "Staff: index freshness vs rebuild, tail query handling, adversarial SEO spam, and cost of serving 1B queries/day."
  },
  "preamble": {
    "prompt": "Design a web search engine like Google. Crawl and index billions of web pages. Given a search query, return the top 10 most relevant results with snippets in under 200ms.",
    "clarifyingQuestions": [
      {
        "question": "How many documents and what's the query QPS?",
        "why": "1B docs × 10K QPS drives sharding strategy; 100M docs fits on fewer shards."
      },
      {
        "question": "Full web crawl or search over a fixed corpus?",
        "why": "Full crawl adds crawler, index freshness, and incremental update — assume we have crawled docs."
      },
      {
        "question": "Simple keyword search or also phrase/boolean operators?",
        "why": "Query parser complexity — 'apple AND juice' vs 'apple juice' need different index lookups."
      },
      {
        "question": "Personalized ranking or global relevance only?",
        "why": "Personalization adds user profile lookup in ranking stage — separate from core retrieval."
      }
    ],
    "inScope": [
      "Inverted index design and sharding",
      "TF-IDF / BM25 scoring",
      "Query parsing and execution",
      "Ranking pipeline (retrieval + rerank)",
      "Snippet generation",
      "Capacity estimation"
    ],
    "outOfScope": [
      "Web crawler internals (separate problem)",
      "Ad auction and sponsored results",
      "Full PageRank iterative computation",
      "Image/video search"
    ],
    "assumptions": [
      "1B hot-tier documents for query serving baseline; 100B total in cold tiers (see index tiers below)",
      "10K queries/sec peak, 1K avg",
      "Return top 10 results per query",
      "Index update latency: new docs searchable within 1 hour"
    ]
  },
  "probes": [
    {
      "question": "Explain the inverted index — structure and why it's fast.",
      "answer": "Map: term → list of (doc_id, term_frequency, positions[]). Query 'apple juice': look up 'apple' posting list AND 'juice' posting list, intersect doc_ids. Intersection of two sorted lists is O(n+m). Positions enable phrase queries ('apple juice' adjacent). Storage: 1B docs × 500 unique terms/doc × 12 bytes (doc_id + tf + pos) ≈ 6 TB posting lists. Dictionary (term → pointer to posting list) in memory: ~50M unique terms × 20 bytes ≈ 1 GB. Posting lists on SSD with memory-mapped access. Why fast: no full document scan — jump directly to docs containing query terms. Skip pointers in posting lists accelerate AND queries on rare+common term pairs.",
      "level": "senior"
    },
    {
      "question": "TF-IDF vs BM25 — which and why?",
      "answer": "BM25 (best practice). TF-IDF: score = tf × log(N/df). Problem: tf grows linearly — a doc mentioning 'apple' 100× scores 10× one mentioning 10×. BM25 saturates term frequency: score contribution plateaus after ~3-5 occurrences (prevents keyword stuffing). Formula intuition: IDF(term) = log((N - df + 0.5)/(df + 0.5)) — rare terms weigh more. BM25 doc score = Σ IDF(term) × (tf × (k1+1)) / (tf + k1 × (1 - b + b × docLen/avgDocLen)). Parameters k1=1.2, b=0.75 (tuned empirically). docLen normalization penalizes long docs that mention term incidentally. At interview: explain saturation intuition, don't derive formula. Production: BM25 for stage-1 retrieval, ML ranker (LambdaMART) for stage-2 rerank on top-100.",
      "level": "senior"
    },
    {
      "question": "How do you shard the inverted index?",
      "answer": "Two strategies, often combined. Document-based sharding: doc_id hash → shard. Each shard has complete inverted index for its doc subset. Query: broadcast to all shards, merge top-K locally, global merge top-K. Pro: incremental index update affects one shard. Con: every query hits every shard. Term-based sharding: term hash → shard. 'apple' posting list lives entirely on shard 3. Query: route to shards owning query terms only, intersect locally. Pro: single-term queries hit one shard. Con: hot terms ('the', 'a') create hot shards — solved by stopword removal (don't index) and term partitioning with sub-sharding for high-df terms. Production (Google/Bing): hybrid — shard by document, replicate hot term posting lists to all shards. 1B docs / 100 shards = 10M docs/shard. 10K QPS × 100 shards = 1M internal lookups/sec — parallelized.",
      "level": "senior"
    },
    {
      "question": "Walk through the query parsing and execution pipeline.",
      "answer": "Query ' \"apple juice\" site:example.com': (1) Tokenizer: lowercase, split on whitespace/punctuation → ['apple', 'juice']. (2) Stopword removal: drop 'the', 'a', 'is' (don't index, don't query). (3) Stemmer: 'running' → 'run' (Porter stemmer). (4) Parser: detect phrase query (quotes), site operator → filter doc_id set by domain. (5) Spell correction: if 'aplle' → suggest 'apple' via edit distance on term dictionary (SymSpell). (6) Retrieval: fetch posting lists for each term from index shards; intersect for AND (default); union for OR (explicit). Phrase: intersect + verify adjacent positions. (7) Scoring: BM25 on candidate doc set (max 10K docs after intersection). (8) Rerank: ML model on top-100 (200+ features: BM25 score, PageRank, click-through rate, freshness). (9) Snippet: extract best passage from doc containing query terms. Total budget: 200ms — retrieval 50ms, scoring 80ms, rerank 50ms, snippet 20ms.",
      "level": "senior"
    },
    {
      "question": "How do you generate snippets?",
      "answer": "Not just first 160 chars. Algorithm: (1) find all query term occurrences in doc (using position index); (2) slide a window of ~160 chars across occurrences; (3) score each window by query term density + proximity; (4) pick highest-scoring window; (5) bold query terms in snippet. Cache snippet for (doc_id, query_hash) in Redis — same doc appears for many queries. Dynamic snippets: if doc has structured data (schema.org), prefer meta description when it contains query terms. Precompute static snippet (first meaningful paragraph) at index time for fallback. Cost: snippet generation is CPU-bound — only run on top-10 after rerank, not on 10K candidates.",
      "level": "senior"
    },
    {
      "question": "Index freshness — new page crawled, how soon is it searchable?",
      "answer": "Incremental index update pipeline: crawler → Kafka (new doc event) → indexer workers → merge into live index segment. Lucene model: in-memory segment (searchable in seconds) → background merge into larger segments → periodic full compaction. Document-based shard: new doc hashes to shard N → indexer for shard N adds to segment. Near-real-time (NRT): refresh every 1-60s (configurable). Trade-off: smaller refresh interval = more segment files = slower queries. 1-hour freshness target: batch incremental updates every 15 min, merge segments hourly. Deleted pages: tombstone in index, purged on next segment merge. Full rebuild: weekly for major schema changes; blue-green swap like autocomplete index.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (single-node Lucene)",
      "description": "Single Elasticsearch/Lucene instance. 10M documents. BM25 scoring. No query parser (simple AND). Precomputed snippets. Serves 100 QPS.",
      "components": [
        "Lucene/Elasticsearch",
        "Simple tokenizer",
        "BM25",
        "Static snippets"
      ],
      "trigger": "Index exceeds 64 GB RAM; query latency >500ms; need >100 QPS"
    },
    {
      "phase": "Phase 2 — Sharded index + ranking pipeline",
      "description": "100 document-sharded index servers. Query coordinator broadcasts and merges. Two-stage rank: BM25 retrieval → LambdaMART rerank on top-100. Query parser with phrase/operator support. Kafka incremental indexer.",
      "components": [
        "Sharded Lucene",
        "Query coordinator",
        "ML reranker",
        "Kafka indexer",
        "Spell checker"
      ],
      "trigger": "1B documents; need global deployment; ML ranking requires feature store"
    },
    {
      "phase": "Phase 3 — Global scale (1B docs, 10K QPS)",
      "description": "Multi-region index replicas. Term-based routing for single-term queries. Feature store (PageRank, click logs, freshness). Personalized rerank layer. Snippet cache in Redis. Query understanding (intent classification) pre-parser.",
      "components": [
        "Multi-region shards",
        "Feature store",
        "Personalization",
        "Query understanding",
        "Snippet cache"
      ],
      "trigger": "Tail latency SLO breach; or need sub-100ms p99 globally"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Search p99 latency",
        "target": "< 200ms",
        "rationale": "Users abandon after 300ms — Google internal benchmark"
      },
      {
        "metric": "Index freshness",
        "target": "< 1 hour",
        "rationale": "News and ecommerce need recent content"
      },
      {
        "metric": "Query success rate (non-empty results)",
        "target": "> 95%",
        "rationale": "Empty results = bad experience; spell correction helps"
      },
      {
        "metric": "Index availability",
        "target": "99.99%",
        "rationale": "Search downtime is total product outage"
      }
    ],
    "incidents": [
      {
        "scenario": "Hot term shard overload ('superbowl' during event)",
        "detection": "Single shard p99 >2s; posting list for term exceeds memory cache; other shards normal",
        "mitigation": "Replicate hot term posting list to all shards (pre-warmed for known events); enable query result cache for exact query string; rate-limit autocomplete separately from search"
      },
      {
        "scenario": "Bad segment merge corrupts index shard",
        "detection": "Query results missing known docs; shard N doc count drops 30%; merge job error logs",
        "mitigation": "Take shard offline; restore from replica; replay Kafka index events from last checkpoint; disable auto-merge until root cause fixed"
      },
      {
        "scenario": "SEO spam flood indexes 10M junk pages in 1 hour",
        "detection": "Index growth rate 100× normal; avg BM25 scores drop; user click-through rate plummets",
        "mitigation": "Emergency crawl policy tightening; bulk delete by domain pattern; reindex affected shards; add domain authority threshold to indexer gate"
      }
    ],
    "costDrivers": [
      "Index storage: 1B docs × 10 KB text × 3× index overhead ≈ 30 TB (compressed posting lists + stored fields)",
      "Query serving: 10K QPS × 100 shards × 50 ms CPU = ~500 core-shards always active",
      "ML reranker: GPU inference on top-100 × 10K QPS = significant if not batched (batch to 50ms windows)",
      "Kafka indexer pipeline: proportional to crawl rate, not query rate"
    ],
    "multiRegion": "Full index replicated to 3+ regions (read-only replicas). Query served locally — no cross-region index lookup. Incremental updates originate from primary crawl region, replicated via Kafka mirroring. User-specific ranking features (click history) stored regionally. Global signals (PageRank) synced daily."
  }
} as any,
  title: "Design a Search Engine (Google)",
  order: 12,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you&apos;re designing full web crawl or search over a fixed corpus. Confirm indexing, ranking depth (BM25 vs ML rerank), and whether phrase or boolean queries are in scope before you list features.</p>
          <ul>
          <li>Accept a text query and return a ranked list of relevant web pages</li>
          <li>Support keyword matching, phrase matching, and boolean queries</li>
          <li>Rank results by relevance (PageRank + text relevance + freshness + personalization)</li>
          <li>Display result snippets (title, URL, description with highlighted keywords)</li>
          <li>Support autocomplete/typeahead (see #11)</li>
          <li>Support image, video, and news search (vertical search)</li>
          <li>Spell correction: "systm desgn" → "Did you mean: system design?"</li>
          <li>Knowledge panels for entities (people, places, companies)</li>
          <li>Pagination of results</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about query latency and index freshness on this problem. The 200ms p99 budget forces sharded inverted indexes and result caching — name that tension early so your architecture choices make sense.</p>
          <ul>
          <li><strong>Low Latency</strong>: Results in &lt; 500 ms (ideally &lt; 200 ms)</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: 100B indexed pages in tiered storage; hot tier serves 1B documents at 10B queries/day</li>
          <li><strong>Freshness</strong>: New/updated pages indexed within minutes (for news) to hours</li>
          <li><strong>Relevance</strong>: Results must be useful and accurate (quality is king)</li>
          <li><strong>Spam Resistant</strong>: Resist SEO manipulation and web spam</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
        <p>Run this math before you pick a sharding strategy. Corpus size and query QPS tell you how many index servers you need; compression on posting lists determines whether a petabyte-scale index is even feasible.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask whether personalization and ML reranking are in scope — they add a feature-store lookup on the hot path.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by lifecycle stage. We split crawl, index, and query because each has a different latency budget.
            Crawled pages land in a document store; index builders merge posting lists into sharded inverted indexes. On the query path, a coordinator parses the query, fans out to all shards in parallel, merges local top-K results, reranks, and generates snippets.
            Popular queries can short-circuit through a result cache before touching the index.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Next we walk through each box on the diagram. Start with query understanding on the read path, then the index structure, then the offline build pipeline.
          </p>
          <section>
            <p>Every search starts here — tokenization and intent detection happen before you touch the inverted index.</p>
            <h3>Query Service (Query Understanding)</h3>
            <ul>
              <li><strong>Query parsing</strong>: Tokenize, lowercase, remove stop words, stem/lemmatize</li>
              <li><strong>Spell correction</strong>: Edit distance + language model. "systm" → candidate corrections → pick highest probability correction</li>
              <li><strong>Query expansion</strong>: "NYC restaurants" → also search "New York City restaurants"</li>
              <li><strong>Intent detection</strong>: Is this a navigational query ("facebook login"), informational ("how to cook pasta"), or transactional ("buy iPhone 15")?</li>
              <li><strong>Synonym handling</strong>: "car" → also search "automobile", "vehicle"</li>
            </ul>
          </section>
          <section>
            <p>The inverted index is the core data structure for search.</p>
            <h3>Inverted Index: Core Data Structure</h3>
            <p>An inverted index maps terms → list of documents containing that term.</p>
            <CodeBlock language="text" code={"\"system\"     → [doc1:3, doc5:1, doc15:7, doc22:2, ...]   (doc_id:term_frequency)\n\"design\"     → [doc1:2, doc3:5, doc15:4, ...]\n\"interview\"  → [doc1:1, doc15:3, doc42:2, ...]"} />
            <p><strong>Index Structure per term (posting list)</strong>:</p>
            <CodeBlock language="text" code={"{\n  term: \"system\",\n  document_frequency: 50000000,     // how many docs contain this term\n  posting_list: [\n    {doc_id: 1, tf: 3, positions: [15, 42, 78]},\n    {doc_id: 5, tf: 1, positions: [201]},\n    ...\n  ]\n}"} />
            <p><strong>Index Sharding</strong>: Term-based sharding (each shard holds a subset of terms) vs Document-based sharding (⭐ recommended) where each shard holds all terms for a subset of documents. Query is broadcast to ALL shards → each shard returns local top-K → merge results. Google uses this approach (called "index tiers").</p>
            <p><strong>Index Compression</strong>: Posting lists are compressed using Variable-Byte Encoding or PForDelta. Doc IDs are delta-encoded: [1, 5, 15, 22] → [1, 4, 10, 7] (smaller values compress better). Reduces index size by 5-10x.</p>
          </section>
          <section>
            <p>Ranking is where interviewers go deep — explain the two-stage pipeline: cheap BM25 retrieval, then expensive ML rerank on a small candidate set.</p>
            <h3>Ranking Service: The Scoring Pipeline</h3>
            <p><strong>Stage 1: Initial Retrieval</strong> (cheap, coarse): Boolean matching: Find documents containing ALL query terms (AND query). Use inverted index to intersect posting lists efficiently. Return candidate set (e.g., top 10,000 documents).</p>
            <p><strong>Stage 2: Scoring (TF-IDF / BM25)</strong>: BM25 (Best Matching 25) is the industry standard text relevance formula using term frequency, document length, and inverse document frequency.</p>
            <p><strong>Stage 3: PageRank (Link Analysis)</strong>: Measures page importance based on incoming links. Computed offline via iterative MapReduce (20-50 iterations until convergence). Stored per document as a precomputed feature in the index — merged with BM25 at rank time (<code>final_score = α×BM25 + β×PageRank</code>). Recomputed daily; hot pages get incremental updates from the crawl pipeline (#13).</p>
            <p><strong>Stage 4: ML Re-ranking</strong> (expensive, precise): Learning-to-Rank model (LambdaMART, neural models). Features: BM25 score, PageRank, click-through rate, freshness, domain authority, user location. Re-ranks top 1,000 candidates from previous stages. Returns top 10 for display.</p>
          </section>
          <section>
            <p>Snippets are computed only for the final top-10 — keep this off the retrieval hot path.</p>
            <h3>Snippet Generator</h3>
            <ul>
              <li>For each result, generate a relevant snippet showing query terms in context</li>
              <li>Find the passage in the document with highest query term density</li>
              <li>Highlight matching terms in bold</li>
              <li>Truncate to ~160 characters</li>
            </ul>
          </section>

          <section>
            <p>Freshness comes from incremental index updates — walk through how new documents become searchable without a full rebuild.</p>
            <h3>Index Builder (Offline / Incremental)</h3>
            <ul>
              <li>Consumes <code>index-events</code> from Kafka (new/updated/deleted pages from crawler)</li>
              <li><strong>Parser</strong>: tokenize, stem, build posting lists per shard</li>
              <li><strong>PageRank Computer</strong>: offline MapReduce over link graph; scores stored in Document Store</li>
              <li><strong>Segment merge</strong>: supplement index merged into main inverted index weekly</li>
            </ul>
          </section>

          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>Sketch the search endpoint on the whiteboard before diving into posting-list internals. Pagination and spell-check are natural follow-ups once the core query path is clear.</p>
          <section>
            <CodeBlock language="http" code={"GET /api/v1/search?q=system+design+interview&page=1&lang=en&country=US\nResponse: 200 OK\n{\n  \"query\": \"system design interview\",\n  \"spell_correction\": null,\n  \"results_count\": 125000000,\n  \"results\": [\n    {\n      \"title\": \"System Design Interview Guide - ByteByteGo\",\n      \"url\": \"https://bytebytego.com/system-design\",\n      \"snippet\": \"A comprehensive guide to <b>system design interview</b> preparation...\",\n      \"favicon\": \"https://bytebytego.com/favicon.ico\",\n      \"cached_url\": \"...\",\n      \"rank\": 1\n    },\n    ...\n  ],\n  \"related_searches\": [\"system design interview questions\", \"system design primer\"],\n  \"knowledge_panel\": null,\n  \"pagination\": {\"page\": 1, \"total_pages\": 100}\n}"} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>Your data model follows the access patterns above: posting lists for term lookup, a document store for full text, and precomputed PageRank scores merged at rank time.</p>
          <section>
            <h3>Inverted Index (SSTable-like format on disk)</h3>
            <CodeBlock language="text" code={"Term Dictionary (in-memory):\n  \"system\" → {offset: 0x4A2F, doc_freq: 50000000}\n  \"design\" → {offset: 0x8B1C, doc_freq: 35000000}\n\nPosting List (on disk, compressed):\n  Offset 0x4A2F:\n    [doc_id_delta: 1, tf: 3, positions: [15, 42, 78]]\n    [doc_id_delta: 4, tf: 1, positions: [201]]\n    ..."} />
          </section>
          <section>
            <h3>Document Store (Bigtable / GFS)</h3>
            <CodeBlock language="text" code={"Row Key: doc_id (hash of URL)\nColumn Families:\n  content:   {title, body_text, meta_description, language}\n  metadata:  {url, domain, crawl_date, content_hash, robots_directives}\n  links:     {outgoing_urls[], incoming_count}\n  scores:    {pagerank, spam_score, domain_authority}"} />
          </section>
          <section>
            <h3>URL Frontier (for Crawler)</h3>
            <CodeBlock language="text" code={"Priority Queue:\n  {url, priority, last_crawled, crawl_interval, domain}"} />
          </section>
          <section>
            <h3>PageRank Store</h3>
            <CodeBlock language="text" code={"Key:    doc_id\nValue:  {pagerank_score: 0.00042, last_computed: timestamp}"} />
          </section>
          <section>
            <h3>Kafka Topic: index-events</h3>
            <CodeBlock language="json" code={`{
  "event_id": "uuid",
  "doc_id": "hash-of-url",
  "url": "https://example.com/page",
  "action": "add",
  "content_hash": "sha256:...",
  "crawled_at": "2026-03-13T10:00:00Z"
}`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>Index lag, partial index failures, and hot query overload are what break first.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Specific: Index Serving Architecture: Index Tiers</h3>
            <ul>
              <li>Tier 0: Most important pages (top 1B): always searched</li>
              <li>Tier 1: Important pages (top 10B): searched if Tier 0 insufficient</li>
              <li>Tier 2: Long tail (100B): searched only for rare queries</li>
              <li>Tiering reduces latency: most queries are answered by Tier 0 alone</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Snippets, faceted search, and ads insertion are below-the-line unless asked.</p>
          <section>
            <h3>Index Update Strategy</h3>
            <ul>
              <li><strong>Full rebuild</strong>: MapReduce job rebuilds entire index weekly (handles deletions, re-scoring)</li>
              <li><strong>Incremental updates</strong>: Real-time pipeline adds new/updated pages to a "supplement index"</li>
              <li>Query searches both main index + supplement index; results merged</li>
              <li>Supplement index is periodically merged into main index</li>
            </ul>
          </section>
          <section>
            <h3>Anti-Spam / Web Spam Detection</h3>
            <ul>
              <li><strong>Link spam</strong>: Detect link farms (clusters of pages linking to each other artificially)</li>
              <li><strong>Content spam</strong>: Keyword stuffing, hidden text, cloaking detection</li>
              <li><strong>Click spam</strong>: Click-through rate manipulation detection</li>
              <li><strong>Signals</strong>: Domain age, SSL certificate, content uniqueness, link velocity</li>
            </ul>
          </section>
          <section>
            <h3>Query Result Caching</h3>
            <ul>
              <li>Cache top results for popular queries in Redis/Memcached</li>
              <li>25% of queries are repeated within an hour → high cache hit ratio</li>
              <li>Cache key: normalized query + location + language</li>
              <li>TTL: 1 hour for most queries, 5 min for news queries</li>
            </ul>
          </section>
          <section>
            <h3>Semantic Search</h3>
            <ul>
              <li>Beyond keyword matching: understand query meaning</li>
              <li><strong>BERT / Transformer models</strong>: Encode query and documents into embedding vectors</li>
              <li><strong>Vector similarity search</strong> (ANN: Approximate Nearest Neighbor) using FAISS or ScaNN</li>
              <li>Hybrid: BM25 keyword matching + semantic similarity → combined score</li>
            </ul>
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              Page discovery and politeness come from <strong>#13 Web Crawler</strong>. Learning-to-rank depth is in
              <strong> #101 Search Ranking (LTR)</strong>. Autocomplete prefix suggestions are <strong>#11 Typeahead</strong>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip PageRank derivation and ML rerank training unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and scope (3 min)</li>
                <li>Inverted index structure and posting lists (7 min)</li>
                <li>Document sharding with scatter-gather (8 min)</li>
                <li>BM25 intuition and two-stage ranking (7 min)</li>
              </ul>
            </li>
              <li>Sketch the three-stage pipeline first — crawl, index, query — so the interviewer sees you understand the full lifecycle, not just the query box.</li>
              <li>Center the deep dive on the inverted index: term → posting list of (doc_id, positions, frequency) — this is the core data structure.</li>
              <li>Shard the index by document ID using Sharding and Partitioning; scatter-gather queries across shards in parallel with a strict latency budget.</li>
              <li>Allocate your 200 ms query budget explicitly: query parsing (10 ms), shard fan-out (5 ms), per-shard top-K (25 ms), merge + rerank (50 ms).</li>
              <li>Apply Caching Patterns to popular queries — roughly 25% of searches repeat within an hour, making result caching high-impact.</li>
              <li>Describe the ranking stack: BM25 for recall, then ML reranking on the top 1,000 candidates for precision.</li>
              <li>Mention incremental indexing (supplement index merged periodically) to handle fresh content without full rebuilds.</li>
              <li>Common pitfall: proposing to run <code>LIKE '%keyword%'</code> scans on a relational DB — interviewers expect an inverted index.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Your interviewer will push on the big forks here. Walk through document vs term sharding, then state what you&apos;d pick for a Google-scale corpus and why.</p>
          <section>
            <h3>End-to-End Query Execution Flow with Timing Budget</h3>
            <p>To serve search queries within an ultra-strict <strong>&lt; 200 ms total budget</strong>, Google structures execution across parallel stages with fine-grained millisecond caps:</p>
            <ul>
              <li><strong>Step 1: Query Understanding (10 ms)</strong>: Tokenization, spell-checking, synonym query expansion (e.g. <i>"NYC"</i> → <i>"New York City"</i>), and intent classification.</li>
              <li><strong>Step 2: Scatter to Index Shards (5 ms network)</strong>: Stateless Query Coordinator broadcasts query to 100 document-sharded Tier-0 servers in parallel. Enforces a 150 ms deadline before skipping tardy nodes.</li>
              <li><strong>Step 3: Per-Shard Processing (25 ms)</strong>: Each shard performs compressed posting-list intersection (using fast two-pointer merges on sorted lists) + initial BM25 local scoring and local Top-100 heap selection.</li>
              <li><strong>Step 4: Gather + Merge (5 ms)</strong>: Coordinator receives up to 10,000 local candidates and performs a fast K-Way max-heap merge to fetch the global top 1,000.</li>
              <li><strong>Step 5: ML Re-ranking (50 ms)</strong>: Evaluates the top 1,000 candidates across hundreds of features (CTR, freshness, domain authority, PageRank) using LambdaMART + heavy BERT cross-encoders for the top 200.</li>
              <li><strong>Step 6: Snippet Generation (10 ms)</strong>: Fetches high-density passages for the final top 10 documents, highlights matching terms, and truncates snippets.</li>
              <li><strong>Step 7: Response Assembly (5 ms)</strong>: Inject related search queries, dynamic knowledge cards, and serialize the JSON payload.</li>
            </ul>
            <p><strong>Timing Summary:</strong> 10 + 5 + 25 + 5 + 50 + 10 + 5 = <strong>110 ms total</strong>, well within target limits.</p>
            <AsciiDiagram diagram={queryExecutionFlowAscii} />
          </section>
          
          <section>
            <h3>Scatter-Gather: Index Shard Coordination</h3>
            <p>Stateless query coordinators scatter queries to all document shards in parallel, presenting a major tail-latency issue.</p>
            <AsciiDiagram diagram={scatterGatherAscii} />
            
            <h4>The Tail Latency (Slow Shard) Problem:</h4>
            <ul>
              <li>With 100 index shards, the aggregate query latency is bound by the slowest single shard.</li>
              <li>At 100 shards, the p99 latency of any single shard is approximately 3-5 times its median (p50) latency (due to garbage collection pauses, background indexing contention, or physical hardware issues).</li>
              <li>
                The likelihood of the entire query being slowed down by at least one laggy shard scales exponentially:
                <br />
                <code>P(at least one shard is slow) = 1 - (1 - 0.01)¹⁰⁰ = 63%</code>
              </li>
              <li>Without software-level mitigations, 63% of all user search queries would suffer from high tail latency.</li>
            </ul>
            
            <h4>Technical Solutions:</h4>
            <ol>
              <li><strong>Hedged Requests (⭐ Recommended):</strong> Send the query to the primary replica of a shard. If it does not respond within 30 ms, send an identical speculative request to the secondary replica. Take the result from whichever replica responds first and cancel the other. This reduces tail latency drastically while adding only a small (~5%) increase in overall throughput load.</li>
              <li><strong>Speculative Execution / Partial Returns:</strong> If 95 out of 100 shards have returned within 100 ms, complete the query using only those 95 shards. Missing a minor 5% of candidate documents is visually and qualitatively invisible to the user.</li>
              <li><strong>Index Tiers:</strong> Split the index into Tier 0 (viral/popular 1B documents), Tier 1 (10B documents), and Tier 2 (100B documents). Only fallback to search Tier 1/2 if Tier 0 yields insufficient results, avoiding massive coordination fan-outs.</li>
            </ol>

            <h4>Shard Routing Trade-off: Document vs. Term Sharding</h4>
            <ul>
              <li><strong>Document Sharding (Google's choice):</strong> Each shard stores the entire inverted index dictionary for a subset of documents. The query coordinator must broadcast queries to all shards (fixed 100 RPCs), but execution is highly uniform and simple.</li>
              <li><strong>Term Sharding:</strong> Shards are partitioned by lexicographical term ranges (e.g., Shard A stores terms A-C). While a query only requires querying a few shards (e.g., query "system design" needs shards for 's' and 'd' → 2 RPCs), intersecting lists across nodes is incredibly network-expensive, and popular terms create massive load imbalances.</li>
            </ul>
          </section>

          <section>
            <h3>Result Merging Across Document Shards</h3>
            <p>To accurately merge Top-100 scores returned by independent document shards, we must solve BM25 score comparability and execute sorting efficiently.</p>
            <AsciiDiagram diagram={resultMergingAscii} />

            <h4>The Global Score Comparability Problem:</h4>
            <ul>
              <li>The BM25 formula depends heavily on **Inverse Document Frequency (IDF)**:
                <br />
                <code>IDF(q) = log((N - n(q) + 0.5) / (n(q) + 0.5))</code>
                <br />
                Where <code>N</code> is the total documents in the corpus and <code>n(q)</code> is the count of documents containing the term.
              </li>
              <li>If shards computed IDF using only their local document subset, the same term would carry different IDF values across shards, making the calculated BM25 scores incomparable.</li>
              <li>
                <strong>Solution: Global IDF Precomputation during Offline Index Build (MapReduce)</strong>
                <ol>
                  <li>Count total documents <code>N</code> across ALL shards.</li>
                  <li>Count document frequency <code>n(q)</code> for each term across ALL shards.</li>
                  <li>Compute the absolute global IDF value for each term.</li>
                  <li>Store these IDF values in each shard's term dictionary.</li>
                </ol>
              </li>
              <li>At query time, every shard uses the exact same global IDF value, making BM25 scores globally comparable and ensuring the K-way merge produces the mathematically correct global Top-K.</li>
            </ul>

            <h4>K-Way Merge Algorithm:</h4>
            <p>With 100 shards returning their local Top-100 results sorted by score descending, the coordinator must merge 10,000 candidates:</p>
            <ol>
              <li>Create a <strong>Max-Heap of size 100</strong> (containing one entry per shard).</li>
              <li>Insert the first (highest scoring) result from each of the 100 shards into the heap.</li>
              <li>Pop the maximum item from the heap → this is the global #1 result.</li>
              <li>Push the next highest scoring result from that popped shard into the heap.</li>
              <li>Repeat steps 3-4 until the global top-K (e.g., top 1,000) results are fully extracted.</li>
            </ol>
            <p>
              This algorithm runs in extremely fast <strong>O(K × log(num_shards))</strong> time, executing only around 7,000 comparisons (<code>O(1000 × log(100))</code>) to merge 10,000 candidates.
            </p>
            <ul>
              <li><strong>Tie-Breaking:</strong> If text relevance scores are identical, static PageRank authority scores are used as a secondary sort.</li>
              <li><strong>Near-Duplicate Deduping:</strong> Since document-sharding guarantees a document resides on exactly one shard, duplicates are impossible. For near-duplicates across different URLs, SimHash values are calculated on page text offline, and near-duplicates are filtered out in the ML re-ranking stage.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
