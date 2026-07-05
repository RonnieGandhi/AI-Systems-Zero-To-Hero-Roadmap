import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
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
  { concern: "Hot namespace overloads single shard", solution: "Monitor per-shard QPS. Re-shard large namespaces across multiple shards. Rate-limit ingest per tenant" },
  { concern: "Index stale after vector upsert", solution: "Eventually consistent ingest via Kafka. Query router checks vector version; stale reads return metadata flag. Strong consistency option: wait for index ack" },
  { concern: "Filtered ANN returns zero results", solution: "Pre-filtering (not post-filtering). If filter too restrictive, fall back to relaxed filter with warning. Monitor zero-result rate per namespace" },
  { concern: "HNSW index corruption on node crash", solution: "Replicate index segments to 3 nodes. WAL for upsert log. Rebuild index from WAL on recovery. Periodic snapshot to S3" },
  { concern: "Embedding dimension mismatch", solution: "Namespace-level index config locks dimension at creation. Reject upserts with wrong dimension (400 Bad Request)" },
  { concern: "Cross-tenant data leak", solution: "namespace_id mandatory on every upsert and query. Shard router validates API key → namespace mapping. Integration tests for tenant isolation" },
];

const hybridSearchPipeline = `Hybrid Search Pipeline (used by #111 RAG and #48 RecSys):

Stage 1 — Parallel recall:
  Dense ANN (HNSW):     query_vector → Top-100 candidates    ~15ms
  Sparse BM25:          query_text  → Top-100 candidates    ~20ms

Stage 2 — Fusion:
  Reciprocal Rank Fusion (RRF):
    score(d) = Σ 1/(k + rank_i(d))   where k=60, rank_i from each retriever
  Output: Top-50 unified candidates                              ~2ms

Stage 3 — Optional re-rank (downstream in #111):
  Cross-encoder: 50 → Top-10                                    ~150ms

When to use hybrid vs dense-only:
  - SKU, serial number, legal citation → hybrid mandatory
  - Semantic Q&A, recommendation similarity → dense often sufficient
  - #48 RecSys candidate generation → dense ANN on item embeddings`;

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

  #35 Live Likes (#35 problem) uses a similar high-write Kafka buffer pattern; embedding math in concept #35
    uses same Kafka → batch → index pattern as reaction aggregation`;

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
        "Staff: 10B vectors, 50K ingest QPS, HNSW tuning (ef/M), cross-link #111 RAG retrieval layer and #48 RecSys ANN candidate generation.",
    },
    preamble: {
      prompt:
        "Design a managed vector database (Pinecone/Milvus-style) for 10B vectors, 100K tenant namespaces, 50K peak ingest QPS, 20K query QPS. Support HNSW approximate nearest neighbor search, metadata filtering, hybrid dense+sparse search, and multi-tenant isolation.",
      clarifyingQuestions: [
        {
          question: "Is this a standalone product or the retrieval layer for #111 RAG?",
          why: "#111 RAG is the application (chunk → embed → retrieve → LLM). This is the infrastructure layer — a managed vector DB that #111, #48 RecSys, and others consume via API.",
        },
        {
          question: "What vector dimensions and distance metrics?",
          why: "1536-dim (OpenAI embeddings) with cosine similarity is the default. Dimension locks at namespace creation — can't mix 768 and 1536 in same index.",
        },
        {
          question: "Exact or approximate nearest neighbor?",
          why: "Exact (brute force) is O(n) — impossible at 10B vectors. ANN via HNSW trades ~1-2% recall for 1000× speedup. Interviewers probe ef/M tuning.",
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
        "LLM generation (#111 RAG orchestration layer)",
        "Full-text search engine (Elasticsearch) — integrate for sparse leg of hybrid",
        "Reranking models (downstream in #111)",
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
          "HNSW builds a multi-layer navigable small-world graph. Layer 0 is dense (all vectors); upper layers are sparse skip-list-like structures. Query: enter at top layer, greedy nearest-neighbor walk, descend layer by layer. Tuning: M (max edges per node, default 16) — higher M = better recall, more memory. efConstruction (build-time search width) — higher = better index quality, slower build. efSearch (query-time search width) — higher = better recall, slower query. At 10B vectors, index build is offline/batch; tuning efSearch is the runtime knob.",
        level: "senior",
      },
      {
        question: "Pre-filtering vs post-filtering — why does it matter?",
        answer:
          "Post-filter: ANN returns top-100 globally, then discard vectors failing metadata filter. If top-100 are all from wrong tenant/category, you get 0 results despite relevant vectors existing. Pre-filter (⭐): apply metadata filter BEFORE graph traversal, restricting search to authorized subset. Pinecone/Milvus implement inverted index on metadata fields combined with HNSW. Always pre-filter for multi-tenant (#111 ACL) and category filters. Monitor zero-result rate.",
        level: "senior",
      },
      {
        question: "How does this relate to #111 Document Q&A (RAG)?",
        answer:
          "#111 is the application: parse PDF → chunk → embed → store in vector DB → query → re-rank → LLM. #113 is the vector DB that #111 calls. #111 owns chunking strategy, ACL metadata, re-ranking, and prompt building. #113 owns HNSW index, sharding, filtered ANN, hybrid search API, and namespace isolation. Separation: #111 = retrieval orchestration; #113 = vector storage and search infrastructure.",
        level: "senior",
      },
      {
        question: "Design the ingest pipeline for 50K vectors/sec.",
        answer:
          "Upsert API accepts batch (up to 1000 vectors). Ingest Coordinator validates dimension + namespace quota, publishes to Kafka topic vector-upsert partitioned by namespace_id. Index Builder consumers batch upserts (100ms window or 10K vectors), apply to in-memory HNSW segment, flush segment to disk, replicate to followers. Pattern mirrors #35 Live Likes: high write throughput via async Kafka buffering, batch aggregation before durable write. Backpressure: 429 when namespace exceeds upsert QPS quota. Large backfill: async 202 + job_id polling.",
        level: "staff",
      },
      {
        question: "How does #48 Recommendation System use vector search?",
        answer:
          "#48 two-tower model produces user_embedding and item_embeddings offline. At query time: user_embedding → ANN search over item index → top-3000 candidates in ~30ms. Same HNSW infrastructure (#113), different namespace (items vs documents). #48 adds ranking stage (DNN) after ANN recall. Vector DB is shared infrastructure; namespaces and metadata schemas differ per use case.",
        level: "staff",
      },
      {
        question: "How do you shard 10B vectors across a cluster?",
        answer:
          "Consistent hash on namespace_id → shard_id (100 shards, ~100M vectors each). Large enterprise tenants get dedicated shards. Each shard: primary + 2 replicas for read scaling and failover. Query router: hash(namespace_id) → route to shard leader. Cross-shard query (search all namespaces): scatter-gather — only for admin/analytics, not tenant queries. Re-sharding: dual-write to old + new shard, backfill, cutover — similar to Cassandra.",
        level: "staff",
      },
      {
        question: "Hybrid search — when and how?",
        answer:
          "Dense ANN alone fails on exact keywords (SKUs, acronyms, names). Hybrid: parallel dense ANN + sparse BM25, merge with Reciprocal Rank Fusion (RRF). Sparse vectors stored alongside dense in same record (Pinecone hybrid). Alternative: external Elasticsearch for sparse leg, merge in query coordinator. #111 RAG uses hybrid for enterprise docs with part numbers. #48 RecSys typically dense-only for item similarity. Hybrid adds ~20ms latency but dramatically improves recall on keyword-heavy queries.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1 — Single-node FAISS/HNSW",
        description:
          "Single server with in-memory HNSW index. Sync upsert API. Single namespace. Suitable for < 10M vectors, prototype RAG (#111 Phase 1).",
        components: ["FAISS/HNSW lib", "REST API", "Local disk persistence"],
        trigger: "Multi-tenant demand, > 100M vectors, ingest exceeds single-node write throughput",
      },
      {
        phase: "Phase 2 — Sharded cluster with async ingest",
        description:
          "Kafka ingest pipeline, consistent-hash sharding, namespace isolation, metadata pre-filtering. Replicated shards for HA.",
        components: ["Kafka ingest", "Shard router", "HNSW per shard", "Metadata index", "Replication"],
        trigger: "10B vectors, hybrid search requirement, 50K ingest QPS",
      },
      {
        phase: "Phase 3 — Managed multi-tenant platform",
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
          rationale: "#111 RAG budget: 50ms ANN + 200ms re-rank + 800ms LLM TTFT",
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
          rationale: "Cross-tenant data leak is catastrophic — zero tolerance",
        },
      ],
      incidents: [
        {
          scenario: "Hot namespace saturates shard — query latency spikes for all tenants on shard",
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
          detection: "Zero-result rate spike for namespace; #111 RAG faithfulness drops",
          mitigation:
            "Check metadata index consistency; verify pre-filter field types; re-index affected namespace; fall back to relaxed filter",
        },
      ],
      costDrivers: [
        "RAM for HNSW index (~9 TB across 100 shards at 10B vectors — dominant cost)",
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
          <p>Start by asking your interviewer whether you are designing the RAG application (#111) or the vector infrastructure beneath it. Clarify ANN vs hybrid search, namespace isolation, and recall@K targets before discussing HNSW tuning.</p>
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
          <p>Your interviewer will stress-test p99 query latency under 50ms and recall@10 above 98%. They will also probe pre-filtering vs post-filtering — post-filter after ANN can return zero results for valid queries when the global top-K belongs to another tenant.</p>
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
          <p>HNSW indexes live in RAM — shard count and vectors per shard drive your biggest cost line. Ingest QPS tells you whether sync upsert is viable or you need a Kafka async pipeline.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            100 shards × ~100M vectors each. Each shard needs ~90 GB RAM for HNSW index + metadata index.
            Query: 20K QPS ÷ 100 shards = 200 QPS/shard — well within HNSW capacity (~1K QPS/shard on modern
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
            Walk your interviewer through scope first: this is <strong>infrastructure</strong>, not the RAG app. <strong>#111 Document Q&amp;A</strong> and <strong>#48 Recommendation System</strong> are consumers — they call upsert and query APIs; this system owns storage, HNSW indexing, and filtered ANN.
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
            <p className="text-sm mt-1">Clarify immediately: &quot;I am designing Pinecone/Milvus infrastructure, not the RAG pipeline.&quot; If they mention SKUs or acronyms, pivot to hybrid search — dense ANN alone will miss exact keyword matches.</p>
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
          <p>Next we walk through each box. HNSW and pre-filtering are the two topics interviewers spend the most time on — have tuning knobs and the post-filter failure mode ready.</p>
          <section>
            <p>HNSW is the industry default for billion-scale ANN — explain layers, greedy walk, and efSearch as your runtime recall knob.</p>
            <h3>1. HNSW Index ⭐</h3>
            <AsciiDiagram diagram={hnswIndexAscii} />
            <p>
              HNSW (Hierarchical Navigable Small World) is the industry-standard ANN algorithm used by FAISS,
              Pinecone, Milvus, and Qdrant. It builds a multi-layer graph where upper layers enable coarse
              navigation and Layer 0 provides fine-grained nearest-neighbor search. Sub-millisecond query times
              over millions of vectors per shard.
            </p>
          </section>

          <section>
            <p>Pre-filtering restricts HNSW traversal to authorized vectors — critical for #111 ACL enforcement and category-scoped queries.</p>
            <h3>2. Filtered ANN (Pre-filtering)</h3>
            <AsciiDiagram diagram={filteredAnnAscii} />
            <p>
              Critical for multi-tenant isolation and ACL enforcement in #111 RAG. Metadata fields indexed in
              an inverted index (like Elasticsearch field index). Query planner applies filter first, then
              restricts HNSW traversal to the filtered candidate set.
            </p>
          </section>

          <section>
            <p>Hybrid search runs dense and sparse recall in parallel, then fuses with RRF — mandatory when queries contain part numbers, SKUs, or legal citations.</p>
            <h3>3. Hybrid Search Pipeline</h3>
            <CodeBlock language="text" code={hybridSearchPipeline} />
          </section>

          <section>
            <p>High-throughput writes cannot be synchronous — Kafka buffering and batch index updates mirror the #35 Live Likes write pattern.</p>
            <h3>4. Async Ingest Pipeline</h3>
            <p>
              High-throughput writes (50K vectors/sec) cannot be synchronous. Upsert API validates and enqueues
              to Kafka. Index Builder consumers batch-apply to HNSW segments. Same architectural pattern as{" "}
              <strong>#35 Live Likes</strong>: Kafka buffer → batch aggregation → durable write. Large backfills
              return 202 Accepted with job_id for polling.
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
            <p>API keys map to namespaces; namespaces map to shards — isolation is enforced at every layer, not just the API gateway.</p>
            <h3>5. Multi-Tenant Namespace Isolation</h3>
            <CodeBlock language="text" code={namespaceIsolation} />
          </section>

          <section>
            <p>Consistent hash on namespace_id routes queries and upserts; large tenants bypass the shared pool with dedicated shard assignment.</p>
            <h3>6. Shard Router & Replication</h3>
            <ul>
              <li>
                Consistent hash: <code>shard_id = hash(namespace_id) % num_shards</code>
              </li>
              <li>
                Each shard: 1 leader (writes) + 2 read replicas. Query router sends reads to nearest replica.
              </li>
              <li>
                Large tenants (&gt; 10M vectors): dedicated shard assignment, bypassing shared pool
              </li>
              <li>
                WAL per shard for crash recovery; periodic HNSW segment snapshots to object storage (S3)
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
          <p>Every API call is namespace-scoped — upsert and query both require <code>namespace_id</code> in the path. Dimension locks at namespace creation; reject mismatched vectors with 400 before they corrupt the index.</p>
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
            <h3>Relationship to #111 RAG</h3>
            <p>
              <strong>#111</strong> is the application: document parsing, chunking, embedding, re-ranking, LLM
              prompt building, and citation. <strong>#113</strong> is the retrieval infrastructure #111 calls
              via upsert/query API. #111 decides chunk size, overlap, and ACL metadata; #113 stores vectors and
              executes filtered ANN. In an interview, #111 = &quot;design RAG&quot;; #113 = &quot;design the
              vector DB that RAG depends on.&quot;
            </p>
          </section>
          <section>
            <h3>Relationship to #48 Recommendation System</h3>
            <p>
              #48 uses the same ANN infrastructure for candidate generation: user_embedding → query item index
              → top-3000 candidates. Different namespace and metadata schema (item_id, category, price vs
              document_id, page_number, access_level). Vector DB is shared platform; use cases configure their
              own namespaces.
            </p>
          </section>
          <section>
            <h3>Relationship to concept #35 (Vector Embeddings) and #35 Live Likes (write pattern)</h3>
            <p>
              Concept <strong>#35 Vector Embeddings</strong> covers HNSW/IVF and hybrid retrieval — this problem is the
              managed infrastructure that hosts those indexes at scale. For ingest throughput, the Kafka batch-write
              pattern parallels <strong>problem #35 Live Likes</strong>: buffer writes, aggregate, then durable persist.
              Write-heavy ingest is distinct from read-heavy ANN query (HNSW graph traversal).
            </p>
          </section>
          <section>
            <h3>Index Rebuild & Migration</h3>
            <p>
              Changing HNSW parameters (M, efConstruction) or embedding dimensions requires full index rebuild.
              Strategy: create new index version, dual-write upserts to old + new, backfill from WAL, validate
              recall@10 on sample queries, cutover query router, decommission old index.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Clarify: this is infrastructure (Pinecone/Milvus), not… (5 min)</li>
                <li>HNSW for ANN (6 min)</li>
                <li>Pre-filtering (not post-filtering) for multi-tenant… (5 min)</li>
                <li>Hybrid search: dense ANN + sparse BM25, merge with RRF (5 min)</li>
                <li>Ingest at 50K/sec: Kafka async pipeline, batch index… (4 min)</li>
              </ul>
            </li>
              <li>
                Clarify: this is infrastructure (Pinecone/Milvus), not the RAG app (#111) or recommender (#48).
              </li>
              <li>
                HNSW for ANN — explain layers, greedy walk, tuning knobs (M, efConstruction, efSearch).
              </li>
              <li>
                Pre-filtering (not post-filtering) for multi-tenant isolation and metadata constraints.
              </li>
              <li>
                Hybrid search: dense ANN + sparse BM25, merge with RRF — mandatory for keyword-heavy queries.
              </li>
              <li>
                Ingest at 50K/sec: Kafka async pipeline, batch index updates (#35 write pattern).
              </li>
              <li>
                Sharding: consistent hash on namespace_id, dedicated shards for large tenants.
              </li>
              <li>
                Cross-link #111 (RAG retrieval layer), #48 (ANN candidate generation), #35 (high-write ingest).
              </li>
              <li>
                Common pitfall: brute-force exact search at 10B scale, or post-filtering that returns zero
                results for valid queries.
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
              Flat (brute force): 100% recall, O(n) — impossible at 10B vectors. IVF (Inverted File Index):
              clusters vectors, searches nearest clusters — faster build, lower memory, but lower recall at
              scale. HNSW (⭐): best recall/latency trade-off for high-dimensional vectors. Higher memory
              footprint (~1.5× raw vector size). Industry default for production vector DBs.
            </p>
          </section>
          <section>
            <h3>Pre-filtering vs Post-filtering</h3>
            <p>
              Post-filtering is simpler to implement but fails when the global top-K vectors don&apos;t match
              the filter — common in multi-tenant systems where one tenant&apos;s vectors dominate the index.
              Pre-filtering (⭐) restricts the search space before graph traversal. Slightly slower when filter
              is very broad, but guarantees results are from the authorized set. Always pre-filter for #111 ACL.
            </p>
          </section>
          <section>
            <h3>Sync vs Async Ingest</h3>
            <p>
              Sync upsert (write → immediately searchable): simpler API contract, but caps throughput at ~1K
              vectors/sec per shard (HNSW insert is expensive). Async ingest (⭐): API returns 202, vector
              searchable within 5s. Enables 50K/sec via Kafka batching. Most managed vector DBs use async for
              bulk and sync for small batches (&lt; 100 vectors).
            </p>
          </section>
          <section>
            <h3>Shared Shards vs Dedicated Shards</h3>
            <p>
              Shared: cost-efficient, good for small tenants (&lt; 1M vectors). Risk: noisy neighbor (hot
              namespace degrades co-located tenants). Dedicated: enterprise SLA, predictable performance, 3×
              cost. Tiered approach (⭐): shared by default, auto-promote to dedicated when namespace exceeds
              10M vectors or QPS quota.
            </p>
          </section>
          <section>
            <h3>Cosine Similarity vs Dot Product vs Euclidean</h3>
            <p>
              Cosine (⭐): measures angle between vectors, invariant to magnitude — best for text embeddings
              where document length varies. Dot product: equivalent to cosine for normalized vectors, slightly
              faster (no normalization step). Euclidean (L2): measures absolute distance — better for
              image/face embeddings where magnitude matters. Lock metric at namespace creation; cannot mix.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
