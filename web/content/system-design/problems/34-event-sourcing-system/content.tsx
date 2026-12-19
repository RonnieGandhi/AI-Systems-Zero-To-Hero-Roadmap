import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, FormulaList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Events / day", calculation: "Given (typical workload assumption)", value: "5 Billion" },
  { metric: "Events / sec", calculation: "From Events / day ÷ 86,400 (+ peak factor in value)", value: "~58K avg (peak 200K)" },
  { metric: "Avg event size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Write throughput", calculation: "Derived", value: "29 MB/s avg, 100 MB/s peak" },
  { metric: "Storage / day", calculation: "Derived from upstream throughput x size", value: "2.5 TB" },
  { metric: "Storage / year", calculation: "Daily storage x 365", value: "~900 TB" },
  { metric: "Aggregates (entities)", calculation: "Derived", value: "500 Million" },
  { metric: "Avg events per aggregate", calculation: "Given (typical workload assumption)", value: "50" },
];

const dbComparisonHeaders = ["Feature", "PostgreSQL", "EventStoreDB", "Kafka"];
const dbComparisonRows = [
  { "Feature": "Optimistic Concurrency", "PostgreSQL": "Supported via UNIQUE (stream_id, stream_version) constraints", "EventStoreDB": "Supported via native revision version checks", "Kafka": "Not supported (lacks partition-key version checks)" },
  { "Feature": "Stream Subscriptions", "PostgreSQL": "Polling or LISTEN/NOTIFY notification, with polling required for durable catch-up", "EventStoreDB": "Supported via native catch-up client subscriptions", "Kafka": "Supported via consumer group offsets" },
  { "Feature": "Ordering Guarantee", "PostgreSQL": "Per-stream ordering plus a monotonic global position within one logical store", "EventStoreDB": "Per-stream ordering plus global position", "Kafka": "Strictly partition-level ordering" },
  { "Feature": "Query Flexibility", "PostgreSQL": "Full relational SQL queries and indexes", "EventStoreDB": "Limited secondary indexing", "Kafka": "Offset-based sequential scans only" },
  { "Feature": "Scalability & Ingestion", "PostgreSQL": "Requires manual active sharding", "EventStoreDB": "Clustered replicas", "Kafka": "High throughput across partitioned streams" },
  { "Feature": "Operational Maturity", "PostgreSQL": "Extremely mature", "EventStoreDB": "Specialized niche storage engine", "Kafka": "Extremely mature" },
];

const eventStreamStreamCode = `[
  {
    "event_id": "evt-001",
    "aggregate_type": "order",
    "stream_id": "order-12345",
    "schema_version": 1,
    "stream_version": 1,
    "event_type": "OrderCreated",
    "data": { "customer_id": "cust-8821", "items": [{ "product_id": "prod_1", "qty": 2 }], "total": 100 },
    "timestamp": "2026-03-15T10:00:00Z"
  },
  {
    "event_id": "evt-002",
    "aggregate_type": "order",
    "stream_id": "order-12345",
    "schema_version": 1,
    "stream_version": 2,
    "event_type": "PaymentReceived",
    "data": { "amount": 100, "currency": "USD", "method": "card" },
    "timestamp": "2026-03-15T10:02:15Z"
  },
  {
    "event_id": "evt-003",
    "aggregate_type": "order",
    "stream_id": "order-12345",
    "schema_version": 1,
    "stream_version": 3,
    "event_type": "InventoryAllocated",
    "data": { "warehouse_id": "wh-east-1" },
    "timestamp": "2026-03-15T10:04:00Z"
  },
  {
    "event_id": "evt-004",
    "aggregate_type": "order",
    "stream_id": "order-12345",
    "schema_version": 1,
    "stream_version": 4,
    "event_type": "OrderShipped",
    "data": { "tracking_number": "UPS123" },
    "timestamp": "2026-03-15T14:30:00Z"
  }
]`

const compareCrudCode = `-- Traditional CRUD (Destructive In-Place Mutation):
UPDATE orders SET status = 'shipped' WHERE id = 12345;
-- Previous state is overwritten and lost. Auditability requires separate manual logging.

-- Event Sourcing (Append-Only State Transition):
INSERT INTO events (stream_id, stream_version, event_type, data)
VALUES (
    'order-12345',
    5,
    'OrderCancelled',
    '{"reason": "customer_request", "cancelled_by": "user-789"}'::jsonb
);
-- Complete immutable lineage is preserved. Every state transition is intrinsically auditable.`;

const orderProjectionCode = `-- OrderCreated
INSERT INTO orders (id, items, total, status)
VALUES (event.stream_id, event.data.items, event.data.total, 'created');

-- PaymentReceived
UPDATE orders SET status = 'paid', payment_method = event.data.method
WHERE id = event.stream_id;

-- OrderShipped
UPDATE orders SET status = 'shipped', tracking = event.data.tracking
WHERE id = event.stream_id;`;

const revenueProjectionCode = `-- PaymentReceived
INSERT INTO daily_revenue (event_date, amount, currency)
VALUES (event.metadata.timestamp::date, event.data.amount, event.data.currency);`;

