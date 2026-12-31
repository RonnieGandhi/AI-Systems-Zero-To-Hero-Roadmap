Elasticsearch is a distributed search engine built on Apache Lucene. It finds the documents that best match some words, filters them and counts them, quickly, across many machines.

> **The answer in 30 seconds.** Use Elasticsearch as a derived search index, fed from a database that holds the truth. It is good at full-text relevance, combined filters and facet counts. It is near real-time, not immediate: a new document usually becomes searchable about a second later. Choose your mappings and shard count deliberately, and keep the ability to rebuild the index from the source.

## When to reach for it

| You need | Elasticsearch gives you | Think twice when |
|---|---|---|
| Search words in text, ranked | Inverted index and BM25 scoring | An exact match on one column is enough |
| Many optional filters at once | Fast intersection of filters | Two or three fixed filters, which a database index handles |
| "Brand (42), Colour (17)" counts | Aggregations | Counts must be exact for billing |
| Typo tolerance and autocomplete | Fuzzy queries, edge n-grams, suggesters | A small static list fits in memory |
| Log search over time | Time-based indices and data streams | You only aggregate numbers, so a columnar store is cheaper |
| Transactions or joins | Very little | Always use a database |

For modest volume, PostgreSQL full-text search with a GIN index avoids a second system and a sync pipeline. Say that before adding a cluster.

## How it works

### The inverted index

A normal table goes from document to words. An inverted index goes from word to documents.

```
doc 1: "Red running shoes"
doc 2: "Trail running jacket"

term     ->  documents
jacket   ->  2
red      ->  1
running  ->  1, 2
shoes    ->  1
trail    ->  2
```

A query for `running shoes` looks up two short lists and combines them. It never reads documents that contain neither word.

Before indexing, an **analyzer** turns text into terms: split into words, lowercase, and optionally strip endings so that "runs" and "running" match. The same analysis must apply to the query, or words that look identical fail to match.

Ranking uses BM25 by default. A term scores higher when it is rare across the index and frequent in this document, and long documents are penalised somewhat. See [search and inverted indexes](/system-design/core-concepts/40-search-and-inverted-index-fundamentals).

### Mappings decide what you can ask

| Field type | Indexed as | Use for |
|---|---|---|
| `text` | Analyzed terms | Full-text search |
| `keyword` | The exact value | Filters, sorting, aggregations, IDs |
| Numbers, `date` | Structures for ranges and sorting | Price and time filters |
| `dense_vector` | A nearest neighbour graph | Semantic search |
| `nested` | Each array item kept separate | "Same variant is red **and** size 9" |

```json
PUT /products
{
  "settings": { "number_of_shards": 3, "number_of_replicas": 1 },
  "mappings": {
    "properties": {
      "title":    { "type": "text" },
      "brand":    { "type": "keyword" },
      "price":    { "type": "scaled_float", "scaling_factor": 100 },
      "in_stock": { "type": "boolean" }
    }
  }
}
```

Most existing field types cannot be changed in place. You create a new index and reindex. So put an **alias** such as `products` in front of `products_v3`, and switch the alias when the new one is ready.

### Query and filter are different

```json
GET /products/_search
{
  "query": {
    "bool": {
      "must":   [ { "match": { "title": "running shoes" } } ],
      "filter": [
        { "term":  { "brand": "acme" } },
        { "range": { "price": { "lte": 100 } } }
      ]
    }
  }
}
```

`must` clauses affect the score. `filter` clauses answer yes or no, skip scoring and can be cached. Put every exact condition in `filter`.

### The write path: acknowledged is not searchable

```board
title: From write to searchable
db [0,0] yellow: Source database | holds the truth
idx [1,0] white: Indexer | bulk requests | versioned
prim [2,0] green: Primary shard | translog fsync | memory buffer
rep [3,0] blue: Replica shard | same operations
seg [2,1] yellow: Searchable segment | created by refresh
query [1,1] white: Search request

db ..> idx
idx -> prim
prim -> rep
prim ..> seg: refresh
query -> seg
```

