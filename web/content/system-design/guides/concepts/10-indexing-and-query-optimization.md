An index is a second, sorted copy of a few columns that lets the database jump to the rows you want. The goal is simple: read about as many rows as you return, already in the order you need. Every index you add to get there is also paid for on writes.

> **The answer in 30 seconds.** Write the query first, then build the index for it: equality columns, then the sort columns, then any range. Paginate with a cursor on a unique sort key, not `OFFSET`. Prove it with `EXPLAIN` on realistic data, and remember that every index slows inserts, updates and deletes and takes memory.

## Why it matters

Without a useful index, returning twenty messages can mean reading all million rows of the table. The query works in testing, then falls over in production, and no amount of extra application servers helps.

The number to watch is **rows examined divided by rows returned**. A ratio near 1 is healthy. A ratio of 50,000 means the database is doing almost all of its work for nothing.

In an interview, "add an index on `user_id`" says nothing about sort order, pagination, how selective the column is, or whether the request reaches the right machine. A local index cannot help you find the right shard. [Partitioning](/system-design/core-concepts/09-sharding-and-partitioning) decides that first.

## How it works

### The B+Tree

Most database indexes are B+Trees. Upper pages hold separator keys that steer the search. Leaf pages hold the indexed values in sorted order with a pointer to the row, and link to their neighbours.

```diagram
                   [ 40 | 80 ]                  root
                        |
         +--------------+--------------+
         |              |              |
    [ 10 | 25 ] <> [ 40 | 60 ] <> [ 80 | 90 ]   leaves: sorted keys and row pointers
                                                <> means neighbours are linked
```

A lookup walks from root to leaf, then reads along the leaves until the condition stops matching. The cost is roughly `O(log N + M)`, where M is the number of matching entries read. The tree is very wide: with a few hundred keys per page, three levels cover about 27 million rows and four cover about 8 billion. Upper levels usually stay in memory.

That formula is not a latency promise. Cold pages, random row fetches, lock waits, sorts that spill to disk, network transfer and bad estimates dominate real queries. If a condition matches half the table, a sequential scan can beat the index, and the optimizer uses table statistics to decide.

### Composite indexes

An index on `(A, B, C)` is sorted by A, then by B within each A, then by C within each A and B. You can seek on `A`, or on `A, B`. A filter on `B` alone normally cannot seek, although some engines can skip through the values of A when there are few of them.

The working rule: **equality columns first, sort columns next, range columns after**. A column that follows a range cannot narrow the same contiguous block of the index.

Here is the newest page of one chat conversation:

```sql
SELECT message_id, sender_id, body, conversation_seq, sent_at
FROM messages
WHERE conversation_id = :conversation
  AND (conversation_seq, message_id) < (:last_seq, :last_message_id)
ORDER BY conversation_seq DESC, message_id DESC
LIMIT 50;

CREATE INDEX messages_history
  ON messages (conversation_id, conversation_seq DESC, message_id DESC);
```

One seek lands just past the cursor, the next 50 entries are already in order, and nothing is sorted. The first page simply omits the cursor condition.

Treat the rule as a starting point. Several ranges, grouping, mixed sort directions and engine rewrites can change the best layout, so read the plan. The same access idea appears in [real-time chat](/system-design/problems/07-real-time-chat) on Cassandra, where conversation ID and a sequence bucket choose the partition and the clustering order serves recent messages. A relational composite index and a Cassandra partition and clustering key are different machinery for a related problem.

### Covering indexes

A secondary index usually holds the indexed columns plus a way to find the row. If the query needs other columns, each match costs one more lookup. A **covering index** carries those columns too, so the engine can answer from the index alone.

```sql
SELECT conversation_id, last_message_seq, updated_at
FROM user_conversations
WHERE user_id = :uid
  AND (updated_at, conversation_id) < (:cursor_time, :cursor_id)
ORDER BY updated_at DESC, conversation_id DESC
LIMIT 30;

CREATE INDEX inbox_page ON user_conversations
  (user_id, updated_at DESC, conversation_id DESC)
  INCLUDE (last_message_seq);
```

Do not add every column just in case. A wide index takes memory from the buffer pool and costs more on every change. In PostgreSQL, an index-only scan still visits the table for pages not marked all-visible, so covering does not guarantee zero table reads.

### Where the row lives

| Engine | Main row layout | Secondary index entry points to |
|---|---|---|
| MySQL InnoDB | Rows stored inside the primary key tree | The primary key value |
| PostgreSQL | Rows in an unordered heap | The row's physical location |

So a long primary key makes every InnoDB secondary index bigger. This is layout, not proof that one engine is always faster.

## Choosing and trade-offs

### Match the structure to the question

