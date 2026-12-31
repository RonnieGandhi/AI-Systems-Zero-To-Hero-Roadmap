Anyone can index a few documents and search them. Running 50 TB under heavy reads and writes is about one number you choose early and cannot easily change, the shard count, and everything that follows from it.

> **The answer in 30 seconds.** Split each index into primary shards of tens of gigabytes, with a replica of each in another zone. Route a tenant's documents to one shard, separate the master, data, ingest and coordinating roles, and move old data to cheaper tiers. Elasticsearch is a search copy, not the source of truth.

## Functional requirements

1. Index documents singly or in bulk, with enrichment.
2. Full-text search with relevance ranking, filters and aggregations.
3. Change mappings and reindex without clients changing names.
4. Snapshot, restore and expire data by age.

**Out of scope:** crawling or shipping [logs](/system-design/problems/41-log-aggregation-search) into the cluster, vector search and reranking results afterwards.

**Ask before designing:** is this time-ordered data such as logs or a slowly changing catalogue, do queries belong to one tenant, and how soon after a write must a search see it?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Search latency | p99 under 200 ms, under 500 ms for heavy aggregations | Low fan-out and warm file cache |
| Visibility | A new document searchable within 5 s | Frequent refresh |
| Availability | 99.9% | Replicas across zones, three masters |
| Recovery point | Snapshot at most 15 minutes old | Scheduled snapshots |
| Ingest health | Under 0.1% of bulk items rejected | Backpressure and sized clients |

## Capacity estimates

Take 50 TB of primary index data, 3 KB documents, 20,000 searches a second and a **peak** of 100,000 documents a second.

| Estimate | Working | So what |
|---|---|---|
| Primary shards | 50 TB ÷ 40 GB = 1,250, or 2,500 copies with a replica | Cluster state and recovery stay manageable |
| Fan-out | 20K searches × 1,250 shards = 25 million shard queries a second | Never search everything |
| Peak ingest | 100K × 3 KB = 300 MB a second of raw input, then doubled by replicas | Fast local disks for hot data |
| Sanity check | 300 MB a second sustained = 26 TB a day | Peak is not the average, or 50 TB lasts two days |
| Disk floor | 100 TB with replicas ÷ 8 TB per node = 13 nodes | A floor for storage, not proof of enough CPU |
| Bulk requests | 300 MB a second ÷ 10 MB a batch = 30 a second | Batch size, not request count, is the lever |

