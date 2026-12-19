import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Vector Embeddings & ANN Search";
export const summary = "Dense vector embeddings capture semantic meaning, and approximate nearest neighbor (ANN) indexes like HNSW and IVF make billion-scale similarity search feasible. This is the retrieval backbone of recommendations, semantic search, and RAG.";

const tableSimilarityMetrics = [
  {
    metric: "Cosine similarity",
    formula: "dot(a,b) / (||a|| x ||b||)",
    when: "Default for normalized text embeddings, giving a scale-invariant direction match",
  },
  {
    metric: "Dot product",
    formula: "Σ aᵢ x bᵢ",
    when: "When vectors are pre-normalized, since it is fastest on SIMD/GPU",
  },
  {
    metric: "L2 (Euclidean) distance",
    formula: "√Σ(aᵢ − bᵢ)²",
    when: "Image embeddings and geographic coords, equivalent to cosine if normalized",
  },
];

const tableAnnIndexes = [
  {
    index: "HNSW (Hierarchical NSW)",
    mechanic: "Multi-layer proximity graph with greedy search from the top layer down",
    tradeoff: "Best recall and latency balance, but high RAM and slow to build",
  },
  {
    index: "IVF (Inverted File)",
    mechanic: "K-means clusters, probing only the nearest centroids",
    tradeoff: "Lower memory, with a tunable nprobe recall versus speed tradeoff",
  },
  {
    index: "Product Quantization (PQ)",
    mechanic: "Compress vectors into sub-codebooks",
    tradeoff: "10 to 50x memory savings with approximate distances, and pairs with IVF",
  },
  {
    index: "FAISS / Milvus / Pinecone",
    mechanic: "Libraries and services built on HNSW, IVF, PQ, and GPU indexes (FAISS is a library, Milvus is self-hosted, Pinecone is managed)",
    tradeoff: "Managed versus self-hosted ops tradeoff",
  },
];

const tableTradeoffs = [
  {
    benefit: "**Semantic retrieval** (finds conceptually similar items even when keywords do not match)",
    cost: "**Embedding drift** (model updates invalidate stored vectors, and the reindex cost is non-trivial)",
  },
  {
    benefit: "**Sub-100ms ANN at billion scale** (HNSW and IVF avoid the brute-force O(n) scan)",
    cost: "**Approximate recall** (tuning is required, and 95% recall may miss the best match)",
  },
];

const tableUsage = [
  {
    system: "Recommendation platforms (Spotify built the Annoy ANN library)",
    pattern: "User and item embeddings feed ANN candidate retrieval, then a reranker",
    rationale: "Retrieve the top-500 similar items in milliseconds, and an ML reranker scores the final 20.",
  },
  {
    system: "RAG document QA",
    pattern: "Chunk embeddings in a vector DB feed top-K retrieval into LLM context",
    rationale: "Semantic search finds relevant paragraphs that keyword search misses.",
  },
  {
    system: "E-commerce search",
    pattern: "Hybrid BM25 and dense vector with score fusion",
    rationale: "Sparse retrieval catches exact SKUs, and dense retrieval catches synonyms and intent.",
  },
];

