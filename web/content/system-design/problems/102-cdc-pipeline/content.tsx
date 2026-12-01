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
  { metric: "Changes / day (all sources)", calculation: "500K x 86400", value: "43.2 Billion" },
  { metric: "Changes / sec (all sources)", calculation: "43.2B ÷ 86400", value: "500K" },
  { metric: "Average changes / sec per source", calculation: "500K ÷ 100", value: "~5K" },
  { metric: "Avg change event size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Throughput", calculation: "500K x 500 bytes", value: "250 MB/sec" },
  { metric: "Kafka logical retention (7 days)", calculation: "250 MB/sec x 604800 sec", value: "~150 TB" },
  { metric: "Kafka replica storage (RF=3)", calculation: "150 TB x 3", value: "~450 TB before filesystem and recovery headroom" },
  { metric: "Kafka topics (one per table)", calculation: "Given (assumption documented in value)", value: "5,000" },
];

const logBasedCdc = `PostgreSQL Write-Ahead Log (WAL):
  Every transaction writes WAL before data pages are modified
  WAL is the source log from which logical replication decodes committed changes

Logical Replication (PostgreSQL 10+):
  1. Create PUBLICATION: CREATE PUBLICATION my_pub FOR TABLE orders, users;
  2. Debezium creates a REPLICATION SLOT
  3. Debezium reads decoded WAL changes through the replication protocol
  4. Each row change is decoded into: {table, op, before, after, source_metadata}

Replication slot behavior:
  PostgreSQL retains WAL required by the slot while the slot remains valid and the required WAL has not been removed
  This protects the connector from missing retained WAL during an outage, but it is not an unconditional data-loss guarantee if the slot is invalidated or required WAL is removed
  Caution: A stalled connector can cause WAL growth and exhaust source disk space
  Monitor: pg_replication_slots restart_lsn and confirmed_flush_lsn lag

Source impact:
  Ongoing CDC reads the transaction log instead of repeatedly querying source tables
  Initial snapshots do query source tables, so snapshot concurrency and timing must be controlled
  Source CPU and I/O impact depend on transaction rate, row width, schema, decoding, and snapshot workload

Delete example:
  UPDATE: before={...}, after={...}, op="u"
  DELETE: before={...}, after=null, op="d"
  A PostgreSQL table's REPLICA IDENTITY controls which old column values are available for UPDATE and DELETE events
  DEFAULT normally provides the previous primary key values, whereas FULL provides the previous row image
  A delete can be followed by a Kafka tombstone when the connector is configured to emit tombstones`

const snapshotBootstrap = `Problem: When a CDC connector starts, the source table already has 100M rows.

Debezium initial snapshot flow:
  1. Start a transaction using the configured snapshot isolation level
  2. Record the current database log position
  3. Scan the captured tables and emit READ events
  4. Finish the snapshot and record successful snapshot completion
  5. Continue streaming changes from the recorded log position so updates committed during the snapshot are not omitted

Important:
  Snapshot locking and isolation depend on connector settings
  The snapshot itself performs source table reads, so it adds bounded read load
  A connector that fails before snapshot completion can restart the snapshot

For very large tables (billions of rows):
  Incremental snapshot:
  - Reads tables in chunks
  - Interleaves snapshot chunk processing with live streaming
  - Deduplicates snapshot rows against overlapping streamed changes
  - Runs without requiring one long table wide blocking operation`

const cdcEvent = `{
  "schema": {...},
  "payload": {
    "before": { "id": 42, "status": "pending", "amount": 99.99 },
    "after": { "id": 42, "status": "completed", "amount": 99.99 },
    "source": {
      "connector": "postgresql",
      "db": "ecommerce", "table": "orders",
      "lsn": 987654321, "ts_ms": 1710403200000,
      "txId": 12345678
    },
    "op": "u",
    "transaction": {
      "id": "12345678:987654000",
      "total_order": 7,
      "data_collection_order": 2
    },
    "ts_ms": 1710403200050
  }
}`;

const schemaEvolution = `Scenario: ALTER TABLE orders ADD COLUMN discount DECIMAL(10,2);

What happens:
  1. The source database applies the DDL
  2. Debezium refreshes the captured table schema as needed and updates the emitted record schema
  3. If a Schema Registry backed converter is configured, the new serialized schema is checked for compatibility
  4. New events carry the evolved schema while older events remain readable under the configured compatibility policy
  5. No connector restart is required for a compatible additive change

Important limitation:
  PostgreSQL logical decoding does not emit generic DDL change events to consumers
  Schema metadata refresh and Schema Registry compatibility are separate concerns
  A breaking DDL change must be coordinated with downstream consumers

Safer schema changes:
  Add a nullable or optional field: Usually compatible when the reader can handle its absence
  Remove a field: Compatibility depends on the configured schema evolution policy and consumer behavior
  Rename a field: Treat as a coordinated migration unless the downstream schema layer explicitly supports aliases
  Change a field type: Usually breaking unless the schema format and compatibility policy explicitly permit the widening
  Destructive changes should be deployed in phases so old and new consumers can coexist
  A compatibility check validates serialized schema evolution. It does not replace application level rollout testing`

