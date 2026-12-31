A database row store answers "which row has this key?" quickly. Search asks the opposite: which documents contain these words, and which of them are best? An inverted index is built for that question.

> **The answer in 30 seconds.** Break text into terms with an analyzer, keep a sorted list of document IDs for each term, merge those lists to find matches and rank them with BM25. Split the index by document across shards. Treat it as a derived copy that you can rebuild, and remember that a written document is not searchable until the next refresh.

## Why it matters

`LIKE '%word%'` has to read every document, so query time grows with the size of the corpus. An inverted index reads only the lists for the words in the query.

It appears in product search, log search, document question answering and typeahead. Interviewers probe whether you know what happens between "a user saves a document" and "a search finds it", and what sharding does to a query.

The index is a **derived read model**, not the authority. A database or object store owns the documents and the truth about deletion and permissions. A change log feeds index writes that are idempotent and check a version, so an old update cannot overwrite a newer one and the whole index can be rebuilt. The [search engine](/system-design/problems/12-search-engine) and [Elasticsearch cluster](/system-design/problems/117-elasticsearch-search-cluster) designs are built this way.

## How it works

### From documents to postings

Four short documents, after lowercasing and stemming:

```
D1  quick brown fox               length 3
D2  brown dog chase brown fox     length 5
D3  quick red fox                 length 3
D4  old brown dog                 length 3
```

The index maps each term to a **postings list**, sorted by document ID, holding the term frequency and, where needed, positions:

```
term    df   doc:tf[positions]
brown   3    D1:1[2]   D2:2[1,4]   D4:1[2]
chase   1    D2:1[3]
dog     2    D2:1[2]   D4:1[3]
fox     3    D1:1[3]   D2:1[5]     D3:1[3]
old     1    D4:1[1]
quick   2    D1:1[1]   D3:1[1]
red     1    D3:1[2]
```

`df` (document frequency) is how many documents contain the term. Sorted lists make queries cheap:

| Query | How | Result |
|---|---|---|
| `quick AND fox` | Two pointers, advance the smaller ID | D1, D3 |
| `quick OR dog` | Merge the two lists | D1, D2, D3, D4 |
| `"brown fox"` | AND, then require fox position = brown position + 1 | D1, D2 |
| `"quick fox"` | Same check | none, the words are never adjacent |

Start an AND with the rarest term, because it bounds the work.

Lists are stored as **gaps**: IDs 1, 5, 15, 22 become 1, 4, 10, 7, which compress well in blocks. **Skip pointers** let a merge jump ahead: with a skip every 1,000 entries, finding one ID in a million-entry list takes about a thousand skips and a short walk. **Block-Max WAND** extends this to ranked queries by skipping blocks that cannot reach the current top K.

### The analyzer decides what matches

| Step | Does | Example | Trap |
|---|---|---|---|
| Tokenise | Splits text | "The Foxes are Running" → The, Foxes, are, Running | Chinese and Japanese need segmentation, Korean needs morphology |
| Normalise | Lowercases, may fold accents | Foxes → foxes | Lossy, keep an exact field if case or accent matters |
| Stop words | May drop very common words | → foxes, running | "to be or not to be" vanishes, scoring can down-weight instead |
| Stem or lemmatise | Reduces to a root | → fox, run | Crude stemming merges unrelated words, lemmatising is better and costlier |

Use a **compatible analyzer at index and query time**. If indexing turns `running` into `run` and the query does not, the same word misses. Version the analyzer with the mapping and test round trips. Changing it usually means reindexing. Fields can differ on purpose: stemming for a title, exact match for a product code, edge n-grams for suggestions.

### Ranking with BM25

TF-IDF scores a term higher the more often it appears and the rarer it is. Raw term frequency lets 100 repeats crush 10. BM25 makes repeats count less and less, and adjusts for document length:

```
score(D,Q) = sum over query terms t of
             IDF(t) x  tf x (k1 + 1) / (tf + k1 x (1 - b + b x |D| / avgdl))

IDF(t)     = ln(1 + (N - df + 0.5) / (df + 0.5))
```