| Structure | Good at | Cost | Seen in |
|---|---|---|---|
| B+Tree | Equality, ranges, prefix match, sorted pages | Page maintenance on writes | Chat history, orders per customer, unique idempotency keys |
| Hash | Exact equality only, no order | Collisions and resizing | Session or token lookup |
| Inverted index | Words or labels to matching IDs, intersections, ranking | An indexing pipeline, segment merges, freshness lag | Product search, logs, metric labels |
| Spatial cells or R-tree | Nearby candidates and bounding areas | Choosing cell size, hot dense cells | Driver matching, nearby places, geofences |
| LSM tree with SSTables | Heavy write rates into sorted immutable files | Compaction and reads across several levels | Logs, metrics blocks, write-heavy key-value stores |

Three of these come up often:

- **Text search.** `LIKE '%term%'` cannot seek in an ordinary B+Tree. An inverted index maps each term to the documents containing it, then filters, intersects and scores them. The [e-commerce](/system-design/problems/22-ecommerce-platform) design feeds Elasticsearch from the database's change log. A stale "in stock" filter there must never authorise a checkout. See [search and inverted indexes](/system-design/core-concepts/40-search-and-inverted-index-fundamentals).
- **Location.** Geohash, S2 or H3 cells return candidates, not answers. You still filter by exact distance, road access, freshness and availability, and a city-centre cell can run hot. See [geospatial indexing](/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2) and [ride hailing](/system-design/problems/19-ride-hailing-uber).
- **Metrics.** Each label maps to a set of series IDs. Intersect the sets, then skip time blocks outside the range. A label such as request ID creates more series metadata than useful samples, so the [time series database](/system-design/problems/86-time-series-database) caps cardinality.

### Partial and expression indexes

A **partial index** stores only rows matching a fixed condition. It suits a hot queue where finished rows far outnumber pending ones. The query must imply the index condition, or the index is not used.

```sql
CREATE INDEX outbox_pending ON outbox (created_at, outbox_id)
WHERE published_at IS NULL;

-- an ordinary index on email does not help this filter
SELECT user_id FROM users WHERE lower(email) = lower(:email);

CREATE UNIQUE INDEX users_email_lower ON users (lower(email));
```

An **expression index** makes the computed value searchable, and every write computes and maintains it. If many queries and uniqueness rules need one canonical form, normalise the value when you write it instead. Either way, decide your case and collation rules. Lowercasing does not solve every international identifier.

Index the referencing side of foreign keys on purpose. PostgreSQL does not do it for you, so finding children or cascading a delete can scan the whole child table. And a **unique index is a concurrency tool**: when two requests claim the same idempotency key, it lets exactly one win.

### Pagination

`LIMIT 50 OFFSET 50000` still finds and throws away 50,000 rows. **Keyset pagination** seeks past the last sort key you returned, so page 1,000 costs the same as page 1.

- End the sort with a unique column, such as `(created_at DESC, id DESC)`. With `conversation_seq < :last_seq` alone, rows sharing that sequence are skipped when a page ends between them.
- Encode or sign the cursor, so a client cannot quietly change the order or the ranking version.
- New rows at the top do not disturb the next older page. A live relevance score is different: every item can move, so a score cursor still skips and repeats. Ranked feeds need a snapshot of candidate IDs or session state, as the [news feed](/system-design/problems/06-news-feed-system) does.
- Check permissions again when serving a cached or snapshotted result. A cursor is not authorisation.

The cost of keyset is that you cannot jump to page 400. Offer filters or date jumps instead.

## Failure modes

### Read the plan

Run `EXPLAIN (ANALYZE, BUFFERS)` on PostgreSQL against realistic data. Compare estimated and actual rows, loop counts, pages read from cache and disk, sort spills and time. `ANALYZE` really executes the statement, so be careful with a write. MySQL reports different fields, so its plan vocabulary does not carry over.

| Symptom | Likely cause | What to do |
|---|---|---|
| Estimates far from actual | Old statistics, skew or correlated columns | Refresh statistics, add extended statistics. A new index alone will not fix a bad estimate |
| Index not used | Wrong leftmost column, implicit cast, function around the column, low selectivity | Fix the query or index, or accept that a scan is cheaper |
| Many row lookups | Index finds rows but lacks columns | Select less, cover the fields, or change the order of columns |
| Separate sort step | Index order does not match `ORDER BY` | Put the sort columns after the equalities |
| Writes got slower | Too many or too wide indexes | Drop unused and duplicate ones |

### The write bill

One insert into a table with five secondary indexes updates six structures. Updates and deletes leave maintenance behind too. Building a large index on a live table costs disk and CPU and can block writes, so use the engine's online build, such as `CREATE INDEX CONCURRENTLY`.

