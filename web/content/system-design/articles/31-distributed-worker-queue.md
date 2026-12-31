A worker queue takes slow jobs off the request path and hands them to a pool of workers. The hard part is the gap between "a worker took the task" and "the work is done", because the worker can die anywhere inside it.

> **The answer in 30 seconds.** Store each task on three replicas and confirm the producer once a majority has it. Lend a task to one worker for a limited time. Delete it only when the worker reports success, otherwise hand it out again. That means at least once delivery, so workers must be safe to repeat.

## Functional requirements

1. Accept tasks from producers.
2. Give each task to one of many competing workers.
3. Redeliver tasks that were not finished.
4. Set aside tasks that keep failing.

**Out of scope:** running a task exactly once, and keeping finished tasks as history. Delay, priority and ordering are options to ask about.

**Ask before designing:** how long does a task take, may tasks run out of order, and what happens to the business if one runs twice?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | No accepted task is ever lost | Majority replication before confirming |
| Send latency | Under 20 ms at p99 | Short synchronous path, no work done inline |
| Availability | 99.99% | Replicated queues with failover |
| Throughput | 5 billion tasks a day, 200,000 a second at peak | Many queues across many nodes |
| Recovery | A dead worker's task returns in about a minute | Short, renewable leases |

## Capacity estimates

Take 2 KB per task and 30 seconds of work each.

| Estimate | Working | So what |
|---|---|---|
| In flight | 58,000 a second on average × 30 s ≈ 1.7 million, about 6 million at peak | Workers need millions of task slots |
| Healthy queue | 1.7 million × 2 KB ≈ 3.5 GB | Tiny |
| Workers down a day | 5 billion × 2 KB = 10 TB, 30 TB replicated | Disks and limits |
| Peak | 200,000 a second, 400 MB a second | Spread queues, split the busiest |

Say this aloud: **size disks and limits for the outage, not for the normal day**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Queue | Retention, lease length, retry limit | Queue name |
| Task | Body, group id, attempt count | Task id within a queue |
| Lease | Which worker holds it and until when | Receipt handed to the worker |
| Dead letter | A failed task and its last error | Dead letter queue |
| Processed marker | Task ids already applied, in **your** database | Task id, unique |

```
queue node (per queue, replicated as a log)
  ready     ordered list of task ids
  leased    receipt -> {task_id, worker, expires_at}
  delayed   task ids ordered by the time they become ready
  attempts  task_id -> count

your database
  processed_tasks (task_id PRIMARY KEY, done_at)
  outbox          (id, queue, task_id, body, sent_at)
```

A receipt identifies one delivery, not one task. Each redelivery gets a new one, so a slow worker holding an old receipt cannot delete a task that now belongs to someone else.

## API design

```
send(queue, task_id, body, delay?, group_id?)
receive(queue, max, wait_seconds)    -> [{task_id, body, receipt, attempt}]
ack(queue, receipt)
extend_lease(queue, receipt, seconds)
nack(queue, receipt, retry_after)
```

- A successful `send` means the queue has the task. It says nothing about whether the work happened.
- A timed-out `send` may have been stored, so resend with the same task id.
- An `ack` with an expired receipt may be refused, and the task will come round again.
- `receive` waits for up to `wait_seconds` when the queue is empty. This long poll stops idle workers from hammering the broker.

## High-level design

### Queue or log?

Settle this before drawing anything.

| | Task queue (RabbitMQ, SQS) | Partitioned log (Kafka) |
|---|---|---|
| Progress is tracked | For each message | One position per partition |
| One slow task | Others carry on | Holds up everything behind it |
| Adding workers | Just add them | Capped by partition count |
| After success | Message is removed | Message is kept for replay |
| Choose it for | Emails, image resizing, report jobs | Event streams that several teams read |

**My advice:** use a queue for tasks. Choose a log when the same records need several independent readers or replay, which is the [message broker](/system-design/problems/32-distributed-message-broker) problem.

> Background: [message queue fundamentals](/system-design/core-concepts/17-message-queues-fundamentals).

### Draw this