Usual starting values are `k1 = 1.2` and `b = 0.75`. The term-frequency factor approaches `k1 + 1 = 2.2` and never passes it. `b = 0` ignores length and `b = 1` applies it fully. The `1 +` keeps IDF positive for very common terms.

Query `brown dog` on the documents above, with `N = 4` and average length 3.5:

```
IDF(brown) = 0.3567        IDF(dog) = 0.6931
D4: each factor = 2.2 / (1 + 1.2 x (0.25 + 0.75 x 3/3.5)) = 1.0621
D4 = (0.3567 + 0.6931) x 1.0621               = 1.115
D2 = 0.3567 x 1.2271 + 0.6931 x 0.8508        = 1.027
D1 = 0.3567 x 1.0621                          = 0.379
```

D4 wins. D2 has "brown" twice, which helps less than double, and its longer length lowers both terms. Lucene 8 and later drop the constant `k1 + 1`, which shrinks every score without changing the order. Do not compare raw scores across engines, or across shards with different statistics.

### Writing: segments and refresh

```board
title: From write to searchable
group green Durable: write buffer tlog
group blue Searchable: seg merged

write [0,0] white: Indexing request | analyzed text
buffer [1,0] white: Memory buffer | not searchable yet
tlog [1,1] green: Translog | fsync before ack
seg [2,0] yellow: New segment | made by refresh | immutable, searchable
merged [3,0] yellow: Merged segment | drops deleted docs

write -> buffer
write -> tlog
buffer -> seg
seg ..> merged: merge
```

1. **Ingest.** Analyse, buffer the postings and record the operation in a recovery log.
2. **Refresh.** Turn the buffer into a new immutable segment and open it for search. The Elasticsearch default is about once a second on actively searched indices.
3. **Delete or update.** Mark the old document in a live-docs bitmap. An update is a delete plus an insert.
4. **Merge.** Copy live documents from several segments into a bigger one and reclaim space.

So an acknowledged write can be **durable but not yet searchable**. Say this whenever a user expects to find what they just saved.

A segment is a small complete index, and a query searches all of them. Immutability gives lock-free reads, good compression and memory mapping. The price is write amplification, since live documents are copied at each merge, and deletes that do not free space at once. A large backfill with a one second refresh creates thousands of tiny segments and merges fight queries for disk. Batch writes, lengthen the refresh interval while loading, throttle merges and force-merge indices that are now read-only. [Elasticsearch](/system-design/technologies/elasticsearch-for-retrieval) covers the operating side.

## Choosing and trade-offs

### Split by document or by term

| | By document (each shard indexes its own documents) | By term (each shard owns some words) |
|---|---|---|
| Query | One copy of every shard | Only shards with the query terms |
| Multi-term AND | Local, only top results cross the network | Long lists move between shards |
| Write | One shard | Every shard that owns one of its words |
| Popular word | Spread out | One hot shard |
| Losing a shard | Some documents go missing | Any query needing those words breaks |

**My advice:** split by document. The cost is that every query waits for every shard.

That wait matters. If each shard is slow 1% of the time, independently, the chance a query hits at least one slow shard is `1 − 0.99^n`: about 9.6% with 10 shards and 63.4% with 100. Use fewer, well-sized shards, route by tenant where queries allow it, cache popular results, and **hedge**: after a measured delay, send the same request to another replica. Set deadlines and a budget for hedges. Returning partial results keeps you up, but mark them as partial.

### Query, then fetch

```
client → coordinator (analyse once, check cache)
           │ scatter to one replica of every shard
      shard 0      shard 1      …      shard 99       each returns IDs and scores only
           └────────────┴───────┬───────┘
                                ▼ merge
                   top 1,000 candidates      stage 1: cheap, built for recall
                                ▼
                   re-ranker keeps 10        stage 2: costly, built for precision
                                ▼
                   fetch titles and snippets for those 10
```

Picking 1,000 results from 100 sorted lists with a heap costs about `1,000 x log2(100) ≈ 6,644` comparisons. Titles, highlights and permission-sensitive fields are fetched only for the final page.

