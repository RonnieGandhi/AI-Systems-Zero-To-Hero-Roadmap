An embedding turns a piece of text or an image into a list of numbers, so that things with similar meaning sit close together. Search then becomes "find the nearest points". Doing that exactly over millions of points is expensive, so you accept a very good approximation.

> **The answer in 30 seconds.** Embed documents and queries with the same model, index the vectors with an approximate nearest neighbour (ANN) structure such as HNSW or IVF, apply permission and metadata filters as part of the search, merge in keyword results for exact terms, and rerank the top few. Measure recall against exact search on your own data.

## Why it matters

Semantic search, document question answering, recommendations and duplicate detection all use this pipeline. Interviewers listen for whether you see it as a pipeline with quality targets, or just say "add a vector database".

That phrase names no task. A model trained to match questions with passages, one trained on product co-purchases and one trained to spot duplicates produce very different neighbourhoods. A high similarity score also says nothing about whether a result is true, permitted or useful to the business.

Decide how you will judge results before you tune anything: a set of sample queries, the documents that should come back, who is allowed to see what, and how fresh results must be. Then measure **recall@K** (how many of the true top K your index returned) against an exact scan, and also the ranking or answer quality the user actually sees.

The [Vector Database](/system-design/problems/113-vector-database-semantic-search) and [Document QA](/system-design/problems/111-document-qa-platform-rag) designs are built on this.

## How it works

### The query path

```board
title: From query to ranked results
group green Vector path: embed ann filter
group blue Ranking: fuse rerank

api [0,0] white: Search API | knows user and tenant
embed [1,0] blue: Embedding model | same version as index
ann [2,0] yellow: ANN index | filtered search | top 100
filter [3,0] yellow: Metadata and ACL | tenant, locale, rights
kw [1,1] yellow: Keyword index | BM25 top 100
fuse [2,1] white: Rank fusion | merge by document id
rerank [3,1] blue: Reranker | cross-encoder | keeps top 10

api -> embed
embed -> ann
filter -> ann
api -> kw
kw -> fuse
ann -> fuse
fuse -> rerank
```

Take the query "wireless noise cancelling headphones". The model returns a vector of, say, 768 numbers. The index returns close documents with scores such as 0.91 and 0.87. Keyword search finds exact matches on the same words. The two lists are merged and the best few are reranked.

### Versions are part of the data

Queries and documents must come from a compatible model space. Store with every index:

```
model_id, model_revision, preprocessing and chunking version,
normalisation, distance metric, dimension
```

A query encoded with model v2 cannot be compared with a corpus encoded with v1, even if both produce 768 numbers. Nothing errors. The results are just wrong.

### Distance metrics

| Metric | Formula | Use it when |
|---|---|---|
| Cosine similarity | `a·b / (‖a‖‖b‖)` | Direction matters, common for text. Normalise once and use dot product |
| Inner product | `a·b` | The model was trained for it |
| Squared L2 | `‖a−b‖²` | The model was trained on Euclidean distance. No square root needed to rank |

For vectors of length 1, `‖a−b‖² = 2 − 2(a·b)`, so all three give the same order. On unnormalised vectors they do not, because dot product also rewards length. Use what the model expects, in both the index and the query.

### Memory sets the design

```
1 billion vectors x 768 dimensions x 4 bytes (float32) = 3.072 TB
```

That is before IDs, metadata, graph links, centroid lists, allocator overhead and replicas. Storing each number as int8 cuts it about four times, but needs calibration and a quality test. More dimensions are not automatically better. Compare task quality, embedding latency and memory on your corpus, because a smaller model often does as well.

### The index choices

| Index | How it works | Good | Cost |
|---|---|---|---|
| Flat (exact) | Compare with every vector, work grows with vectors times dimensions | Perfect recall, simple, great for small sets and as ground truth | Too slow at large scale |
| HNSW | Walk a layered graph of near neighbours | High recall at low latency, inserts as you go | Memory hungry, slow to build |
| IVF | Cluster vectors, search only the nearest clusters | Tunable, works with compression and disk | Needs training, skewed clusters hurt |
| Scalar or product quantisation | Store short approximate codes | Far less memory | Lower ranking quality, often needs a rerank |

**HNSW.** Every vector sits in the bottom layer. A random few also sit in higher layers, which act as express lanes. A search starts at the top, jumps greedily toward the query, drops a layer, and at the bottom keeps a wider candidate list.

```
layer 2   A ──────────────────── B          few nodes, long jumps
          │                      │
layer 1   A ────── C ────── D ── B
          │        │        │    │
layer 0   A ─ e ─ C ─ f ─ g ─ D ─ h ─ B    every vector, short links
```

- `ef_search`: size of that candidate list at query time. Higher means better recall and more latency.
- `M` and `ef_construction`: links per node and effort at build time. Higher means better graph quality, more memory and slower builds.

