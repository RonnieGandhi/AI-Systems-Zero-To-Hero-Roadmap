import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula } from "@/content/components";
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
  { metric: "Raw dense vector storage", calculation: "10B x 1536 x 4B", value: "61.44 TB" },
  { metric: "HNSW index RAM per primary shard", calculation: "100M vectors x 1536 x 4B x 1.5 memory multiplier", value: "~921.6 GB/shard" },
  { metric: "HNSW RAM across 100 primary shards", calculation: "100 x ~921.6 GB", value: "~92.16 TB (excluding metadata)" },
  { metric: "Three-copy HNSW resident memory", calculation: "~92.16 TB x 3", value: "~276.48 TB (before metadata)" },
  { metric: "Ingest throughput", calculation: "50K x 1536 x 4B", value: "~300 MB/sec raw vectors" },
  { metric: "Query latency target", calculation: "Given (p99)", value: "< 50ms (ANN only)" },
];

const ftRows = [
  { concern: "Hot namespace overloads single shard", solution: "Monitor per shard QPS and tenant skew. Split large namespaces across multiple shard partitions, preserve per vector ordering with version checks, and rate-limit ingest per tenant." },
  { concern: "Index stale after vector upsert", solution: "Use versioned asynchronous ingest via Kafka. Query responses expose index visibility metadata, while a version bound read your writes option waits until a requested minimum version is indexed." },
  { concern: "Filtered ANN returns zero results", solution: "Enforce namespace authorization before ANN traversal and use metadata pre filtering. Never relax tenant or security filters. For non-security filters, a controlled fallback may widen the search and report the fallback to the caller." },
  { concern: "HNSW index corruption on node crash", solution: "Replicate index segments to 3 nodes. Maintain a WAL for ordered upserts and tombstones, rebuild the index from WAL on recovery, and periodically snapshot segments to S3." },
  { concern: "Embedding dimension mismatch", solution: "Namespace level index configuration locks dimensions at creation time, rejecting upserts with incorrect dimensions using 400 Bad Request." },
  { concern: "Cross tenant data leak", solution: "Enforce mandatory namespace_id on every upsert and query. The shard router validates API key to namespace mappings before routing, with integration tests for tenant isolation." },
  { concern: "Delete followed by stale upsert resurrects a vector", solution: "Use monotonic per vector versions and durable tombstones. Reject any stale upsert or delete whose version is older than the latest recorded version." },
  { concern: "Read replica serves stale data after a successful write", solution: "Return an index version or visibility token and allow queries to request a minimum indexed version. Route version bound reads to a replica confirmed to have reached that version, or wait within a bounded timeout and return an explicit visibility timeout." },
];

const upsertApiExample = `POST /v1/namespaces/{namespace_id}/vectors/upsert
Authorization: Bearer <api_key>
Idempotency-Key: <request_id>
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
  "status": "completed",
  "upserted_count": 1,
  "namespace_id": "org_123",
  "index_version": 3
}

For 202 Accepted, return:
{
  "status": "accepted",
  "job_id": "upsert_job_5678",
  "namespace_id": "org_123"
}`;

const queryApiExample = `POST /v1/namespaces/{namespace_id}/query
Authorization: Bearer <api_key>

{
  "vector": [0.021, -0.048, ...],
  "top_k": 10,
  "consistency": "version_bound",
  "min_indexed_version": 3,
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
  "namespace_id": "org_123",
  "index_version": 3
}`;

const vectorRecordSchema = `// Vector record and tombstone state stored per shard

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
  "version": 3,                         // monotonic per vector
  "state": "ACTIVE",                    // ACTIVE or TOMBSTONED
  "indexed_at": "2026-03-15T10:00:05Z"
}

Tombstones retain delete ordering in durable metadata until all replicas and replay sources
have advanced beyond the tombstone version.`;

type NamespaceId = string;
type VectorId = string;
type ConsistencyLevel = "eventual" | "version_bound";
type ScalarValue = string | number | boolean;
type MetadataPredicate =
  | { $eq: ScalarValue }
  | { $in: ScalarValue[] }
  | { $gt: number }
  | { $gte: number }
  | { $lt: number }
  | { $lte: number };
type MetadataFilter = Record<string, MetadataPredicate>;

export interface VectorInput {
  id: VectorId;
  values: number[];
  sparseValues?: { indices: number[]; values: number[] };
  metadata?: Record<string, unknown>;
  version?: number;
}

export interface VectorUpsertResult {
  status: "completed" | "accepted";
  upsertedCount?: number;
  namespaceId: NamespaceId;
  jobId?: string;
  indexVersion?: number; // logical namespace visibility version for completed upserts
}

export interface VectorQueryRequest {
  namespaceId: NamespaceId;
  vector: number[];
  topK: number;
  consistency?: ConsistencyLevel;
  minIndexedVersion?: number; // requested logical namespace visibility version
  filter?: MetadataFilter;
  includeMetadata?: boolean;
  includeValues?: boolean;
}

export interface VectorQueryResult {
  id: VectorId;
  score: number;
  metadata?: Record<string, unknown>;
  values?: number[];
}

export interface HybridQueryRequest {
  namespaceId: NamespaceId;
  vector: number[];
  sparseVector?: { indices: number[]; values: number[] };
  queryText?: string;
  topK: number;
  filter?: MetadataFilter;
  fusion: "rrf";
  rrfK: number;
  consistency?: ConsistencyLevel;
  minIndexedVersion?: number;
}

