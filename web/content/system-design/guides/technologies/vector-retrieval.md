A vector database stores lists of numbers that represent meaning, and finds the ones closest to yours. It is how a search for "cancel my plan" finds a page titled "Ending a subscription".

> **The answer in 30 seconds.** An embedding model turns text or images into vectors, and an approximate nearest neighbour index finds similar ones quickly. It trades a little accuracy for a lot of speed, so you measure recall. Filter by tenant and permission during the search, combine it with keyword search, and treat the index as derived data you can rebuild. If you have up to a few million vectors and already run PostgreSQL, start with `pgvector`.

## When to reach for it

| You need | Vector search gives you | Think twice when |
|---|---|---|
| Find text by meaning | Matches without shared words | Users search by order ID or exact name |
| Context for a language model (RAG) | The most related passages | The whole corpus fits in the prompt |
| "More like this" | Neighbours of an item | You have rich behaviour data for a recommender |
| Near-duplicate detection | Close vectors | A content hash finds exact copies |
| Exact filtering or counting | Very little | Use a database |

| Option | Choose it when |
|---|---|
| `pgvector` in PostgreSQL | Data already lives there, you want joins and transactions |
| Vector support in your search engine | You need keyword and vector search together |
| A dedicated vector database | Very large corpus, heavy query load, its own scaling |
| A library such as FAISS | Offline jobs, or you will build the service yourself |

## How it works

### Embeddings

A model maps each input to a fixed number of values, commonly a few hundred to a few thousand. Inputs with similar meaning land close together. "Close" is measured by cosine similarity, dot product or Euclidean distance. Use what the model was trained for. For vectors scaled to length one, all three rank results in the same order.

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE chunks (
  id            bigint PRIMARY KEY,
  tenant_id     bigint NOT NULL,
  document_id   bigint NOT NULL,
  doc_version   int    NOT NULL,
  model_version text   NOT NULL,
  content       text   NOT NULL,
  embedding     vector(768)
);

CREATE INDEX ON chunks USING hnsw (embedding vector_cosine_ops);

SELECT id, content
FROM   chunks
WHERE  tenant_id = 7 AND model_version = 'm2'
ORDER  BY embedding <=> $1
LIMIT  10;
```

`<=>` is cosine distance in `pgvector`. See [embeddings and ANN search](/system-design/core-concepts/35-vector-embeddings-and-ann-search).

### Why approximate

Exact search compares the query with every vector.

```
10 million vectors x 768 numbers = 7.7 billion multiply-adds per query
storage: 10M x 768 x 4 bytes     = about 31 GB before any index
```

That is too slow and costly at high query rates. An **approximate nearest neighbour** (ANN) index looks at a small fraction and finds most of the true neighbours.

Below roughly 100,000 vectors, or after a filter leaves only a few thousand, exact search is often fast enough and perfectly accurate. Say that.

### The two index families

**HNSW** links each vector to a few near neighbours in several layers. Upper layers are sparse and cover long distances, the bottom layer holds everything. A search starts at the top and walks greedily closer.

```diagram
 layer 2    A ----------------------- F          few points, long jumps
            |                         |
 layer 1    A --------- C ----------- F
            |           |             |
 layer 0    A --- B --- C --- D --- E F          every vector, short links
