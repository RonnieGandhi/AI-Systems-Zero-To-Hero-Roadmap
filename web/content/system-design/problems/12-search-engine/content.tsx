import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Indexed pages", value: "100B" },
  { metric: "Avg page size (compressed)", value: "100 KB" },
  { metric: "Raw index size", value: "100B \u00d7 100 KB = 10 PB" },
  { metric: "Inverted index size", value: "~10% of raw = 1 PB" },
  { metric: "Queries / day", value: "10B" },
  { metric: "Queries / sec", value: "~115K (peak ~500K)" },
  { metric: "Index servers (1TB per server)", value: "~1,000 index servers" },
  { metric: "Crawl rate", value: "1B pages/day" },
];

const ftRows = [
  { concern: "Index server failure", solution: "Each index shard replicated 3\u00d7; query routed to healthy replica" },
  { concern: "Index corruption", solution: "Checksum verification; rebuild from content store" },
  { concern: "Query overload", solution: "Circuit breaker + graceful degradation (skip ML re-ranking, serve BM25 only)" },
  { concern: "Stale index", solution: "Incremental index updates; full rebuild weekly" },
  { concern: "Crawler politeness", solution: "Respect robots.txt, rate limit per domain (see #13)" },
];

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
      icon: "\u2726",
      content: (
        <ul>
          <li>Accept a text query and return a ranked list of relevant web pages</li>
          <li>Support keyword matching, phrase matching, and boolean queries</li>
          <li>Rank results by relevance (PageRank + text relevance + freshness + personalization)</li>
          <li>Display result snippets (title, URL, description with highlighted keywords)</li>
          <li>Support autocomplete/typeahead (see #11)</li>
          <li>Support image, video, and news search (vertical search)</li>
          <li>Spell correction: "systm desgn" {'\u2192'} "Did you mean: system design?"</li>
          <li>Knowledge panels for entities (people, places, companies)</li>
          <li>Pagination of results</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "\u25C8",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Results in {'<'} 500 ms (ideally {'<'} 200 ms)</li>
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
      icon: "\u229E",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "\u2B21",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "\u21CC",
      content: (
        <div className="stack-md">
          <section>
            <h3>Query Service (Query Understanding)</h3>
            <ul>
              <li><strong>Query parsing</strong>: Tokenize, lowercase, remove stop words, stem/lemmatize</li>
              <li><strong>Spell correction</strong>: Edit distance + language model. "systm" {'\u2192'} candidate corrections {'\u2192'} pick highest probability correction</li>
              <li><strong>Query expansion</strong>: "NYC restaurants" {'\u2192'} also search "New York City restaurants"</li>
              <li><strong>Intent detection</strong>: Is this a navigational query ("facebook login"), informational ("how to cook pasta"), or transactional ("buy iPhone 15")?</li>
              <li><strong>Synonym handling</strong>: "car" {'\u2192'} also search "automobile", "vehicle"</li>
            </ul>
          </section>
          <section>
            <h3>Inverted Index — Core Data Structure</h3>
            <p>An inverted index maps terms {'\u2192'} list of documents containing that term.</p>
            <CodeBlock language="text" code={"\"system\"     \u2192 [doc1:3, doc5:1, doc15:7, doc22:2, ...]   (doc_id:term_frequency)\n\"design\"     \u2192 [doc1:2, doc3:5, doc15:4, ...]\n\"interview\"  \u2192 [doc1:1, doc15:3, doc42:2, ...]"} />
            <p><strong>Index Structure per term (posting list)</strong>:</p>
            <CodeBlock language="text" code={"{\n  term: \"system\",\n  document_frequency: 50000000,     // how many docs contain this term\n  posting_list: [\n    {doc_id: 1, tf: 3, positions: [15, 42, 78]},\n    {doc_id: 5, tf: 1, positions: [201]},\n    ...\n  ]\n}"} />
            <p><strong>Index Sharding</strong>: Term-based sharding (each shard holds a subset of terms) vs Document-based sharding ({'\u2B50'} recommended) where each shard holds all terms for a subset of documents. Query is broadcast to ALL shards {'\u2192'} each shard returns local top-K {'\u2192'} merge results. Google uses this approach (called "index tiers").</p>
            <p><strong>Index Compression</strong>: Posting lists are compressed using Variable-Byte Encoding or PForDelta. Doc IDs are delta-encoded: [1, 5, 15, 22] {'\u2192'} [1, 4, 10, 7] (smaller values compress better). Reduces index size by 5-10x.</p>
          </section>
          <section>
            <h3>Ranking Service — The Scoring Pipeline</h3>
            <p><strong>Stage 1: Initial Retrieval</strong> (cheap, coarse) — Boolean matching: Find documents containing ALL query terms (AND query). Use inverted index to intersect posting lists efficiently. Return candidate set (e.g., top 10,000 documents).</p>
            <p><strong>Stage 2: Scoring (TF-IDF / BM25)</strong> — BM25 (Best Matching 25) is the industry standard text relevance formula using term frequency, document length, and inverse document frequency.</p>
            <p><strong>Stage 3: PageRank (Link Analysis)</strong> — Measures page importance based on incoming links. Computed offline via iterative MapReduce (20-50 iterations until convergence). Stored per document, used as a static quality signal.</p>
            <p><strong>Stage 4: ML Re-ranking</strong> (expensive, precise) — Learning-to-Rank model (LambdaMART, neural models). Features: BM25 score, PageRank, click-through rate, freshness, domain authority, user location. Re-ranks top 1,000 candidates from previous stages. Returns top 10 for display.</p>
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
      title: "APIs",
      icon: "{ }",
      content: (
        <CodeBlock language="http" code={"GET /api/v1/search?q=system+design+interview&page=1&lang=en&country=US\nResponse: 200 OK\n{\n  \"query\": \"system design interview\",\n  \"spell_correction\": null,\n  \"results_count\": 125000000,\n  \"results\": [\n    {\n      \"title\": \"System Design Interview Guide - ByteByteGo\",\n      \"url\": \"https://bytebytego.com/system-design\",\n      \"snippet\": \"A comprehensive guide to <b>system design interview</b> preparation...\",\n      \"favicon\": \"https://bytebytego.com/favicon.ico\",\n      \"cached_url\": \"...\",\n      \"rank\": 1\n    },\n    ...\n  ],\n  \"related_searches\": [\"system design interview questions\", \"system design primer\"],\n  \"knowledge_panel\": null,\n  \"pagination\": {\"page\": 1, \"total_pages\": 100}\n}"} />
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "\u25EB",
      content: (
        <div className="stack-md">
          <section>
            <h3>Inverted Index (SSTable-like format on disk)</h3>
            <CodeBlock language="text" code={"Term Dictionary (in-memory):\n  \"system\" \u2192 {offset: 0x4A2F, doc_freq: 50000000}\n  \"design\" \u2192 {offset: 0x8B1C, doc_freq: 35000000}\n\nPosting List (on disk, compressed):\n  Offset 0x4A2F:\n    [doc_id_delta: 1, tf: 3, positions: [15, 42, 78]]\n    [doc_id_delta: 4, tf: 1, positions: [201]]\n    ..."} />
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
      icon: "\u26E8",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Specific: Index Serving Architecture — Index Tiers</h3>
            <ul>
              <li>Tier 0: Most important pages (top 1B) — always searched</li>
              <li>Tier 1: Important pages (top 10B) — searched if Tier 0 insufficient</li>
              <li>Tier 2: Long tail (100B) — searched only for rare queries</li>
              <li>Tiering reduces latency: most queries are answered by Tier 0 alone</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "\u25CE",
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
              <li>25% of queries are repeated within an hour {'\u2192'} high cache hit ratio</li>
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
              <li>Hybrid: BM25 keyword matching + semantic similarity {'\u2192'} combined score</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "\u21C6",
      content: (
        <div className="stack-md">
          <section>
            <h3>End-to-End Query Execution Flow with Timing Budget</h3>
            <p>Query: "system design interview" with total budget of {'<'} 200 ms. Steps include Query Understanding (10ms), Scatter to Index Shards (5ms), Per-Shard Processing (25ms), Gather + Merge (5ms), ML Re-ranking (50ms), Snippet Generation (10ms), and Response Assembly (5ms) = ~110 ms total.</p>
          </section>
          <section>
            <h3>Scatter-Gather: Index Shard Coordination</h3>
            <p>Query Coordinator broadcasts to all document shards. Tail latency problem: at 100 shards, P(at least one shard is slow) = 63%. Solutions include Hedged Requests (send to primary AND replica, use whichever responds first), Speculative Execution (return results from 95 shards after 100ms if 5 are slow), and Index Tiers (80%+ of queries served by Tier 0 alone).</p>
          </section>
          <section>
            <h3>Result Merging Across Document Shards</h3>
            <p>Global IDF precomputed during index build ensures BM25 scores are globally comparable. K-way merge algorithm: 100 shards each return top-100 sorted by score DESC, merged using a min-heap of size 100 in O(K {'\u00d7'} log(num_shards)) time.</p>
          </section>
        </div>
      ),
    },
  ],
};