1. The request goes to the primary shard for that document ID.
2. The primary adds it to an in-memory buffer and to the **translog**, a crash-recovery log.
3. It forwards the operation to the in-sync replicas.
4. With the default translog durability, primary and in-sync replicas flush the translog to disk before the client gets success.
5. Later, a **refresh** turns the buffer into a new segment that searches can see. The default interval is one second, and an index that nobody has searched recently may wait until a search arrives.

So a user who creates a listing and searches immediately may not find it. Show the new item from the database response, or request `refresh=wait_for` on that one write. Do not force a refresh on every write.

Getting a document by ID is real-time. Search is not.

Segments never change once written. An update writes a new document and marks the old one deleted, and background **merges** reclaim the space. Frequently updated fields, such as a live view count, are a poor fit.

### Keeping it in step with the database

Writing to both from the application drifts: one call fails and nobody notices. Feed the index from change data capture or an outbox, and use the source row version so a late event cannot overwrite a newer one.

```
PUT /products/_doc/42?version=1718&version_type=external
```

Elasticsearch rejects a version that is not higher than the stored one. That rejection is a success for your indexer: it already has newer data. See [ordered facts and derived views](/system-design/playbooks/ordered-facts-and-derived-views) and the [CDC pipeline](/system-design/problems/102-cdc-pipeline).

## Scaling and failure

### Shards and replicas

An index is split into **primary shards**, each a complete Lucene index, placed on different nodes. Each primary has **replica** copies for failover and extra read capacity. The primary count is fixed at creation, apart from split and shrink operations that build a new index. The replica count can change at any time.

A search goes to one copy of **every** shard, each returns its best matches, and the node handling the request merges them and fetches the winners. More shards means more work per query and a higher chance that one is slow.

Plan around **10 to 50 GB per shard**, which is the usual published guidance.

```
data:     300 GB of primary index
shards:   300 / 30 GB         = 10 primaries
copies:   1 replica           = 600 GB
disk:     leave about 30% free for merges and recovery
```

Too many small shards is the common mistake. Each one costs memory and cluster metadata.

### Routing

By default the shard is chosen by hashing the document ID. If every query is for one tenant, route by tenant ID, and a search touches one shard. The price is that a big tenant makes a big, hot shard.

### Time-based data

For logs, never delete old documents one by one. Write to an index per period, using data streams and lifecycle policies that roll over by size or age, move old indices to cheaper nodes and delete whole indices. Deleting an index is nearly free. This is the core of [log aggregation and search](/system-design/problems/41-log-aggregation-search).

### What fails

| Failure | What happens | What you do |
|---|---|---|
| Data node dies | Replicas are promoted, new copies are built | Keep at least one replica in another zone |
| All copies of a shard lost | Cluster turns red, results are partial or fail | Restore a snapshot, replay changes |
| Bulk returns 429 | Write queues are full | Back off with jitter and keep events in Kafka |
| Heap pressure | Long pauses, nodes drop out | Fix huge aggregations and shard counts |
| Disk near full | New shards are not allocated, then indices turn read-only | Add capacity before the watermarks |

Run three master-eligible nodes, so a majority can elect one master. Green means all copies are assigned, yellow means a replica is missing, red means a primary is missing.

Take snapshots to object storage. Replicas protect against a dead machine, not against a bad delete.

### Paging deeply

`from` plus `size` is capped at 10,000 results by default, because every shard must produce that many candidates. To walk further, open a point in time and use `search_after` with the last result's sort values. Users rarely need page 500, so limit it in the product.

## When not to use it

- It would be the only copy of important data.
- You need transactions across documents. Writes are atomic per document only.
- You need a change to be visible to search the instant it is saved.
- Documents change many times a second.
- The data is small and a database index or `LIKE` with a trigram index will do.