Updates and deletes need real index maintenance. Changing a metadata flag does not repair the graph.

**IVF.** Cluster the vectors around coarse centroids and, at query time, read only the `nprobe` closest lists. With 4,096 balanced lists and `nprobe = 32` you look at 32 / 4,096, about 0.8% of the data. Real lists are uneven, so the true fraction varies. If the true neighbour sits in a list you skipped, it is lost.

**Product quantisation (PQ).** Cut each vector into small pieces and replace each piece with the ID of the nearest entry in a codebook.

```
768 dimensions / 8 per piece   = 96 pieces
96 pieces x 1 byte             = 96 bytes per vector
3,072 bytes / 96 bytes         = 32x smaller
```

That excludes IDs, metadata, codebooks and any full-precision copy kept for reranking.

## Choosing and trade-offs

**My advice:** start with exact search while the set you scan is small, say up to a few hundred thousand vectors. Then use HNSW if it fits in memory. Move to IVF with PQ, or a disk-based graph such as DiskANN, when memory cost dominates.

### Filtering is correctness, not decoration

Tenant, locale, catalogue, freshness and access rights are filters on the search itself.

| Approach | How | Where it fails |
|---|---|---|
| Pre-filter | Restrict candidates, then search | A very selective filter can break graph traversal or make it slow |
| Post-filter | Search, then discard mismatches | Returns fewer than K when few documents match |
| Filtered traversal or partitions | The engine checks filters while walking, or keeps separate indexes | Engine-specific, partitions can be tiny or skewed |

If 1% of documents match and you ask for exactly K candidates before filtering, you will rarely get K back. Fetching `K x 2` guarantees nothing. Size the oversampling from the real selectivity and test it. When a filter leaves only a few thousand vectors, an exact scan over them beats any clever index.

Removing forbidden results after the search also risks leaking that they exist through timing or result counts. Keep permission data fresh. A fast index with day-old access rules is a security bug.

Benchmark recall and latency **with your real filters**, not on the unfiltered corpus. [Vector retrieval](/system-design/technologies/vector-retrieval) compares what engines do for you here.

### Hybrid search and reranking fix different errors

Dense vectors catch paraphrase and intent. BM25 keyword scoring catches exact names, product codes and rare identifiers. Their raw scores are on different scales, so adding them needs calibration. **Reciprocal rank fusion** uses only positions:

```
RRF(d) = sum over each ranking r of  1 / (k + rank_r(d))      k ≈ 60 is common

doc X: rank 1 in BM25, rank 20 in vectors  →  1/61 + 1/80  = 0.0289
doc Y: rank 3 in both                      →  1/63 + 1/63  = 0.0317
```

A full pipeline:

1. **Retrieve** candidates independently, for example BM25 top 100 and ANN top 100, with filters applied to both.
2. **Fuse** by stable document ID and merge chunks that cover the same source text.
3. **Rerank** tens or a few hundred with a cross-encoder, which reads the query and candidate together. It is more precise and far too expensive for the whole corpus.
4. **Assemble** the final set with business rules, diversity, recency, a token budget and citation details.

[Elasticsearch](/system-design/technologies/elasticsearch-for-retrieval) can serve both kinds of retrieval. Add a second engine only for a capability or scale need you have measured. [Retrieval and ranking](/system-design/playbooks/retrieval-and-ranking) and the [search ranking](/system-design/problems/101-search-ranking-learning-to-rank) design take it further into learned ranking.

### Document question answering is a document lifecycle

- **Chunk along the structure** of the document where you can. 256 to 512 tokens with some overlap is a starting experiment, not a law.
- **Keep with each chunk:** `document_id`, revision, source offsets, heading path, access list and embedding version. Citations and deletion depend on them.
- **Index asynchronously**, and publish a new revision to readers only when all its chunks are ready.
- **On update,** delete the vectors that no longer correspond to text.
- **On delete,** remove the source text, metadata, every vector copy and any cached answers that must go. Hiding it in search is not deletion.

To change models, build a second index, backfill it, write new documents to both, compare quality, then switch queries. Never mix two models in one index. Cache query embeddings and results only under keys that include the tenant, with a freshness limit. Retrieval does not guarantee that a generated answer is grounded in what you retrieved.

## Failure modes

| What breaks | What you see | Recovery |
|---|---|---|
| Silent recall loss | Answers get worse, no errors | Replay sample queries against exact search, tune `ef_search`, `nprobe`, quantisation and filters together |
| Mixed model versions | Nonsense neighbours | Version the index and reject mismatched queries |
| Hot shard | One tenant or category overloads a node | Hash documents across shards, or give the large tenant its own replicas |
| Index lost or corrupt | Search unavailable | Rebuild from source documents and embedding manifests |
| Embedding jobs failing or slow | New uploads not found | Alert on indexing lag and failed jobs |
| Stale permissions | Users see revoked content | Check rights against the authority before returning |

