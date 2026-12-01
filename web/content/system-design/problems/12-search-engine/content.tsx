import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import {
  architectureAscii,
  queryExecutionFlowAscii,
  scatterGatherAscii,
  resultMergingAscii,
} from "./ascii";

const capacityRows = [
  { metric: "Indexed pages (total web)", calculation: "Given tiered index baseline", value: "100B" },
  { metric: "Hot tier (always searched)", calculation: "Given interview baseline (Tier 0)", value: "1B" },
  { metric: "Avg page size (compressed)", calculation: "Given (typical workload assumption)", value: "100 KB" },
  { metric: "Raw index size", calculation: "100B x 100 KB", value: "10 PB" },
  { metric: "Inverted index size (logical)", calculation: "~10% of raw", value: "1 PB" },
  { metric: "Queries / day", calculation: "10K peak x 86400 x ~0.1 duty cycle", value: "~86M" },
  { metric: "Queries / sec (avg)", calculation: "86M ÷ 86400", value: "~1K" },
  { metric: "Queries / sec (peak)", calculation: "Given", value: "~10K" },
  { metric: "Logical index capacity", calculation: "1 PB ÷ 1 TB per server", value: "~1,000 servers (1 TB each)" },
  { metric: "Physical index servers (3x replica)", calculation: "~1,000 logical x 3 replicas (plus headroom)", value: "~3,000 server-equivalents" },
  { metric: "Crawl rate", calculation: "Given (assumption documented in value)", value: "1B pages/day" },
];

const ftRows = [
  {
    concern: "Index server failure",
    solution: "Each index shard is replicated 3x across separate racks, allowing the coordinator to route queries to a healthy replica automatically.",
  },
  {
    concern: "Index corruption",
    solution: "Checksum verification detects damaged segments, enabling fast rebuilds from the underlying content store.",
  },
  {
    concern: "Query overload",
    solution: "Circuit breakers trigger graceful degradation, skipping heavy ML re-ranking to serve BM25 text relevance results directly.",
  },
  {
    concern: "Stale index",
    solution: "Continuous incremental index updates stream fresh pages, complemented by a full index rebuild scheduled weekly.",
  },
  {
    concern: "Crawler politeness",
    solution: (
      <span>
        Respect robots.txt directives and enforce per-domain rate limits as detailed in{" "}
        <Link prefetch={false} href="/system-design/problems/13-web-crawler" className="content-internal-link">
          Web Crawler
        </Link>.
      </span>
    ),
  },
];

const kafkaEventDesign = `topic: index-events
partitions: 256
partition_key: doc_id # maintains document update ordering on a single partition
retention: 14 days # enables event replay for complete index rebuilds
replication_factor: 3
min_insync_replicas: 2

producer: crawler and indexer workers (idempotent producer)
event_payload:
  event_id: string
  doc_id: string
  doc_version: int64 # monotonically increasing crawl sequence or generation
  url: string
  action: "add | update | delete"
  content_hash: string
  crawled_at: timestamp

consumer_groups:
  index_builder: merge into inverted index segments in near-real-time
  snippet_cache: precompute static snippets for newly indexed documents
  pagerank_input: stream link graph updates to offline PageRank jobs

guarantees:
  query_path: read-only architecture where index-events feed offline pipelines exclusively
  consumption_semantics: at-least-once processing (consume event -> apply index mutation -> commit Kafka offset)
  idempotency_and_replay: indexer workers are strictly idempotent; crashed nodes replay events without corrupting index state
  version_gating: indexers reject stale events if incoming.doc_version <= indexed.doc_version
  dlq: index-events-dlq after 3 retries with alerting when consumer lag exceeds 1 hour`;

const clientApiInterface = `// Search service client request and response domain interfaces
interface SearchRequest {
  query: string;
  page?: number; // illustrative shallow pagination for standard UI results
  cursor?: string; // opaque continuation token for stable deep pagination at scale
  pageSize?: number;
  language?: string;
  country?: string;
}

interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
  faviconUrl?: string;
  cachedUrl?: string;
  rank: number;
}

interface SearchResponse {
  query: string;
  spellCorrection?: string | null;
  resultsCount: number;
  results: SearchResultItem[];
  relatedSearches: string[];
  knowledgePanel?: Record<string, unknown> | null;
  pagination: {
    page: number;
    totalPages: number;
    nextCursor?: string | null; // serialized continuation token for deep pagination
  };
}

// Internal query coordinator interface
interface SearchCoordinatorService {
  search(request: SearchRequest): Promise<SearchResponse>;
}`;

const searchApiExample = `GET /api/v1/search?q=system+design+interview&page=1&lang=en&country=US
HTTP/1.1 200 OK
Content-Type: application/json

{
  "query": "system design interview",
  "spell_correction": null,
  "results_count": 125000000,
  "results": [
    {
      "title": "System Design Interview Guide - ByteByteGo",
      "url": "https://bytebytego.com/system-design",
      "snippet": "A comprehensive guide to <b>system design interview</b> preparation...",
      "favicon": "https://bytebytego.com/favicon.ico",
      "cached_url": "https://cache.example.com/system-design",
      "rank": 1
    }
  ],
  "related_searches": ["system design interview questions", "system design primer"],
  "knowledge_panel": null,
  "pagination": {
    "page": 1,
    "total_pages": 100,
    "next_cursor": "eyJxdWVyeSI6InN5c3RlbSBkZXNpZ24iLCJ0aWVyIjowLCJvZmZzZXQiOjEwfQ=="
  }
}`;

const invertedIndexMapping = `"system"     -> [doc1:3, doc5:1, doc15:7, doc22:2, ...]   (doc_id:term_frequency)
"design"     -> [doc1:2, doc3:5, doc15:4, ...]
"interview"  -> [doc1:1, doc15:3, doc42:2, ...]`;

const postingListExample = `{
  "term": "system",
  "document_frequency": 50000000,
  "posting_list": [
    { "doc_id": 1, "tf": 3, "positions": [15, 42, 78] },
    { "doc_id": 5, "tf": 1, "positions": [201] }
  ]
}`;

const invertedIndexDiskSchema = `# Inverted Index SSTable-like format on disk
term_dictionary_in_memory:
  "system":
    offset: "0x4A2F"
    doc_freq: 50000000
  "design":
    offset: "0x8B1C"
    doc_freq: 35000000

posting_list_on_disk:
  offset_0x4A2F:
    - doc_id_delta: 1
      tf: 3
      positions: [15, 42, 78]
    - doc_id_delta: 4
      tf: 1
      positions: [201]`;

