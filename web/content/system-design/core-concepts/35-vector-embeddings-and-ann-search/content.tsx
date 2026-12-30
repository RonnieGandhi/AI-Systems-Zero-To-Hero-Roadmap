import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Vector Embeddings & ANN Search";
export const summary = "Build semantic retrieval as a measured candidate pipeline: version embeddings, choose a distance and ANN index, enforce metadata visibility, fuse lexical evidence, rerank, and tune recall against exact neighbors and product metrics.";

const indexRows = [
  { index: "Exact flat scan", mechanism: "Compare the query with every stored vector", strength: "Ground truth for recall tests. Simple and excellent on small corpora", cost: "O(Nd) distance work per query before filtering and implementation optimizations" },
  { index: "HNSW", mechanism: "Greedy traversal of a layered proximity graph, then a wider layer-0 candidate search", strength: "Strong latency/recall and incremental inserts on memory-rich deployments", cost: "Graph memory, build/update cost, and recall controlled by parameters such as ef_search" },
  { index: "IVF", mechanism: "Assign vectors to coarse centroids and inspect nprobe nearby lists", strength: "Tunable candidate budget. Combines well with compression and disk layouts", cost: "Skewed lists and too few probes hurt recall. Training and list maintenance are required" },
  { index: "PQ / scalar quantization", mechanism: "Store short approximate codes or lower-precision coordinates instead of full float32 vectors", strength: "Reduces vector memory and bandwidth. PQ can estimate distances with lookup tables", cost: "Approximation can reduce ranking quality. Codebooks/training and reranking may be needed" },
];

const similarityRows = [
  { metric: "Cosine similarity", formula: <Formula inline>{String.raw`\frac{a\cdot b}{\lVert a\rVert\lVert b\rVert}`}</Formula>, use: "Directional text similarity. Normalize once so it becomes dot-product ranking" },
  { metric: "Inner product", formula: <Formula inline>{String.raw`a\cdot b`}</Formula>, use: "Models trained for maximum-inner-product retrieval. On unit vectors it ranks like cosine" },
  { metric: "Squared L2", formula: <Formula inline>{String.raw`\lVert a-b\rVert^2`}</Formula>, use: "Models trained with Euclidean geometry. Omit the square root for ranking" },
];