export interface HybridQueryResponse {
  matches: VectorQueryResult[];
  namespaceId: NamespaceId;
  indexVersion: number;
}

export interface VectorQueryResponse {
  matches: VectorQueryResult[];
  namespaceId: NamespaceId;
  indexVersion: number; // minimum logical visibility version represented by the response
}

export interface VectorDeleteResult {
  status: "accepted";
  jobId: string;
  namespaceId: NamespaceId;
}

export interface CreateNamespaceRequest {
  namespaceId: NamespaceId;
  dimension: number;
  metric: "cosine" | "dotproduct" | "euclidean";
  readReplicaCount?: number;
}

export interface VectorDatabaseService {
  upsert(namespaceId: NamespaceId, vectors: VectorInput[], idempotencyKey: string): Promise<VectorUpsertResult>,
  query(request: VectorQueryRequest): Promise<VectorQueryResponse>,
  queryHybrid(request: HybridQueryRequest): Promise<HybridQueryResponse>,
  deleteVectors(namespaceId: NamespaceId, filter: MetadataFilter): Promise<VectorDeleteResult>,
  createNamespace(request: CreateNamespaceRequest): Promise<void>,
  deleteNamespace(namespaceId: NamespaceId): Promise<{ accepted: boolean; jobId: string }>;
}

