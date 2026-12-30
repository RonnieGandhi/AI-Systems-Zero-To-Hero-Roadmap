# Designing and operating RAG over millions of documents

> Study notes · Applied AI & Agent Engineering · Chapter 2: Tool Use, Retrieval & RAG. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

At a few thousand documents almost any retrieval design appears to work. At millions, vectors strain memory, a full re-embedding takes hours or days, permissions differ per user, near duplicates crowd the results and a small failure rate becomes a steady stream of wrong answers. The design has to keep evidence findable, permitted and current while the corpus and the traffic keep moving.

## Mental model

There are two systems joined by a versioned index. An **offline pipeline** turns changing sources into searchable chunks. An **online service** turns a question into permitted evidence and then an answer. Evaluation closes the loop between them. Scaling one does not scale the other, and they fail differently.

## How it works

### Fix the requirements first

Write down corpus size and growth, change rate, query rate, latency target, freshness and deletion targets, the permission model, the languages involved and what a wrong or missing answer costs. These decide the architecture far more than the choice of vector database.

### Reference architecture

```mermaid
flowchart TB
    subgraph offline["Offline pipeline"]
        S["Sources"] --> P["Parse and chunk<br/>with permissions"]
        P --> E["Embed"]
    end
    E --> V[("Vector shards<br/>versioned")]
    P --> K[("Keyword index")]
    subgraph online["Online service (trusted)"]
        A["Authenticate and<br/>resolve groups"]
        R["Retrieve in parallel<br/>with filters"]
        X["Rerank"]
        C["Recheck access<br/>(never skipped)"]
        G["Generate with<br/>citations or abstain"]
    end
    U["User (untrusted)"] --> A
    A --> R
    V --> R
    K --> R
    R --> X
    X --> C
    C --> G
    G --> U
    R -.->|"vector shards down"| K
    R -.->|"reranker slow: skip"| C
    C -.->|"check unavailable"| N["Refuse"]
    G --> T["Traces and<br/>evaluation samples"]
```

### Corpus quality decides retrieval quality

Scale multiplies the flaws in the source material. Track parse success by file type, because a scanned or table-heavy document that yields empty or scrambled text is invisible to search without any error. Strip repeated headers, footers and navigation before chunking. Detect exact duplicates by content hash and near duplicates with a similarity sketch such as MinHash, then keep one canonical copy while remembering every location and permission it came from. Near duplicates are not identical, so a canonical copy must not inherit the combined permissions of the others. Collapse them at ingest only when their permissions match, and otherwise deduplicate at query time after the access filter. Carry status, owner and effective date so that drafts and superseded versions can be filtered out. When two permitted sources disagree, show both with dates and do not let the model pick silently.

### Index layout

Holding full precision vectors in memory with a graph index is simple and becomes expensive. Common alternatives keep compressed vectors in memory and full precision vectors on disk for rescoring, use a disk-oriented graph such as DiskANN, or tier by recency so that rarely queried data sits on cheaper storage. Partition by tenant where queries always name one. See [indexing, freshness and partitioning](../02-09-indexing-freshness-partitioning/README.md) for update and sharding mechanics.

### Query path

Run lexical and vector retrieval in parallel, fuse the lists, deduplicate, rerank a bounded candidate set and pass a few passages to the model, as described in [hybrid search](../02-04-hybrid-search-filtering/README.md) and [reranking](../02-06-reranking/README.md). Give every stage a deadline and a defined fallback:

| Stage fails | Degraded behaviour |
|---|---|
| Query planner | Search the original question |
| Vector search | Lexical results only, flagged |
| Reranker | First-stage order |
| Permission check | Refuse, never skip |
| Model provider | Return the permission-checked passages or a clear error |

### Permissions at scale

Store group identifiers on chunks and filter inside the retrievers. Because group membership and sharing can change faster than the index, recheck the few final candidates against the authoritative permission source before they enter the context. Answer and retrieval [caches](../02-07-semantic-caching/README.md) must be scoped by the same identity.

### Operating it

Treat chunking, embedding model, index parameters, reranker and prompt as one versioned release. Watch each stage separately: ingestion lag, probe freshness, recall on a fixed query set, candidates after filtering, stage latency, abstention rate and cost per answered question. When a user reports a bad answer, a trace must show the query, the retrieved ids and versions, the scores and the final context.

Roll out retrieval changes the way you roll out services. Build the new index or ranking beside the old one, send it a copy of live queries without using the answers, compare result overlap and latency, review the queries where they disagree most and only then move a small share of traffic. Keep the previous index, still receiving updates, until you are confident, because rebuilding it is not a fast rollback.

