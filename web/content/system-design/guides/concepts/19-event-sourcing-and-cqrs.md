Event sourcing stores what happened and works out the current state from it. CQRS uses one model to change data and others to read it. They are often drawn together, but each solves a different problem and you can use either alone.

> **The answer in 30 seconds.** In event sourcing the ordered list of facts for each entity is the truth, and current state is computed from it. Appends must be serialised with an expected version, or two writers corrupt history. CQRS builds separate read models from committed changes, which lag behind. Use event sourcing only when the history itself is a product requirement. For different query shapes, CQRS over ordinary tables is usually enough.

## Why it matters

A normal table row answers "what is the order now?". An event stream answers "which accepted changes led here?". `OrderCreated`, `PaymentAuthorized` and `OrderCancelled` are **facts**. `CancelOrder` is a **command**: a request that may be refused. Asking to cancel does not make it so.

That difference pays off when you must explain a balance, reconstruct what was true last Tuesday, or build a new view from old history. It costs you schema versioning for facts you can never edit, replay time and more moving parts.

CQRS matters for a narrower reason. The shape that is good for enforcing rules is often bad for searching, listing and reporting. Separating them lets each be designed, indexed and scaled for its own job.

| Design | Source of truth | Read side | Worth it when |
|---|---|---|---|
| Current rows, direct reads | Mutable rows | Same tables or views | Simple create, read and update |
| Current rows plus projections | Mutable rows | Built asynchronously through an outbox or change capture | Very different read shapes |
| Event sourcing | Ordered facts per stream | Folds and snapshots | History and replay are requirements |
| Event sourcing plus CQRS | Ordered facts | Many query-specific models | Both of the above are real |

"Reads far outnumber writes" does not justify event sourcing. A [read replica](/system-design/core-concepts/08-replication-failover-and-leader-election), a [cache](/system-design/core-concepts/12-caching-patterns-and-invalidation) or a projection solves that without making every state change replayable for ever.

## How it works

```board
title: Write side and read side
group green Write path: handler store
group blue Read path: query pg es
client [0,0] white: Client | sends a command
handler [1,0] white: Command handler | loads stream | checks rules
store [2,0] green: Event store | unique stream and version | events and outbox row
relay [2,1] purple: Relay and log | delivers at least once
query [0,2] white: Query API | returns applied version
pg [1,2] yellow: Order detail table | point lookups
es [3,2] yellow: Search index | text and filters

client -> handler
handler -> store
store ..> relay
relay ..> pg: project
relay ..> es: project
query -> pg: read
```

### Events and streams

A **stream** holds the events of one aggregate, such as order 17. Current state is a fold over it:

```python
def apply(order, event):
    if event.type == "OrderCreated":
        return Order(status="NEW", total=event.data["total"])
    if event.type == "PaymentAuthorized":
        return order.with_(status="PAID")
    if event.type == "OrderCancelled":
        return order.with_(status="CANCELLED")
    raise UnknownEvent(event.type)

state = reduce(apply, load_stream("order-17"), None)
```

Each event should carry its own id, the stream id, a stream version, a type and schema version, when it happened and enough data to be understood later. If reading it requires looking up today's product price, replay gives a different answer tomorrow.

### The append is a compare and swap

Two handlers both load order 17 at version 4. One decides to ship it and the other to cancel it. Both are valid against what they read. Without a check, both are appended and history says the order was shipped and cancelled.

The fix is **optimistic concurrency**: an append states the version it expects to create. A relational store enforces this with a unique key, and dedicated event stores offer an expected-revision check.

```sql
BEGIN;
INSERT INTO events (stream_id, stream_version, event_id, type,
                    schema_version, payload)
VALUES ('order-17', 5, 'evt-91', 'OrderCancelled', 2,
        '{"reason":"customer"}');
-- UNIQUE (stream_id, stream_version) rejects a stale writer
INSERT INTO outbox (event_id, destination)
VALUES ('evt-91', 'order-facts');
COMMIT;
```

On a conflict, **reload and decide again**. Retrying the same event with version 6 skips the check that just protected you.

Handling one command looks like this:

1. **Rebuild** the aggregate from the latest snapshot plus later events. No order across different streams is needed.
2. **Validate** the command against that state, including whether this command id was already handled. A refused command records no business fact.
3. **Append** at the expected version, with the outbox row in the same transaction.
4. **Return** the new version and event id. A client retry reuses the command id, so it does not become a second operation.

A keyed [Kafka](/system-design/core-concepts/18-kafka-architecture-and-guarantees) topic keeps order per key, but has no "append only if the version is still 4". So keep this invariant in an event store or a transactional database, and use the log to distribute what was committed.

### Projections