const eventSourcingApiInterface = `// Domain models and client contracts for event sourced aggregates, commands, and temporal queries

export type EventId = string;
export type StreamId = string;
export type AggregateType = "order" | "account" | "inventory" | "user";

export interface EventEnvelope<T = Record<string, unknown>> {
  eventId: EventId;
  aggregateType: AggregateType;
  globalPosition: number;
  streamId: StreamId;
  streamVersion: number;
  schemaVersion: number;
  eventType: string;
  data: T;
  metadata: {
    correlationId: string;
    causationId?: string;
    actorId: string;
    commandId?: string;
    timestamp: string;
  };
}

export interface AppendEventsRequest {
  streamId: StreamId;
  expectedVersion: number;
  commandId: string;
  payloadHash: string;
  events: Array<{
    eventType: string;
    data: Record<string, unknown>;
  }>;
}

export interface AppendEventsResponse {
  streamId: StreamId;
  currentVersion: number;
  appendedCount: number;
}

export interface AggregateSnapshot<T = Record<string, unknown>> {
  streamId: StreamId;
  streamVersion: number;
  state: T;
  createdAt: string;
}

export interface TemporalState<T = Record<string, unknown>> {
  streamId: StreamId;
  asOf: string;
  streamVersion: number;
  state: T;
}

export interface EventStoreClient {
  appendEvents(request: AppendEventsRequest): Promise<AppendEventsResponse>;
  readStreamEvents(streamId: StreamId, fromVersion?: number, toVersion?: number): Promise<EventEnvelope[]>;
  readStreamStateAt<T = Record<string, unknown>>(streamId: StreamId, timestamp: string): Promise<TemporalState<T>>;
  getLatestSnapshot<T = Record<string, unknown>>(streamId: StreamId): Promise<AggregateSnapshot<T> | null>;
}`;

const writeApiCode = `POST /api/v1/orders HTTP/1.1
Host: api.eventsourcing.example.com
Authorization: Bearer <token>
Idempotency-Key: cmd-7f3a9c1e
Content-Type: application/json

{
  "items": [{ "product_id": "prod-91", "qty": 2 }],
  "customer_id": "cust-8821"
}

HTTP/1.1 201 Created
Content-Type: application/json

{
  "stream_id": "order-12345",
  "stream_version": 1,
  "event_type": "OrderCreated",
  "status": "created"
}

POST /api/v1/orders/order-12345/ship HTTP/1.1
Host: api.eventsourcing.example.com
Authorization: Bearer <token>
Idempotency-Key: cmd-ship-7f3a9c1e
If-Match-Version: 3
Content-Type: application/json

{
  "tracking_number": "UPS981242"
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "stream_id": "order-12345",
  "stream_version": 4,
  "event_type": "OrderShipped",
  "status": "shipped"
}`;

const readApiCode = `GET /api/v1/orders/order-12345 HTTP/1.1
Host: api.eventsourcing.example.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "order_id": "order-12345",
  "version": 4,
  "status": "shipped",
  "items": [{ "product_id": "prod-91", "qty": 2 }],
  "tracking_number": "UPS981242",
  "last_updated": "2026-03-15T14:30:00Z"
}

GET /api/v1/orders/order-12345/history HTTP/1.1
Host: api.eventsourcing.example.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

[
  { "version": 1, "type": "OrderCreated", "data": { "customer_id": "cust-8821", "items": [{ "product_id": "prod-91", "qty": 2 }], "total": 100 } },
  { "version": 2, "type": "PaymentReceived", "data": { "amount": 100, "currency": "USD", "method": "card" } },
  { "version": 3, "type": "InventoryAllocated", "data": { "warehouse_id": "wh-east-1" } },
  { "version": 4, "type": "OrderShipped", "data": { "tracking_number": "UPS981242" } }
]

GET /api/v1/orders/order-12345/state-at?timestamp=2026-03-15T10:03:00Z HTTP/1.1
Host: api.eventsourcing.example.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "order_id": "order-12345",
  "as_of": "2026-03-15T10:03:00Z",
  "reconstructed_version": 2,
  "state": {
    "status": "paid",
    "total": 100
  }
}`;

const postgresEventStoreSchema = `-- Primary event store schema
CREATE TABLE events (
    global_position  BIGSERIAL,             -- Monotonic allocation position within this logical event store, though gaps can occur on rollback and it does not guarantee cross-stream causality
    event_id         UUID NOT NULL,         -- Stable event identity for deduplication and tracing
    aggregate_type   VARCHAR(64) NOT NULL,  -- Aggregate type used by consumers and tooling
    stream_id        VARCHAR(256) NOT NULL, -- Unique aggregate identifier (for example, "order-12345")
    stream_version   INT NOT NULL,          -- Per-aggregate sequence revision number
    schema_version   INT NOT NULL DEFAULT 1, -- Payload schema version, independent of stream ordering
    event_type       VARCHAR(128) NOT NULL, -- Domain event name (for example, "OrderCreated")
    data             JSONB NOT NULL,        -- Immutable event payload data
    metadata         JSONB,                 -- Correlation, causation, and actor tracing metadata
    created_at       TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (stream_id, stream_version),
    UNIQUE (event_id),
    UNIQUE (global_position)
);
-- Command idempotency table prevents a retried client command from appending duplicate events.
CREATE TABLE processed_commands (
    actor_id         VARCHAR(256) NOT NULL,
    command_id       VARCHAR(256) NOT NULL,
    stream_id        VARCHAR(256) NOT NULL,
    payload_hash     VARCHAR(128) NOT NULL,
    result_version   INT NOT NULL,
    created_at       TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (actor_id, command_id)
);
-- Reusing a command_id with a different payload_hash is rejected as an idempotency conflict.

-- Snapshot cache table
CREATE TABLE snapshots (
    stream_id        VARCHAR(256) PRIMARY KEY,
    stream_version   INT NOT NULL,
    state            JSONB NOT NULL,
    created_at       TIMESTAMP NOT NULL DEFAULT NOW()
);`