```

**IVF** groups vectors into clusters. A query compares with the cluster centres, then searches only the nearest few.

| | HNSW | IVF |
|---|---|---|
| Recall for the latency | Usually better | Good with enough probes |
| Memory | High: vectors plus graph links | Lower |
| Build | Slow | Faster, but needs training data |
| Adding data | Incremental | Fine until the clusters go stale |
| Main dial | `ef_search`: candidates explored | `nprobe`: clusters searched |

Turning the dial up gives better recall and higher latency. Pick it by measuring, not by habit. My default is HNSW until memory forces something else.

### Compression

| Technique | Size of a 768 dimension vector | Cost |
|---|---|---|
| Full 32-bit floats | 3,072 bytes | None |
| 8-bit scalar quantization | 768 bytes | Small recall loss |
| Product quantization | Often under 100 bytes | Larger recall loss, needs training |
| Binary | 96 bytes | Coarse, needs re-ranking |

The usual trick is two stages: search the compressed vectors for a few hundred candidates, then re-score those with the full vectors from disk.

### Filtering is the hard part

"Ten closest documents **that this user may see**."

| Approach | How | Problem |
|---|---|---|
| Post-filter | Take the nearest 100, drop the forbidden | If the user can see 1%, about one survives |
| Pre-filter then exact | Get allowed IDs, compare each | Slow when the allowed set is large |
| Filter during index search | Skip disallowed nodes while walking | Needs engine support, graph can fragment with strict filters |
| Separate index per tenant | Search only theirs | Many small indexes to manage |

My advice: partition or index per tenant where tenants are large, filter during search within a tenant, and fall back to exact search when the filter is very selective.

Never search everything and filter in the application afterwards. Besides losing results, text from another tenant can end up in logs, a re-ranker or a prompt. Check permission again on the final results, since the index may lag a revocation.

### A retrieval pipeline

```board
title: Ingest and query
docs [0,1] yellow: Source documents | versioned
chunk [1,1] white: Chunk and embed | retried safely
vec [2,0] green: Vector index | with tenant and version
kw [2,2] yellow: Keyword index | BM25
q [3,0] white: Query | embed and authorize
merge [3,1] blue: Fuse and re-rank | top 50 from each | check access

