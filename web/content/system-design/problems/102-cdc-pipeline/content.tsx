import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Source databases", calculation: "Given (assumption documented in value)", value: "100" },
  { metric: "Tables per database", calculation: "Given (assumption documented in value)", value: "50" },
  { metric: "Total tables", calculation: "Given (assumption documented in value)", value: "5,000" },
  { metric: "Changes / sec (all sources)", calculation: "From Changes / day ÷ 86400 (+ peak factor in value)", value: "500K" },
  { metric: "Avg change event size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Throughput", calculation: "Given (assumption documented in value)", value: "250 MB/sec" },
  { metric: "Kafka retention (7 days)", calculation: "Given", value: "~150 TB" },
  { metric: "Kafka topics (one per table)", calculation: "Given (assumption documented in value)", value: "5,000" },
];

const logBasedCdc = `PostgreSQL Write-Ahead Log (WAL):
  Every transaction writes a WAL entry before data pages are modified
  WAL is the fundamental source of truth for replication

Logical Replication (PostgreSQL 10+):
  1. Create PUBLICATION: CREATE PUBLICATION my_pub FOR TABLE orders, users;
  2. Debezium creates a REPLICATION SLOT
  3. Debezium reads decoded WAL changes via replication protocol
  4. Each change is decoded into: {table, op, before, after, source_metadata}

Replication slot guarantees:
  PostgreSQL retains WAL segments until Debezium confirms consumption
  Guarantees that no committed changes are ever lost
  Caution: If Debezium stays down for too long, WAL accumulates and exhausts disk space
  Monitor: pg_replication_slots confirmed_flush_lsn lag

Zero impact on production:
  Debezium reads the WAL (written anyway for crash recovery)
  No extra queries, triggers, or polling overhead. CPU impact: < 1%.`;

const snapshotBootstrap = `Problem: When a CDC connector starts, the target table already has 100M rows.

Debezium Snapshot Flow:
  1. Acquire a brief shared read lock to record the consistent snapshot position
  2. Read entire table with SELECT * (chunked by PK for large tables)
  3. Release lock immediately (total lock duration: < 1 second)
  4. Switch to streaming mode: stream WAL records starting from snapshot position

For very large tables (billions of rows):
  Incremental snapshot (Debezium 1.6+):
  - Avoids a global table lock entirely
  - Reads table in chunks (WHERE id BETWEEN 1 AND 10000)
  - Interleaves snapshot chunk reads with live streaming reads
  - Runs in background without blocking production writes`;

const cdcEvent = `{
  "schema": {...},
  "payload": {
    "before": { "id": 42, "status": "pending", "amount": 99.99 },
    "after": { "id": 42, "status": "completed", "amount": 99.99 },
    "source": {
      "connector": "postgresql",
      "db": "ecommerce", "table": "orders",
      "lsn": 987654321, "ts_ms": 1710403200000
    },
    "op": "u",
    "ts_ms": 1710403200050
  }
}`;

const schemaEvolution = `Scenario: ALTER TABLE orders ADD COLUMN discount DECIMAL(10,2);

What happens:
  1. Debezium reads DDL from WAL
  2. Generates new schema (v2) with discount field
  3. Schema Registry: compatibility check passes (v2 compatible), then registers schema
  4. New events have discount field, while older events remain unchanged
  5. No pipeline restart needed

Problematic DDL (breaks compatibility):
  ALTER TABLE orders DROP COLUMN status causes BACKWARD incompatibility
  Schema Registry REJECTS the schema and Debezium pauses with an error

Safe schema changes:
  Add optional field with default: Supported (backward and forward compatible)
  Rename field with Avro alias: Supported
  Remove required field: Breaking change (incompatible)
  Change field type: Breaking change unless widening with custom rules`;

const exactlyOnce = `Source to Kafka: Debezium with Kafka acks=all provides at-least-once delivery (idempotent via primary key)

Kafka to Sink:
  Elasticsearch: upsert by doc_id = PK is naturally idempotent
  PostgreSQL: INSERT ON CONFLICT (pk) DO UPDATE is idempotent
  S3: Flink exactly-once file sink
  Redis: SET key value is idempotent

Net effect: exactly-once semantics without distributed transactions
The pattern: at-least-once delivery + idempotent consumers = effectively-once`;

