Cassandra and ClickHouse both handle more data than one machine can, and they solve opposite problems. Cassandra takes a huge stream of writes and fetches a few rows by key. ClickHouse scans billions of rows and adds them up.

> **The answer in 30 seconds.** Use Cassandra, or a similar key-partitioned store, when write volume is very high and every read is known in advance and hits one partition. Use ClickHouse, or a similar columnar store, for dashboards and analytics that aggregate many rows over a few columns. In both, the physical order of data **is** the design, so write the queries down before the schema. Keep your transactional truth in a relational database unless the numbers force otherwise.

## When to reach for it

| Question | Cassandra | ClickHouse | PostgreSQL |
|---|---|---|---|
| "Last 50 messages in this chat" | Excellent | Poor fit for heavy point reads | Good until volume is very large |
| "Clicks per country last month" | Poor | Excellent | Fine for small data |
| Very high write rate | Excellent | Excellent in batches | Limited to one primary |
| Update one row often | Fine, last write wins | Poor | Excellent |
| Transactions, constraints | Very limited | Very limited | Excellent |
| New query you did not plan | Painful | Usually fine | Usually fine |

DynamoDB belongs in the Cassandra column: managed, partition key plus sort key, with a 400 KB item limit.

## How it works

### Cassandra: the partition key decides everything

```sql
CREATE TABLE messages_by_chat (
  chat_id    uuid,
  month      text,
  message_id timeuuid,
  sender_id  uuid,
  body       text,
  PRIMARY KEY ((chat_id, month), message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);

SELECT * FROM messages_by_chat
WHERE chat_id = ? AND month = '2026-07' LIMIT 50;
```

- `(chat_id, month)` is the **partition key**. It is hashed to choose the nodes.
- `message_id` is the **clustering key**. Rows inside a partition are stored sorted by it.

The query goes to one partition and reads 50 adjacent rows. The `month` bucket stops a busy chat from growing one partition for ever. A common rule of thumb is to keep partitions under about 100 MB.

There are no joins. A second query, such as "messages sent by this user", gets a **second table** that you write as well. Disk is cheap, and keeping the copies in step is your job.

### Cassandra: replication and consistency

There is no leader. Nodes form a hash ring, and each partition is stored on `RF` of them, usually three. Whichever node receives your request coordinates it. See [consistent hashing](/system-design/core-concepts/05-consistent-hashing) and [gossip](/system-design/core-concepts/28-gossip-protocol).

You choose per request how many replicas must answer.

| Level (RF 3) | Replicas needed | Use |
|---|---|---|
| `ONE` | 1 | Fastest, may read stale |
| `QUORUM` | 2 | Overlaps with quorum writes |
| `LOCAL_QUORUM` | 2 in this data centre | The usual multi-region choice |
| `ALL` | 3 | One dead node fails the request |

If write replicas plus read replicas exceed `RF`, a read contacts at least one replica that has the latest acknowledged write. That still is not a transaction. Concurrent writes are resolved by timestamp, **last write wins**, so one silently disappears. A write that times out may still have landed on some replicas.

For "create only if absent" there are lightweight transactions (`IF NOT EXISTS`), which run Paxos and cost several round trips. Use them for claiming a username, not for every write.

### Cassandra: why writes are cheap

A write is appended to a commit log and put in an in-memory table. Full memory tables are flushed to immutable sorted files called SSTables. Background **compaction** merges them. No read is needed before writing.

Reads may have to check several files, helped by [Bloom filters](/system-design/core-concepts/26-bloom-filter). Deletes write a marker called a **tombstone**. A table used as a queue fills with tombstones, and reads slow badly while skipping them.

### ClickHouse: store by column

A row store keeps each row together. A column store keeps each column together. A query over two columns of a 50 column table reads only those two, and similar values packed together compress very well.

```sql
CREATE TABLE clicks (
  ts          DateTime,
  campaign_id UInt64,
  country     LowCardinality(String),
  user_id     UInt64
) ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (campaign_id, ts);

SELECT country, count() AS clicks, uniq(user_id) AS users
FROM clicks
WHERE campaign_id = 42 AND ts >= now() - INTERVAL 7 DAY
GROUP BY country;
```