```board
group green Replicated queue: leader replicas
group blue Doing the work: workers appdb

producer [0,0] white: Producer | outbox in its own database
leader [1,0] green: Queue leader | ready and leased tasks | keeps lease timers
replicas [2,0] white: Two replicas | majority confirms a send
dlq [0,1] red: Dead letter queue | alert, fix, replay
workers [1,1] blue: Workers | competing consumers | extend the lease
appdb [2,1] yellow: App database | effect + task id, one commit
scaler [1,2] white: Autoscaler | watches oldest task age
ext [2,2] white: Email or payment API | task id as idempotency key

producer -> leader: send
leader -> replicas
leader -> workers: lease
workers -> leader: ack
leader !> dlq: gave up
workers -> appdb: save
workers -> ext
scaler -> workers: add workers
```

Build it in this order:

1. Producer, one durable queue and one worker.
2. Leases and acknowledgements, so a dead worker loses nothing.
3. Replicas, so a dead queue node loses nothing.
4. The dead letter queue and scaling.

### One task, end to end

1. A user places an order. One database transaction saves the order and an outbox row "send confirmation".
2. A relay sends the outbox row to the queue with a fixed task id.
3. The queue leader appends it. A majority of replicas stores it, and only then is the relay told.
4. The relay marks the outbox row sent.
5. A worker with a free slot receives the task and a receipt. The task is now hidden for 60 seconds.
6. The worker sends the email with the task id as the key, then records the task as processed.
7. It acknowledges with the receipt, and the queue deletes the task.
8. If the worker dies before step 7, the lease expires and another worker starts at step 5.

## Deep dives

### What happens to one task?

**The obvious approach** removes a task when a worker takes it. If that worker crashes, the task is gone and nobody knows.

**Instead**, the queue lends it.

```diagram
┌───────┐ receive ┌────────┐  ack   ┌──────┐
│ READY │────────▶│ LEASED │───────▶│ DONE │
└───────┘         └───┬────┘        └──────┘
    ▲                 │ lease expired or returned
    └─────────────────┤
                      │ too many attempts
                      ▼
               ┌───────────────┐
               │ DEAD LETTERED │
               └───────────────┘
```

While a task is leased, other workers cannot see it. On success it is deleted. The queue leader does this with two structures:

```
receive:  task = ready.pop_front()
          receipt = new_id();  expires = now + 60s
          leased[receipt] = task;  timers.add(expires, receipt)
ack:      if receipt in leased: log "done", remove     else: refuse
timer:    if receipt still in leased and past expiry:
              attempts += 1;  return to ready or dead letter
```

Each step is constant or logarithmic time, so a million leased tasks cost memory, not scanning.

SQS calls the lease a **visibility timeout**, and it expires on a clock. RabbitMQ instead holds the message as unacknowledged and requeues it when the worker's connection or channel closes. It also has an acknowledgement timeout, so do not leave a task unacknowledged for hours.

If a lease is shorter than the task, a second worker starts the same task while the first is still running. If it is much longer, a crashed task sits idle for that long. A one hour lease for a one hour job means a crash in minute two is noticed in minute sixty.

Use a short lease, such as a minute, and have the worker **extend it** while it makes progress:

```
every 20 s while working:
    if progress since last check:  extend_lease(receipt, 60)
    else:                          stop extending, let it move
```

Tie the heartbeat to progress. A heartbeat from a separate thread keeps a deadlocked task leased for ever. Also give each task a maximum total time.

### When is a send safe?

**The obvious approach** writes the task to one node's memory and replies. A restart loses every task it acknowledged.

**Instead**, the leader appends to a log on disk, copies it to two followers on other machines, and confirms once two of the three copies are durable. RabbitMQ calls this a publisher confirm on a quorum queue. A producer that does not wait for the confirm has no guarantee at all.

The leader and followers agree through a consensus protocol such as Raft. A side of a network split with only one replica refuses sends. Otherwise two leaders would lend the same task and accept tasks that later vanish.

A flush to disk for every task would cap throughput. The leader instead gathers the sends that arrive within a few milliseconds and flushes them together, then confirms them all. Producers should likewise keep several unconfirmed sends in flight, because waiting for each confirm in turn at 5 ms apiece limits one connection to 200 tasks a second.

**The next gap is in the producer.** "Save the order, then send the task" can crash between the two, and the email is never sent. Sending first can announce an order that then rolls back.

Write the task to an **outbox** table in the same transaction as the order, and let a relay send it until the queue confirms. The relay can send twice, so give the task an id derived from the business event, such as `order-881:confirm`.

