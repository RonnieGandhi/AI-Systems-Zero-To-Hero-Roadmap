import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import {
  architectureAscii,
  queryExecutionFlowAscii,
  scatterGatherAscii,
  resultMergingAscii
} from "./ascii";

const capacityRows = [
  { metric: "Indexed pages", calculation: "Given (assumption documented in value)", value: "100B" },
  { metric: "Avg page size (compressed)", calculation: "Given (typical workload assumption)", value: "100 KB" },
  { metric: "Raw index size", calculation: "100B × 100 KB", value: "10 PB" },
  { metric: "Inverted index size", calculation: "~10% of raw", value: "1 PB" },
  { metric: "Queries / day", calculation: "Given", value: "10B" },
  { metric: "Queries / sec", calculation: "10B ÷ 86400", value: "~115K (peak ~500K)" },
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



const commonApiErrors = buildApiErrorsForProblem("12-search-engine");
export const content: ProblemContent = {
  slug: "12-search-engine",
  category: "search",
  difficulty: "hard",
  stars: 4,
  title: "Design a Search Engine (Google)",
  order: 12,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Results in &lt; 500 ms (ideally &lt; 200 ms)</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: 100B+ indexed pages, 10B+ queries/day</li>
          <li><strong>Freshness</strong>: New/updated pages indexed within minutes (for news) to hours</li>
          <li><strong>Relevance</strong>: Results must be useful and accurate (quality is king)</li>
          <li><strong>Spam Resistant</strong>: Resist SEO manipulation and web spam</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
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
            <h3>Inverted Index: Core Data Structure</h3>
            <p>An inverted index maps terms → list of documents containing that term.</p>
            <CodeBlock language="text" code={"\"system\"     → [doc1:3, doc5:1, doc15:7, doc22:2, ...]   (doc_id:term_frequency)\n\"design\"     → [doc1:2, doc3:5, doc15:4, ...]\n\"interview\"  → [doc1:1, doc15:3, doc42:2, ...]"} />
            <p><strong>Index Structure per term (posting list)</strong>:</p>
            <CodeBlock language="text" code={"{\n  term: \"system\",\n  document_frequency: 50000000,     // how many docs contain this term\n  posting_list: [\n    {doc_id: 1, tf: 3, positions: [15, 42, 78]},\n    {doc_id: 5, tf: 1, positions: [201]},\n    ...\n  ]\n}"} />
            <p><strong>Index Sharding</strong>: Term-based sharding (each shard holds a subset of terms) vs Document-based sharding (⭐ recommended) where each shard holds all terms for a subset of documents. Query is broadcast to ALL shards → each shard returns local top-K → merge results. Google uses this approach (called "index tiers").</p>
            <p><strong>Index Compression</strong>: Posting lists are compressed using Variable-Byte Encoding or PForDelta. Doc IDs are delta-encoded: [1, 5, 15, 22] → [1, 4, 10, 7] (smaller values compress better). Reduces index size by 5-10x.</p>
          </section>
          <section>
            <h3>Ranking Service: The Scoring Pipeline</h3>
            <p><strong>Stage 1: Initial Retrieval</strong> (cheap, coarse): Boolean matching: Find documents containing ALL query terms (AND query). Use inverted index to intersect posting lists efficiently. Return candidate set (e.g., top 10,000 documents).</p>
            <p><strong>Stage 2: Scoring (TF-IDF / BM25)</strong>: BM25 (Best Matching 25) is the industry standard text relevance formula using term frequency, document length, and inverse document frequency.</p>
            <p><strong>Stage 3: PageRank (Link Analysis)</strong>: Measures page importance based on incoming links. Computed offline via iterative MapReduce (20-50 iterations until convergence). Stored per document, used as a static quality signal.</p>
            <p><strong>Stage 4: ML Re-ranking</strong> (expensive, precise): Learning-to-Rank model (LambdaMART, neural models). Features: BM25 score, PageRank, click-through rate, freshness, domain authority, user location. Re-ranks top 1,000 candidates from previous stages. Returns top 10 for display.</p>
          </section>
          <section>
            <h3>Snippet Generator</h3>
            <ul>
              <li>For each result, generate a relevant snippet showing query terms in context</li>
              <li>Find the passage in the document with highest query term density</li>
              <li>Highlight matching terms in bold</li>
              <li>Truncate to ~160 characters</li>
            </ul>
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
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
