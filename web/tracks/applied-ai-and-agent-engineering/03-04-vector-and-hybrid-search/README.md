# Vector and hybrid search: approximate indexes, filtered queries and score fusion

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A search for `ERR_4312 on export` returns generic export articles because the dense index blurred the code. A search for "get my money back" returns nothing useful from the keyword index because the documents say "refund". Then a tenant filter applied after the search yields an empty page although relevant documents exist. Good retrieval combines signals and applies hard constraints at the right stage.

## Mental model

Retrieval is candidate generation. Several imperfect searchers each propose documents, their lists are merged and a later stage orders the survivors. Two kinds of requirement behave differently: **relevance** is a score that can be traded off, while **permission, tenant and validity dates** are predicates that must hold for every result.

## How it works

### Lexical search

An inverted index maps each term to the documents containing it. BM25 is the usual scoring function:

```text
score(q, d) = sum over query terms t of
  IDF(t) x tf x (k1 + 1) / ( tf + k1 x (1 - b + b x len(d) / avg_len) )
```

Rare terms weigh more, repeated terms saturate and long documents are discounted. `k1` around 1.2 and `b` around 0.75 are common defaults. It excels at identifiers and names, provided the analyser does not split or stem them away, so test how your codes are tokenised.

### Dense search

Exact nearest neighbour search compares the query with every vector. Approximate indexes trade a little recall for much less work:

- **HNSW** walks a layered proximity graph. `M` sets the links per node and the search breadth (`efSearch` or `ef`) trades recall for latency.
- **IVF** clusters vectors and scans only the closest lists. `nprobe` sets how many.
- **Product quantisation** compresses vectors into short codes, often combined with IVF and followed by exact rescoring.

Measure index recall against exact search on your data. It can change as the corpus grows.

### Fusing the lists

BM25 scores are unbounded and cosine scores are bounded, so adding them directly lets one side dominate. Reciprocal rank fusion (Cormack et al.) ignores scores and uses positions:

```python
def rrf(rankings, k=60):
    scores = {}
    for ranking in rankings:                      # each is a list of ids, best first
        for rank, doc_id in enumerate(ranking, start=1):
            scores[doc_id] = scores.get(doc_id, 0.0) + 1.0 / (k + rank)
    return sorted(scores, key=scores.get, reverse=True)
```

A weighted sum of normalised scores can do better when you have labelled data to tune the weight. RRF is a robust starting point that needs none.

Each retriever should return many more candidates than you finally keep, because a passage ranked modestly by both can deserve a place near the top. Make sure each list names a chunk only once before fusing, and consider limiting how many chunks one document may contribute so that a single long file does not fill the list. Tune depth, `k` and any weights against labelled queries, per query type.

### Filtering

Decide which fields you will filter on before indexing: tenant, access groups, product, language, document status and effective dates. Keep them on each chunk, typed and indexed, so that a permission or status change can be applied as a metadata update without computing a new embedding.

| Strategy | How it works | Where it breaks |
|---|---|---|
| Post-filter | Search, then drop non-matching results | Selective filters leave too few or none |
| Pre-filter | Restrict the set, then search it exactly | Slow when the set is large |
| Filtered index search | Evaluate the predicate during traversal | Very selective filters can hurt recall or latency |

Some engines choose between these using estimated selectivity. Verify what yours does with your most restrictive filter.

Access control is a filter with stricter rules. Derive the principal's groups from the authenticated request, apply them inside every retriever and fail closed if they cannot be resolved. A prompt that asks the model to ignore documents the user may not see is not access control, because the text is already in the context.

```mermaid
flowchart TB
    subgraph client["Untrusted"]
        Q["Query text"]
    end
    subgraph service["Retrieval service (trusted)"]
        A["Resolve tenant and<br/>groups from session"]
        L["Lexical search<br/>with filter"]
        D["Vector search<br/>with filter"]
        F["Rank fusion"]
        R["Rerank and<br/>recheck permission"]
    end
    Q --> A
    A -->|"filter unresolved"| X["Fail closed"]
    A --> L
    A --> D
    L --> F
    D --> F
    F --> R
    R --> C["Context for the model"]
    D -.->|"index timeout"| P["Lexical only,<br/>flag degraded"]
    P -.-> F
```