Data is sorted by the `ORDER BY` columns. A sparse index keeps one entry per block of rows, 8,192 by default, so ClickHouse jumps to the blocks for campaign 42 and skips the rest.

Note what this is not. The primary key does **not** enforce uniqueness. Inserting the same row twice gives two rows.

`PARTITION BY` is mainly for managing data, such as dropping last year's month in one step. Do not partition by a high-cardinality value.

### ClickHouse: insert in batches

Each insert creates a new **part** on disk, and background merges combine parts. Thousands of one-row inserts a second create parts faster than they can merge, and inserts start failing with "too many parts".

Send thousands of rows per insert, usually from a Kafka consumer, or enable asynchronous inserts so the server batches for you.

### The pipeline they often share

```board
title: Operational and analytical paths
app [0,0] white: Application
cass [1,0] green: Cassandra | serves by partition key
kafka [1,1] purple: Kafka | event stream
ch [2,1] yellow: ClickHouse | raw events and rollups
dash [3,1] white: Dashboard | shows data freshness

app -> cass
app -> kafka: events
kafka ..> ch
dash -> ch
```

The two writes from the application are not atomic, so one can succeed without the other. If analytics must not miss events, write once to a durable log and have consumers fill both stores, or publish through an outbox.

### Pre-aggregate the questions you repeat

```sql
CREATE TABLE clicks_hourly (
  campaign_id UInt64, hour DateTime, clicks UInt64
) ENGINE = SummingMergeTree
ORDER BY (campaign_id, hour);

CREATE MATERIALIZED VIEW clicks_to_hourly TO clicks_hourly AS
SELECT campaign_id, toStartOfHour(ts) AS hour, count() AS clicks
FROM clicks GROUP BY campaign_id, hour;
```

This materialized view is a trigger on insert: it transforms each new batch and writes the result. Merging happens later, so always query with `sum(clicks)` and `GROUP BY`, not by reading rows as if they were final.

## Scaling and failure

### Hot partitions

A celebrity, a huge group chat or "today's date" as a partition key sends everything to three nodes. Add more nodes and nothing changes.

```
one chat: 5,000 messages/s
key (chat_id, month)              -> one partition, one replica set
key (chat_id, hour, bucket 0..9)  -> ten partitions, 500 messages/s each
read latest: query 10 buckets and merge
```

Bucketing spreads writes and multiplies reads. Apply it to the few keys that need it.

### Repair and deleted data

A replica that was down misses writes. Short outages are covered by hints that other nodes keep, for a few hours by default. Longer gaps need **repair**, which compares replicas using [Merkle trees](/system-design/core-concepts/27-merkle-tree).

Run repair on every node more often than `gc_grace_seconds`, 10 days by default. Otherwise a tombstone can be discarded while one replica still holds the old row, and the deleted data comes back.

### Scaling each

Cassandra grows by adding nodes, which take over part of the ring and stream data. Do it before disks are nearly full, since streaming and compaction need spare room.

ClickHouse grows in two directions: **replicas** for copies and read capacity, coordinated through ClickHouse Keeper, and **shards** for data size, with a distributed table fanning queries out. Choose the sharding key so common queries and joins stay on one shard. Rebalancing old data is largely manual in self-managed setups, so plan shard count early.

### Duplicates from the pipeline

A consumer inserts a batch, times out and retries. Replicated ClickHouse tables skip an identical recent block, but only if the retry has the same rows in the same order. `ReplacingMergeTree` removes rows with the same sorting key **eventually**, during merges, so exact reads need `FINAL` or grouping, which cost more. Build batches from fixed Kafka offset ranges so retries are identical.