const documentStoreSchema = `# Document Store Schema (Bigtable / GFS)
row_key: "doc_id (sha256 hash of URL)"
column_families:
  content:
    title: string
    body_text: string
    meta_description: string
    language: string
  metadata:
    url: string
    domain: string
    crawl_date: timestamp
    content_hash: string
    robots_directives: string
  links:
    outgoing_urls: string[]
    incoming_count: int64
  scores:
    pagerank: float64
    spam_score: float32
    domain_authority: float32`;

const urlFrontierSchema = `# URL Frontier Priority Queue Entry
priority_queue_entry:
  url: string
  priority: int32
  last_crawled: timestamp
  crawl_interval: int32
  domain: string`;

const pageRankStoreSchema = `# PageRank Store Record
key: "doc_id"
value:
  pagerank_score: 0.00042
  last_computed: timestamp`;

const kafkaEventPayload = `{
  "event_id": "uuid-v4",
  "doc_id": "hash-of-url",
  "doc_version": 1042,
  "url": "https://example.com/page",
  "action": "add",
  "content_hash": "sha256:...",
  "crawled_at": "2026-03-13T10:00:00Z"
}`;

const commonApiErrors = buildApiErrors(["search"], []);

export const content: ProblemContent = {
  slug: "12-search-engine",
  quickCard: {
    kind: "hld",
    archetype: "A read-only scatter-gather over a document-sharded inverted index where BM25 narrows 10K candidates to 1,000 for ML reranking, inside 200 ms.",
    decisions: [
      { choice: "Inverted index with delta-encoded posting lists", why: "Sorted doc ID lists intersect in O(n + m), and compression cuts index storage by 5x to 10x." },
      { choice: "Shard by document, not by term", why: "Updates touch one shard and load is uniform, though every query fans out to all 100 shards in the tier." },
      { choice: "BM25 retrieval, then LambdaMART on the top 1,000", why: "BM25 saturates term frequency against keyword stuffing, and ML scoring runs on only 1,000 candidates." },
      { choice: "Tiered index with 1B hot pages in Tier 0", why: "Tier 0 answers most queries, and Tiers 1 and 2 are searched only when candidates or relevance fall short." },
      { choice: "Global IDF precomputed offline into every shard", why: "Local IDF would make BM25 scores incomparable across shards and break the K-way merge." },
      { choice: "Kafka `index-events` gated by `doc_version`", why: "Indexers ignore events with an older version, so at-least-once replays stay idempotent." },
    ],
    numbers: [
      { label: "peak queries per second", value: "~10K" },
      { label: "search p99 latency target", value: "< 200 ms" },
      { label: "logical inverted index size", value: "1 PB" },
      { label: "physical index servers at 3x replication", value: "~3,000" },
    ],
    failures: [
      { what: "A hot term surges during a live event", fix: "Pre-warm in-memory hot-term postings, cache posting fragments on coordinators, and cache exact-query results." },
      { what: "One slow shard stalls every scatter-gather query", fix: "Hedge to a second replica after 30 ms, and optionally return partial results from 95 of 100 shards." },
      { what: "A segment merge corrupts an index shard", fix: "Take the shard offline, restore from a replica, replay Kafka events from the last checkpoint, and disable auto-merge." },
    ],
    followUps: [
      "How do you make a newly crawled page searchable within an hour without a full rebuild?",
      "How do you support exact phrase queries and a `site:` filter?",
      "How does result caching affect index freshness, and how do you invalidate it?",
    ],
  },
  stars: 4,
  category: "search",
  difficulty: "medium",
  companies: ["Google", "Microsoft", "Amazon"],
  apiErrorDomains: ["search"],
  relatedConcepts: [
    "10-indexing-and-query-optimization",
    "24-distributed-file-systems-gfs-hdfs",
    "20-stream-processing-basics",
    "31-system-design-interview-patterns",
    "40-search-and-inverted-index-fundamentals",
  ],
  seniorDepth: {
    slug: "12-search-engine",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "The indexing and retrieval core. Draw the inverted index structure, explain BM25 scoring with intuition rather than raw formula recitation, explain document vs term sharding, and walk through the query pipeline from parsing and candidate retrieval to ranking (top 1,000 candidates) and snippet generation.",
      arch50: "Add query parsing with boolean, phrase, and operator support, spell correction, and a two-stage ranking architecture combining cheap initial retrieval with machine learning reranking on the top 1,000 candidates.",
      arch75: "Staff: index freshness vs rebuild cadences, tail query mitigation, adversarial SEO spam defense, and infrastructure cost models for serving ~86M queries per day across tiered indexes.",
    },
    preamble: {
      prompt: "Design a web search engine like Google. Crawl and index billions of web pages. Given a search query, return the top 10 most relevant results with snippets in under 200ms.",
      clarifyingQuestions: [
        {
          question: "How many documents and what's the query QPS?",
          why: "A scale of 1B documents at 10K QPS drives the sharding strategy, whereas 100M documents can fit on fewer shards.",
        },
        {
          question: "Full web crawl or search over a fixed corpus?",
          why: "A full web crawl requires crawler infrastructure, index freshness pipelines, and incremental updates, so we assume crawled documents already exist.",
        },
        {
          question: "Simple keyword search or also phrase/boolean operators?",
          why: "Query parser complexity determines index lookups, because boolean queries like 'apple AND juice' require distinct execution compared to literal phrase queries like 'apple juice'.",
        },
        {
          question: "Personalized ranking or global relevance only?",
          why: "Personalization requires user profile lookups during the ranking stage, which remains separate from the core retrieval stage.",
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
        "1B hot-tier documents for query serving baseline (Tier 0), extending coverage to the top 10B cumulative documents in Tier 1 (adding the next ~9B pages) and the full 100B-page corpus in Tier 2 (storing the remaining ~90B long-tail pages), searched only on fallback as detailed in index tiers below",
        "10K queries/sec peak, 1K avg",
        "Return top 10 results per query",
        "Index update latency: new docs searchable within 1 hour",
      ],
    },
    probes: [
      {
        question: "Explain the inverted index: structure and why it is fast.",
        answer: "An inverted index maps terms to a posting list of tuples containing doc_id, term_frequency, and positions[]. For a query like 'apple juice', the engine looks up the 'apple' posting list and the 'juice' posting list, then intersects their document IDs. Because both lists are sorted by document ID, intersecting them runs in O(n + m) time, and word positions allow verifying that 'apple' and 'juice' appear adjacently for exact phrase matches. As a simplified illustrative back-of-the-envelope interview capacity estimate, assuming 1B documents with 500 unique terms per document and an average compressed posting entry allocation of approximately 12 bytes (accounting for delta-encoded doc_id, term frequency, and position offsets) yields roughly 6 TB of posting list storage for the tier. In production, real posting-list storage is variable-sized because document IDs are delta encoded (using algorithms like Variable-Byte or PForDelta), term frequencies and positions use variable-length integers, compression formats adapt to list density, and block-level skip structures and index metadata introduce additional storage overhead. The term dictionary mapping terms to posting list pointers resides in memory, consuming approximately 1 GB across 50M unique terms at 20 bytes each, while posting lists live on SSD with memory-mapped access. The index is fast because it eliminates full document scans by jumping directly to documents containing the query terms, while skip pointers in posting lists accelerate AND intersections across rare and common term pairs.",
        level: "senior",
      },
      {
        question: "TF-IDF vs BM25: which approach is preferred and why?",
        answer: "BM25 represents industry best practice over classical TF-IDF. In standard TF-IDF, score equals tf x ln(N/df). The primary flaw is that term frequency grows linearly, meaning a document repeating 'apple' 100 times scores 10 times higher than one mentioning it 10 times. BM25 solves this by saturating term frequency, causing score contributions to plateau after roughly 3 to 5 occurrences, which prevents keyword stuffing. For formula intuition, the inverse document frequency IDF(term) = ln(1 + (N - df + 0.5)/(df + 0.5)) ensures rare terms carry significantly higher weight. The +1 inside the log is the form Lucene and Elasticsearch use, and it keeps the weight above zero even for a term found in more than half of the documents, where the original unsmoothed form without the +1 turns negative. The overall BM25 document score is computed as Σ IDF(term) x (tf x (k1 + 1)) / (tf + k1 x (1 - b + b x docLen/avgDocLen)), using empirically tuned parameters k1 = 1.2 and b = 0.75. The document length normalization factor penalizes excessively long documents that mention query terms only incidentally. In an interview, focus on explaining the saturation intuition rather than deriving the formula. In production systems, BM25 executes stage-1 retrieval, gathering about 10,000 candidates from the shards and cutting them to the top 1,000, and those 1,000 are the input to stage-2 reranking by an ML ranker such as LambdaMART (with optional deep neural cross-encoders refining the top 100 to 200) to produce the final top 10 results.",
        level: "senior",
      },
      {
        question: "How do you shard the inverted index?",
        answer: "Inverted index sharding balances two primary strategies. In document-based sharding (the primary production architecture), documents are partitioned by hashing doc_id to a shard, and each shard maintains an independent, complete inverted index for its assigned document subset. During a query, the coordinator broadcasts the request to all shards within the target tier, each shard gathers its local top-K results, and the coordinator performs a global merge. The main advantage is that incremental updates affect only a single shard, although queries fan out across shards within the target tier. In term-based sharding, terms are partitioned by hashing the term string, placing an entire posting list onto a single shard. Queries route only to the specific shards holding query terms before intersecting lists locally. While single-term queries touch only one shard, common terms create severe hot spots. Under document-based sharding, hot terms distribute occurrences across all shards, but viral terms can still bottleneck shard evaluation. Production search engines mitigate this by maintaining specialized, pre-warmed in-memory hot-term posting structures and caching posting-list fragments on query coordinators to bypass repeated shard traversal. At scale, a 1 PB logical index requires ~1,000 servers (1 TB each), which with 3x physical replication translates to ~3,000 physical server-equivalents plus operational headroom. For 1B Tier-0 documents across 100 logical shards (10M docs/shard), 10K QPS results in 1M internal lookups per second executed in parallel across healthy replicas.",
        level: "senior",
      },
      {
        question: "Walk through the query parsing and execution pipeline.",
        answer: "For a query such as '\"apple juice\" site:example.com', execution progresses through nine stages: (1) Tokenizer converts text to lowercase and splits on whitespace or punctuation into ['apple', 'juice']. (2) Stopword removal drops frequent grammatical words such as 'the', 'a', and 'is'. (3) Stemmer reduces word variants like 'running' to 'run' using the Porter stemmer algorithm. (4) Parser identifies the quoted phrase query and extracts the site operator to filter candidate document IDs by domain. (5) Spell correction detects misspelled terms like 'aplle' and suggests 'apple' by calculating edit distance over the term dictionary using SymSpell. (6) Retrieval fetches posting lists for each term from index shards; while default boolean AND intersection serves as the canonical interview model, production systems balance recall and precision using minimum-should-match or Block-Max WAND algorithms, positional adjacency checks for phrases, and union semantics for OR queries. (7) Scoring applies BM25 over the candidate set, selecting the top 1,000 candidates for reranking. (8) Reranking evaluates the top 1,000 candidates through a machine learning model (such as LambdaMART) using more than 200 normalized features, with an optional secondary neural cross-encoder rescoring the top 100 to 200. (9) Snippet generation extracts the highest-density passage containing the query terms for the final top 10 results. To satisfy an external SLO of < 200 ms p99, the pipeline targets an internal execution budget of ~110 ms (allocating 10 ms for parsing, 35 ms for shard scatter-gather and local scoring, 50 ms for ML reranking, and 15 ms for snippet extraction and response assembly), leaving ~90 ms of headroom for network jitter, queueing, speculative hedging, and tail-latency mitigation.",
        level: "senior",
      },
      {
        question: "How do you generate snippets?",
        answer: "Snippets require dynamic passage extraction rather than taking the first 160 characters. The algorithm executes five steps: (1) identify all query term occurrences in the document using the position index, (2) slide a window of approximately 160 characters across these occurrences, (3) score each window based on query term density and proximity, (4) select the highest-scoring window, and (5) wrap matching query terms in bold tags. Snippets are cached in Redis keyed by (doc_id, query_hash) because popular documents recur across many user searches. For dynamic snippets, structured schema.org data or meta descriptions take precedence if they already contain the target query terms, while a static snippet using the first meaningful paragraph is precomputed at indexing time as a fallback. Because snippet extraction is CPU-bound, systems only execute it on the final top 10 ranked documents rather than candidate pools.",
        level: "senior",
      },
      {
        question: "Index freshness: when a new page is crawled, how soon does it become searchable?",
        answer: "Freshness is maintained through an incremental index update pipeline where the crawler emits document events to Kafka, worker nodes parse the content, and updates merge into a live index segment. Following the Lucene storage model, new documents write to an in-memory segment that becomes searchable within seconds, merge into larger segments in the background, and undergo periodic full compaction. Under document-based sharding, a document hashes to a specific shard whose indexer appends it to a local segment. Near-real-time refresh intervals typically run between 1 and 60 seconds, where shorter intervals create more segment files and increase query overhead. To meet a 1-hour freshness target, systems batch incremental updates every 15 minutes and execute segment merges hourly. Deleted pages register as tombstones in the index and are purged during subsequent segment merges, while full index rebuilds run weekly for major schema migrations via a blue-green swap.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: MVP with Single-Node Lucene",
        description: "Single Elasticsearch or Lucene instance indexing 10M documents with BM25 scoring, simple AND query matching, and precomputed static snippets, serving 100 QPS.",
        components: [
          "Lucene/Elasticsearch",
          "Simple tokenizer",
          "BM25",
          "Static snippets",
        ],
        trigger: "Index exceeds 64 GB RAM, query latency exceeds 500ms, or throughput demands surpass 100 QPS",
      },
      {
        phase: "Phase 2: Sharded Index and Ranking Pipeline",
        description: "100 document-sharded index servers with a query coordinator broadcasting and merging results. Two-stage ranking combines BM25 retrieval with LambdaMART reranking on the top 1,000 candidates, supported by a query parser and a Kafka incremental indexer.",
        components: [
          "Sharded Lucene",
          "Query coordinator",
          "ML reranker",
          "Kafka indexer",
          "Spell checker",
        ],
        trigger: "Corpus scales to 1B documents, global deployment becomes required, or ML ranking requires an offline feature store",
      },
      {
        phase: "Phase 3: Global Scale at 1B Documents and 10K QPS",
        description: "Multi-region index replicas with term-based routing for single-term queries, a feature store for PageRank, click logs, and freshness, a personalized reranking layer, Redis snippet caching, and query intent understanding.",
        components: [
          "Multi-region shards",
          "Feature store",
          "Personalization",
          "Query understanding",
          "Snippet cache",
        ],
        trigger: "Breach of the tail latency SLO or a requirement for sub-100ms p99 response times globally",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Search p99 latency",
          target: "< 200ms",
          rationale: "Users abandon searches after 300ms, reflecting Google internal benchmarks",
        },
        {
          metric: "Index freshness",
          target: "< 1 hour",
          rationale: "News and ecommerce platforms require recent content",
        },
        {
          metric: "Query success rate (non-empty results)",
          target: "> 95%",
          rationale: "Empty results degrade user experience, which spell correction mitigates",
        },
        {
          metric: "Index availability",
          target: "99.99%",
          rationale: "Search downtime represents a complete product outage",
        },
      ],
      incidents: [
        {
          scenario: "Hot term query surge during major live events (e.g., 'super bowl')",
          detection: "Per-shard posting list traversal latency spikes across document shards for viral terms, causing shard p99 latency to exceed 2 seconds",
          mitigation: "Deploy specialized pre-warmed in-memory hot-term posting structures and cache posting-list fragments on query coordinators, enable query result caching for exact strings, and rate-limit autocomplete separately from primary search",
        },
        {
          scenario: "Segment merge corruption on an index shard",
          detection: "Query results miss known documents, shard document count drops by 30%, and merge jobs log errors",
          mitigation: "Take the affected shard offline, restore from replica, replay Kafka index events from the last checkpoint, and disable auto-merge until root cause resolution",
        },
        {
          scenario: "SEO spam flood indexing 10M low-quality pages in 1 hour",
          detection: "Index growth rate spikes 100x above normal, average BM25 scores drop, and click-through rates decline sharply",
          mitigation: "Tighten crawl admission policies immediately, execute bulk deletions by domain pattern, reindex affected shards, and add domain authority thresholds to the index ingestion gate",
        },
      ],
      costDrivers: [
        "Index storage: 1 PB logical inverted index with 3x physical replication requires approximately 3,000 server-equivalents (1 TB SSD storage per node) plus operational headroom",
        "Query serving: 10K QPS across 100 shards at 50 ms CPU requires approximately 500 active core-shards",
        "ML reranker: GPU and CPU inference on the top 1,000 candidates (with heavy neural cross-encoders on the top 100-200) at 10K QPS becomes significant unless batched into 50 ms execution windows",
        "Kafka indexer pipeline: Infrastructure costs scale proportionally to crawl ingestion rates rather than query traffic",
      ],
      multiRegion: "The full index is replicated across three or more geographic regions as read-only replicas so queries are served locally without cross-region index lookups. Incremental updates originate from the primary crawl region and replicate across regions via Kafka mirroring. User-specific ranking features such as click history stay stored regionally, while global authority signals like PageRank synchronize on a daily schedule.",
    },
  },
  title: "Design a Search Engine (Google)",
  order: 12,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by asking your interviewer whether you are designing a full web crawl engine or searching over a fixed corpus. Confirm indexing constraints, ranking depth between BM25 baseline and machine learning reranking, and whether phrase or boolean queries are in scope before enumerating system features.
          </p>
          <ul>
            <li>Accept a text query and return a ranked list of relevant web pages.</li>
            <li>Support keyword matching, phrase matching, and boolean queries.</li>
            <li>Rank results by relevance combining PageRank, text relevance, freshness, and personalization signals.</li>
            <li>Display result snippets including title, target URL, and highlighted keyword excerpts.</li>
            <li>
              Support autocomplete suggestions and prefix searches as detailed in{" "}
              <Link prefetch={false} href="/system-design/problems/11-typeahead-autocomplete" className="content-internal-link">
                Typeahead Autocomplete
              </Link>.
            </li>
            <li>Support vertical search categories including image, video, and news search.</li>
            <li>Spell correction, such as transforming "systm desgn" into "Did you mean: system design?".</li>
            <li>Extract knowledge panels for known entities including people, places, and organizations.</li>
            <li>
              Support pagination of ranked search results using shallow page numbers for standard UI browsing and opaque continuation tokens for deep result traversal.
            </li>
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
          <p>
            Interviewers focus heavily on query latency and index freshness for this problem. The 200ms p99 budget forces sharded inverted indexes and aggressive result caching, so naming that tension early clarifies your architectural choices.
          </p>
          <ul>
            <li>
              <strong>Low Latency</strong>: Return search results within a strict &lt; 200 ms p99 external SLO, targeting an internal execution budget of ~110 ms with ~90 ms reserved for network jitter, queueing, and tail-latency hedging.
            </li>
            <li><strong>High Availability</strong>: 99.99% query serving availability.</li>
            <li><strong>Scalability</strong>: 100B indexed pages across tiered storage, where the hot tier serves 1B documents against ~86M queries per day (~1K average QPS, ~10K peak QPS).</li>
            <li><strong>Freshness</strong>: New and updated pages indexed within minutes for news content and within hours for standard web pages.</li>
            <li><strong>Relevance</strong>: Search results must provide high precision and recall, prioritizing quality and authority.</li>
            <li><strong>Spam Resistance</strong>: Robust defense against SEO manipulation, link farms, and web spam.</li>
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
          <p>
            Establish capacity calculations before selecting a sharding strategy. Corpus size and query QPS determine the number of index servers required, distinguishing between logical index capacity (~1,000 servers at 1 TB each for a 1 PB inverted index) and 3x replicated physical capacity (~3,000 server-equivalents plus operational headroom), while posting list compression dictates whether a petabyte-scale index is feasible.
          </p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview setting, confirm whether personalization and ML reranking are in scope, because they add a feature store lookup directly onto the latency-critical hot path.
            </p>
          </div>
          <p>
            Walk your interviewer through the system by lifecycle stage. The design splits crawl, indexing, and query serving because each subsystem operates under distinct latency and throughput constraints. Crawled pages land in a distributed document store, while background index builders merge posting lists into sharded inverted indexes. On the query path, popular search queries short-circuit the inverted index through an in-memory query result cache. For cache misses, a stateless coordinator parses the query, broadcasts to Tier-0 document shards in parallel, cascades to Tier 1 and Tier 2 only if candidate count or relevance is insufficient, gathers and merges local candidates, reranks the top 1,000 documents with machine learning models, and generates contextual snippets for the final top 10 results.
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
          <section>
            <h3>Query Service (Query Understanding)</h3>
            <p>
              Every search begins here, where tokenization and intent detection run before touching the inverted index.
            </p>
            <ul>
              <li><strong>Query parsing</strong>: Tokenize input text, convert to lowercase, eliminate stopwords, and stem or lemmatize query terms.</li>
              <li><strong>Spell correction</strong>: Calculate edit distance combined with language model probability, identifying terms like "systm" and proposing the highest-confidence correction.</li>
              <li><strong>Query expansion</strong>: Broaden query context by adding acronym expansions, such as querying "New York City restaurants" when a user searches for "NYC restaurants".</li>
              <li><strong>Intent detection</strong>: Classify whether the query represents navigational intent ("facebook login"), informational intent ("how to cook pasta"), or transactional intent ("buy iPhone 15").</li>
              <li><strong>Synonym handling</strong>: Inject semantic equivalents into the query AST, searching for "automobile" and "vehicle" when users query "car".</li>
            </ul>
          </section>
          <section>
            <h3>Inverted Index: Core Data Structure</h3>
            <p>
              The inverted index serves as the foundational data structure for full-text search retrieval.
            </p>
            <p>
              An inverted index maps terms to a posting list of documents containing that term along with occurrence positions and frequencies. While default boolean AND intersection is used as a straightforward interview model to demonstrate posting list intersection, production search engines employ query-dependent candidate retrieval using minimum-should-match constraints, Block-Max WAND algorithms, phrase position checks, and query expansion:
            </p>
            <CodeBlock language="text" code={invertedIndexMapping} />
            <p><strong>Index Structure per Term (Posting List Record)</strong>:</p>
            <CodeBlock language="json" code={postingListExample} />
            <p>
              <strong>Index Sharding</strong>: While term-based sharding partitions data by assigning a subset of terms to each shard, document-based sharding is strongly recommended and represents the industry standard. Under document-based sharding, each shard holds the complete inverted index for a dedicated slice of documents. The query coordinator broadcasts each query across shards within the active index tier simultaneously, each shard computes its local top-K candidates, and the coordinator merges these candidates into a unified global ranking. To mitigate hot-term traversal overhead across document shards, engines layer an optimization: maintaining specialized, pre-warmed in-memory hot-term posting structures or caching posting-list fragments on query coordinators to accelerate viral query lookups.
            </p>
            <p>
              <strong>Index Compression</strong>: Posting lists are compressed using Variable-Byte Encoding or PForDelta algorithms. Document IDs are delta-encoded so that monotonically increasing IDs such as <code>[1, 5, 15, 22]</code> are stored as compact gaps <code>[1, 4, 10, 7]</code>, because smaller integer deltas compress significantly better. This optimization reduces overall index storage footprint by 5x to 10x.
            </p>
          </section>
          <section>
            <h3>Ranking Service: The Scoring Pipeline</h3>
            <p>
              Ranking represents the deepest stage of search interviews, governed by a multi-stage pipeline combining cheap baseline retrieval with expensive machine learning reranking over candidate subsets.
            </p>
            <p>
              <strong>Stage 1: Initial Retrieval (Coarse Filter)</strong>: Executes candidate generation across inverted index shards. In an interview setting, default boolean AND matching demonstrates posting list mechanics by intersecting doc_id lists to find documents containing all query terms. In production systems, retrieval balances recall and precision using query-dependent algorithms: OR-style candidate retrieval with minimum-should-match thresholds, Block-Max WAND (Weak AND) algorithms to prune low-scoring postings early, phrase position constraints, and query expansion tokens. The candidate retrieval phase caps the first stage pool at 10,000 documents (each of the 100 shards contributes its local top 100) for Stage 2 scoring.
            </p>
            <p>
              <strong>Stage 2: Scoring (BM25 Text Relevance)</strong>: Evaluates candidate documents using BM25 (Best Matching 25), the industry standard text relevance function that balances term frequency saturation, document length normalization, and inverse document frequency, pruning candidates down to the top 1,000 documents.
            </p>
            <p>
              <strong>Stage 3: PageRank (Link Graph Analysis)</strong>: Quantifies page authority based on the web graph of incoming hyperlinks. PageRank is computed offline using iterative MapReduce running 20 to 50 iterations until convergence, and scores are stored as precomputed features in the document index. While an illustrative linear formula like <code>final_score = αxBM25_norm + βxPageRank_norm</code> demonstrates the intuition of combining textual relevance with authority, raw BM25 scores (unbounded) and raw PageRank values (power-law distribution) are not directly comparable without non-linear transformation and feature normalization. In production systems, PageRank is ingested as a normalized numerical feature alongside BM25 and freshness into the Stage 4 Machine Learning ranking stack. Scores recalculate daily, while high-velocity or trending pages receive incremental updates from the crawl pipeline as detailed in{" "}
              <Link prefetch={false} href="/system-design/problems/13-web-crawler" className="content-internal-link">
                Web Crawler
              </Link>.
            </p>
            <p>
              <strong>Stage 4: Machine Learning Reranking (Fine-Grained Scoring)</strong>: Takes the top 1,000 documents that Stage 2 keeps from the 10,000 first stage candidates as its input, and evaluates them using a Learning-to-Rank model such as LambdaMART across 200+ ranking signals (BM25 score, PageRank, historical CTR, freshness, domain authority, user location). A second, more computationally intensive neural sub-stage (such as BERT cross-encoders) can optionally score the top 100 to 200 candidates to select the final top 10 results for user display. The <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">Search Ranking (LTR)</Link> problem uses the same 10K first stage pool but, because it adds ANN retrieval and a cheap learned coarse ranker, it cuts the pool to 500 for its cross encoder, so 1,000 here and 500 there are different cutoffs of one funnel and not a disagreement.
            </p>
          </section>
          <section>
            <h3>Snippet Generator</h3>
            <p>
              Snippets are computed exclusively for the final top 10 documents, keeping heavy extraction logic off the retrieval hot path.
            </p>
            <ul>
              <li>Generate a relevant summary snippet for each result showing matched query terms in context.</li>
              <li>Locate the passage within the document body exhibiting the highest query term density and proximity.</li>
              <li>Wrap matching keywords in bold formatting tags for frontend rendering.</li>
              <li>Truncate the resulting passage cleanly to approximately 160 characters.</li>
            </ul>
          </section>

          <section>
            <h3>Index Builder (Offline / Incremental)</h3>
            <p>
              Index freshness relies on incremental update streams, allowing new or modified documents to become searchable without triggering an expensive full rebuild.
            </p>
            <ul>
              <li>
                Consume <code>index-events</code> from Kafka with at-least-once processing semantics: worker nodes consume event batches, apply index mutations to in-memory segments, and commit partition offsets only after successful persistence.
              </li>
              <li>
                <strong>Parser</strong>: Tokenize, stem, and construct posting lists partitioned across document shards. Indexers enforce idempotency and reject stale events using monotonic document versions: if <code>incoming.doc_version &lt;= indexed.doc_version</code>, the event is safely ignored.
              </li>
              <li>
                <strong>Segment Compaction and Full Rebuild</strong>: Background segment compaction continuously merges supplement segments into the primary index to control segment count and query overhead. A separate distributed full rebuild runs weekly for major maintenance, tombstone cleanup, and index regeneration.
              </li>
            </ul>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The event bus decouples crawler ingestion from index generation workers while buffering sudden traffic spikes.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
          <p>
            Define search query contracts and domain models before exploring internal posting list structures. The API demonstrates standard shallow page-number pagination (<code>?page=1</code>, <code>totalPages</code>) suitable for client-facing result browsing, alongside an opaque continuation token (<code>cursor</code> / <code>nextCursor</code>) for stable deep pagination at scale without expensive deep-offset database or heap traversals. Pagination, spell correction, and knowledge cards follow the core query path.
          </p>
          <section>
            <h3>Search Query Types and Client Contract</h3>
            <CodeBlock language="typescript" code={clientApiInterface} />
          </section>
          <section>
            <h3>Execute Search Query Endpoint</h3>
            <CodeBlock language="http" code={searchApiExample} />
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
          <p>
            The data model follows read-heavy access patterns: posting lists for rapid term lookup, a document store for full text and metadata, and precomputed PageRank scores merged during query ranking.
          </p>
          <section>
            <h3>Inverted Index (SSTable-like format on disk)</h3>
            <CodeBlock language="yaml" code={invertedIndexDiskSchema} />
          </section>
          <section>
            <h3>Document Store (Bigtable / GFS)</h3>
            <CodeBlock language="yaml" code={documentStoreSchema} />
          </section>
          <section>
            <h3>URL Frontier (for Crawler)</h3>
            <CodeBlock language="yaml" code={urlFrontierSchema} />
          </section>
          <section>
            <h3>PageRank Store</h3>
            <CodeBlock language="yaml" code={pageRankStoreSchema} />
          </section>
          <section>
            <h3>Kafka Topic: index-events</h3>
            <CodeBlock language="json" code={kafkaEventPayload} />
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
          <p>
            Index lag, partial shard failures, and hot query overload represent the most frequent production failure modes.
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Index Serving Architecture: Tiered Search Execution</h3>
            <ul>
              <li>
                <strong>Tier 0 (Top 1B Pages)</strong>: Holds the top 1B most authoritative and frequently accessed web documents, evaluated unconditionally in parallel on every search query. It operates as an independent document-sharded, 3x replicated server cluster.
              </li>
              <li>
                <strong>Tier 1 (Extends Coverage to Top 10B Pages Total)</strong>: Expands cumulative coverage to the top 10B documents total by adding approximately the next 9B pages beyond Tier 0, organized as an independent document-sharded cluster. It is queried only if Tier 0 returns an insufficient candidate count or relevance threshold.
              </li>
              <li>
                <strong>Tier 2 (Full 100B-Page Corpus)</strong>: Encompasses the full 100B-page corpus by storing the remaining ~90B long-tail web documents in cold storage across separate sharded clusters, queried exclusively when Tier 0 and Tier 1 cannot satisfy rare or highly specific queries.
              </li>
              <li>
                <strong>Execution Cascade</strong>: Queries evaluate Tier 0 in parallel. If sufficient high-scoring candidates are found (answering the vast majority of traffic), execution proceeds immediately to ML reranking without querying Tier 1 or Tier 2, protecting both latency SLOs and cluster hardware.
              </li>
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
          <p>
            Snippets, faceted search, and advertising placement are secondary topics explored once the core query retrieval loop is established.
          </p>
          <section>
            <h3>Index Update Strategy</h3>
            <ul>
              <li><strong>Full Rebuild</strong>: A distributed batch job rebuilds the entire index weekly to process tombstones, purge deleted documents, and refresh global authority scores.</li>
              <li><strong>Incremental Updates</strong>: A real-time ingestion pipeline streams newly discovered and updated pages into a fast supplement index.</li>
              <li><strong>Dual-Index Querying</strong>: The query coordinator searches both the primary index and the supplement index in parallel, merging their candidate sets before scoring.</li>
              <li><strong>Segment Compaction</strong>: Background workers periodically merge the supplement index into the primary index to control segment file sprawl.</li>
            </ul>
          </section>
          <section>
            <h3>Anti-Spam and Web Spam Detection</h3>
            <ul>
              <li><strong>Link Spam</strong>: Graph algorithms detect artificial link farms that link to each other to manipulate PageRank scores.</li>
              <li><strong>Content Spam</strong>: Machine learning models flag keyword stuffing, hidden zero-pixel text, and domain cloaking patterns.</li>
              <li><strong>Click Spam</strong>: Anomaly detection filters artificial click-through rate inflation on specific search queries.</li>
              <li><strong>Authority Signals</strong>: Trust scores incorporate domain registration age, valid SSL certificates, content uniqueness, and organic link velocity.</li>
            </ul>
          </section>
          <section>
            <h3>Query Result Caching</h3>
            <ul>
              <li>Cache top ranked results for popular search queries in Redis or Memcached clusters.</li>
              <li>Because roughly 25% of search queries repeat within an hour, caching yields high cache hit ratios and relieves load on index shards.</li>
              <li><strong>Cache Key Structure</strong>: Normalized query text hashed with location, language, and index generation tags.</li>
              <li><strong>Expiration Policy</strong>: A 1-hour TTL serves general queries, while trending news queries expire within 5 minutes.</li>
              <li>
                <strong>Cache Freshness Trade-off</strong>: Result caching trades immediate index freshness for ultra-fast query latency and shard protection. When an incremental index update indexes a new document, that document will not appear in cached popular queries until their TTL expires or a cache generation bump occurs.
              </li>
              <li>
                <strong>Cache Generation Invalidation</strong>: Ordinary staleness is bounded by TTL. For major index rebuilds, schema migrations, or emergency updates, query coordinators increment an index generation counter in the cache key (e.g. <code>cache_gen = 42</code>), instantly invalidating stale query entries cluster-wide while letting old keys evict naturally under LRU policy.
              </li>
            </ul>
          </section>
          <section>
            <h3>Semantic Search</h3>
            <ul>
              <li>Extends keyword matching by interpreting query semantic intent rather than literal character overlaps.</li>
              <li><strong>Transformer Embeddings</strong>: Models like BERT encode queries and web documents into dense vector representations.</li>
              <li><strong>Vector Similarity Search</strong>: Approximate Nearest Neighbor (ANN) search engines such as FAISS or ScaNN retrieve semantically adjacent documents.</li>
              <li><strong>Hybrid Scoring</strong>: Combines BM25 keyword matching with vector cosine similarity to produce a balanced relevance score.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              Page discovery, link graph extraction, and crawl politeness are detailed in{" "}
              <Link prefetch={false} href="/system-design/problems/13-web-crawler" className="content-internal-link">
                Web Crawler
              </Link>.
              Learning-to-Rank models, feature store ingestion, and machine learning scoring pipelines are explored in{" "}
              <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">
                Search Ranking (LTR)
              </Link>.
              Autocomplete prefix caching and query suggestion engines connect to{" "}
              <Link prefetch={false} href="/system-design/problems/11-typeahead-autocomplete" className="content-internal-link">
                Typeahead Autocomplete
              </Link>.
              For foundational principles, review{" "}
              <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">
                Indexing and Query Optimization
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">
                Sharding and Partitioning
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                Caching Patterns and Invalidation
              </Link>, and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">
                Kafka Architecture and Guarantees
              </Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">
                  Skip PageRank derivation and ML rerank training unless interviewing for staff-level roles.
                </p>
                <ul className="minute-cut-list">
                  <li>FR/NFR and scope (3 min)</li>
                  <li>Inverted index structure and posting lists (7 min)</li>
                  <li>Document sharding with scatter-gather (8 min)</li>
                  <li>BM25 intuition and two-stage ranking (7 min)</li>
                </ul>
              </li>
              <li>Sketch the three-stage pipeline first spanning crawl, index, and query so the interviewer sees you understand the full lifecycle rather than only the query box.</li>
              <li>Center the deep dive on the inverted index, emphasizing how mapping terms to posting lists containing document IDs, positions, and frequencies forms the core data structure.</li>
              <li>Shard the index by document ID using <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>, scattering queries across shards in parallel while enforcing a strict latency budget.</li>
              <li>
                Allocate your query budget with clear distinction between the external SLO (&lt; 200 ms p99) and the internal execution target (~110 ms, budgeting 10 ms for query understanding, 5 ms for network fan-out, 25 ms for per-shard evaluation, 5 ms for heap gathering, 50 ms for ML reranking, and 10 ms for snippet extraction, leaving ~90 ms of headroom for tail-latency hedging, queueing, and network jitter).
              </li>
              <li>
                Distinguish between logical index capacity (~1,000 servers at 1 TB each for 1 PB inverted index) and physical capacity (~3,000 server-equivalents under 3x replication plus operational headroom).
              </li>
              <li>Apply <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link> to popular queries, because roughly 25% of searches repeat within an hour and make result caching exceptionally high-impact.</li>
              <li>
                Describe the two-stage ranking stack, employing BM25 for broad recall to gather the top 1,000 candidates, followed by machine learning models (with an optional neural cross-encoder on the top 100-200) for precision before snippet extraction on the top 10.
              </li>
              <li>Highlight incremental indexing through near-real-time supplement segments that merge periodically, ensuring fresh content becomes searchable without full rebuilds.</li>
              <li>Avoid common pitfalls such as proposing relational database scans with <code>LIKE &apos;%keyword%&apos;</code>, because interviewers expect an inverted index with posting lists.</li>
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
          <p>
            Your interviewer will push on the major architectural forks here. Walk through document vs term sharding, then state why document sharding is the industry standard for a Google-scale corpus.
          </p>
          <section>
            <h3>End-to-End Query Execution Flow with Timing Budget</h3>
            <p>
              To satisfy an external SLO of <strong>&lt; 200 ms p99</strong>, execution is structured across parallel stages with an internal target budget of <strong>~110 ms</strong>, leaving approximately 90 ms of headroom for network jitter, queueing, cache misses, serialization, speculative hedging, and tail latency:
            </p>
            <ul>
              <li><strong>Step 1: Query Understanding (10 ms)</strong>: Performs tokenization, spell checking, query expansion such as expanding "NYC" into "New York City", and query intent classification.</li>
              <li><strong>Step 2: Scatter to Index Shards (5 ms network)</strong>: The stateless Query Coordinator broadcasts the parsed query to 100 document-sharded Tier-0 index servers in parallel, enforcing a 150 ms deadline before skipping non-responsive nodes.</li>
              <li><strong>Step 3: Per-Shard Processing (25 ms)</strong>: Each shard intersects compressed posting lists using two-pointer merges over sorted doc ID lists, computes initial BM25 scores, and selects local top 100 candidates into a min-heap.</li>
              <li><strong>Step 4: Gather and Merge (5 ms)</strong>: The coordinator collects up to 10,000 local candidates from all shards and runs a K-way max-heap merge to extract the global top 1,000 documents.</li>
              <li><strong>Step 5: ML Reranking (50 ms)</strong>: Evaluates the top 1,000 candidates across hundreds of signals including CTR, freshness, domain authority, and PageRank using LambdaMART, supplemented by BERT cross-encoders for the top 100 to 200 candidates to select the final top 10.</li>
              <li><strong>Step 6: Snippet Generation (10 ms)</strong>: Extracts high-density matching passages from the document store for the final top 10 ranked documents, highlights query terms, and truncates snippets cleanly.</li>
              <li><strong>Step 7: Response Assembly (5 ms)</strong>: Injects related search recommendations and dynamic knowledge cards before serializing the final JSON payload to the client.</li>
            </ul>
            <p>
              <strong>Timing Summary:</strong> 10 + 5 + 25 + 5 + 50 + 10 + 5 = <strong>110 ms internal execution target</strong>, comfortably within the <strong>&lt; 200 ms p99 external SLO</strong> with ~90 ms reserved for queueing and tail-latency hedging.
            </p>
            <AsciiDiagram diagram={queryExecutionFlowAscii} />
          </section>

          <section>
            <h3>Scatter-Gather: Index Shard Coordination</h3>
            <p>
              Stateless query coordinators scatter queries to all document shards in parallel, presenting a major tail-latency challenge.
            </p>
            <AsciiDiagram diagram={scatterGatherAscii} />

            <h4>The Tail Latency (Slow Shard) Problem</h4>
            <ul>
              <li>With 100 index shards, the aggregate query latency is bound by the slowest single shard.</li>
              <li>At 100 shards, the p99 latency of any single shard is approximately 3 to 5 times its median (p50) latency due to garbage collection pauses, background indexing contention, or physical hardware variance.</li>
              <li>
                The likelihood of the entire query being slowed down by at least one laggy shard scales exponentially:
                <br />
                <code>P(at least one shard is slow) = 1 - (1 - 0.01)¹⁰⁰ = 63%</code>
              </li>
              <li>Without software-level mitigations, 63% of all user search queries would suffer from high tail latency.</li>
            </ul>

            <h4>Technical Solutions</h4>
            <ol>
              <li><strong>Hedged Requests (Recommended):</strong> Send the query to the primary replica of an index shard. If that replica does not respond within 30 ms, dispatch an identical speculative request to a secondary replica. The coordinator accepts whichever replica responds first and cancels the outstanding request. This technique reduces tail latency substantially while incurring only an approximate 5% increase in total throughput load.</li>
              <li>
                <strong>Speculative Execution and Partial Returns (Graceful Degradation):</strong> If 95 out of 100 shards return results within 100 ms, complete the query using those 95 responses rather than waiting for stragglers. This strategy deliberately trades candidate recall for predictable tail latency. It should only be enabled when the product explicitly accepts approximate retrieval under heavy load, because an omitted shard could theoretically hold a top-ranked result.
              </li>
              <li>
                <strong>Tiered Index Execution:</strong> Segregate documents into Tier 0 (the top 1B popular documents), Tier 1 (extending cumulative coverage to the top 10B documents total by adding the next ~9B pages), and Tier 2 (encompassing the full 100B-page corpus by storing the remaining ~90B long-tail pages), with each tier running as an independent document-sharded, replicated cluster. Queries evaluate Tier 0 first; only if Tier 0 yields insufficient candidate volume or relevance does execution cascade to Tier 1 or Tier 2, avoiding massive coordination fan-out for the vast majority of searches.
              </li>
            </ol>

            <h4>Shard Routing Trade-off: Document vs. Term Sharding</h4>
            <ul>
              <li>
                <strong>Document Sharding (Google Choice):</strong> Each shard stores the complete inverted index dictionary for an assigned subset of documents. Although the query coordinator must broadcast every query across all shards in the active tier (a fixed fan-out of 100 RPCs), per-shard processing is uniform, predictable, and simple to operate. Hot-term load is addressed by pre-warming specialized in-memory hot-term posting structures and caching posting fragments on coordinators rather than restructuring shard ownership.
              </li>
              <li><strong>Term Sharding:</strong> Shards are partitioned by lexicographical term ranges (for example, Shard A stores terms beginning with A through C). While a search for "system design" contacts only the shards owning 's' and 'd' requiring 2 RPCs, intersecting posting lists across distributed nodes creates heavy network traffic, and popular search terms produce severe hot-shard bottlenecks.</li>
            </ul>
          </section>

          <section>
            <h3>Result Merging Across Document Shards</h3>
            <p>
              To accurately merge Top-100 scores returned by independent document shards, we must solve BM25 score comparability and execute sorting efficiently.
            </p>
            <AsciiDiagram diagram={resultMergingAscii} />

            <h4>The Global Score Comparability Problem</h4>
            <ul>
              <li>
                The BM25 formula depends heavily on <strong>Inverse Document Frequency (IDF)</strong>:
                <br />
                <code>IDF(q) = ln(1 + (N - n(q) + 0.5) / (n(q) + 0.5))</code>
                <br />
                Where <code>N</code> is the total documents in the corpus and <code>n(q)</code> is the count of documents containing the term. This is the smoothed form that Lucene and Elasticsearch use. The +1 inside the log keeps IDF positive for a term that appears in more than half of the documents, whereas the original form without it (the log of the bare ratio) goes negative for such terms.
              </li>
              <li>If shards computed IDF using only their local document subsets, the same term would yield divergent IDF weights across shards, rendering local BM25 scores globally incomparable.</li>
              <li>
                <strong>Solution: Global IDF Precomputation during Offline Index Build (MapReduce)</strong>
                <ol>
                  <li>Count total documents <code>N</code> across all index shards.</li>
                  <li>Calculate document frequency <code>n(q)</code> for each term across all index shards.</li>
                  <li>Compute the absolute global IDF value for each term.</li>
                  <li>Persist these global IDF values directly into each shard&apos;s term dictionary.</li>
                </ol>
              </li>
              <li>At query time, every shard evaluates documents against identical global IDF constants, ensuring BM25 scores remain directly comparable across shards so the K-way merge produces a mathematically correct global top-K list.</li>
            </ul>

            <h4>K-Way Merge Algorithm</h4>
            <p>With 100 shards returning their local Top-100 results sorted by score descending, the coordinator must merge 10,000 candidates to select the top 1,000 for ML reranking:</p>
            <ol>
              <li>Initialize a <strong>Max-Heap of size 100</strong>, containing one entry representing the top result from each shard.</li>
              <li>Insert the highest scoring candidate from each of the 100 shards into the heap.</li>
              <li>Pop the maximum item from the heap, which represents the highest-ranked global result.</li>
              <li>Push the next highest scoring result from that same shard into the heap.</li>
              <li>Repeat steps 3 and 4 until the target global top 1,000 candidates are fully extracted for the ML reranking stage.</li>
            </ol>
            <p>
              This algorithm executes in <strong>O(K x log(num_shards))</strong> time, requiring only approximately 7,000 comparisons (<code>O(1000 x log(100))</code>) to merge 10,000 candidates.
            </p>
            <ul>
              <li><strong>Tie-Breaking:</strong> When text relevance scores are identical, static PageRank authority scores serve as a deterministic secondary sort key.</li>
              <li><strong>Near-Duplicate Deduplication:</strong> Because document sharding ensures each document resides on exactly one shard, identical document duplicates cannot occur. For near-duplicate content published across different URLs, SimHash fingerprints computed during offline crawling allow ML reranking workers to filter redundant pages.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