export const content: ProblemContent = {
  slug: "113-vector-database-semantic-search",
  quickCard: {
    kind: "hld",
    archetype: "Retrieval infrastructure, not the RAG app. Shard HNSW indexes by namespace, buffer writes through Kafka, and pre-filter so ANN traversal never leaves the tenant.",
    decisions: [
      { choice: "HNSW rather than flat or IVF indexes", why: "Brute force is O(n) and impossible at this scale. HNSW gives strong recall and latency but costs about 1.5x raw vector memory." },
      { choice: "Pre filtering on namespace and metadata", why: "Post filtering returns too few or zero results when the top K belongs to other tenants. Authorization is enforced regardless of planner." },
      { choice: "Kafka ingest with 100ms batch windows", why: "Synchronous graph inserts cap near 1K vectors/sec per shard. Buffered batch updates reach the target with visibility inside 5 seconds." },
      { choice: "Consistent hash on namespace ID plus dedicated shards", why: "Keeps a tenant on one shard. Oversized namespaces use multi shard placement with a k way Top K merge, and big tenants get their own shard." },
    ],
    numbers: [
      { label: "vectors indexed", value: "10B" },
      { label: "peak ingest rate", value: "50K vectors/sec" },
      { label: "peak query rate", value: "20K queries/sec" },
      { label: "p99 query latency target", value: "< 50ms (ANN only)" },
    ],
    failures: [
      { what: "Hot namespace saturates a shared shard", fix: "Rate limit it, move it to a dedicated shard, add read replicas, and alert the tenant that its quota was exceeded." },
      { what: "Delayed retry resurrects a deleted vector", fix: "Compare the incoming version to the durable tombstone, reject older writes, and keep tombstones until replay sources pass the delete." },
      { what: "Replica lags behind a read your writes request", fix: "Route to a replica at the requested index version or wait a bounded time, then return an explicit visibility timeout." },
    ],
    followUps: [
      "A user searches an exact SKU and dense ANN misses it. What do you change and what does it cost?",
      "A node crashes and its HNSW segment is corrupt. How do you recover the shard?",
      "How do you change M or the embedding dimension on a live index without downtime?",
    ],
  },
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
    "40-search-and-inverted-index-fundamentals",
  ],
  seniorDepth: {
    slug: "113-vector-database-semantic-search",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Managed vector DB: upsert embeddings, HNSW ANN query, namespace isolation. Downstream of embedding models.",
      arch50:
        "Add filtered ANN (pre filtering), hybrid search (dense + sparse), sharded ingest pipeline, multi tenant quotas.",
      arch75:
        "Staff: 10B vectors, 50K ingest QPS, HNSW tuning (ef/M), cross-link Document QA Platform (RAG) retrieval layer and Recommendation System ANN candidate generation.",
    },
    preamble: {
      prompt:
        "Design a managed vector database (Pinecone/Milvus style) for 10B vectors, 100K tenant namespaces, 50K peak ingest QPS, 20K query QPS. Support HNSW approximate nearest neighbor search, metadata filtering, hybrid dense+sparse search, and multi tenant isolation.",
      clarifyingQuestions: [
        {
          question: "Is this a standalone product or the retrieval layer for a RAG platform?",
          why: "The Document QA Platform (RAG) is the application layer that chunks, embeds, retrieves, and prompts the LLM. This is the infrastructure layer: a managed vector database that RAG platforms, Recommendation Systems, and other services consume via API.",
        },
        {
          question: "What vector dimensions and distance metrics?",
          why: "1536 dimensions with cosine similarity is an illustrative embedding configuration. The dimension and metric lock at namespace creation, preventing incompatible vectors from entering the same index.",
        },
        {
          question: "Exact or approximate nearest neighbor?",
          why: "Exact brute force search is O(n), which is intractable at 10B vectors. ANN via HNSW can trade some recall for large latency and throughput gains. The stated 1-2% recall trade and 1000x speedup are scenario assumptions rather than universal guarantees. Recall@10 should be measured against exact search on a representative evaluation sample rather than a production 10B vector brute force query. Interviewers frequently probe ef and M parameter tuning.",
        },
        {
          question: "How is multi-tenancy enforced?",
          why: "Namespaces isolate tenant data. Pre filtering by namespace_id on every query prevents cross tenant leaks. Large tenants may get dedicated shards.",
        },
      ],
      inScope: [
        "Vector upsert API (single and batch)",
        "HNSW based approximate nearest neighbor query",
        "Metadata pre filtering on queries",
        "Hybrid search (dense ANN + sparse BM25)",
        "Multi tenant namespace isolation",
        "Horizontal sharding and replication",
        "Async ingest pipeline for high throughput writes",
      ],
      outOfScope: [
        "Embedding model training or inference (upstream service)",
        "LLM generation (handled by Document QA Platform orchestration layer)",
        "Full text search engine such as Elasticsearch used for the sparse leg of hybrid search",
        "Reranking models (downstream in Document QA Platform)",
      ],
      assumptions: [
        "10B vectors, 1536 dimensions, 100K namespaces",
        "50K peak ingest QPS, 20K peak query QPS",
        "p99 query latency < 50ms for ANN (excluding network to client)",
        "Eventually consistent ingest with < 5s index visibility. Version bound read your writes consistency is optional",
      ],
    },
    probes: [
      {
        question: "How does HNSW work and what are the tuning knobs?",
        answer:
          "HNSW builds a multi layer navigable small-world graph. Layer 0 is dense containing all vectors, while upper layers are sparse skip list like structures. Queries enter at the top layer, perform a greedy nearest neighbor walk, and descend layer by layer. Key tuning parameters include M (maximum number of graph connections per node, with 16 used here as an illustrative default). Higher values improve recall at the cost of more memory, efConstruction (build time candidate evaluation width, where higher values improve graph quality but slow index construction), and efSearch (query time candidate queue size, where higher values increase recall at the expense of query latency). At 10B vectors, index construction runs in offline batches, making efSearch the primary runtime knob.",
        level: "senior",
      },
      {
        question: "Pre filtering vs post filtering: why does it matter?",
        answer:
          "Post filtering runs ANN to return top candidates and then discards vectors that fail the metadata filter. If the initial candidate set is dominated by excluded vectors, the query can return too few or zero results even when relevant matching vectors exist. Pre filtering applies the metadata constraints before or during ANN traversal, restricting candidate generation to the authorized set according to the index implementation. Pre filtering is essential for multi tenant access control and category filtering, but the authorization boundary must also be enforced independently of the ANN planner.",
        level: "senior",
      },
      {
        question: "How does this relate to the Document QA Platform (RAG)?",
        answer:
          "The Document QA Platform is the application: parse PDF documents, chunk text, generate embeddings, store in a vector database, query, rerank, and send context to the LLM. The vector database is the underlying storage and retrieval engine that the RAG platform calls. The RAG application owns chunking strategies, access control metadata, reranking models, and prompt building. The vector database owns HNSW indexing, horizontal sharding, filtered ANN execution, hybrid search APIs, and tenant namespace isolation.",
        level: "senior",
      },
      {
        question: "Design the ingest pipeline for 50K vectors/sec.",
        answer:
          "The Upsert API accepts batches up to 1000 vectors. The Ingest Coordinator validates vector dimensions and namespace quotas, then publishes to a Kafka topic partitioned by namespace ID. Index Builder consumers batch incoming upserts over a 100ms window or 10K vectors, apply them to an in memory HNSW segment, flush segments to disk, and replicate to followers. This pattern mirrors the Live Likes Reactions architecture, where high write volume is buffered asynchronously and aggregated before durable persistence. Backpressure returns HTTP 429 when namespace ingest quotas are exceeded, while large backfills use asynchronous 202 Accepted responses with job polling.",
        level: "staff",
      },
      {
        question: "How does the Recommendation System use vector search?",
        answer:
          "A two tower recommendation model produces user embeddings and item embeddings offline. At query time, the user embedding is queried against the item index using ANN search to retrieve top candidates in approximately 30ms under the stated workload assumption. The vector database provides the shared HNSW indexing infrastructure while namespaces and metadata schemas differ per use case.",
        level: "staff",
      },
      {
        question: "How do you shard 10B vectors across a cluster?",
        answer:
          "Use consistent hashing on namespace ID to map normal tenants across 100 primary shards, each holding approximately 100M vectors. Large enterprise tenants receive dedicated shards. A namespace that outgrows one shard can use multiple shard placements selected by vector ID hash. Each shard maintains one leader for writes and two replicas for read scaling and failover under the stated topology. The query router consults the placement directory, routes a single shard namespace to one appropriate replica, or fans out a multi shard namespace query to all assigned shard replicas and merges their local Top K results by score. Scatter-gather queries across all shards are restricted to administrative analytics rather than customer tenant queries. Re-sharding uses dual-writing to old and new placements followed by backfill, validation, and query-router cutover.",
        level: "staff",
      },
      {
        question: "Hybrid search: when and how?",
        answer:
          "Dense ANN alone struggles on exact keywords such as SKUs, acronyms, and product codes. Hybrid search runs dense ANN and sparse BM25 retrieval in parallel, merging candidate lists with Reciprocal Rank Fusion (RRF). Sparse vectors can be stored alongside dense vectors in the same record or delegated to Elasticsearch and fused in the query coordinator. The Document QA Platform uses hybrid search for enterprise documents with technical identifiers, whereas recommendation systems typically rely on dense similarity. Hybrid search adds roughly 20ms of latency while significantly boosting recall on keyword heavy queries.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single node FAISS/HNSW",
        description:
          "Single server with in memory HNSW index. Synchronous upsert API. Single namespace. Suitable for under 10M vectors and prototype RAG systems.",
        components: ["FAISS/HNSW lib", "REST API", "Local disk persistence"],
        trigger: "Multi tenant demand, > 100M vectors, ingest exceeds single node write throughput",
      },
      {
        phase: "Phase 2: Sharded cluster with async ingest",
        description:
          "Kafka ingest pipeline, consistent hash sharding, namespace isolation, metadata pre filtering. Replicated shards provide high availability.",
        components: ["Kafka ingest", "Shard router", "HNSW per shard", "Metadata index", "Replication"],
        trigger: "10B vectors, hybrid search requirement, 50K ingest QPS",
      },
      {
        phase: "Phase 3: Managed multi tenant platform",
        description:
          "Hybrid dense+sparse search, per tenant quotas and SLAs, dedicated shards for enterprise, cross region replication, admin API for index management.",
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
          rationale: "RAG latency budget: 50ms ANN + 200ms rerank + 800ms LLM time to first token",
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
          rationale: "Cross tenant data leakage is catastrophic, requiring strict zero tolerance enforcement",
        },
      ],
      incidents: [
        {
          scenario: "Hot namespace saturates shard: query latency spikes for all tenants on shard",
          detection: "p99 latency > 200ms on shard-42. The QPS dashboard shows one namespace at 10x normal",
          mitigation:
            "Rate-limit the hot namespace. Migrate it to a dedicated shard, scale read replicas, and alert the tenant when its quota is exceeded",
        },
        {
          scenario: "HNSW index segment corruption after node OOM",
          detection: "Query errors occur on the shard. Replica promotion fails or a segment checksum does not match",
          mitigation:
            "Promote a healthy replica. Rebuild the corrupted segment from the WAL, increase shard memory, and review efConstruction settings",
        },
        {
          scenario: "Filtered query returns zero results for valid data",
          detection: "Zero result rate spike for namespace, causing RAG answer faithfulness to drop",
          mitigation:
            "Check metadata index consistency. Verify pre filter field types and re-index the affected namespace. Never relax the namespace authorization filter.",
        },
        {
          scenario: "Stale upsert resurrects a vector after delete",
          detection: "A deleted vector becomes searchable again after delayed retry or replica replay",
          mitigation:
            "Compare the incoming per vector version with the durable tombstone version, reject older writes, and retain tombstones until all replay sources are past the delete version.",
        },
        {
          scenario: "Replica lag violates requested read visibility",
          detection: "Query asks for a minimum indexed version that the selected replica has not reached",
          mitigation:
            "Route to a replica that has reached the requested version or wait within a bounded timeout, then return an explicit visibility timeout instead of stale data.",
        },
      ],
      costDrivers: [
        "HNSW resident memory (~92.16 TB across 100 primary shards, or ~276.48 TB with the stated three-copy topology, before metadata)",
        "Kafka ingest pipeline storage and compute",
        "Cross region replication bandwidth",
        "Enterprise dedicated shard hardware",
      ],
      multiRegion:
        "Namespace level region pinning for data residency. The primary region handles writes, with asynchronous replication to read replicas in other regions. Query routing prefers the nearest replica for eventual consistency and can route to a replica at or above a requested index version for version bound read your writes guarantees. Ingest goes to the primary region for ordered writes.",
    },
  },
  title: "Design a Vector Database (Semantic Search Infrastructure)",
  order: 113,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are designing the application layer such as a <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> or the vector infrastructure beneath it. Clarify ANN vs hybrid search, namespace isolation, and recall@K targets before discussing HNSW tuning.</p>
          <ul>
            <li>
              <strong>Vector upsert</strong>: Insert or update dense vectors (and optional sparse vectors) with
              metadata, keyed by unique ID within a namespace
            </li>
            <li>
              <strong>Approximate nearest neighbor query</strong>: Given a query vector, return Top K most similar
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
              <strong>Namespace management</strong>: Create/delete isolated namespaces with per tenant index
              configuration (dimension, metric, replica count)
            </li>
            <li>
              <strong>Vector delete</strong>: Remove vectors by ID or metadata filter (e.g., delete all chunks
              for document_id)
            </li>
            <li>
              <strong>Batch operations</strong>: Bulk upsert and delete for high throughput ingestion pipelines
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
          <p>Your interviewer will stress test p99 query latency under 50ms and recall@10 above 98%. They will also probe pre filtering vs post filtering, because post filtering after ANN can return zero results for valid queries when the global top K belongs to another tenant.</p>
          <ul>
            <li>
              <strong>Low query latency</strong>: p99 &lt; 50ms for ANN search (excluding client network)
            </li>
            <li>
              <strong>High ingest throughput</strong>: 50K vectors/sec peak via async pipeline
            </li>
            <li>
              <strong>Multi tenant isolation</strong>: Namespace level data separation with zero cross tenant leakage
            </li>
            <li>
              <strong>Scalability</strong>: 10B vectors horizontally sharded across 100+ nodes
            </li>
            <li>
              <strong>High recall</strong>: ANN recall@10 &gt; 98% compared to exact search on a representative evaluation sample
            </li>
            <li>
              <strong>Durability</strong>: Vectors are persisted to disk with replication and are recoverable from the WAL on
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
          <p>HNSW indexes live in RAM, so shard count and vectors per shard drive the largest memory cost. Average vectors per namespace hide tenant skew, so p99 namespace size and hot tenant traffic matter for placement. Ingest QPS determines whether synchronous upsert is viable or whether a Kafka async pipeline is required.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            100 primary shards x ~100M vectors each. At 1536 dimensions with float32 values, raw vectors are ~614.4 GB per primary shard. Applying the stated 1.5x memory multiplier gives ~921.6 GB of index RAM per primary shard before metadata, or ~92.16 TB across 100 primary shards. With 1 leader and 2 read replicas, the vector and index memory footprint is roughly ~276.48 TB before metadata. These figures are scenario assumptions for capacity planning because actual HNSW memory depends on graph parameters such as M, vector encoding, metadata structures, and implementation overhead. Query: 20K QPS ÷ 100 shards = 200 QPS/shard only under an even routing assumption for single shard tenant queries, so capacity planning should also use p99 tenant size, hot namespace skew, and multi shard query fan out. The ~1K QPS/shard HNSW capacity is an illustrative benchmark assumption that must be validated on the chosen hardware and index configuration. Ingest: 50K upserts/sec via Kafka with a scalable Index Builder worker pool batching over 100ms windows.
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
            Writes and reads have different shapes. Ingest at 50K vectors/sec flows through an async Kafka pipeline into per shard HNSW segments. Queries at 20K QPS hit a shard router that applies metadata pre filters before graph traversal. Embedding generation and LLM orchestration stay upstream.
          </p>
          <p>
            Multi tenancy is namespace scoped. Every upsert and query carries a <code>namespace_id</code>. Large enterprise tenants may get dedicated shards, while small tenants share pools with per namespace quotas to prevent noisy neighbors.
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
          <section>
            <h3>1. HNSW Index ⭐</h3>
            <p>HNSW is a widely used billion scale ANN approach based on multi layer graphs and greedy walks. Have the tuning knobs and the post filtering failure mode ready because they are common interview probes.</p>
            <AsciiDiagram diagram={hnswIndexAscii} />
            <p>
              HNSW (Hierarchical Navigable Small World) is a widely used ANN algorithm in vector search systems. It builds a multi layer graph where upper layers enable coarse navigation and Layer 0 provides fine grained nearest neighbor search, delivering low latency on appropriately sized shards when benchmarked and tuned for the workload.
            </p>
          </section>

          <section>
            <h3>2. Filtered ANN (Pre filtering)</h3>
            <p>Pre filtering restricts HNSW traversal to authorized vectors, which is critical for access control enforcement in the <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> and category scoped queries.</p>
            <AsciiDiagram diagram={filteredAnnAscii} />
            <p>
              Metadata fields are indexed in an inverted index. The authorization layer validates the namespace independently, while the query planner evaluates metadata filters before ANN traversal and uses the resulting set as the relevance candidate boundary. For highly selective filters, direct candidate enumeration may be more efficient than graph traversal. For broader filters, the planner can use the pre filtered HNSW path.
            </p>
          </section>

          <section>
            <h3>3. Hybrid Search Pipeline</h3>
            <p>Hybrid search runs dense and sparse recall in parallel and fuses candidates with Reciprocal Rank Fusion, which is essential when queries contain part numbers, SKUs, or legal citations.</p>
            <p>This pipeline is used by the RAG Platform and Recommendation System:</p>
            <ContentTable
              headers={["Stage", "Retrieval", "Candidates", "Illustrative Budget"]}
              rows={[
                { stage: "Parallel recall", retrieval: "Dense ANN (HNSW) using query_vector", candidates: "Top-100", illustrativeBudget: "~15ms" },
                { stage: "Parallel recall", retrieval: "Sparse BM25 using query_text", candidates: "Top-100", illustrativeBudget: "~20ms" },
                { stage: "Fusion", retrieval: "Reciprocal Rank Fusion (RRF)", candidates: "Top-50 unified candidates", illustrativeBudget: "~2ms" },
                { stage: "Optional rerank downstream in the RAG Platform", retrieval: "Cross-encoder", candidates: "50 to Top-10", illustrativeBudget: "~150ms" },
              ]}
            />
            <Formula>{String.raw`\mathrm{score}(d) = \sum_i \frac{1}{k + \mathrm{rank}_i(d)}, \qquad k = 60`}</Formula>
            <p><code>rank_i</code> comes from each retriever.</p>
            <ul>
              <li><strong>SKU, serial number, or legal citation</strong>: Hybrid is typically preferred.</li>
              <li><strong>Semantic Q&amp;A or recommendation similarity</strong>: Dense may be sufficient.</li>
              <li><strong>Recommendation System candidate generation</strong>: Use dense ANN on item embeddings.</li>
            </ul>
            <p>The ~15ms, ~20ms, ~2ms, and ~150ms figures are illustrative stage budgets, not universal guarantees.</p>
          </section>

          <section>
            <h3>4. Async Ingest Pipeline</h3>
            <p>High throughput writes cannot be synchronous, so Kafka buffering and batch index updates mirror the write pattern found in <Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Live Likes Reactions</Link>.</p>
            <p>
              High throughput writes (50K vectors/sec) enqueue to Kafka before being batch applied to HNSW segments by Index Builder workers. Stable vector IDs and idempotency keys make client retries safe, while per vector versions prevent stale updates from overwriting newer state. Large backfills return 202 Accepted with a job ID for status polling.
            </p>
            <FlowList items={[
              { title: "Validate", children: <>Accept <code>POST /vectors/upsert</code> and validate dimension and namespace quota.</> },
              { title: "Publish", children: <>Publish to the <code>vector-upsert</code> Kafka topic, partitioned by <code>namespace_id</code>.</> },
              { title: "Batch", children: "The Index Builder consumer batches over a 100ms window and applies updates to the HNSW segment." },
              { title: "Persist and replicate", children: "Flush the segment to disk and replicate to followers." },
              { title: "Index metadata", children: "Update the inverted metadata index used for filters." },
              { title: "Make visible", children: "The vector becomes searchable within ~5s under eventual consistency." },
            ]} />
          </section>

          <section>
            <h3>5. Delete, Compaction, and Index Lifecycle</h3>
            <p>Deletes and frequent updates create tombstones and stale graph entries, so the index needs background segment compaction and periodic rebuilds. Durable WAL records preserve ordering during recovery, while immutable segment snapshots provide faster restore points.</p>
            <ul>
              <li>Write tombstones with a monotonically increasing vector version.</li>
              <li>Exclude tombstoned vectors from ANN and metadata candidate sets immediately after the index version becomes visible.</li>
              <li>Compact segments when tombstone density or fragmentation crosses a configured threshold.</li>
              <li>Build replacement segments in the background, validate recall@10, then atomically switch the shard manifest.</li>
              <li>Retain tombstone metadata until all replicas and replay paths are beyond the delete version.</li>
            </ul>
          </section>

          <section>
            <h3>6. Multi-Tenant Namespace Isolation</h3>
            <p>API keys map to namespaces and namespaces map to shards, ensuring tenant isolation is enforced at every layer of the architecture.</p>
            <ul>
              <li>API Key maps to <code>namespace_id</code>, either 1:1 or 1:many for enterprise.</li>
              <li><code>namespace_id</code> maps to shard assignment through a consistent hash ring with virtual nodes.</li>
              <li>A large namespace can use optional multi shard placement by <code>vector_id</code> hash.</li>
              <li><code>namespace_id</code> maps to index configuration for dimension, metric, and read replica count.</li>
            </ul>
            <CodeBlock
              language="yaml"
              code={`namespace_quotas:
  max_vectors: 10M # default soft limit with alerts at 80%; enterprise tiers may raise it
  max_qps: 1000 queries/sec
  max_upsert_qps: 500 vectors/sec`}
            />
            <ContentTable
              headers={["Physical Isolation Tier", "Placement"]}
              rows={[
                { physicalIsolationTier: "Tier 1 (shared)", placement: "Small tenants share shards for cost efficiency" },
                { physicalIsolationTier: "Tier 2 (dedicated shard)", placement: "Large tenants get their own shard" },
                { physicalIsolationTier: "Tier 3 (dedicated cluster)", placement: "Enterprise SLA with isolated hardware" },
              ]}
            />
            <p>Namespace placement remains the authorization boundary. Vector-level sharding is used only when a namespace exceeds one shard&apos;s capacity.</p>
            <p><Link prefetch={false} href="/system-design/problems/35-live-likes-reactions" className="content-internal-link">Live Likes Reactions</Link> uses a similar high write Kafka buffer pattern, and embedding math in <Link prefetch={false} href="/system-design/core-concepts/35-vector-embeddings-and-ann-search" className="content-internal-link">Vector Embeddings and ANN Search</Link> uses a similar Kafka batch to index pattern.</p>
          </section>

          <section>
            <h3>7. Shard Router and Replication</h3>
            <p>Consistent hashing on namespace IDs routes normal tenants, while large namespaces can use explicit multi shard placement and high volume enterprise tenants can bypass shared pools through dedicated assignments.</p>
            <ul>
              <li>
                Consistent hash ring: <code>shard_id = ring.lookup(hash(namespace_id))</code>
              </li>
              <li>
                A placement directory stores dedicated shard overrides and multi shard ranges for namespaces that outgrow one shard.
              </li>
              <li>
                For a multi shard namespace, the query router fans the request out to all assigned shards, applies the same metadata and version visibility constraints, then performs a k way Top K merge before returning the final results.
              </li>
              <li>
                Each shard contains 1 leader for writes and 2 read replicas as the stated scenario topology. The query router selects replicas according to consistency, indexed version, and proximity requirements.
              </li>
              <li>
                Multi shard namespaces require parallel fan out to their assigned shard replicas, followed by a global Top K merge. The shard placement directory is the routing source for those assignments.
              </li>
              <li>
                Large tenants exceeding 10M vectors are an illustrative policy threshold for dedicated placement. Actual promotion should use vector count, QPS, memory, and noisy neighbor measurements.
              </li>
              <li>
                Write ahead logs per shard support crash recovery, paired with periodic HNSW segment snapshots to cloud object storage.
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
          <section>
            <h3>Upsert Vectors</h3>
            <p>Every vector API call is namespace scoped, so upsert and query operations require <code>namespace_id</code> in the path. Dimension and metric are locked at namespace creation, allowing the system to reject incompatible vectors before they can corrupt the index.</p>
            <CodeBlock language="http" code={upsertApiExample} />
          </section>
          <section>
            <h3>Query (Filtered ANN)</h3>
            <p>Queries default to eventual index visibility. A caller that needs read your writes can provide a minimum indexed version and request version bound consistency, while tenant authorization remains mandatory regardless of consistency mode. If the requested version is not yet available, the service waits within a bounded timeout or returns an explicit visibility timeout rather than silently returning stale data.</p>
            <CodeBlock language="http" code={queryApiExample} />
          </section>
          <section>
            <h3>Hybrid Query</h3>
            <CodeBlock
              language="http"
              code={`POST /v1/namespaces/{namespace_id}/query/hybrid
Authorization: Bearer <api_key>
Content-Type: application/json

{
  "vector": [0.021, -0.048, ...],
  "sparse_vector": {"indices": [41, 992], "values": [0.8, 0.4]},
  "query_text": "PTO rollover policy",          // for BM25 leg
  "top_k": 10,
  "filter": {"category": {"$eq": "HR"}},
  "fusion": "rrf",                               // dense + sparse via RRF
  "rrf_k": 60
}

Weighted fusion is a separate mode. In that mode, alpha may be used after
normalizing dense and sparse scores to compatible scales.`}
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
{"status": "accepted", "job_id": "del_job_5678"}`}
            />
          </section>
          <section>
            <h3>Namespace Management</h3>
            <p>Namespace creation locks the vector dimension and distance metric, while deletion is asynchronous so large indexes can be removed without blocking the control plane.</p>
            <CodeBlock
              language="http"
              code={`POST /v1/namespaces