The same funnel applies to models. Even 500 model scores per query at 100,000 queries a second is 50 million evaluations a second, so a heavy model never sees the whole corpus. Measure **Recall@K** for stage 1 and **NDCG@K** for the final order. A re-ranker cannot recover a document stage 1 missed. Keep a BM25-only fallback for when the model service fails.

Deep offset paging breaks the funnel: page 1,000 makes every shard produce, and the coordinator merge, a huge `from + size` window. Cap it and use `search_after` with a deterministic sort.

### Keywords, vectors or both

| | Keyword index | Vector search |
|---|---|---|
| Matches | Exact analysed terms | Meaning |
| Strong at | Codes, rare words, phrases, explainable matches | Paraphrase, different vocabulary |
| Weak at | Synonyms unless you add them | Exact tokens, opaque ranking |
| Cost | Postings and query CPU | Model inference and memory |
| Recall | Exact under the analyzer | Approximate |

BM25 scores have no upper bound and cosine similarity lives on another scale, so adding them is fragile. **Reciprocal rank fusion** uses positions: each list adds `1 / (60 + rank)`. A document second in keywords and first in vectors gets `1/62 + 1/61 ≈ 0.0325`. One that is first in keywords and absent from vectors gets `1/61 ≈ 0.0164`. Agreement wins. Use both only when queries need both exact tokens and meaning, or you double the freshness and operations work for little gain. See [vector search](/system-design/core-concepts/35-vector-embeddings-and-ann-search), [vector retrieval](/system-design/technologies/vector-retrieval) and [retrieval and ranking](/system-design/playbooks/retrieval-and-ranking).

### Choose from the query

| Query | Structure | Why |
|---|---|---|
| Ranked free text | Inverted index with BM25 | Reads only the query terms' lists |
| Product code, error code | Exact keyword field | Embeddings blur identifiers |
| Natural language concept | Vectors | No shared words needed |
| Suggestions per keystroke, under 50 ms | Top-K trie or edge n-grams | No scan of every match |
| Huge logs filtered by known labels | Label index plus compressed chunk scan | Skips indexing every token |
| Small corpus with transactional reads | Database full-text search | A separate system is not yet worth running |

Prefix search is its own problem. A trie that caches top suggestions at each node is fastest, a sorted term dictionary can find the range sharing a prefix, and edge n-grams turn prefixes into ordinary terms but inflate the index. Leading wildcards need reversed terms or n-grams and should be limited.

| Design | What search does | The limit to say |
|---|---|---|
| [Search engine](/system-design/problems/12-search-engine) | BM25 over document shards, about 1,000 re-ranked, hedged requests | Stage 1 fixes recall |
| [Typeahead](/system-design/problems/11-typeahead-autocomplete) | Trie with cached suggestions, immutable snapshots, trending overlay | Memory and rebuilds buy lookup time tied to prefix length |
| [Log search](/system-design/problems/41-log-aggregation-search) | Full-text index, or labels only | Labels only is cheap to ingest, slow for broad text |
| [Learning to rank](/system-design/problems/101-search-ranking-learning-to-rank) | Hybrid candidates, a tree model, then a cross-encoder | Measure each stage |
| [Vector database](/system-design/problems/113-vector-database-semantic-search) | Sparse plus dense, fused | Two indexes must stay in step |
| [Web crawler](/system-design/problems/13-web-crawler) | Pages in object storage, events drive idempotent indexing | Duplicate control decides what enters |

## Failure modes

Three failures are silent, so check for them.

| Failure | Symptom | Guard |
|---|---|---|
| Analyzer drift | Known documents stop matching | Version it, test round trips |
| Index and source drift | Deleted or stale items appear | Idempotent versioned writes, reconcile, rebuild |
| Per-shard statistics | The same document scores differently by shard | Precomputed global stats, or `dfs_query_then_fetch` with an extra round trip |