A [URL shortener's](/system-design/problems/01-url-shortener) click analytics and a [user analytics pipeline](/system-design/problems/38-user-analytics-pipeline) both need this.

## When not to use it

**Cassandra:**

- You need ad hoc queries, joins or multi-row transactions.
- Data is modest. [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state) is far simpler.
- You delete and reinsert constantly, as in a work queue.
- You cannot name the partition key for each query.

**ClickHouse:**

- You need frequent single-row updates or deletes. These rewrite data and are expensive.
- You serve very many tiny point lookups per second.
- It would be the system of record for orders or balances.

A [chat system](/system-design/problems/07-real-time-chat) is the usual home for Cassandra. [Metrics aggregation](/system-design/problems/39-distributed-metrics-aggregation) is a natural fit for columnar storage.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "NoSQL because it scales" | State the write rate, the query and the partition key |
| "Quorum gives strong consistency" | Reads overlap acknowledged writes, but there are no transactions and conflicts are last write wins |
| "Partition by date" | That makes today hot, so lead with a high-cardinality key |
| "Add a secondary index" | Make a table shaped for that query |
| "Update the counter row in ClickHouse" | Append events and aggregate |
| "Dashboards are real time" | Show the freshness, usually seconds behind |

## 60-second recall

- **Cassandra:** partition key places data, clustering key sorts it.
- **Model:** one table per query, no joins.
- **Consistency:** tunable, last write wins, repair required.
- **ClickHouse:** columns, sorted by the `ORDER BY`, sparse index.
- **Writes:** batch them, duplicates are possible.
- **Traps:** hot partitions, tombstones, tiny inserts.
- **Truth:** keep rules and money elsewhere.

:::depth Senior | Choosing compaction | You trade write cost, read cost and disk space against each other.
Compaction merges SSTables, and the strategy decides how.

**Size-tiered** merges files of similar size. It writes the least, but a row may be spread over many files, and a large merge needs much spare disk. It suits write-heavy tables with few reads.

**Levelled** organises files into levels with non-overlapping ranges, so a read touches few files. It rewrites data many more times. It suits read-heavy tables with updates.

**Time-window** groups data by time period and never merges across periods. It is the right choice for time series with a TTL, because a whole expired file can be dropped without processing individual tombstones. Updating or deleting old data breaks that benefit.

Cassandra 5 also offers a unified strategy that can be tuned between these behaviours.

In an interview, one sentence is enough: "This is append-only, time-ordered data with a 30 day TTL, so I would use time-window compaction." It shows you know that deletes are not free.
:::

:::depth Senior | Designing the sorting key | The first column matters most.
ClickHouse can skip blocks efficiently when the filter matches a **prefix** of the sorting key. With `ORDER BY (campaign_id, ts)`, a filter on campaign is fast. A filter on time alone across all campaigns must look at many more blocks, though monthly partitions still help, because each part records the range of `ts` it holds.

Put the columns you filter on most first, and among those, generally the lower-cardinality ones before the higher. Lower cardinality first also compresses better, since equal values sit together. Do not lead with a timestamp at full precision: almost every value is distinct, so later columns become nearly useless.

When a second access pattern matters, you have options. A projection stores another ordering inside the same table. A materialized view writes a second table. A data skipping index, such as a Bloom filter on `user_id`, lets blocks be skipped when values are rare. Each costs storage and insert work.

Check with `EXPLAIN indexes = 1` to see how many granules a query reads.
:::

:::depth Staff | Migrating a partition key | There is no ALTER for the primary key that moves your data.
You chose `chat_id` alone and one partition has grown to gigabytes. The new table needs `(chat_id, bucket)`.

1. Create the new table.
2. Deploy code that writes to both, with the same client-side timestamp so that last write wins agrees in both places.
3. Backfill old data with a throttled job, partition range by partition range, keeping the original write timestamps. Then a slow backfill cannot overwrite a newer live value.
4. Verify by sampling reads from both and comparing.
5. Move reads to the new table, keeping dual writes for rollback.
6. Stop writing the old table and drop it.

Deletes are the awkward case. A backfill that read a row before it was deleted can write it again. With preserved timestamps, the newer tombstone still wins, as long as it has not been compacted away, so finish well within `gc_grace_seconds` or pause compaction of tombstones by raising it for the migration.

The same shape works for ClickHouse: new table, dual feed from the event log, backfill closed partitions, switch readers.
:::
