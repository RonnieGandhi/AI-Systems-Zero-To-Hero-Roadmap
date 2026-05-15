export const title = "Stream Processing Basics";
export const summary = "| | |";
export const content = `# Stream Processing Basics

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | Medium — appears in analytics, fraud, and real-time pipeline designs |
| **Prerequisites** | Kafka (18), Message Queues (17) |
| **Taught in** | Stream Processing (Flink), Analytics Pipeline, Fraud Detection, Realtime Dashboard, Top K Rankings, Trending Topics, CDC Pipeline, Ad Click Prediction |

## Why Interviewers Ask This

Stream processing is the "batch is too slow, we need real-time" answer. Interviewers test: (1) Can you distinguish event time from processing time? (2) Do you understand windowing semantics? (3) Can you handle late data and out-of-order events? (4) Do you know when stream processing is overkill vs a simple cron job? A candidate who wants Flink for hourly reports hasn't matched the tool to the SLA.

## Batch vs Stream Processing

| Property | Batch Processing | Stream Processing |
|---|---|---|
| **Input** | Bounded dataset (files, DB snapshots) | Unbounded event stream |
| **Latency** | Minutes to hours | Milliseconds to seconds |
| **Output** | Complete result after entire computation | Continuous updates as events arrive |
| **State** | Stateless or checkpoint-based | Continuous state with fault tolerance |
| **Use cases** | Daily reports, ML training, ETL | Real-time dashboards, fraud detection, alerts |
| **Example tools** | Spark (batch), Hadoop MapReduce | Flink, Kafka Streams, Spark Streaming, Storm |

## Core Concepts

### Event Time vs Processing Time

\`\`\`
Event Time:     When the event actually happened (embedded in event)
Processing Time: When the system processed the event

Example: A user clicked at 10:00:00 AM.
  Due to network delay, the event arrived at the system at 10:05:00 AM.
  Event time = 10:00:00. Processing time = 10:05:00.
\`\`\`

**Why this matters**: If you count "clicks per minute" by processing time, a delayed event from 10:00 arriving at 10:05 gets counted in the 10:05 window → wrong answer.

**Solution**: Window by event time. Late events update the correct window retroactively.

### Watermarks

A watermark is a threshold that declares: "No events with event time < T will arrive after this point."

\`\`\`
Watermark at T = 10:05:00 says: "We believe all events with event_time < 10:05:00 have been received."

When watermark advances past a window's end:
  → Window is finalized
  → Results emitted
  → Window state can be discarded
\`\`\`

**Watermark strategies**:
- **Periodic**: Emit watermark every N milliseconds (simpler, common)
- **Punctuated**: Emit watermark on specific events (more precise, complex)
- **Bounded out-of-orderness**: \`watermark = max_event_time_seen - allowed_lateness\`

### Windowing

Windowing divides an unbounded stream into finite chunks for aggregation.

| Window Type | How It Works | Use Case | Example |
|---|---|---|---|
| **Tumbling** | Fixed-size, non-overlapping, consecutive windows | Count per minute/hour | "Clicks per 1-minute window" |
| **Hopping/Sliding** | Fixed-size, overlapping, fixed-interval slide | Moving average | "Clicks in last 5 minutes, updated every 1 minute" |
| **Session** | Dynamic size based on activity gaps; window closes after gap timeout | User sessions | "User activity from first click to 30-min inactivity gap" |
| **Global** | Single window across all time (rare; state grows unbounded) | Global count | Almost never used with unbounded streams |

\`\`\`
Tumbling (size=5 min):
  [0-5] [5-10] [10-15] [15-20]

Sliding (size=5 min, slide=1 min):
  [0-5] [1-6] [2-7] [3-8] [4-9] ...

Session (gap=5 min inactivity):
  [user_activity_0.....idle_5min] [user_activity_1.....idle_5min]
\`\`\`

### Late Data Handling

Events arriving after the watermark (late data) have three options:

| Strategy | Behavior | When to Use |
|---|---|---|
| **Discard** | Ignore late events | Approximate metrics; strict window semantics |
| **Update + re-emit** | Update the already-emitted result and emit corrected version | Dashboard with "corrected" values; user expects eventual accuracy |
| **Side output** | Route late events to a separate stream | Auditing; debugging; offline reprocessing |

### State and Checkpoints

**State**: What the operator remembers across events (counters, aggregations, join tables).

**Checkpoint**: A consistent snapshot of all operator states, saved to durable storage (HDFS, S3).

On failure:
1. Restart from most recent checkpoint
2. Replay events from the offset stored in the checkpoint
3. Restored state + replay = exactly-once processing (with idempotent sinks)

## Fault Tolerance Models

| Model | Guarantee | How | Example |
|---|---|---|---|
| **At-most-once** | Events may be lost on failure | No checkpointing; no retry | Simple stateless transforms |
| **At-least-once** | Events processed ≥1 time | Checkpoint after processing (not during); may replay overlapping range | Kafka Streams (default) |
| **Exactly-once** | Each event affects state exactly once | Checkpoint containing offset + state atomically; idempotent writes to sinks | Flink (checkpoint+barrier), Kafka Streams (transactional) |

## Stream Joins

Joining streams is significantly harder than joining tables:

| Join Type | How It Works | Challenge |
|---|---|---|
| **Stream-Stream** | Join two event streams on a key within a time window | Both streams unbound; must buffer events on both sides until window closes |
| **Stream-Table** | Join stream events against a lookup table (slowly changing) | Table updates must be atomically consistent with stream processing |
| **Table-Table** | Join two tables (materialized views) at a point in time | Both evolve over time; need snapshot consistency |

## Processing Models

| Model | How | Tools | Best For |
|---|---|---|---|
| **Micro-batch** | Process events in small batches (seconds to minutes) | Spark Streaming, Storm Trident | Throughput-optimized; tolerates second-level latency |
| **Record-at-a-time** | Process each event individually | Flink, Kafka Streams | Lowest latency (ms); complex state and event-time semantics |
| **Lambda Architecture** | Batch layer + Speed layer → merged view | Spark + Flink | Historical accuracy + real-time; complex to maintain two code paths |
| **Kappa Architecture** | Stream only; batch = replay from start of stream | Kafka + Flink | Simpler; all processing via stream; "batch" is just historical replay |

## Production Concerns

### Backpressure

When consumers are slower than producers: pipeline operators buffer events → memory fills → pipeline crashes.

**Handling**:
- **Flink**: Natural backpressure — slow consumer slows all upstream operators and sources
- **Kafka Streams**: Consumer lag grows; monitor and alert; auto-scale consumers
- **Manual**: Rate-limit producers; add queue between stages

### State Size Management

State grows with unique keys seen. A windowed aggregation on 100M unique keys = massive state.

**Solutions**:
- **TTL on state**: Expire state entries not updated in N time
- **RocksDB backend**: Spill state to disk (not purely in-memory)
- **Approximate algorithms**: Count-Min Sketch, HyperLogLog for bounded-memory aggregation
- **Key eviction**: Remove stale keys; accept approximate results

### Reprocessing

Reprocessing = replay the entire stream with updated logic (bug fix, new feature).

- **Kafka**: Reset consumer offsets to earliest → replay
- **Flink**: Savepoints enable stop → update → restart from savepoint with new code

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Confusing event time and processing time | Incorrect results for any time-based aggregation | Explicitly state: "We use event time with watermarking for correctness" |
| Stream processing for hourly reports | Flink/Kafka Streams for hourly batch is over-engineered | "For hourly, a cron job + SQL is simpler. Stream processing is for sub-second to minute latency." |
| No late data strategy | Real-world events always have delays | "Events up to 5 minutes late update the window. After 5 minutes, they go to a dead-letter stream." |
| Unbounded state | "Join stream with user table" — user table has 500M rows | "State TTL of 24 hours; RocksDB for spilling to disk; monitor state size" |
| Ignoring exactly-once complexity | Claiming exactly-once without acknowledging idempotency requirement | "Exactly-once requires: checkpoint + barrier alignment + idempotent sink writes" |

## Where This Appears Across the 103 Problems

- **Stream Processing (Flink)** (Problem 6 Batch 2): Core design — windowing, watermarks, state, exactly-once
- **Analytics Pipeline** (Problem 9 Batch 2): Lambda/Kappa architecture; stream + batch unification
- **Fraud Detection** (Problem 27): Real-time feature computation over transaction stream
- **Trending Topics** (Problem 7 Batch 2): Sliding window counting + heavy hitters algorithm
- **Top K Rankings** (Problem 8 Batch 2): Stream aggregation with min-heap merge
- **CDC Pipeline** (Problem 31 Batch 2): Stream processing for change data capture transformations
- **Ad Click Prediction** (Problem 28 Batch 2): Stream processing for real-time feature updates

## 5-Minute Revision Card

- Stream processing = continuous computation on unbounded event streams
- Event time (when it happened) vs Processing time (when system processed it)
- Watermarks: "no events < T expected after this" → window finalization
- Windowing: tumbling (fixed, non-overlapping), sliding (fixed, overlapping), session (activity-gap based)
- Late data: discard, update-and-re-emit, or side output
- State + checkpointing = fault tolerance. Restore from checkpoint + replay = at-least-once/exactly-once.
- Backpressure: slow consumer slows entire pipeline (natural in Flink, visible as lag in Kafka)
- Lambda (batch + speed) vs Kappa (stream only): Kappa simpler; batch = replay from beginning
- When NOT to use: hourly aggregation (use cron + SQL), single event per day (not a stream), when correctness > freshness`;
