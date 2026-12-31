A database changes, and search, the cache and the warehouse all need to hear about it. Change data capture reads the database's own log to tell them, and the hard parts are the first copy, the duplicates and the log that fills your production disk.

> **The answer in 30 seconds.** A connector reads each database's transaction log and writes one event per row change into Kafka, keyed by primary key. Consumers apply events idempotently, using the log position to reject old ones. Existing rows are copied in small chunks while streaming continues, and you watch how much log the source is holding.

## Functional requirements

1. Capture every committed insert, update and delete from several databases.
2. Copy the existing rows of a table, then keep it up to date.
3. Let independent consumers read at their own speed and replay.
4. Pause, resume and repair a connector, and filter or mask fields.

**Out of scope:** heavy transformation, joins across sources and writing back into the source. Those belong in stream processing.

**Ask before designing:** which databases, how large is the biggest table, and what is allowed to be stale or repeated at each destination?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Completeness | No committed change lost | Keep the source log until it is read |
| Ordering | Changes to one row arrive in order | Partition by primary key |
| Freshness | p99 under 5 seconds from commit to sink | Streaming, not batch |
| Source safety | The pipeline never takes down the database | A cap on retained log |
| Recovery | A consumer can rebuild itself | Replayable log and repeatable snapshots |

## Capacity estimates

Take 100 source databases of 50 tables, 500,000 changes per second in total and 500 bytes per event.

| Estimate | Working | So what |
|---|---|---|
| Ingest | 500K × 500 B = 250 MB/s | 750 MB/s of disk writes with 3 copies |
| 7 days kept | 250 MB/s × 604,800 s × 3 = about 450 TB | Around 60 brokers at 8 TB each, before headroom |
| Log held on a source | 5K changes/s × 2 KB of log = 36 GB an hour | A 6 hour outage holds 216 GB |
| First copy of a big table | 5 billion rows ÷ 20,000 rows/s | About 3 days, so it must survive restarts |

The third row is the one to say aloud: **a stopped connector costs disk on the production database, so the outage you can survive is set by that disk.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Connector | Source address, tables, filters, state | Connector name |
| Source position | Last log position safely published | Connector, in a Kafka offset topic |
| Replication slot | The source's promise to keep log | Slot name, inside the database |
| Change event | Operation, before, after, log position | Topic per table, key = primary key |
| Sink row | Current value and the position applied | Primary key in the target |

```
Source (PostgreSQL)
  WAL               every change, in commit order after decoding
  replication slot  oldest log position the server must keep
  publication       which tables are captured

Kafka
  cdc.shop.public.orders   key={id}    value=change event, 3 copies
  connect-offsets          connector -> last published position (compacted)

Each sink
  orders(id PRIMARY KEY, ..., src_lsn BIGINT, deleted BOOLEAN)
```

The source database stays the truth. Kafka is a replayable copy of its recent history, and every sink is derived.

## API design

```
POST /connectors                    create: tables, column filters, masks
PUT  /connectors/{name}/pause|resume
POST /connectors/{name}/restart
GET  /connectors/{name}/status

INSERT INTO debezium_signal VALUES ('s1','execute-snapshot',
  '{"data-collections":["public.orders"],"type":"incremental"}')

event: key={id} value={op: c|u|d|r, before, after,
                       source:{lsn, txId, table}}
```

`r` means a row read by a snapshot. A delete is followed by an empty "tombstone" record, which lets Kafka compaction drop the key later. The signal insert is how you ask a running connector for a new copy of a table.

## High-level design

### How do you learn what changed?

| | Dual write from the app | Poll an `updated_at` column | Read the log |
|---|---|---|---|
| Misses changes | Yes, on any crash between the writes | Deletes and in-between states | No, while the log is retained |
| Load on source | Low | Repeated queries | Low |
| Cost to run | Low | Low | Connectors and slots to operate |

**My advice:** read the log, with Debezium on Kafka Connect. Polling is fine for a single small table where a minute of delay and missed deletes are acceptable. Never dual write: there is no way to make two systems commit together from application code.

> Why Kafka suits this: [Kafka](/system-design/technologies/kafka-as-replayable-log).

### Draw this