const outboxPattern = `Problem: Application needs to emit a DOMAIN EVENT (not just a raw row change)
  CDC captures: "order.status changed from 'pending' to 'shipped'"
  However, downstream consumers need: "OrderShipped event with tracking_number and carrier"

Solution: Outbox Pattern
  1. In the SAME database transaction:
     UPDATE orders SET status='shipped' WHERE id=42;
     INSERT INTO outbox (aggregate_type, aggregate_id, event_type, payload)
       VALUES ('order', '42', 'OrderShipped', '{"tracking":"1Z999"}');
  2. Debezium CDC on the outbox table emits rich domain events to Kafka
  3. Background cleaner: DELETE FROM outbox WHERE created_at < NOW() - INTERVAL '1 hour';

Transactional guarantee: the event is produced IF AND ONLY IF the business transaction commits`;

const cdcVsOthers = `| Approach | How | Pros | Cons |
|---|---|---|---|
| CDC (log-based) | Read database WAL | Zero impact, complete, ordered, real-time | Operational complexity |
| Dual writes | App writes to DB + Kafka | Simple | Race condition: DB succeeds, Kafka fails |
| Outbox pattern | App writes to outbox, CDC reads outbox | Transactional consistency | Extra table, cleanup needed |
| Polling (query) | SELECT WHERE updated_at > last_poll | Simple | Misses deletes, not real-time, adds DB load |

CDC wins for: real-time sync, search index updates, cache invalidation, analytics pipelines,
event-driven microservices, and CQRS read model updates`;

const slotWalAccumulation = `Problem: Debezium is down for 6 hours, causing PostgreSQL to retain 6 hours of WAL until disk fills up.
  Critical: Production database runs out of disk space.

Mitigations:
  1. Monitor: pg_stat_replication_slots confirmed_flush_lsn lag
     Alert if lag exceeds 1 GB or 1 hour
  2. max_slot_wal_keep_size = 100GB (PostgreSQL 13+) to auto-invalidate slot
     Debezium detects invalidation and triggers a new snapshot automatically
  3. Heartbeat table: Debezium writes every 30 seconds to advance the WAL position
  4. PagerDuty alert if connector status != RUNNING for more than 5 minutes`;

const kafkaApi = `# Create PostgreSQL CDC connector
POST /connectors
{
  "name": "pg-ecommerce-connector",
  "config": {
    "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
    "database.hostname": "pg-primary.internal",
    "database.dbname": "ecommerce",
    "database.server.name": "pg-server1",
    "table.include.list": "public.orders,public.users",
    "column.exclude.list": "public.users.ssn",
    "slot.name": "debezium_ecommerce",
    "snapshot.mode": "initial",
    "transforms.route.topic.replacement": "cdc.$2"
  }
}

GET    /connectors                    # List connectors
GET    /connectors/{name}/status      # Connector health
POST   /connectors/{name}/restart     # Restart connector
PUT    /connectors/{name}/pause       # Stop reading WAL
PUT    /connectors/{name}/resume      # Resume from last position`;