A **projection** reads committed events and maintains one view. It is a consumer, not a second write from the command handler.

Publishing after the commit can crash in between and lose the message. Publishing before it can announce a fact that then rolls back. The [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) closes the gap: a relay publishes committed rows, or a change capture tool such as Debezium reads them from the database's [write-ahead log](/system-design/core-concepts/23-wal-and-data-durability). Either way, expect duplicates.

| Projection | Apply rule | Serves |
|---|---|---|
| PostgreSQL order detail | Apply only if the incoming version is applied version plus one, and save progress with the row | Lookups and filters |
| [Elasticsearch](/system-design/technologies/elasticsearch-for-retrieval) search | Index with the source version, so an older retry cannot overwrite newer data | Text and faceted search |
| Redis current order | Store state with its version and compare. A lost key must be rebuildable | Fast, hot reads |
| Analytics fact table | Dedup by event id and keep the event time | Historical aggregates |

For a relational view, commit the change and the consumer's position in one local transaction:

```sql
BEGIN;
UPDATE order_view
SET    status = 'CANCELLED', applied_version = 5
WHERE  order_id = 17 AND applied_version = 4;
-- 0 rows: already applied (ignore), or a gap (ROLLBACK and catch up)
UPDATE projection_offset SET position = 90211 WHERE name = 'order_view';
COMMIT;
```

An offset commit on the broker alone cannot make a search write or an email happen exactly once.

### Freshness and reading your own writes

The read side is behind by some amount. Say so, rather than drawing it as instant.

Expose `applied_stream_version` with every view. A command returns version 5, and the client passes it to the query. If the view is at 4, the query API can wait briefly, answer from the command result, or fold the stream itself. Sending every read to the write side throws away most of the benefit.

### Snapshots

Folding 30,000 events for each command is too slow. A **snapshot** stores the state at version `k`, and you replay only what came after.

```
load cost ≈ snapshot read + (current version - snapshot version) × cost per event

version 30,000, snapshot at 29,800, 0.05 ms per event
200 × 0.05 ms = 10 ms, plus the snapshot read
full fold would be 30,000 × 0.05 ms = 1.5 s
```

Choose the frequency from your recovery time target and event cost, not from a habit of "every 100". Make the write safe against races, so a slow snapshot at version `k` cannot replace a newer one. A snapshot is only an optimisation. The events behind it stay until a verified archive policy says otherwise.

Snapshots do not help a brand new read model, which may need every stream from the start.

### Rebuilding a view

Do not rewrite the live table halfway through a replay. Build a new generation beside it, track its source position, compare counts and samples, then switch an alias or pointer. Keep the old one until you trust the new one.

## Choosing and trade-offs

| You get | You pay |
|---|---|
| A complete history of accepted changes | Storage that only grows, and replay time |
| New views from old data | Every old event shape must stay readable |
| Read models tuned per query | Lag, and code to handle it |
| Writes serialised per aggregate | Rules spanning two aggregates need more design |

The last row catches people. A money transfer must change two accounts together. Loading two streams and appending to each is not one transaction unless your store can make both appends atomic. The [banking ledger](/system-design/problems/78-banking-ledger-system) design keeps immutable entries **and** updates balance rows in one ACID PostgreSQL transaction, then reconciles derived balances. That is an append-only ledger, not full event sourcing, and it is often the better answer.

The [event sourcing system](/system-design/problems/34-event-sourcing-system) design uses the unique `(stream_id, stream_version)` constraint as its write boundary. The constraint prevents lost concurrent changes. Calling the table append-only does not.

The [CDC pipeline](/system-design/problems/102-cdc-pipeline) is CQRS without event sourcing: rows stay authoritative and committed changes feed derived views. Pick that when replaying current changes is enough.

My advice: default to current rows plus an audit table. Add projections when a query shape demands it. Event-source one bounded part of the system, not all of it, and only if someone will actually use the history.

For the handoff from facts to views, see [ordered facts and derived views](/system-design/playbooks/ordered-facts-and-derived-views), with [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state) holding the appends and [Kafka](/system-design/technologies/kafka-as-replayable-log) distributing them.

## Failure modes

| What breaks | What you see | Fix |
|---|---|---|
| No expected version on append | Contradictory events in one stream | Unique `(stream_id, stream_version)`, then reload and revalidate |
| Publish done as a separate write | A view silently misses changes | Outbox or change capture |
| Duplicate or out-of-order delivery | Totals counted twice, stale status shown | Version check or event id dedup inside the view's transaction |
| Projection stops | Views go stale while commands succeed | Alert on source version minus applied version, and on age |
| Old event shape | Replay crashes a year later | Versioned readers, tested on real old events |
| Fold reads the clock or an API | Replay gives a different state | Record the value in the event |
| Compacted or expired log used as the store | History is gone | Keep the event store as truth, with explicit retention |