const kafkaTopicDesign = `topic: domain-events
partitioning:
  partition_key: stream_id
  guarantee: "Strict total ordering within each individual aggregate stream"
schema:
  envelope:
    event_id: uuid
    aggregate_type: string
    global_position: integer
    stream_id: string
    stream_version: integer
    schema_version: integer
    event_type: string
    payload: object
    metadata:
      correlation_id: string
      causation_id: string
      actor: string
      command_id: string
    created_at: timestamp
configuration:
  cleanup_policy: delete
  retention_ms: -1
  retention_strategy: "Retain complete immutable event history indefinitely without log compaction"
  replication_factor: 3
  min_insync_replicas: 2`;

const upcastCode = `// Dynamic event upcasting layer applied during read time deserialization
// schemaVersion describes payload shape, while streamVersion represents the aggregate revision
interface StoredEventV1 {
  schemaVersion: 1;
  type: "OrderCreated";
  data: { items: Array<{ productId: string; qty: number }>; total: number };
}

interface StoredEventV2 {
  schemaVersion: 2;
  type: "OrderCreated";
  data: { items: Array<{ productId: string; qty: number }>; subtotal: number; tax: number; total: number };
}

export function upcastOrderCreated(event: StoredEventV1): StoredEventV2 {
  return {
    ...event,
    schemaVersion: 2,
    data: {
      items: event.data.items,
      subtotal: event.data.total,
      tax: 0,
      total: event.data.total,
    },
  };
}`;