You will see it applied in a [search engine](/system-design/problems/12-search-engine) and an [Elasticsearch search cluster](/system-design/problems/117-elasticsearch-search-cluster). For meaning-based matching, pair it with the ideas in [vector retrieval](/system-design/technologies/vector-retrieval).

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Store everything in Elasticsearch" | The database is the truth and the index is rebuilt from it |
| "Results appear instantly" | Searchable after a refresh, about a second by default |
| "Add more shards to go faster" | Shards add query fan-out, replicas add read capacity |
| "Write to both database and index" | Stream changes from the database, with versions |
| "Sort by a text field" | Sort on a `keyword` field |
| "Elasticsearch handles it" | Name the fields, the query, the shard count and the routing key |

## 60-second recall

- **Core:** inverted index from term to documents, scored by BM25.
- **Mapping:** `text` to search, `keyword` to filter and sort.
- **Visibility:** durable on acknowledgment, searchable after refresh.
- **Shards:** fixed primaries, adjustable replicas, about 10 to 50 GB each.
- **Query:** scatter to every shard, gather and merge.
- **Sync:** change stream plus external versions.
- **Recover:** aliases for reindexing, snapshots for disasters.

:::depth Senior | Why your counts are approximate | Each shard only knows its own documents.
Ask for the top five brands across ten shards. Each shard returns its own top candidates and the coordinating node adds them up. A brand that ranks just below the cut on many shards can be missed or undercounted, even though its total is large.

Elasticsearch asks each shard for more candidates than you requested (`shard_size`) and reports an error bound, `doc_count_error_upper_bound`, in the response. Raising `shard_size` improves accuracy and costs memory.

Distinct counts are also estimates. The `cardinality` aggregation uses HyperLogLog++, which trades a small error for bounded memory.

Scores have the same property. Term rarity is computed per shard by default, so two identical documents on different shards can score slightly differently. With plenty of data spread evenly this hardly matters. With a tiny index over many shards it can look like a bug. Use one shard for tiny indices, or ask for global statistics with `dfs_query_then_fetch` and pay an extra round trip.

If a number feeds an invoice, compute it from the source of truth or a warehouse.
:::

:::depth Senior | Reindexing without downtime | Build the new one beside the old one.
You need a new analyzer or field type. Do this:

1. Create `products_v4` with the new mapping, with replicas set to 0 and refresh disabled to load faster.
2. Start copying, from the source database or with the `_reindex` API.
3. Keep live changes flowing into both indices, or replay the change stream from a position recorded before the copy began.
4. Restore replicas and refresh, then compare document counts and sample queries.
5. Move the alias from `v3` to `v4` in one atomic `_aliases` call.
6. Keep `v3` for a while so you can switch back, still receiving updates.

External versions make step 3 safe: an old row arriving from the bulk copy cannot overwrite a newer live change. Deletes are the trap. If a document is deleted during the copy, the bulk load can bring it back once the deletion record has been forgotten. Replay deletes after the copy, or keep soft-delete markers in the index until the reindex is finished.
:::

:::depth Staff | Sizing and protecting a shared cluster | One expensive query can hurt everyone.
Split roles as the cluster grows. Dedicated master nodes keep cluster state stable. Data nodes hold shards. Coordinating-only nodes absorb the memory spike of merging large results. Give the Java heap no more than half the machine's memory and stay below roughly 30 GB, because Lucene depends on the operating system file cache for speed.

Then limit what callers can do. Never expose the raw query language to clients. A leading wildcard, a deeply nested aggregation or a huge `size` can exhaust a node. Put a search service in front that builds queries from a small set of parameters, adds the tenant filter itself, and sets timeouts.

Mind mapping explosion. If you index arbitrary user-defined keys as fields, the mapping grows without bound and every node carries it. The default limit is 1,000 fields per index. Use the `flattened` type for open-ended key and value data.

For isolation, give very large tenants their own index and let small ones share. Routing alone is a placement hint, not a security boundary.
:::
