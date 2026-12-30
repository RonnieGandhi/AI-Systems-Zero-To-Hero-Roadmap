# Retrieval over large corpora: indexing, freshness and partitioning

> Study notes · Applied AI & Agent Engineering · Chapter 2: Tool Use, Retrieval & RAG. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A policy changed this morning and the assistant still quotes yesterday's version. A document was deleted and keeps appearing in answers. A new embedding model needs a full rebuild while the old index must keep serving. Once a corpus is large and changing, retrieval quality is as much a data consistency problem as a ranking problem.

## Mental model

The index is a **materialised view** of the source of truth. It is derived, it lags and it can be rebuilt. Three questions follow: how far behind is it allowed to be, how is it rebuilt without downtime and how is it split across machines.

## How it works

### The ingestion pipeline

Changes arrive through events, change data capture or periodic reconciliation. Workers parse, chunk, embed and write. Because events can be duplicated and reordered, make every step idempotent and versioned.

```text
chunk record
  id            hash(doc_id, doc_version, chunk_no)
  doc_id, doc_version, source_updated_at
  text, text_hash
  embedding_model, vector
  tenant, acl_version, deleted
```

Ignore events older than the stored version. Reuse the embedding when `text_hash` and model are unchanged, which makes small edits cheap as long as they do not shift every chunk boundary. Send repeated failures to a dead-letter queue and alert, because a silently skipped document is a permanent gap. A scheduled reconciliation that compares source ids and versions with the index catches what events miss.

### Freshness and visibility

Define freshness as the delay from a committed source change to that change being searchable, and measure it with probe documents. Deletions and permission revocations usually deserve a tighter target than edits.

A document update touches many chunks, and readers should not see a mixture. Write the new version's chunks, then atomically switch a current-version pointer that queries filter on, then remove the old ones. For immediate revocation, check a deny list at query time without waiting for the index.

```mermaid
flowchart LR
    S["Source of truth"] -->|"change events"| Q["Queue"]
    Q --> W["Parse, chunk, embed<br/>(idempotent)"]
    W --> A[("Index blue<br/>current model")]
    W -->|"dual write during migration"| B[("Index green<br/>new model")]
    W -->|"repeated failure"| D["Dead letter"]
    R["Reconciler"] -->|"read ids and versions"| S
    R -->|"compare with index"| A
    R -->|"re-enqueue gaps"| Q
    A --> X["Query alias"]
    B -.->|"switch after evaluation"| X
```

Not every change needs embedding work. Permission, owner or status changes should be metadata updates on their own, faster path, so that a revocation never waits behind a queue of large documents.

### Index maintenance

Many engines write immutable segments and merge them in the background. In graph indexes such as HNSW, deletes are often marked rather than removed, and a large share of tombstones costs memory and can hurt recall until compaction or rebuild. IVF centroids trained on old data fit drifted data poorly. FreshDiskANN (Singh et al.) studies streaming updates for graph indexes. Check how your engine handles each case.

Changing the embedding model always means a new index. Backfill it while dual writing, evaluate it on real queries, then switch an alias. Keep writing to the old one for as long as you may need to roll back. Vectors from the two models never share an index.

Plan spare capacity for this. A blue and green rebuild needs room for both indexes and embedding throughput that does not starve live updates. Rehearse it before you need it, including the reconciliation that proves the new index holds every current document and nothing deleted.

### Partitioning

When one node cannot hold the data or load, split it.

| Partition key | Good when | Watch for |
|---|---|---|
| Tenant | Queries always name a tenant | Very large and very small tenants |
| Time | Recent data dominates | Queries spanning long ranges |
| Hash of document id | Even spread needed | Every query hits every shard |
| Topic or cluster | Queries can be routed | Misrouting loses recall |

With scatter and gather, each shard returns its top k and a coordinator merges them. Vector scores merge cleanly when model and metric match. BM25 scores depend on term statistics, which can differ by shard. Replicate shards for availability and throughput, and decide whether a query with a missing shard fails or returns partial results marked as such.