const exactlyOnce = `Baseline source to Kafka semantics:
  Debezium provides at least once delivery by default
  Keying a record by primary key does NOT deduplicate updates because multiple valid updates can share the same key

Kafka to sink:
  Elasticsearch: upsert by stable source key, guarded by source version or LSN when an older replay could otherwise overwrite newer state
  PostgreSQL: INSERT ... ON CONFLICT is idempotent when the sink applies the full current state or uses a source version guard for ordered updates
  S3 / Parquet: exactly once file output depends on the processing engine and sink implementation. Replay can create duplicate logical records unless the sink uses commit semantics or deterministic file generation
  Redis: SET of the same versioned value is idempotent, but counters and compare-and-set updates require explicit deduplication or version checks
  ClickHouse: use a schema and table engine that support replay-safe replacement or deduplication, and retain the source version or event identity needed to reconcile late or repeated changes

Net effect:
  Use the term effectively once per sink when the sink is idempotent and replay safe
  Do not claim one global exactly once guarantee across Kafka, databases, object storage, Redis, and external systems without coordinated transactional integration`

const outboxPattern = `Problem: The application needs to emit a DOMAIN EVENT rather than only a raw row change
  CDC captures: "order.status changed from 'pending' to 'shipped'"
  Downstream consumers instead need: "OrderShipped event with tracking_number and carrier"

Solution: Outbox Pattern
  1. In the SAME database transaction:
     UPDATE orders SET status='shipped' WHERE id=42;
     INSERT INTO outbox (aggregate_type, aggregate_id, event_type, payload)
       VALUES ('order', '42', 'OrderShipped', '{"tracking":"1Z999"}');
  2. Debezium CDC on the outbox table emits rich domain events to Kafka
  3. Cleanup removes outbox rows only after CDC has safely advanced past them and the configured safety window has elapsed

Transactional guarantee:
  The outbox row exists if and only if the business transaction commits
  Emission to Kafka is asynchronous and normally at least once, so consumers must remain idempotent`

const cdcVsOthers = `| Approach | How | Pros | Cons |
|---|---|---|---|
| CDC (log based) | Read database WAL or binlog | Low ongoing source query load, captures committed DML changes, ordered per key | Operational complexity |
| Dual writes | App writes to DB + Kafka | Simple | Race condition: DB succeeds, Kafka fails |
| Outbox pattern | App writes to outbox, CDC reads outbox | Transactional consistency | Extra table, cleanup needed |
| Polling (query) | SELECT WHERE updated_at > last_poll | Simple | Misses deletes, adds DB load, and introduces polling latency |

CDC is usually a strong fit for real time synchronization, search index updates, cache invalidation, analytics pipelines,
event driven microservices, and CQRS read model updates`;

const slotWalAccumulation = `Problem: Debezium is down for 6 hours, causing PostgreSQL to retain 6 hours of WAL until disk fills up.
  Critical: Production database runs out of disk space.

Mitigations:
  1. Monitor: pg_replication_slots restart_lsn and confirmed_flush_lsn lag
     Alert on lag that threatens the source disk budget or the recovery window
  2. max_slot_wal_keep_size = 100GB (PostgreSQL 13+)
     This limits how far a slot can fall behind before required WAL may be removed, which can invalidate the slot
     If required WAL is removed and the slot becomes invalid, recover with a new consistent snapshot rather than blindly advancing to the current LSN
  3. heartbeat.interval.ms: emit periodic heartbeat records so the connector can advance its acknowledged WAL position when captured tables are quiet
     Optional heartbeat.action.query can update a heartbeat table when the source configuration requires it
  4. PagerDuty alert if connector status != RUNNING for more than 5 minutes`

const kafkaApi = `POST /connectors
{
  "name": "pg-ecommerce-connector",
  "config": {
    "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
    "database.hostname": "pg-primary.internal",
    "database.port": "5432",
    "database.dbname": "ecommerce",
    "database.user": "debezium",
    "database.password": "<provided by secret manager>",
    "topic.prefix": "pg-server1",
    "plugin.name": "pgoutput",
    "publication.name": "my_pub",
    "table.include.list": "public.orders,public.users",
    "column.exclude.list": "public.users.ssn",
    "slot.name": "debezium_ecommerce",
    "snapshot.mode": "initial"
  }
}

GET  /connectors
GET  /connectors/{name}/status
POST /connectors/{name}/restart
PUT  /connectors/{name}/pause
PUT  /connectors/{name}/resume`;



