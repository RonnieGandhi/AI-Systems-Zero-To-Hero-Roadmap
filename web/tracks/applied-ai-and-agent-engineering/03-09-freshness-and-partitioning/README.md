# Freshness, deletion propagation and partitioning at corpus scale

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A policy changed this morning and the assistant still quotes yesterday's version. A document was deleted and keeps appearing in answers. A new embedding model needs a full rebuild while the old index must keep serving. Once a corpus is large and changing, retrieval quality is as much a data consistency problem as a ranking problem.

## Mental model

The index is a **materialised view** of the source of truth. It is derived, it lags and it can be rebuilt. Three questions follow: how far behind is it allowed to be, how is it rebuilt without downtime and how is it split across machines.

Two systems meet at that view. An offline pipeline turns changing sources into searchable chunks, and an online service queries them. Scaling one does not scale the other, and they fail differently. So write down corpus size and growth, change rate, query rate, freshness and deletion targets and the permission model before choosing a database.

## How it works

### The indexing pipeline

Changes arrive through events, change data capture or periodic reconciliation. Workers parse, chunk, embed and write. Because events can be duplicated and reordered, make every step idempotent and versioned.

```text
chunk record
  id            hash(doc_id, doc_version, chunk_key)
  doc_id, doc_version, source_updated_at
  text, text_hash
  embedding_model, vector
  tenant, acl_version, deleted
```

Here `chunk_key` identifies the chunk within its document, as described in [citation anchors](../03-02-chunking-and-structure/README.md). Ignore events older than the stored version. Reuse the embedding when the model and the hash of the exact embedded text, including any added prefix, are unchanged, which makes small edits cheap as long as they do not shift every chunk boundary. A timed-out write has an unknown outcome, so retry it with the same id and version rather than creating a new record. Send repeated failures to a dead-letter queue and alert, because a silently skipped document is a permanent gap. A scheduled reconciliation that compares source ids and versions with the index catches what events miss.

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

### Freshness and visibility

Define freshness as the delay from a committed source change to that change being searchable, and measure it with probe documents. Deletions and permission revocations usually deserve a tighter target than edits.

A document update touches many chunks, and readers should not see a mixture. Write the new version's chunks, then atomically switch a current-version pointer that queries filter on, then remove the old ones. Not every change needs embedding work. Permission, owner or status changes should be metadata updates on their own, faster path, so that a revocation never waits behind a queue of large documents. [Permission-aware retrieval](../03-08-permission-aware-retrieval/README.md) covers enforcement.

### Deletion propagation

A delete has two deadlines that are often confused: **no longer served** and **erased from storage**. For the first, write a versioned tombstone and check a deny list at query time without waiting for the index. The deny list covers the paths that consult it and no others.

The second means finding every copy:

- chunk store, vector index and keyword index, including the other colour during a migration
- result caches, summaries and agent memory
- traces, evaluation sets, exports and backups

Keep the tombstone long enough that a delayed or replayed older event cannot resurrect the document, and reapply deletions after restoring a snapshot. A soft delete hides an entry while its data remains until compaction or rebuild, so confirm what your engine does before claiming erasure.

Verify rather than assume: after the delete, query each store by id. A timeout means unknown, not done.

Reconciliation that deletes "whatever the source no longer lists" is dangerous if the listing is partial. Require a complete listing, and stop for review when the proposed deletions exceed a threshold.

### Index maintenance

Many engines write immutable segments and merge them in the background. In graph indexes such as HNSW, deletes are often marked rather than removed, and a large share of tombstones costs memory and can hurt recall until compaction or rebuild. IVF centroids trained on old data fit drifted data poorly. FreshDiskANN (Singh et al.) studies streaming updates for graph indexes. Check how your engine handles each case.

Changing the [embedding model](../03-03-embeddings-and-similarity/README.md) always means a new index. Backfill it while dual writing, evaluate it on real queries, then switch an alias. Keep writing to the old one for as long as you may need to roll back, because rebuilding it is not a fast rollback. Vectors from the two models never share an index.

Plan spare capacity for this. A blue and green rebuild needs room for both indexes and embedding throughput that does not starve live updates. Rehearse it before you need it, including the reconciliation that proves the new index holds every current document and nothing deleted.

### Memory and layout at millions of documents

Holding full precision vectors in memory with a graph index is simple and becomes expensive. Common alternatives keep compressed vectors in memory and full precision vectors on disk for rescoring, use a disk-oriented graph such as DiskANN, or tier by recency so that rarely queried data sits on cheaper storage.

### Partitioning

When one node cannot hold the data or load, split it.

| Partition key | Good when | Watch for |
|---|---|---|
| Tenant | Queries always name a tenant | Very large and very small tenants |
| Time | Recent data dominates | Queries spanning long ranges |
| Hash of document id | Even spread needed | Every query hits every shard |
| Topic or cluster | Queries can be routed | Misrouting loses recall |

With scatter and gather, each shard returns its top k and a coordinator merges them. Vector scores merge cleanly when model and metric match. BM25 scores depend on term statistics, which can differ by shard. Replicate shards for availability and throughput, pin a query to compatible index versions and decide whether a query with a missing shard fails or returns partial results marked as such.