Authorization: Bearer <api_key>
Content-Type: application/json

{
  "namespace_id": "org_123",
  "dimension": 1536,
  "metric": "cosine",
  "read_replica_count": 2
}

Response: 201 Created
{
  "namespace_id": "org_123",
  "status": "ready"
}

DELETE /v1/namespaces/org_123
Authorization: Bearer <api_key>

Response: 202 Accepted
{
  "status": "accepted",
  "job_id": "namespace_delete_5678"
}`}
            />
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
    dimension       INT NOT NULL,              -- locked at creation (e.g., 1536)
    metric          VARCHAR(16) DEFAULT 'cosine',  -- cosine, dotproduct, euclidean
    primary_shard_id INT NOT NULL,             -- default placement for single shard namespaces
    max_vectors     BIGINT DEFAULT 10000000,
    max_qps         INT DEFAULT 1000,
    read_replica_count INT DEFAULT 2,
    created_at      TIMESTAMP NOT NULL
);

CREATE TABLE api_keys (
    api_key_hash    VARCHAR(128) PRIMARY KEY,
    created_at      TIMESTAMP NOT NULL
);

CREATE TABLE namespace_api_keys (
    api_key_hash    VARCHAR(128) NOT NULL,
    namespace_id    VARCHAR(64) NOT NULL,
    created_at      TIMESTAMP NOT NULL,
    PRIMARY KEY (api_key_hash, namespace_id)
);`}
            />
            <CodeBlock
              language="sql"
              code={`CREATE TABLE namespace_placements (
    namespace_id      VARCHAR(64) NOT NULL,
    shard_id          INT NOT NULL,
    hash_start        BIGINT NOT NULL,
    hash_end          BIGINT NOT NULL,
    placement_version BIGINT NOT NULL,
    PRIMARY KEY (namespace_id, shard_id, hash_start)
);`}
            />
            <p>
              The namespace remains the authorization boundary. Single shard namespaces use the primary placement, while multi shard namespaces use placement ranges to route vector IDs to assigned shards and then merge local Top K results.
            </p>
          </section>
          <section>
            <h3>Metadata Inverted Index (per shard)</h3>
            <CodeBlock
              language="yaml"
              code={`category:legal: [chunk_001, chunk_042, chunk_998, ...]
document_id:doc_8899: [chunk_001, chunk_002, ..., chunk_020]
namespace_id:org_123: [all vectors in namespace]`}
            />
            <p>For <code>filter(category=legal) AND filter(document_id IN [...])</code>, intersect the posting lists to form the candidate set, then run HNSW search within those candidates.</p>
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock
              language="yaml"
              code={`vector-upsert:
  partitions: 64 # partition by namespace_id for normal tenants, with adaptive vector-id salting for hot namespaces
  producers: Ingest Coordinator
  consumers: Index Builder worker pool
  ordering: Per vector_id version order is enforced during apply
  notes:
    - Kafka partitions provide ingestion parallelism. Physical storage shard count is independent.
    - Cross-topic ordering is not assumed. The durable per-vector version is authoritative.

vector-delete:
  partitions: 32
  consumers: Index Builder (apply tombstone and remove from HNSW + metadata index)
  ordering: Delete versions must not be older than the latest vector version

index-segment-snapshot:
  producers: Index Builder (periodic HNSW segment flush)
  consumers: [S3 archival, cross region replication]`}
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
              is the application layer that performs document parsing, chunking, embedding generation, reranking, LLM prompt construction, and citation. The vector database is the retrieval infrastructure called through upsert and query APIs. The RAG application decides chunk sizing, overlap boundaries, and access control metadata. The vector database stores embeddings and executes filtered ANN search.
            </p>
          </section>
          <section>
            <h3>Relationship to Recommendation System</h3>
            <p>
              A{" "}
              <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">
                Recommendation System
              </Link>{" "}
              uses the same ANN infrastructure for candidate generation, querying an item index with user embeddings to retrieve top candidates in approximately 30ms under the stated workload assumption. The vector database serves as shared infrastructure, while different use cases configure isolated namespaces with domain specific metadata schemas.
            </p>
          </section>
          <section>
            <h3>Relationship to Core Concepts and High-Write Ingestion</h3>
            <p>
              The{" "}
              <Link prefetch={false} href="/system-design/core-concepts/35-vector-embeddings-and-ann-search" className="content-internal-link">
                Vector Embeddings and ANN Search
              </Link>{" "}
              concept details HNSW graph mathematics, IVF clustering, and hybrid retrieval formulas. For ingest throughput, the Kafka batch buffering pattern parallels{" "}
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
                  <li>Pre filtering for multi tenant isolation (5 min)</li>
                  <li>Hybrid search: dense ANN plus sparse BM25 via RRF (5 min)</li>
                  <li>Ingest at 50K/sec: Kafka async pipeline with batching (4 min)</li>
                </ul>
              </li>
              <li>
                Clarify scope: this is infrastructure (Pinecone or Milvus style) rather than the RAG application or recommendation service.
              </li>
              <li>
                Explain HNSW for ANN, detailing graph layers, greedy nearest neighbor walking, and runtime tuning knobs like efSearch.
              </li>
              <li>
                Detail pre filtering rather than post filtering for multi tenant isolation and metadata constraints.
              </li>
              <li>
                Walk through hybrid search combining dense ANN and sparse BM25 merged with Reciprocal Rank Fusion for keyword heavy queries.
              </li>
              <li>
                Explain the 50K per second ingest pipeline with Kafka async buffering and batch index updates.
              </li>
              <li>
                Describe sharding using consistent hashing on namespace ID, along with dedicated shards for large enterprise tenants.
              </li>
              <li>
                Cross-link the Document QA Platform for RAG retrieval, Recommendation Systems for candidate generation, and Live Likes Reactions for high throughput write buffering.
              </li>
              <li>
                Highlight common pitfalls like attempting brute force exact search at 10B scale, or post filtering that returns zero results for valid queries.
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
              Flat brute force search guarantees 100% recall with O(n) complexity, which is impossible at 10B vectors. Inverted File Index (IVF) clusters vectors and searches nearest centroids, offering faster builds and lower memory usage but reduced recall at scale. HNSW (⭐) often provides a strong recall and latency trade-off for high dimensional vectors despite a higher memory footprint (~1.5x raw vector size in this scenario). The best choice still depends on workload, update rate, hardware, and recall targets.
            </p>
          </section>
          <section>
            <h3>Pre filtering vs Post filtering</h3>
            <p>
              Post filtering is simpler to implement but can return too few or zero results when the initial ANN candidate set is dominated by vectors that fail the metadata filter, which is common when filters are selective. Pre filtering (⭐) restricts the search space before graph traversal. When the authorization filter is enforced before retrieval, the returned candidate set remains inside the authorized tenant boundary. Performance still depends on filter selectivity and the index implementation. Always enforce pre filtering for multi tenant access control and tenant isolation.
            </p>
          </section>
          <section>
            <h3>Sync vs Async Ingest</h3>
            <p>
              Synchronous upserts can provide immediate searchability but may cap throughput around the stated 1K vectors/sec per shard benchmark assumption because graph insertion is expensive. Asynchronous ingest (⭐) returns HTTP 202 Accepted and makes vectors searchable within 5 seconds, enabling 50K vectors/sec via Kafka batching. In this design, async ingest is preferred for bulk operations, while sync ingest is reserved for small interactive updates under 100 vectors.
            </p>
          </section>
          <section>
            <h3>Shared Shards vs Dedicated Shards</h3>
            <p>
              Shared shards are cost-efficient for smaller tenants with under the stated 1M vector policy threshold, but carry noisy neighbor risks when a hot tenant monopolizes shard compute. Dedicated shards improve isolation and can make enterprise SLAs easier to meet, with the stated 3x cost presented as an illustrative assumption. A tiered strategy (⭐) provides shared tenancy by default and can promote tenants to dedicated shards when vector count exceeds the illustrative 10M threshold or query traffic surpasses allocated quotas.
            </p>
          </section>
          <section>
            <h3>Cosine Similarity vs Dot Product vs Euclidean</h3>
            <p>
              Cosine similarity (⭐) measures the angle between vectors and is invariant to magnitude, making it a common choice for normalized text embeddings. Dot product is equivalent to cosine for normalized vectors and can be slightly faster by omitting explicit normalization at query time. Euclidean distance (L2) measures absolute distance and can be appropriate when vector magnitude is meaningful. The distance metric is locked at namespace creation and cannot be mixed within an index.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