const commonApiErrors = buildApiErrors(["queue"], []);
export const content: ProblemContent = {
  slug: "102-cdc-pipeline",
  quickCard: {
    kind: "hld",
    archetype: "Log based change capture where Debezium tails each source WAL into per-table Kafka topics, and replay safe sinks turn at least once delivery into effectively once.",
    decisions: [
      { choice: "Debezium on the transaction log, not polling or dual writes", why: "Polling misses deletes and adds query load. Dual writes diverge when Kafka fails after the DB commit." },
      { choice: "One Kafka topic per table, partitioned by primary key", why: "Per key ordering holds while the key is stable. A primary key update arrives as a delete plus a create." },
      { choice: "Avro with a schema registry compatibility policy", why: "Nullable column adds flow through, while renames and type changes need a coordinated multi phase rollout." },
      { choice: "Idempotent sink upserts guarded by source LSN", why: "An older replay cannot overwrite newer state, so each sink is effectively once without a global transaction." },
      { choice: "Transactional outbox for domain events", why: "The outbox row commits with the business write, so an `OrderShipped` event exists if and only if the transaction commits." },
    ],
    numbers: [
      { label: "changes per second, all sources", value: "500K" },
      { label: "Kafka throughput", value: "250 MB/sec" },
      { label: "Kafka logical retention for 7 days", value: "~150 TB" },
      { label: "ongoing CDC latency target", value: "< 5 seconds p99" },
    ],
    failures: [
      { what: "Connector down for hours and WAL fills the source disk", fix: "Alert on slot lag, cap with `max_slot_wal_keep_size`, send heartbeats, and re-snapshot if the slot is invalidated." },
      { what: "Connector stalls after a database failover", fix: "Verify slot and WAL continuity, use a synchronized failover slot, else take a fresh consistent snapshot and reconcile sinks." },
      { what: "A schema change breaks a downstream consumer", fix: "Halt the rollout, ship consumers that read both versions, then revalidate the registry policy before continuing." },
    ],
    followUps: [
      "How do you backfill a new sink without disturbing live consumer groups?",
      "Traffic grows 10x and one hot table dominates. What breaks first?",
      "How do you bootstrap a table with billions of rows without a long blocking snapshot?",
    ],
  },
  category: "data-analytics",
  difficulty: "hard",
  companies: ["Netflix", "Stripe", "LinkedIn", "Uber"],
  apiErrorDomains: ["queue"],
  relatedConcepts: ["19-event-sourcing-and-cqrs", "18-kafka-architecture-and-guarantees", "30-microservices-patterns-strangler-saga-outbox", "20-stream-processing-basics"],
  seniorDepth: {
    "slug": "102-cdc-pipeline",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Debezium reads DB transaction log. One Kafka topic per table. At-least-once delivery.",
      "arch50": "100 source DBs, 5K tables, 500K changes/sec, 250 MB/sec throughput.",
      "arch75": "Schema registry, replay safe sinks, supported exactly once sink or Kafka transactional paths, 150 TB Kafka retention, lag monitoring."
    },
    "preamble": {
      "prompt": "Design a CDC pipeline capturing changes from 100 source databases (5,000 tables) at 500K changes/sec (250 MB/sec), publishing to Kafka with schema evolution support and 150 TB retention.",
      "clarifyingQuestions": [
        { "question": "Log based CDC (Debezium) or query based timestamp polling?", "why": "Log based capture observes committed row changes without repeated source queries. Polling can miss deletes and adds recurring query load." },
        { "question": "One Kafka topic per table or per database?", "why": "5,000 topics (one per table) enables independent consumer scaling but increases Kafka metadata overhead." },
        { "question": "Schema evolution strategy: Avro with a registry or schemaless JSON?", "why": "An additive column change must not break downstream consumers. A schema registry provides explicit compatibility checks." },
        { "question": "Delivery guarantee: at least once or exactly once to sinks?", "why": "At least once is simpler. Exactly once requires sink idempotency, version checks, or transactional integration." }
      ],
      "inScope": [
        "End-to-end CDC pipeline flows and API contracts",
        "High-level architecture with major components",
        "Data model and storage choices with rationale",
        "Capacity estimation with shown math",
        "Primary failure modes and mitigations"
      ],
      "outOfScope": [
        "Full analytics warehouse modeling (dbt/Star schema)",
        "Global exactly once side effects across all downstream consumers",
        "Building Kafka from scratch"
      ],
      "assumptions": [
        "Baseline scale is 100 source databases, 5,000 tables, 500K changes/sec, 500 byte average events, and 7 day Kafka retention",
        "The baseline traffic is uneven, so hot source databases and tables must be sized independently rather than relying only on the 5K changes/sec average per database",
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How does Debezium capture changes without adding polling load?", "answer": "Invariant: ongoing CDC reads the database transaction log such as PostgreSQL WAL or MySQL binlog rather than repeatedly querying source tables. One connector per source DB is the baseline. 500K changes/sec across 100 databases averages ~5K changes/sec per database, although production capacity must account for skew. Initial snapshots do issue source reads, so the zero polling statement applies to the ongoing capture path rather than bootstrap.", "level": "senior" },
      { "question": "How do you handle schema evolution across 5,000 tables?", "answer": "Invariant: compatible DDL must not break downstream consumers. Use a schema registry with an explicit compatibility policy and deploy additive changes before writers depend on them. PostgreSQL logical decoding does not itself emit generic DDL events, so treat source schema change detection, Debezium schema refresh, and registry validation as separate responsibilities. Destructive changes require coordinated consumer migration. Approximately 10 schema updates/day is manageable only with automated validation and ownership rules.", "level": "senior" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Hot source tables and their Kafka partitions become the first bottleneck when 500K changes/sec becomes 5M. Do not assume adding partitions solves a single hot key. Increase partitions for hot topics where partition parallelism can help, scale consumer groups, and verify that the primary key distributes load. For a genuinely hot key, shard the application key only when the ordering requirement permits it. Alert on consumer lag > 60s per topic.", "level": "senior" },
      { "question": "How do you roll out a schema or API change without downtime?", "answer": "Run a schema registry compatibility check before registration. Phase 1: add a nullable column in the source DB. Phase 2: Debezium captures the new column and the registry accepts the compatible schema. Phase 3: consumers update to read the new field. Phase 4: make the column NOT NULL after backfilling existing rows. Rollback: revert consumers to the previous schema while the compatibility policy still permits both versions.", "level": "staff" },
      { "question": "What would you monitor, and what page would you at 2am?", "answer": "Page when consumer lag exceeds 120s for any topic, the Debezium connector is not RUNNING, source WAL usage threatens the disk budget, or event throughput drops by more than 50%. After failover, first verify replication slot validity and LSN continuity. If required WAL is missing, recover from a new consistent snapshot rather than blindly resetting to the current LSN. Monitor 500K events/sec throughput, 250 MB/sec bandwidth, lag per topic, source slot lag, snapshot progress, and connector heartbeat.", "level": "staff" },
      { "question": "What would you do differently if you had 10x the budget? 1/10th?", "answer": "10x: stronger replay guarantees with Kafka transactions where applicable, idempotent writes, dedicated Kafka clusters per source region, and real time schema validation. 1/10th: query based polling (5-min lag), single Kafka cluster, no schema registry (schemaless JSON).", "level": "staff" }
    ],
    "evolution": [
      { "phase": "Phase 1: Polling-based CDC", "description": "Timestamp-based polling every 5 min. Misses deletes. Single Kafka cluster.", "components": ["Polling workers", "Kafka cluster", "Basic consumers"], "trigger": "5-min lag is unacceptable and deletes are not captured" },
      { "phase": "Phase 2: Log based CDC at scale", "description": "Debezium connectors for 100 DBs, 5K topics, 500K changes/sec. Schema registry.", "components": ["Debezium connectors", "Kafka (5K topics)", "Avro schema registry", "Consumer groups"], "trigger": "Consumer lag exceeds 60s or logical retained event data exceeds 150 TB" },
      { "phase": "Phase 3: Enterprise CDC platform", "description": "Replay safe sinks, cross region replication, automated schema migration, self service connector provisioning, and source lineage tracking.", "components": ["Replay safe sink framework", "Cross-region Kafka mirroring", "Self-service connector API", "Data lineage tracking"], "trigger": "Downstream consumers require stronger replay guarantees, cross region recovery, or platform self service" }
    ],
    "operational": {
      "slos": [
        { "metric": "Ongoing CDC latency", "target": "< 5 seconds p99", "rationale": "500K changes/sec, with downstream analytics needing near real time data. Initial snapshots are tracked separately from steady state streaming." },
        { "metric": "Consumer lag", "target": "< 60 seconds per topic", "rationale": "Lag above 60s triggers scale out. Lag above 120s pages on call." },
        { "metric": "Event delivery", "target": "At-least-once under configured recovery assumptions", "rationale": "Kafka retention is 7 days, and replay is available after connector or consumer failure while the required source log and offsets remain recoverable" },
        { "metric": "Connector uptime", "target": "99.9% per source database", "rationale": "100 connectors mean connector downtime can create downstream freshness gaps." }
      ],
      "incidents": [
        { "scenario": "Debezium connector stalls after DB failover", "detection": "Connector status STALLED, lag growing, no events from the affected database, or replication slot or LSN continuity is broken", "mitigation": "Check whether the slot and required WAL remain valid. For PostgreSQL, use a synchronized failover slot when configured. If the old WAL position is unavailable on the new primary, perform a fresh consistent snapshot, reconcile downstream state, and alert on connector heartbeat miss" },
        { "scenario": "Schema change breaks downstream consumer", "detection": "Consumer deserialization errors spike, the registry compatibility check fails, or a consumer cannot decode the evolved schema", "mitigation": "Stop further incompatible rollout, preserve the source change, deploy consumers that understand both versions, then revalidate the registry policy before continuing. Do not assume PostgreSQL logical decoding itself supplied a generic DDL event." },
        { "scenario": "Kafka disk full from retention growth", "detection": "Broker disk > 90% and logical retention is approaching 150 TB", "mitigation": "Reduce retention for low-priority event topics, add brokers or storage, move eligible retained topics to configured tiered storage, and archive data before capacity becomes critical. Do not use compaction as a substitute for retention on append only event streams where every event matters." }
      ],
      "costDrivers": ["Kafka logical retention (150 TB for 7 days, ~450 TB raw replica storage at RF=3)", "Debezium connector compute (100 connectors)", "Schema registry infrastructure", "Cross-region replication bandwidth"],
      "multiRegion": "CDC connectors run near the source DB and read the local change log. Kafka topics replicate cross region for global consumers. Replication is asynchronous, so regional consumer checkpoints and failover offsets must be reconciled before recovery workloads resume. Schema registry can be centralized with caching at regional consumers."
    }
  },
  title: "Design a Change Data Capture (CDC) Pipeline",
  order: 102,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which source databases you are capturing from and whether downstream consumers need exactly once side effects or can tolerate at least once delivery with replay safe sinks. Schema evolution, transaction boundaries, source log retention, and the initial snapshot strategy are common staff follow ups, so establish those assumptions before drawing Kafka.</p>
          <ul>
            <li><strong>Capture every INSERT, UPDATE, DELETE</strong> from source databases in real time</li>
            <li><strong>Propagate changes</strong> to downstream consumers with &lt; 5 second latency</li>
            <li><strong>Maintain strict ordering</strong> of changes per row/primary key</li>
            <li><strong>Initial snapshot + ongoing incremental</strong> streaming</li>
            <li><strong>Schema evolution</strong>: handle column adds, renames, type changes</li>
            <li><strong>Multiple Sources</strong>: PostgreSQL, MySQL, MongoDB, SQL Server, Oracle</li>
            <li><strong>Multiple Sinks</strong>: Kafka, Elasticsearch, S3/Parquet, Redis, ClickHouse</li>
            <li><strong>Effectively Once Delivery</strong> via at least once capture plus replay safe, idempotent consumers and stable source identity</li>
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
          <p>Your interviewer will stress test source impact, per key ordering, transaction boundaries, replication slot WAL accumulation, snapshot recovery, and duplicate handling. Be explicit that ongoing CDC avoids polling while snapshots still read source tables and a stalled slot can consume source disk space.</p>
          <ul>
            <li><strong>Low Latency</strong>: Database change reaches the downstream consumer in under 5 seconds (p99). Initial snapshots are tracked separately from steady state streaming latency.</li>
            <li><strong>High Throughput</strong>: 100K+ changes/sec from a single source. A source that exceeds the throughput of one connector may require connector capable table splitting, source sharding, or a connector specific parallel capture strategy. This is connector and source engine dependent rather than a universal Debezium scaling rule.</li>
            <li><strong>Low Source Impact</strong>: Ongoing CDC reads the transaction log instead of polling source rows. Initial and incremental snapshots still add source read load and must be scheduled and throttled appropriately.</li>
            <li><strong>Effectively Once</strong>: At least once CDC combined with idempotent sink writes and replay safe versioning gives effectively once behavior per sink. External side effects such as payments or email still require destination specific idempotency or transactional controls.</li>
            <li><strong>Durability</strong>: Capture every committed change while the replication mechanism remains valid and the required source log is retained. A source failure beyond the documented recovery assumptions is a separate failure domain.</li>
            <li><strong>Schema Resilient</strong>: Compatible serialized schema changes can flow without breaking consumers when the compatibility policy and reader behavior support them. Breaking DDL changes require coordinated consumer rollout.</li>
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
          <p>Partition Kafka by primary key so per key ordering holds while the key mapping is stable. The baseline is 500K changes/sec across 100 source databases, so retention, topic metadata, hot tables, source log capacity, and connector CPU all matter to capacity planning.</p>
          <CapacityTable rows={capacityRows} />
          <p className="text-sm text-muted">The ~150 TB figure is raw retained payload for the stated 250 MB/sec stream over 7 days. Production sizing also needs replication, indexes and segment overhead, compression variance, recovery headroom, and the configured disk utilization limit.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Walk from left to right through the pipeline. Start with the source transaction log, move through the Debezium connector and <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka</Link> partitions, then finish with schema management and downstream sinks. Ongoing capture reads the transaction log instead of polling source tables, while snapshots still perform controlled source reads.</p>
          <p>Each PostgreSQL connector reads a replication slot on its source database. The slot keeps required WAL available while it remains valid, subject to the source disk budget. Partition Kafka by primary key so normal changes for one row land in one partition and per key ordering is preserved while the key mapping is stable. A primary key update is an important exception because the Kafka message key changes.</p>
          <p>Downstream sinks should be designed for replay. Elasticsearch upserts and PostgreSQL upserts need stable source identity and, for mutable records, source version checks so an older replay cannot overwrite newer state. S3 and other object stores need deterministic file naming or committed file protocols when stronger guarantees are required. At least once delivery plus replay safe consumers provides effectively once behavior per sink without requiring a global distributed transaction.</p>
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
          <section>
            <h3>How Log Based CDC Works</h3>
            <p>I start with log based CDC mechanics because the core design depends on reading the database transaction log without polling source rows. From there, the design moves through source connector differences, snapshot handoff, schema evolution, filtering, transaction boundaries, and the outbox pattern for domain events.</p>
            <p>Log based CDC captures INSERT, UPDATE, and DELETE changes from the database transaction log without recurring source table polling. Lead with WAL and binlog reading before comparing it with polling or dual writes.</p>
            <CodeBlock language="text" code={logBasedCdc} />
          </section>

          <section>
            <h3>Source Database Connector Differences</h3>
            <p>The overall pipeline is shared across database engines, but the change log and recovery mechanics differ by source.</p>
            <ContentTable
              headers={["Source", "Change Log", "Key Recovery Concern"]}
              rows={[
                { "Source": "PostgreSQL", "Change Log": "WAL + logical decoding", "Key Recovery Concern": "Replication slot retention and failover slot continuity" },
                { "Source": "MySQL", "Change Log": "Binlog", "Key Recovery Concern": "Binlog retention and GTID based recovery" },
                { "Source": "MongoDB", "Change Log": "Oplog / change stream", "Key Recovery Concern": "Resume token validity and oplog retention" },
                { "Source": "SQL Server", "Change Log": "Transaction log based CDC", "Key Recovery Concern": "Capture configuration and transaction log retention" },
                { "Source": "Oracle", "Change Log": "Redo based connector capture", "Key Recovery Concern": "Redo retention, privileges, and connector mode" }
              ]}
            />
          </section>

          <section>
            <h3>Kafka Connect Runtime and Task Scaling</h3>
            <p>Debezium normally runs inside a distributed Kafka Connect cluster. The REST API controls connector configuration, while workers execute connector tasks and store connector state in compacted internal Kafka topics. Scale workers for connector concurrency, but do not assume every source connector can split one database transaction log across arbitrary tasks without preserving source ordering.</p>
            <CodeBlock language="text" code={`Kafka Connect cluster:
  Connect Worker 1 ─┐
  Connect Worker 2 ─┼─> distributed worker pool
  Connect Worker N ─┘

Connector:
  PostgreSQL source
      ↓
  Debezium task(s)
      ↓
  Kafka topics

Internal state:
  connect-configs  → connector configuration
  connect-offsets  → source offsets / LSN positions
  connect-status   → connector and task status

Scaling rule:
  Add workers for more connectors and task capacity
  Increase source parallelism only when the connector preserves the required ordering semantics` } />
          </section>

          <section>
            <h3>Filtering, Masking, and Topic Routing</h3>
            <p>CDC platforms often need to remove sensitive fields, route tables into governed topic names, and apply lightweight record transformations before broad distribution. Keep transformations deterministic and make the source of truth remain the database log rather than the transformed stream.</p>
            <CodeBlock language="text" code={`Source change
  ↓
Debezium capture
  ↓
Column filtering / masking where policy allows
  ↓
Topic routing: cdc.<db>.<schema>.<table>
  ↓
Schema validation
  ↓
Kafka consumers / sinks

Rule:
  Do not treat a transformed topic as the canonical source of database history
  Preserve source identity and ordering metadata for replay and reconciliation` } />
          </section>

          <section>
            <h3>Retries, Quarantine, and Dead Letter Queues</h3>
            <p>CDC pipelines need a clear boundary between transient failures and permanently invalid records. Retry network and downstream availability failures with bounded backoff. Send non retriable serialization or contract violations to a quarantine topic with the original source identity, partition, offset, and failure reason so operators can repair the consumer and replay the record later.</p>

            <CodeBlock language="text" code={`
Processing:
  Kafka record
      ↓
  Validate / deserialize
      ↓
  Retry transient failure with bounded backoff
      ↓
  Success ───────────────> sink
      │
      └─ non retriable ──> quarantine / DLQ

DLQ record should retain:
  source topic + partition + offset
  table + primary key
  source LSN / transaction metadata
  schema version
  failure reason

Rule:
  Never silently drop a CDC record
  Keep the original event replayable after the defect is fixed` } />
          </section>

          <section>
            <h3>Initial Snapshot + Streaming</h3>
            <p>Every new connector must bootstrap existing rows before streaming. Explain the snapshot to streaming handoff and why incremental snapshots reduce the need for one long blocking operation on billion row tables.</p>
            <CodeBlock language="text" code={snapshotBootstrap} />
          </section>

          <section>
            <h3>Change Event Format (Debezium Envelope)</h3>
            <p>The Debezium envelope is what every downstream consumer deserializes, so walk through before, after, op, and source metadata to demonstrate a firm grasp of the event contract.</p>
            <CodeBlock language="json" code={cdcEvent} />
          </section>

          <section>
            <h3>Schema Evolution Without Downtime</h3>
            <p>Schema evolution is a staff level follow up that breaks naive pipelines, so explain Avro registry compatibility before describing what happens on ALTER TABLE ADD COLUMN vs DROP COLUMN.</p>
            <CodeBlock language="text" code={schemaEvolution} />
          </section>

          <section>
            <h3>Backfill and Replay Strategy</h3>
            <p>Backfills are common when adding a new sink or repairing a projection. Use a historical Kafka offset or Debezium snapshot to rebuild the sink, isolate backfill consumers from live consumer groups, and make the sink replay safe before allowing the rebuilt projection to become authoritative.</p>
            <CodeBlock language="text" code={`Backfill:
  1. Choose a source LSN, Kafka offset, or fresh snapshot boundary
  2. Start an isolated consumer group
  3. Rebuild the sink using idempotent upserts
  4. Compare counts / checksums against the source
  5. Replay the live delta after the chosen boundary
  6. Cut over only after reconciliation passes` } />
          </section>

          <section>
            <h3>Exactly Once: Scope and Patterns</h3>
            <p>Effectively once sink behavior can be achieved without two phase commit by combining at least once delivery with replay safe, idempotent sinks. Use Kafka transactions when the processing topology benefits from Kafka atomicity, but do not extend a Kafka transaction claim to unrelated external systems.</p>
            <CodeBlock language="text" code={exactlyOnce} />
          </section>

          <section>
            <h3>Transaction Boundaries and Primary Key Changes</h3>
            <p>Per key ordering is not the same as transaction ordering across multiple table topics. Enable Debezium transaction metadata when downstream logic needs transaction boundaries, and preserve the transaction identifier and event order when coordinating changes across topics. This is useful when a single source transaction updates several tables that feed independent Kafka topics. A primary key update also changes the Kafka message key. Debezium represents that change as a delete and create sequence, so consumers that depend on key based ordering must handle the transition explicitly.</p>
            <CodeBlock language="text" code={`Transaction A updates orders and order_items:
  BEGIN
  order row change      → topic orders
  item row change       → topic order_items
  END

Transaction metadata:
  Enable the connector's transaction metadata option when needed
  transaction.id
  total_order
  data_collection_order

Primary key change:
  old key → DELETE + tombstone
  new key → CREATE
  Debezium also carries headers that identify the new or old key for this transition

Design rule:
  Per key ordering is preserved only while the key and partition mapping remain stable
  Cross table atomicity requires transaction aware consumer logic or an outbox/domain event` } />
          </section>

          <section>
            <h3>Outbox Pattern</h3>
            <p>CDC alone captures row changes rather than domain events. That makes the <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Transactional Outbox Pattern</Link> essential for emitting rich business events atomically with the database write. Learn more about event streams in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>.</p>
            <CodeBlock language="text" code={outboxPattern} />
          </section>
          <section>
            <h3>Governance at 5,000 Topics</h3>
            <p>At 5,000 Kafka topics, metadata overhead and ACL sprawl become operational risks. Strict governance keeps the platform maintainable as teams self serve connectors.</p>
            <p>
              One Kafka topic per table across 100 databases yields approximately 5,000 topics, which is manageable but metadata heavy.
              Governance rules enforce the naming convention <code>cdc.{'{db}'}.{'{schema}'}.{'{table}'}</code>, ensure automatic registration in the schema registry, and categorize topics by priority tier, such as P0 for orders and P3 for audit logs.
              Retention tiers range from 7 days of hot storage with cold S3 archival for P0 event topics down to 24 hours for lower priority event topics. Compaction is reserved for reconstructable state topics rather than historical audit streams. Access control lists isolate consumer teams so that service teams cannot inspect sensitive tables outside their domain.
              Monitor topic count growth, broker metadata size, and under replicated partitions. Cap new topics using a Debezium allowlist to prevent uncontrolled <code>CREATE TABLE</code> statements from spawning topics without review.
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
            <p>Kafka Connect REST APIs are designed for operators, making them useful for showing how you provision connectors, inspect health, and pause or resume WAL consumption without restarting the pipeline.</p>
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
            <CodeBlock language="text" code={`Baseline: one topic per captured table:
  pg-server1.public.orders     -> partitioned by PK hash
  pg-server1.public.users      -> partitioned by PK hash

Key: serialized primary key, so the same row routes to the same partition while the key remains stable
Value: Debezium change event envelope containing before, after, source, op, and optional transaction metadata

Important edge case:
  Primary key update can change the message key
  Consumers must handle the old-key DELETE and new-key CREATE transition`} />
          </section>
          <section>
            <h3>Connect Offset Storage</h3>
            <CodeBlock language="text" code={`Distributed Kafka Connect stores connector state in internal Kafka topics:
  connect-offsets: compacted, replicated topic holding source connector offsets
  connect-configs: compacted, highly replicated topic holding connector configuration
  connect-status: compacted, replicated topic holding connector and task status

Example offset value:
  Key: ["pg-ecommerce-connector", {"server": "pg-server1"}]
  Value: {"lsn": 987654321, "txId": 12345678}

On restart: reads the saved connector offset and resumes from the corresponding WAL position when that WAL remains available`} />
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
            <h3>Source Log Capacity and Recovery Window</h3>
            <p>The source database has its own recovery window that is separate from Kafka retention. A seven day Kafka topic does not help if a stalled PostgreSQL logical slot loses the required WAL after the source exhausts its disk budget. Size the source log headroom for the expected outage and recovery time, then alert before the slot approaches its safe WAL limit.</p>
          </section>

          <section>
            <h3>Slot WAL Accumulation: The Primary Operational Risk</h3>
            <CodeBlock language="text" code={slotWalAccumulation} />
          </section>

          <ContentTable headers={["Concern", "Solution"]} rows={[
            { concern: "Debezium crash", solution: "Restart the connector, read the saved source offset, and resume from that position when the required source log remains available. Reprocessing after the last checkpoint must be safe downstream" },
            { concern: "Source DB failure", solution: "Reconnect to the promoted primary using a valid recovery position. For PostgreSQL, synchronized failover slots can preserve logical slot state when configured. If required WAL is unavailable, take a new consistent snapshot and reconcile the sink." },
            { concern: "Kafka broker failure", solution: "Replication factor 3 with min.insync.replicas=2 protects acknowledged events against a single broker failure when rack aware placement and clean leader election are maintained" },
            { concern: "Schema change (DDL)", solution: "Refresh captured schema metadata and validate serialized schema compatibility where Schema Registry is configured. Breaking DDL changes require coordinated consumer rollout" },
            { concern: "Duplicate events", solution: "Use source event identity such as table, primary key, and source log position or transaction metadata for downstream deduplication. Keep log compaction for reconstructable state topics, not as the duplicate defense for append only event streams." },
            { concern: "Ordering violation", solution: "Partition by primary key so changes for the same stable key land on the same partition in strict order. Primary key changes require explicit delete and create handling." },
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
            <h3>Security and Data Governance</h3>
            <p>CDC carries production data into a shared event platform, so access control and data minimization are part of the architecture rather than an operational afterthought.</p>
            <ul>
              <li><strong>Source access</strong>: Use dedicated least privilege replication users and grant only the schema, table, replication, and snapshot privileges required by the connector.</li>
              <li><strong>Transport security</strong>: Require TLS for database, Kafka, Schema Registry, and Kafka Connect connections.</li>
              <li><strong>PII controls</strong>: Exclude or mask sensitive columns before they reach broad consumer topics when the sink does not require them, and apply topic and consumer group ACLs by data domain.</li>
              <li><strong>Secrets</strong>: Store database passwords, certificates, and Kafka credentials in a secret manager rather than connector source files.</li>
              <li><strong>Auditability</strong>: Retain connector configuration history, schema versions, source LSNs, and downstream processing metrics so an event can be traced from the source transaction to each sink.</li>
            </ul>
          </section>

          <section>
            <h3>Multi Region CDC</h3>
            <CodeBlock language="text" code={`Primary DB (us-east) -> Debezium -> Kafka -> MirrorMaker 2 -> Kafka (eu-west)
Illustrative latency target: DB change to EU consumer ≈ 200ms under favorable network conditions
Failover: promote the recovery region and redirect connectors/consumers only after source log and offset continuity is verified`} />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the deeper architecture material unless the interview targets staff level.</p>
                <ul className="minute-cut-list">
                  <li>Debezium reads DB transaction log (8 min)</li>
                  <li>One Kafka topic per table (9 min)</li>
                  <li>At least once delivery (8 min)</li>
                </ul>
              </li>
              <li>Explain CDC as reading the database transaction log such as PostgreSQL WAL or MySQL binlog rather than relying on polling or dual writes. For database internals, see <Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">Relational Database Engine (PostgreSQL)</Link>.</li>
              <li>Cover effectively once delivery to downstream sinks through idempotent consumers, stable source identity, version checks, and offset based replay.</li>
              <li>Discuss schema evolution: additive changes are usually safe when readers tolerate missing fields, while column renames or deletions require coordinated multi phase migrations.</li>
              <li>Mention ordering guarantees per partition key when fanning out to downstream consumers like a <Link prefetch={false} href="/system-design/problems/12-search-engine" className="content-internal-link">Search Engine</Link> or cache invalidation layer.</li>
              <li>Cover lag monitoring and backfill strategy when adding a new downstream consumer.</li>
              <li>Common pitfall: application level dual writes to the database and search index guarantee data inconsistency when partial failures occur.</li>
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
Log Mining         Low latency     Minimal (read only)     Captures committed DML changes,
(Debezium/WAL)                     Replication slot lag    for captured tables, ordered
                                   risk if consumer stalls per partition key

Query Polling      Seconds to min  Adds SELECT load        Misses DELETEs,
(WHERE updated_at  (poll interval) on hot tables           misses rows updated
 > last_seen)                                              twice within gap

Dual Write         Milliseconds    App-side complexity     Inconsistent if app
(App -> DB + Kafka)                Two network calls       crashes after DB
                                                           write but before Kafka`} />
          </section>

          <section>
            <h3>Exactly Once and Replay Safety: When It Matters</h3>
            <p>Exactly once behavior matters when duplicate side effects have business impact, such as financial ledger entries or inventory decrements. Search index updates, aggregate analytics, and cache warming usually prefer replay safe idempotency because a global transaction across every system is expensive. The correct guarantee is therefore stated per processing topology and sink, not as one universal property of the CDC platform.</p>
            <p>Common mitigation techniques include stable source identity, source version or LSN checks, idempotent upserts, deduplication records keyed by source event identity, and Kafka transactional semantics where the processing topology supports them. For external side effects such as email or payments, use a provider idempotency key or transactional integration where available.</p>
          </section>

          <section>
            <h3>Schema Evolution in a Live Pipeline</h3>
            <p>A safe multi phase rollout uses four ordered steps. First, add the column as nullable with no default in the source database. Second, deploy consumer code that can handle both schema variants. Third, deploy writers that populate the new field. Fourth, apply the NOT NULL constraint after backfilling existing rows. Schema validation failures should be isolated and replayable rather than silently dropped.</p>
          </section>
        </div>
      ),
    },
  ],
};
