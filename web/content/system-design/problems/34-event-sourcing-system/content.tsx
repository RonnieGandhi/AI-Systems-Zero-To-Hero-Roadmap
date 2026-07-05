import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Events / day", calculation: "Given (typical workload assumption)", value: "5 Billion" },
  { metric: "Events / sec", calculation: "From Events / day ÷ 86400 (+ peak factor in value)", value: "~58K avg (peak 200K)" },
  { metric: "Avg event size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Write throughput", calculation: "Derived", value: "29 MB/s avg, 100 MB/s peak" },
  { metric: "Storage / day", calculation: "Derived from upstream throughput × size", value: "2.5 TB" },
  { metric: "Storage / year", calculation: "Daily storage × 365", value: "~900 TB" },
  { metric: "Aggregates (entities)", calculation: "Derived", value: "500 Million" },
  { metric: "Avg events per aggregate", calculation: "Given (typical workload assumption)", value: "50" },
];

const dbComparisonHeaders = ["Feature", "PostgreSQL", "EventStoreDB", "Kafka"];
const dbComparisonRows = [
  { "Feature": "Optimistic Concurrency", "PostgreSQL": "✓ (UNIQUE constraints)", "EventStoreDB": "✓ (Built-in revision check)", "Kafka": "✗ (No partition-key version checks)" },
  { "Feature": "Stream Subscriptions", "PostgreSQL": "Polling or LISTEN/NOTIFY", "EventStoreDB": "✓ (Native catch-up client subs)", "Kafka": "✓ (Consumer group offsets)" },
  { "Feature": "Ordering Guarantee", "PostgreSQL": "Per-stream + Global sequential position", "EventStoreDB": "Per-stream + Global sequential position", "Kafka": "Strictly partition-level ordering" },
  { "Feature": "Query Flexibility", "PostgreSQL": "✓ (Full relational SQL queries)", "EventStoreDB": "Highly limited indexing", "Kafka": "✗ (Offset-based offset scan only)" },
  { "Feature": "Scalability & Ingestion", "PostgreSQL": "Requires manual active sharding", "EventStoreDB": "Clustered replicas", "Kafka": "Excellent (Highly partitioned streams)" },
  { "Feature": "Operational Maturity", "PostgreSQL": "Extremely mature", "EventStoreDB": "Niche specialized storage", "Kafka": "Extremely mature" }
];

const eventStreamStreamCode = `Stream ID: order-12345
  Version 1: {type: "OrderCreated", data: {items: [...], total: 100}, timestamp: ...}
  Version 2: {type: "PaymentReceived", data: {amount: 100, method: "card"}, timestamp: ...}
  Version 3: {type: "OrderShipped", data: {tracking: "UPS123"}, timestamp: ...}`;

const compareCasCode = `When writing event to stream "order-12345":
  Expected version: 3 (client knows current version)
  New event version: 4
  
  IF current stream version ≠ 3 → CONFLICT (another writer modified it)
  → Client must re-read, re-validate business rules, retry

- Compare-And-Swap (CAS) at the stream level.
- Eliminates row locks, preventing deadlock hazards completely.`;

const compareCrudCode = `Traditional CRUD:
  UPDATE orders SET status='shipped' WHERE id=12345;
  → Previous state LOST. Audit trail requires separate manual logs.

Event Sourcing:
  APPEND {OrderCancelled, reason: "customer_request", cancelled_by: "user-789"}
  → Complete immutable history preserved. Every state transition recorded.`;

const rebuildSnapshotCode = `1. Load latest snapshot (version 9,900, state = {...})
2. Replay only events 9,901 to 10,000 (100 events instead of 10,000)
3. Reconstruct current state in milliseconds.

Snapshot Trigger Strategies:
- Every N events (e.g., every 100).
- When event size or quantity exceeds specified threshold.
- On-demand when aggregate experiences high read traffic.`;