### Corpus quality at scale

Scale multiplies flaws in the source material. Track [parse success](../03-01-document-ingestion/README.md) by file type, because a document that yields empty or scrambled text is invisible to search without any error. Strip repeated headers, footers and navigation before [chunking](../03-02-chunking-and-structure/README.md). Detect exact duplicates by content hash and near duplicates with a similarity sketch such as MinHash, then keep one canonical copy while remembering every location and permission it came from.

Near duplicates are not identical, so a canonical copy must not inherit the combined permissions of the others. Collapse them at ingest only when their permissions match, and otherwise deduplicate at query time after the access filter. Deleting one location must not delete or keep alive the others by accident. Carry status, owner and effective date so that drafts and superseded versions can be filtered out.

### Operating it

Treat chunking, embedding model and index parameters as one versioned release, together with the ranking and prompt that depend on them. Watch ingestion lag, queue age, probe freshness, recall on a fixed query set, candidates after filtering and per-shard latency. A trace must show the retrieved ids, versions and scores.

For a risky change, build the new index beside the old one, send it a copy of live queries without using the answers, compare result overlap and latency, review the queries where they disagree most and only then move a small share of traffic.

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

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Event-driven updates | Low lag | Ordering and loss handling |
| Periodic batch rebuild | Simple, compact index | Stale between runs |
| Upsert in place | No duplication of storage | Fragmentation over time |
| Blue and green rebuild | Safe migration and rollback | Double storage and write cost |
| More shards | Capacity | Tail latency and operations |
| Partial results on failure | Availability | Silently weaker answers unless flagged |
| Compressed vectors with rescoring | Far less memory | Extra disk reads, tuning |

Most systems combine event-driven updates for freshness, reconciliation for correctness and a periodic rebuild for index health. Add compression, tiering and more shards when measurements of your own system call for them.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Old version still returned | Lost or reordered event | Stored version against source | Version checks and reconciliation |
| Deleted content appears | Delete missed in one index or cache | All stores for the id | Tombstone everywhere and query-time deny list |
| Deleted content returns later | Replay or snapshot restore | Tombstone age and restore steps | Retain tombstones, reapply deletions |
| Freshness lag grows | Arrival above embedding capacity | Queue age, not only depth | Scale workers, separate bulk lane |
| Recall declines over weeks | Tombstones or drift | Recall against exact search | Compact, retrain or rebuild |
| Quality drops after a bulk import | Near duplicates or boilerplate dominate | Source mix of retrieved chunks | Deduplicate, weight authority |
| Identical requests retrieve different passages | Replicas on different index versions | Version per replica in traces | Coordinated switch and version pinning |
| One tenant slows a shard | Skewed partition | Size and load per shard | Isolate large tenants |
| Half the results are odd after migration | Mixed embedding models | Model id per chunk | Separate indexes and switch atomically |

## Build it yourself

Build a small pipeline with a queue, a fake embedder and two shards with two replicas each.

1. Stamp each document version and measure time until it is searchable.
2. Inject failures: duplicate and reorder events, drop one delete and kill a worker mid-document.
3. Show that reconciliation repairs the index and that queries never mix two versions.
4. Run a bulk load alongside live edits, with one queue and then two, and compare edit lag.
5. Stop one shard, leave a replica on an old version and restore a snapshot taken before a delete. Check what the trace explains and what reappears.

## Check your understanding

1. **Why treat the index as a view?** It can be wrong or behind and must be reconstructable from the source.
2. **How are reordered events handled?** By comparing document versions and ignoring older ones.
3. **Why switch a version pointer after writing chunks?** So readers see the old document or the new one, never a blend.
4. **Why keep tombstones?** So older events cannot bring a deleted document back.
5. **What does an embedding model change require?** A complete new index, then a controlled switch.
6. **Why does sharding raise tail latency?** A query waits for the slowest of many shards.
7. **What grows with corpus size and what with query rate?** Vector and text storage follow the corpus. Query-side model load follows traffic.

## Related topics

- [Permission-aware retrieval and tenant isolation](../03-08-permission-aware-retrieval/README.md)
- [Vector and hybrid search: approximate indexes, filtered queries and score fusion](../03-04-vector-and-hybrid-search/README.md)
- [Embedding models, similarity geometry and re-embedding migrations](../03-03-embeddings-and-similarity/README.md)
- [Response, semantic and retrieval caches: correctness and invalidation](../09-07-result-caching/README.md)
- [Grounded answers over permissioned knowledge: research and synthesis assistants](../10-03-knowledge-research-assistants/README.md)
- [Data governance, retention and residency for inference workloads](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md)

## Further reading

- Dean and Barroso, "The Tail at Scale", Communications of the ACM, 2013.
- Johnson, Douze and Jégou, "Billion-scale similarity search with GPUs", IEEE Transactions on Big Data.
- Subramanya et al., "DiskANN: Fast Accurate Billion-point Nearest Neighbor Search on a Single Node", NeurIPS 2019.
- Singh et al., "FreshDiskANN: A Fast and Accurate Graph-Based ANN Index for Streaming Similarity Search", 2021.
