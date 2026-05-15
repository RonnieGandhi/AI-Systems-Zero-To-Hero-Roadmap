import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Events / day", value: "5B" },
  { metric: "Events / sec", value: "~58K (peak 200K)" },
  { metric: "Avg event size", value: "500 bytes" },
  { metric: "Write throughput", value: "29 MB/s avg, 100 MB/s peak" },
  { metric: "Storage / day", value: "2.5 TB" },
  { metric: "Storage / year", value: "~900 TB" },
  { metric: "Aggregates (entities)", value: "500M" },
  { metric: "Avg events per aggregate", value: "50" },
];

const faultToleranceRows = [
  { concern: "Event loss", solution: "PostgreSQL WAL + synchronous replication. Kafka RF=3" },
  { concern: "Projection failure", solution: "Projection stores last processed position; resumes on restart" },
  { concern: "Projection corruption", solution: "Delete projection, replay ALL events from event store to rebuild" },
  { concern: "Concurrent writes", solution: "Optimistic concurrency (expected version check) prevents conflicts" },
  { concern: "Schema changes", solution: "Event upcasters transform old event formats to new on read" },
  { concern: "Event store unavailable", solution: "Write-ahead to local WAL, sync when store recovers" },
];

export const content: ProblemContent = {
  slug: "34-event-sourcing-system",
  title: "Design an Event Sourcing System",
  order: 34,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Append events</strong>: Store all state changes as immutable, ordered events (not mutable state)</li>
          <li><strong>Rebuild state</strong>: Reconstruct current entity state by replaying events from the beginning</li>
          <li><strong>Event replay</strong>: Replay events to rebuild read models, fix bugs, or create new projections</li>
          <li><strong>Snapshots</strong>: Periodically save materialized state to avoid replaying all events every time</li>
          <li><strong>Projections</strong>: Build multiple read-optimized views from the same event stream</li>
          <li><strong>Temporal queries</strong>: "What was the state of entity X at time T?"</li>
          <li><strong>Event versioning</strong>: Handle schema evolution (new fields, renamed events)</li>
          <li><strong>Pub/Sub</strong>: Downstream services subscribe to event streams reactively</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Durability</strong>: Events are the source of truth â€” must NEVER be lost (11 nines)</li>
          <li><strong>Immutability</strong>: Events are append-only; never updated or deleted</li>
          <li><strong>Strong ordering</strong>: Events within an aggregate must be strictly ordered</li>
          <li><strong>High Throughput</strong>: Support 100K+ events/sec writes</li>
          <li><strong>Low Latency Reads</strong>: Projections served in &lt; 10 ms</li>
          <li><strong>Scalability</strong>: Billions of events across millions of aggregates</li>
          <li><strong>Schema Evolution</strong>: Support backward/forward compatible event schema changes</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Event Store â€” The Source of Truth</h3>
            <p><strong>Data Model</strong>: Each aggregate (entity) has a stream of ordered events:</p>
            <CodeBlock language="text" code={`Stream ID: order-12345
  Version 1: {type: "OrderCreated", data: {items: [...], total: 100}, timestamp: ...}
  Version 2: {type: "PaymentReceived", data: {amount: 100, method: "card"}, timestamp: ...}
  Version 3: {type: "OrderShipped", data: {tracking: "UPS123"}, timestamp: ...}`} />
            <p><strong>Optimistic Concurrency</strong>:</p>
            <CodeBlock language="text" code={`When writing event to stream "order-12345":
  Expected version: 3 (client knows current version)
  New event version: 4
  IF current stream version â‰  3 â†’ CONFLICT (another writer modified it)
  â†’ Client must re-read, re-validate business rules, retry`} />
            <p><strong>Why not a regular DB with UPDATE?</strong></p>
            <CodeBlock language="text" code={`Traditional CRUD:
  UPDATE orders SET status='shipped' WHERE id=12345;
  â†’ Previous state LOST. Audit trail requires separate logging.

Event Sourcing:
  APPEND {OrderCancelled, reason: "customer_request", cancelled_by: "user-789"}
  â†’ Complete history preserved. Every state transition recorded.`} />
          </section>

          <section>
            <h3>Snapshots â€” Performance Optimization</h3>
            <CodeBlock language="text" code={`Problem: Order with 10,000 events â†’ rebuilding state requires replaying all 10,000
Solution: Periodically save a snapshot (materialized state at version N)

Rebuilding with snapshot:
  1. Load latest snapshot (version 9,900, state = {...})
  2. Replay only events 9,901 to 10,000 (100 events instead of 10,000)
  3. Current state reconstructed in milliseconds

Snapshot strategy:
  - Every N events (e.g., every 100)
  - When event count exceeds threshold
  - On-demand when entity is frequently read`} />
          </section>

          <section>
            <h3>Projections â€” CQRS Read Models</h3>
            <CodeBlock language="text" code={`Event Stream â†’ Projection Builder â†’ Read-Optimized Database

Projection 1: Order Details (PostgreSQL)
  OrderCreated â†’ INSERT INTO orders (id, items, total, status='created')
  PaymentReceived â†’ UPDATE orders SET status='paid', payment_method=...
  OrderShipped â†’ UPDATE orders SET status='shipped', tracking=...

Projection 2: Daily Revenue (ClickHouse)
  PaymentReceived â†’ INSERT INTO revenue (date, amount, currency)

Projection 3: Customer Order Count (Redis)
  OrderCreated â†’ INCR user:{user_id}:order_count

Each projection is independently rebuildable by replaying all events`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Command (Write)</h3>
            <CodeBlock language="http" code={`POST /api/v1/orders
{ "items": [{"product_id": "p1", "qty": 2}], "customer_id": "c123" }
â†’ Generates: OrderCreated event

POST /api/v1/orders/{order_id}/ship
{ "tracking_number": "UPS123" }
â†’ Generates: OrderShipped event (only if order status is 'paid')`} />
          </section>

          <section>
            <h3>Query (Read â€” from projections)</h3>
            <CodeBlock language="http" code={`GET /api/v1/orders/{order_id}
â†’ Returns current state from read model (PostgreSQL projection)

GET /api/v1/orders/{order_id}/history
â†’ Returns all events for this order (from event store)

GET /api/v1/orders/{order_id}/state-at?timestamp=2026-01-15T00:00:00Z
â†’ Replays events up to given timestamp, returns state at that point`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>Event Store (PostgreSQL / EventStoreDB)</h3>
            <CodeBlock language="sql" code={`CREATE TABLE events (
    global_position  BIGSERIAL,
    stream_id        VARCHAR(256) NOT NULL,
    stream_version   INT NOT NULL,
    event_type       VARCHAR(128) NOT NULL,
    data             JSONB NOT NULL,
    metadata         JSONB,
    created_at       TIMESTAMP NOT NULL DEFAULT NOW(),
    PRIMARY KEY (stream_id, stream_version),
    UNIQUE (global_position)
);

CREATE TABLE snapshots (
    stream_id        VARCHAR(256),
    stream_version   INT,
    state            JSONB NOT NULL,
    created_at       TIMESTAMP,
    PRIMARY KEY (stream_id)
);`} />
          </section>

          <section>
            <h3>Kafka â€” Event Bus</h3>
            <CodeBlock language="text" code={`Topic: domain-events (partitioned by stream_id â†’ ordering per aggregate)
Message: { stream_id, event_type, data, metadata, version, timestamp }`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <ContentTable headers={["Concern", "Solution"]} rows={faultToleranceRows} />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Event Versioning / Schema Evolution</h3>
            <CodeBlock language="text" code={`V1: OrderCreated { items: [...], total: 100 }
V2: OrderCreated { items: [...], subtotal: 100, tax: 8, total: 108 }

Strategy: Upcaster (transform V1 â†’ V2 on read):
  if event.version == 1:
    event.data.subtotal = event.data.total
    event.data.tax = 0
  return event`} />
          </section>

          <section>
            <h3>CQRS + Event Sourcing Pattern</h3>
            <ul>
              <li><strong>CQRS</strong> (Command Query Responsibility Segregation): Separate write and read models</li>
              <li>Write side: Event Store (append-only, normalized)</li>
              <li>Read side: Projections (denormalized, query-optimized)</li>
              <li>Sync: Events flow from write to read via Kafka/subscription</li>
            </ul>
          </section>

          <section>
            <h3>When NOT to Use Event Sourcing</h3>
            <ul>
              <li>Simple CRUD applications (overhead not justified)</li>
              <li>When audit trail is not valuable</li>
              <li>When schema changes frequently and upcasters become unmanageable</li>
              <li>When team lacks experience (steep learning curve)</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Event Store: PostgreSQL vs EventStoreDB vs Kafka</h3>
            <ContentTable
              headers={["Feature", "PostgreSQL", "EventStoreDB", "Kafka"]}
              rows={[
                { feature: "Optimistic concurrency", pg: "âœ“ (UNIQUE constraint)", esdb: "âœ“ (built-in)", kafka: "âœ— (no per-key versioning)" },
                { feature: "Stream subscriptions", pg: "Polling or LISTEN/NOTIFY", esdb: "âœ“ (native catch-up)", kafka: "âœ“ (consumer groups)" },
                { feature: "Ordering", pg: "Per-stream + global position", esdb: "Per-stream + global", kafka: "Per-partition only" },
                { feature: "Query flexibility", pg: "âœ“ (SQL)", esdb: "Limited", kafka: "âœ— (offset-based only)" },
                { feature: "Scalability", pg: "Sharding required", esdb: "Clustering", kafka: "Excellent (native partitioning)" },
              ]}
            />
          </section>

          <section>
            <h3>1. Optimistic Concurrency Conflict</h3>
            <CodeBlock language="text" code={`Two users simultaneously try to update order-123 (current version: 5)
  Thread A: Load â†’ validate â†’ INSERT version=6 â†’ SUCCESS
  Thread B: Load â†’ validate â†’ INSERT version=6 â†’ CONFLICT
  Thread B must: re-load, re-validate, retry with version 7`} />
          </section>

          <section>
            <h3>2. Event Store â†’ Kafka Delivery Gap (Dual Write Problem)</h3>
            <CodeBlock language="text" code={`Solutions:
  1. Outbox Pattern: Write event + outbox entry in SAME DB transaction
     Separate "Outbox Relay" polls outbox â†’ publishes to Kafka
  2. CDC (Change Data Capture): Debezium captures PostgreSQL WAL changes
     Any INSERT to events table â†’ automatically published to Kafka
  3. Event Store with built-in subscriptions`} />
          </section>

          <section>
            <h3>3. Projection Lag â€” Stale Read Model</h3>
            <CodeBlock language="text" code={`Mitigation strategies:
  1. Read-your-own-writes: After command, return the event directly
  2. Version check: Command returns new version number
  3. Synchronous projection: For critical projections, update in-process
  4. Accept eventual consistency: 0.5-second lag is invisible to users`} />
          </section>

          <section>
            <h3>4. Snapshot Consistency</h3>
            <CodeBlock language="text" code={`Solutions:
  1. Validate snapshots: Periodically replay events from scratch and compare
  2. Immutable events are the source of truth, NOT snapshots
  3. Snapshot versioning: Include snapshot schema version`} />
          </section>
        </div>
      ),
    },
  ],
};