const readProjectionsCode = `Event Stream → Projection Builder → Read-Optimized Database

Projection 1: Order Details (PostgreSQL Read Model)
  OrderCreated    → INSERT INTO orders (id, items, total, status='created')
  PaymentReceived → UPDATE orders SET status='paid', payment_method=...
  OrderShipped    → UPDATE orders SET status='shipped', tracking=...

Projection 2: Daily Revenue Dashboard (ClickHouse OLAP)
  PaymentReceived → INSERT INTO revenue (date, amount, currency)

Projection 3: Real-Time Counter (Redis cache)
  OrderCreated    → INCR user:{user_id}:order_count`;

const writeApiCode = `POST /api/v1/orders
{
  "items": [{"product_id": "prod-91", "qty": 2}],
  "customer_id": "cust-8821"
}
→ Response: 201 Created (Generates: OrderCreated event)

POST /api/v1/orders/{order_id}/ship
{
  "tracking_number": "UPS981242"
}
→ Response: 202 Accepted (Generates: OrderShipped event if state allows)`;

const readApiCode = `GET /api/v1/orders/{order_id}
→ Returns current state from denormalized PostgreSQL projection

GET /api/v1/orders/{order_id}/history
→ Returns all raw historical events for this aggregate from Event Store

GET /api/v1/orders/{order_id}/state-at?timestamp=2026-01-15T00:00:00Z
→ Replays events up to designated timestamp, returning temporal state`;

const postgresEventStoreSchema = `-- Primary event store schema
CREATE TABLE events (
    global_position  BIGSERIAL,           -- global sequential order
    stream_id        VARCHAR(256) NOT NULL, -- e.g., "order-12345"
    stream_version   INT NOT NULL,         -- per-stream sequence number
    event_type       VARCHAR(128) NOT NULL, -- e.g., "OrderCreated"
    data             JSONB NOT NULL,       -- immutable event payload
    metadata         JSONB,                -- correlation_id, causation_id, actor
    created_at       TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (stream_id, stream_version),
    UNIQUE (global_position)
);
CREATE INDEX idx_events_stream ON events(stream_id);

-- Snapshot cache table
CREATE TABLE snapshots (
    stream_id        VARCHAR(256) PRIMARY KEY,
    stream_version   INT NOT NULL,
    state            JSONB NOT NULL,
    created_at       TIMESTAMP NOT NULL DEFAULT NOW()
);`;

const kafkaTopicDesign = `Topic: domain-events
- Partition Key: stream_id (Guarantees strict per-aggregate message ordering)
- Payload: { stream_id, event_type, data, metadata, version, timestamp }
- Config: cleanup.policy=delete, retention.ms=-1 (Retain full event history indefinitely; do NOT compact, which would drop superseded events per stream_id key)`;