> The pattern is described in [sagas and the outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

### Why will a task run twice?

The worker must acknowledge **after** the work. Acknowledge first and a crash loses the task. Acknowledge after and a crash between the two repeats it. A lost `ack` or a paused worker repeats it too.

So make the repeat harmless. **The obvious approach** checks "did I do this already?" and then does it. Two copies running at once both see "no".

Record the task id in the same transaction as the effect:

```
BEGIN
  INSERT INTO processed_tasks (task_id) VALUES (:id)   -- unique
  UPDATE accounts SET credits = credits + 10 WHERE id = :user
COMMIT
```

A duplicate breaks the unique constraint and rolls back, and the worker just acknowledges.

For an email or payment provider, send the task id as its idempotency key, because your transaction cannot cover their system. If the provider offers none, you can only choose between sending twice and sometimes not at all. Say which you prefer for that task.

Keep the markers at least as long as a task can return, which includes the retention time and any later replay from the dead letter queue.

> Read [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### What about a task that always fails?

**The obvious approach** puts a failed task straight back. A task with bad input then fails in a tight loop, thousands of times a minute, and crowds out good work.

Retry with growing delays and jitter, and after 3 to 5 attempts move it to a **dead letter queue** with the error. Alert on that queue. After fixing the bug, replay at a controlled rate.

Count the attempt when the task is **delivered**, not when the worker reports failure. A task that crashes the process reports nothing, and would otherwise retry for ever.

**The trap:** if a downstream service is down, every task fails, burns its attempts and lands in the dead letter queue. Those tasks are not bad. With 200,000 a second, that is millions of good tasks set aside within a minute or two of retries. Separate the two cases: a validation error goes to the dead letter queue at once, while a timeout pauses or slows consumption through a circuit breaker.

### What if workers fall behind?

**The obvious approach** scales on queue depth. Depth alone cannot tell a fast queue with many tasks from a stuck one.

Watch the **age of the oldest task**, and compare arrival rate with completion rate. The drain time is what people care about: 2 million waiting tasks with 10,000 a second of spare capacity clear in 200 seconds, with 1,000 spare they take over half an hour.

Add workers on age, but not past what the database behind them can take. Doubling workers in front of a saturated database makes every task slower, leases expire, and redelivery adds more load.

Sometimes the queue itself is the limit. One queue has one leader, so its throughput stops at what that machine can log and replicate. At 200,000 tasks a second, split the busiest queue into several, such as `email-0` to `email-7`, place their leaders on different machines, and have producers pick one by hashing the task id. Workers poll all of them. You give up any order across the parts, and a worker fleet that ignores one part lets it grow unseen, so alert on each.

If the queue keeps growing, bound its length and reject new work at the producer. Give tasks that are useless when late an expiry. See [backpressure and load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Worker dies mid task | That task is late by one lease | Redelivered, the marker stops a second effect |
| Queue leader dies | Sends pause for seconds | A follower is elected. Some leased tasks come back early |
| Two of three replicas down | That queue rejects work | Fail closed. Producers keep tasks in their outbox |
| Ack is lost | Nothing | The task is redelivered and recognised |
| Downstream service down | Tasks wait | Pause consumers, keep attempts unspent |
| Disk nearly full | Producers are refused | Alarm early, add consumers or expire old work |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Confirm after a majority | Accepted tasks survive a node loss | Slower sends, and a minority side refuses work |
| At-least-once delivery | No lost tasks | Every worker must be idempotent |
| Short lease with extension | Fast recovery | More traffic and worker code |
| Ordering by group | Predictable sequence | Less parallelism, blocked groups |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "The queue gives exactly once" | It delivers at least once, and the effect is deduplicated |
| "Acknowledge when the worker receives it" | Acknowledge after the effect is saved |
| "Set a long visibility timeout" | Keep it short and extend it |
| "Failed tasks are retried" | Say how often, how far apart and where they end up |
| "Add more workers" | Check the bottleneck is not the database they write to |

**How deep to go:** with one to two years of experience, leases, acknowledgement order, idempotent workers and a dead letter queue are a strong answer. Senior candidates are expected to discuss lease length, dependency outages and backlog sizing.

## 60-second recall

- **Shape:** replicated queue, competing workers, dead letter queue.
- **Send:** outbox, then confirmed by a majority. **Done:** acknowledged after the effect.
- **Delivery:** at least once, deduplicated by task id.
- **Lease:** short, extended while there is progress.
- **Failures:** backoff, limited attempts, pause during outages.
- **Scale:** watch oldest task age, not depth alone.
- **Numbers:** 1.7 million in flight, 10 TB after a day without workers.

:::depth Senior | RabbitMQ or SQS | Same life cycle, different machinery.
**SQS** is a managed queue that workers poll. Long polling, up to 20 seconds, cuts empty requests. There are no priorities, delay is limited to 15 minutes, and each queue has a quota on in-flight messages (about 120,000 for a standard queue, so check the current figure). At 6 million in flight at peak, you need at least 50 queues for this workload.

**RabbitMQ** pushes to consumers. Producers publish to an exchange, which routes by key or pattern to one or many queues, so "every order event goes to billing and to email" is configuration. Use quorum queues, which replicate with Raft and confirm after a majority. Their priority support is much narrower than that of classic queues, so check your version. You run the cluster yourself, including memory and disk alarms.

A queue lives on a leader node, so one very busy queue is limited by one machine. Split it into several and spread the leaders.

Pick SQS for simple elastic work on AWS, and RabbitMQ when you need routing or push delivery with low latency.
:::

:::depth Senior | Ordering without losing all your parallelism | Order within a group, never across the whole queue.
Usually tasks need no order, and order costs parallelism. A single ordered queue means one worker.

If they need it, order within a **group**, such as one customer or one document. Only one task per group is leased at a time, and different groups run in parallel. With 100,000 active customers you still have plenty of concurrency. With one giant customer, you have one worker for them.

One failing task then blocks its group. Moving it to the dead letter queue unblocks the group but skips a step, so "create account" may be skipped while "add credits" runs. Ask whether that is acceptable. If it is not, park the whole group and alert.

A lease that expires while the first worker is still running breaks order in effect. Store a version on the record and apply a task only if it is the next one, so an out of order write is refused at the database.
:::

:::depth Senior | Prefetch decides fairness | A greedy consumer can sit on work that idle workers could do.
Push brokers send each consumer several unacknowledged messages in advance. That is the prefetch limit.

A limit of 500 with 2 second tasks gives one consumer nearly 17 minutes of work while others wait, and all 500 are redelivered if it crashes. A limit of 1 is fair but adds a round trip between tasks, which is a large share of the time for a 5 ms task.

Start around 10 for tasks of a second or more, raise it for tiny fast tasks, and measure. With SQS the equivalent is how many messages a worker fetches beyond what it can start: their leases tick while they wait, and some expire before the work begins.

Separate long and short tasks into different queues. Otherwise a short task waits behind a long one that was prefetched ahead of it.
:::

:::depth Senior | Delay and priority | Both are easier with more queues than with clever queues.
For **delay**, hide the message until a time. For delays longer than the broker allows, keep the task in a database with a due time and enqueue it when due, which turns into a [job scheduler](/system-design/problems/28-distributed-job-scheduler).

For retry delays in RabbitMQ, a common method is a waiting queue with a time to live that dead letters back to the work queue. Use one waiting queue per delay step, because a queue expires messages from its head and a long delay at the front holds shorter ones behind it.

Delayed tasks count as backlog for disk and limits but not for worker scaling, so report them separately, or the autoscaler adds workers that have nothing to do.

For **priority**, use one queue per level and give each its own workers, or poll the high queue more often. Strict priority starves the low level under load, so reserve it a share, for example one poll in ten.
:::

:::depth Staff | What the broker must persist | The lease table is state too.
A replicated queue keeps the messages and their delivery state: which are ready, leased or done, and how often each was tried. An acknowledgement is itself a record in the log, and storage is reclaimed later by truncating or compacting old segments. A single old unacknowledged task can hold back that cleanup.

Lease timers can live in the leader's memory. After a failover, the new leader may make leased tasks available again early. That is allowed under at least once delivery, and it is one more reason duplicates happen.

A minority side of a partition must stop accepting work, or two leaders lend the same task.

Very long backlogs behave differently from short queues. Bodies move out of memory, publishing slows, and replica catch up after a restart takes a long time. A queue designed to stay near empty should not be your place to store a day of events.
:::

:::depth Staff | What "exactly once" features cover | Read the window and the boundary.
SQS FIFO queues drop a repeated send with the same deduplication id for 5 minutes. That covers a producer retrying quickly, not one retrying after an hour, and not a worker crashing after its effect.

Kafka transactions make reads and writes **within Kafka** atomic. They do not include your database or an email provider.

So the honest claim is "one effect for each business key, for as long as we keep the marker". State where your deduplication record lives, how long you keep it, and which effects it covers. A table that is purged after 7 days does not protect a replay from the dead letter queue on day 10. Either keep markers longer, or block replays older than the markers.
:::