## Worked example

[SIMULATED] Assume 5 million documents, 8 chunks each, 1024-dimension vectors, 500 tokens and 2 KB of text per chunk, and 64 graph neighbour links of 4 bytes.

```text
chunks                     5,000,000 x 8          = 40 million
vectors, float32           40M x 4,096 bytes      = 163.84 GB
vectors, int8              40M x 1,024 bytes      =  40.96 GB
graph links                40M x 64 x 4 bytes     =  10.24 GB
chunk text                 40M x 2,000 bytes      =  80 GB
tokens to embed            40M x 500              =  20 billion
backfill at 1,000 chunks/s                        =  about 11 hours
two replicas               every resident figure doubles
```

[SIMULATED] Assume 50 queries per second, 50 candidates reranked and 6 passages sent with 1,000 tokens of other prompt content.

```text
rerank load     50 x 50                   = 2,500 pairs per second
model input     50 x (6 x 500 + 1,000)    = 200,000 tokens per second
```

Vector memory follows corpus size. Model input follows traffic and is often the first cost worth attacking, by sending fewer and better passages.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| In-memory full precision | Speed and recall | Memory cost |
| Compressed with rescoring | Far less memory | Extra disk reads, tuning |
| Shared index with filters | Efficiency | Filter correctness, noisy neighbours |
| Index per tenant | Isolation | Operational sprawl |
| More candidates and passages | Recall | Latency, model cost and distraction |
| Longer context instead of retrieval | Less pipeline | Cannot cover millions of documents per query |

Build the simplest version that meets the requirements, with evaluation and tracing from the start. Add compression, tiering and more shards when measurements of your own system call for them.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Quality drops after a bulk import | Near duplicates or boilerplate dominate | Source mix of retrieved chunks | Deduplicate at ingest, weight authority |
| Identical requests retrieve different passages | Replicas on different index versions | Version per replica in traces | Coordinated switch and version pinning |
| Latency collapses under load | Reranker or model saturated, unbounded queue | Stage queue times | Shed load, cap candidates, skip rerank |
| Restricted text surfaces | Stale permissions or unscoped cache | Permission version and cache scope | Late recheck and purge |
| Confident answers with weak evidence | No abstention path | Top scores and groundedness | Threshold on labelled data, allow "not found" |
| Costs outgrow usage | Context growth | Input tokens per answer over time | Fewer passages, compression of history |

## Build it yourself

Generate a hundred thousand synthetic documents with tenants and groups.

1. Build ingestion, two shards with two replicas each, hybrid retrieval, a reranker and a stub answerer that cites ids.
2. Record recall on a fixed query set and latency per stage under increasing load.
3. Inject failures: stop one shard, leave a replica on an old version, delay the reranker and revoke a user's group.
4. For each, check that the trace explains what happened and that nothing restricted is returned.

## Check your understanding

1. **What are the two systems in a RAG design?** The offline ingestion pipeline and the online query service.
2. **Why recheck permissions after retrieval?** The index can lag behind changes in the authoritative source.
3. **Why keep full vectors on disk with compressed ones in memory?** To cut memory while rescoring the best candidates accurately.
4. **What must never degrade open?** Authorisation. If it cannot be checked, refuse.
5. **Why version the retrieval configuration as a whole?** Chunking, embeddings, index and prompt interact, so a partial change cannot be reproduced.
6. **What grows with query rate and what with corpus size?** Model and reranker load follow traffic. Vector and text storage follow the corpus.

## Related topics

- [Vector retrieval, hybrid search and metadata-aware filtering](../02-04-hybrid-search-filtering/README.md)
- [Retrieval over large corpora: indexing, freshness and partitioning](../02-09-indexing-freshness-partitioning/README.md)
- [Bi-encoder retrieval and cross-encoder reranking](../02-06-reranking/README.md)
- [RAG evaluation: recall, precision, relevance and groundedness](../02-08-rag-evaluation/README.md)
- [Semantic caching and retrieval-result reuse](../02-07-semantic-caching/README.md)
- [Enterprise knowledge, research and information-synthesis agents](../08-02-enterprise-research-agents/README.md)

## Further reading

- Johnson, Douze and Jégou, "Billion-scale similarity search with GPUs", IEEE Transactions on Big Data.
- Subramanya et al., "DiskANN: Fast Accurate Billion-point Nearest Neighbor Search on a Single Node", NeurIPS 2019.
