Finding the ten closest vectors out of ten billion, in milliseconds, without showing one customer another's data. Exact search is too slow and the fast indexes eat memory, so every decision here trades recall, latency and money.

> **The answer in 30 seconds.** Give each customer a namespace and spread namespaces over shards, each with three copies. Every shard holds an HNSW graph per namespace in memory. Writes go to a durable log and are indexed in batches. Queries filter inside the graph search, and large namespaces fan out to several shards and merge.

## Functional requirements

1. Create a namespace with a fixed vector dimension and distance metric.
2. Upsert and delete vectors with metadata, in batches.
3. Return the top K nearest vectors, optionally filtered by metadata.
4. Optionally combine with keyword search.

**Out of scope:** producing embeddings and building answers from results. That is the [document Q&A platform](/system-design/problems/111-document-qa-platform-rag).

**Ask before designing:** how many vectors and tenants, what recall is acceptable, and must a write be searchable the moment it returns?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Query latency | p99 under 50 ms, excluding the client network | Index in memory, few shards per query |
| Recall | Recall@10 above 98% against exact search | A tuned graph index and regular measurement |
| Freshness | Written vector searchable within 5 s at p99 | Asynchronous indexing with visible lag |
| Isolation | No result ever crosses tenants | Namespace enforced in every operation |
| Durability | No acknowledged write lost | A replicated log before anything derived |

## Capacity estimates

Take 10 billion vectors of 1536 four-byte numbers, 100,000 namespaces, 50,000 writes and 20,000 queries a second.

| Estimate | Working | So what |
|---|---|---|
| Raw vectors | 10B × 6 KB = 61 TB | Cannot be one machine |
| In memory with graph | 61 TB × 1.5 = 92 TB, × 3 copies = 276 TB | Memory is the bill |
| Shard size | 100 primaries: 100M vectors × 6 KB × 1.5 = 920 GB each | Very large machines, or compress |
| Compressed to 1 byte per number | 10B × 1.5 KB = 15 TB per copy of vectors | The first cost lever |
| Average namespace | 10B ÷ 100,000 = 100,000 vectors | Most tenants are small, a few are huge |
| Write rate | 50,000 × 6 KB = 300 MB a second | Buffer in a log |

