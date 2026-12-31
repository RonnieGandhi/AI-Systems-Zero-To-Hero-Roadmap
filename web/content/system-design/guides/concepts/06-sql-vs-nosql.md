The choice between SQL and NoSQL is a choice about which work is easy and which is expensive. Decide it from what must commit together and how you will read it.

> **The answer in 30 seconds.** Default to a relational database for data with rules across records: money, bookings, orders. Use a key-value or wide-column store when you know the queries in advance, each one fits inside one partition, and you need more write throughput or data than one primary holds. Add a specialised store for a different access pattern, and name one source of truth.

## Why it matters

"SQL for consistency, NoSQL for scale" is too rough to design with. PostgreSQL can partition and replicate. Several NoSQL databases offer conditional writes and multi-item transactions. Distributed SQL databases give you transactions across many nodes.

The better questions are:

- Which records must change together, or not at all?
- Which queries run most, with what filters, order and freshness?
- What happens to those guarantees when a node or network fails?

A store that cannot enforce "never sell the same seat twice" in its failure case is out, however fast its benchmark is.

## How it works

### Choose in four steps

1. **Write the atomic unit.** One cart item. A trip plus its driver assignment. Two ledger entries plus two balances.
2. **List the hot queries.** Filters, sort order, page size, acceptable staleness and write rate.
3. **Choose the ownership key.** Keep the atomic unit and the main query on the same partition if you can, and say how the second and third queries work.
4. **Assign authority.** For each store: system of record, derived copy, or disposable.

### The five data models

| Model | Natural unit | Good at | Watch for |
|---|---|---|---|
| Relational | Rows in related tables | Transactions, joins, constraints, new queries | Cross-shard transactions, large joins, lock contention |
| Key-value | One item found by key | Fast, predictable get and put, easy partitioning | Other queries, rules across items |
| Wide-column | Sorted rows inside a partition | Heavy appends and bounded time-ordered reads | Hot partitions, scans, one table per query |
| Document | A nested object | Varied fields read and written together | Huge documents, growing arrays, rules across documents |
| Graph | Nodes and edges | Following relationships to varying depth | Very connected nodes, hard to partition |

### Relational: rules across records

The [banking ledger](/system-design/problems/78-banking-ledger-system) needs the two entries, both balances, the request's idempotency record and an outgoing event to commit as one.

```sql
BEGIN;
-- Lock both accounts in ID order, so two opposite transfers cannot deadlock.
SELECT id FROM balances
 WHERE id IN (:from, :to) ORDER BY id FOR UPDATE;

UPDATE balances SET amount = amount - 100
 WHERE id = :from AND amount >= 100;   -- 0 rows: ROLLBACK, not enough money

UPDATE balances SET amount = amount + 100 WHERE id = :to;

INSERT INTO entries (transfer_id, account_id, delta)
VALUES (:t, :from, -100), (:t, :to, 100);

INSERT INTO outbox (transfer_id, topic) VALUES (:t, 'transfers');
COMMIT;
```

The idempotency record and any further checks belong in the same transaction. The point is that the database rejects half a transfer, which a chain of service calls cannot promise.

ACID does not mean no surprises. The [isolation level](/system-design/core-concepts/42-transaction-isolation-and-mvcc) decides which concurrent anomalies can happen. Whether a commit survives a crash depends on [log flush](/system-design/core-concepts/23-wal-and-data-durability) and replication settings. See [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state).

### Partitioned stores: the query is the key

In a wide-column or key-value store, the **partition key** picks the machine and the **sort key** orders items inside it. You design the table for the query.

```sql
-- Cassandra: an author's posts, newest first, from one partition
CREATE TABLE posts_by_author (
  author_id  uuid,
  created_at timestamp,
  post_id    uuid,
  body       text,
  PRIMARY KEY ((author_id), created_at, post_id)
) WITH CLUSTERING ORDER BY (created_at DESC, post_id ASC);

SELECT post_id, body FROM posts_by_author
 WHERE author_id = ? AND created_at < ?
 LIMIT 20;
```

This read stays fast at any size. But "posts with this hashtag" needs a second table keyed by hashtag. You have traded a join at read time for two writes and the job of keeping them in step. Decide which table is the truth and how to rebuild the other.