Also check permissions and deletion again when fetching, because the index lags the truth. A lost shard replica is a capacity problem. A lost shard with no replica means missing documents, which you restore from a snapshot or rebuild from the source. The [change data capture](/system-design/problems/102-cdc-pipeline) design shows how to keep the index fed, and [indexing and query optimisation](/system-design/core-concepts/10-indexing-and-query-optimization) covers the database side.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Use `LIKE` with an index" | A leading wildcard cannot use a B-tree, use an inverted index |
| "Elasticsearch is our database" | It is a derived copy of a source of truth |
| "Documents are searchable once saved" | After the next refresh |
| "More shards make it faster" | More shards raise the tail latency |
| "Add the BM25 and cosine scores" | Fuse ranks |
| "The re-ranker fixes quality" | Only for candidates that stage 1 found |

## 60-second recall

- **Structure:** term to sorted postings.
- **Analyzer:** same treatment for documents and queries.
- **BM25:** rare terms count more, repeats saturate, long documents are discounted.
- **Segments:** refresh makes visible, merge reclaims.
- **Shards:** by document, query all, mind the tail.
- **Funnel:** cheap recall, then costly precision.
- **Line to remember:** the index is a copy you can rebuild.

:::depth Senior | Reindexing with no downtime | An analyzer change means building a second index while the first keeps serving.
You want to add synonyms to a field at index time. Old segments were analysed the old way, so only a rebuild gives consistent results.

1. Create `products_v2` with the new mapping.
2. Send new changes to both indices, with the source version on every write.
3. Backfill v2 from the source of truth. Use version checks so an older backfill row cannot overwrite a newer live update.
4. Handle deletes. If a document is deleted while the backfill holds a copy, the backfill can bring it back. Keep a tombstone with its version until the backfill ends.
5. Compare counts and run sample queries.
6. Switch an **alias** from v1 to v2 in one atomic step.
7. Keep v1 receiving writes until you are sure, so switching back is possible.

The alias is the important habit: applications query `products`, never a versioned name. The cost is double storage and extra indexing load while both exist, so plan disk room. Some synonym changes can be applied at query time only, which avoids all of this, at the price of slower queries and some ranking oddities with multi-word synonyms.
:::

:::depth Senior | Sizing shards | Too many shards cost tail latency, too few cannot be moved or recovered quickly.
Assume 2 TB of primary index data and a common working range of 10 to 50 GB per search shard.

```
2,000 GB / 40 GB          = 50 primary shards
with 1 replica            = 100 shard copies, 4 TB
on 10 data nodes          = 10 copies each, 400 GB
```

Now check the query. Each search touches 50 shards, so by the formula above about 40% of queries see at least one 1-in-100 slow shard. If most searches are for one tenant, route by tenant ID and they touch one shard. Then watch for a tenant too large for one shard and give it its own index.

For logs, split by time instead: one index per day or per size limit. Queries for the last hour skip old indices, and expiry is a cheap index drop rather than millions of deletes.

The primary shard count of an index is fixed in practice. Changing it means splitting, shrinking or reindexing, so leave room for growth without creating hundreds of near-empty shards, each of which costs memory.
:::

:::depth Staff | Permissions in search | Filtering after ranking leaks information and returns short pages.
Each user sees only some documents. Three designs:

| Design | How | Cost |
|---|---|---|
| Filter in the index | Store allowed groups on each document, add a filter clause | A permission change means reindexing documents |
| Filter after retrieval | Fetch candidates, ask the permission service | Short or empty pages, extra calls |
| Separate index per tenant | Isolation by construction | Many small indices, cluster overhead |

A sound answer combines them. Filter by tenant through routing or separate indices, filter by group inside the query, and do a final check against the authority for the ten results you return.

The group filter handles bulk exclusion cheaply. The final check covers the gap after a revocation, before reindexing has caught up. Index **group** IDs rather than user IDs: adding a person to a team then changes their query and no documents.

Do not forget side channels. Result counts, facet numbers and autocomplete suggestions computed over unfiltered data can reveal that a document exists. A suggestion list built from everyone's titles is the usual leak.
:::