**Sharding** cuts memory per node and adds work. Each shard must return its own top K, and you merge them. Asking K in total across shards is wrong. Sharding also brings uneven load, partial failures and harder filtered recall. **Replicas** add query capacity and availability and multiply memory and update work. Hash distribution spreads vectors but every query still hits every shard, so a popular query stays expensive.

The vector index is normally derived data. Keep the sources so you can rebuild it. A nightly rebuild is cheap to run and useless if new uploads must be searchable at once. Managed services remove some operations, not model versioning, access control, evaluation or recovery design.

For applications, see candidate generation in the [recommendation system](/system-design/problems/48-recommendation-system) and hybrid retrieval in the [search engine](/system-design/problems/12-search-engine).

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "We add a vector database" | Name the model, the metric, the index and the recall target |
| "Cosine score 0.9 means correct" | Similarity is not truth or permission |
| "Filter the results afterwards" | Filter inside the search, or oversample from measured selectivity |
| "Vectors replace keyword search" | Keep BM25 for codes and names, fuse the two |
| "Rerank everything with a large model" | Rerank a bounded candidate set |
| "Upgrade the model in place" | Build a new versioned index and switch |

## 60-second recall

- **Same space:** one model version for queries and documents.
- **Memory:** vectors x dimensions x 4 bytes, then overhead and replicas.
- **HNSW:** graph, fast and accurate, memory heavy, tune `ef_search`.
- **IVF and PQ:** probe some clusters, store short codes, trade recall for memory.
- **Filters:** part of correctness, test recall with them on.
- **Pipeline:** retrieve, fuse, rerank, assemble.
- **Line to remember:** measure recall against exact search.

:::depth Senior | Sizing an index for 100 million chunks | The arithmetic decides between one machine, a cluster and compression.
Assume 100 million chunks and 768 float32 dimensions.

```
raw vectors     100M x 3,072 bytes          = 307 GB
HNSW links      100M x about 150 bytes      = 15 GB     (assumes M = 16)
with overhead                                 about 350 GB
two replicas                                  about 700 GB
```

That is several large-memory nodes. Two alternatives:

| Option | Memory per copy | Price you pay |
|---|---|---|
| int8 values | about 77 GB plus links | Small recall loss, measure it |
| PQ 96 bytes | about 10 GB plus lists | Larger recall loss, rerank with full vectors from SSD |

With PQ, fetch perhaps 200 candidates by approximate distance, then read their full vectors from disk and re-score exactly. 200 random SSD reads run in parallel add a few milliseconds and recover much of the lost recall.

Also ask how many vectors one query really searches. If every query is limited to one tenant with 50,000 chunks, you do not have a 100 million vector problem. You have many small exact scans, which are simpler, fully accurate and easy to filter.
:::

:::depth Senior | Tuning HNSW without guessing | Plot recall against latency and pick a point.
Take 1,000 real queries. Run exact search once to get the true top 10 for each. Then run the index at several `ef_search` values:

| ef_search | recall@10 | p99 latency |
|---|---|---|
| 20 | 0.86 | 4 ms |
| 80 | 0.96 | 9 ms |
| 320 | 0.99 | 30 ms |

These figures are illustrative, but the shape is typical: the last few points of recall cost the most. Choose from the product need. If a reranker reads the top 100 anyway, what matters is recall@100, and a lower setting may be enough.

If the curve flattens below your target, `ef_search` is not the limit. Rebuild with a larger `M` or `ef_construction`, or check whether quantisation or a selective filter is losing the results. Re-run this after large ingests and many deletes. Graph quality drifts, and deleted entries that are only marked still cost traversal work until compaction.
:::

:::depth Staff | Migrating an embedding model live | Two indexes, one switch, and a way back.
A better model arrives and you have 200 million chunks.

1. Create index v2 with its own version record. Do not touch v1.
2. Start dual writes: new and changed chunks are embedded with both models. Deletes go to both, or deleted documents come back after the switch.
3. Backfill v2 from source text. At an assumed 2,000 chunks a second, 200 million takes about 28 hours. Throttle it so live indexing keeps its share of the model capacity.
4. The backfill must not overwrite a newer revision that dual write already stored. Write with a revision check.
5. Compare offline on your labelled queries, then shadow live queries against v2 and look at disagreements.
6. Shift query traffic gradually. The query encoder and the index switch together, as one setting.
7. Keep v1 and dual writes until you are sure, then delete v1.

You pay double storage and double embedding cost during the overlap. Budget it up front. The tempting shortcut of re-embedding in place leaves a mixed index where scores from two spaces are compared, and there is no clean rollback from it.
:::
