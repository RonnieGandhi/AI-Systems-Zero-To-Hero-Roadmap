export const title = "Message Queues Fundamentals";
export const summary = "| | |";
export const content = `# Message Queues Fundamentals

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | Very High — message queues are the backbone of async architecture, appearing in 60%+ of design problems |
| **Prerequisites** | Scaling 0→1M (04), CAP Theorem (07), Replication & Failover (08) |
| **Taught in** | Notification System, Distributed Worker Queue, Kafka, Video Transcoding, Rate Limiter, Payment, CDC Pipeline, Stream Processing, Job Scheduler, Chat (offline messages), Ecommerce (order processing) |

## Why Interviewers Ask This

"How does this system handle spikes?" The answer is almost always: a queue. Interviewers test whether you understand (1) when to decouple via queue vs sync call, (2) which delivery semantic fits the use case, (3) how to handle failures and poison messages, and (4) the difference between message queues and event streams (Kafka). A candidate who says "we'll put Kafka everywhere" without understanding delivery semantics has a fragile design.

## Core Concepts

### The Queue Model
\`\`\`
Producer → [Queue/Broker] → Consumer
                ↓
           Dead Letter Queue (DLQ)
\`\`\`

- **Producer**: Publishes messages (fire-and-forget or with acknowledgment)
- **Broker**: Stores and routes messages; manages queues, topics, and subscriptions
- **Consumer**: Polls or receives messages; processes them; acknowledges completion
- **Queue**: Named buffer; messages consumed once (point-to-point)
- **Topic**: Named channel; messages consumed by multiple subscribers (pub/sub)
- **Dead Letter Queue** (DLQ): Messages that cannot be processed after max retries are routed here

### When to Use a Queue

| Signal | Queue-Based Architecture |
|---|---|
| **Workload spikes** | Producer generates faster than consumer processes → queue buffers the difference |
| **Decoupling** | Producer doesn't need to know which consumer(s) will process, or when |
| **Async processing** | Processing takes > 100ms → don't block the user request thread |
| **Retry capability** | Processing might fail transiently → queue enables retry with backoff |
| **Load leveling** | Front-end accepts requests fast; back-end processes at steady pace |
| **Batching** | Collect N messages, process together for efficiency |

### When NOT to Use a Queue

| Signal | Alternative |
|---|---|
| **Request-response needed immediately** (API call expects response in < 100ms) | Synchronous HTTP/gRPC call |
| **Ordering must be global** (not just within a partition) | Single-partition queue or event sourcing |
| **Exactly-once without idempotency design** | Queues can't guarantee exactly-once delivery (see semantics below) |
| **Very small scale** (100 messages/day) | Simple database table with status column |

## Delivery Semantics — Critical for Interviews

### At-Most-Once
\`\`\`
Producer → Broker → Consumer (no ack required; message deleted on send)
\`\`\`
- Message may be lost (consumer crashes before processing → no retry)
- **Use when**: Loss is acceptable (metrics, non-critical analytics, heartbeat signals)
- **Example**: UDP-based stats collectors, some monitoring systems

### At-Least-Once (Most Common)
\`\`\`
Producer → Broker → Consumer → ACK → Broker deletes message
                     ↓ (no ack)
                   Broker redelivers to consumer (or another consumer)
\`\`\`
- Message guaranteed to be delivered; may be delivered multiple times
- **Use when**: Duplication acceptable with idempotency; or business cost of loss > cost of duplicate
- **Example**: Almost all production queue systems (SQS, RabbitMQ, Kafka default)
- **Critical caveat**: Consumers MUST be idempotent. Without idempotency, at-least-once becomes at-least-once-too-many-times.

### Exactly-Once (Effectively, with Idempotent Consumer)
\`\`\`
Producer → Broker → Consumer → deduplicate by idempotency_key → process → ACK
\`\`\`
- True exactly-once delivery doesn't exist in distributed messaging (see: Two Generals Problem)
- "Exactly-once" always means: at-least-once delivery + idempotent processing
- **Use when**: Payment processing, ledger entries, inventory changes
- **Implementation**: 
  1. Consumer stores processed message IDs in a deduplication store (Redis/DB)
  2. Before processing, check if message ID was already processed
  3. Use idempotency keys: \`txn_id\` in the message, check before executing

## Queue Semantics Deep Dive

### Message Ordering

| Guarantee | Meaning | System |
|---|---|---|
| **FIFO queue** | First in, first out. Strict ordering. | SQS FIFO, RabbitMQ (single consumer) |
| **Standard queue** | Best-effort ordering. May deliver out of order. | SQS Standard, most message brokers |
| **Partition-level ordering** | Ordered within a partition; no cross-partition ordering. | Kafka |
| **Priority queue** | High-priority messages processed before low-priority. | RabbitMQ (priority queues), custom |

### Visibility Timeout / Message Lock

\`\`\`
Consumer receives message → Visibility timeout starts (e.g., 30 seconds)
  If processed + acknowledged within timeout → message deleted
  If not acknowledged within timeout → message becomes visible again → redelivered to another consumer
\`\`\`

**Common bug**: Consumer processes for 35 seconds but visibility timeout is 30 seconds → message redelivered → duplicate processing. Fix: extend visibility timeout for long-processing messages.

### Dead Letter Queue (DLQ)

\`\`\`
Message delivery retry fails N times → Move to DLQ
\`\`\`

DLQ is NOT a black hole. It's a first-class part of the system:
1. **Alert on DLQ growth** (indicates a bug or downstream failure)
2. **Inspect DLQ messages** for patterns
3. **Replay** from DLQ after fixing the bug (don't just delete them)

## Comparison: Message Queue vs Event Stream

| Property | Message Queue (RabbitMQ, SQS) | Event Stream (Kafka) |
|---|---|---|
| **Model** | Message is a task — deliver, process, delete | Message is a fact — append to log, keep |
| **Persistence** | Deleted after acknowledgment | Retained for configurable time (hours to forever) |
| **Consumers** | Competing consumers (one processes each message) | Consumer groups (each group replays independently) |
| **Replay** | No (message gone after ack) | Yes (consumers can seek to any offset) |
| **Ordering** | Best-effort or FIFO (limited throughput) | Strict ordering within a partition |
| **Throughput** | Moderate (thousands/sec) | Very high (millions/sec) |
| **Backpressure** | Queue depth grows; broker throttles | Consumer lag; broker doesn't throttle producers |
| **Use when** | Task distribution, job processing, transient workloads | Event-driven architecture, analytics pipeline, CDC |

## Production Hardening

### Consumer Design Patterns

1. **Idempotent consumer**: Process message_id deduplication before business logic. Store processed IDs with TTL.
2. **Poison message handling**: Message that crashes consumer every time → after N retries → DLQ. Don't let one bad message block the queue.
3. **Graceful shutdown**: Consumer receives SIGTERM → stops accepting new messages → finishes current batch → acknowledges → exits.
4. **Horizontal scaling**: Add more consumers → messages distributed across them (competing consumers pattern).
5. **Backpressure control**: Consumer controls prefetch count (RabbitMQ \`basic.qos\`) → broker doesn't overwhelm slow consumers.

### Producer Design Patterns

1. **Publisher confirms**: Producer waits for broker acknowledgment before considering message "sent." Reduces data loss window.
2. **Idempotent publishing**: If producer retries due to network error, broker deduplicates based on producer ID + sequence number.
3. **Batching**: Send multiple messages in one network round-trip for higher throughput (trade-off: higher per-message latency).
4. **Message persistence**: Broker writes to disk before acknowledging (trade-off: latency vs durability).

### Failure Scenarios

| Scenario | Impact | Mitigation |
|---|---|---|
| **Broker crash** | Messages in memory lost; queued producers blocked | Disk-persisted messages; clustered broker; publisher confirms |
| **Consumer crash** | Unacknowledged messages redelivered to another consumer | Redelivery + idempotent processing |
| **Consumer slow** | Queue depth grows → eventually drops messages or rejects | Auto-scale consumers; set max queue depth; alert on depth |
| **Poison message** | Consumer keeps retrying + crashing → blocks queue | DLQ after N retries |
| **Network partition** | Producers/consumers can't reach broker | Client-side buffering; circuit breaker; async fallback |

## Performance Numbers to Know

| Metric | Typical Value |
|---|---|
| RabbitMQ throughput | 5K–20K msg/sec (single node) |
| SQS Standard throughput | Unlimited (theoretically) |
| SQS FIFO throughput | 300 msg/sec (without batching); 3,000 msg/sec (with batching) |
| Kafka throughput | 1M+ msg/sec (single broker, optimized) |
| Message latency (no persistence) | < 1 ms |
| Message latency (with disk sync) | 1–10 ms |
| SQS visibility timeout range | 0 seconds – 12 hours |

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Assuming exactly-once from broker | No broker provides true exactly-once; always at-least-once | "At-least-once delivery + idempotent consumer = effectively exactly-once" |
| No idempotency design | Duplicate message = duplicate charge/order/notification | Implement message ID deduplication |
| Ignoring message ordering | Some use cases require FIFO (sequenced ledger entries) | Use FIFO queue or partition key for ordering; acknowledge the throughput trade-off |
| No DLQ strategy | Poison messages silently block queue → no progress | DLQ + alert + manual/automated replay |
| Queue depth unbounded | No backpressure → OOM → broker crash | Max queue length; alert on depth; auto-scale consumers |
| Visibility timeout too short | Long-processing messages constantly redelivered | Match visibility timeout to max processing time; extend for long tasks |
| No retry strategy | Exponential backoff without jitter → thundering herd of retries | Exponential backoff + jitter + max retries → DLQ |

## Where This Appears Across the 103 Problems

- **Distributed Worker Queue** (Problem 4): Core design — competing consumers, DLQ, message durability
- **Kafka** (Problem 5): Event stream vs message queue deep comparison
- **Notification System** (Problem 8): Multi-channel notification delivery via per-channel queues
- **Video Transcoding** (Problem 11 Batch 2): DAG-based job orchestration; queue as job input source
- **Payment Gateway** (Problem 16): Queue for async settlement; idempotency-critical messages
- **CDC Pipeline** (Problem 31 Batch 2): Queue as event delivery channel; at-least-once + idempotent sinks
- **Job Scheduler** (Problem 15): Queue for scheduled task distribution
- **Ecommerce** (Problem 23): Order → payment → shipment flow via queues
- **Chat** (Problem 7): Offline message queue for users not connected

## 5-Minute Revision Card

- Queue model: Producer → Broker → Consumer → ACK. DLQ for poison messages.
- Delivery: at-most-once (loss OK), at-least-once (duplicate OK), exactly-once = at-least-once + idempotent consumer
- Ordering: FIFO (low throughput), best-effort (high throughput), partition-level (Kafka)
- Visibility timeout: message locked for N seconds; extend for long processing; shorter for quick failures
- Producer: publisher confirms, batching, persistence (disk sync)
- Consumer: idempotent, poison message → DLQ, prefetch control, graceful shutdown
- Queue vs Stream: queue = task (delete after process); stream = fact (retain, replay)
- Golden rule: "at-least-once delivery with idempotent consumer = effectively exactly-once"`;