The 1.5 multiplier is a planning assumption, not a formula. Say this aloud: **memory decides the fleet, so compression and tiering are design choices, not tuning.** See [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Namespace | Dimension, metric, quota, shard placement | Namespace id, checked against the API key |
| Vector record | Id, numbers, metadata, version, deleted flag | `(namespace, vector_id)` |
| Write log | Every upsert and delete in order | Partition and offset |
| Segment | A piece of the HNSW graph plus metadata indexes | Shard, namespace and segment id |
| Snapshot | Segments and the log position they cover | Shard, in object storage |

```
Control plane (a small transactional database)
  namespaces  (namespace_id, dimension, metric, quota)
  api_keys    (key_hash, namespace_id)
  placements  (namespace_id, hash_range, shard_id, placement_version)

Inside a shard, per namespace
  id map      vector_id -> (segment, position, version, deleted)
  segments    vectors + graph links
  postings    "category=legal" -> set of positions
```

The log and snapshots are the truth. The in-memory graph can be rebuilt from them.

## API design

```
POST   /v1/namespaces                  { dimension, metric }
POST   /v1/namespaces/{ns}/upsert      Idempotency-Key  { vectors: [{id, values,
                                       metadata, version?}] } -> { visibilityToken }
DELETE /v1/namespaces/{ns}/vectors     { ids, versions? }  -> { visibilityToken }
POST   /v1/namespaces/{ns}/query       { vector, text?, topK, filter, minToken? }
```

An upsert response means **accepted and durable, not yet searchable**. A caller that needs to read its own write passes the token back as `minToken`. The query waits briefly for a replica that has reached it, or fails with a clear timeout. A wrong dimension is rejected at the door.

## High-level design

### Which index?

| | Exact scan | IVF with compression | HNSW graph |
|---|---|---|---|
| How it searches | Compares everything | Visits the closest clusters only | Walks a layered neighbour graph |
| Recall | 100% | Lower, tunable | High, tunable |
| Memory | Vectors only | Small | Vectors plus links |
| Updates | Trivial | Clusters drift and need retraining | Inserts are fine, deletes leave debris |
| Choose it for | Small namespaces and narrow filters | Huge data on a budget | Low latency with high recall |

**My advice:** HNSW by default, because the recall and latency targets are strict. Use exact scan for tiny namespaces and tiny candidate sets. If the memory bill is unacceptable, move to compressed vectors with full-precision rescoring, or a disk-based index, and accept more latency.

> How these indexes work is in [Vector Search](/system-design/core-concepts/35-vector-embeddings-and-ann-search).

### Draw this

```board
group blue Write path: ingest log builder
group green Query path: client router

ingest [0,0] white: Ingest API | check key, size, quota
log [1,0] purple: Write log | durable ack | ordered per vector
builder [2,0] blue: Index builders | batch inserts | apply versions

shards [2,1] green: Shard replicas x3 | HNSW in memory | metadata and keyword index
snap [3,1] yellow: Object storage | segment snapshots

client [0,2] white: Client
router [1,2] white: Query router | auth, placement | merge top K
meta [1,1] yellow: Control plane | keys, quotas | shard map

ingest -> log
log -> builder
builder -> shards
shards ..> snap
client -> router
router -> shards: search
router -> meta
```

On a real whiteboard, build it up in this order:

1. **One node:** vectors in an HNSW graph, with filter by metadata.
2. **Writes are bursty and nodes die:** a log before the index, plus snapshots.
3. **Too big:** shards placed by namespace, three copies each, a router that merges.
4. **Many tenants:** a control plane for keys, quotas and placement.

### One write and one query, end to end

1. A client upserts 100 vectors. The API resolves the key to a namespace, checks dimension and quota, and appends to the log.
2. Once the log is replicated, the client gets a visibility token.
3. The builders read the records, check versions, and each replica of the owning shard adds them to the namespace's newest segment.
4. A query arrives with that token. The router looks up which shards hold the namespace and picks a replica that has reached it.
5. The replica searches each segment of that namespace, applying the filter and skipping deleted ids.
6. It returns its best K. The router merges if several shards answered.

## Deep dives

### How do you make 92 TB of memory affordable?

**The obvious approach** keeps full vectors and the graph in RAM, three times over. That is 276 TB. Comparing exactly against disk instead is hopeless: 100 million vectors is over 150 billion multiplications per query.

**Instead**, separate what you search from what you score:

1. Keep a **compressed** copy in memory, one byte per number.
2. Walk the graph on the compressed vectors and collect, say, the best 100.
3. Read those 100 full vectors from SSD and re-rank them exactly.
4. Return the top 10.

Vector memory falls to a quarter, and rescoring wins back most of the lost recall. Graph links are not compressed. They are small beside 6 KB, but a real share beside 1.5 KB.

Coarser compression, such as product quantisation, goes much further and loses more, so it needs a larger candidate set. Inactive namespaces can be unloaded to object storage and loaded on first query, if you tell those customers that the first query is slow.

**What fails next:** rescoring makes the SSD part of your latency. 100 random reads issued in parallel take a few milliseconds on a healthy disk and far longer while compaction is hammering it. Throttle background work and measure recall and p99 together.

### How do you filter without losing results or leaking them?

**The obvious approach** takes the top 10 and then filters. If the filter matches 1% of the data, you expect 0.1 results out of 10.

The second obvious approach deletes non-matching nodes from the graph before walking it. The graph falls apart and the walk gets stuck.

**Instead**, choose by how many records match:

```
matching = intersect the postings for the filter
if size(matching) <= 100,000:          # the threshold is something you tune
    compare the query with each one
else:
    walk the graph, pass through any node,
    but only collect nodes that are in matching
```

| Approach | What goes wrong or right |
|---|---|
| Search, then filter | Returns too few, or nothing |
| Remove non-matching nodes first | Breaks the graph |
| Filter-aware traversal | Keeps the graph, collects only matches |
| Exact scan of the matching ids | Best when the filter is very selective |

**What fails next:** a filter in the middle, say 2% of 100 million. That is 2 million records, too many to scan and so sparse that the walk visits dozens of nodes per useful one. Build a separate graph or partition for filters you see constantly, and raise the search width for the rest.

**Authorization is not a filter the planner may relax.** The namespace comes from the API key, is checked on every call, and no recall optimisation may skip it. A separate graph per namespace makes a leak structurally hard, since there is no edge from one tenant to another.

### How do you shard 100,000 namespaces?

**The obvious approach** spreads every vector over all 100 shards by id. Each query then asks 100 machines. If 1% of shard calls are slow, about 63% of queries wait for a slow one.

**Instead**, keep a namespace together. Most are small, so place each on one shard by [consistent hashing](/system-design/core-concepts/05-consistent-hashing) of its id, with a placement table for overrides so you can move one by hand. A query touches one shard.

A namespace too big for one shard is hashed by `vector_id` across several. The router asks each for its top K and merges them by score. That is safe because every shard uses the same metric and returns its own best K. Latency now follows the slowest shard, so give hot tenants dedicated shards and extra replicas, and set a deadline. Returning partial results must be flagged, never silent.

Moving a namespace: copy its snapshot, replay the log until the new shard has caught up, raise `placement_version`, and have shards reject requests carrying an old one.

The log's partition count and the shard count are independent. Do not say they must match.

**What fails next:** one busy tenant starves its neighbours. Enforce per-namespace query and write quotas at the edge, before the work reaches a shard.

### How can inserts keep up, and what about deletes?

**The obvious approach** inserts into the graph inside the request. An insert means searching the graph and rewiring neighbours, so a burst of writes slows every query.

**Instead**, acknowledge once the log has the write on multiple brokers, then index in batches of up to 10,000 records or every 100 ms.

```diagram
upsert -> log (ack: durable) -> batch -> graph insert -> searchable (token reached)
          |<------------------- visibility lag ------------------->|
```

New vectors go into a small open segment. When it fills, it is sealed and never changed. Background work merges small segments into larger ones, much like a log-structured store, and a query searches all of them and merges.

Delete means marking a **tombstone**. The node stays in the graph for navigation and is left out of results, until compaction builds a replacement segment without it.

**The trap:** a delayed retry of an old upsert arrives after the delete and brings the vector back. A version stamped on arrival does not help, because the retry looks newest. Take the version from the client, or recognise the retry by its request's idempotency key. Then reject anything older than what you hold, and keep tombstones until no replay source still has the older write.

**What fails next:** indexing falls behind. Watch the gap in seconds between the newest log record and the newest applied one, and slow writers before queries miss the 5 second target.

### What happens when a shard dies?

**The obvious approach** rebuilds the shard from its raw vectors. At an assumed 5,000 inserts a second, 100 million vectors take over five hours.

**Instead**, all three replicas apply the log, so two others are already serving. One replica is the leader, which seals segments and writes snapshots, and another takes over that job. A new replica loads the latest snapshot, then replays the log from the recorded position. At 2 GB a second, 920 GB loads in about 8 minutes.

Keep log retention longer than the gap between snapshots, or recovery has a hole. A corrupt segment is replaced from a healthy replica.

**What fails next:** the two survivors carry the whole load while the third loads. Size for running on two, and limit how fast the recovering node copies.

> See [Replication](/system-design/core-concepts/08-replication-failover-and-leader-election).

### What breaks, and what happens next?

| Failure | What callers see | How you recover |
|---|---|---|
| One replica dies | Nothing, maybe slower | Load a snapshot, replay the log |
| Log unavailable | Writes fail, queries work | Reject writes rather than acknowledge in memory |
| Indexing lags | New vectors are missing, token queries time out | Add builder capacity, slow writers |
| A bad record crashes builders | One partition stops | Validate at ingest, set the record aside and alert |
| One shard of many is slow | High p99 on big namespaces | Try another replica, then deadline |
| Control plane down | No new namespaces or moves | Routers keep cached placements and keys, briefly |
| Recall drifts after many deletes | Quietly worse results | Compact, and compare with exact search |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| HNSW in memory | High recall at low latency | A very large memory bill |
| Compressed vectors | A fraction of the memory | Recall, unless you rescore |
| Asynchronous indexing | Absorbs write bursts | Writes are not instantly searchable |
| Shared shards | High density | Noisy neighbours |
| Dedicated shards | Predictable latency | Idle hardware |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Store vectors in the database and compare them all" | Name an approximate index and what recall you give up |
| "Filter the results afterwards" | Filter during traversal, or scan the matching set |
| "Shard randomly" | Place by namespace, so most queries touch one shard |
| "The write is searchable once we return" | It is durable. Visibility follows, and here is the token |
| "Recall is 99%" | Measured how? Compare against exact search on sampled queries |

**How deep to go:** with one to two years of experience, HNSW, sharding by tenant and filtering are enough. Senior candidates are expected to cover freshness, deletes, recovery and memory cost.

## 60-second recall

- **Index:** HNSW graph in memory, exact scan for narrow filters.
- **Placement:** by namespace, split only the giant ones.
- **Writes:** durable log, batched indexing, visibility token.
- **Deletes:** tombstone plus version, compact later.
- **Numbers:** 61 TB raw, about 92 TB per copy with graph.
- **Line to remember:** filter inside the search, never only after it.

:::depth Senior | HNSW knobs you should be able to explain | Three numbers move recall, memory and speed.
HNSW is a stack of graphs. Upper layers are sparse and take long jumps, the bottom layer holds every vector. A search starts at the top and moves greedily closer, then drops a layer and repeats.

- **M:** links per node. More means better recall and more memory.
- **efConstruction:** how hard an insert looks for neighbours. Higher builds a better graph, more slowly.
- **efSearch:** candidates kept during a query. Higher raises recall and latency.

As an example, with `M` at 16 the bottom layer keeps up to 32 links of 4 bytes, about 128 bytes a node. Across 10 billion vectors that is over 1 TB per copy before the upper layers.

`efSearch` is the one you can change per query, so it is the lever for tiered service and for overload: lower it and every query gets cheaper, at some recall. Changing `M` or the embedding dimension means building a new index, so settle them with a benchmark on your own data first.
:::

:::depth Senior | Hybrid search for exact strings | Vectors miss the part number.
A query for `SKU-48213` has little meaning to embed, so dense search returns similar-looking products.

Run a keyword search (BM25) beside the vector search and merge by rank with reciprocal rank fusion, adding `1 / (60 + rank)` from each list. Ranks avoid comparing scores that live on different scales.

A worked case: a product ranked 1st by keywords and absent from the dense list scores 0.0164. One ranked 5th in both scores 0.0308 and wins. If exact identifiers must come first, detect them and weight that list, rather than hoping the fusion does it.

It costs a second index to keep in step, more memory and more work per query. Both legs need the same tenant and metadata filters, and ideally the same visibility point, or a freshly deleted item can reappear through the keyword side.
:::

:::depth Senior | Changing the index or the model | Build beside, compare, then switch.
A new `M`, a new compression scheme or a new embedding model cannot be applied in place. Vectors from two models are not comparable at all, so mixing them returns nonsense without any error.

1. Create a new index generation.
2. Write new records to both.
3. Backfill from stored records, throttled. For a new model the caller must supply new vectors, since you do not produce embeddings.
4. Compare recall and latency on sampled real queries, filters included.
5. Switch the router for that namespace.
6. Keep the old generation for rollback, then delete it.

Backfill must not overwrite newer writes, so it carries the original versions and loses to anything later. Deletes made during the backfill must reach the new generation too, or removed records return at the switch. Budget memory for both generations at once, and migrate namespace by namespace so that the extra is small.
:::

:::depth Staff | Measuring recall in production | You cannot alert on a number you never compute.
Sample a small share of real queries, run them offline by exact scan over the same snapshot and filter, and compare the top 10. If exact search finds ten ids and yours returns nine of them, recall is 90% for that query.

Exact scan over 100 million vectors is expensive, so run it as a low-priority batch job against a snapshot, never on serving replicas. A few thousand sampled queries a day is enough to see a trend.

Break the result down by namespace size and filter selectivity. A healthy average often hides one tenant whose narrow filter gets poor results. Watch it after compaction, after large delete waves and after any parameter change, since graphs degrade as tombstones pile up.

Be honest that 98% is an average over queries, not a promise for each one. Alert on the worst group, not only the overall figure.
:::

:::depth Staff | Ordering when a hot namespace is split | Order matters per vector, not per tenant.
Keying the log by namespace keeps writes in order but sends a busy tenant to one partition. At 6 KB a vector, one tenant writing 20,000 a second is 120 MB a second on that partition.

To spread it, key by `(namespace, vector_id)`. Writes to one vector stay ordered, and different vectors can be processed in parallel. You lose a single order across the namespace, so a visibility token becomes a set of positions, one per partition touched, and a replica satisfies it only when it has passed all of them.

Changing the partition count moves keys between partitions, so an old and a new write for one vector can then be consumed out of order. Drain before switching, or rely on per-record versions to reject the stale one. Plan the partition count generously so that you rarely have to.
:::