export const content: ConceptContent = {
  slug: "35-vector-embeddings-and-ann-search",
  title,
  summary,
  order: 35,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">Semantic search and recommendations increasingly rely on vector embeddings and approximate nearest-neighbor indexes. We trade exact recall for speed at billion-vector scale.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A fixed-length dense vector (typically 256 to 1536 floats) produced by a neural embedding model that maps text, images, or user behavior into a semantic space where similar items are geometrically close.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Enable similarity search, meaning &quot;find items most like this query,&quot; at scale using approximate nearest neighbor (ANN) indexes instead of brute-force comparison.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Recommendation candidate generation, semantic search, RAG retrieval, duplicate detection, image similarity, and personalization features.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">Embeddings turn &quot;find similar meaning&quot; into &quot;find nearest points in high-dimensional space.&quot; ANN indexes trade perfect accuracy for speed, so the interview answer is to retrieve candidates with ANN and then rerank with a heavier model.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📐 Embedding</p>
              <p className="text-xs mt-1">The model encodes input into a float vector. The same model version must encode both query and corpus for distances to be meaningful.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔍 ANN search</p>
              <p className="text-xs mt-1">A graph (HNSW) or cluster-probe (IVF) approach skips most vectors and returns the top-K approximate neighbors in sub-linear time.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔀 Hybrid retrieval</p>
              <p className="text-xs mt-1">Combine sparse BM25 (keyword) and dense vector scores using a weighted sum or reciprocal rank fusion (RRF).</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say &quot;approximate&quot; loudly, because ANN indexes (HNSW, IVF) sacrifice perfect recall for latency. Mention embedding model choice, re-ranking with a cross-encoder, and hybrid search (BM25 plus vectors) for production quality.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Vector search finds nearest neighbors in embedding space, which is core to RAG, recommendations, and semantic search. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Catalogs exceed brute-force scan (millions+ vectors), queries are semantic not lexical, or personalization requires user/item similarity in embedding space.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Full-table cosine scans, keyword-only search missing synonyms, and cold-start recommendations with zero interaction history (content-based embeddings).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Retrieval latency (p99 &lt; 50ms), recall@K for downstream rerankers, and index memory efficiency at billion-vector scale.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Walk RAG retrieval as interview steps. <strong>Step 1 (embed):</strong> chunk documents and generate vectors via the embedding model. <strong>Step 2 (index):</strong> insert into an ANN index (HNSW, IVF). <strong>Step 3 (query):</strong> embed the user question, and a k-NN search returns the top-k chunks. <strong>Step 4 (augment):</strong> inject the chunks into the LLM prompt context. <strong>Step 5 (filter):</strong> apply a metadata pre-filter before ANN to reduce the search space.</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Cosine similarity computation</h3>
          <CodeBlock language="typescript" code={`const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const norm = (a: number[]) => Math.sqrt(dot(a, a));

const cosineSimilarity = (a: number[], b: number[]) => dot(a, b) / (norm(a) * norm(b));

// Pre-normalize vectors at index time so cosine equals dot product (faster ANN)
const normalize = (v: number[]) => v.map((x) => x / norm(v));

// Weighted hybrid score (common interview pattern). BM25 scores are unbounded,
// so min-max normalize them per query before mixing, or use RRF (below) instead.
const finalScore = 0.3 * bm25Normalized + 0.7 * cosineSim;`} />

          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Separate embedding generation (batch or offline) from query-time ANN, say HNSW for low-latency recall, and mention metadata filters before vector search.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">We compare HNSW versus IVF, cosine versus dot product, and the dimension trade-offs:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Similarity metrics</strong>: pick one and stay consistent across index and query:</li>
          </ul>
          <ContentTable headers={["Metric", "Formula", "When to Use"]} rows={tableSimilarityMetrics} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>ANN index families</strong>: the index choice drives latency, memory, and recall:</li>
          </ul>
          <ContentTable headers={["Index", "Mechanic", "Tradeoff"]} rows={tableAnnIndexes} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Dimensionality</strong>: 384 to 768 is common for sentence transformers and 1536 for OpenAI ada, and more dimensions are not always better, so match the model to the use case.</li>
            <li><strong>Sharding</strong>: partition the index by category, geography, or consistent hash, then fan the query out to shards and merge the top-K globally.</li>
            <li><strong>Freshness</strong>: new items need an embedding plus an incremental index insert, and a nightly batch rebuild trades latency against consistency compared to an online HNSW insert.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Semantic recall trades index build cost, memory, and approximate accuracy, so we state both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <p className="text-sm mt-3"><strong>Two-stage retrieval</strong> is the standard interview pattern: ANN returns 200 to 1000 cheap candidates, and a cross-encoder or learning-to-rank model reranks them to the top 10 to 20. Never run a cross-encoder on the full billion-item corpus.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Stale embeddings, cold-start, and hallucination from bad retrieval all need named mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📉 Recall Collapse (Under-Tuned ANN)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> IVF with nprobe=1 on a skewed cluster misses the true nearest neighbor, so users see irrelevant recommendations.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Benchmark recall@K on held-out queries, increase nprobe or HNSW ef_search, and A/B test recall against latency.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔄 Embedding Model Version Skew</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> The query is encoded with the v2 model while the index was built with v1, so distances are meaningless.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Dual-write during migration, add a version tag on index shards, and run a blue/green reindex before cutover.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💾 RAM Explosion at Scale</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> 1B x 768-dim x 4 bytes ≈ 3 TB raw vectors before HNSW graph overhead.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Product quantization (PQ), int8 scalar quantization, tiering the hot catalog in RAM with the cold catalog on disk (DiskANN), or sharding across nodes.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">RAG chatbots, product recommendations, and image similarity use vector search:</p>
          <ContentTable headers={["Production System", "Pattern", "Rationale"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Add vector DB when similarity search on embeddings is the core query pattern:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Reach for vector ANN when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>Semantic similarity</strong> matters more than exact keyword match (RAG, &quot;similar products&quot;).</li>
              <li><strong>Catalog &gt; 100K items</strong> where brute-force scan is too slow.</li>
              <li><strong>Cold-start content</strong>: embed item metadata such as title and tags for recommendations before interaction data exists.</li>
              <li><strong>Multimodal search</strong>: image and text live in a shared embedding space.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Skip vectors when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Exact match suffices (SKU lookup, user_id fetch), where a B-tree index wins.</li>
              <li>The corpus fits in memory for brute-force (under 50K vectors), where HNSW overhead is not justified.</li>
              <li>Interpretability is required, since &quot;why this result?&quot; is harder with dense vectors than with BM25 term overlap.</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Vector search connects to indexing, caching, and Applied AI interview patterns. The inverted indexes for sparse BM25 in <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing &amp; Query Optimization</Link> complement dense ANN indexes, and <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns</Link> let you cache hot query embeddings and top-K results for trending searches.</p>
          <p className="text-sm mb-2">On the problem side, the <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">Recommendation System</Link> combines two-tower embeddings with ANN candidate retrieval and a reranker, <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">Search Ranking (Learning to Rank)</Link> uses the ANN recall stage to feed an LTR reranker, the <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> chains chunk embeddings, vector DB retrieval, and LLM generation, and the <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link> builds a hybrid sparse and dense retrieval pipeline.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>HNSW Internals (Interview Sketch)</h3>
          <p className="text-sm">Hierarchical Navigable Small World builds a multi-layer graph. Layer 0 contains every vector with dense local links. Upper layers are subsamples with longer jumps. Search starts at the entry point in the top sparse layer, greedily moves to the nearest neighbor until stuck, drops to the next layer, repeats until layer 0, then expands a candidate list controlled by <code>ef_search</code>.</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>ef_construction</strong> (build time): higher values give better graph quality but a slower index build.</li>
            <li><strong>ef_search</strong> (query time): higher values give better recall but higher latency.</li>
            <li><strong>M</strong> (max neighbors per node per upper layer, with layer 0 typically allowing 2M): 16 to 48 is a common range, and a higher M means more RAM and better recall.</li>
          </ul>

          <h3>IVF + PQ Memory Math</h3>
          <p className="text-sm">IVF with 4096 centroids partitions vectors into clusters. At query time, probe the nearest <code>nprobe</code> centroids (for example, 32 of 4096) to search only about 0.8% of the corpus (32 / 4096, assuming balanced clusters). Product Quantization splits each 768-dim vector into 96 sub-vectors of 8 dims, each mapped to one of 256 centroids (1 byte each), which gives 96 bytes versus 3072 bytes raw (32x smaller, before the IVF and codebook overhead), with approximate distance via lookup tables.</p>

          <h3>Hybrid Sparse + Dense Retrieval</h3>
          <CodeBlock language="text" code={`# Reciprocal Rank Fusion (RRF), no score normalization needed
def rrf_score(rank_sparse, rank_dense, k=60):
    return 1/(k + rank_sparse) + 1/(k + rank_dense)

# Pipeline:
# 1. BM25 top-100 from Elasticsearch
# 2. ANN top-100 from Milvus/FAISS
# 3. Merge by doc_id, compute RRF, return top-20
# 4. Cross-encoder rerank top-20 to produce the final top-10`} />
          <p className="text-sm">Sparse retrieval catches exact entity names and SKUs, while dense retrieval catches paraphrases (where &quot;laptop&quot; matches &quot;notebook computer&quot;). The <Link prefetch={false} href="/system-design/problems/101-search-ranking-learning-to-rank" className="content-internal-link">Search Ranking (Learning to Rank)</Link> problem extends this with a learning-to-rank model on hand-crafted and embedding features.</p>

          <h3>RAG Chunking Strategy</h3>
          <p className="text-sm">For the <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> problem, split documents into 256 to 512 token chunks with 50-token overlap, embed each chunk, and store chunk_id mapped to (doc_id, offset, vector). At query time, retrieve the top-K chunks, dedupe by doc_id, and pass them to the LLM with citation metadata. Re-rank chunks with a cross-encoder before context assembly to reduce the hallucination surface.</p>

          <h3>FAISS Quick Reference</h3>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><code>IndexFlatL2</code>: exact brute force, used as the baseline for recall benchmarks.</li>
            <li><code>IndexIVFPQ</code>: IVF with PQ, for billion-scale under RAM constraints.</li>
            <li><code>IndexHNSWFlat</code>: HNSW without compression, giving the best recall and latency for RAM-rich deployments.</li>
            <li>GPU indexes (<code>GpuIndexIVFPQ</code>) for batch embedding ingestion and high-QPS serving.</li>
          </ul>
        </div>
      ),
    },
  ],
};