## Worked example

[SIMULATED] Assume 20 changed documents per second, 10 chunks each and embedding capacity of 300 chunks per second.

```text
steady load        20 x 10 = 200 chunks/s      utilisation 67%
spare capacity     300 - 200 = 100 chunks/s
bulk import        1,000,000 docs x 10 = 10,000,000 chunks
time to absorb     10,000,000 / 100 = 100,000 s, about 28 hours
```

In a single first-in, first-out queue, a live edit that arrives just after the import waits about 10,000,000 / 300 seconds, or 9 hours, and live edits stay late for more than a day. Put bulk work in its own queue and give live edits priority.

[SIMULATED] Assume each shard is independently slow on 1% of requests and a query waits for all of them.

```text
P(query is slow) = 1 - 0.99 ^ shards
  4 shards    3.9%
 20 shards     18%
100 shards     63%
```

Fan-out turns a rare slow shard into a common slow query (Dean and Barroso). Route to fewer shards where you can and set per-shard deadlines.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Event-driven updates | Low lag | Ordering and loss handling |
| Periodic batch rebuild | Simple, compact index | Stale between runs |
| Upsert in place | No duplication of storage | Fragmentation over time |
| Blue and green rebuild | Safe migration and rollback | Double storage and write cost |
| More shards | Capacity | Tail latency and operations |
| Partial results on failure | Availability | Silently weaker answers unless flagged |

Most systems combine event-driven updates for freshness, reconciliation for correctness and a periodic rebuild for index health.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Old version still returned | Lost or reordered event | Stored version against source | Version checks and reconciliation |
| Deleted content appears | Delete missed in one index or cache | All stores for the id | Tombstone everywhere and query-time deny list |
| Freshness lag grows | Arrival above embedding capacity | Queue age, not only depth | Scale workers, separate bulk lane |
| Recall declines over weeks | Tombstones or drift | Recall against exact search | Compact, retrain or rebuild |
| One tenant slows a shard | Skewed partition | Size and load per shard | Isolate large tenants |
| Half the results are odd after migration | Mixed embedding models | Model id per chunk | Separate indexes and switch atomically |

## Build it yourself

Build a small pipeline with a queue, a fake embedder and two shards.

1. Stamp each document version and measure time until it is searchable.
2. Inject failures: duplicate and reorder events, drop one delete and kill a worker mid-document.
3. Show that reconciliation repairs the index and that queries never mix two versions.
4. Run a bulk load alongside live edits, with one queue and then two, and compare edit lag.

## Check your understanding

1. **Why treat the index as a view?** It can be wrong or behind and must be reconstructable from the source.
2. **How are reordered events handled?** By comparing document versions and ignoring older ones.
3. **Why switch a version pointer after writing chunks?** So readers see the old document or the new one, never a blend.
4. **What does an embedding model change require?** A complete new index, then a controlled switch.
5. **Why does sharding raise tail latency?** A query waits for the slowest of many shards.
6. **What catches changes that events miss?** Periodic reconciliation against the source.

## Related topics

- [Embeddings, vector representations and similarity measures](../02-03-embeddings-and-similarity/README.md)
- [Vector retrieval, hybrid search and metadata-aware filtering](../02-04-hybrid-search-filtering/README.md)
- [Semantic caching and retrieval-result reuse](../02-07-semantic-caching/README.md)
- [Designing and operating RAG over millions of documents](../02-10-rag-over-millions/README.md)
- [Data governance, retention and residency for inference workloads](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md)

## Further reading

- Dean and Barroso, "The Tail at Scale", Communications of the ACM, 2013.
- Subramanya et al., "DiskANN: Fast Accurate Billion-point Nearest Neighbor Search on a Single Node", NeurIPS 2019.
- Singh et al., "FreshDiskANN: A Fast and Accurate Graph-Based ANN Index for Streaming Similarity Search", 2021.
