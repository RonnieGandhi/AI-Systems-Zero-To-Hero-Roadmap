One database rarely serves every question well. A derived view is a second copy shaped for a particular read, such as a search index, a timeline or a dashboard total, and the hard part is keeping it honest.

> **The answer in 30 seconds.** Keep one store as the truth. Record each change and its publication in the same commit, using an outbox or change data capture, then let consumers update views idempotently and in order per entity. You must be able to say how far behind a view is and rebuild it from scratch.

## The problem

Orders live in a relational database. Support wants full-text search over them, sellers want daily totals and buyers want a fast "my orders" list. Running all three on the order tables slows checkout. So you copy the data into shapes that suit each question.

Now every change has to reach every copy. Things go wrong in four ways:

- A change is **lost** because the service crashed before publishing it.
- A change is **applied twice** because something retried.
- Changes are **applied out of order** and an old value wins.
- A view is **wrong** because of a bug, and you have no way to recompute it.

A good design answers all four.

## Solutions, simplest first

### 1. Do not copy yet

Query the source with an index, a plain view or a read replica. Nothing can drift. Most "we need a separate read model" problems end here, and [Scaling Reads](/system-design/playbooks/hot-state-with-an-authority) lists the cheaper steps.

**Move on when** the query shape does not suit the database, such as text search, or the read load hurts the write path.

### 2. Derive inside the same database

A summary table updated in the same transaction is always correct. A materialized view refreshed on a schedule is simple and stale by one interval.

```sql
CREATE MATERIALIZED VIEW daily_sales AS
SELECT seller_id, date_trunc('day', created_at) AS day, sum(total) AS total
FROM orders GROUP BY 1, 2;

CREATE UNIQUE INDEX ON daily_sales (seller_id, day);
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_sales;
```

Each refresh recomputes the whole result, which stops working when the table gets large.

**Move on when** the view must live in another system, or refreshing costs too much.

### 3. Write both from the application (and why not)

```
database.save(order)
search.index(order)      # crash here and the two disagree for ever
```

This is the dual write. A crash between the lines loses the update. Two concurrent saves can reach the database in one order and the search index in the other. Retrying inside the request does not survive a dead process. Name it in an interview and reject it.

### 4. Transactional outbox

Store the change and the intent to publish it in one commit.

```sql
BEGIN;
UPDATE orders SET status = 'SHIPPED', version = version + 1 WHERE id = 9;
INSERT INTO outbox (event_id, aggregate_id, version, type, payload)
VALUES (gen_random_uuid(), 9, 4, 'OrderShipped', '{"carrier":"BlueLine"}');
COMMIT;
```

A relay reads unsent rows, publishes them to a broker and marks them sent. If it crashes after publishing and before marking, it publishes again. That gives at-least-once delivery, which the consumer has to absorb.

The relay has to preserve order per order id. Run one publisher per partition of the outbox, and key the broker message by `aggregate_id` so all events for one order land in the same partition.

### 5. Change data capture

A tool such as Debezium reads the database's own log and emits every committed row change. No application code can forget to publish, including a manual fix run in a SQL console.

The trade is that you get row changes, not business meaning. `status: PAID to SHIPPED` is visible, but the reason is not. Consumers also become coupled to your table layout. Many teams use both: CDC reads an outbox table, so events stay deliberate and publishing stays reliable.

Watch the replication slot. If the connector stops, PostgreSQL keeps the log for it and the disk can fill.

```board
title: One truth, many views
group green Source of truth: db
svc [0,0] white: Order service | handles commands
db [1,0] green: Orders database | tables plus outbox
relay [2,0] white: Relay or CDC | reads the log
log [3,0] purple: Event log | keyed by order id
search [1,1] blue: Search projector | checks version
totals [2,1] blue: Totals projector | dedups by event id
index [1,2] yellow: Search index | rebuildable
table [2,2] yellow: Sales totals | records position

svc -> db
db ..> relay
relay -> log
log ..> search
log ..> totals
search -> index
totals -> table
```

The broker accepting an event is one milestone. A view having applied it is a later one. See [message queues](/system-design/core-concepts/17-message-queues-fundamentals), [Kafka guarantees](/system-design/core-concepts/18-kafka-architecture-and-guarantees) and the [CDC pipeline](/system-design/problems/102-cdc-pipeline).

### 6. Event sourcing

Here the event log **is** the truth. You store `ItemAdded`, `AddressChanged`, `OrderPaid`, and current state is computed by replaying them. You get a full audit history and can build new views from the past.

You pay for it. Every read needs a projection, old event formats live for ever, and commands on one entity need a concurrency check such as "append only if the stream is still at version 7". Use it when history is the product, as in ledgers or audit-heavy workflows. See [event sourcing and CQRS](/system-design/core-concepts/19-event-sourcing-and-cqrs) and the [event sourcing system](/system-design/problems/34-event-sourcing-system).

## Hard parts

### Applying a change safely

Pick the technique that matches the view.

**Replacing a document:** carry the source version and ignore anything older.

```sql
INSERT INTO order_view (order_id, status, version)
VALUES (9, 'SHIPPED', 4)
ON CONFLICT (order_id) DO UPDATE
SET status = excluded.status, version = excluded.version
WHERE order_view.version < excluded.version;
```

**Adding to a total:** a version check is not enough, because adding twice is wrong. Record the event id in the same transaction as the addition.

```sql
BEGIN;
INSERT INTO applied (event_id) VALUES ('e-771') ON CONFLICT DO NOTHING;
-- only if that inserted a row:
UPDATE sales SET total = total + 500 WHERE seller_id = 3;
COMMIT;
```

If the view store has no transactions, derive the value so that repeating it is harmless: write "total for these events is X", not "add 500".

