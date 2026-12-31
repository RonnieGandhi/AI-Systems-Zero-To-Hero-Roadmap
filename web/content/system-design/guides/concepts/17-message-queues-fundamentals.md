A message queue holds work between the code that asks for it and the code that does it. The idea is easy to draw. The hard part is what happens when a process dies halfway.

> **The answer in 30 seconds.** Use a queue when work can finish after the request returns. Record the job durably before you reply, acknowledge a message only after its effect is saved, and assume any message can arrive twice. Order only what needs order, usually per entity. Watch the age of the oldest message, and give failed messages somewhere to go.

## Why it matters

A queue buys you three things. The caller stops waiting for slow work. A burst piles up in storage instead of knocking over the service behind it. And producers and workers can be deployed, scaled and broken independently.

It suits video transcoding, notification delivery, invoice generation, search indexing, and any call to a dependency with a lower safe throughput than your front door.

The price is that the request and the result are now separate events. You reply `202 Accepted` with a job id, which means "I have it", not "it is done". The client then needs a way to learn the outcome: a status endpoint, a callback or a pushed event. That includes the outcome where the job failed for good.

A queue also does not add capacity. If work arrives faster than you finish it forever, the queue only delays the moment you notice.

Do not add one when the caller needs the answer now and the work takes milliseconds. A direct call gives a clear result and natural [backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

## How it works

```board
title: One job, from accept to done
group green Accept path: api db relay
client [0,0] white: Client | gets 202 and a job id
api [1,0] white: API | validates request
db [2,0] green: Database | job row + outbox row | one transaction
relay [3,0] white: Outbox relay | publishes after commit
queue [3,1] purple: Queue | hides in-flight messages
worker [2,1] blue: Worker | does the work | acks after saving
store [1,1] yellow: Result store | event id + outcome
dlq [3,2] red: Dead letter queue | after max attempts

client -> api
api -> db
db ..> relay: poll
relay -> queue: publish
queue -> worker
worker -> store
queue !> dlq: give up
```

### Accept the work before you say yes

The first boundary is **durable acceptance**: the moment after which the job survives any single crash. If you only publish to a broker, that moment is the broker's acknowledgement, so the producer must wait for it.

Most services also write to a database, and that is where the trap is. Two separate writes can always be cut in half:

| Order | Crash or error in between | Result |
|---|---|---|
| Database, then publish | The publish never happens | A job row that nobody will ever work on |
| Publish, then database | The transaction rolls back | A worker acts on something that does not exist |

The **transactional outbox** closes the gap. In one transaction you write the job and a row that says "publish this". A relay reads those rows after commit and publishes them.

```sql
BEGIN;
INSERT INTO jobs (job_id, request_key, status, payload)
VALUES (:job, :request, 'PENDING', :payload)
ON CONFLICT (request_key) DO NOTHING;

-- Select by request_key, so a retry finds the original job.
INSERT INTO outbox (event_id, job_id, topic, payload)
SELECT 'transcode-requested:' || job_id, job_id,
       'transcode-requested', payload
FROM   jobs WHERE request_key = :request
ON CONFLICT (job_id, topic) DO NOTHING;
COMMIT;
-- UNIQUE: jobs.request_key and outbox(job_id, topic)
```

The event id is built from the job id, so it stays the same however many times the request or the publish is retried. If the relay loses the broker's reply, it publishes again. You get **at-least-once publication**, and only while the relay runs and unsent rows are kept.

A tempting shortcut is `SET request-id NX` in Redis before enqueueing. If the enqueue then fails, the marker blocks the retry while no job exists. The record that says "done" must be written with the work it describes.

The other clean option is to make the queue itself the system of record for commands and derive the database from it. The [saga and outbox guide](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) covers both.

### Acknowledge after the effect

An acknowledgement ends one delivery attempt. It says nothing about the business process.

1. **Receive.** The worker gets the message plus delivery details. The job or event id identifies the work. The attempt number does not, so never use it as an idempotency key.
2. **Act.** Validate the payload, then do the work. For a database effect, commit the business change and a "processed this id" row in one transaction.
3. **Acknowledge.** Only now delete the message (SQS) or ack the delivery (RabbitMQ). If the ack is lost, the message comes back, the worker finds the recorded result and skips the effect.
4. **Recover.** If the worker dies before acking, the broker hands the message to someone else.

```python
def handle(msg):
    with db.transaction():
        first = db.insert_if_absent("processed", consumer="billing",
                                    event_id=msg.event_id)
        if first:
            db.apply_invoice(msg.payload)
    queue.ack(msg)          # after the commit, never before
```

Where you put the ack decides the guarantee.

| Guarantee | How you get it | What it means |
|---|---|---|
| At most once | Ack or discard before the effect is durable | A crash loses work. Fine only if the product accepts loss |
| At least once | Keep and redeliver until acked after processing | Crashes and lost acks create duplicates |
| Exactly-once effect | A conditional commit keyed by a stable id, or a transaction spanning the participants | You build it. A queue setting does not provide it |

The useful question is not "is delivery exactly once?" It is "can the card be charged twice if the effect succeeded and the ack was lost?" An external provider needs its own stable idempotency key, or a status call you can use to reconcile. A timeout means **unknown**. Retry under the same id, never a new one.

> Go deeper: [Idempotency and Exactly-Once Effects](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### Visibility timeouts and leases

While a worker holds a message, the broker has to hide it from others without forgetting it. Brokers differ in how:

| System | While in progress | Redelivered when |
|---|---|---|
| SQS | Hidden for the visibility timeout (30 seconds by default) | The timeout passes without a delete |
| RabbitMQ | Marked unacknowledged on the channel | The channel closes, or the message is rejected with requeue |
| [Kafka](/system-design/core-concepts/18-kafka-architecture-and-guarantees) | Nothing is hidden. The group stores an offset | A consumer restarts from the last committed offset |

A timeout is a guess about whether a worker is dead. Too short, and a healthy slow job runs twice at once. Too long, and a crashed job sits untouched.

Set it above the normal processing time. For long jobs, extend it with a heartbeat while the worker makes real progress, and cap the total extension.

Even then, a worker can pause for longer than its lease, wake up and finish late. Protect the resource, not the queue: a conditional state transition (`UPDATE ... WHERE status = 'RUNNING' AND attempt_token = :mine`), a fencing token, or a unique effect id. The [distributed worker queue](/system-design/problems/31-distributed-worker-queue) design builds leasing and recovery in full.

### Task queue or pub/sub

A **task queue** makes workers compete. Each job goes to one of them and is deleted on success. **Pub/sub** gives every subscriber group its own copy and its own progress, so inventory, email and analytics can all react to one order.

| Requirement | Shape | Consequence |
|---|---|---|
| One video rendition per worker | Task queue and a worker pool | Scale until something downstream saturates. Deterministic output keys make retries safe |
| Inventory, email and analytics all see orders | Topic with three subscriptions | Each retries and lags alone, and each keeps its own dedup record |
| State changes for one order in sequence | Partition or message group keyed by order | That order is serial. Parallelism comes from having many orders |
| Fraud alerts plus bulk exports | Separate queues and workers | Bulk work cannot block alerts. Reserve some capacity for low priority so it is not starved |

Global FIFO means one consumer at a time for everything. Ask for order per entity instead. In SQS FIFO, later messages in a message group wait while an earlier one is in flight, so a hot group stays serial. In Kafka, each partition goes to one consumer in a group, and records are retained after reading.

### Retries and dead letters

Sort failures before you retry them.

| Failure | Response | Why |
|---|---|---|
| Dependency is briefly down | Retry the same id with exponential backoff and jitter, with a cap on attempts or total time | Immediate retries deepen an outage |
| Bad or rejected message | Classify it early and move it to a dead letter queue with the reason | Retrying wastes capacity and can block ordered work behind it |
| Worker is slow or stuck | Heartbeat, bounded lease, fencing where a late finish is unsafe | Early redelivery runs it twice, an endless lease strands it |
| Backlog keeps growing | Scale the real bottleneck, batch writes, drop low priority work | More workers cannot fix a full database, a provider quota or one ordered key |

A **dead letter queue** is a repair station, not a bin. Keep the original message, its attempt history, the failure class and the schema version. After fixing the cause, replay with the same ids and a rate limit. Alert differently on a few poison messages and on everything landing there, because the second is an outage.

The [notification system](/system-design/problems/05-notification-system) shows isolation in practice: an SMS provider outage must not stall push, and a quiet-hours campaign cannot sit ahead of a fraud alert. A sent SMS cannot be taken back, so the duplicate check has to happen before the provider call.

## Choosing and trade-offs

| You need | Pick | You give up |
|---|---|---|
| Simple jobs, managed, delete on success | SQS or a similar cloud queue | Replay, and any order beyond FIFO groups |
| Routing rules, priorities, per-message handling | RabbitMQ | Operating a broker, and long history |
| Replay, many independent readers, very high volume | [Kafka](/system-design/technologies/kafka-as-replayable-log) | Per-message ack and priority, plus more to operate |
| Small volume and you already run Postgres | A jobs table with `FOR UPDATE SKIP LOCKED` | Throughput headroom. Polling and cleanup are yours |
| Multi-step process with waits and compensation | A [workflow engine](/system-design/technologies/temporal-for-durable-workflows) | Another platform, and its programming rules |

My advice: start with the dullest managed queue your platform offers, and move to a log only when a second reader or replay is a real requirement.

When steps need undoing rather than retrying, such as refunding after a failed shipment, that is a [saga](/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga), not a longer retry policy.

## Failure modes

### The backlog

Let arrivals be `λ` per second and completed work be `C` per second.

```
backlog growth per second = λ - C
time to drain B messages  = B / (C - λ)      (only if C > λ)

B = 600,000   C = 2,000/s   λ = 1,000/s
time = 600,000 / 1,000 = 600 seconds
```

At `C = 1,000` this backlog would never drain, because work arrives as fast as you finish it. Only the capacity above the arrival rate works it off.

`C` counts **finished, durable effects**, not polls or job starts. If half of your attempts are retries, your useful capacity is half of what the dashboard suggests.

For steady traffic, Little's Law gives the average amount waiting: `L = λ × W`, arrival rate times time spent. Treat retries and priority classes separately.

### What to watch

Queue depth alone misleads. A million messages draining quickly can be fine. Ten messages with a head that has been stuck for an hour is not. Track the age of the oldest message, arrival and completion rates, retry and dead letter rates, processing latency, in-flight count and consumer errors.

Autoscaling on depth reacts late, and can then throw so many workers at a struggling database that it falls over. Cap concurrency at what the dependency can take.

### Partial work

A retried job must not expose half a result. The [video transcoding pipeline](/system-design/problems/60-video-transcoding-pipeline) splits work so one failed segment reruns without redoing the video, writes outputs to deterministic keys, and publishes only when the whole set is present.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Put a queue there and it is reliable" | State when the job is durable and what the client is told |
| "Write to the database, then publish" | Use an outbox, because a crash between the two loses the job |
| "The queue gives exactly once" | Delivery is at least once, and the consumer makes the effect unique |
| "Failed messages go to the DLQ" | Say who is alerted, how they replay and with which ids |
| "Add more workers" | Only if the workers are the bottleneck and ordering allows it |
| "We need FIFO" | Name the entity that needs order and key by it |

## 60-second recall

- **Why:** shorter requests, absorbed bursts, independent services.
- **Accept:** durable record before the reply, outbox when a database is involved.
- **Ack:** after the effect is saved, never before.
- **Duplicates:** normal. Stable id plus a dedup row in the same transaction.
- **Timeouts:** too short duplicates work, too long strands it. Fence the resource.
- **Order:** per key, not global.
- **Health:** age of the oldest message, and a dead letter queue someone owns.

:::depth Senior | The prefetch trap | A worker that grabs too much can make fast jobs wait behind slow ones.
Brokers let a consumer take several messages ahead of processing, to save round trips. RabbitMQ calls this prefetch, and SQS lets you receive up to ten at once.

Take a worker that fetches 10 messages with a 60 second visibility timeout, each needing 8 seconds, processed one at a time. Messages eight to ten do not start until at least 56 seconds in. Their timeouts expire before they finish, another worker receives them, and both run them.

The fix is to size the fetch to real concurrency. For long or uneven jobs, fetch one per free slot. For tiny uniform jobs, batch generously, because the network round trip dominates.

Also check the timeout covers the whole batch, not one message, or extend each message separately as you go.

With batches, handle partial failure. If seven of ten succeed, delete those seven and leave three. Failing the whole batch reruns work that already succeeded and pushes healthy messages towards the dead letter queue through their attempt counts.
:::

:::depth Senior | How long to keep dedup records | The table that makes duplicates safe cannot be deleted on a whim.
A record keyed by `(consumer, event_id)` grows with every message. At 500 messages a second that is about 43 million rows a day, so you need an expiry.

The expiry must exceed the longest gap between two deliveries of one message. Count queue retention, the time a message can sit in a dead letter queue before someone redrives it, and any manual replay from an archive. A 24 hour cleanup with a 14 day dead letter queue is a double charge waiting to happen.

A broker's own deduplication does not replace this. SQS FIFO drops repeats only within a five minute window, and only repeats of the send, not repeats of your side effect.

Where state has a version, you can avoid the table altogether. Apply an event only if it moves the record forward:

```sql
UPDATE shipment SET status = $2, version = $3
WHERE  id = $1 AND version < $3;
```

An old event then changes nothing, however late it arrives. This works for "set the state to X". It does not work for "add 10 to the balance" unless every increment is recorded.
:::

:::depth Staff | When a queue makes an outage longer | A backlog of expired work can starve the requests that still matter.
A dependency is down for an hour. Messages pile up. When it returns, workers process oldest first, and the oldest requests belong to users who gave up 59 minutes ago. New requests wait behind all of it, so the system looks broken long after the cause is fixed.

Decide per queue what old work is worth. A one time password expires in minutes, so drop it and count the drop. A payment instruction must never be dropped, but may need to be checked against current state before acting. Stamp every message with a deadline and have the consumer check it first.

For mixed traffic, you can serve newest first during recovery and drain the old backlog with spare capacity, or move the backlog to a separate queue with its own rate limit.

Then protect the dependency. A recovering service met by every worker at full speed often fails again. Ramp concurrency up, stop pulling when errors spike with a [circuit breaker](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads), and make sure producers can be told to slow down once the backlog passes a limit you chose in advance.
:::
