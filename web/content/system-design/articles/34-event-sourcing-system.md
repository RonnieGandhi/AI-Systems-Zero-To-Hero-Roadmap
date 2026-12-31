Instead of updating a row, you keep every change that ever happened and work out the row from them. That gives you a perfect audit trail, and hands you four problems: concurrent writers, slow reads, reliable publishing and events you can never edit.

> **The answer in 30 seconds.** Append events to a database table with a unique `(stream_id, version)`, so two writers cannot both win. Publish committed events from the database log to Kafka. Build disposable read models from Kafka, and use snapshots to keep loading fast.

## Functional requirements

1. Accept a command such as "ship order", check the business rules, and record what happened as events.
2. Load the current state of any entity, or its state at a past time.
3. Keep query-friendly views up to date and notify other services.
4. Rebuild a view from history when you add it or fix a bug in it.

**Out of scope:** ad hoc queries on the event store, one transaction across several entities, and a general workflow engine.

**Ask before designing:** what is the peak append rate, does any rule need to span two entities at once, and how stale may a screen be right after the user acts?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Correctness | No two conflicting changes to one entity are both accepted | A version check at the moment of writing |
| Durability | No acknowledged event is lost when a machine or zone dies | A synchronous standby in another zone |
| Write latency | Append under 20 ms at p99 | One local transaction, no remote calls inside it |
| Read latency | Views under 10 ms at p99 | Precomputed read models, never replay on a page load |
| Freshness | Views less than 5 seconds behind at p99 | Alerts on consumer lag |

## Capacity estimates

Take 5 billion events a day, 500 bytes each, and a peak of 200,000 events per second. Assume one well-tuned PostgreSQL primary sustains about 20,000 durable appends per second. Measure that before you trust it.

| Estimate | Working | So what |
|---|---|---|
| Write rate | 5B / 86,400 = about 58K per second, 200K at peak | Far past one database primary |
| Shards | 200K / 20K = 10 primaries at peak | Start with 256 logical shards on 16 machines |
| Ingest | 200K × 500 bytes = 100 MB per second at peak | Modest for Kafka |
| Growth | 5B × 500 bytes = 2.5 TB a day, about 900 TB a year | Old events must move to cheap storage |
| Long stream load | 10,000 events × 500 bytes = 5 MB per command | Snapshots are needed for long streams |

Say this aloud: **the log only grows, so I shard by stream ID and plan the archive from the start.**

## Core entities

A **stream** is the event history of one aggregate, such as one order. An **aggregate** is the unit whose rules must be checked together.

| Entity | Holds | Found by |
|---|---|---|
| Event | Type, schema version, data, time. **The truth** | Unique `(stream_id, stream_version)` |
| Processed command | Payload hash and resulting version | `(stream_id, command_id)` |
| Snapshot | State as of version N. A cache | Latest for a `stream_id` |
| Read model | Rows shaped for one query. Disposable | Whatever that query needs |
| Checkpoint | How far a projector has read | `(projector, partition)` |

The whole write side is three tables, all sharded by `stream_id`:

```
events (
  stream_id       text,
  stream_version  int,
  event_id        uuid not null,
  event_type      text,
  schema_version  int,
  data            jsonb,
  metadata        jsonb,        -- actor, command id, correlation id
  created_at      timestamptz,
  primary key (stream_id, stream_version)
)
processed_commands (
  stream_id, command_id, payload_hash, result_version,
  primary key (stream_id, command_id)
)
snapshots (stream_id primary key, stream_version, code_version, state jsonb)
```

The primary key on `events` does two jobs. It rejects the second writer, and it makes "read this stream in order" one short index scan. Because all three tables share a shard key, an append never needs a transaction across machines.

## API design

```
POST /v1/orders/{id}/commands      Idempotency-Key, If-Match: {version}
     { "type": "ShipOrder" }       -> 200 { "version": 4 }
GET  /v1/orders/{id}?minVersion=4  served from a read model
GET  /v1/orders/{id}?asOf={time}   rebuilt from the event store
GET  /v1/orders/{id}/history?afterVersion=0&limit=100
```