export const content: ConceptContent = {
  slug: "35-vector-embeddings-and-ann-search",
  title,
  summary,
  order: 35,
  sections: [
    {
      type: "section-1",
      title: "1. Retrieval quality starts before the index",
      icon: "🧬",
      content: (
        <div className="stack-md">
          <p>An embedding model maps text, images, or interaction features into a fixed-dimensional space learned for a similarity task. &ldquo;Install a vector database&rdquo; does not specify that task. A model tuned for question–passage retrieval, product recommendations, and duplicate detection can produce very different neighborhoods.</p>
          <p>Queries and documents must live in a compatible model space. Store <code>model_id</code>, model revision, preprocessing/chunking version, normalization, and distance metric with every index. A query encoded by v2 cannot be compared meaningfully with a corpus encoded by v1 merely because both have 768 dimensions.</p>
          <p>Define a labeled evaluation set before tuning infrastructure: queries, relevant documents, access-control expectations, and freshness requirements. Measure recall@K against exact search plus downstream answer quality or ranking metrics. A high vector similarity score is not evidence of truth, permission, or business relevance.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Keep geometry consistent from training to query",
      icon: "📐",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Metric", "Expression", "Use and normalization"]} rows={similarityRows} />
          <p>For unit-normalized vectors, <Formula inline>{String.raw`\lVert a-b\rVert^2 = 2 - 2a\cdot b`}</Formula>, so squared L2, cosine, and dot product induce the same ranking. They are not interchangeable on unnormalized vectors: dot product also rewards magnitude. Choose the geometry expected by the model and configure the index and query path identically.</p>
          <p>Dimension and precision drive memory. One billion 768-dimensional float32 vectors require about <strong>3.072 TB decimal</strong> before IDs, metadata, graph edges, centroid lists, allocator overhead, and replicas. int8 cuts coordinate storage roughly fourfold but needs calibration and quality testing. PQ compresses further with a different approximation.</p>
          <p>Do not assume higher dimensions improve retrieval. Compare task metrics, embedding latency, memory, and ANN behavior on your corpus. Model projection or a smaller model may be better than paying for dimensions that add little useful separation.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. ANN changes the candidate budget, not the objective",
      icon: "🕸️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Index", "Mechanism", "Strength", "Cost and tuning"]} rows={indexRows} />
          <p>HNSW puts every vector in layer 0 and samples upper layers for longer jumps. Search greedily descends, then maintains a wider candidate set at layer 0. Larger <code>ef_search</code> generally improves recall at added latency. Larger <code>M</code> and <code>ef_construction</code> improve graph connectivity/search quality at memory and build cost. Deletions and updates need explicit graph/index maintenance, not just a metadata update.</p>
          <p>IVF partitions vectors among coarse centroids. With 4,096 balanced lists and <code>nprobe=32</code>, the query examines roughly 0.8% of the list population, but the actual candidate fraction varies with skew. Missing the list containing the true neighbor loses it regardless of the distance computation inside other lists.</p>
          <FormulaList items={[
            { label: "Balanced IVF candidate fraction", formula: String.raw`32/4096 \approx 0.8\%` },
            { label: "Example PQ code", formula: String.raw`768/8 = 96\ \text{subvectors};\quad96\times1\ \text{B}=96\ \text{B}` },
            { label: "Coordinate compression", formula: String.raw`3072/96=32\times`, note: "Excludes IDs, metadata, coarse lists, codebooks, and any full-precision rerank copy." },
          ]} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Filtering is part of correctness and recall",
      icon: "🔐",
      content: (
        <div className="stack-md">
          <p>Metadata filters enforce tenant, locale, catalog, freshness, and access-control constraints. They are not optional post-processing decoration. Returning an inaccessible chunk and removing it later can both leak timing/existence information and starve the final top-K of valid results.</p>
          <p>Pre-filtering restricts candidates before traversal and works well when selective indexed predicates leave a useful search set, but an overly selective filter can make graph traversal disconnected or inefficient. Post-filtering retrieves extra ANN candidates then discards mismatches. With a 1% matching population, requesting exactly K candidates will rarely produce K valid results. Some engines integrate filtered traversal or maintain partitioned indexes.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li>Benchmark recall and latency on the <strong>filtered</strong> query distribution, not only the full corpus.</li>
            <li>Size oversampling from selectivity and validate it. Fixed <code>K × 2</code> is not a guarantee.</li>
            <li>Partition by tenant/category only when partitions will not become tiny, highly skewed, or require enormous scatter/gather.</li>
            <li>Keep authorization changes fresh. A fast index with day-old ACL metadata is a security defect, not a caching win.</li>
          </ul>
          <p><Link prefetch={false} href="/system-design/technologies/vector-retrieval" className="content-internal-link">Vector Retrieval</Link> compares engine responsibilities. For small highly selective searches, an exact scan over the filtered candidate set can beat a complex global ANN traversal.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Hybrid retrieval and reranking fix different errors",
      icon: "🔀",
      content: (
        <div className="stack-md">
          <p>Dense retrieval catches paraphrase and intent. BM25 catches exact names, SKUs, rare identifiers, and term overlap. Run both when both failure modes matter. Weighted score sums require comparable calibration because raw BM25 and cosine values do not naturally share a scale. Reciprocal Rank Fusion avoids that score normalization:</p>
          <Formula>{String.raw`\operatorname{RRF}(d)=\sum_{r\in\text{rankings}}\frac{1}{k+\operatorname{rank}_r(d)},\qquad k\approx60\ \text{is common}`}</Formula>
          <FlowList items={[
            { title: "Retrieve independent candidates.", children: "For example BM25 top-100 and ANN top-100, with metadata and authorization applied correctly to each path." },
            { title: "Fuse by stable document identity.", children: "RRF combines ranks and rewards documents supported by either or both retrievers. Deduplicate chunks that represent the same source span." },
            { title: "Rerank a bounded set.", children: "A cross-encoder sees query and candidate together and is more expensive but often more precise than independent embeddings. Rerank tens or hundreds, not the whole corpus." },
            { title: "Assemble context deliberately.", children: "Apply business rules, token budgets, diversity, recency, and citation metadata after relevance ranking. Retrieval never guarantees a grounded generated answer." },
          ]} />
          <p>The <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">Search Ranking</Link> design extends this pipeline with learned ranking. <Link prefetch={false} href="/system-design/technologies/elasticsearch-for-retrieval" className="content-internal-link">Elasticsearch</Link> can serve lexical and vector retrieval in some architectures. Separate engines are justified only by measured capability or scaling needs.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. RAG indexing is a document lifecycle",
      icon: "📚",
      content: (
        <div className="stack-md">
          <p>For document QA, chunk along document structure where possible rather than blindly splitting every 500 tokens. A 256–512 token target with modest overlap is a starting experiment, not a law. Keep <code>document_id</code>, revision, source offsets, heading path, ACL, and embedding version with each chunk so citations and deletion remain possible.</p>
          <p>Embed and index asynchronously from document ingestion, then publish a searchable revision only when its required chunks are complete. Updates need stable chunk identities, obsolete-vector deletion, and a reader-visible revision policy. Document deletion must remove source text, metadata, cached answers where required, and every vector copy rather than merely hide the document in search.</p>
          <p>During model migration, build a separate versioned index, backfill, compare quality and recall, then switch query traffic. Dual writes keep both indexes current during migration. In-place mixed-model vectors are not a valid rollback strategy. Cache query embeddings/results only with tenant-aware keys and freshness bounds.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA with RAG</Link> design applies this lifecycle. <Link prefetch={false} href="/system-design/playbooks/retrieval-and-ranking" className="content-internal-link">Retrieval and Ranking</Link> separates candidate generation from final ordering.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Scale by shard behavior and recovery, not vector count alone",
      icon: "🧯",
      content: (
        <div className="stack-md">
          <p>Sharding reduces per-node memory but adds top-K merge, uneven shard load, partial failures, and more complicated filtered recall. A query retrieves K per shard then merges globally. Returning only K total across shards is incorrect. Replication improves query capacity and availability but multiplies index memory and update work.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Recall collapse:</strong> compare ANN results with exact neighbors on representative queries. Tune ef_search/nprobe, quantization, filters, and candidate oversampling together.</li>
            <li><strong>Hot shard:</strong> category/tenant partitioning can concentrate traffic and produce tiny or huge lists. Hash distribution spreads vectors but does not remove a globally popular query burden.</li>
            <li><strong>Index loss:</strong> retain source documents and versioned embedding manifests so an index can be rebuilt. The vector index is usually derived state, not the only copy of the corpus.</li>
            <li><strong>Freshness lag:</strong> expose indexing delay and failed embedding jobs. A nightly rebuild is cheaper operationally but unsuitable when newly uploaded content must be searchable immediately.</li>
          </ul>
          <p>Exact flat FAISS search is the recall baseline. HNSW and IVF/PQ serve different memory/latency points, while DiskANN-style systems target SSD-resident large indexes. Managed services reduce some operations but not model versioning, ACL correctness, evaluation, or recovery design.</p>
          <p>See <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">Recommendation System</Link> for candidate generation, <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database</Link> for the storage system itself, and <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link> for hybrid retrieval.</p>
        </div>
      ),
    },
  ],
};