A query without the partition key asks every node or scans. Secondary indexes do not always save you, and a filter matching many rows still fans out widely. In DynamoDB, a global secondary index is a second partitioned copy with its own capacity, updated asynchronously, so it can lag.

An author with millions of posts also makes one partition huge. Add a time bucket to the key, such as `(author_id, month)`.

The [key-value store](/system-design/problems/03-key-value-store) design leaves out joins and multi-key transactions on purpose. That is what keeps partitioning and replication simple.

### Storage engines: a separate choice

| | B-tree | LSM tree |
|---|---|---|
| Write | Update sorted pages in place | Append to a log and memory, flush sorted files |
| Read | Short, predictable path | May check several files |
| Background work | Vacuum or page maintenance | Compaction merges files |
| Suits | Mixed reads and updates, ranges | Heavy appends: messages, telemetry |

LSM writes are cheap, but compaction uses CPU and disk. If it falls behind, reads get slow and unpredictable. B-trees pay with random writes and page splits. Neither label gives you a throughput number, so test with your own key spread, record size and read to write ratio. A single-node benchmark says little about a cluster.

Very high metric ingestion is a case where a general row store struggles, and a [time-series database](/system-design/problems/86-time-series-database) with time partitioning, compression and expiry fits better. At modest volume PostgreSQL, or TimescaleDB on top of it, is simpler and entirely correct, especially if you join to other tables.

### Consistency belongs to a path

"NoSQL is eventually consistent" and "SQL is strongly consistent" are both wrong as blanket statements. A relational read replica can be stale. A partitioned store can offer a conditional single-item write or a strongly consistent read. Name the operation.

For a replicated key with N copies, waiting for W write acknowledgements and R read replies where `R + W > N` means the two sets overlap. That helps reads see recent writes. It does not alone make a leaderless store linearizable, given concurrent writes, stand-in nodes and timestamp-based conflict rules.

Conflict rules have meaning. "Last write wins" silently drops one of two concurrent updates. Version vectors detect the conflict and hand the merge to your code. Merging two carts is reasonable. Resolving two debits by timestamp is not.

Caches and search indexes add their own delay. A committed write followed by an asynchronous index update still gives a stale search for a moment.

## Choosing and trade-offs

### When one database is not enough

Bigger hardware and read replicas keep the relational model longest, though replicas add no write capacity. When writes, storage or recovery time outgrow one primary, partition around the atomic unit, not just for even row counts.

A ledger sharded by account can adjust one account locally. A transfer between shards loses the single transaction. The ledger design uses a saga: each shard commits its own balanced posting through a holding account, so money in transit stays visible until it arrives. Retries and reconciliation become core features.

Distributed SQL or two-phase commit are the alternatives. They give atomic commit across nodes, but network delay, contention and node failure are still there. Compare in [2PC and sagas](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).

Hot keys survive partitioning. A large merchant's balance row or a celebrity's timeline can take far more work than average. Split writes into buckets only if the totals and read cost still make sense.

### Several stores, one truth

```board
title: One source of truth, several copies
app [1,0] white: Services
pg [0,1] green: PostgreSQL | users, orders, ledger | the source of truth
redis [1,1] yellow: Redis | sessions, rate limits
wide [2,1] yellow: Wide-column store | chat history, timelines
log [0,2] purple: Change log | from outbox or CDC
search [1.5,2] yellow: Search index | rebuildable

app -> pg
app -> redis
app -> wide
pg ..> log
log ..> search
```

A [ride-hailing system](/system-design/problems/19-ride-hailing-uber) shows a sensible split. PostgreSQL owns trip state and driver assignment. Redis holds current driver locations and short-lived reservations. A log carries events, and location trails go to a write-optimised store. Redis never decides who finally got the ride.

Connect the truth to derived stores with a transactional outbox or change data capture (CDC), which reads changes from the database log. "Commit, then hope the publish works" loses data when the process dies between the two. Consumers skip duplicates, copies can be rebuilt, and each says how stale it may be.

Do not add a database per noun. A second store needs a clearly different access pattern or guarantee: object storage for media, a search index for text, Redis for hot temporary state, wide-column for high-rate history. Each one also needs an owner, replay, retention, monitoring and deletion. [Partitioned and analytical stores](/system-design/technologies/partitioned-and-analytical-stores) goes further.

