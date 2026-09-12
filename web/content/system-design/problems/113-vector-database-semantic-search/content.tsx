import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, hnswIndexAscii, filteredAnnAscii } from "./ascii";

const capacityRows = [
  { metric: "Total vectors indexed", calculation: "Given", value: "10B" },
  { metric: "Vector dimensions", calculation: "Given (text-embedding-3-large)", value: "1536" },
  { metric: "Namespaces (tenants)", calculation: "Given", value: "100K" },
  { metric: "Avg vectors per namespace", calculation: "10B ÷ 100K", value: "100K" },
  { metric: "Ingest QPS (peak)", calculation: "Given", value: "50K vectors/sec" },
  { metric: "Query QPS (peak)", calculation: "Given", value: "20K queries/sec" },
  { metric: "HNSW index RAM per shard", calculation: "1B vectors × 1536 × 4B × 1.5 overhead", value: "~9 TB (100 shards)" },
  { metric: "Ingest throughput", calculation: "50K × 1536 × 4B", value: "~300 MB/sec raw vectors" },
  { metric: "Query latency target", calculation: "Given (p99)", value: "< 50ms (ANN only)" },
];

const ftRows = [
  { concern: "Hot namespace overloads single shard", solution: "Monitor per-shard QPS. Re-shard large namespaces across multiple shards, and rate-limit ingest per tenant." },
  { concern: "Index stale after vector upsert", solution: "Eventually consistent ingest via Kafka. Query router checks vector version where stale reads return a metadata flag, with a strong consistency option waiting for index ack." },
  { concern: "Filtered ANN returns zero results", solution: "Enforce pre-filtering instead of post-filtering. If the filter is overly restrictive, fall back to a relaxed filter with a warning, and monitor zero-result rates per namespace." },
  { concern: "HNSW index corruption on node crash", solution: "Replicate index segments to 3 nodes. Maintain a WAL for the upsert log, rebuild the index from WAL on recovery, and periodically snapshot to S3." },
  { concern: "Embedding dimension mismatch", solution: "Namespace-level index configuration locks dimensions at creation time, rejecting upserts with incorrect dimensions using 400 Bad Request." },
  { concern: "Cross-tenant data leak", solution: "Enforce mandatory namespace_id on every upsert and query. The shard router validates API key to namespace mappings with integration tests for tenant isolation." },
];

const hybridSearchPipeline = `Hybrid Search Pipeline (used by RAG Platform and Recommendation System):

Stage 1 - Parallel recall:
  Dense ANN (HNSW):     query_vector → Top-100 candidates    ~15ms
  Sparse BM25:          query_text  → Top-100 candidates    ~20ms

Stage 2 - Fusion:
  Reciprocal Rank Fusion (RRF):
    score(d) = Σ 1/(k + rank_i(d))   where k=60, rank_i from each retriever
  Output: Top-50 unified candidates                              ~2ms

Stage 3 - Optional re-rank (downstream in RAG Platform):
  Cross-encoder: 50 → Top-10                                    ~150ms

When to use hybrid vs dense-only:
  - SKU, serial number, legal citation: hybrid mandatory
  - Semantic Q&A, recommendation similarity: dense often sufficient
  - Recommendation System candidate generation: dense ANN on item embeddings`;

const namespaceIsolation = `Multi-Tenant Namespace Model:

  API Key → namespace_id (1:1 or 1:many for enterprise)
  namespace_id → shard assignment (consistent hash)
  namespace_id → index config (dimension, metric, replica count)

  Namespace quotas:
    - max_vectors: 10M (soft limit, alert at 80%)
    - max_qps: 1000 queries/sec
    - max_upsert_qps: 500 vectors/sec

  Physical isolation tiers:
    Tier 1 (shared): Small tenants share shards (cost-efficient)
    Tier 2 (dedicated shard): Large tenants get own shard
    Tier 3 (dedicated cluster): Enterprise SLA, isolated hardware

  Live Likes Reactions uses a similar high-write Kafka buffer pattern, and embedding math in Vector Embeddings and ANN Search uses the same Kafka to batch to index pattern as reaction aggregation.`;