## Worked example

[SIMULATED] Rank fusion with k = 60. Lexical returns A, B, C in that order. Vector search returns C, D, E, A.

```text
A = 1/61 + 1/64 = 0.0320
B = 1/62        = 0.0161
C = 1/63 + 1/61 = 0.0323
D = 1/62        = 0.0161

fused order: C, A, then B and D, then E
```

Agreement between retrievers beats a single high rank.

[SIMULATED] Post-filtering. A filter matches 1% of the corpus and the index returns the top 100 before filtering, assuming matches are spread independently of similarity.

```text
expected survivors        = 100 x 0.01 = 1
chance of zero survivors  = 0.99 ^ 100 = about 37%
```

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Lexical only | Exact terms, explainable, cheap updates | Misses paraphrase |
| Vector only | Paraphrase and cross-language matching | Weak on identifiers |
| Hybrid | Covers both | Two indexes to keep consistent |
| Higher `efSearch` or `nprobe` | Recall | Latency and CPU |
| Separate index per tenant | Strong isolation, simple filters | Many small indexes to operate |
| Shared index with filters | Efficient use of resources | Filter correctness and noisy neighbours |

Start hybrid if your content has codes, names or jargon. Partition physically when a filter is both mandatory and highly selective, such as tenant isolation.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Empty results with a filter | Post-filtering a selective predicate | Candidates before and after filtering | Filter inside search or partition |
| Identifier queries fail | Analyser splits the token | Tokens produced for the identifier | Keyword field for codes |
| One retriever dominates | Raw scores added together | Score ranges per retriever | Rank fusion or per-query normalisation |
| Recall falls as data grows | Fixed search breadth | Recall against exact search | Retune and monitor recall |
| User sees a restricted document | Stale permissions or filter skipped | Permission version on the chunk and code path | Recheck at read time and fail closed |
| Deleted document still returned | One index not updated | Both indexes for the id | Single ingestion pipeline with tombstones |

## Build it yourself

Index a synthetic corpus with a tenant field and product codes.

1. Implement BM25, vector search and rank fusion, and measure recall at 10 for each on labelled queries.
2. Split the query set into identifier, keyword and paraphrase groups and compare.
3. Inject a failure: apply the tenant filter after retrieval and count empty results for a small tenant.
4. Remove a user's group and confirm the next query no longer returns the protected chunks.

## Check your understanding

1. **Why not add BM25 and cosine scores?** Their scales differ and vary by query, so one can dominate arbitrarily.
2. **What does rank fusion use?** Only each document's position in each list.
3. **When does post-filtering fail?** When the filter is selective, because few of the top candidates survive.
4. **Why is a filtered graph search tricky?** Excluding most nodes can leave poorly connected paths to the matching ones.
5. **Where must access control be enforced?** In retrieval, before content reaches the model.
6. **Which queries favour lexical search?** Those with rare exact tokens such as codes and names.

## Related topics

- [Embedding models, similarity geometry and re-embedding migrations](../03-03-embeddings-and-similarity/README.md)
- [Two-stage ranking with bi-encoders and cross-encoders](../03-07-reranking/README.md)
- [Query understanding: rewriting, decomposition and source routing](../03-05-query-rewriting-routing/README.md)
- [Freshness, deletion propagation and partitioning at corpus scale](../03-09-freshness-and-partitioning/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)

## Further reading

- Robertson and Zaragoza, "The Probabilistic Relevance Framework: BM25 and Beyond", Foundations and Trends in Information Retrieval, 2009.
- Cormack, Clarke and Büttcher, "Reciprocal Rank Fusion outperforms Condorcet and Individual Rank Learning Methods", SIGIR 2009.
- Malkov and Yashunin, "Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs", IEEE TPAMI.
- Jégou, Douze and Schmid, "Product Quantization for Nearest Neighbor Search", IEEE TPAMI, 2011.
