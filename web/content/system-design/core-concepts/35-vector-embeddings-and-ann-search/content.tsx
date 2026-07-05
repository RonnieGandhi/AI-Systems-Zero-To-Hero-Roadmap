import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Vector Embeddings & ANN Search";
export const summary = "Dense vector embeddings capture semantic meaning; approximate nearest neighbor (ANN) indexes like HNSW and IVF make billion-scale similarity search feasible — the retrieval backbone of recommendations, semantic search, and RAG.";

const tableSimilarityMetrics = [
  {
    metric: "Cosine similarity",
    formula: "dot(a,b) / (||a|| × ||b||)",
    when: "Default for normalized text embeddings; scale-invariant direction match",
  },
  {
    metric: "Dot product",
    formula: "Σ aᵢ × bᵢ",
    when: "When vectors are pre-normalized; fastest on SIMD/GPU",
  },
  {
    metric: "L2 (Euclidean) distance",
    formula: "√Σ(aᵢ − bᵢ)²",
    when: "Image embeddings, geographic coords; equivalent to cosine if normalized",
  },
];

const tableAnnIndexes = [
  {
    index: "HNSW (Hierarchical NSW)",
    mechanic: "Multi-layer proximity graph; greedy search from top layer down",
    tradeoff: "Best recall/latency balance; high RAM; slow to build",
  },
  {
    index: "IVF (Inverted File)",
    mechanic: "K-means clusters → probe nearest centroids only",
    tradeoff: "Lower memory; tunable nprobe recall vs speed tradeoff",
  },
  {
    index: "Product Quantization (PQ)",
    mechanic: "Compress vectors into sub-codebooks",
    tradeoff: "10–50× memory savings; approximate distances; pairs with IVF",
  },
  {
    index: "FAISS / Milvus / Pinecone",
    mechanic: "Production libraries combining HNSW + IVF + PQ + GPU",
    tradeoff: "Managed vs self-hosted ops tradeoff",
  },
];

const tableTradeoffs = [
  {
    benefit: "**Semantic retrieval** — finds conceptually similar items even when keywords do not match",
    cost: "**Embedding drift** — model updates invalidate stored vectors; reindex cost is non-trivial",
  },
  {
    benefit: "**Sub-100ms ANN at billion scale** — HNSW/IVF avoids brute-force O(n) scan",
    cost: "**Approximate recall** — tuning required; 95% recall may miss the best match",
  },
];

