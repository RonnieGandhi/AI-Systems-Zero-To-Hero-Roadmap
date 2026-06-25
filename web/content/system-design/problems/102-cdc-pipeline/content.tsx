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
  Every transaction → WAL entry before data pages modified
  WAL is the source of truth for replication

Logical Replication (PostgreSQL 10+):
  1. Create PUBLICATION: CREATE PUBLICATION my_pub FOR TABLE orders, users;
  2. Debezium creates a REPLICATION SLOT
  3. Debezium reads decoded WAL changes via replication protocol
  4. Each change decoded into: {table, op, before, after, source_metadata}

Replication slot guarantees:
  PostgreSQL retains WAL segments until Debezium confirms consumption
  ? No changes are ever lost
  → BUT: if Debezium is down too long → WAL accumulates → disk fills up
  → Monitor: pg_replication_slots → confirmed_flush_lsn lag

Zero impact on production:
  Debezium reads the WAL (written anyway for crash recovery)
  No extra queries, no triggers, no polling. CPU impact: < 1%.`;

const snapshotBootstrap = `Problem: When a CDC connector starts, table already has 100M rows.

Debezium Snapshot Flow:
  1. LOCK table (briefly) for consistent snapshot position
  2. Read entire table with SELECT * (chunked by PK for large tables)
  3. UNLOCK table (total lock time: < 1 second)
  4. Switch to streaming mode: read WAL from snapshot position

For very large tables (billions of rows):
  Incremental snapshot (Debezium 1.6+):
  - No global table lock
  - Reads table in chunks (WHERE id BETWEEN 1 AND 10000)
  - Interleaves snapshot reads with streaming reads
  - Can take hours but never locks the table`;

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
  3. Schema Registry: compatibility check → v2 compatible → registered
  4. New events have discount field; old events do not
  5. No pipeline restart needed

Problematic DDL (breaks compatibility):
  ALTER TABLE orders DROP COLUMN status → BACKWARD incompatible
  Schema Registry REJECTS → Debezium pauses with error

Safe schema changes:
  Add optional field with default ?
  Rename field (with Avro alias) ?
  Remove required field ?
  Change field type ?`;

const exactlyOnce = `Source → Kafka: Debezium + Kafka acks=all → at-least-once (idempotent via PK key)

Kafka → Sink:
  Elasticsearch: upsert by doc_id = PK → naturally idempotent
  PostgreSQL: INSERT ON CONFLICT (pk) DO UPDATE → idempotent
  S3: Flink exactly-once file sink
  Redis: SET key value → idempotent

Net effect: exactly-once semantics without distributed transactions
The pattern: at-least-once delivery + idempotent consumers = exactly-once`;

const outboxPattern = `Problem: Application needs to emit a DOMAIN EVENT (not just a row change)
  CDC captures: "order.status changed from 'pending' to 'shipped'"
  But you need: "OrderShipped event with tracking_number, carrier"

Solution: Outbox Pattern
  1. In SAME database transaction:
     UPDATE orders SET status='shipped' WHERE id=42;
     INSERT INTO outbox (aggregate_type, aggregate_id, event_type, payload)
       VALUES ('order', '42', 'OrderShipped', '{"tracking":"1Z999"}');
  2. Debezium CDC on outbox table → rich domain events to Kafka
  3. Background cleaner: DELETE FROM outbox WHERE created_at < NOW() - INTERVAL '1 hour';

Transactional guarantee: event is produced IF AND ONLY IF business action committed`;

const cdcVsOthers = `| Approach | How | Pros | Cons |
|---|---|---|---|---|
| CDC (log-based) ? | Read database WAL | Zero impact, complete, ordered, real-time | Operational complexity |
| Dual writes | App writes to DB + Kafka | Simple | Race condition: DB succeeds, Kafka fails |
| Outbox pattern | App writes to outbox → CDC on outbox | Transactional consistency | Extra table, cleanup needed |
| Polling (query) | SELECT WHERE updated_at > last_poll | Simple | Misses deletes, not real-time, adds DB load |

CDC wins for: real-time sync, search index, cache invalidation, analytics pipeline,
event-driven microservices, CQRS read model updates`;

const slotWalAccumulation = `Problem: Debezium is down for 6 hours → PostgreSQL retains 6 hours of WAL → disk full
  ? PRODUCTION DATABASE DOWN

Mitigations:
  1. Monitor: pg_stat_replication_slots → confirmed_flush_lsn lag
     Alert if lag > 1 GB or 1 hour
  2. max_slot_wal_keep_size = 100GB (PG 13+) → auto-invalidate slot
     Debezium detects invalidation → triggers new snapshot automatically
  3. Heartbeat table: Debezium writes every 30s ? advances WAL position
  4. PagerDuty alert if connector status != RUNNING for > 5 minutes`;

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