const upsertApiExample = `POST /v1/namespaces/{namespace_id}/vectors/upsert
Authorization: Bearer <api_key>
Content-Type: application/json

{
  "vectors": [
    {
      "id": "chunk_abc123",
      "values": [0.014, -0.052, ...],     // 1536-dim dense vector
      "sparse_values": {                   // optional, for hybrid search
        "indices": [41, 992, 104],
        "values": [0.8, 0.4, 0.2]
      },
      "metadata": {
        "document_id": "doc_8899",
        "category": "legal",
        "text": "Employees are entitled to 20 days..."
      }
    }
  ]
}

Response: 200 OK (sync, small batch) or 202 Accepted (async, large batch)
{
  "upserted_count": 1,
  "namespace_id": "org_123"
}`;

const queryApiExample = `POST /v1/namespaces/{namespace_id}/query
Authorization: Bearer <api_key>

{
  "vector": [0.021, -0.048, ...],
  "top_k": 10,
  "filter": {
    "category": {"$eq": "legal"},
    "document_id": {"$in": ["doc_8899", "doc_9900"]}
  },
  "include_metadata": true,
  "include_values": false
}

Response: 200 OK
{
  "matches": [
    {
      "id": "chunk_abc123",
      "score": 0.923,
      "metadata": {"document_id": "doc_8899", "text": "Employees are entitled..."}
    }
  ],
  "namespace_id": "org_123"
}`;

