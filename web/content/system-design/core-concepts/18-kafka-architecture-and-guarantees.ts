export const title = "Kafka Architecture and Guarantees";
export const summary = "| | |";
export const content = `# Kafka Architecture and Guarantees

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | Very High — Kafka is the de facto standard for event streaming and async integration |
| **Prerequisites** | Message Queues (17), Replication & Failover (08), Sharding & Partitioning (09) |
| **Taught in** | Distributed Message Broker (Kafka), News Feed, Notification System, CDC Pipeline, Stream Processing, Analytics Pipeline, Event Sourcing, Chat, Payment (async settlement) |

## Why Interviewers Ask This

Kafka is the "go deeper" topic for async architecture questions. Interviewers who ask about Kafka are testing: (1) Do you understand partitions as the unit of parallelism? (2) Can you pick partition keys to avoid skew? (3) Do you understand the consumer group rebalancing problem? (4) Where does Kafka fit vs RabbitMQ vs a database? A candidate who uses Kafka for task distribution (that's what RabbitMQ/SQS is for) misunderstands the tool.

## Core Architecture

### The Log Model

Kafka is a distributed, partitioned, replicated commit log. Data is NOT deleted after consumption — it's retained according to policy.

\`\`\`
Topic: "user-events"
├── Partition 0: [msg0, msg1, msg2, msg3, msg4, msg5, ...]
│                  ↑ offset 0                ↑ offset 4 (consumer position)
├── Partition 1: [msg0, msg1, msg2, ...]
└── Partition 2: [msg0, msg1, msg2, msg3, ...]
\`\`\`

### Key Components

| Component | Role |
|---|---|
| **Topic** | Logical channel for a category of events (\`orders\`, \`user-clicks\`, \`page-views\`) |
| **Partition** | Ordered, immutable sequence of messages within a topic. Unit of parallelism and ordering. |
| **Producer** | Writes messages to topic partitions. Can specify partition explicitly or let Kafka hash the key. |
| **Consumer** | Reads messages from partitions sequentially by offset. |
| **Consumer Group** | Set of consumers that cooperatively consume from a topic. Each partition is assigned to exactly one consumer in the group. |
| **Broker** | Kafka server. Stores partitions, handles produce/consume requests. |
| **ZooKeeper / KRaft** | Cluster metadata: controller election, broker membership, topic config. (KRaft replaces ZooKeeper in modern Kafka.) |
| **Replication** | Each partition has a leader broker + N follower brokers for fault tolerance. |

## Partitions — The Critical Concept

### Why Partitions Matter

1. **Parallelism**: Multiple consumers can read from different partitions concurrently → horizontal throughput scaling
2. **Ordering**: Messages within a partition are strictly ordered (no global ordering)
3. **Scalability**: A topic can span many brokers; each broker hosts some partitions
4. **Key-based routing**: Messages with the same key go to the same partition → ordered processing per key

### Partition Count Trade-offs

| More Partitions | Fewer Partitions |
|---|---|
| Higher parallelism (more consumers can work concurrently) | Lower overhead per broker (metadata, file handles) |
| Higher throughput ceiling | Better for ordering-dependent workloads |
| More memory/CPU per broker (each partition has overhead) | Faster rebalancing (fewer partitions to reassign) |
| Consumer group rebalance takes longer | Simpler operational model |

**Rule of thumb**: Partition count = max(expected throughput / partition, desired consumer parallelism). Typical range: 1–100 per topic for moderate scale; 100–1000 for very high throughput.

### Partition Key Selection

The partition key determines which partition a message lands on:

\`\`\`
partition = hash(key) % num_partitions
\`\`\`

| Key Choice | Behavior | When to Use |
|---|---|---|
| **Same key for related events** | All events for same entity in same partition → ordered | User timeline events, order status updates, session events |
| **Random/NULL key** | Round-robin distribution | High-throughput with no ordering requirement |
| **Composite key** | \`user_id + event_type\` → fine-grained distribution | Mixed event types per user |
| **Bad key (low cardinality)** | Few unique values → skew → some partitions idle, others overloaded | Never. Always ensure key cardinality >> partition count |

### Partition Skew

\`\`\`
Topic "clicks" (10 partitions):
  Partition 0: 1M msg/sec (key: "US" → 50% of traffic)  ← HOT
  Partition 1: 10K msg/sec ("IN")
  Partition 3: 5K msg/sec ("JP")
  ...
  Partition 9: 1K msg/sec ("FI")
\`\`\`

If you partition by country, US traffic dominates. Solution: partition by \`(country, user_id)\` or \`(country, hour_bucket)\`.

## Replication and Durability

### In-Sync Replicas (ISR)

Each partition has a leader replica and follower replicas. Followers that are caught up form the ISR set.

\`\`\`
Partition 0:
  Leader (Broker 1)  ← All writes + reads
  Follower (Broker 2) ← ISR
  Follower (Broker 3) ← ISR
\`\`\`

### Acknowledgment Modes (acks)

| \`acks\` | Behavior | Durability | Latency |
|---|---|---|---|
| \`acks=0\` | Producer doesn't wait for broker ack | No guarantee (data loss on broker failure) | Lowest |
| \`acks=1\` | Leader broker writes to local log → acks | Leader crash before replication → data loss | Low |
| \`acks=all\` | All in-sync replicas confirm → acks | No data loss (as long as ≥1 ISR survives) | Higher |
| \`min.insync.replicas\` | Minimum ISR count required for writes to succeed | Balance between durability and availability | When < min, writes rejected |

**Production best practice**: \`acks=all\` + \`min.insync.replicas=2\` (for 3-replica setup). Allows 1 broker failure while maintaining durability.

## Consumer Groups and Rebalancing

### Consumer Group Model

\`\`\`
Topic "orders" (6 partitions):
  Consumer Group "order-processors":
    Consumer 1 → Partitions 0, 1
    Consumer 2 → Partitions 2, 3
    Consumer 3 → Partitions 4, 5

Max concurrency = partition count (more consumers than partitions → some consumers idle)
\`\`\`

### Rebalancing

When consumer joins or leaves group, partitions are reassigned. During rebalancing, consumption pauses (stop-the-world).

**Rebalance triggers**:
- Consumer joins group (scale up)
- Consumer leaves (scale down, crash, or heartbeat timeout)
- New partitions added to topic

**Performance impact**: Rebalance is expensive. Minimize by:
- Choosing appropriate \`session.timeout.ms\` and \`heartbeat.interval.ms\` (not too aggressive)
- Using \`group.initial.rebalance.delay.ms\` to defer rebalance during rolling restarts
- Avoiding frequent consumer scale up/down
- Using static group membership (Kafka 2.3+) to avoid rebalance on temporary disconnection

### Offset Management

Consumers track their position via offsets:
- **Auto-commit** (\`enable.auto.commit=true\`): Kafka commits offset periodically. At-most-once or at-least-once depending on commit timing.
- **Manual commit**: Consumer commits after processing. Guarantees at-least-once if commit after process.
- **Commit after process**: Process msg → commit offset. If crash before commit → duplicate processing.
- **Commit before process**: Commit offset → process. If crash during process → message lost. Avoid.

## Kafka vs RabbitMQ vs SQS — When to Use What

| Criterion | Kafka | RabbitMQ | SQS |
|---|---|---|---|
| **Throughput** | Millions/sec | 5K–20K/sec | Unlimited (auto-scales) |
| **Message retention** | Days to forever | Until consumed | Up to 14 days |
| **Message replay** | Yes (seek offset) | No | No |
| **Ordering** | Partition-level | FIFO queue (limited throughput) | FIFO queue (300/sec) |
| **Push vs Pull** | Pull (consumer polls) | Push (broker pushes to consumer) | Pull (long polling) |
| **Complex routing** | No (simple topic/partition) | Yes (exchanges, bindings, routing keys) | Simple queue |
| **Operational complexity** | High (ZooKeeper, broker tuning, partition rebalancing) | Medium | Low (fully managed) |
| **Best for** | Event streaming, analytics, CDC, high-throughput ingest | Task distribution, RPC-style async, complex routing | Simple queuing, serverless consumers, zero ops |

## Log Compaction

Normal retention: delete messages older than N days.
Compacted topics: keep only the latest value per key.

\`\`\`
Before compaction:
  Key: user-123 → name: "Alice"  (offset 0)
  Key: user-124 → name: "Bob"    (offset 1)
  Key: user-123 → name: "Alice S." (offset 2)

After compaction:
  Key: user-123 → name: "Alice S." (latest)
  Key: user-124 → name: "Bob" (latest)
\`\`\`

Use for: CDC (always have latest DB row), configuration topics, snapshot-style state.

## Exactly-Once Semantics (EOS) in Kafka

Kafka supports "exactly-once" between producer and broker (idempotent producer) and within stream processing (Kafka Streams transactional). 

**Idempotent producer** (\`enable.idempotence=true\`):
- Producer assigned a Producer ID (PID)
- Each message has PID + sequence number
- Broker deduplicates by PID + sequence number
- Eliminates duplicates from producer retries (but NOT from consumer reprocessing)

**Transactions** (\`transactional.id\`):
- Write to multiple topics atomically
- \`beginTransaction()\` → produce → \`commitTransaction()\` → all-or-nothing visibility to consumers with \`isolation.level=read_committed\`

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Expecting global ordering | Kafka orders within partition, not across | "We partition by user_id so all events for a user are ordered" |
| Bad partition key → skew | Some partitions idle, others overwhelmed | High-cardinality key; monitor partition sizes |
| Consumer > partitions | Extra consumers sit idle (waste) | Partitions >= max consumer parallelism |
| Ignoring rebalance impact | Consumer restarts cause stop-the-world | Static group membership; session timeout tuning |
| Kafka for low-throughput task queue | Kafka overhead not justified; RabbitMQ/SQS simpler | Match tool to workload complexity |
| No replication | Data loss on broker failure | \`replication.factor=3\` + \`acks=all\` + \`min.insync.replicas=2\` |
| Assuming exactly-once end-to-end | Kafka EOS is producer-broker only; consumer must still be idempotent | "Idempotent consumer + idempotent producer = effectively exactly-once" |

## Where This Appears Across the 103 Problems

- **Distributed Message Broker** (Problem 5): Core Kafka architecture design — THIS is the concept applied
- **News Feed** (Problem 6): Tweet publish → Kafka → fan-out workers → timeline Redis
- **CDC Pipeline** (Problem 31 Batch 2): Kafka as the CDC event backbone; log compaction for snapshot
- **Stream Processing** (Problem 6 Batch 2): Kafka as source + sink for Flink/Spark streaming jobs
- **Analytics Pipeline** (Problem 9 Batch 2): Clickstream → Kafka → stream processor → data warehouse
- **Event Sourcing** (Problem 22): Kafka as immutable event log; replay capability essential
- **Notification System** (Problem 8): Kafka distributes notifications to per-channel workers
- **Payment** (Problem 16): Kafka for async settlement events (not the payment itself — that stays synchronous)
- **Chat** (Problem 7): Kafka for cross-region message replication

## 5-Minute Revision Card

- Kafka = distributed, partitioned, replicated commit log. Retained (not deleted after consume). Replayable.
- Partition = unit of parallelism + ordering + scale. Key → hash → partition.
- Partition count = max(throughput / per-partition limit, consumer parallelism target)
- Replication: leader + followers (ISR). \`acks=all\` + \`min.insync=2\` for durability.
- Consumer group: each partition → exactly 1 consumer. Rebalance = stop-the-world (minimize).
- Offset commit after processing = at-least-once delivery. Need idempotent consumer.
- Log compaction: keep latest value per key. Perfect for CDC + config topics.
- Kafka for: event streaming, analytics, CDC, high-throughput ingest
- NOT for: task distribution (use RabbitMQ/SQS), low-throughput work queues, complex routing`;