A stale `If-Match` gets 412, so the caller reads again and decides again. A retry with the same `Idempotency-Key` and body gets the original answer. The same key with a different body gets 409. The client also chooses the order ID on create, so a retried create lands on the same stream instead of making a second order.

## High-level design

### What is the event store?

| | Database table | Kafka topic |
|---|---|---|
| Reject a stale write | Yes, a unique key does it | No expected-version check |
| Load one order's history | A short index read | A scan through a partition |
| Feed many consumers | Needs a relay | Built in |
| Ad hoc audit queries | SQL | Read it all and filter |

**My advice:** PostgreSQL holds the truth and Kafka delivers it. A purpose-built store such as EventStoreDB (now KurrentDB) is a fair alternative if your team will run it, because it checks stream revisions and serves subscriptions natively. Kafka alone cannot say "append only if this order is still at version 3", which is the whole point of the write side.

> New to the pattern? Read [Event Sourcing and CQRS](/system-design/core-concepts/19-event-sourcing-and-cqrs) first.

### Draw this

```board
group green Write path: client handler store snaps
group blue Read path: query views proj

client [0,0] white: Client | command + expected version
handler [1,0] blue: Command handler | load, check rules, append
snaps [0,1] yellow: Snapshots | state at version N
store [1,1] green: Event store | unique (stream, version) | sharded by stream_id | the only truth
relay [2,1] white: CDC relay | reads the database log
kafka [3,1] purple: Kafka | keyed by stream_id
others [3,0] white: Other services | sagas, email, billing
proj [3,2] blue: Projectors | own offset each | skip versions already seen
views [2,2] yellow: Read models | one per query shape
query [1,2] white: Query API | never replays events

client -> handler
handler -> snaps: load
handler -> store: append
store ..> relay
relay ..> kafka
kafka ..> others
kafka ..> proj
proj -> views
query -> views
```

Build it in this order:

1. **One table of events** with a unique stream and version. That is already event sourcing.
2. **Reads are awkward:** project events into read models.
3. **Publishing must not lose events:** relay from the database log.
4. **Histories get long:** add snapshots.

### One command, end to end

1. The client sends `ShipOrder` with `If-Match: 3` and a fresh idempotency key.
2. The handler looks up the key. If it is already recorded, it returns the saved result and stops.
3. It loads the latest snapshot and the events after it, and folds them into the current order.
4. The loaded version must equal 3, and the rules must allow shipping. Otherwise it rejects the command and writes nothing.
5. One transaction inserts `OrderShipped` as version 4 and the command record. It commits on the standby too.
6. The client gets `{ version: 4 }`.
7. The relay reads the commit from the database log and publishes it to Kafka, keyed by order ID.
8. Each projector updates its own view. Email and billing react in their own time.

Only steps 2 to 5 are on the user's clock. Everything after the reply can be slow, or down, without losing anything.

## Deep dives

### Two commands hit the same order. What happens?

Say the order is at version 3, and "ship" and "cancel" arrive together.

```diagram
ship   : read v3 -> rules pass -> insert v4 -> committed
cancel : read v3 -> rules pass -> insert v4 -> unique violation
                                               then reload, check rules again
```

**The obvious approach** is to check the version with a `SELECT` and then insert. Both commands pass the check, because neither has written yet. Without a constraint you now have a shipped and cancelled order.

**Instead**, let the insert be the check:

```
BEGIN;
INSERT INTO processed_commands VALUES (:stream, :cmd, :hash, :loaded + 1);
INSERT INTO events (stream_id, stream_version, ...)
VALUES (:stream, :loaded + 1, ...);
COMMIT;
```

In PostgreSQL the second insert of version 4 waits for the first transaction, then fails once it commits. No lock is held while the business rules run. The loser must **reload and check the rules again**. Cancelling a shipped order is now illegal, so blindly retrying the insert as version 5 would corrupt the business.

Two traps hide here:

- **The key only rejects collisions, not gaps.** If you insert at whatever version the client sent, a client claiming version 10 on a stream at 3 writes version 11 happily. Always insert at the loaded version plus one.
- **Check the command record before `If-Match`.** A retry of a successful ship still carries version 3. Compare versions first and you answer 412 to a command that worked.

The command record lives in the same transaction as the events. If the reply is lost, the client retries, you find the record and return version 4. Two copies of the retry arriving together collide on its primary key, and the loser reads the saved result.

**What fails next** is a hot stream. Each success needs a load, a decision and a commit. If that cycle takes 10 ms, one stream accepts at most about 100 writes a second, and every extra writer just burns retries. Cap the retries with jitter, then redesign the aggregate, for example one stream per seat rather than per concert.

> More on [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### How do you load an order with 10,000 events?

**The obvious approach** replays from version 1 on every command. For a long stream that is 10,000 rows and 5 MB read and deserialized before you can decide anything, far outside a 20 ms budget.

**Instead**, save a snapshot every 100 events or so. Loading becomes "latest snapshot, then the events after it":

```
snap   = latest snapshot for stream, if snap.code_version = CURRENT
state  = snap ? snap.state : empty
from   = snap ? snap.stream_version : 0
for e in events where stream_id = ? and stream_version > from order by stream_version:
    state = apply(state, upcast(e))
```

For version 9,950 you read the snapshot at 9,900 and apply 50 events. Write snapshots after the commit, from a background worker. A missing or late snapshot only costs time, so it never belongs in the append transaction.

A snapshot is only a cache. Store the version of the code that built it, and ignore it when the state shape or the `apply` logic changes. After a deploy that changes the code version, every long stream replays in full at once, so rebuild the busiest snapshots before switching over.

**What breaks:** a buggy `apply` writes a wrong snapshot, and every later decision inherits the error. A background job should sometimes replay from version 1, compare the result and delete snapshots that differ. This also means `apply` must be deterministic: no clock reads, no random values and no calls to other services inside it.

Most streams are short, so snapshot only the long ones. If a stream grows forever, such as one per bank account, close it each month and start a new one with an opening event.

### How do events reach the read models without getting lost?

**The obvious approach** writes to the database and then calls Kafka. That is a **dual write**. A crash between the two loses the event for every consumer, permanently and silently. Swapping the order is worse, because Kafka then announces an order that was never saved.

**Instead**, use change data capture (Debezium) to read the database's log, so only committed events are published. Run one connector per shard, and key each message by `stream_id` so one order's events stay in one partition, in order. Choose a generous partition count up front, because adding partitions later moves keys and breaks that order. A transactional [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) with a relay also works. Pick one of the two, not both.

**The trap:** a relay that polls `WHERE global_position > last_seen` skips events. Sequence numbers are handed out before commit, so 101 can become visible after 102, and the poller has already moved past it. The database log is in commit order.

**What fails next** is the connector itself:

- **It stops for hours.** Its replication slot makes PostgreSQL keep the log until it catches up, and the disk can fill, which stops all writes on that shard. Alert on slot lag and set a size limit, knowing that a slot which exceeds it must be rebuilt.
- **It restarts.** It re-sends from its last saved position, so consumers see duplicates.
- **The primary fails over.** The slot may not follow, depending on your version and setup. Republish from a point safely before the failover and let consumers skip repeats.

> The log as a replayable feed: [Kafka](/system-design/technologies/kafka-as-replayable-log).

### How do you keep a read model correct?

Delivery is at least once. A projector that just applies what arrives will add an item twice or count a payment twice.

**For a per-order view**, store the last applied version on the row and move only forward, one step at a time:

```
UPDATE order_view
   SET status = 'shipped', version = 4
 WHERE order_id = :id AND version = 3;
```

One row changed means applied. Zero rows with a current version of 4 or more means a duplicate, so skip it. Zero rows with a lower version means an event is missing: stop that stream and re-read it from the store instead of guessing.

**A counter** such as "orders today" has no per-order version. Insert the event ID into an `applied_events` table in the same transaction as the increment, and do nothing on conflict. Saving the offset in that same transaction works too. A Redis `INCR` followed by a separate offset commit does neither.

**What breaks:** one event the projector cannot parse blocks its whole partition. Skipping it silently leaves the view wrong forever. Park that stream's events in a holding table, keep the other streams moving, fix the code, then replay the parked stream in order.

> Ordering and replay rules in general: [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### How do you rebuild a read model without downtime?

```board
title: Blue-green rebuild
hist [0,0] yellow: Full history | archive or tiered log
v2 [1,0] blue: Projector v2 | side effects off | own checkpoint
new [2,0] yellow: New table | filling up
live [0,1] purple: Live topic | same events as v1
v1 [1,1] blue: Projector v1 | keeps running
old [2,1] yellow: Old table | still serving
api [3,1] white: Query API | switch after compare

hist -> v2
v2 -> new
live -> v1
v1 -> old
live ..> v2: then catch up
api -> old: today
api ..> new: after switch
```

1. Deploy a second projector with its own checkpoint and an empty table.
2. Replay history with side effects turned off, so nobody gets last year's emails again.
3. Let it catch up to live, compare counts and samples, then point queries at the new table.
4. Keep the old table until you trust the new one.

Time it before you promise it. One year is about 1.8 trillion events, and even at 1 million per second that is **three weeks**. So replay partitions in parallel, read only the event types the view needs, and keep the full history somewhere replayable: an object storage archive or tiered Kafka storage, never a topic that deletes after a week.

**The trap** is the handover from archive to live topic. Record the position where the archive ends, start the live read a little before it, and let the version check absorb the overlap.

### How do you change an event that is already stored?

You do not. Old events are facts, so the code adapts.

- **New optional field:** add it, and give readers a default.
- **Renamed or reshaped:** an **upcaster** converts v1 to v2 as it is read.
- **New meaning:** create a new event type. Do not quietly redefine an old one.

```
upcast OrderCreated v1 {items, total}
    -> v2 {items, subtotal: total, tax: unknown, total}
```

Write `unknown` when the old event never recorded the value. Filling in zero tax invents history, and a revenue report will believe it.

The cost is that upcasters live as long as the data. Consumers must accept a new shape before any producer writes it, or the projectors stall on the first new message. Check compatibility in the build with a schema registry, and keep one real sample of every old version in the tests. See [schema evolution](/system-design/core-concepts/36-data-serialization-and-schema-evolution).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Handler dies after commit | A timeout | Retry with the same key returns the saved version |
| Shard primary dies | Writes to those orders pause | Promote the synchronous standby and fence the old primary |
| Standby unreachable | Writes stall | Switch to another standby, or knowingly accept weaker durability |
| Relay down | Views go stale, writes work | It resumes from its saved log position |
| Projector bug | Wrong screens | Fix, rebuild blue-green, switch |
| Kafka down | Views and emails lag | Events wait safely in the database log |
| Bad event written by a bug | Wrong state | Append a correcting event. Never edit history |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Events as the truth | Full audit and replay | Storage that only grows |
| Asynchronous read models | Fast writes, any number of views | Views that lag |
| PostgreSQL with a unique key | Simple, strict version checks | You shard it yourself |
| Snapshots | Bounded load time | Another thing that can be stale or wrong |
| Upcasting on read | History is never rewritten | Old formats to support for years |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Kafka is the event store" | Say how a stale write is rejected |
| "We save the event and publish it" | Name the relay, because two separate writes lose events |
| "Consumers process exactly once" | Delivery repeats, so make the view update idempotent |
| "On a version conflict we retry" | Reload and re-run the business rules |
| "Event sourcing for everything" | Use it where history matters. A settings page wants plain CRUD |

**How deep to go:** with one to two years of experience, explain the version check, projections and snapshots clearly. Senior candidates raise dual writes, rebuild time and schema evolution unprompted.

## 60-second recall

- **Truth:** an append-only table, unique on stream and version.
- **Conflict:** reload, check the rules again, then retry.
- **Retry:** command record in the same transaction, checked before the version.
- **Publish:** read the database log, never dual write.
- **Views:** disposable, behind by seconds, idempotent to update.
- **Snapshots:** a cache that bounds load time.
- **Schema:** never edit old events, upcast them.

:::depth Senior | Read your own writes | The user ships an order and the page still says "paid".
The command returns the new stream version. The client passes it as `minVersion`, and the query API answers only once the read model has applied it, waiting briefly if needed.

For example, the view sits at version 3 and the client asks for 4. The API polls the row every 50 ms for up to a second. If version 4 appears, it returns it. If not, it says the update is still being applied rather than serving the old row as current. The screen can show the state from the command response while the view catches up.

This works because the view row already stores its version for duplicate detection. A view that joins many orders has no single version to wait for, so compare its partition offset instead, or accept the lag there.

Offer this only on screens where the actor expects it. Forcing every read to be fresh throws away the reason you split reads from writes.
:::

:::depth Senior | Workflows across several aggregates | No transaction spans the order, the payment and the stock.
A **saga** runs local steps in turn and undoes earlier ones with new events when a later one fails: stock unavailable leads to `PaymentRefunded`. History is never erased.

Use choreography, where services react to each other's events, for two or three steps. Use an orchestrator that records the saga's state for anything longer, because "where is this order stuck?" needs one place to look.

Every step must be idempotent. Derive each command's idempotency key from the saga ID and step name, so a redelivered event cannot charge twice. A compensation can itself fail, so it is retried until it succeeds or a person is paged. Some steps, such as a shipped parcel or a sent email, cannot be undone, so place them last.

A saga is not isolated. Between charging and reserving stock, other requests can see a paid order that will be refunded. Model that as an honest state such as "awaiting stock". See [distributed transactions](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga).
:::

:::depth Senior | Deleting personal data from an immutable log | A privacy request meets a log that is never edited.
Keep personal data out of events where you can. Store a reference, such as `customer_id`, to a normal table you can delete from.

When it must be inside, encrypt it with a key per user and delete the key on request. This is **crypto-shredding**. The events stay in order, but those fields become unreadable everywhere, including backups and the archive.

It only works if the key store is itself deletable, so do not let old key backups live forever. Read models, snapshots, caches and search indexes already hold the plain text, so purge or rebuild them too. Upcasters and projectors must cope with a field that can no longer be decrypted, or one deleted user will stall a rebuild years later.

Ask your legal team whether this meets their definition of erasure. Record each deletion as well, so that restoring an old backup of the key store does not quietly bring a key back.
:::

:::depth Staff | Moving shards and the myth of global order | Order is guaranteed inside a stream, and nowhere else.
Map `hash(stream_id)` to 256 logical shards, and logical shards to machines through a small table. To move one, copy it with replication, briefly reject its writes, confirm the target has caught up, then flip the mapping. Version the mapping so a handler with a stale copy is refused by the old owner rather than writing there.

A position number is local to one shard and can have gaps. Moving a shard can restart or shift it, so never treat it as a business sequence.

Events from two orders have no reliable order. A projection joining customers and orders must accept an order arriving before its customer, by writing a placeholder row or holding the event. If a rule needs a strict order across two things, they probably belong in one aggregate. Rehearse a shard move before you need one, because the first attempt usually finds a handler that cached the old address.
:::

:::depth Staff | What durability can you claim? | "Never lose an event" depends on which failure you mean.
A synchronous standby in another zone protects acknowledged events against losing a machine or zone, at the price of a few milliseconds per commit. If the standby is unreachable you either stop writing or drop the guarantee. Choose in advance, and run two candidates so one standby's restart does not stop writes.

A second region fed asynchronously can lose the last few seconds when the primary region dies. Surviving that with no loss needs writes to wait for another region, which adds its round trip to every append.

After such a failover the streams may be shorter than what Kafka consumers already saw. Views can hold version 7 of an order whose store stops at 6, and the next command creates a different version 7. Rebuild affected views from the promoted store. Add backups and tested restores, because replication copies a bad delete faithfully. State the recovery point and recovery time you are promising as two numbers, and test both. See [disaster recovery](/system-design/core-concepts/38-multi-region-and-disaster-recovery).
:::