```board
group green Capture: db conn kafka
group blue Derived copies: search lake

db [0,0] yellow: Source database | transaction log | replication slot
conn [1,0] blue: Debezium connector | decodes the log | snapshots in chunks
kafka [2,0] purple: Kafka | topic per table | keyed by primary key
sinks [3,0] blue: Sink consumers | skip older positions | commit after write
registry [1,1] white: Schema registry | rejects breaking changes
monitor [0,1] red: Lag monitor | retained log per slot
search [3,1] yellow: Search and cache | upsert by key
lake [2,1] yellow: Warehouse or lake | append and merge
dlq [3,2] red: Dead-letter topic | bad records to replay

db -> conn
conn -> kafka
kafka -> sinks
conn -> registry
monitor ..> db
sinks -> search
sinks -> lake
search !> dlq
```

Build it up in this order:

1. **One table, one sink:** read the log, publish, upsert.
2. **Restarts happen:** save positions and make the sink safe to repeat.
3. **Old rows exist:** snapshot them without stopping the stream.
4. **Things break:** watch slot lag, park bad records, control schema changes.

### One change, end to end

1. A transaction marks order 42 as paid and commits. The change is in the log.
2. PostgreSQL decodes it and streams it to the connector through the slot.
3. The connector builds an event, drops masked columns and publishes it with key `{id: 42}`.
4. Kafka acknowledges once enough replicas have it.
5. Every so often the connector saves its log position, then tells the slot that older log can go.
6. The search consumer upserts order 42 if the event's position is newer than the stored one.
7. Only then does it commit its Kafka offset.

## Deep dives

### How do you copy a billion existing rows while changes keep arriving?

**The obvious approach** takes one consistent snapshot and then streams from that point. On a large table it runs for days, holds back cleanup on the source the whole time, piles up log, and restarts from zero if it fails.

**Instead**, use an **incremental snapshot** that copies one chunk at a time while streaming continues:

```diagram
 log stream:  ..e1  [LOW]  e2(id=7)  e3  [HIGH]  e4..
                      |                    |
 chunk query:         +-- SELECT ids 1..1024

 1. write LOW marker to the log
 2. read the chunk into memory
 3. write HIGH marker
 4. drop chunk rows whose key changed between LOW and HIGH
 5. emit the rest as "r" events, then take the next chunk
```

The problem it solves is a race. The chunk query might read row 7 before or after change `e2`, and you cannot tell which. The log event is at least as new as the copy, so the copy is thrown away. The snapshot can never overwrite a newer value.

Each chunk is a short query ordered by primary key, and the last key done is saved with the offsets. So the copy can be throttled, paused and resumed. It needs a primary key or another unique column to chunk by.

**What fails next:** the snapshot adds read load and Kafka traffic for days. Watch source latency and lower the chunk rate. Deletes that happened before the copy started simply never appear, which matters when you re-snapshot into a sink that already holds data.

### Are consumers getting each change exactly once?

**The obvious approach** assumes so, and applies each event as it arrives. It breaks on the first crash. A connector saves its position periodically, often every minute. At 5,000 changes a second, a restart can republish up to 300,000 events.

**Instead**, plan for **at-least-once** and make the effect happen once in each sink:

```sql
INSERT INTO orders (id, status, src_lsn, deleted)
VALUES (:id, :status, :lsn, :deleted)
ON CONFLICT (id) DO UPDATE
SET status = excluded.status, src_lsn = excluded.src_lsn,
    deleted = excluded.deleted
WHERE orders.src_lsn < excluded.src_lsn;
```

- The log position works as a version because a second writer to a row waits for the first to commit, so positions for **one row** only rise. Compare the position of the change itself, not only of the commit, or two updates to a row in one transaction tie and the second is skipped.
- A delete is stored as a **marker** with its position. Remove the row outright and a replayed older update brings it back.
- Commit the Kafka offset **after** the write. The other order loses data on a crash.
- Counters and emails need a record of processed event ids. For a counter in the same database, write both in one transaction. An email needs the provider's idempotency key.

Ordering holds only within one partition. One row is ordered, two tables are not: an order line can arrive before its order. Changing a primary key appears as a delete plus a create, possibly on different partitions. Adding partitions also moves keys, so size them early.

**What fails next:** a migration to a new database server restarts log positions from a low number, and every new event looks old. Put a source generation in front of the position and bump it on such moves.