LSM engines avoid updating trees in place by writing immutable files and merging them later. Reads may check several levels, and [Bloom filters](/system-design/core-concepts/26-bloom-filter) skip files that cannot hold the key. Write-optimised still means writing each byte more than once. The [PostgreSQL internals](/system-design/problems/105-relational-database-postgresql) design connects these choices to heap pages, the write-ahead log and row versions.

The finished state is a bounded path: few partitions, few matching entries, no needless sort or row fetch, and a write cost you can afford. Add a [cache](/system-design/core-concepts/12-caching-patterns-and-invalidation) after that, not to hide a table scan that will return on every miss.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Index every column we filter on" | One composite index per important query, in the right column order |
| "Add an index on `user_id`" | `(user_id, created_at DESC, id DESC)` for this newest-first page |
| "Use `OFFSET` for pages" | A keyset cursor with a unique tie-breaker |
| "Indexes make the database faster" | They speed these reads and slow every write |
| "The database will use it" | Check the plan, since a low-selectivity index is often ignored |
| "Search with `LIKE`" | An inverted index, fed asynchronously, with stated lag |

## 60-second recall

- **Measure:** rows examined against rows returned.
- **Order:** equality, then sort, then range.
- **Leftmost:** `(A,B,C)` serves A and A,B, not B alone.
- **Covering:** avoids row lookups, costs space.
- **Pages:** keyset with a unique final column.
- **Special shapes:** inverted for text, cells for location, LSM for heavy writes.
- **Proof:** `EXPLAIN ANALYZE` on realistic data.

:::depth Senior | One query, three indexes | The column order decides whether you read 20 rows or 80,000.
The query: a seller's 20 newest paid orders.

```sql
SELECT id, total FROM orders
WHERE seller_id = 7 AND status = 'PAID'
ORDER BY created_at DESC, id DESC LIMIT 20;
```

Say seller 7 has 80,000 orders, 90% of them paid.

`(seller_id)` finds all 80,000, fetches each row to check the status, keeps 72,000, sorts them and returns 20.

`(seller_id, created_at DESC, id DESC)` walks newest first and stops after about 22 rows, because most are paid. Good here. For `status = 'REFUNDED'` at 0.1%, it walks about 20,000 entries to collect 20.

`(seller_id, status, created_at DESC, id DESC)` seeks straight to the matching block and reads 20 entries for any status. It is the best for this query, and it does not give you newest orders across all statuses without a sort or a merge.

If only pending orders are ever listed, a partial index `(seller_id, created_at DESC, id DESC) WHERE status = 'PENDING'` is far smaller than any of these.

The lesson to say aloud: choose from the query and the data distribution, not from a list of columns.
:::

:::depth Senior | Why an update can cost more than you think | Indexing a column that changes often turns a cheap update into many writes.
PostgreSQL never overwrites a row. An update writes a new row version. When no indexed column changed and the same page has room, it can do a **heap-only tuple** update, and the indexes need no new entries.

Now index `last_seen_at`, which changes on every request. That optimisation is lost: each update adds entries to the indexes on the table, not only the one on `last_seen_at`. Dead entries pile up until vacuum cleans them, the indexes bloat, and write-ahead log volume grows.

At 5,000 updates a second on a table with four indexes, the difference is roughly 5,000 versus 25,000 structure writes a second.

Options, cheapest first: do not index the column, and answer "who was active recently" from a cache. Coarsen it, writing at most once a minute per user, which cuts the writes by orders of magnitude for a chatty client. Move the volatile column into a narrow table of its own. Or keep presence in an in-memory store, as the [presence system](/system-design/problems/50-user-presence-system) does, if losing it on restart is acceptable.
:::

:::depth Staff | Adding an index to a billion-row table safely | The dangerous part is the rollout, not the syntax.
A normal `CREATE INDEX` in PostgreSQL blocks writes to the table while it builds. `CREATE INDEX CONCURRENTLY` does not, at the price of scanning twice and waiting for older transactions to finish. It cannot run inside a transaction block, and if it fails it leaves an invalid index behind that still costs writes until you drop it.

A safe rollout:

1. Check free disk for the index and the extra write-ahead log.
2. Look for long-running transactions, which stall the build.
3. Build concurrently during quieter hours, watching replica lag and latency.
4. Confirm the index is valid, then confirm the plan uses it.
5. Remove the index it replaces only after usage statistics on the primary and every replica show it idle.

Statistics reset and monthly jobs can hide real use, so wait through a full business cycle. On MySQL, check which online algorithm the change supports before assuming it will not block.

On a sharded fleet, do it a few shards at a time and keep the application able to run with or without the index.
:::