const vectorRecordSchema = `// Vector record stored per shard

{
  "id": "chunk_abc123",
  "namespace_id": "org_123",           // tenant isolation key
  "vector": [0.014, -0.052, ...],      // 1536-dim float32
  "sparse_vector": {                    // optional BM25 sparse representation
    "indices": [41, 992, 104],
    "values": [0.8, 0.4, 0.2]
  },
  "metadata": {
    "document_id": "doc_8899",
    "category": "legal",
    "created_at": "2026-03-15T10:00:00Z"
  },
  "version": 3,                         // monotonic, for stale-read detection
  "indexed_at": "2026-03-15T10:00:05Z"
}`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "113-vector-database-semantic-search",
  stars: 4,
  category: "machine-learning",
  difficulty: "hard",
  companies: ["Pinecone", "Milvus", "Weaviate", "Qdrant", "Zilliz"],
  relatedConcepts: [
    "35-vector-embeddings-and-ann-search",
    "10-indexing-and-query-optimization",
    "09-sharding-and-partitioning",
    "05-consistent-hashing",
    "12-caching-patterns-and-invalidation",
  ],
  seniorDepth: {
    slug: "113-vector-database-semantic-search",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Managed vector DB: upsert embeddings, HNSW ANN query, namespace isolation. Downstream of embedding models.",
      arch50:
        "Add filtered ANN (pre-filtering), hybrid search (dense + sparse), sharded ingest pipeline, multi-tenant quotas.",
      arch75:
        "Staff: 10B vectors, 50K ingest QPS, HNSW tuning (ef/M), cross-link Document QA Platform (RAG) retrieval layer and Recommendation System ANN candidate generation.",
    },
    preamble: {
      prompt:
        "Design a managed vector database (Pinecone/Milvus-style) for 10B vectors, 100K tenant namespaces, 50K peak ingest QPS, 20K query QPS. Support HNSW approximate nearest neighbor search, metadata filtering, hybrid dense+sparse search, and multi-tenant isolation.",
      clarifyingQuestions: [
        {
          question: "Is this a standalone product or the retrieval layer for a RAG platform?",
          why: "The Document QA Platform (RAG) is the application layer that chunks, embeds, retrieves, and prompts the LLM. This is the infrastructure layer: a managed vector database that RAG platforms, Recommendation Systems, and other services consume via API.",
        },
        {
          question: "What vector dimensions and distance metrics?",
          why: "1536 dimensions with cosine similarity is standard for OpenAI embeddings. The dimension locks at namespace creation, preventing mixed dimensionality in the same index.",
        },
        {
          question: "Exact or approximate nearest neighbor?",
          why: "Exact brute-force search is O(n), which is intractable at 10B vectors. ANN via HNSW trades 1-2% recall for a 1000x speedup. Interviewers frequently probe ef and M parameter tuning.",
        },
        {
          question: "How is multi-tenancy enforced?",
          why: "Namespaces isolate tenant data. Pre-filtering by namespace_id on every query prevents cross-tenant leaks. Large tenants may get dedicated shards.",
        },
      ],
      inScope: [
        "Vector upsert API (single and batch)",
        "HNSW-based approximate nearest neighbor query",
        "Metadata pre-filtering on queries",
        "Hybrid search (dense ANN + sparse BM25)",
        "Multi-tenant namespace isolation",
        "Horizontal sharding and replication",
        "Async ingest pipeline for high-throughput writes",
      ],
      outOfScope: [
        "Embedding model training or inference (upstream service)",
        "LLM generation (handled by Document QA Platform orchestration layer)",
        "Full-text search engine (Elasticsearch) integrated for the sparse leg of hybrid search",
        "Reranking models (downstream in Document QA Platform)",
      ],
      assumptions: [
        "10B vectors, 1536 dimensions, 100K namespaces",
        "50K peak ingest QPS, 20K peak query QPS",
        "p99 query latency < 50ms for ANN (excluding network to client)",
        "Eventually consistent ingest (< 5s index visibility); strong consistency optional",
      ],
    },
    probes: [
      {
        question: "How does HNSW work and what are the tuning knobs?",
        answer:
          "HNSW builds a multi-layer navigable small-world graph. Layer 0 is dense containing all vectors, while upper layers are sparse skip-list-like structures. Queries enter at the top layer, perform a greedy nearest-neighbor walk, and descend layer by layer. Key tuning parameters include M (maximum edges per node, default 16, where higher values improve recall at the cost of more memory), efConstruction (build-time candidate evaluation width, where higher values improve graph quality but slow index construction), and efSearch (query-time candidate queue size, where higher values increase recall at the expense of query latency). At 10B vectors, index construction runs in offline batches, making efSearch the primary runtime knob.",
        level: "senior",
      },
      {
        question: "Pre-filtering vs post-filtering: why does it matter?",
        answer:
          "Post-filtering runs global ANN to return top candidates, then discards vectors failing the metadata filter. If the global candidates all belong to the wrong tenant or category, the query returns zero results even when relevant matching vectors exist in the corpus. Pre-filtering applies the metadata filter before graph traversal, restricting the search space strictly to authorized candidates. Systems like Pinecone and Milvus combine an inverted metadata index with HNSW. Pre-filtering is essential for multi-tenant access control and category filtering.",
        level: "senior",
      },
      {
        question: "How does this relate to the Document QA Platform (RAG)?",
        answer:
          "The Document QA Platform is the application: parse PDF documents, chunk text, generate embeddings, store in a vector database, query, re-rank, and send context to the LLM. The vector database is the underlying storage and retrieval engine that the RAG platform calls. The RAG application owns chunking strategies, access control metadata, re-ranking models, and prompt building. The vector database owns HNSW indexing, horizontal sharding, filtered ANN execution, hybrid search APIs, and tenant namespace isolation.",
        level: "senior",
      },
      {
        question: "Design the ingest pipeline for 50K vectors/sec.",
        answer:
          "The Upsert API accepts batches up to 1000 vectors. The Ingest Coordinator validates vector dimensions and namespace quotas, then publishes to a Kafka topic partitioned by namespace ID. Index Builder consumers batch incoming upserts over a 100ms window or 10K vectors, apply them to an in-memory HNSW segment, flush segments to disk, and replicate to followers. This pattern mirrors the Live Likes Reactions architecture with async Kafka buffering and batch aggregation before durable persistence. Backpressure returns HTTP 429 when namespace ingest quotas are exceeded, while large backfills use asynchronous 202 Accepted responses with job polling.",
        level: "staff",
      },
      {
        question: "How does the Recommendation System use vector search?",
        answer:
          "A two-tower recommendation model produces user embeddings and item embeddings offline. At query time, the user embedding is queried against the item index using ANN search to retrieve top candidates in approximately 30ms. The vector database provides the shared HNSW indexing infrastructure while namespaces and metadata schemas differ per use case.",
        level: "staff",
      },
      {
        question: "How do you shard 10B vectors across a cluster?",
        answer:
          "Use consistent hashing on namespace ID to map tenants across 100 shards, each holding approximately 100M vectors. Large enterprise tenants receive dedicated shards. Each shard maintains one leader for writes and two replicas for read scaling and failover. The query router hashes the namespace ID to target the appropriate shard replica. Scatter-gather queries across all shards are restricted to administrative analytics rather than customer tenant queries. Re-sharding uses dual-writing to old and new shards followed by backfill and cutover.",
        level: "staff",
      },
      {
        question: "Hybrid search: when and how?",
        answer:
          "Dense ANN alone struggles on exact keywords such as SKUs, acronyms, and product codes. Hybrid search runs dense ANN and sparse BM25 retrieval in parallel, merging candidate lists with Reciprocal Rank Fusion (RRF). Sparse vectors can be stored alongside dense vectors in the same record or delegated to Elasticsearch and fused in the query coordinator. The Document QA Platform uses hybrid search for enterprise documents with technical identifiers, whereas recommendation systems typically rely on dense-only similarity. Hybrid search adds roughly 20ms of latency while significantly boosting recall on keyword-heavy queries.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-node FAISS/HNSW",
        description:
          "Single server with in-memory HNSW index. Synchronous upsert API. Single namespace. Suitable for under 10M vectors and prototype RAG systems.",
        components: ["FAISS/HNSW lib", "REST API", "Local disk persistence"],
        trigger: "Multi-tenant demand, > 100M vectors, ingest exceeds single-node write throughput",
      },
      {
        phase: "Phase 2: Sharded cluster with async ingest",
        description:
          "Kafka ingest pipeline, consistent-hash sharding, namespace isolation, metadata pre-filtering. Replicated shards for HA.",
        components: ["Kafka ingest", "Shard router", "HNSW per shard", "Metadata index", "Replication"],
        trigger: "10B vectors, hybrid search requirement, 50K ingest QPS",
      },
      {
        phase: "Phase 3: Managed multi-tenant platform",
        description:
          "Hybrid dense+sparse search, per-tenant quotas and SLAs, dedicated shards for enterprise, cross-region replication, admin API for index management.",
        components: [
          "Hybrid search engine",
          "Quota enforcement",
          "Multi-region replication",
          "Index management API",
          "Usage metering",
        ],
        trigger: "Enterprise customers need 99.99% SLA, data residency, and dedicated infrastructure",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Query p99 latency (ANN)",
          target: "< 50ms",
          rationale: "RAG latency budget: 50ms ANN + 200ms re-rank + 800ms LLM time-to-first-token",
        },
        {
          metric: "Ingest visibility lag",
          target: "< 5s p99",
          rationale: "Users expect uploaded docs searchable within seconds",
        },
        {
          metric: "Recall@10",
          target: "> 98% vs brute force",
          rationale: "ANN approximation must not materially degrade downstream quality",
        },
        {
          metric: "Tenant isolation",
          target: "100%",
          rationale: "Cross-tenant data leakage is catastrophic, requiring strict zero-tolerance enforcement",
        },
      ],
      incidents: [
        {
          scenario: "Hot namespace saturates shard: query latency spikes for all tenants on shard",
          detection: "p99 latency > 200ms on shard-42; QPS dashboard shows one namespace at 10× normal",
          mitigation:
            "Rate-limit hot namespace; migrate to dedicated shard; scale read replicas; alert tenant on quota exceeded",
        },
        {
          scenario: "HNSW index segment corruption after node OOM",
          detection: "Query errors on shard; replica promotion fails; checksum mismatch on segment file",
          mitigation:
            "Promote healthy replica; rebuild corrupted segment from WAL; increase shard memory; review efConstruction settings",
        },
        {
          scenario: "Filtered query returns zero results for valid data",
          detection: "Zero-result rate spike for namespace, causing RAG answer faithfulness to drop",
          mitigation:
            "Check metadata index consistency; verify pre-filter field types; re-index affected namespace; fall back to relaxed filter",
        },
      ],
      costDrivers: [
        "RAM for HNSW index (~9 TB across 100 shards at 10B vectors, representing dominant cost)",
        "Kafka ingest pipeline storage and compute",
        "Cross-region replication bandwidth",
        "Enterprise dedicated shard hardware",
      ],
      multiRegion:
        "Namespace-level region pinning for data residency. Primary region handles writes; async replication to read replicas in other regions. Query routed to nearest replica. Ingest always goes to primary region for consistency.",
    },
  } as any,
  title: "Design a Vector Database (Semantic Search Infrastructure)",
  order: 113,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are designing the application layer such as a <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> or the vector infrastructure beneath it. Clarify ANN versus hybrid search, namespace isolation, and recall@K targets before discussing HNSW tuning.</p>
          <ul>
          <li>
            <strong>Vector upsert</strong>: Insert or update dense vectors (and optional sparse vectors) with
            metadata, keyed by unique ID within a namespace
          </li>
          <li>
            <strong>Approximate nearest neighbor query</strong>: Given a query vector, return Top-K most similar
            vectors using HNSW index
          </li>
          <li>
            <strong>Metadata filtering</strong>: Pre-filter vectors by metadata fields (tenant, category,
            document_id) before ANN search
          </li>
          <li>
            <strong>Hybrid search</strong>: Combine dense vector similarity with sparse keyword matching (BM25)
            via score fusion
          </li>
          <li>
            <strong>Namespace management</strong>: Create/delete isolated namespaces with per-tenant index
            configuration (dimension, metric, replica count)
          </li>
          <li>
            <strong>Vector delete</strong>: Remove vectors by ID or metadata filter (e.g., delete all chunks
            for document_id)
          </li>
          <li>
            <strong>Batch operations</strong>: Bulk upsert and delete for high-throughput ingestion pipelines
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
          <p>Your interviewer will stress-test p99 query latency under 50ms and recall@10 above 98%. They will also probe pre-filtering versus post-filtering, because post-filtering after ANN can return zero results for valid queries when the global top-K belongs to another tenant.</p>
          <ul>
          <li>
            <strong>Low query latency</strong>: p99 &lt; 50ms for ANN search (excluding client network)
          </li>
          <li>
            <strong>High ingest throughput</strong>: 50K vectors/sec peak via async pipeline
          </li>
          <li>
            <strong>Multi-tenant isolation</strong>: Namespace-level data separation with zero cross-tenant leakage
          </li>
          <li>
            <strong>Scalability</strong>: 10B vectors horizontally sharded across 100+ nodes
          </li>
          <li>
            <strong>High recall</strong>: ANN recall@10 &gt; 98% compared to brute-force exact search
          </li>
          <li>
            <strong>Durability</strong>: Vectors persisted to disk with replication; recoverable from WAL on
            node failure
          </li>
          <li>
            <strong>Eventual consistency</strong>: Upserted vectors searchable within 5 seconds (p99)
          </li>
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
          <p>HNSW indexes live in RAM, so shard count and vectors per shard drive your biggest cost line. Ingest QPS determines whether synchronous upsert is viable or if a Kafka async pipeline is required.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            100 shards × ~100M vectors each. Each shard needs ~90 GB RAM for HNSW index + metadata index.
            Query: 20K QPS ÷ 100 shards = 200 QPS/shard, well within HNSW capacity (~1K QPS/shard on modern
            hardware). Ingest: 50K upserts/sec via Kafka with 50 Index Builder consumer groups batching at 100ms
            windows.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            Walk your interviewer through scope first: this is <strong>infrastructure</strong>, not the application layer. The <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> and <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">Recommendation System</Link> are consumers that invoke upsert and query APIs, while this system owns storage, HNSW indexing, and filtered ANN search.
          </p>
          <p>
            Writes and reads have different shapes. Ingest at 50K vectors/sec flows through an async Kafka pipeline into per-shard HNSW segments; queries at 20K QPS hit a shard router that applies metadata pre-filters before graph traversal. Embedding generation and LLM orchestration stay upstream.
          </p>
          <p>
            Multi-tenancy is namespace-scoped: every upsert and query carries a <code>namespace_id</code>. Large enterprise tenants may get dedicated shards; small tenants share pools with per-namespace quotas to prevent noisy neighbors.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Clarify immediately: &quot;I am designing vector database infrastructure rather than the RAG pipeline.&quot; If the interviewer mentions SKUs or acronyms, pivot to hybrid search because dense ANN alone will miss exact keyword matches.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Next we walk through each box. HNSW and pre-filtering are the two topics interviewers spend the most time on: have tuning knobs and the post-filter failure mode ready.</p>
          <section>
            <h3>1. HNSW Index ⭐</h3>
            <p>HNSW is the industry default for billion-scale ANN, using multi-layer graphs and greedy walks where efSearch serves as the primary runtime recall knob.</p>
            <AsciiDiagram diagram={hnswIndexAscii} />
            <p>
              HNSW (Hierarchical Navigable Small World) is the industry-standard ANN algorithm used by FAISS,
              Pinecone, Milvus, and Qdrant. It builds a multi-layer graph where upper layers enable coarse
              navigation and Layer 0 provides fine-grained nearest-neighbor search, delivering sub-millisecond query times
              over millions of vectors per shard.
            </p>
          </section>

          <section>
            <h3>2. Filtered ANN (Pre-filtering)</h3>
            <p>Pre-filtering restricts HNSW traversal to authorized vectors, which is critical for access control enforcement in the <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> and category-scoped queries.</p>
            <AsciiDiagram diagram={filteredAnnAscii} />
            <p>
              Metadata fields are indexed in an inverted index. The query planner evaluates metadata filters first to construct a candidate set, and subsequently restricts HNSW graph traversal strictly within those candidates.
            </p>
          </section>

          <section>
            <h3>3. Hybrid Search Pipeline</h3>
            <p>Hybrid search runs dense and sparse recall in parallel and fuses candidates with Reciprocal Rank Fusion, which is essential when queries contain part numbers, SKUs, or legal citations.</p>
            <CodeBlock language="text" code={hybridSearchPipeline} />
          </section>

          <section>
            <h3>4. Async Ingest Pipeline</h3>
            <p>High-throughput writes cannot be synchronous, so Kafka buffering and batch index updates mirror the write pattern found in <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Live Likes Reactions</Link>.</p>
            <p>
              High-throughput writes (50K vectors/sec) enqueue to Kafka before being batch-applied to HNSW segments by Index Builder workers. Large backfills return 202 Accepted with a job ID for status polling.
            </p>
            <CodeBlock
              language="text"
              code={`Ingest flow:
  1. POST /vectors/upsert → validate dimension, namespace quota
  2. Publish to Kafka: vector-upsert (partition by namespace_id)
  3. Index Builder consumer: batch 100ms window → apply to HNSW segment
  4. Flush segment to disk → replicate to followers
  5. Update metadata index (inverted index for filters)
  6. Vector searchable within ~5s (eventual consistency)`}
            />
          </section>

          <section>
            <h3>5. Multi-Tenant Namespace Isolation</h3>
            <p>API keys map to namespaces and namespaces map to shards, ensuring tenant isolation is enforced at every layer of the architecture.</p>
            <CodeBlock language="text" code={namespaceIsolation} />
          </section>

          <section>
            <h3>6. Shard Router and Replication</h3>
            <p>Consistent hashing on namespace IDs routes queries and upserts, while high-volume enterprise tenants bypass shared pools through dedicated shard assignments.</p>
            <ul>
              <li>
                Consistent hash: <code>shard_id = hash(namespace_id) % num_shards</code>
              </li>
              <li>
                Each shard contains 1 leader for writes and 2 read replicas, with the query router routing queries to the nearest replica.
              </li>
              <li>
                Large tenants exceeding 10M vectors receive dedicated shard assignments to prevent noisy neighbor degradation.
              </li>
              <li>
                Write-ahead logs per shard support crash recovery, paired with periodic HNSW segment snapshots to cloud object storage.
              </li>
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
          <p>Every API call is namespace-scoped, meaning upsert and query operations both require <code>namespace_id</code> in the path. Dimension count locks at namespace creation, allowing the system to reject mismatched vectors with a 400 status before they corrupt the index.</p>
          <section>
            <h3>Upsert Vectors</h3>
            <CodeBlock language="http" code={upsertApiExample} />
          </section>
          <section>
            <h3>Query (Filtered ANN)</h3>
            <CodeBlock language="http" code={queryApiExample} />
          </section>
          <section>
            <h3>Hybrid Query</h3>
            <CodeBlock
              language="http"
              code={`POST /v1/namespaces/{namespace_id}/query/hybrid

{
  "vector": [0.021, -0.048, ...],
  "sparse_vector": {"indices": [41, 992], "values": [0.8, 0.4]},
  "query_text": "PTO rollover policy",          // for BM25 leg
  "top_k": 10,
  "filter": {"category": {"$eq": "HR"}},
  "alpha": 0.7                                  // 0.7 dense + 0.3 sparse weight
}`}
            />
          </section>
          <section>
            <h3>Delete Vectors by Filter</h3>
            <CodeBlock
              language="http"
              code={`POST /v1/namespaces/{namespace_id}/vectors/delete
{
  "filter": {"document_id": {"$eq": "doc_8899"}}
}

Response: 202 Accepted
{"deleted_count": 42, "job_id": "del_job_5678"}`}
            />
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
            <h3>Vector Record (per shard)</h3>
            <CodeBlock language="json" code={vectorRecordSchema} />
          </section>
          <section>
            <h3>Namespace Configuration</h3>
            <CodeBlock
              language="sql"
              code={`CREATE TABLE namespaces (
    namespace_id    VARCHAR(64) PRIMARY KEY,
    api_key_hash    VARCHAR(128) NOT NULL,
    dimension       INT NOT NULL,              -- locked at creation (e.g., 1536)
    metric          VARCHAR(16) DEFAULT 'cosine',  -- cosine, dotproduct, euclidean
    shard_id        INT NOT NULL,
    max_vectors     BIGINT DEFAULT 10000000,
    max_qps         INT DEFAULT 1000,
    replica_count   INT DEFAULT 2,
    created_at      TIMESTAMP NOT NULL
);`}
            />
          </section>
          <section>
            <h3>Metadata Inverted Index (per shard)</h3>
            <CodeBlock
              language="text"
              code={`Field index for pre-filtering:
  category:legal     → [chunk_001, chunk_042, chunk_998, ...]
  document_id:doc_8899 → [chunk_001, chunk_002, ..., chunk_020]
  namespace_id:org_123 → [all vectors in namespace]

Query: filter(category=legal) AND filter(document_id IN [...])
  → intersect posting lists → candidate set → HNSW search within candidates`}
            />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock
              language="text"
              code={`Topic: vector-upsert
  Partitions: 64 (partition by namespace_id)
  Producers: Ingest Coordinator
  Consumers: Index Builder workers (one consumer group per shard)

Topic: vector-delete
  Partitions: 32
  Consumers: Index Builder (remove from HNSW + metadata index)

Topic: index-segment-snapshot
  Producers: Index Builder (periodic HNSW segment flush)
  Consumers: S3 archival, cross-region replication`}
            />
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
          <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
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
            <h3>Relationship to Document QA Platform (RAG)</h3>
            <p>
              The{" "}
              <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">
                Document QA Platform (RAG)
              </Link>{" "}
              is the application layer that performs document parsing, chunking, embedding generation, re-ranking, LLM prompt construction, and citation. The vector database is the retrieval infrastructure called via upsert and query APIs. The RAG application decides chunk sizing, overlap boundaries, and access control metadata, while the vector database stores embeddings and executes filtered ANN search.
            </p>
          </section>
          <section>
            <h3>Relationship to Recommendation System</h3>
            <p>
              A{" "}
              <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">
                Recommendation System
              </Link>{" "}
              uses the same ANN infrastructure for candidate generation, querying an item index with user embeddings to retrieve top candidates in approximately 30ms. The vector database serves as shared infrastructure, while different use cases configure isolated namespaces with domain-specific metadata schemas.
            </p>
          </section>
          <section>
            <h3>Relationship to Core Concepts and High-Write Ingestion</h3>
            <p>
              The{" "}
              <Link prefetch={false} href="/system-design/core-concepts/35-vector-embeddings-and-ann-search" className="content-internal-link">
                Vector Embeddings and ANN Search
              </Link>{" "}
              concept details HNSW graph mathematics, IVF clustering, and hybrid retrieval formulas. For ingest throughput, the Kafka batch-buffering pattern parallels{" "}
              <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">
                Live Likes Reactions
              </Link>, where high-velocity incoming writes are buffered asynchronously and aggregated before durable persistence.
            </p>
          </section>
          <section>
            <h3>Index Rebuild and Migration</h3>
            <p>
              Changing HNSW parameters (such as M and efConstruction) or embedding dimensions requires a full index rebuild.
              The migration strategy involves creating a new index version, dual-writing upserts to both old and new indexes, backfilling from the WAL, validating recall@10 on sample queries, cutting over the query router, and finally decommissioning the old index.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Clarify: infrastructure vs application layer (5 min)</li>
                <li>HNSW for ANN graph indexing (6 min)</li>
                <li>Pre-filtering for multi-tenant isolation (5 min)</li>
                <li>Hybrid search: dense ANN plus sparse BM25 via RRF (5 min)</li>
                <li>Ingest at 50K/sec: Kafka async pipeline with batching (4 min)</li>
              </ul>
            </li>
              <li>
                Clarify scope: this is infrastructure (Pinecone or Milvus style) rather than the RAG application or recommendation service.
              </li>
              <li>
                Explain HNSW for ANN, detailing graph layers, greedy nearest-neighbor walking, and runtime tuning knobs like efSearch.
              </li>
              <li>
                Detail pre-filtering rather than post-filtering for multi-tenant isolation and metadata constraints.
              </li>
              <li>
                Walk through hybrid search combining dense ANN and sparse BM25 merged with Reciprocal Rank Fusion for keyword-heavy queries.
              </li>
              <li>
                Explain the 50K per second ingest pipeline with Kafka async buffering and batch index updates.
              </li>
              <li>
                Describe sharding using consistent hashing on namespace ID, along with dedicated shards for large enterprise tenants.
              </li>
              <li>
                Cross-link the Document QA Platform for RAG retrieval, Recommendation Systems for candidate generation, and Live Likes Reactions for high-throughput write buffering.
              </li>
              <li>
                Highlight common pitfalls like attempting brute-force exact search at 10B scale, or post-filtering that returns zero results for valid queries.
              </li>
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
            <h3>HNSW vs IVF vs Flat (Exact) Index</h3>
            <p>
              Flat brute-force search guarantees 100% recall with O(n) complexity, which is impossible at 10B vectors. Inverted File Index (IVF) clusters vectors and searches nearest centroids, offering faster builds and lower memory usage but reduced recall at scale. HNSW (⭐) provides the best recall and latency trade-off for high-dimensional vectors despite a higher memory footprint (~1.5× raw vector size), making it the industry standard for production vector databases.
            </p>
          </section>
          <section>
            <h3>Pre-filtering vs Post-filtering</h3>
            <p>
              Post-filtering is simpler to implement but fails when global top-K vectors belong to another tenant or category, which is common in multi-tenant environments. Pre-filtering (⭐) restricts the search space before graph traversal. Although slightly slower when filters are broad, it guarantees results belong strictly to the authorized tenant set. Always enforce pre-filtering for multi-tenant access control and tenant isolation.
            </p>
          </section>
          <section>
            <h3>Sync vs Async Ingest</h3>
            <p>
              Synchronous upserts ensure immediate searchability but cap throughput at approximately 1K vectors/sec per shard due to expensive graph insertion. Asynchronous ingest (⭐) returns HTTP 202 Accepted and makes vectors searchable within 5 seconds, enabling 50K vectors/sec via Kafka batching. Most managed vector databases use async ingest for bulk operations and sync ingest only for small interactive updates under 100 vectors.
            </p>
          </section>
          <section>
            <h3>Shared Shards vs Dedicated Shards</h3>
            <p>
              Shared shards are cost-efficient for smaller tenants with under 1M vectors, but carry noisy-neighbor risks when a hot tenant monopolizes shard compute. Dedicated shards guarantee predictable enterprise SLAs at roughly 3× the cost. A tiered strategy (⭐) provides shared tenancy by default and auto-promotes tenants to dedicated shards when vector count exceeds 10M or query traffic surpasses allocated quotas.
            </p>
          </section>
          <section>
            <h3>Cosine Similarity vs Dot Product vs Euclidean</h3>
            <p>
              Cosine similarity (⭐) measures the angle between vectors and is invariant to magnitude, making it optimal for text embeddings where document length varies. Dot product is equivalent to cosine for normalized vectors and is slightly faster by omitting the normalization step. Euclidean distance (L2) measures absolute distance, which is better suited for image and face embeddings where vector magnitude carries semantic meaning. The distance metric is locked at namespace creation and cannot be mixed within an index.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