const tableUsage = [
  {
    system: "Spotify / Netflix recommendations",
    pattern: "User + item embeddings → ANN candidate retrieval → rerank",
    rationale: "Retrieve top-500 similar items in milliseconds; ML reranker scores final 20.",
  },
  {
    system: "RAG document QA",
    pattern: "Chunk embeddings in vector DB → top-K retrieval → LLM context",
    rationale: "Semantic search finds relevant paragraphs keyword search misses.",
  },
  {
    system: "E-commerce search",
    pattern: "Hybrid BM25 + dense vector with score fusion",
    rationale: "Sparse catches exact SKUs; dense catches synonyms and intent.",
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
              <p className="text-sm mt-1">A fixed-length dense vector (typically 256–1536 floats) produced by a neural embedding model that maps text, images, or user behavior into a semantic space where similar items are geometrically close.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Enable similarity search — &quot;find items most like this query&quot; — at scale using approximate nearest neighbor (ANN) indexes instead of brute-force comparison.</p>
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
          <p className="text-sm text-muted mb-2">Embeddings turn &quot;find similar meaning&quot; into &quot;find nearest points in high-dimensional space.&quot; ANN indexes trade perfect accuracy for speed — interview answer: retrieve candidates with ANN, rerank with a heavier model.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📐 Embedding</p>
              <p className="text-xs mt-1">Model encodes input → float vector. Same model version must encode query and corpus for meaningful distance.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔍 ANN search</p>
              <p className="text-xs mt-1">Graph (HNSW) or cluster-probe (IVF) skips most vectors; returns top-K approximate neighbors in sub-linear time.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔀 Hybrid retrieval</p>
              <p className="text-xs mt-1">Combine sparse BM25 (keyword) + dense vector scores — weighted sum or reciprocal rank fusion (RRF).</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say &quot;approximate&quot; loudly — ANN indexes (HNSW, IVF) sacrifice perfect recall for latency. Mention embedding model choice, re-ranking with a cross-encoder, and hybrid search (BM25 + vectors) for production quality.</p>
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
          <p className="text-sm mb-2">Vector search finds nearest neighbors in embedding space — core to RAG, recommendations, and semantic search. Three lenses:</p>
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
          <p className="text-sm">Walk RAG retrieval as interview steps. <strong>Step 1 — Embed:</strong> chunk documents, generate vectors via embedding model. <strong>Step 2 — Index:</strong> insert into ANN index (HNSW, IVF). <strong>Step 3 — Query:</strong> embed user question, k-NN search returns top-k chunks. <strong>Step 4 — Augment:</strong> inject chunks into LLM prompt context. <strong>Step 5 — Filter:</strong> metadata pre-filter before ANN to reduce search space.</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Cosine similarity computation</h3>
          <CodeBlock language="python" code={`import numpy as np

def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
    return np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b))

# Pre-normalize vectors at index time → cosine == dot product (faster ANN)
def normalize(v: np.ndarray) -> np.ndarray:
    return v / np.linalg.norm(v)

# Hybrid score (common interview pattern)
final_score = 0.3 * bm25_score + 0.7 * cosine_sim`} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Separate embedding generation (batch/offline) from query-time ANN — say HNSW for low-latency recall and mention metadata filters before vector search.</p>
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
          <p className="text-sm mb-2">HNSW vs IVF, cosine vs dot product, dimension trade-offs — we compare:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Similarity metrics</strong> — pick one and stay consistent across index and query:</li>
          </ul>
          <ContentTable headers={["Metric", "Formula", "When to Use"]} rows={tableSimilarityMetrics} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>ANN index families</strong> — the index choice drives latency, memory, and recall:</li>
          </ul>
          <ContentTable headers={["Index", "Mechanic", "Tradeoff"]} rows={tableAnnIndexes} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Dimensionality</strong>: 384–768 common for sentence transformers; 1536 for OpenAI ada; higher dims ≠ always better — match model to use case.</li>
            <li><strong>Sharding</strong>: partition index by category, geography, or consistent hash; fan-out query to shards, merge top-K globally.</li>
            <li><strong>Freshness</strong>: new items need embedding + incremental index insert; batch nightly rebuild vs online HNSW insert trade latency vs consistency.</li>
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
          <p className="text-sm mb-2">Semantic recall trades index build cost, memory, and approximate accuracy — we state both:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <p className="text-sm mt-3"><strong>Two-stage retrieval</strong> is the standard interview pattern: ANN returns 200–1000 cheap candidates; a cross-encoder or learning-to-rank model reranks to top 10–20. Never run a cross-encoder on the full billion-item corpus.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Stale embeddings, cold-start, and hallucination from bad retrieval — we name mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📉 Recall Collapse (Under-Tuned ANN)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> IVF with nprobe=1 on a skewed cluster misses the true nearest neighbor; users see irrelevant recommendations.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Benchmark recall@K on held-out queries; increase nprobe or HNSW ef_search; A/B test recall vs latency.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔄 Embedding Model Version Skew</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Query encoded with v2 model, index built with v1 — distances are meaningless.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Dual-write during migration; version tag on index shards; blue/green reindex before cutover.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">💾 RAM Explosion at Scale</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> 1B × 768-dim × 4 bytes ≈ 3 TB raw vectors before HNSW graph overhead.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Product quantization (PQ), int8 scalar quantization, tier hot catalog in RAM + cold on disk (DiskANN), or shard across nodes.</p>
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
              <li><strong>Cold-start content</strong> — embed item metadata (title, tags) for recommendations before interaction data exists.</li>
              <li><strong>Multimodal search</strong> — image + text in shared embedding space.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Skip vectors when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Exact match suffices (SKU lookup, user_id fetch) — B-tree index wins.</li>
              <li>Corpus fits in memory for brute-force (&lt; 50K vectors) — HNSW overhead not justified.</li>
              <li>Interpretability required — &quot;why this result?&quot; is harder with dense vectors than BM25 term overlap.</li>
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
          <p className="text-sm mb-2">Vector search connects to data serialization, stream ingestion, and Applied AI interview patterns:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>#10 Indexing &amp; Query Optimization</strong> — inverted indexes for sparse BM25 complement dense ANN indexes.</li>
            <li><strong>#12 Caching Patterns</strong> — cache hot query embeddings and top-K results for trending searches.</li>
            <li><strong>#48 Recommendation System</strong> (problem) — two-tower embeddings + ANN candidate retrieval + rerank.</li>
            <li><strong>#101 Search Ranking (Learning to Rank)</strong> (problem) — ANN recall stage feeding LTR reranker.</li>
            <li><strong>#111 Document QA Platform (RAG)</strong> (problem) — chunk embeddings, vector DB retrieval, LLM generation.</li>
            <li><strong>#12 Search Engine</strong> (problem) — hybrid sparse + dense retrieval pipeline.</li>
          </ul>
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
            <li><strong>ef_construction</strong> (build time): higher → better graph quality, slower index build.</li>
            <li><strong>ef_search</strong> (query time): higher → better recall, higher latency.</li>
            <li><strong>M</strong> (max neighbors per node): 16–48 typical; higher M → more RAM, better recall.</li>
          </ul>

          <h3>IVF + PQ Memory Math</h3>
          <p className="text-sm">IVF with 4096 centroids partitions vectors into clusters. At query time, probe the nearest <code>nprobe</code> centroids (e.g., 32 of 4096) — search only ~1% of the corpus. Product Quantization splits each 768-dim vector into 96 sub-vectors of 8 dims, each mapped to one of 256 centroids (1 byte each) → 96 bytes vs 3072 bytes raw, with approximate distance via lookup tables.</p>

          <h3>Hybrid Sparse + Dense Retrieval</h3>
          <CodeBlock language="text" code={`# Reciprocal Rank Fusion (RRF) — no score normalization needed
def rrf_score(rank_sparse, rank_dense, k=60):
    return 1/(k + rank_sparse) + 1/(k + rank_dense)

# Pipeline:
# 1. BM25 top-100 from Elasticsearch
# 2. ANN top-100 from Milvus/FAISS
# 3. Merge by doc_id, compute RRF, return top-20
# 4. Cross-encoder rerank top-20 → final top-10`} />
          <p className="text-sm">Sparse catches exact entity names and SKUs; dense catches paraphrases (&quot;laptop&quot; ↔ &quot;notebook computer&quot;). Problem <strong>#101</strong> extends this with a learning-to-rank model on hand-crafted + embedding features.</p>

          <h3>RAG Chunking Strategy</h3>
          <p className="text-sm">For problem <strong>#111</strong>: split documents into 256–512 token chunks with 50-token overlap; embed each chunk; store chunk_id → (doc_id, offset, vector). At query time, retrieve top-K chunks, dedupe by doc_id, pass to LLM with citation metadata. Re-rank chunks with a cross-encoder before context assembly to reduce hallucination surface.</p>

          <h3>FAISS Quick Reference</h3>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><code>IndexFlatL2</code> — exact brute force; baseline for recall benchmarks.</li>
            <li><code>IndexIVFPQ</code> — IVF + PQ; billion-scale with RAM constraints.</li>
            <li><code>IndexHNSWFlat</code> — HNSW without compression; best recall/latency for RAM-rich deployments.</li>
            <li>GPU indexes (<code>GpuIndexIVFPQ</code>) for batch embedding ingestion and high-QPS serving.</li>
          </ul>
        </div>
      ),
    },
  ],
};