Deletes need care too. A late update can bring a deleted row back, so keep a tombstone with its version for longer than events can be delayed.

### Order only where order changes the answer

Global ordering is expensive and rarely needed.

| Change | What must be ordered | How to scale |
|---|---|---|
| Seat reserved, then confirmed | Events of one seat | Partition by seat |
| Ledger debit and credit | One atomic ledger transaction | Keep both entries together, reconcile external calls |
| Counter increments | Nothing, but no duplicates | Split hot keys and sum later |
| Search document updates | Versions of one entity | Compare versions at the sink |
| Windowed totals | Event time, not arrival | Watermarks and corrections |

If a view joins two sources, say orders and customers, no single order exists between them. Keep each side's latest version and recompute the joined row when either changes.

### Knowing how far behind you are

A fast response from an old view is still stale. Track consumer lag, and better, the age of the newest applied event. Show "updated 2 minutes ago" where it matters.

When a user must see their own change, return its version from the write and have the reader wait until the view has reached it, or read the source for that one screen.

### Rebuilding

You will ship a projection bug. Plan the repair before you need it.

1. Create a new empty view with a new name.
2. Fill it from a snapshot of the source or from retained events.
3. Consume live changes from the position that matches the snapshot.
4. Compare counts and samples against the old view.
5. Switch readers, then delete the old one.

A broker with seven days of retention cannot rebuild three years of orders. Keep a way to backfill from the source, or retain a compacted topic that holds the latest value per key.

Some consumers must not be replayed. A projector can rebuild safely. A consumer that emails customers or charges a card would repeat every effect. Keep those separate, give each effect a stable id and record that it was done.

### Poison events

One event that always fails blocks its partition. Retry a few times, then park it with its error and alert. Skipping it silently leaves the view wrong, so for order-sensitive views, park the whole key until it is fixed. Version your event schemas so old consumers can read new events. [Schema evolution](/system-design/core-concepts/36-data-serialization-and-schema-evolution) explains how.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Query the source | Always current | Limited query shapes and load on writes |
| Same-transaction summary | Consistency | Slower, more contended writes |
| Scheduled refresh | Very simple | Staleness and full recomputation |
| Outbox | Deliberate, reliable events | An extra table and a relay |
| CDC | Nothing gets missed | Coupling to table layout, a slot to watch |
| Event sourcing | History and new views later | Complexity in every read and migration |

The same idea drives a [home timeline](/system-design/problems/08-twitter-timeline) and a [user analytics pipeline](/system-design/problems/38-user-analytics-pipeline). What differs is how stale each may be.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Save to the database and publish to Kafka" | Say how they cannot diverge: outbox or CDC |
| "Kafka gives exactly-once" | Name how the sink ignores or absorbs a repeat |
| "Kafka keeps events in order" | Only within a partition, so choose the key |
| "If it is wrong we replay" | Say from where, how long it takes and which consumers must not replay |
| "It is eventually consistent" | Give the expected lag and what the user sees meanwhile |

## 60-second recall

- **Truth:** one owner, every view disposable.
- **Publish:** outbox or CDC, never a bare dual write.
- **Apply:** version check for replacements, dedup record for additions.
- **Order:** per entity, chosen by the partition key.
- **Freshness:** track the age of the newest applied event.
- **Repair:** build new, backfill, catch up, compare, switch.
- **Line to remember:** if you cannot rebuild it, it is not really derived.

:::depth Senior | Backfill without losing or doubling | The handover between snapshot and stream is where rows go missing.
You need a snapshot of the source and then every change after it. Start capturing changes first, record the log position, take the snapshot, and then apply changes from that position. Some changes will already be in the snapshot, so applying them twice must be harmless. Version checks give you that.

Starting the stream after the snapshot loses whatever changed in between. Starting it from "latest" when the job finishes loses hours of writes on a large table.

Read the snapshot in chunks by primary key so it can resume after a failure and does not hold one long transaction open. A long transaction stops PostgreSQL from cleaning up old row versions.

A chunk read at 10:00 may be written to the view after a live update from 10:01. With a version condition on every write, the older chunk row is rejected. Without versions you need to pause the stream per chunk or compare log positions, which is far easier to get wrong. Add the version column early.
:::

:::depth Senior | Relays that keep order | Polling an outbox has a subtle trap.
A relay that runs `SELECT ... WHERE id > last_seen ORDER BY id` can skip rows. Sequence numbers are assigned when a row is inserted, not when it commits. Transaction A takes id 10, B takes id 11, B commits first, the relay reads 11 and moves its cursor past 10. When A commits, nobody looks at 10 again.

Two safe options. Poll for rows still marked unsent rather than rows above a cursor, then mark or delete them after the broker confirms. Or read the database log, which presents transactions in commit order.

For per-entity order, two concurrent writes to one order already serialise on its row lock, so their outbox rows commit in the right sequence. Order across different orders is not guaranteed and usually does not matter.

Also configure the producer so a retried send cannot overtake a later one. In Kafka, the idempotent producer handles that within a partition. It does not remove duplicates created by restarting your relay.
:::

:::depth Staff | When the view is used to decide | A projection is for reading, and decisions need the authority.
A view that shows 3 items in stock is fine for a product page. Using it to accept an order is a bug, because it can be seconds old and two buyers will both see 3. Commands go to the store that owns the invariant and check it there, as in [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

The same applies to permissions. A search index that carries access lists lags behind a revocation. Filter in the index to keep results small, then check the authority before returning content.

Define a freshness budget per consumer and make it an alert. "Search within 10 seconds, finance totals within 1 hour, revocations effectively immediate" tells you where asynchrony is allowed. Anything in the last group does not belong behind a queue without a synchronous check.

Finally, decide who owns each event's schema. Once five teams build views from your events, the event is a public API, with the same compatibility duties.
:::