Raw input and size on disk differ, because indexing adds structures and compression removes bytes, so measure the ratio on your own data. Say this aloud: **shard count and routing decide latency, so benchmark one shard before fixing them.** See [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Index | Mappings, settings, shard count | Name or alias |
| Shard | One Lucene index, as a primary or replica | `hash(_routing or _id)` over primaries |
| Segment | Immutable files built by a refresh or merge | Inside a shard |
| Translog | Operations not yet in a committed segment | Per shard copy |
| Cluster state | Nodes, mappings, where each shard lives | Published by the elected master |

```
segment
  inverted index   "timeout" -> doc 3 (twice, positions 4 and 9), doc 17 (once)
  doc_values       @timestamp, level, duration_ms   one column per field
  _source          the original JSON

aliases
  logs-write -> logs-000042            the one index taking writes
  logs-read  -> logs-000001 ... 000042 everything retained

mapping   tenant_id keyword, level keyword, @timestamp date,
          message text, duration_ms long
```

The inverted index answers "which documents contain this word". `doc_values` answers "what is this field for these documents", which is what sorting and aggregation need. The system of record stays in your database or event log, so the cluster can be rebuilt.

## API design

```
POST /_bulk                                      index many, check every item
GET  /orders/_search?routing=tenant42            query one tenant's shard
POST /orders/_pit  then  search_after            deep paging
POST /_reindex     then  POST /_aliases          change mappings, switch atomically
```

A bulk request can return 200 while some items failed. Retry only those, with backoff on 429, and use a stable `_id` so a retry overwrites instead of duplicating. A request that timed out may have been applied, which the stable id also makes safe within one index. Ids are not unique across indices, so a retry through a write alias that has since rolled over can leave a duplicate.

## High-level design

### How do you place documents on shards?

| | Spread by document id | Route by tenant | An index per tenant |
|---|---|---|---|
| Query touches | Every shard of the index | One shard | That tenant's shards |
| Balance | Even | Big tenants create hot shards | Many tiny shards |
| Isolation | Query filter only | Query filter only | Easier to separate |
| Choose it for | One big corpus | Many small and medium tenants | A few large or regulated ones |

**My advice:** route by tenant in shared indices, and give the largest tenants their own. Routing is for speed. It is **not** access control, so still filter by the authenticated tenant.

> See [Sharding](/system-design/core-concepts/09-sharding-and-partitioning).

### Draw this

```board
group blue Ingest path: producers ingest
group green Search path: client coord

producers [0,0] white: Bulk clients | batches of 5-15 MB | back off on 429
ingest [1,0] white: Ingest nodes | parse and enrich
masters [2,0] blue: 3 master nodes | cluster state | shard placement

hot [2,1] green: Hot data nodes | primaries, replicas | local NVMe
warm [3,1] yellow: Warm and cold | older, read only

client [0,2] white: Search client
coord [1,2] white: Coordinating nodes | scatter, gather | merge top results
s3 [3,2] yellow: Object storage | snapshots | frozen tier

producers -> ingest
ingest -> hot
client -> coord
coord -> hot
masters ..> hot
hot ..> warm: age
warm ..> s3
```

On a real whiteboard, build it up in this order:

1. **One index:** primary shards and replicas on a few nodes.
2. **Queries and writes compete:** separate coordinating and ingest nodes.
3. **Stability:** three dedicated master-eligible nodes.
4. **Data ages:** tiers, snapshots and deletion by policy.

### One log line, end to end

1. An application batches its events and sends `_bulk` to an ingest node, using the `logs-write` alias.
2. The pipeline parses the line and adds fields such as location from the IP address.
3. The node hashes the tenant id to pick a shard and forwards the operation to the node holding its primary.
4. The primary indexes it, writes the translog and sends it to the replica. Both sync to disk, then the client is acknowledged.
5. Within about a second a refresh creates a segment, and the line becomes searchable.
6. An engineer searches the last hour for that tenant. A coordinating node queries one shard of each index that covers the hour, merges the hits and fetches them.
7. A day later the index rolls over. It moves to warm, cold and frozen as it ages, and is deleted after a year.

## Deep dives

### When is a write safe, and when is it searchable?

**The obvious assumption** is that a successful response means a search will find the document. It does not, and tests that index then immediately search fail for this reason.

```board
title: Two different moments
write [0,0] white: Write arrives | at the primary
log [1,0] white: Index and log | buffer and translog | on each in-sync copy
ack [2,0] green: Acknowledged | translog synced | not yet visible
seg [3,0] blue: Refresh | new segment | now searchable

write -> log
log -> ack
ack -> seg
```

**Safe:** the primary applies the operation, then waits for every **in-sync** replica. By default each copy syncs its translog to disk before answering. But the in-sync set can shrink: if replicas have dropped out, an acknowledgement may mean one copy. `wait_for_active_shards` only checks how many copies are up before starting, and defaults to the primary alone. Raise it to 2 for data you cannot replay, and accept that writes block when a replica is gone.

**Searchable:** a refresh, about every second on an actively searched index, turns the buffer into a segment. Segments never change. A delete marks a document, an update is a delete plus a new document, and background merges reclaim the space. Merges cost disk and CPU, which is why many tiny segments hurt.

A caller that must read its own write can pass `refresh=wait_for`, which holds the response until the next refresh. Do not force a refresh per request.

> Compare with [Write-Ahead Log](/system-design/core-concepts/23-wal-and-data-durability).

### How does a search run, and what makes it slow?

1. The coordinating node resolves the alias and routing into a list of shards, and skips shards whose time range cannot match.
2. It picks one copy of each, preferring the one that has been answering fastest.
3. Each shard scores its own documents and returns only ids, scores and partial aggregations.
4. The coordinator merges them into a global top 10.
5. It fetches those 10 documents.

The slowest shard sets the latency. With 100 shards each slow 1% of the time, most searches hit at least one slow shard. So fan-out matters more than raw node count.

**The obvious way to page**, `from` and `size`, breaks on depth. Page 10,000 of 10 results makes **every** shard return 100,000 candidates, which is why the window is capped at 10,000 by default. Instead, hold a point in time and continue from the last hit:

```
"pit": {"id": "...", "keep_alive": "1m"},
"sort": [{"@timestamp": "desc"}, {"_shard_doc": "desc"}],
"search_after": [1798700400000, 48213]
```

Aggregations travel the same path. Each shard builds partial buckets from `doc_values` and the coordinator combines them, so a bucket per user id across millions of users costs heap on every node involved. Filter first, limit the time range and use `composite` aggregations to page through large sets.

Two honest caveats. Relevance statistics are per shard by default, so with little data or skewed routing the same document can score differently. Counts in a `terms` aggregation can be approximate, because each shard sends only its own top terms.

> Scoring is in [Inverted Index](/system-design/core-concepts/40-search-and-inverted-index-fundamentals).

### How many shards, and where does a big tenant go?

**The obvious approach** is many shards "to be safe". Each one costs heap, file handles and cluster state, and every unrouted query visits it. Very large shards are the other failure: they are slow to move and recover. Aim for roughly 10 to 50 GB, and load-test one shard with your mappings and queries to find your number.

A worked example: 50 TB kept for a year is about 137 GB of primary data a day. At around 40 GB a shard that is 3 or 4 primaries a day, and 365 days of them lands near the 1,250 you planned. Give each daily index 20 primaries "for headroom" and you have 7,300 primaries of 7 GB each.

For time-based data, do not guess a count for the year. Write through an alias and roll over to a new index at 50 GB per primary or one day, whichever comes first. A new index can have a different shard count, so you correct mistakes daily.

The primary count of an existing index is fixed, because it is the divisor in the routing hash. Split and shrink change it by a factor into a new index. Anything else is a reindex into a new index, followed by one `_aliases` call that moves the name.

**The hot tenant:** routing sends all of one tenant to one shard, and one that reaches 200 GB breaks your sizing. Options, in order:

- Give it a dedicated index, and route it there through an alias.
- Set `index.routing_partition_size` when creating the shared index, so each tenant spreads over a few shards, not one. Queries then touch those few.
- For the very largest or regulated, dedicated nodes or a separate cluster.

A dedicated index is the usual answer, because it changes one tenant without touching the rest.

### How do you ingest 100,000 documents a second?

**The obvious approach** is one request per document from as many threads as you can start. Each request pays network, parsing and a translog sync, and the write queues fill.

**Instead**, batch by size, 5 to 15 MB or a few thousand documents, and run a fixed number of senders, starting around 8 to 16 per pipeline and tuning from queue depth. A full queue returns 429:

```
items = batch
repeat with 1s, 2s, 4s... plus random jitter:
    result = bulk(items)
    items  = only the failed items with status 429
    stop when items is empty
```

Adding senders when you see 429 makes it worse, because the cluster is already saying it has more than it can do. Items that fail with a mapping error will never succeed, so send them to a dead letter store instead.

Put a durable queue such as Kafka in front, so a slow cluster means growing lag rather than lost data. For a large backfill, raise `refresh_interval` to 30 s, then restore it. Run grok and location lookups on ingest nodes so they do not take CPU from search.

**What fails next** is disk on the hot tier, as merges compete with indexing. Watch merge time and queue depth, and add hot nodes before the disks pass about 85% full.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| A data node dies | Yellow, brief slowness | A replica is promoted, then new replicas are built |
| A primary and all its copies are lost | Red, partial results | Bring the node back, or restore from a snapshot |
| Disk passes the flood stage, about 95% | Writes rejected | Free or add disk. The block lifts once usage falls |
| Heap under pressure | 429 from circuit breakers | Cancel the heavy query, fix its shape |
| Master dies | A short pause in metadata changes | The other two elect one |
| Zone lost | Reduced capacity | Zone-aware allocation keeps one copy elsewhere |

**Never** delete the index to clear red. Ask the allocation explain API why the shard is unassigned. Forcing a stale copy to become primary loses acknowledged writes, so treat it as data loss you chose.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| More primaries | Parallel indexing | Query fan-out and overhead |
| More replicas | Availability and read capacity | Disk and write work |
| Longer refresh interval | Faster ingest | Slower visibility |
| Tenant routing | Single-shard queries | Possible hot shards |
| Frozen tier on object storage | Much cheaper retention | Slow queries |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Use Elasticsearch as the database" | Keep the truth elsewhere so you can rebuild the index |
| "Add shards later" | Primary count is fixed, so plan rollover or reindex |
| "It is searchable once acknowledged" | Durable then. Searchable after refresh |
| "Bulk is failing, add more workers" | A 429 means slow down |
| "Raise the circuit breaker limit" | Fix the query that needs the memory |
| "Routing by tenant keeps tenants apart" | It is placement. Authorisation needs its own filter |

**How deep to go:** with one to two years of experience, inverted index, shards, replicas and scatter-gather are a strong answer. Senior candidates are expected to size shards, explain refresh against durability and handle overload and recovery.

## 60-second recall

- **Unit:** the shard, about 40 GB here, 1,250 primaries.
- **Routing:** by tenant for one-shard queries, never for security.
- **Write:** in-sync copies log it, refresh later makes it searchable.
- **Read:** query shards, merge, then fetch.
- **Growth:** roll over time-based indices, move aliases.
- **Roles:** 3 masters, hot data, ingest, coordinating.
- **Line to remember:** durable and searchable are different moments.

:::depth Senior | Mappings decide what is fast | Text is for searching, keyword is for exact work.
An analysed `text` field is split into words for relevance search. A `keyword` field is kept whole, with columnar `doc_values` on disk for filtering, sorting and aggregations.

Aggregating on `text` needs fielddata, which is built on the heap and is off by default for good reason. Turning it on for a large message field is a classic way to run out of memory. Index a field both ways if you need both: `message` as text with a `message.keyword` sub-field, capped with `ignore_above`.

Define mappings explicitly. Letting arbitrary JSON keys create fields leads to mapping explosion: thousands of fields, a huge cluster state and a slow master. One service that logs a user id as a key name can do this in an afternoon. Keep the total field limit, and for free-form attributes use the `flattened` type.

Check mappings in code review, like a schema.

You cannot change an existing field's type. Reindex into a new index and move the alias. Use index templates so that every rolled-over index starts with the right mappings.
:::

:::depth Senior | Why dedicated masters and a modest heap | Garbage collection pauses can look like death.
If masters also hold data, a long pause during a heavy query can trigger an election in the middle of an incident. Three dedicated master-eligible nodes keep a majority after losing one, and five after losing two. An election needs a majority of the voting set, which is why a network split cannot produce two working masters.

Set `cluster.initial_master_nodes` only for the first bootstrap, then remove it. Left in place, a restarted node with an empty disk can form a second cluster of its own.

On data nodes, give about half the memory to the heap and stay below roughly 30 GB so the JVM keeps compressed object pointers. On a 64 GB host that is around 26 to 30 GB. The other half is not idle: Lucene relies on the operating system's file cache, and `doc_values` are served from it. A node with a huge heap and no file cache searches slowly.

At 20,000 searches a second, also add coordinating-only nodes, so that merging results does not compete with indexing for heap.
:::

:::depth Senior | Overload and noisy tenants | Reject early, then find the query.
Full indexing or search queues return 429, and memory circuit breakers reject requests that would exhaust the heap. Both are protection working.

Find the expensive work with the tasks API and slow logs, and cancel it. Typical culprits are very high cardinality aggregations, leading wildcards, scripts over every document and deep paging.

Stop tenants from doing this to each other with limits in your API layer: cap time ranges, page sizes and aggregation buckets, set a search timeout and give each tenant a concurrency limit. A dashboard that refreshes a 90 day aggregation every 5 seconds is a real and common attacker.

Shared clusters have weak built-in isolation, so a heavy tenant may need dedicated nodes. Caching helps only for repeats: the shard request cache keeps aggregation results for unchanged shards, so round time ranges to the minute. A query ending in `now` is different every time and is not cached. Give operators a way to block one query pattern quickly during an incident.
:::

:::depth Staff | Tiers and disaster recovery | Replicas are not backups.
A lifecycle policy moves indices from hot NVMe to warm at about 7 days, then cold at 30, then a frozen tier at 90 that reads searchable snapshots from object storage, and deletes them at 365. Warm and cold hold ordinary shards on cheaper disks. Only frozen is partially mounted, so its queries fetch from object storage and are far slower. Force-merge read-only indices when the measured saving justifies the I/O.

Replicas copy your mistakes, so keep snapshots and rehearse restores. Snapshots are incremental, which makes every 15 minutes affordable. Restoring tens of terabytes still takes hours, so restore the recent indices first. Save templates and policies too, not only data.

For regional failure, cross-cluster replication keeps a follower that lags the leader. Failover means stopping replication, making the follower writable, redirecting clients and replaying anything missing from the source of truth. Plan the way back too, and fence the old region so that late writers do not keep feeding it.
:::

:::depth Staff | Keeping the index in step with the database | Stale writes must not win.
Feed the index from the database's [change stream](/system-design/problems/102-cdc-pipeline), not with two writes from the application. A dual write that half fails leaves silent drift.

Events can be retried or reordered. Send the row's version with `version_type=external`, so Elasticsearch rejects anything older than what it has. The rejection is a 409, which the consumer should treat as success.

Deletes need the same care. The record of a deleted document's version is only kept briefly, 60 seconds by default, so a very late update can bring the document back. Either keep a soft-deleted flag in the index, or make sure replays preserve order per key.

To rebuild, create a new index, start capturing changes, copy a snapshot of the source, apply the captured changes, compare counts and samples, then move the alias. Capture must begin before the copy, or writes made during it are lost.
:::