const upcastCode = `V1 Schema: OrderCreated { items: [...], total: 100 }
V2 Schema: OrderCreated { items: [...], subtotal: 100, tax: 8, total: 108 }

Upcaster Transformation (V1 → V2 on-the-fly read path):
if event.version == 1:
    event.data.subtotal = event.data.total
    event.data.tax = 0
    event.version = 2
return event;`;



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "34-event-sourcing-system",
    category: "infrastructure",
  difficulty: "medium",
  companies: ["Stripe","Square","Uber","Netflix"],
  relatedConcepts: ["19-event-sourcing-and-cqrs","23-wal-and-data-durability","11-distributed-transactions-2pc-vs-saga","07-cap-theorem-and-consistency-models"],
  seniorDepth: {
  "slug": "34-event-sourcing-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Event log as source of truth — append-only streams, per-aggregate ordering, CAS on stream version. Contrast with CRUD and why audit/replay matter.",
    "arch50": "Add CQRS projections, snapshot every N events, saga choreography vs orchestration, and schema upcasting.",
    "arch75": "Staff: projection rebuild at 5B events/day, global_position vs stream_version, Kafka as log vs EventStoreDB, temporal queries."
  },
  "preamble": {
    "prompt": "Design an event sourcing system where application state is derived from an immutable append-only event log. Support CQRS read models, snapshots, sagas, and temporal 'as-of' queries.",
    "clarifyingQuestions": [
      {
        "question": "Write volume — events/sec and aggregates count?",
        "why": "5B events/day (58K avg, 200K peak) drives Kafka partition count and snapshot frequency."
      },
      {
        "question": "How many read models (projections) from one event stream?",
        "why": "CQRS fan-out: each projection is independent consumer — affects replay and lag SLOs."
      },
      {
        "question": "Strong ordering — per aggregate or global?",
        "why": "Per-stream ordering is natural; global ordering needs global_position column or single partition."
      },
      {
        "question": "Snapshot interval and max events before replay is too slow?",
        "why": "10K events × 500M aggregates without snapshots = unusable read path."
      }
    ],
    "inScope": [
      "Event log as source of truth",
      "CQRS pattern",
      "Projections/materialized views",
      "Snapshot optimization",
      "Saga pattern for distributed transactions",
      "Temporal queries"
    ],
    "outOfScope": [
      "Full analytics warehouse modeling (dbt/Star schema)",
      "Exactly-once end-to-end across all downstream consumers",
      "Building Kafka from scratch"
    ],
    "assumptions": [
      "5B events/day, 500M aggregates, ~50 events per aggregate lifetime",
      "Per-aggregate strict ordering; cross-aggregate ordering not required",
      "Read models tolerate 1–5 sec projection lag",
      "Kafka or PostgreSQL event store acceptable; EventStoreDB for specialized cases"
    ]
  },
  "probes": [
    {
      "question": "Why is the event log the source of truth instead of CRUD tables?",
      "answer": "CRUD UPDATE loses history — you only see current state. Event sourcing APPENDs OrderCreated, PaymentReceived, OrderShipped — complete audit trail, temporal replay, and multiple read models from one write stream. Enables debugging ('what was state at 3pm?'), regulatory audit, and rebuilding projections after bugs. Trade-off: read path needs projection or replay; write path is append-only (no row locks, no lost updates via CAS on stream version).",
      "level": "senior"
    },
    {
      "question": "How does CQRS separate writes from reads?",
      "answer": "Command side: validate business rules, append event to stream (order-12345 v4), return ACK. Query side: read from denormalized projection (PostgreSQL orders table, Redis counters, ClickHouse revenue). Projection builder consumes event stream async: OrderCreated → INSERT, PaymentReceived → UPDATE status='paid'. Multiple projections from same stream — each consumer group independent offset. Reads never hit event store directly in production (too slow for hot paths).",
      "level": "senior"
    },
    {
      "question": "How do projections stay consistent and recover from failure?",
      "answer": "At-least-once delivery from Kafka → projection worker tracks offset/checkpoint. On crash: replay from last checkpoint. Idempotent projection handlers: UPSERT by aggregate_id, or check event_id dedup table. Lag metric: projection_offset_lag per consumer group. Rebuild: deploy new projection version, consume from offset=0 on new topic/group, swap read alias when caught up (blue-green). Never mutate projection without corresponding event.",
      "level": "senior"
    },
    {
      "question": "When and how do snapshots optimize replay?",
      "answer": "Replay 10K events per aggregate on every read is O(n) — unacceptable. Snapshot every 100 events (or on high-read aggregates): persist serialized state + stream_version at checkpoint. Read path: load snapshot at v9900, replay events 9901–10000 only. Trigger: every N events, time-based, or on-demand for hot aggregates. Snapshot store: S3 or PostgreSQL snapshots table. Staff: snapshot + event replay must be deterministic — same events → same state.",
      "level": "staff"
    },
    {
      "question": "How do sagas work across multiple aggregates?",
      "answer": "Saga = multi-step workflow with compensating events. Choreography: each service listens and emits — OrderService emits OrderCreated → PaymentService emits PaymentFailed → OrderService emits OrderCancelled. Orchestration: central saga manager issues commands. On failure: compensating events (ReleaseInventory, VoidPayment) — never DELETE, always append. Persist saga state in event stream saga:{id}. Temporal/Camunda for complex flows; hand-rolled for 3–4 step sagas.",
      "level": "staff"
    },
    {
      "question": "What breaks first at 10× event volume?",
      "answer": "Projection consumer lag — hot aggregates (viral order) or skewed partition keys leave one consumer processing 10× events. Checkpoint duration exceeds interval. Fix: partition by aggregate_id hash, scale consumer groups, snapshot hot aggregates, separate fast projections (Redis counter) from slow ones (ClickHouse). Storage: 2.5 TB/day raw — tier to S3, compact old segments.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — PostgreSQL event store + one projection",
      "description": "events table with stream_id + stream_version + global_position. CAS on write. Single PostgreSQL read model. Snapshots every 100 events. Works to ~10K events/sec.",
      "components": [
        "PostgreSQL event store",
        "CAS stream version",
        "Single projection",
        "Periodic snapshots"
      ],
      "trigger": "Write throughput exceeds single PostgreSQL primary; need Kafka"
    },
    {
      "phase": "Phase 2 — Kafka log + multiple projections",
      "description": "Events published to Kafka after DB commit (outbox). Consumer groups for orders projection, analytics, audit. Schema registry for event evolution. Saga orchestrator for payment flows.",
      "components": [
        "Kafka event bus",
        "Outbox pattern",
        "Multiple projections",
        "Schema registry",
        "Saga orchestrator"
      ],
      "trigger": "Projection rebuild takes hours; need faster replay infrastructure"
    },
    {
      "phase": "Phase 3 — Hyperscale (5B events/day)",
      "description": "Kafka tiered storage + compaction for changelog aggregates. Snapshot service on S3. Temporal queries via event replay to timestamp. Global position for audit ordering. ClickHouse for analytics projections.",
      "components": [
        "Kafka tiered storage",
        "S3 snapshots",
        "Temporal queries",
        "ClickHouse analytics",
        "Blue-green projection rebuild"
      ],
      "trigger": "900 TB/year storage cost; compliance requires point-in-time state queries"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Event append p99",
        "target": "< 20ms",
        "rationale": "Write path blocks user command until event durably stored"
      },
      {
        "metric": "Projection lag p99",
        "target": "< 5 sec",
        "rationale": "Read models slightly stale; acceptable for most UIs"
      },
      {
        "metric": "Event durability",
        "target": "11 nines (RF=3, acks=all)",
        "rationale": "Events are the only source of truth — loss is catastrophic"
      },
      {
        "metric": "Snapshot replay time",
        "target": "< 50ms for hot aggregate",
        "rationale": "Order detail page must not replay 10K events synchronously"
      }
    ],
    "incidents": [
      {
        "scenario": "Buggy projection corrupts read model",
        "detection": "Read/write mismatch; customer reports wrong order status",
        "mitigation": "Stop projection consumer; fix handler; replay from offset 0 on new consumer group; swap read alias"
      },
      {
        "scenario": "Event schema break — old consumers fail",
        "detection": "Deserialization errors spike; consumer lag grows",
        "mitigation": "Schema registry BACKWARD compatibility; upcast old events in consumer; never delete fields"
      },
      {
        "scenario": "Kafka partition hot spot",
        "detection": "Single partition consumer lag 100× others",
        "mitigation": "Repartition with better key; split aggregate types to separate topics"
      }
    ],
    "costDrivers": [
      "Event storage: 2.5 TB/day × retention policy",
      "Projection compute: N consumer groups × replay bandwidth",
      "Snapshot storage: 500M aggregates × periodic snapshots"
    ],
    "multiRegion": "Event log replicated cross-region (Kafka MirrorMaker) for DR. Projections region-local. Active-active writes need conflict resolution — prefer single write region with global audit log replication."
  }
} as any,
  title: "Design an Event Sourcing System",
  order: 34,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Frame the write model first: state changes are append-only events, not in-place updates. You&apos;ll want event append, replay to rebuild aggregates, projections for reads, and snapshots to cap replay cost — confirm temporal queries and schema evolution scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask what happens when a projection bug ships — replay from the log is the whole point.</p>
          </div>
        <ul>
          <li><strong>Append events</strong>: Persist all application state changes as an immutable, ordered stream of events rather than direct updates.</li>
          <li><strong>Rebuild state</strong>: Reconstruct the current state of any domain aggregate at runtime by replaying its complete sequence of events.</li>
          <li><strong>Event replay</strong>: Replay events dynamically to repair corrupt projections, bootstrap new read-optimized views, or fix application bugs.</li>
          <li><strong>Materialized snapshots</strong>: Periodically cache aggregate states to optimize read paths and avoid replaying millions of events.</li>
          <li><strong>Dynamic projections</strong>: Build and update multiple independent, read-optimized projection stores from the single unified write stream.</li>
          <li><strong>Temporal queries</strong>: Enable seamless time-travel capability to query the exact state of any aggregate at any past timestamp.</li>
          <li><strong>Schema evolution</strong>: Support robust schema versioning strategies to upcast historical event structures smoothly.</li>
          <li><strong>Pub/Sub streaming</strong>: Allow downstream microservices to subscribe to aggregate streams reactively.</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Immutability and per-aggregate ordering are non-negotiable. Your interviewer will ask how reads stay fast when writes are an ever-growing log — that&apos;s your cue for projections and snapshots.</p>
        <ul>
          <li><strong>Durability</strong>: Events are the immutable source of truth and must guarantee 11 nines of durability (zero data loss).</li>
          <li><strong>Immutability</strong>: Enforce append-only storage. Events must be structurally protected from updates, deletion, or tampering.</li>
          <li><strong>Strict Ordering</strong>: Events matching a specific aggregate stream must be ordered sequentially without gaps.</li>
          <li><strong>High Write Throughput</strong>: Design for 100K+ event writes per second.</li>
          <li><strong>Low Read Latency</strong>: Serve read models and denormalized projections in &lt; 10 ms.</li>
          <li><strong>Horizontal Scalability</strong>: Scale to billions of global events across hundreds of millions of distinct aggregate entities.</li>
          <li><strong>Backward Compatibility</strong>: Ensure older versions of serialized events can be deserialized safely by newer software layers.</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>Event volume grows forever — size the append log and projection fan-out before picking storage. Replay bandwidth for new projections can dwarf write throughput.</p>
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="text" code={`I/O and Bandwidth Derivations:
1. Daily Telemetry/Data Ingestion:
   - 5 Billion events/day × 500 bytes/event = 2.5 TB per day.
2. Peak Write Throughput:
   - 200,000 events/sec peak × 500 bytes = 100 MB/s network ingestion rate.
3. Decadal Aggregate Storage Footprint:
   - 2.5 TB/day × 365 days = ~912 TB/year.
   - Fits comfortably in distributed object store repositories or sharded DB storage blocks.`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            We separate the command side (append events to the log) from the query side (materialized projections).
            The write path validates commands against current aggregate state, appends immutable events to the <strong>Event Store</strong> (PostgreSQL),
            and CDC via Debezium forwards events to <strong>Kafka</strong> for projection engines that maintain eventual consistency in read databases.
            Snapshots cap replay time for long-lived aggregates — without them, every read replays thousands of events.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: CQRS is not optional here — the log is write-optimized; reads come from projections you can rebuild.</p>
          </div>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Start at the event store — it&apos;s the source of truth. Then cover how projections catch up and when snapshots break the replay chain.</p>
          <section>
            <p>The event store is append-only and ordered per aggregate — get this right before discussing CQRS projections.</p>
            <h3>1. Event Store: Aggregate Streams & CAS Locking ⭐</h3>
            <p>
              Each domain entity is modeled as an independent stream of sequential events. The database enforces <strong>Optimistic Concurrency Control</strong> 
              using an expected revision version check, preventing parallel writers from overwriting concurrent state shifts.
            </p>
            <CodeBlock language="text" code={eventStreamStreamCode} />
            <p><strong>Compare-And-Swap (CAS) Concurrency Protocol:</strong></p>
            <CodeBlock language="text" code={compareCasCode} />
            <p><strong>Event Sourcing vs Traditional CRUD:</strong></p>
            <CodeBlock language="text" code={compareCrudCode} />
          </section>

          <section>
            <h3>2. Snapshots: Performance Optimization ⭐</h3>
            <p>
              If an aggregate accumulates thousands of changes, replaying them from version 1 on every command is extremely slow. 
              The system periodically snapshots the materialized aggregate state:
            </p>
            <CodeBlock language="text" code={rebuildSnapshotCode} />
          </section>

          <section>
            <h3>3. Projections: CQRS Denormalized Read Models</h3>
            <p>
              Command Query Responsibility Segregation (CQRS) decouples writing from reading. The Write store is optimized exclusively 
              for fast, sequential appends. Read models are generated asynchronously by projection builders consuming from the Kafka bus:
            </p>
            <CodeBlock language="text" code={readProjectionsCode} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>Command APIs append events; query APIs hit projections. Show both paths to demonstrate you understand CQRS separation.</p>
          <section>
            <h3>1. Command Execution (Write Path)</h3>
            <CodeBlock language="http" code={writeApiCode} />
          </section>

          <section>
            <h3>2. Event Queries (Read Path)</h3>
            <CodeBlock language="http" code={readApiCode} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL Event Store & Snapshot Tables</h3>
            <CodeBlock language="sql" code={postgresEventStoreSchema} />
          </section>

          <section>
            <h3>Kafka Event Bus Topic Topology</h3>
            <CodeBlock language="text" code={kafkaTopicDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { "Concern": "Event Data Loss", "Solution": "Synchronous PostgreSQL primary-standby replication. Kafka partition replica factor = 3." },
              { "Concern": "Projection Builder Failure", "Solution": "Each builder persists its last successfully processed Kafka partition offset. Resumes seamlessly." },
              { "Concern": "Projection DB Corruption", "Solution": "Wipe the local read model completely and replay all raw events from the Event Store WAL." },
              { "Concern": "Event Schema Drift", "Solution": "Implement dynamic Upcaster layers to translate legacy event formats into new structures during read time." }
            ]}
          />

          <section>
            <h3>1. Resolving the Dual-Write delivery gap ⭐</h3>
            <p>
              Writing to the Event Store and publishing to Kafka must be highly atomic. If the DB write succeeds but Kafka 
              fails, projections become permanently broken.
            </p>
            <ul>
              <li><strong>Outbox Pattern</strong>: Write both the event and an outbox record in a single database transaction. 
              A separate background runner polls and safely publishes to Kafka with at-least-once guarantees.</li>
              <li><strong>Change Data Capture (CDC)</strong>: Utilize Debezium to tail the PostgreSQL Write-Ahead Log (WAL). 
              Any insert on the <code>events</code> table instantly generates a Kafka stream record, ensuring zero overhead.</li>
            </ul>
          </section>

          <section>
            <h3>2. Mitigation of Projection Eventual Consistency Lag</h3>
            <p>
              Because read models update asynchronously, a user might write an event but see old data when navigating to their page immediately.
            </p>
            <ol>
              <li><strong>Read-Your-Own-Writes</strong>: Return the calculated mutation directly from the command handler to update the client's local store.</li>
              <li><strong>Version-Assertion Queries</strong>: The write API returns the new stream version number. Read gateways poll until the projection version matches or exceeds it.</li>
            </ol>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>1. Dynamic Schema Evolution with Upcasters ⭐</h3>
            <p>
              Over years of development, event payloads inevitably shift (fields are added, deprecated, or restructured). 
              Since events are completely immutable, they cannot be updated directly in storage.
            </p>
            <CodeBlock language="python" code={upcastCode} />
          </section>

          <section>
            <h3>2. When NOT to Adopt Event Sourcing</h3>
            <p>
              Event sourcing introduces substantial complexity (handling eventual consistency, creating projections, maintaining schemas). 
              Do not use it if: the system is simple CRUD without historical needs, schemas change too rapidly to manage upcasters, 
              or absolute synchronous read consistency is a firm bottleneck.
            </p>
          </section>

          <section>
            <h3>Saga Choreography vs Orchestration</h3>
            <p>
              <strong>Choreography</strong>: services react to each other&apos;s events (OrderCreated → PaymentCharged →
              InventoryReserved). Simple for 2–3 steps; hard to debug when flows branch. <strong>Orchestration</strong>:
              a saga manager issues commands and tracks state in <code>saga:{'{id}'}</code> — better for compensations
              across 5+ steps. Both append compensating events (VoidPayment, ReleaseInventory); never delete history.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Contrast CRUD overwrites with append-only events and when audit/replay justify the complexity (5 min)</li>
                <li>Draw CQRS split: event store for writes, projection builders for denormalized reads (6 min)</li>
                <li>Explain optimistic concurrency with expected stream version on every append (5 min)</li>
                <li>Cover snapshots to cap replay cost and Kafka as the durable event backbone (5 min)</li>
                <li>Staff only: schema evolution, temporal queries, and projection rebuild after bugs (4 min)</li>
              </ul>
            </li>
              <li>Start by contrasting CRUD (state overwritten) with append-only events (full audit trail) — justify when history and replay matter.</li>
              <li>Draw the CQRS split: PostgreSQL event store for writes, Kafka-driven projection builders for denormalized read models.</li>
              <li>Explain optimistic concurrency with expected stream version — reject conflicting writes instead of row locking.</li>
              <li>Introduce snapshots for long-lived aggregates so command handlers replay only recent events, not thousands.</li>
              <li>Solve the dual-write problem with Outbox pattern or Debezium CDC — never publish to Kafka outside the DB transaction.</li>
              <li>Mention upcasters for schema evolution since stored events are immutable and cannot be rewritten in place.</li>
              <li>Quantify write load: 5B events/day × 500 bytes ≈ 2.5 TB/day — partition streams by aggregate ID for horizontal scale.</li>
              <li>Common pitfall: serving UI reads by replaying the event store on every request — projections exist precisely to avoid this.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Event sourcing vs CRUD, snapshot frequency, and projection rebuild cost are the classic closing debates.</p>
          <section>
            <h3>1. Event Store Storage Selection</h3>
            <ContentTable
              headers={dbComparisonHeaders}
              rows={dbComparisonRows}
            />
            <p>
              <strong>Recommendation</strong>: Use PostgreSQL for write rates &lt; 100K events/second (extremely simple, reliable SQL). 
              Adopt EventStoreDB for specialized native event sourcing, and leverage Kafka primarily as a message delivery bus 
              rather than a transactional source of truth, due to Kafka's lack of key-level optimistic concurrency controls.
            </p>
          </section>

          <section>
            <h3>2. Snapshot Consistency Verification</h3>
            <p>
              If a snapshot is created containing a logic bug, all subsequent states reconstructed from it will be corrupted. 
              Mitigate this by executing continuous offline verification: run background tasks that periodically replay raw historical 
              events from scratch and compare the calculated outcome with current snapshot structures. Discard and rebuild snapshots 
              if any discrepancies are found.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