export const content: ProblemContent = {
  slug: "34-event-sourcing-system",
  quickCard: {
    kind: "hld",
    archetype: "An append-only event log is the source of truth. Per-stream version checks guard writes, while async projections and snapshots keep reads and replays fast.",
    decisions: [
      { choice: "Primary key on stream ID and stream version", why: "A stale expected version hits the unique constraint. The client reloads and retries, so no long held locks are needed." },
      { choice: "Kafka as the delivery bus, not the event store", why: "Kafka has no per-stream optimistic concurrency check, so it only distributes events already committed in PostgreSQL." },
      { choice: "Snapshot every 100 events", why: "Load the version 9,900 snapshot and replay 9,901 to 10,000 instead of 10,000 events, hydrating in under 5 milliseconds." },
      { choice: "One consumer group per CQRS projection", why: "Each read model in PostgreSQL, ClickHouse or Redis tracks its own offset and can be rebuilt without touching the others." },
      { choice: "`processed_commands` keyed by actor and command ID", why: "A retried command returns the original result. Reusing an ID with a different `payload_hash` is rejected." },
    ],
    numbers: [
      { label: "events per day", value: "5 Billion" },
      { label: "peak events per second", value: "200K" },
      { label: "raw storage per day", value: "2.5 TB" },
      { label: "event append p99 target", value: "< 20ms" },
    ],
    failures: [
      { what: "A projection bug corrupts a read model", fix: "Halt the consumer, ship the fixed handler, replay from offset zero on a new consumer group, then swap the alias atomically." },
      { what: "A commit succeeds but the Kafka publish is lost", fix: "Write an outbox row in the same transaction and relay it, or stream the WAL to Kafka with Debezium CDC." },
      { what: "A hot partition builds severe consumer lag", fix: "Improve aggregate key hashing and keep each stream on one partition. Use aggregate decomposition or backpressure for a hot aggregate." },
    ],
    followUps: [
      "A user reads their order right after writing and the projection is stale. What do you do?",
      "How do you answer what an order looked like at 10:03 yesterday?",
      "How do payment, inventory and order streams finish one workflow without a distributed lock?",
    ],
  },
  category: "infrastructure",
  difficulty: "medium",
  companies: ["Stripe", "Square", "Uber", "Netflix"],
  relatedConcepts: [
    "19-event-sourcing-and-cqrs",
    "23-wal-and-data-durability",
    "11-distributed-transactions-2pc-vs-saga",
    "07-cap-theorem-and-consistency-models",
  ],
  seniorDepth: {
    slug: "34-event-sourcing-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Event log as the single source of truth using append only event streams, per aggregate strict ordering, and compare-and-swap checks on stream versions. Contrast this model with destructive CRUD mutations and explain why full auditability and state replay justify the architecture.",
      arch50: "Incorporate CQRS materialized projections, snapshot checkpoints every N events to bound replay overhead, saga coordination patterns across distributed services, and dynamic schema upcasting for immutable events.",
      arch75: "Staff level: large scale projection rebuild strategies at 5B events per day, distinguishing global positions from per-stream sequence versions, evaluating Kafka as a durable log vs EventStoreDB, and implementing point in time temporal queries.",
    },
    preamble: {
      prompt: "Design an event sourcing system where application state is derived from an immutable append only event log. Support CQRS read models, snapshots, sagas, and temporal as-of queries.",
      clarifyingQuestions: [
        {
          question: "Write volume: expected events per second and total aggregate count?",
          why: "Operating at 5B events per day with ~58K average and 200K peak QPS dictates Kafka partition sizing, database sharding, and snapshot frequencies.",
        },
        {
          question: "How many distinct read models and projections must be derived from one event stream?",
          why: "CQRS fan-out requires each projection to run as an independent consumer group, which directly influences replay throughput and replication lag SLOs.",
        },
        {
          question: "What ordering guarantees are required: per aggregate or global total ordering?",
          why: "Per-aggregate stream ordering is naturally maintained by partitioning on stream ID, whereas global total ordering requires a sequential global position sequence or a centralized sequencer.",
        },
        {
          question: "What is the target snapshot interval, and what is the maximum acceptable replay duration?",
          why: "Replaying 10K events across 500M aggregates without intermediate snapshots makes synchronous read operations unacceptably slow.",
        },
      ],
      inScope: [
        "Event log as the authoritative immutable source of truth",
        "Command Query Responsibility Segregation (CQRS) architecture",
        "Materialized read projections and real-time view generation",
        "Snapshot checkpoint optimization for low latency state hydration",
        "Saga coordination pattern for distributed multi-aggregate workflows",
        "Point-in-time temporal queries and state reconstruction",
      ],
      outOfScope: [
        "Enterprise data warehouse star-schema modeling and batch analytics pipelines",
        "End-to-end exactly-once processing guarantees across heterogeneous third-party external consumers",
        "Custom message broker implementations built from scratch",
      ],
      assumptions: [
        "5B events per day, 500M unique aggregates, and an average of 50 events per aggregate lifetime",
        "Strict per aggregate ordering is enforced, while cross aggregate total ordering is not required",
        "Read models and projections tolerate between 1 and 5 seconds of asynchronous projection lag",
        "PostgreSQL is the primary event store for this reference architecture, with EventStoreDB considered for niche workloads and Kafka used as the event delivery backbone",
      ],
    },
    probes: [
      {
        question: "Why is the immutable event log the authoritative source of truth instead of traditional CRUD tables?",
        answer: "Traditional CRUD updates mutate state in place and permanently destroy historical lineage, leaving only the latest snapshot visible. Event sourcing records all domain transitions as an append only sequence of immutable domain events such as OrderCreated, PaymentReceived, and OrderShipped. This architecture yields a complete tamper-evident audit trail, enables point in time temporal state reconstruction, and allows multiple specialized read models to derive from a single unified write log. Teams can accurately diagnose historical incidents by replaying state as it existed at any historical moment, satisfy strict compliance audits, and rebuild corrupted read projections from scratch after fixing software defects. The primary trade-off is that reads require asynchronous projections or replay, while write operations remain exceptionally fast because sequential appends avoid row locks and prevent lost updates through optimistic version checks.",
        level: "senior",
      },
      {
        question: "How does Command Query Responsibility Segregation (CQRS) decouple writes from reads?",
        answer: "The command path handles state transitions by loading current aggregate state, validating business rules, and atomically appending new events to the stream with an incremented version number before acknowledging the client. Each command carries a durable command ID and payload hash scoped to the authenticated actor, so a client retry can return the original result while a reused command ID with a different payload is rejected. The query path serves reads entirely from specialized, denormalized projection stores such as relational tables in PostgreSQL, real-time counters in Redis, or columnar analytical models in ClickHouse. Projection workers consume event streams asynchronously from Kafka, where an OrderCreated event generates an insert while a PaymentReceived event updates order payment statuses. Multiple independent projections consume from the same event topic because each consumer group tracks its own checkpoint offset. In production environments, client read queries never hit the raw event store directly because sequential event replay on the read hot path introduces unacceptable latency.",
        level: "senior",
      },
      {
        question: "How do projections maintain data consistency and recover from operational failures?",
        answer: "Projection workers leverage at-least-once delivery semantics from Kafka by continuously committing processed offsets to durable checkpoints. If a projection worker crashes, it resumes playback cleanly from its last verified checkpoint. Projection handlers maintain idempotency by applying an event only when its stream version is greater than the projection's last applied version, or by verifying event identifiers against an internal deduplication ledger. Operational dashboards track consumer offset lag per consumer group to detect falling-behind projections. When repairing logic defects or introducing new schema views, operators deploy a new projection instance that consumes historical events from offset zero into an isolated database, executing a zero-downtime blue green alias swap once the worker catches up to the real-time stream. Projections are treated strictly as derived caches and are never manually mutated without a corresponding domain event.",
        level: "senior",
      },
      {
        question: "When and how do materialized snapshots optimize state reconstruction?",
        answer: "Replaying thousands of events to hydrate an aggregate on every command invocation incurs linear time complexity and degrades application throughput. The system mitigates this overhead by creating periodic snapshots that persist the aggregate's complete serialized state alongside its exact stream version. When hydrating state, the command handler loads the latest snapshot at version 9,900 and replays only subsequent delta events from 9,901 through 10,000, capping reconstruction latency to a few milliseconds. Snapshots are triggered by event count intervals such as every 100 events, elapsed time thresholds, or high command frequency on hot aggregates. Snapshots are stored in low latency relational tables or object storage. For staff-level design, snapshot serialization and event hydration logic must remain strictly deterministic so that replaying the identical event sequence always produces identical state.",
        level: "staff",
      },
      {
        question: "How do sagas coordinate distributed workflows across multiple aggregate boundaries?",
        answer: "A saga manages multi-step distributed transactions across autonomous aggregates through compensating events rather than blocking distributed locks. In choreographed sagas, domain services react to published peer events, such as when PaymentService detects a payment failure and emits PaymentFailed, prompting OrderService to append an OrderCancelled event. In orchestrated sagas, a centralized orchestrator coordinates workflow steps by dispatching explicit commands and tracking intermediate state transitions in a dedicated saga event stream. When a step encounters an error, the saga issues backward compensating events such as ReleaseInventory and VoidPayment to reverse partial mutations. Sagas preserve immutability by never deleting historical events and instead appending forward-compensating corrections. Teams typically employ workflow engines like Temporal for complex multi-branch sagas and lightweight state machines for short workflows.",
        level: "staff",
      },
      {
        question: "What systemic bottlenecks emerge first when write traffic scales by an order of magnitude?",
        answer: "Projection consumer lag represents the primary failure point when write volume multiplies by ten. Unbalanced partition keys or viral hot aggregates cause specific partition consumers to process disproportionate event volumes, causing checkpoint durations to exceed allowable processing windows. Engineering mitigations include partitioning event topics by a uniform hash of the aggregate ID, scaling consumer worker concurrency, generating snapshots more aggressively on hot entities, and decoupling low latency in-memory projections from heavy analytical sinks. Storage accumulation at 2.5 TB per day of raw event payloads requires lifecycle tiering to object stores such as S3 alongside background compaction of cold partition segments.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: PostgreSQL event store and single projection",
        description: "A single PostgreSQL database hosts the events table with stream ID, stream version, and global position columns. Optimistic concurrency control using unique constraints enforces CAS on write. A single denormalized PostgreSQL read table serves queries, with periodic snapshotting every 100 events to support up to 10,000 events per second.",
        components: [
          "PostgreSQL event store",
          "CAS stream version",
          "Single projection",
          "Periodic snapshots",
        ],
        trigger: "Write throughput exceeds single PostgreSQL primary capacity and requires decoupled distributed streaming",
      },
      {
        phase: "Phase 2: Distributed Kafka event bus and multi-projection CQRS",
        description: "Events commit to PostgreSQL and stream into Kafka via the transactional outbox pattern or Debezium CDC. Independent consumer groups power distinct projections for order lookups, analytics, and compliance audits. A centralized schema registry governs event evolution, while a saga orchestrator manages distributed payment workflows.",
        components: [
          "Kafka event bus",
          "Outbox pattern",
          "Multiple projections",
          "Schema registry",
          "Saga orchestrator",
        ],
        trigger: "Rebuilding monolithic projections takes several hours and requires dedicated parallel replay infrastructure",
      },
      {
        phase: "Phase 3: Hyperscale streaming and automated lifecycle tiering",
        description: "Kafka tiered storage offloads historical event segments to Amazon S3 to control storage costs. A dedicated snapshot microservice hydrates state in milliseconds. Event replays support temporal point in time state queries, while blue green projection rebuild pipelines rebuild read models at 5B events per day without downtime.",
        components: [
          "Kafka tiered storage",
          "S3 snapshots",
          "Temporal queries",
          "ClickHouse analytics",
          "Blue-green projection rebuild",
        ],
        trigger: "Storage accumulation reaches 900 TB per year and regulatory compliance mandates granular historical state reconstruction",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Event append p99",
          target: "< 20ms",
          rationale: "Command write path blocks user requests until events are durably persisted",
        },
        {
          metric: "Projection lag p99",
          target: "< 5 sec",
          rationale: "Read models are asynchronously updated and tolerate brief eventual consistency lag",
        },
        {
          metric: "Event durability",
          target: "11 nines target under the stated failure model (RF=3, acks=all)",
          rationale: "Immutable events represent the single source of truth, so durability is treated as a critical reliability objective",
        },
        {
          metric: "Snapshot replay time",
          target: "< 50ms for hot aggregate",
          rationale: "Command validation and order lookups must hydrate aggregate state within tight latency budgets",
        },
      ],
      incidents: [
        {
          scenario: "Projection logic defect introduces data corruption into read models",
          detection: "Mismatches between aggregate state and read queries, accompanied by customer reports of invalid statuses",
          mitigation: "Halt the affected projection consumer, deploy the corrected event handler, replay the event stream from offset zero on a new consumer group, and execute an atomic database alias swap",
        },
        {
          scenario: "Event schema incompatibility causes consumer deserialization failures",
          detection: "Elevated deserialization exception rates and rising consumer lag across projection workers",
          mitigation: "Enforce backward compatibility rules in the schema registry, implement dynamic read time upcasters in consumer workers, and prohibit field deletions",
        },
        {
          scenario: "Kafka partition hot spotting creates severe consumer lag",
          detection: "A single topic partition displays consumer lag that is two orders of magnitude higher than sibling partitions",
          mitigation: "Re-evaluate aggregate hash partitioning keys to improve distribution and isolate unrelated high-volume stream categories where useful. Preserve each individual stream on one partition, and handle genuinely hot single aggregates with aggregate decomposition or command backpressure rather than splitting one stream across partitions.",
        },
      ],
      costDrivers: [
        "Event storage: 2.5 TB per day of raw payloads across multi-year retention policies constitutes the primary storage footprint",
        "Projection compute: Running multiple independent consumer groups across high throughput replay streams drives compute and network egress costs",
        "Snapshot storage: Persisting periodic state checkpoints for 500M aggregate entities across storage tiers",
      ],
      multiRegion: "The authoritative PostgreSQL event store replicates asynchronously to a disaster-recovery region using physical or logical replication, while Kafka topics are mirrored across regions for downstream replay. The cross region recovery point objective is bounded by database replication lag. A zero RPO across regions would require synchronous or consensus based replication at higher write latency. Projections are deployed region-local to serve queries with minimal latency. Active-active multi region write topologies introduce complex concurrent merge conflicts, making a single authoritative write region paired with globally distributed read projections the preferred operational pattern.",
    },
  },
  title: "Design an Event Sourcing System",
  order: 34,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            When discussing requirements with your interviewer, establish the append only event write path first. Clarify event append semantics, state hydration through sequential replay, independent CQRS projections for read serving, and snapshot intervals to bound reconstruction costs. Confirm whether temporal point in time queries and schema upcasting fall within scope.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview setting, emphasize that when a read model projection bug ships to production, the immutable event log allows complete state reconstruction from offset zero.
            </p>
          </div>
          <ul>
            <li><strong>Append Immutable Events</strong>: Persist all state transitions as an immutable, ordered stream of business events rather than updating records in place.</li>
            <li><strong>Rebuild Aggregate State</strong>: Reconstruct the current state of any domain entity at runtime by loading snapshots and replaying subsequent events.</li>
            <li><strong>Dynamic Event Replay</strong>: Replay historical event logs to repair corrupted read models, bootstrap new projections, or recover from software bugs.</li>
            <li><strong>Materialized Snapshots</strong>: Periodically persist aggregate checkpoints to bound replay duration and keep command latency predictable.</li>
            <li><strong>Independent Projections</strong>: Generate and maintain multiple denormalized, read optimized database views derived from a single write stream.</li>
            <li><strong>Point-in-Time Temporal Queries</strong>: Enable historical time-travel queries to inspect the precise state of any entity as of a specific past timestamp.</li>
            <li><strong>Schema Evolution</strong>: Support schema upcasting layers to transform legacy event payloads into contemporary formats during read time deserialization.</li>
            <li><strong>Publish-Subscribe Streaming</strong>: Stream committed domain events to downstream microservices and analytics pipelines through reactive event buses.</li>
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
          <p>
            Immutability and strict per-stream ordering represent mandatory system invariants. When interviewers ask how query performance remains fast while the event log grows continuously, explain how denormalized CQRS projections and periodic snapshots decouple write volume from read latency.
          </p>
          <ul>
            <li><strong>Durability</strong>: Events serve as the sole source of truth, with an 11 nines durability target within the authoritative primary replication domain and zero accepted logical data loss there. Cross region disaster recovery uses asynchronous replication with an explicitly measured recovery point objective.</li>
            <li><strong>Immutability</strong>: Storage engines must enforce append only constraints, protecting historical events from in-place updates, deletions, or tampering.</li>
            <li><strong>Strict Per-Stream Ordering</strong>: Events belonging to an individual aggregate stream must maintain sequential ordering without missing revisions.</li>
            <li><strong>Idempotent Commands</strong>: Retries of the same logical command must return the original result without appending duplicate events.</li>
            <li><strong>High Write Throughput</strong>: Sustain 58K average and 200K peak event write requests per second.</li>
            <li><strong>Low Read Latency</strong>: Serve queries from denormalized projection stores in under 10 milliseconds at p99.</li>
            <li><strong>Horizontal Scalability</strong>: Scale across billions of cumulative events and 500M distinct aggregate entities without centralized lock bottlenecks.</li>
            <li><strong>Backward Compatibility</strong>: Ensure older serialized event structures can be deserialized and processed by newer application deployments.</li>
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
          <p>
            Event volume grows continuously over time because records are never deleted. Sizing the append only event store, network ingress, and projection fan-out upfront ensures the design handles both peak transaction bursts and historical backfill loads.
          </p>
          <CapacityTable rows={capacityRows} />
          <FormulaList items={[
            { label: "Daily Telemetry and Event Ingestion", formula: String.raw`5\mathrm{\ Billion\ events/day} \times 500\mathrm{\ bytes/event} = 2.5\mathrm{\ TB\ per\ day}` },
            { label: "Peak Write Throughput", formula: String.raw`200{,}000\mathrm{\ events/sec\ peak} \times 500\mathrm{\ bytes} = 100\mathrm{\ MB/s\ network\ ingestion\ rate}` },
            { label: "Multi-Year Aggregate Storage Footprint", formula: String.raw`2.5\mathrm{\ TB/day} \times 365\mathrm{\ days} \approx 912\mathrm{\ TB/year}` },
          ]} />
          <p>The multi-year footprint is handled reliably through distributed object storage tiering and sharded database storage blocks.</p>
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
            The architecture establishes a strict separation between command processing on the write path and projection serving on the query path. The command handler validates business invariants against hydrated aggregate state, appends immutable events to the PostgreSQL event store using optimistic concurrency control, and streams committed changes to Kafka through Change Data Capture. Dedicated projection workers consume events from Kafka and materialize specialized read models across PostgreSQL, ClickHouse, and Redis. Periodic snapshots cap aggregate replay duration so that commands never replay thousands of historical events during execution.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In an interview, frame CQRS as an architectural necessity rather than an optimization because write optimized append logs cannot satisfy low latency multi-dimensional query patterns.
            </p>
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
          <p>
            The architecture centers around the event store as the sole source of truth, supported by snapshot managers that bound state hydration latency and projection engines that construct specialized query views.
          </p>

          <section>
            <h3>Event Store: Aggregate Streams and Optimistic Concurrency</h3>
            <p>
              The event store is the authoritative append only source of truth. Each domain entity is represented as an isolated sequence of versioned events.
            </p>
            <p>
              Optimistic Concurrency Control checks the expected revision number during append operations, preventing concurrent writers from introducing race conditions without requiring long held database row locks.
            </p>
            <CodeBlock language="json" code={eventStreamStreamCode} />
            <p><strong>Compare-And-Swap (CAS) Concurrency Protocol:</strong></p>
            <p>When appending an event to stream <code>order-12345</code>, the expected version is 3 because the client read version 3 before command validation, and the attempted append version is 4.</p>
            <p>If the current stream version is not 3, the append triggers an optimistic concurrency conflict because another writer has appended version 4. The client must reload the latest aggregate state, re-evaluate business invariant rules, and retry the append. Otherwise the append succeeds atomically, establishing version 4.</p>
            <p>Compare-And-Swap executes at the aggregate stream boundary. It avoids long held application-level locks and removes this source of lock contention and deadlocks.</p>
            <p><strong>Event Sourcing vs Traditional CRUD:</strong></p>
            <CodeBlock language="sql" code={compareCrudCode} />
          </section>

          <section>
            <h3>Materialized Snapshots for Replay Optimization</h3>
            <p>
              When an aggregate accumulates thousands of state transitions over its lifetime, hydrating state from version one on every command introduces unacceptable processing delays. The snapshot service checkpoints serialized aggregate state at fixed revision boundaries to cap reconstruction times:
            </p>
            <FlowList items={[
              { title: "Fetch latest snapshot.", children: <>Load snapshot state at stream version 9,900.</> },
              { title: "Replay sequentially.", children: <>Replay only delta events from version 9,901 through 10,000, which is 100 events instead of 10,000.</> },
              { title: "Converge in memory.", children: <>Reconstruct current aggregate state in under 5 milliseconds.</> },
            ]} />
            <p>Snapshot trigger strategies include an event interval threshold, such as every 100 events, a data size threshold when cumulative aggregate payload size exceeds a specific memory limit, and an on-demand hot aggregate trigger when an aggregate experiences elevated read or command velocity.</p>
          </section>

          <section>
            <h3>CQRS Projections and Denormalized Read Models</h3>
            <p>
              Command Query Responsibility Segregation isolates write throughput from read traffic. While the write store prioritizes sequential append latency, projection workers asynchronously ingest events from Kafka to maintain read optimized representations tailored to specific user experiences:
            </p>
            <p>The event stream consumer feeds a projection worker, which writes to a materialized read database.</p>
            <h4>Projection 1: Order Details (PostgreSQL Read Model)</h4>
            <CodeBlock language="sql" code={orderProjectionCode} />
            <h4>Projection 2: Daily Revenue Dashboard (ClickHouse OLAP Analytics)</h4>
            <CodeBlock language="sql" code={revenueProjectionCode} />
            <h4>Projection 3: Real-Time Order Velocity (Redis In-Memory Counter)</h4>
            <p>On <code>OrderCreated</code>, run <code>INCR user:{"{event.data.customer_id}"}:order_count</code>.</p>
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
          <p>
            API contracts reflect strict CQRS boundaries where command endpoints append versioned events to the log and query endpoints retrieve denormalized state from specialized projections.
          </p>

          <section>
            <h3>Client API Type Definitions</h3>
            <p>
              TypeScript domain models defining immutable event envelopes, command payloads, snapshot records, and event store contracts:
            </p>
            <CodeBlock language="typescript" code={eventSourcingApiInterface} />
          </section>

          <section>
            <h3>Command Execution (Write Path)</h3>
            <p>
              Accepts client intent, evaluates domain business rules, and appends an immutable event to the aggregate stream:
            </p>
            <CodeBlock language="http" code={writeApiCode} />
          </section>

          <section>
            <h3>Event Queries (Read Path)</h3>
            <p>
              Retrieves materialized views, full historical audit logs, or temporal state reconstructed as of a specific past timestamp:
            </p>
            <CodeBlock language="http" code={readApiCode} />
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
          <p>
            The storage architecture divides between the authoritative event log in PostgreSQL and the distributed streaming topology in Kafka.
          </p>

          <section>
            <h3>PostgreSQL Event Store and Snapshot Tables</h3>
            <p>
              Relational DDL defining append only event logging with unique compound version constraints alongside cached aggregate snapshots:
            </p>
            <CodeBlock language="sql" code={postgresEventStoreSchema} />
          </section>

          <section>
            <h3>Kafka Event Bus Topic Topology</h3>
            <p>
              Topic configurations and partition key guarantees that enforce strict message sequencing per aggregate stream:
            </p>
            <CodeBlock language="yaml" code={kafkaTopicDesign} />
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
          <p>
            Resilience strategies address dual-write inconsistencies, projection worker outages, read model corruption, and asynchronous projection lag.
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { "Concern": "Event Data Loss", "Solution": "Synchronous PostgreSQL primary-standby replication protects the authoritative event store within the primary replication domain, while Kafka replication factor of 3 and min.insync.replicas of 2 protect downstream event delivery. Cross region recovery remains bounded by asynchronous database replication lag." },
              { "Concern": "Projection Builder Failure", "Solution": "Each worker resumes from its committed Kafka consumer offset or another durable checkpoint without skipping successfully processed events." },
              { "Concern": "Projection DB Corruption", "Solution": "Rebuild the corrupted read model from scratch by replaying historical events from offset zero into a clean table." },
              { "Concern": "Event Schema Drift", "Solution": "Implement dynamic upcaster layers that translate legacy event formats into contemporary structures during read time deserialization." },
            ]}
          />

          <section>
            <h3>Resolving the Dual-Write Delivery Gap</h3>
            <p>
              The event store commit and Kafka publication need a reliable bridge so a successful database commit cannot diverge from downstream event delivery:
            </p>
            <ul>
              <li><strong>Transactional Outbox Pattern</strong>: Persists the domain event and an outbox record within a single database transaction, allowing a background relay worker to poll and publish to Kafka reliably.</li>
              <li><strong>Change Data Capture (CDC)</strong>: Utilizes Debezium to stream commits directly from the PostgreSQL Write-Ahead Log (WAL) to Kafka topics without requiring dual application writes.</li>
            </ul>
          </section>

          <section>
            <h3>Mitigating Projection Eventual Consistency Lag</h3>
            <p>
              Because projections update asynchronously, users may query their views before background workers ingest recent commits:
            </p>
            <ol>
              <li><strong>Read-Your-Own-Writes</strong>: Returns the computed aggregate mutation directly in the command response so client applications can update their local state optimistically.</li>
              <li><strong>Version-Assertion Queries</strong>: Command responses return the newly assigned stream revision, allowing read gateways to poll projections until the materialized version matches or exceeds that revision.</li>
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
          <p>
            Advanced architectural patterns covering schema migration over immutable logs, boundary guidelines for event sourcing adoption, and distributed transaction management.
          </p>

          <section>
            <h3>Dynamic Schema Evolution with Upcasters</h3>
            <p>
              As business requirements evolve, domain event schemas inevitably change through added fields, deprecated flags, or structural renames. Because historical events are immutable and cannot be rewritten in storage, the system applies read time upcasters to transform legacy representations on the fly:
            </p>
            <CodeBlock language="typescript" code={upcastCode} />
          </section>

          <section>
            <h3>When to Avoid Event Sourcing</h3>
            <p>
              Event sourcing introduces notable engineering complexity through eventual consistency, projection maintenance, and schema migration overhead. Teams should avoid this pattern when designing straightforward CRUD applications without historical audit needs, when entity schemas change too unpredictably to maintain upcasters, or when strict synchronous read consistency is a firm architectural requirement.
            </p>
          </section>

          <section>
            <h3>Saga Choreography vs Orchestration</h3>
            <p>
              Managing distributed transactions across multiple aggregate boundaries requires choosing between choreography and orchestration.
            </p>
            <p>
              In choreographed sagas, services listen to domain events and react autonomously. For example, an OrderCreated event triggers payment processing, which subsequently emits a payment confirmation event. This approach provides loose coupling for simple two-to-three step workflows, but becomes difficult to trace when business flows branch conditionally.
            </p>
            <p>
              In orchestrated sagas, a dedicated saga manager coordinates the entire workflow by dispatching explicit commands and tracking intermediate state transitions in a dedicated saga event stream. Orchestration provides centralized observability and cleaner failure management when coordinating five or more steps. Regardless of the coordination model, sagas maintain immutability by appending forward-compensating events such as VoidPayment or ReleaseInventory rather than deleting historical records.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <p>
              A structured pacing guide for navigating a 45-minute event sourcing architecture interview:
            </p>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the write path, optimistic concurrency, and CQRS projection mechanics before introducing advanced replay features.</p>
                <ul className="minute-cut-list">
                  <li>Contrast CRUD overwrites with append only events and justify when auditability and replay warrant the complexity (5 min)</li>
                  <li>Draw the CQRS separation: event store for writes and asynchronous projection builders for denormalized reads (6 min)</li>
                  <li>Explain optimistic concurrency control using expected stream revisions on every append (5 min)</li>
                  <li>Cover snapshot checkpoints to cap state hydration latency and establish Kafka as the durable event backbone (5 min)</li>
                  <li>Staff depth: schema upcasting, point in time temporal queries, and blue green projection rebuilds (4 min)</li>
                </ul>
              </li>
              <li>Open by contrasting destructive CRUD overwrites with append only event streams, establishing early that event sourcing preserves complete audit lineage.</li>
              <li>Draw the CQRS boundary clearly, positioning the PostgreSQL event store on the command side and Kafka-driven projection builders on the query side.</li>
              <li>Detail optimistic concurrency control using expected stream versions to reject concurrent write conflicts without holding database row locks.</li>
              <li>Introduce materialized snapshots for long lived aggregates so command handlers replay only recent delta events rather than entire multi-year histories.</li>
              <li>Solve the database to Kafka delivery gap using either the Transactional Outbox pattern or Debezium CDC so committed events are published reliably without an application-level dual-write race.</li>
              <li>Explain schema evolution through read time upcasters because stored historical events are immutable and cannot be modified in place.</li>
              <li>Quantify write scale early: 5B events per day at 500 bytes per event generates 2.5 TB daily, requiring uniform stream partitioning across Kafka brokers.</li>
              <li>Highlight the critical architectural pitfall of attempting to serve user-facing queries by replaying raw event streams on every request, which leads to unacceptable query latency.</li>
            </ul>
          </section>

          <section>
            <h3>Related Problems</h3>
            <p>
              Event sourcing and CQRS patterns connect directly to these specialized distributed systems architectures and core infrastructure concepts:
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">
                  Event Sourcing and CQRS
                </Link> explores foundational command and query segregation, event stream schemas, and projection lifecycle management.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">
                  Write-Ahead Logging (WAL) and Data Durability
                </Link> examines sequential append logs, fsync flush policies, and crash recovery mechanics.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">
                  Distributed Transactions: 2PC vs Saga
                </Link> contrasts blocking two-phase commit protocols with asynchronous compensating saga workflows.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">
                  CAP Theorem and Consistency Models
                </Link> analyzes strong vs eventual consistency boundaries between write models and asynchronous projections.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">
                  Microservices Patterns: Strangler, Saga, and Outbox
                </Link> details the transactional outbox pattern and message relay strategies for reliable event publication.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">
                  Kafka Architecture and Guarantees
                </Link> covers partition ordering, consumer group offset commits, and high throughput log replication.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">
                  Distributed Message Broker
                </Link> explores low latency pub-sub log architectures, consumer group balancing, and partition assignment strategies.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                  Payment Gateway
                </Link> demonstrates how immutable ledgers, idempotent transaction keys, and audit logging protect financial transactions.
              </li>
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
          <p>
            Evaluating storage engine trade-offs, consistency models, and operational verification strategies across event sourced systems.
          </p>

          <section>
            <h3>Event Store Storage Engine Selection</h3>
            <p>
              Evaluating relational databases, specialized event stores, and distributed message brokers for immutable event logging:
            </p>
            <ContentTable
              headers={dbComparisonHeaders}
              rows={dbComparisonRows}
            />
            <p>
              <strong>Recommendation</strong>: Use PostgreSQL while the sustained append rate fits the chosen primary&apos;s measured capacity because its transactional maturity and relational SQL tooling minimize operational complexity. At sustained rates above roughly 100,000 events per second, evaluate partitioning or sharding the event store or adopting a specialized event store such as EventStoreDB. Leverage Kafka primarily as a high throughput event delivery bus rather than an authoritative event store, because Kafka lacks stream-level optimistic concurrency checks on partition keys.
            </p>
          </section>

          <section>
            <h3>Snapshot Consistency and Verification</h3>
            <p>
              If a snapshot is written with state corrupted by a software defect, all subsequent state hydrations will inherit that defect. Teams protect state integrity by running asynchronous verification jobs that periodically replay raw historical events from stream version zero and compare the resulting state against existing snapshot checkpoints, rebuilding any snapshots that exhibit drift.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