> More on this in [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### What happens when the connector is down for a day?

**The obvious approach** says it will catch up later. The replication slot makes PostgreSQL keep every log file the connector has not read. The disk fills, and then the **production database stops accepting writes**.

**Instead**, decide in advance which side loses:

- Alert on retained bytes per slot, not only on consumer lag.
- Set `max_slot_wal_keep_size`. Past the limit the slot is invalidated: the database survives and the pipeline loses its place.

```sql
SELECT slot_name, wal_status,
       pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) AS retained_bytes
FROM pg_replication_slots;
```

A 100 GB cap covers about 2.8 hours of an average source here. To survive 6 hours you need at least 216 GB free for it.

After invalidation, **re-snapshot** the affected tables, and remove sink rows that no longer exist at the source, since a snapshot shows no deletes. Mark every row that the snapshot or the live stream touches from that point on, then delete the rows left unmarked. Never restart from the current position and hope, because the gap is invisible.

**The sneaky version:** the captured tables are quiet while another database on the same server is busy. The slot never advances and log piles up. Enable connector heartbeats with a heartbeat action query, which writes a small row in the captured database so the position can move.

### What happens when the schema changes?

**The obvious approach** renames the column in one migration. Events now carry a new field, and every consumer reading the old one sees null or crashes.

**Instead**, a schema registry accepts compatible changes, such as a new optional column, and rejects the rest. A rename or type change goes in steps:

1. Add the new column.
2. Have the application fill both, and backfill old rows in batches.
3. Move consumers to the new one.
4. Drop the old one when nothing reads it.

The batch backfill is itself a flood of change events, so throttle it.

**The trap:** a rejected schema stalls the connector, and a stalled connector retains log. Check compatibility when the migration is reviewed, not when it reaches production. A record that one sink cannot process goes to a dead-letter topic with its position and error, to be fixed and replayed. Replay is safe only because of the position check above. Without it, an old parked record overwrites newer data.

> See [Schema Evolution](/system-design/core-concepts/36-data-serialization-and-schema-evolution).

### Should other services consume your tables directly?

**The obvious approach** lets every team subscribe to your `orders` topic. Table events expose your schema, so every column rename breaks someone, and consumers must guess intent from column diffs. Was the status change a refund or a correction?

**Instead**, use a **transactional outbox**. In the same transaction as the business change, insert the event you want others to see:

```sql
BEGIN;
UPDATE orders SET status = 'shipped' WHERE id = 42;
INSERT INTO outbox (id, aggregate_id, type, payload)
VALUES (:event_id, 42, 'OrderShipped', '{"tracking":"1Z999"}');
COMMIT;
```

CDC publishes the outbox rows, keyed by `aggregate_id`. You get the atomicity of one database with a contract you chose. Consumers deduplicate on the event id. Keep raw table CDC for copies you own, such as your search index.

**What fails next** is the table growing for ever. Delete old rows in batches, or insert and delete in the same transaction: the insert is still in the log, so it is still published, and the table stays empty.

### What breaks, and what happens next?

| Failure | What consumers see | How you recover |
|---|---|---|
| Connector crashes | A pause, then some repeats | Resume from the saved position, sinks ignore repeats |
| Slot invalidated | A silent gap if unnoticed | Re-snapshot and remove vanished rows |
| Source fails over | Possible gap | Use a synchronised slot, else re-snapshot |
| Kafka broker dies | Nothing | 3 copies, producer waits for 2 in sync |
| Sink down | That copy goes stale | Offsets hold its place within 7 days |
| Sink down over 7 days | Missing history | Fresh snapshot into that sink |
| Poison record | One partition stops | Park it, alert, repair and replay |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Log-based capture | Every change, little query load | Log retention risk on the source |
| Incremental snapshot | Restartable, no long transaction | Slower and more moving parts |
| Topic per table | Separate access and replay | Thousands of topics to manage |
| Long retention | Easy replay | A large broker bill |
| Outbox events | A stable contract | Application code and table cleanup |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The app writes to the database and to Kafka" | Commit once, then derive events from the log |
| "Kafka gives us exactly-once" | Its transactions stop at Kafka, so sinks must be idempotent |
| "Events are ordered" | Ordered per key within a partition only |
| "If it lags, it catches up" | Say what the source disk does meanwhile |
| "We replay from Kafka to rebuild" | Only within retention, otherwise snapshot again |

**How deep to go:** with one to two years of experience, log to Kafka to idempotent consumers, plus the dual-write argument, is a strong answer. Senior candidates are expected to cover snapshots, slot growth and failover.

## 60-second recall

- **Shape:** log, connector, topic per table, idempotent sinks.
- **Key:** primary key, so one row stays ordered.
- **Delivery:** at-least-once, deduplicated by log position.
- **First copy:** chunks between two markers in the live log.
- **Danger:** an idle connector fills the source disk.
- **Contract:** outbox events for other teams.
- **Line to remember:** never skip a gap, re-snapshot it.

:::depth Senior | What the before image really contains | Your audit trail may be mostly empty.
By default PostgreSQL logs only the old primary key on a delete, and no old row for an ordinary update. To get the full old row, set `REPLICA IDENTITY FULL` on that table, which makes the log larger. Do not promise history for compliance without it.

A second surprise: large values stored out of line are not included in an update event if they did not change. The connector sends a placeholder instead. A sink that writes the whole `after` image will overwrite real data with that placeholder, so it must detect it and keep the existing value:

```
if after.body == UNAVAILABLE_PLACEHOLDER:
    update every column except body
```

MySQL has a similar choice in `binlog_row_image`. Also note that masking must happen in the connector. Once a sensitive column reaches Kafka, it is retained for days and copied to every consumer.

Test this with a real large row before go-live.

Also count the extra log volume in your disk headroom, since full images of wide rows can multiply it.
:::

:::depth Senior | Does the source failing over lose changes? | A slot lives on one server.
When a replica is promoted, the connector needs a slot on the new primary that starts no later than where it stopped. Before PostgreSQL 17 the slot was not copied to standbys, so a failover could leave a gap. PostgreSQL 17 can synchronise failover slots, but only when you configure it.

Creating a new slot after promotion is not enough. It starts from now, and whatever committed between the connector's last position and now is missing without any error.

If you cannot prove continuity, treat it as a gap: take a new incremental snapshot and reconcile the sinks, including rows that were deleted meanwhile and will not appear in any snapshot. With global transaction ids enabled, MySQL makes finding the resume point on a replica much easier, provided the binlog there still has it.

Rehearse the failover with the connector running, and compare row counts afterwards.

Write the result down.
:::

:::depth Senior | Adding a new destination | Retention decides whether replay is enough.
A new sink wants all the data, not the last 7 days. Kafka with time-based retention cannot give it that. You have two ways.

**Snapshot again.** Signal an incremental snapshot. It works, but the rows go to the shared topic, so existing consumers receive them too and must ignore them safely.

**Keep a compacted topic** for tables that need it. Compaction keeps at least the latest value per key, so a new consumer can read current state from the start. It is not an audit history, and delete markers are removed after a while, so a consumer that is very slow can miss a delete.

Either way, start a separate consumer group, fill the new sink off to the side, compare counts and checksums with the source, let it catch up to live, then switch reads to it.

Do not reset the offsets of a live consumer group to rebuild in place. Readers would watch values go backwards while it catches up, and a version guard would reject most of the replay anyway.
:::

:::depth Senior | Transactions arrive in pieces | A consumer can see half a transfer.
One transaction touching two tables becomes events on two topics, read at different speeds. A reader of the sinks can briefly see money leave one account before it arrives in the other.

Usually that is acceptable for search and analytics. If it is not, the connector can publish transaction begin and end markers with event counts, and each event carries its transaction id and order. A consumer buffers until it has them all, then applies them together. That adds memory and delay, and one huge batch job can fill the buffer.

Often the better answer is an outbox event that describes the whole business change in one record. It needs no reassembly, because it was never split.

Cap how long it waits, and alert when a transaction stays incomplete, because one stalled topic blocks all of them.

Ask which reader truly needs this before building it.
:::

:::depth Staff | One database that is too busy | Capture does not split like a table of partitions.
A connector reads one log in one task, because order comes from that single stream. Adding workers helps other sources, not this one.

Options in order: capture only the tables you need, drop unused columns, give the connector more CPU and larger batches, and move expensive transformation downstream. Splitting tables across several slots raises throughput but removes ordering between the groups and makes the source decode the log once per slot. Say that out loud before proposing it.

Across regions, replicate the Kafka topics and translate consumer positions, accepting some replay. Question one topic per table as well: 5,000 topics make about 30,000 partitions, so group low-value tables where they need no separate access or replay.

Measure the lag between commit and publish per connector, so you see the ceiling approaching weeks before you hit it.

Batch jobs that rewrite millions of rows are the usual cause, so schedule and throttle them with the owners.
:::