const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "102-cdc-pipeline",
  category: "data-analytics",
  difficulty: "hard",
  companies: ["Netflix","Debezium","Stripe","LinkedIn"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["19-event-sourcing-and-cqrs","18-kafka-architecture-and-guarantees","30-microservices-patterns-strangler-saga-outbox","20-stream-processing-basics"],
  seniorDepth: {
  "slug": "102-cdc-pipeline",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "Debezium reads DB transaction log. One Kafka topic per table. At-least-once delivery.",
    "arch50": "100 source DBs, 5K tables, 500K changes/sec, 250 MB/sec throughput.",
    "arch75": "Schema registry, exactly-once sinks, 150 TB Kafka retention, lag monitoring."
  },
  "preamble": {
    "prompt": "Design a CDC pipeline capturing changes from 100 source databases (5,000 tables) at 500K changes/sec (250 MB/sec), publishing to Kafka with schema evolution support and 150 TB retention.",
    "clarifyingQuestions": [
      { "question": "Log-based CDC (Debezium) or query-based (timestamp polling)?", "why": "Log-based captures all changes with low source impact; polling misses deletes and adds query load." },
      { "question": "One Kafka topic per table or per database?", "why": "5,000 topics (one per table) enables independent consumer scaling but increases Kafka metadata overhead." },
      { "question": "Schema evolution strategy: Avro with registry or schemaless JSON?", "why": "ALTER TABLE ADD COLUMN must not break downstream consumers; Avro registry handles compatibility." },
      { "question": "Delivery guarantee: at-least-once or exactly-once to sinks?", "why": "At-least-once is simpler; exactly-once needs idempotent sinks or transactional writes." }
    ],
    "inScope": [
      "End-to-end Cdc Pipeline flows and API contracts",
      "High-level architecture with major components",
      "Data model and storage choices with rationale",
      "Capacity estimation with shown math",
      "Primary failure modes and mitigations"
    ],
    "outOfScope": [
      "Full analytics warehouse modeling (dbt/Star schema)",
      "Exactly-once end-to-end across all downstream consumers",
      "Building Kafka from scratch"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for cdc pipeline in the first 5 minutes",
      "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    { "question": "How does Debezium capture changes without impacting source DB?", "answer": "Invariant: zero write amplification on source databases. Debezium reads database transaction log (PostgreSQL WAL, MySQL binlog, MongoDB oplog) with no additional queries on source tables. One connector per source DB. 500K changes/sec across 100 databases = ~5K changes/sec per DB. Log reading is sequential I/O, minimal CPU impact. Alternative (timestamp polling) adds SELECT load and misses DELETE operations.", "level": "senior" },
    { "question": "How do you handle schema evolution across 5,000 tables?", "answer": "Invariant: ALTER TABLE doesn't break downstream consumers. Avro schema registry with BACKWARD compatibility. ADD COLUMN (nullable) = compatible. DROP COLUMN = register new schema version, consumers handle missing field. Schema change event published to Kafka before data events. 5,000 tables × occasional schema changes = ~10 schema updates/day.", "level": "senior" },
    { "question": "What is the first thing that breaks as traffic grows 10×?", "answer": "Kafka consumer lag on hot tables occurs when 500K changes/sec becomes 5M, and a single high-traffic table such as orders dominates one partition. Fix: increase partitions for hot topics (64 to 256), scale consumer groups, and key by primary key for even distribution. Alert on consumer lag > 60s per topic.", "level": "senior" },
    { "question": "How do you roll out a schema or API change without downtime?", "answer": "Schema registry compatibility check before registration. Phase 1: add nullable column in source DB. Phase 2: Debezium captures new column, registry accepts BACKWARD schema. Phase 3: consumers update to read new field. Phase 4: make column NOT NULL in source. Rollback: revert consumer, old schema still compatible.", "level": "staff" },
    { "question": "What would you monitor, and what page would you at 2am?", "answer": "Page when: consumer lag > 120s for any topic, Debezium connector status != RUNNING, or event throughput drops > 50%. First action: check if source DB had failover (WAL position reset). Monitor: 500K events/sec throughput, 250 MB/sec bandwidth, lag per topic, connector heartbeat.", "level": "staff" },
    { "question": "What would you do differently if you had 10× the budget? 1/10th?", "answer": "10×: exactly-once sinks (Kafka transactions + idempotent writes), dedicated Kafka cluster per source region, real-time schema validation. 1/10th: query-based polling (5-min lag), single Kafka cluster, no schema registry (schemaless JSON).", "level": "staff" }
  ],
  "evolution": [
    { "phase": "Phase 1: Polling-based CDC", "description": "Timestamp-based polling every 5 min. Misses deletes. Single Kafka cluster.", "components": ["Polling workers", "Kafka cluster", "Basic consumers"], "trigger": "5-min lag unacceptable; deletes not captured" },
    { "phase": "Phase 2: Log-based CDC at scale", "description": "Debezium connectors for 100 DBs, 5K topics, 500K changes/sec. Schema registry.", "components": ["Debezium connectors", "Kafka (5K topics)", "Avro schema registry", "Consumer groups"], "trigger": "Consumer lag exceeds 60s or Kafka storage exceeds 150 TB" },
    { "phase": "Phase 3: Enterprise CDC platform", "description": "Exactly-once sinks, cross-region replication, automated schema migration, self-service connector provisioning.", "components": ["Exactly-once sink framework", "Cross-region Kafka mirroring", "Self-service connector API", "Data lineage tracking"], "trigger": "Downstream consumers report duplicate/missing events" }
  ],
  "operational": {
    "slos": [
      { "metric": "End-to-end CDC latency", "target": "< 5 seconds p99", "rationale": "500K changes/sec; downstream analytics needs near-real-time data" },
      { "metric": "Consumer lag", "target": "< 60 seconds per topic", "rationale": "Lag > 60s triggers scale-out; > 120s pages on-call" },
      { "metric": "Event delivery", "target": "At-least-once (zero data loss)", "rationale": "Kafka retention 7 days; replay on consumer failure" },
      { "metric": "Connector uptime", "target": "99.9% per source database", "rationale": "100 connectors; downtime = data gap in downstream" }
    ],
    "incidents": [
      { "scenario": "Debezium connector stalls after DB failover", "detection": "Connector status STALLED; lag growing; no events from affected DB", "mitigation": "Reset connector WAL position to current; replay from retention window; alert on connector heartbeat miss" },
      { "scenario": "Schema change breaks downstream consumer", "detection": "Consumer deserialization errors spike; schema compatibility check failed", "mitigation": "Revert schema in registry; fix consumer to handle new schema; re-register with correct compatibility mode" },
      { "scenario": "Kafka disk full from retention growth", "detection": "Broker disk > 90%; 150 TB retention approaching limit", "mitigation": "Reduce retention for low-priority topics; add brokers; compact old segments; archive to S3" }
    ],
    "costDrivers": ["Kafka storage (150 TB retention, 7 days)", "Debezium connector compute (100 connectors)", "Schema registry infrastructure", "Cross-region replication bandwidth"],
    "multiRegion": "CDC connectors in same region as source DB (read local WAL). Kafka topics replicated cross-region for global consumers. Schema registry centralized with caching at regional consumers."
  }
} as any,
  title: "Design a Change Data Capture (CDC) Pipeline",
  order: 102,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which source databases you are capturing from and whether downstream consumers need exactly-once semantics or can tolerate at-least-once with idempotent sinks. Schema evolution and initial snapshot strategy are common staff follow-ups, so nail those clarifying questions before drawing Kafka.</p>
          <ul>
          <li><strong>Capture every INSERT, UPDATE, DELETE</strong> from source databases in real-time</li>
          <li><strong>Propagate changes</strong> to downstream consumers with &lt; 5 second latency</li>
          <li><strong>Maintain strict ordering</strong> of changes per row/primary key</li>
          <li><strong>Initial snapshot + ongoing incremental</strong> streaming</li>
          <li><strong>Schema evolution</strong>: handle column adds, renames, type changes</li>
          <li><strong>Multi-source</strong>: PostgreSQL, MySQL, MongoDB, SQL Server, Oracle</li>
          <li><strong>Multi-sink</strong>: Kafka, Elasticsearch, S3/Parquet, Redis, ClickHouse</li>
          <li><strong>Effectively-once delivery</strong> via at-least-once capture + idempotent consumers</li>
          <li><strong>Filtering and transformations</strong>: rename fields, mask PII, enrich</li>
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
          <p>Your interviewer will stress-test zero impact on production databases and whether you can guarantee per-row ordering without polling. They will also probe replication slot WAL accumulation when a connector stalls, so explain how you monitor slot lag and auto-invalidate before disk fills.</p>
          <ul>
          <li><strong>Low Latency</strong>: Database change reaches consumer in under 5 seconds (p99)</li>
          <li><strong>High Throughput</strong>: 100K+ changes/sec from a single source</li>
          <li><strong>Zero Impact on Source</strong>: No performance degradation of production DB</li>
          <li><strong>Effectively-once delivery</strong>: At-least-once CDC with idempotent sinks and offset deduplication ensures zero duplicate downstream side effects</li>
          <li><strong>Durability</strong>: No change event lost, with every committed transaction captured</li>
          <li><strong>Schema Resilient</strong>: Handle DDL changes without manual intervention</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Partition Kafka by primary key so per-row ordering holds. At 100 connectors and 100K changes/sec, retention and schema registry capacity matter as much as connector CPU.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Walk from left to right through the pipeline: source DB WAL, then Debezium connector, <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka</Link> partitioned by primary key, schema registry, and finally downstream sinks. We never query production tables for changes because log-based CDC keeps read load off the source database.</p>
          <p>Each connector reads a replication slot on its source database; the slot guarantees no WAL segment is discarded until Debezium acknowledges consumption. Partition Kafka by primary key so all changes for one row land in one partition and strict per-row ordering holds.</p>
          <p>Downstream sinks, including Elasticsearch upserts, PostgreSQL INSERT ON CONFLICT statements, and S3 Parquet files, are idempotent by design. At-least-once delivery from Debezium plus idempotent consumers gives you effectively-once semantics without distributed transactions.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask what happens when Debezium is down for six hours, because replication slot WAL accumulation can fill the source disk and take production offline. Mention slot-lag monitoring and max_slot_wal_keep_size before they probe it.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>I start with log-based CDC mechanics, then initial snapshot + streaming handoff, then schema evolution and the outbox pattern for emitting business events atomically with DB writes.</p>
          <section>
            <h3>How Log-Based CDC Works</h3>
            <p>Log-based CDC is the only approach that captures DELETE operations with zero write amplification, so lead with WAL and binlog reading before comparing to polling or dual writes.</p>
            <CodeBlock language="text" code={logBasedCdc} />
          </section>

          <section>
            <h3>Initial Snapshot + Streaming</h3>
            <p>Every new connector must bootstrap existing rows before streaming, so explain the snapshot-to-streaming handoff and why an incremental snapshot avoids global table locks on billion-row tables.</p>
            <CodeBlock language="text" code={snapshotBootstrap} />
          </section>

          <section>
            <h3>Change Event Format (Debezium Envelope)</h3>
            <p>The Debezium envelope is what every downstream consumer deserializes, so walk through before, after, op, and source metadata to demonstrate a firm grasp of the event contract.</p>
            <CodeBlock language="json" code={cdcEvent} />
          </section>

          <section>
            <h3>Schema Evolution Without Downtime</h3>
            <p>Schema evolution is the staff follow-up that breaks naive pipelines, so explain Avro registry compatibility before describing what happens on ALTER TABLE ADD COLUMN versus DROP COLUMN.</p>
            <CodeBlock language="text" code={schemaEvolution} />
          </section>

          <section>
            <h3>Exactly-Once End-to-End</h3>
            <p>Exactly-once end-to-end processing is achievable without two-phase commit by combining at-least-once delivery with idempotent sinks. State this explicitly to avoid over-engineering Kafka transactions.</p>
            <CodeBlock language="text" code={exactlyOnce} />
          </section>

          <section>
            <h3>Outbox Pattern</h3>
            <p>CDC alone captures row changes rather than domain events, which makes the <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Transactional Outbox Pattern</Link> essential for emitting rich business events atomically with the database write. Learn more about event streams in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>.</p>
            <CodeBlock language="text" code={outboxPattern} />
          </section>
          <section>
            <h3>5,000-Topic Governance at Scale</h3>
            <p>At 5,000 Kafka topics, metadata overhead and ACL sprawl become operational risks, which makes strict governance rules essential to keep the platform maintainable as teams self-serve connectors.</p>
            <p>
              One Kafka topic per table across 100 databases yields approximately 5,000 topics, which is manageable but metadata-heavy.
              Governance rules enforce the naming convention <code>cdc.{'{db}'}.{'{schema}'}.{'{table}'}</code>, ensure automatic registration in the schema registry, and categorize topics by priority tier, such as P0 for orders and P3 for audit logs.
              Retention tiers range from 7 days of hot storage with cold S3 archival for P0 topics down to 24 hours of compacted storage for P3 topics. Access control lists isolate consumer teams so that service teams cannot inspect sensitive tables outside their domain.
              Monitor topic count growth, broker metadata size, and under-replicated partitions. Cap new topics using a Debezium allowlist to prevent runaway <code>CREATE TABLE</code> statements from spawning topics without review.
            </p>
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
          <section>
            <h3>Kafka Connect Control Plane</h3>
            <p>Kafka Connect REST APIs are operator-facing, making them ideal for showing how you provision connectors, inspect health, and pause or resume WAL consumption without restarting the pipeline.</p>
            <CodeBlock language="http" code={kafkaApi} />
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
            <h3>Kafka Topic Layout</h3>
            <CodeBlock language="text" code={`Topic per table (recommended):
  pg-server1.public.orders     -> partitioned by PK hash
  pg-server1.public.users      -> partitioned by PK hash

Key: serialized primary key (same row -> same partition -> ordering)
Value: Debezium change event envelope (before, after, source, op)`} />
          </section>
          <section>
            <h3>Connect Offset Storage</h3>
            <CodeBlock language="text" code={`Topic: __connect_offsets (25 partitions, compacted)
Key: ["pg-ecommerce-connector", {"server": "pg-server1"}]
Value: {"lsn": 987654321, "txId": 12345678}

On restart: reads last offset -> resumes WAL from that LSN`} />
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
          <section>
            <h3>Slot WAL Accumulation: The Primary Operational Risk</h3>
            <CodeBlock language="text" code={slotWalAccumulation} />
          </section>

          <ContentTable headers={["Concern", "Solution"]} rows={[
            { concern: "Debezium crash", solution: "Restart connector, read last recorded offset, and resume from the saved WAL position" },
            { concern: "Source DB failure", solution: "Debezium reconnects while WAL is retained on the source until consumed" },
            { concern: "Kafka broker failure", solution: "Replication factor 3 with min.ISR 2 ensures events survive any single broker failure" },
            { concern: "Schema change (DDL)", solution: "Detects DDL changes, registers a new schema version, and verifies backward compatibility" },
            { concern: "Duplicate events", solution: "Key Kafka messages by primary key for log compaction, and use upserts on downstream consumers" },
            { concern: "Ordering violation", solution: "Partition by primary key so all changes for the same row land on the same partition in strict order" },
          ]} />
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
            <h3>CDC vs Dual Writes vs Polling</h3>
            <CodeBlock language="text" code={cdcVsOthers} />
          </section>

          <section>
            <h3>Multi-Region CDC</h3>
            <CodeBlock language="text" code={`Primary DB (us-east) -> Debezium -> Kafka -> MirrorMaker -> Kafka (eu-west)
Latency: DB change to EU consumer = ~200ms`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Debezium reads DB transaction log (8 min)</li>
                <li>One Kafka topic per table (9 min)</li>
                <li>At-least-once delivery (8 min)</li>
              </ul>
            </li>
              <li>Explain CDC as reading the database transaction log such as PostgreSQL WAL or MySQL binlog rather than relying on polling or dual writes. For database internals, see <Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">Relational Database Engine (PostgreSQL)</Link>.</li>
              <li>Cover exactly-once delivery to downstream sinks via idempotent consumers and offset tracking.</li>
              <li>Discuss schema evolution: additive changes are safe, while column renames or deletions require coordinated multi-phase migrations.</li>
              <li>Mention ordering guarantees per partition key when fanning out to downstream consumers like a <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link> or cache invalidation layer.</li>
              <li>Cover lag monitoring and backfill strategy when adding a new downstream consumer.</li>
              <li>Common pitfall: application-level dual writes to the database and search index guarantee data inconsistency when partial failures occur.</li>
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
          <section>
            <h3>Log Mining vs Query Polling vs Dual Write</h3>
            <CodeBlock language="text" code={`Approach           Latency         DB Impact              Completeness
-------------------------------------------------------------------------
Log Mining         Milliseconds    Minimal (read-only)    100% captures DELETEs,
(Debezium/WAL)                     Replication slot lag   UPDATEs, and INSERTs
                                   risk if consumer stalls in strict commit order

Query Polling      Seconds to min  Adds SELECT load        Misses DELETEs,
(WHERE updated_at  (poll interval) on hot tables           misses rows updated
 > last_seen)                                              twice within gap

Dual Write         Milliseconds    App-side complexity     Inconsistent if app
(App -> DB + Kafka)                Two network calls       crashes after DB
                                                           write but before Kafka`} />
          </section>

          <section>
            <h3>Exactly-Once Delivery: When It Matters</h3>
            <p>Exactly-once delivery is critical for financial ledgers, inventory decrement workflows, and outbound email dispatches. In contrast, it is optional for aggregate analytics counters, search index updates, and background cache warming.</p>
            <p>Common mitigation techniques include natural idempotency (such as Elasticsearch upserts and Redis SET operations), deduplication tables keyed by transaction ID, and transactional Kafka producer semantics.</p>
          </section>

          <section>
            <h3>Schema Evolution in a Live Pipeline</h3>
            <p>A safe multi-phase rollout proceeds in four ordered steps: first, add the column as nullable with no default in the source database; second, deploy updated consumer code capable of handling both schema variants; third, deploy writers that populate the new field; and fourth, apply a NOT NULL constraint after backfilling existing rows. All schema validation failures must route to a Dead Letter Queue so that messages are never silently dropped.</p>
          </section>
        </div>
      ),
    },
  ],
};