docs ..> chunk
chunk -> vec
chunk -> kw
q -> merge
merge -> vec
merge -> kw
```

**Chunking** matters more than the choice of database. Split along headings and paragraphs, a few hundred tokens each, with a little overlap. Too large and one vector blurs several topics. Too small and a passage loses its meaning. Keep the title and section with each chunk.

### Hybrid search

Embeddings are weak at exact strings such as error codes, product numbers and rare names. Keyword search is weak at paraphrase. Run both and merge by rank, because their scores are not comparable.

**Reciprocal rank fusion** adds `1 / (k + rank)` over the two lists, with `k` often 60:

```
chunk A: rank 1 keyword, rank 8 vector  = 1/61 + 1/68 = 0.0311
chunk B: rank 2 vector only             = 1/62        = 0.0161
A wins
```

A **cross-encoder** re-ranker can then read the query and each of the top 50 together. It is more accurate and too slow for the whole corpus. See [retrieval and ranking](/system-design/playbooks/retrieval-and-ranking) and [Elasticsearch](/system-design/technologies/elasticsearch-for-retrieval).

## Scaling and failure

### Sharding

Split by tenant when queries are per tenant, and each query hits one shard. Split randomly and every query goes to all shards, each returning its own top k to be merged. Replicas add query throughput.

Memory is the limit. Estimate it early:

```
50M chunks x (768 x 4 B vector + about 200 B graph links) = about 165 GB per copy
with 8-bit quantization: about 50 GB
```

### Freshness, updates and deletes

Embedding takes time, so new documents appear after a delay. State the target, such as one minute.

Feed the index from the source through a queue, and store the source version with each chunk so a late job cannot restore an old or deleted document. When a document changes, delete all its old chunks, since the new version may have fewer.

Graph indexes usually handle deletes by marking them. Many marks hurt recall and speed until the index is compacted or rebuilt.

### Changing the embedding model

Vectors from different models are **not comparable**, even with the same size. A model change means re-embedding everything into a new index.

1. Build the new index beside the old.
2. Send new documents to both.
3. Compare recall and answer quality on a test set.
4. Switch queries, and the query embedding model, together.
5. Keep the old index until you trust the new one.

### Measuring quality

**Recall@k** for the index: of the true top k found by exact search, how many did the ANN search return? Separately, measure whether retrieval finds the passage that actually answers the question, using labelled examples. A perfect index over a poor embedding still gives bad results.

## When not to use it

- Lookups by exact value, range or join. Use [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state).
- A keyword search already satisfies users.
- Results must be provably complete, such as legal discovery of every mention.
- The corpus is tiny. Compare everything, or put it all in the prompt.
- As the only copy of your documents.

See it applied in [semantic search](/system-design/problems/113-vector-database-semantic-search), [document question answering](/system-design/problems/111-document-qa-platform-rag) and [recommendations](/system-design/problems/48-recommendation-system).

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Vector search finds the nearest vectors" | It finds most of them, and I measure recall |
| "Filter the results after" | Filter during retrieval, then re-check |
| "Vectors replace keyword search" | Hybrid, fused by rank |
| "Just upgrade the model" | Re-embed into a new index and switch both sides together |
| "We need a vector database" | Give the vector count, then choose, often `pgvector` first |
| "RAG stops hallucination" | It supplies evidence, and the answer still needs citations and checks |

## 60-second recall

- **Idea:** meaning as vectors, similarity as distance.
- **Index:** HNSW for quality, IVF and quantization for memory.
- **Accuracy:** approximate, so measure recall.
- **Filter:** during search, per tenant.
- **Hybrid:** BM25 plus vectors, rank fusion, optional re-rank.
- **Operate:** versioned chunks, rebuild on model change.
- **Limit:** memory, roughly vectors times dimensions times four bytes.

:::depth Senior | Tuning HNSW | Three numbers, and one of them can change at query time.
`M` is how many links each vector keeps. More links improve recall, especially in high dimensions, and cost memory and build time. `ef_construction` is how many candidates are considered when inserting. Higher builds a better graph, slowly. `ef_search` is how many candidates a query explores. It must be at least the number of results you want, and you can change it per query.

In `pgvector` the defaults are 16, 64 and 40.

Tune like this. Take a few hundred real queries. Compute exact top 10 once by brute force. Then raise `ef_search` and record recall and 99th percentile latency at each step. Choose the smallest value that meets your recall target. Only if no value does, rebuild with a larger `M`.

Watch a filtering trap. If the filter is applied to the candidates the index returns, `ef_search` of 40 with a filter matching 10% leaves about 4 rows. Recent `pgvector` versions can keep scanning until enough rows pass. Otherwise raise `ef_search`, use a partial index, or partition by the filter column.
:::

:::depth Senior | Chunks are not documents | What you retrieve and what you show can differ.
Small chunks match precisely but give a language model too little context. A useful pattern indexes small passages and, when one matches, passes its surrounding section to the model. You keep a parent ID on each chunk.

Deduplicate by parent. Otherwise the top 10 can be ten overlapping pieces of one document, which wastes the context budget and hides other sources. Cap chunks per document.

Add to each chunk what a reader would need to understand it alone: document title, heading path and date. A sentence like "this is not supported" is useless once separated from its subject.

Keep the source location with every chunk so the answer can cite it and the user can check it. If the cited text has since changed, the version number tells you.

Tables, code and scanned pages need their own extraction. Retrieval quality problems often turn out to be parsing problems, so look at the actual stored chunks before changing models or databases.
:::

:::depth Staff | Very large corpora | When the graph no longer fits in memory.
At a billion vectors, full vectors in RAM cost terabytes before replication. You have three levers.

**Compress.** Keep quantized codes in memory and full vectors on SSD, re-scoring a short list. Disk-oriented graph indexes such as DiskANN are built around this and answer with a few SSD reads.

**Partition.** Route by tenant, language or category so a query searches a slice. Routing by vector cluster also works, but a query near a boundary must probe several shards, and clusters drift as data changes.

**Tier.** Keep recent or popular items in a fast in-memory index and the long tail in a cheaper one, then merge results.

Fan-out has a latency cost. With 40 shards, the query is as slow as the slowest, so set per-shard deadlines and accept partial results where the product allows, with a flag saying so.

Rebuilds become the operational problem. Re-embedding a billion chunks at 2,000 a second takes almost six days, plus GPU cost. Keep the extracted text so you do not have to parse originals again, and budget for two full indexes during a switch.
:::