GET    /connectors                    → List connectors
GET    /connectors/{name}/status      → Connector health
POST   /connectors/{name}/restart     → Restart connector
PUT    /connectors/{name}/pause       → Stop reading WAL
PUT    /connectors/{name}/resume      → Resume from last position`;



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
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Change Data Capture (CDC) Pipeline.",
    "clarifyingQuestions": [
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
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
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Consumer lag and state backend size — partition skew leaves hot keys processing 10× events while others idle. Checkpoint duration exceeds interval, so recovery never catches up. Fix: rebalance partitions, increase parallelism on hot operators, tune RocksDB compaction, and alert on lag p99 before SLO breach.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For cdc pipeline: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    },
    {
      "question": "What would you monitor, and what page would you at 2am?",
      "answer": "Golden signals tied to user impact for cdc pipeline: p99 latency on core API, 5xx rate, queue consumer lag, cache hit ratio, error budget burn. Page when: p99 > 2× SLO for 5min OR error rate > 0.5% OR lag > 120s. First action: rollback/canary halt before deep debugging. Runbook links from alert annotation.",
      "level": "staff"
    },
    {
      "question": "What would you do differently if you had 10× the budget? 1/10th?",
      "answer": "10×: managed services, multi-region, dedicated ML/features, higher replication factor. 1/10th: monolith, single region, async where possible, accept eventual consistency on non-critical paths.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core cdc pipeline flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: DB change → consumer in &lt; 5 seconds (p99)</li>
          <li><strong>High Throughput</strong>: 100K+ changes/sec from a single source</li>
          <li><strong>Zero Impact on Source</strong>: No performance degradation of production DB</li>
          <li><strong>Effectively-once delivery</strong>: At-least-once CDC with idempotent sinks and offset deduplication: no duplicate downstream effects</li>
          <li><strong>Durability</strong>: No change event lost: every committed transaction captured</li>
          <li><strong>Schema Resilient</strong>: Handle DDL changes without manual intervention</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>How Log-Based CDC Works</h3>
            <CodeBlock language="text" code={logBasedCdc} />
          </section>

          <section>
            <h3>Initial Snapshot + Streaming</h3>
            <CodeBlock language="text" code={snapshotBootstrap} />
          </section>

          <section>
            <h3>Change Event Format (Debezium Envelope)</h3>
            <CodeBlock language="json" code={cdcEvent} />
          </section>

          <section>
            <h3>Schema Evolution Without Downtime</h3>
            <CodeBlock language="text" code={schemaEvolution} />
          </section>

          <section>
            <h3>Exactly-Once End-to-End</h3>
            <CodeBlock language="text" code={exactlyOnce} />
          </section>

          <section>
            <h3>Outbox Pattern</h3>
            <CodeBlock language="text" code={outboxPattern} />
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
  pg-server1.public.orders     → partitioned by PK hash
  pg-server1.public.users      → partitioned by PK hash

Key: serialized primary key (same row → same partition → ordering)
Value: Debezium change event envelope (before, after, source, op)`} />
          </section>
          <section>
            <h3>Connect Offset Storage</h3>
            <CodeBlock language="text" code={`Topic: __connect_offsets (25 partitions, compacted)
Key: ["pg-ecommerce-connector", {"server": "pg-server1"}]
Value: {"lsn": 987654321, "txId": 12345678}

On restart: reads last offset → resumes WAL from that LSN`} />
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
            <h3>Slot WAL Accumulation: The #1 Operational Risk</h3>
            <CodeBlock language="text" code={slotWalAccumulation} />
          </section>

          <ContentTable headers={["Concern", "Solution"]} rows={[
            { concern: "Debezium crash", solution: "Restart → reads last offset → resumes from WAL position" },
            { concern: "Source DB failure", solution: "Debezium reconnects; WAL retained until consumed" },
            { concern: "Kafka broker failure", solution: "RF=3, min.ISR=2; events survive any single broker failure" },
            { concern: "Schema change (DDL)", solution: "Detects DDL → new schema version → backward compatible" },
            { concern: "Duplicate events", solution: "Kafka key = PK → log compaction; consumers use upsert" },
            { concern: "Ordering violation", solution: "Partition by PK → all changes for same row → strict order" },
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
            <CodeBlock language="text" code={`Primary DB (us-east) → Debezium → Kafka → MirrorMaker → Kafka (eu-west)
Latency: DB change → EU consumer = ~200ms`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Explain CDC as reading database transaction log (WAL/binlog) — not polling or dual writes.</li>
              <li>Cover exactly-once delivery to downstream sinks via idempotent consumers and offset tracking.</li>
              <li>Discuss schema evolution: additive changes safe, column renames/deletes need careful migration.</li>
              <li>Mention ordering guarantees per partition key when fanning out to search index or cache invalidation.</li>
              <li>Cover lag monitoring and backfill strategy when adding a new downstream consumer.</li>
              <li>Common pitfall: application-level dual write to DB and search index — inconsistency on partial failure is guaranteed.</li>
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
Log Mining         Milliseconds    Minimal (read-only)    100% — DELETEs,
(Debezium/WAL)                     Replication slot lag   UPDATEs, INSERTs
                                   risk if consumer stalls captured in order

Query Polling      Seconds–min     Adds SELECT load        Misses DELETEs,
(WHERE updated_at  (poll interval) on hot tables           misses rows updated
 > last_seen)                                              twice within gap

Dual Write         Milliseconds    App-side complexity     Inconsistent if app
(App → DB + Kafka)                 Two network calls       crashes after DB
                                                            write but before Kafka`} />
          </section>

          <section>
            <h3>Exactly-Once Delivery: When It Matters</h3>
            <p>Critical: financial ledger, inventory decrement, email sends. Optional: analytics counters, search index updates, cache warming.</p>
            <p>Techniques: Natural idempotency (Elasticsearch upsert, Redis SET), Dedup table, Kafka Transactions.</p>
          </section>

          <section>
            <h3>Schema Evolution in a Live Pipeline</h3>
            <p>Safe multi-phase: (1) Add column nullable, no default. (2) Deploy consumer code handling both schemas. (3) Deploy writers. (4) After backfill, add NOT NULL. Dead Letter Queue for schema failures: never silently drop.</p>
          </section>
        </div>
      ),
    },
  ],
};