**Upcasting** handles schema change without editing history. When an old event is read, a function converts version 1 to the version 2 shape before `apply` sees it.

**Personal data** is the awkward one. Append-only does not excuse you from deletion requests. Keep personal fields out of events where you can and store a reference. Where you cannot, encrypt them with a key per person and destroy the key, and remember that projections, snapshots, backups and search indexes hold copies too. Get the retention rules agreed, not assumed.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Events are in Kafka, so it is event sourced" | The truth needs a version check on append, which a topic does not give |
| "CQRS requires event sourcing" | They are independent, and projections work over normal tables |
| "Use it because we have many reads" | A replica, cache or projection is far cheaper |
| "The read model is updated at once" | It lags, and here is how the user still sees their own write |
| "We can fix the bad event in the database" | Append a correcting event. History is not edited |
| "Snapshots let us delete old events" | Only under a deliberate archive policy |

## 60-second recall

- **Event sourcing:** facts are the truth, state is a fold.
- **CQRS:** separate write and read models. A separate choice.
- **Concurrency:** expected version, unique key, reload on conflict.
- **Projections:** consumers that tolerate duplicates and record progress.
- **Freshness:** expose the applied version.
- **Snapshots:** shorten reloads, do not replace history.
- **Hard parts:** old event shapes, cross-aggregate rules, deletion of personal data.

:::depth Senior | Designing event names | A bad event is a mistake you keep for ever.
`OrderUpdated` with a blob of changed columns is a database diff wearing an event's name. A consumer cannot tell a price correction from a customer changing the address, so every projection has to compare before and after and guess the intent.

Name what happened in business terms: `ShippingAddressChanged`, `DiscountApplied`, `OrderCancelled` with a reason. Store the **outcome of decisions**, not the inputs that need deciding again. If a discount rule gave 40 off, record 40. Replaying through this year's rules must not change last year's invoice.

Corrections are new events. A wrong charge of 500 that should have been 50 becomes a `ChargeReversed` of 500 and a `ChargeApplied` of 50, or one `ChargeCorrected`. An auditor can see the mistake and the fix.

Keep events small but complete. A consumer that must call back to the write side to understand one has recreated a synchronous dependency, and during a replay of millions of events that call will hurt. If other teams consume your events, publish a separate, stable integration event instead of exposing internal ones, so you can refactor your aggregate without breaking them.
:::

:::depth Senior | Enforcing uniqueness | One stream cannot see the others, so "email must be unique" needs help.
The version check protects a single aggregate. Two users registering the same email create two new streams, both at version 1, and neither conflicts.

Checking a read model first does not work, because it lags. Two requests can both see "not taken".

The usual answer is a **reservation** inside the write database:

```sql
BEGIN;
INSERT INTO email_claim (email, user_id) VALUES ($1, $2);
-- PRIMARY KEY (email) makes the second claimant fail
INSERT INTO events (stream_id, stream_version, event_id, type, payload)
VALUES ($3, 1, $4, 'UserRegistered', $5);
COMMIT;
```

This works because claim and event share one transaction. If your event store cannot do that, claim first with an expiry, then append, then confirm, and run a cleanup for claims whose registration never finished. That is a small [saga](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga), with all its intermediate states.

Making the email address the stream id is another option. A stream named `email-asha@example.com` can only be created once, because a second writer collides on version 1. It is cheap and needs no extra table, but changing an address now means releasing one stream and claiming another, and that is two steps with a gap between them. Decide whether a released address may be claimed again, and how soon.

The general lesson: aggregate boundaries are consistency boundaries. Put rules that must hold at once inside one, or back them with a database constraint.
:::

:::depth Staff | Rebuilding at scale | A full replay is a capacity event, not a background task.
Take 2 billion events and a projector that applies 20,000 a second. A rebuild takes 100,000 seconds, more than a day, while new events keep arriving. If the business needs a fixed view in an hour, you have found that out too late.

Plan for it. Partition the replay by stream id and run workers in parallel, which is safe because only order within a stream matters. Write in bulk, and create secondary indexes after loading where the database allows it. Throttle the reads so live commands keep their latency.

Catch up in two phases. Replay history up to a recorded position, then tail from that position until lag is near zero, then switch.

Guard side effects. A projector that sends email must not resend every email since 2023 during a rebuild. Separate **projections**, which are safe to repeat, from **reactors**, which act on the world. Reactors keep their own durable position and are never reset by a view rebuild.

Time the rebuild in a test environment with production-sized data, and repeat that as the log grows. It is also your recovery plan when a projection bug corrupts a view.
:::