The strongest answer is often plain: start with PostgreSQL and good indexes, add a cache when the hot set justifies it, and add a specialised store only when a measured access pattern demands it.

## Failure modes

| Failure | How it shows | Guard |
|---|---|---|
| Hot partition | One node busy, others idle | Better key, time buckets, write splitting |
| Query without the key | Slow, expensive cluster-wide reads | A table or index per real query |
| Lost update | Two writers, one change disappears | Conditional write or row lock |
| Dual write | Database and index disagree forever | Outbox or CDC, plus a rebuild job |
| Stale replica read | A user's change seems to vanish | Read from primary for that user |
| Compaction backlog | Rising read latency | Capacity headroom and alerts |
| Unbounded document or partition | Slow reads, size limits hit | Split by time or child records |

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "NoSQL because it scales" | "Writes exceed one primary and every query has a partition key, so wide-column fits" |
| "SQL cannot scale" | "Indexes, replicas and partitioning go far, and I shard when writes force it" |
| "MongoDB has no schema, so it is flexible" | "The schema moves into the application, and old documents still need handling" |
| "R plus W greater than N gives strong consistency" | "It gives overlap, not a single order for concurrent writes" |
| "Write to the database and then to search" | "Publish from an outbox, so a crash cannot lose the update" |

## 60-second recall

- **Start** from the atomic unit and the hot queries.
- **Relational:** rules and joins across records.
- **Partitioned:** known queries, one partition each, copies per query.
- **Engine:** B-tree for reads and updates, LSM for appends.
- **Consistency:** state it per operation.
- **Sharding:** cross-shard work needs a saga or distributed commit.
- **Many stores:** one truth, derived copies fed by outbox or CDC.

:::depth Senior | Modelling the same feature both ways | The design work moves from the query to the write.
Take orders with line items. The screens needed: one order with its items, a customer's recent orders, and all orders containing a given product.

Relational: `orders` and `order_items`, indexes on `(customer_id, created_at)` and on `product_id`. All three queries work, a new one usually needs only an index, and an order with its items commits in one transaction.

Partitioned key-value: partition key `customer_id`, sort key `order_date#order_id`, items nested inside the order. The customer's recent orders is one fast read. One order by ID needs either the customer ID and order date in the request (the full key) or a second index on `order_id`. Orders by product needs another projection keyed by `product_id`, written on every order, with its own risk of a hot partition for a bestseller.

Neither is wrong. The first keeps options open at the price of one primary's write limit. The second scales writes and reads for the planned paths and makes every new question a data migration or a pipeline.

Say which queries you are optimising, and which you are deliberately making expensive.
:::

:::depth Senior | Conditional writes get you further than you think | A single-item compare and set covers many invariants without a transaction.
Many rules involve one record. Claim a username: insert only if the key does not exist. Sell from stock:

```sql
UPDATE stock SET qty = qty - 1 WHERE sku = ? AND qty >= 1;
```

Update a document safely: write only if the version is still the one you read, and retry if it is not. Key-value stores offer the same thing as a condition expression or a lightweight transaction.

The invariant holds because the check and the write are one step at the record's owner. Reading, deciding in the application, then writing is a race.

Two costs. In leaderless stores, conditional writes need a round of consensus among replicas and are much slower than plain writes, so use them only where needed. And under heavy contention on one record, most attempts fail and retry, which wastes work. A queue in front of that record, or splitting stock into several buckets that each sell independently, behaves better.

When the rule spans two records on different partitions, a conditional write is no longer enough. That is the point to use a transaction or redesign the key so they share a partition.
:::

:::depth Staff | Moving from one store to another without stopping | Change the source of truth in steps you can reverse.
Suppose message history in PostgreSQL must move to a wide-column store. A single cut-over risks silent loss.

First, publish every change from the old store through CDC or an outbox, so the new store follows without the application writing twice. Second, backfill old rows in small batches, using the message ID and a version so a late backfill cannot overwrite a newer change, and so deletes are not undone. Third, compare: sample keys, counts per conversation and checksums over ranges until differences stay at zero. Fourth, serve reads from the new store for a small share of users, with the old path ready. Fifth, move writes, and reverse the replication for a while so you can go back.

Only then delete the old data.

Watch for behaviour you got for free before. Unique constraints, ordering within a conversation and reading your own write may need explicit work in the new design. List them before the migration, not after the first support ticket.
:::
