import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Source databases", calculation: "Given", value: "100" },
  { metric: "Tables per database", calculation: "Given", value: "50" },
  { metric: "Total tables", calculation: "100 x 50", value: "5,000" },
  { metric: "Changes / sec (all sources)", calculation: "Given. 500K x 86,400 = 43.2 billion changes a day", value: "500K" },
  { metric: "Average changes / sec per source", calculation: "500K ÷ 100. A hot source is planned at about 10x the average", value: "~5K (hot ~50K)" },
  { metric: "Avg change event size", calculation: "Given. A typical row with envelope, before the producer compresses it", value: "500 bytes" },
  { metric: "Ingress throughput", calculation: "500K x 500 bytes", value: "250 MB/sec" },
  { metric: "Broker write load (RF=3)", calculation: "250 MB/sec x 3 copies", value: "~750 MB/sec" },
  { metric: "Consumer egress", calculation: "Assumes about 4 consumer groups (search, lake, analytics, domain services): 250 MB/sec x 4", value: "~1 GB/sec" },
  { metric: "Kafka logical retention (7 days)", calculation: "250 MB/sec x 604,800 sec = 151 TB", value: "~150 TB" },
  { metric: "Kafka replica storage (RF=3)", calculation: "150 TB x 3", value: "~450 TB before filesystem and recovery headroom" },
  { metric: "Brokers", calculation: "450 TB ÷ about 8 TB usable per broker (a 12 TB disk filled to about 70%)", value: "~56, plan ~60" },
  { metric: "Kafka topics (one per table)", calculation: "Same as total tables", value: "5,000" },
  { metric: "Partitions", calculation: "5,000 topics x about 6 average, with 50 or more for the hottest. About 90K replicas ÷ 60 brokers = 1.5K per broker", value: "~30K" },
  { metric: "Source WAL per average database", calculation: "Assumes about 2 KB of WAL per row change including overhead: 5K x 2 KB", value: "~10 MB/sec (36 GB/hour)" },
  { metric: "Kafka Connect", calculation: "100 connectors with 1 task each, at about 10 tasks per worker", value: "~10 workers" },
];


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
    "topic.prefix": "cdc.ecommerce",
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
      { what: "Connector stalls after a database failover", fix: "Verify slot and WAL continuity, use a synchronized failover slot (PostgreSQL 17 or later), else take a fresh consistent snapshot and reconcile sinks." },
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
  relatedConcepts: ["19-event-sourcing-and-cqrs", "18-kafka-architecture-and-guarantees", "30-microservices-patterns-strangler-saga-outbox", "20-stream-processing-basics", "36-data-serialization-and-schema-evolution"],
  seniorDepth: {
    slug: "102-cdc-pipeline",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Debezium tails each source's transaction log into one Kafka topic per table keyed by primary key, with at-least-once delivery. Say plainly that ongoing capture does not poll, but the initial snapshot does read the tables.",
      arch50:
        "Size it: 100 sources, 5,000 tables, 500K changes/sec at 500 bytes is 250 MB/sec, about 150 TB for 7 days and about 450 TB at RF=3, so roughly 60 brokers. Cover the replication slot WAL risk with real numbers and the incremental snapshot for big tables.",
      arch75:
        "Go to staff depth with per-sink idempotency guarded by source LSN, failover slot continuity and re-snapshot recovery, schema rollout in four phases, the outbox for domain events, backfills older than Kafka retention, and what breaks first at 10x.",
    },
    preamble: {
      prompt:
        "Design a change data capture pipeline that streams every INSERT, UPDATE and DELETE from 100 source databases (5,000 tables, 500K changes/sec, 250 MB/sec) into Kafka, with schema evolution, a seconds-level latency target and replay for downstream sinks such as search, a data lake and analytics.",
      clarifyingQuestions: [
        {
          question: "Can we read the database transaction log, or only query the tables?",
          why: "Log-based capture sees every committed change, including deletes, with no recurring query load. Polling on updated_at adds load on hot tables and misses deletes and rows updated twice between polls. If the DBA will not grant a replication role, the whole design changes.",
        },
        {
          question: "What does a downstream consumer need, raw row changes or business events?",
          why: "A row change says status moved from pending to shipped, but a consumer may need an OrderShipped event with a tracking number. Domain events call for a transactional outbox, and raw row changes couple consumers to the table schema.",
        },
        {
          question: "How much ordering do consumers need, and how often do tables change shape?",
          why: "Keying by primary key preserves per-row order only while the key is stable, and it says nothing about order across tables. The answer decides whether we need transaction metadata, and how strict the schema registry compatibility mode must be for the roughly 10 schema changes a day.",
        },
        {
          question: "Is at-least-once with idempotent sinks acceptable, and how far back must replay reach?",
          why: "Debezium delivers at least once, so exactly once per sink means upserts guarded by a source version. If a new sink needs history older than the 7 day Kafka retention, replay from Kafka is not enough and we need a snapshot.",
        },
      ],
      inScope: [
        "Log-based capture from PostgreSQL, MySQL, MongoDB, SQL Server and Oracle through Debezium on Kafka Connect",
        "One topic per table keyed by primary key, with Avro and a schema registry",
        "Initial and incremental snapshots, and replay or backfill for new sinks",
        "Replication slot and source log monitoring, failover recovery and re-snapshot",
        "Per-sink idempotency, the transactional outbox, and a dead letter path",
        "Topic governance at 5,000 topics, and cross-region replication",
      ],
      outOfScope: [
        "Warehouse modeling such as dbt and star schemas",
        "A global exactly-once guarantee across every downstream system",
        "Building Kafka or the source databases themselves",
        "Application-level business logic in consumers",
      ],
      assumptions: [
        "100 source databases with 50 tables each, so 5,000 tables, and 500K changes/sec in total at about 500 bytes each, which is 250 MB/sec",
        "The average source sees about 5K changes/sec, but load is skewed, so we plan for a hot source at about 10x (about 50K changes/sec) and size it separately",
        "7 day Kafka retention gives about 150 TB logical and about 450 TB at RF=3, which needs about 60 brokers at about 8 TB usable each",
        "Source WAL is about 2 KB per row change, so an average source writes about 10 MB/sec of WAL",
        "Steady-state latency target of p99 under 5 seconds from source commit to a Kafka record that consumers can read, with snapshots tracked separately",
      ],
    },
    probes: [
      {
        question: "Why log-based CDC over polling or dual writes, and what load does it put on the source?",
        answer:
          "Dual writes fail when the process crashes after the database commit and before the Kafka send, so the two stores diverge. Polling on updated_at misses deletes and rows updated twice between polls, and it adds recurring SELECT load. Log-based CDC reads the committed WAL (PostgreSQL) or binlog (MySQL) through one replication connection, so each change appears once, in commit order, with before and after images. Steady-state cost is a replication connection plus decoding, about 5K changes/sec on an average source. The snapshot is the exception because it does read the tables. The risk moves to the slot, because an idle slot pins WAL on the source.",
        level: "senior",
      },
      {
        question: "The Debezium connector is down for 6 hours. What happens to the source database?",
        answer:
          "The replication slot keeps every WAL segment the slot has not yet confirmed, so WAL piles up on the source. At about 2 KB of WAL per change, an average source at 5K changes/sec writes about 10 MB/sec, which is 36 GB/hour and about 216 GB in 6 hours. A hot source at about 50K changes/sec writes about 360 GB/hour. If the data disk fills, production writes stop. The controls are an alert on slot lag (restart_lsn and confirmed_flush_lsn), a max_slot_wal_keep_size cap (PostgreSQL 13+), heartbeats so quiet databases keep advancing the slot, and a page when the connector is not RUNNING for 5 minutes. A 100 GB cap protects the disk but covers only about 2.8 hours on an average source, so beyond that the slot is invalidated and we recover with a fresh snapshot instead of resuming.",
        level: "senior",
      },
      {
        question: "What ordering does the pipeline guarantee, and where does it stop?",
        answer:
          "We key every record by the row's primary key, so all changes to one row land in one partition and are consumed in commit order. That holds only while the key and partition count are stable. A primary key update changes the key, so Debezium emits a delete for the old key, a tombstone, and a create for the new key. Those can land in different partitions, so a consumer that cares must handle the pair. There is no ordering between tables, because an orders change and its order_items change are in different topics. When a consumer needs transaction boundaries, we enable Debezium transaction metadata (transaction id, total_order, data_collection_order) and let it buffer by transaction, or use an outbox event instead.",
        level: "senior",
      },
      {
        question: "A table has 5 billion rows and a new connector needs it. How do you bootstrap without a long blocking snapshot?",
        answer:
          "Use an incremental snapshot. A signal table or signal topic starts it, and the connector reads the table in primary key chunks (1,024 rows by default) and interleaves them with live log streaming. Each chunk is bracketed by watermarks, so a snapshot row is dropped if a live change for the same key arrived inside the window, which keeps stale rows from overwriting fresh ones. Throttle it so the source is not harmed. At 20K rows/sec, 5 billion rows takes about 250,000 seconds, which is about 3 days. The upside over a blocking initial snapshot is that streaming never pauses and a failure resumes from the last chunk, not from the start.",
        level: "senior",
      },
      {
        question: "Traffic grows 10x to 5M changes/sec. What breaks first?",
        answer:
          "Hot sources and hot partitions break first, not Kafka's total capacity. Ingress becomes 2.5 GB/sec, 7 day logical retention becomes about 1.5 PB, and replica storage becomes about 4.5 PB. The real limit is that a PostgreSQL or MySQL connector runs one task reading one log in order, so a single database that emits more changes than one connector task can decode cannot be fixed by adding workers. The fixes are splitting that source by table across several connectors and slots, sharding the application database, or moving heavy tables to a dedicated source. Adding partitions to a hot topic helps consumer parallelism but not a single hot key, which stays on one partition. We alert on consumer lag above 60 seconds per topic and page above 120 seconds.",
        level: "senior",
      },
      {
        question: "How do you roll out ALTER TABLE ADD COLUMN, and later a rename or type change, without breaking consumers?",
        answer:
          "PostgreSQL logical decoding does not emit generic DDL events, so Debezium refreshes the table schema when the next change arrives, and the registry validates the new Avro schema against the compatibility mode. For an added column the order is four steps. First, add it as nullable in the source. Second, deploy consumers that tolerate it being present or absent. Third, deploy writers that populate it. Fourth, backfill and then apply NOT NULL. In Avro the new field needs a default so old data stays readable. A rename or a type change is not compatible, so we add a new column, dual-populate, move consumers across, and drop the old column later. A compatibility check does not replace rollout testing.",
        level: "staff",
      },
      {
        question: "How do you get effectively-once results per sink when Debezium delivers at least once?",
        answer:
          "Every event carries a stable identity (table, primary key) and a monotonic position (source LSN plus transaction id). Sinks write idempotently and are guarded by that position. Elasticsearch upserts the document by primary key with an external version equal to the LSN, so an older replay is rejected. PostgreSQL uses INSERT ... ON CONFLICT DO UPDATE ... WHERE excluded.lsn > target.lsn. Redis SET of a versioned value is safe, but counters need a dedupe key. S3 and Parquet writers need deterministic file names or a commit protocol, otherwise a replay creates duplicate rows. The trade-off is that each sink owns this logic. Kafka transactions help only inside a Kafka-to-Kafka topology, and they do not extend to external systems like email or payments.",
        level: "staff",
      },
      {
        question: "The source database fails over to a standby. How do you avoid losing or duplicating changes?",
        answer:
          "A logical slot lives on the primary, so after promotion the new primary has no slot unless it was synchronized. On PostgreSQL 17 and later, slots created with the failover option are synchronized to a standby, and we restart the connector against the promoted primary once the slot is verified. On older versions, or if the standby lagged past the confirmed position, the required WAL is not available. Then we take a fresh consistent snapshot, which for a 100M row table is hours, and reconcile sinks. Because delivery is at least once and sinks are idempotent and LSN-guarded, the overlap produces repeated upserts, not wrong state. Hard rule: never reset the slot to the current LSN, since that silently drops every change in the gap.",
        level: "staff",
      },
      {
        question: "Consumers need business events like OrderShipped, not row diffs. Why not just derive them from the CDC stream?",
        answer:
          "A row diff exposes the table schema, so every refactor of the table breaks every consumer, and it hides intent (a status change could mean shipped, corrected, or backfilled). The transactional outbox writes a domain event row in the same transaction as the business change, so the event exists if and only if the transaction commits. Debezium captures only the outbox table and routes each row to a topic by aggregate type, keyed by aggregate id so events for one order stay ordered. Cleanup deletes outbox rows only after the connector has advanced past them, plus a safety window. Delivery is at least once, so consumers dedupe on the event id. The cost is an extra table and write per business change.",
        level: "staff",
      },
      {
        question: "A new search index needs the full history of orders. Why not just replay Kafka?",
        answer:
          "Kafka keeps 7 days, which is about 150 TB across all topics, so older history is simply not there. Compaction would keep the latest value per key, but we do not compact audit or event topics. So the backfill starts from a snapshot boundary. We record the LSN, run an incremental snapshot into an isolated topic or consumer group, rebuild the index with idempotent upserts, then replay the live delta from that LSN onward. Before cutover we compare counts and checksums against the source. The isolated consumer group is what keeps live groups from lagging. The cost is extra read load on the source, so we throttle it.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Polling-based CDC",
        description:
          "A worker polls changed rows by an updated_at column every 5 minutes into a single Kafka cluster. It is simple and needs no source privileges, but it misses deletes and rows updated twice within one interval.",
        components: ["Polling workers", "Kafka cluster", "Basic consumers"],
        trigger: "5 minute latency is unacceptable, or deletes must be captured.",
      },
      {
        phase: "Phase 2: Log-based CDC at scale",
        description:
          "Debezium connectors on a distributed Kafka Connect cluster for 100 databases, one topic per table (5,000 topics), Avro with a schema registry, DLQ topics, and slot lag monitoring with max_slot_wal_keep_size.",
        components: ["Debezium connectors", "Kafka (5K topics, ~60 brokers)", "Avro schema registry", "Consumer groups", "Slot lag alerts"],
        trigger: "Consumer lag stays above 60 seconds, or retention growth makes disk the constraint at about 150 TB logical.",
      },
      {
        phase: "Phase 3: Enterprise CDC platform",
        description:
          "Replay-safe sink framework, incremental snapshot tooling with throttling, outbox adoption for domain events, tiered storage, cross-region mirroring, self-service connector provisioning with topic governance, and lineage tracking.",
        components: ["Replay-safe sink framework", "Incremental snapshot service", "Cross-region Kafka mirroring", "Self-service connector API", "Data lineage tracking"],
        trigger: "Many teams need self-service onboarding, backfills become routine, or a regional failure must be survivable.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Ongoing CDC latency",
          target: "p99 < 5 seconds from source commit to a readable Kafka record",
          rationale: "Downstream search and analytics need near real-time data at 500K changes/sec. Initial and incremental snapshots are tracked separately.",
        },
        {
          metric: "Consumer lag",
          target: "< 60 seconds per topic",
          rationale: "Above 60 seconds we scale out consumers, and above 120 seconds we page on call.",
        },
        {
          metric: "Source slot WAL retained",
          target: "Under the configured cap, alert at 50% of max_slot_wal_keep_size",
          rationale: "A stalled slot at about 10 MB/sec of WAL can eat 100 GB in about 2.8 hours, and a full disk stops production writes.",
        },
        {
          metric: "Connector uptime",
          target: "99.9% per source database",
          rationale: "99.9% allows about 43 minutes of downtime a month per source, and each outage builds source WAL and downstream staleness.",
        },
      ],
      incidents: [
        {
          scenario: "Debezium stalls after a database failover",
          detection: "Connector status is FAILED or lag grows with no events from that database, or the slot is missing on the new primary",
          mitigation: "Check whether the slot and its WAL exist on the promoted primary. On PostgreSQL 17 or later use a synchronized failover slot. Otherwise take a fresh consistent snapshot and reconcile sinks, and never reset to the current LSN.",
        },
        {
          scenario: "A schema change breaks a downstream consumer",
          detection: "Deserialization errors spike, or the registry rejects the new schema",
          mitigation: "Halt the rollout, keep the source change, ship consumers that read both versions, then revalidate the registry policy. Failed records go to the quarantine topic and are replayed after the fix.",
        },
        {
          scenario: "Kafka disks fill from retention growth",
          detection: "Broker disk above 85% or retained size heading past 150 TB logical",
          mitigation: "Shorten retention on low-priority topics, add brokers or move eligible topics to tiered storage, and archive before capacity is critical. Do not use compaction on append-only event streams.",
        },
        {
          scenario: "A slot stalls and source WAL approaches the disk limit",
          detection: "restart_lsn lag climbs, or slot WAL retained passes 50% of max_slot_wal_keep_size",
          mitigation: "Fix or restart the connector first. If it cannot catch up before the cap, accept slot invalidation, drop it, and re-snapshot, which is safer than a full source disk.",
        },
      ],
      costDrivers: [
        "Kafka storage: about 150 TB logical and about 450 TB at RF=3 for 7 days on about 60 brokers",
        "Broker network: about 750 MB/sec of replicated writes plus about 1 GB/sec of consumer egress",
        "Debezium and Connect compute: 100 connectors on about 10 workers",
        "Snapshot reads on source databases, schema registry infrastructure, and cross-region mirroring bandwidth",
      ],
      multiRegion:
        "Connectors run next to their source database and read its local log. Kafka topics replicate to other regions with MirrorMaker 2 for global consumers. Replication is asynchronous, so there is a lag of seconds, and consumer offsets must be translated with MirrorMaker 2 checkpoints before consumers resume in the recovery region. The schema registry is centralized with regional caches. Fail over connectors only after source log and offset continuity are verified.",
    },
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
            <li><strong>High Throughput</strong>: 500K changes/sec in total, which is about 5K per source on average. Plan a hot source at about 10x that average (about 50K changes/sec). The PostgreSQL and MySQL connectors run one task per connector, so a source that outgrows one task needs its tables split across several connectors or its database sharded. This depends on the connector and source engine and is not a universal Debezium scaling rule.</li>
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
          <p>The baseline is 500K changes/sec across 100 source databases at about 500 bytes each, which is 250 MB/sec. Retention drives the Kafka fleet, since 7 days is about 150 TB logical and about 450 TB at RF=3, or roughly 60 brokers. The source side matters just as much. An average source writes about 10 MB/sec of WAL, which is what makes a stalled replication slot dangerous.</p>
          <FormulaList items={[
            { label: "Ingress throughput", formula: String.raw`500{,}000\ \mathrm{changes/sec} \times 500\ \mathrm{bytes} = 250\ \mathrm{MB/sec}` },
            { label: "Seven-day logical retention", formula: String.raw`250\ \mathrm{MB/sec} \times 604{,}800\ \mathrm{sec} = 151\ \mathrm{TB} \approx 150\ \mathrm{TB}` },
            { label: "Replica storage at RF=3", formula: String.raw`150\ \mathrm{TB} \times 3 = 450\ \mathrm{TB}` },
            { label: "Average source WAL", formula: String.raw`5{,}000\ \mathrm{changes/sec} \times 2\ \mathrm{KB} \approx 10\ \mathrm{MB/sec} = 36\ \mathrm{GB/hour}` },
          ]} />
          <CapacityTable rows={capacityRows} />
          <p className="text-sm text-muted">The ~150 TB figure is retained payload for the stated 250 MB/sec stream if every topic keeps 7 days, so it is an upper bound. Retention tiers for low-priority topics and producer compression bring it down, while segment overhead and recovery headroom push it up. The 2 KB of WAL per change is an assumption that depends on row width and full page writes.</p>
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
            <p>Log based CDC captures INSERT, UPDATE, and DELETE changes from the database transaction log without recurring source table polling. Compare it with polling and dual writes once the mechanics are clear.</p>
            <h4>PostgreSQL Write-Ahead Log and logical replication</h4>
            <p>Every transaction writes WAL before data pages are modified. WAL is the source log from which logical replication decodes committed changes. Logical replication is available in PostgreSQL 10 and later:</p>
            <CodeBlock language="sql" code="CREATE PUBLICATION my_pub FOR TABLE orders, users;" />
            <FlowList items={[
              { title: "Create a publication.", children: <>Declare the captured tables, such as <code>orders</code> and <code>users</code>, in a publication.</> },
              { title: "Create a replication slot.", children: "Debezium creates the slot used to track its position in the WAL." },
              { title: "Decode the log.", children: "Debezium reads decoded WAL changes through the replication protocol." },
              { title: "Emit row changes.", children: <>Each change is decoded into <code>{"{table, op, before, after, source_metadata}"}</code>.</> },
            ]} />
            <h4>Failover and replication slot behavior</h4>
            <p>A logical slot lives on the primary only. PostgreSQL 17 can synchronize slots created with the failover option to a standby, whereas older versions lose the slot on promotion.</p>
            <ul>
              <li>PostgreSQL retains WAL required by the slot while the slot remains valid and the required WAL has not been removed.</li>
              <li>This protects the connector from missing retained WAL during an outage, but it is not an unconditional data-loss guarantee if the slot is invalidated or required WAL is removed.</li>
              <li>A stalled connector can cause WAL growth and exhaust source disk space.</li>
              <li>Monitor <code>pg_replication_slots</code>, <code>restart_lsn</code>, and <code>confirmed_flush_lsn</code> lag.</li>
            </ul>
            <h4>Source impact</h4>
            <p>Ongoing CDC reads the transaction log instead of repeatedly querying source tables. Initial snapshots do query source tables, so snapshot concurrency and timing must be controlled. Source CPU and I/O impact depend on transaction rate, row width, schema, decoding, and snapshot workload.</p>
            <h4>Update and delete representation</h4>
            <ContentTable headers={["Operation", "Before", "After", "Op"]} rows={[
              { Operation: "UPDATE", Before: <code>{"{...}"}</code>, After: <code>{"{...}"}</code>, Op: <code>{'"u"'}</code> },
              { Operation: "DELETE", Before: <code>{"{...}"}</code>, After: <code>null</code>, Op: <code>{'"d"'}</code> },
            ]} />
            <p>A PostgreSQL table&apos;s <code>REPLICA IDENTITY</code> controls which old column values are available for UPDATE and DELETE events. <code>DEFAULT</code> normally provides the previous primary key values, whereas <code>FULL</code> provides the previous row image. A delete can be followed by a Kafka tombstone when the connector is configured to emit tombstones.</p>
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
  Kafka topics`} />
            <ContentTable headers={["Internal topic", "State stored"]} rows={[
              { "Internal topic": <code>connect-configs</code>, "State stored": "Connector configuration" },
              { "Internal topic": <code>connect-offsets</code>, "State stored": "Source offsets / LSN positions" },
              { "Internal topic": <code>connect-status</code>, "State stored": "Connector and task status" },
            ]} />
            <p>Add workers for more connectors and task capacity. Increase source parallelism only when the connector preserves the required ordering semantics.</p>
          </section>

          <section>
            <h3>Filtering, Masking, and Topic Routing</h3>
            <p>CDC platforms often need to remove sensitive fields, route tables into governed topic names, and apply lightweight record transformations before broad distribution. Keep transformations deterministic and make the source of truth remain the database log rather than the transformed stream.</p>
            <ol>
              <li>Debezium captures the source change.</li>
              <li>Column filtering or masking runs where policy allows.</li>
              <li>Topic routing maps the event to <code>cdc.&lt;db&gt;.&lt;schema&gt;.&lt;table&gt;</code>.</li>
              <li>Schema validation checks the event before Kafka consumers and sinks read it.</li>
            </ol>
            <p>A transformed topic is not the canonical source of database history. Preserve source identity and ordering metadata for replay and reconciliation.</p>
          </section>

          <section>
            <h3>Retries, Quarantine, and Dead Letter Queues</h3>
            <p>CDC pipelines need a clear boundary between transient failures and permanently invalid records. Retry network and downstream availability failures with bounded backoff. Send non retriable serialization or contract violations to a quarantine topic with the original source identity, partition, offset, and failure reason so operators can repair the consumer and replay the record later.</p>

            <p>Each Kafka record is validated and deserialized. Transient failures are retried with bounded backoff and successful records reach the sink. Non-retriable records go to quarantine with enough context to replay them later:</p>
            <ul>
              <li>Source topic, partition, and offset</li>
              <li>Table and primary key</li>
              <li>Source LSN or transaction metadata</li>
              <li>Schema version</li>
              <li>Failure reason</li>
            </ul>
            <p>Never silently drop a CDC record. Keep the original event replayable after the defect is fixed.</p>
          </section>

          <section>
            <h3>Initial Snapshot + Streaming</h3>
            <p>Every new connector must bootstrap existing rows before streaming. Explain the snapshot to streaming handoff and why incremental snapshots reduce the need for one long blocking operation on billion row tables.</p>
            <p>When a CDC connector starts, the source table may already have 100M rows. The initial snapshot flow is:</p>
            <FlowList items={[
              { title: "Start a transaction.", children: "Use the configured snapshot isolation level." },
              { title: "Record the log position.", children: "Capture the current database log position before scanning." },
              { title: "Scan captured tables.", children: <>Emit <code>READ</code> events for the existing rows.</> },
              { title: "Finish the snapshot.", children: "Record successful snapshot completion." },
              { title: "Continue streaming.", children: "Stream from the recorded log position so updates committed during the snapshot are not omitted." },
            ]} />
            <p>Snapshot locking and isolation depend on connector settings. The snapshot itself performs source table reads, so it adds bounded read load. A connector that fails before snapshot completion can restart the snapshot.</p>
            <h4>Incremental snapshots for very large tables</h4>
            <p>For tables with billions of rows, an incremental snapshot avoids requiring one long table-wide blocking operation:</p>
            <ul>
              <li>Triggered by a signal table or signal topic.</li>
              <li>Reads tables in primary key chunks (1,024 rows by default).</li>
              <li>Interleaves snapshot chunk processing with live streaming.</li>
              <li>Brackets each chunk with watermarks and drops a snapshot row when a live change for the same key arrived in the window.</li>
              <li>Runs without requiring one long table-wide blocking operation.</li>
            </ul>
            <p>Throttle the snapshot to protect the source. For example:</p>
            <FormulaList items={[
              { label: "Incremental snapshot duration", formula: String.raw`\frac{5\ \mathrm{billion\ rows}}{20{,}000\ \mathrm{rows/sec}} \approx 250{,}000\ \mathrm{sec} \approx 3\ \mathrm{days}` },
            ]} />
          </section>

          <section>
            <h3>Change Event Format (Debezium Envelope)</h3>
            <p>The Debezium envelope is what every downstream consumer deserializes, so walk through before, after, op, and source metadata to demonstrate a firm grasp of the event contract. The full <code>before</code> row on this update appears only when the PostgreSQL table uses <code>REPLICA IDENTITY FULL</code>. With the default identity, <code>before</code> holds just the old key values or is absent for updates that leave the key unchanged.</p>
            <CodeBlock language="json" code={cdcEvent} />
          </section>

          <section>
            <h3>Schema Evolution Without Downtime</h3>
            <p>Schema evolution is a staff level follow up that breaks naive pipelines, so explain Avro registry compatibility before describing what happens on ALTER TABLE ADD COLUMN vs DROP COLUMN.</p>
            <p>For this change:</p>
            <CodeBlock language="sql" code="ALTER TABLE orders ADD COLUMN discount DECIMAL(10,2);" />
            <FlowList items={[
              { title: "Apply the DDL.", children: "The source database applies the change." },
              { title: "Refresh metadata.", children: "Debezium refreshes the captured table schema as needed and updates the emitted record schema." },
              { title: "Check compatibility.", children: "If a Schema Registry backed converter is configured, the new serialized schema is checked for compatibility." },
              { title: "Emit evolved events.", children: "New events carry the evolved schema while older events remain readable under the configured compatibility policy." },
              { title: "Keep the connector running.", children: "No connector restart is required for a compatible additive change." },
            ]} />
            <p>PostgreSQL logical decoding does not emit generic DDL change events to consumers. Schema metadata refresh and Schema Registry compatibility are separate concerns. A breaking DDL change must be coordinated with downstream consumers.</p>
            <ContentTable headers={["Change", "Safe rollout"]} rows={[
              { Change: "Add a nullable or optional field", "Safe rollout": "Usually compatible when the reader can handle its absence" },
              { Change: "Remove a field", "Safe rollout": "Compatibility depends on the configured schema evolution policy and consumer behavior" },
              { Change: "Rename a field", "Safe rollout": "Treat as a coordinated migration unless the downstream schema layer explicitly supports aliases" },
              { Change: "Change a field type", "Safe rollout": "Usually breaking unless the schema format and compatibility policy explicitly permit the widening" },
            ]} />
            <p>Deploy destructive changes in phases so old and new consumers can coexist. A compatibility check validates serialized schema evolution, but it does not replace application-level rollout testing.</p>
          </section>

          <section>
            <h3>Backfill and Replay Strategy</h3>
            <p>Backfills are common when adding a new sink or repairing a projection. Use a historical Kafka offset or Debezium snapshot to rebuild the sink, isolate backfill consumers from live consumer groups, and make the sink replay safe before allowing the rebuilt projection to become authoritative.</p>
            <ol>
              <li>Choose a source LSN, Kafka offset, or fresh snapshot boundary.</li>
              <li>Start an isolated consumer group.</li>
              <li>Rebuild the sink using idempotent upserts.</li>
              <li>Compare counts and checksums against the source.</li>
              <li>Replay the live delta after the chosen boundary.</li>
              <li>Cut over only after reconciliation passes.</li>
            </ol>
          </section>

          <section>
            <h3>Exactly Once: Scope and Patterns</h3>
            <p>Effectively once sink behavior can be achieved without two phase commit by combining at least once delivery with replay safe, idempotent sinks. Use Kafka transactions when the processing topology benefits from Kafka atomicity, but do not extend a Kafka transaction claim to unrelated external systems.</p>
            <p>Debezium provides at-least-once delivery from the source to Kafka by default. Keying a record by primary key does <strong>not</strong> deduplicate updates, because multiple valid updates can share the same key.</p>
            <ContentTable headers={["Sink", "Replay-safe write strategy"]} rows={[
              { Sink: "Elasticsearch", "Replay-safe write strategy": "Upsert by stable source key, guarded by source version or LSN when an older replay could otherwise overwrite newer state" },
              { Sink: "PostgreSQL", "Replay-safe write strategy": "INSERT ... ON CONFLICT is idempotent when the sink applies the full current state or uses a source version guard for ordered updates" },
              { Sink: "S3 / Parquet", "Replay-safe write strategy": "Exactly-once file output depends on the processing engine and sink implementation. Replay can create duplicate logical records unless the sink uses commit semantics or deterministic file generation" },
              { Sink: "Redis", "Replay-safe write strategy": "SET of the same versioned value is idempotent, but counters and compare-and-set updates require explicit deduplication or version checks" },
              { Sink: "ClickHouse", "Replay-safe write strategy": "Use a schema and table engine that support replay-safe replacement or deduplication, and retain the source version or event identity needed to reconcile late or repeated changes" },
            ]} />
            <p>Use the term <strong>effectively once per sink</strong> when that sink is idempotent and replay-safe. Do not claim one global exactly-once guarantee across Kafka, databases, object storage, Redis, and external systems without coordinated transactional integration.</p>
          </section>

          <section>
            <h3>Transaction Boundaries and Primary Key Changes</h3>
            <p>Per key ordering is not the same as transaction ordering across multiple table topics. Enable Debezium transaction metadata when downstream logic needs transaction boundaries, and preserve the transaction identifier and event order when coordinating changes across topics. This is useful when a single source transaction updates several tables that feed independent Kafka topics. A primary key update also changes the Kafka message key. Debezium represents that change as a delete and create sequence, so consumers that depend on key based ordering must handle the transition explicitly.</p>
            <CodeBlock language="text" code={`Transaction A updates orders and order_items:
  BEGIN
  order row change      → topic orders
  item row change       → topic order_items
  END`} />
            <p>Enable the connector&apos;s transaction metadata option when downstream consumers need transaction boundaries. Preserve these fields:</p>
            <ul>
              <li><code>transaction.id</code></li>
              <li><code>total_order</code></li>
              <li><code>data_collection_order</code></li>
            </ul>
            <p>For a primary key change, the old key produces a <code>DELETE</code> plus a tombstone and the new key produces a <code>CREATE</code>. Debezium also carries headers that identify the new or old key for this transition.</p>
            <p>Per-key ordering is preserved only while the key and partition mapping remain stable. Cross-table atomicity requires transaction-aware consumer logic or an outbox/domain event.</p>
          </section>

          <section>
            <h3>Outbox Pattern</h3>
            <p>CDC alone captures row changes rather than domain events. That makes the <Link prefetch={false} href="/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox" className="content-internal-link">Transactional Outbox Pattern</Link> essential for emitting rich business events atomically with the database write. Learn more about event streams in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>.</p>
            <p>The application needs to emit a <strong>domain event</strong> rather than only a raw row change. CDC captures “order.status changed from &apos;pending&apos; to &apos;shipped&apos;”, while downstream consumers instead need an <code>OrderShipped</code> event with <code>tracking_number</code> and <code>carrier</code>.</p>
            <p>The business update and the outbox insert happen in the same database transaction:</p>
            <CodeBlock language="sql" code={`UPDATE orders SET status='shipped' WHERE id=42;
INSERT INTO outbox (aggregate_type, aggregate_id, event_type, payload)
  VALUES ('order', '42', 'OrderShipped', '{"tracking":"1Z999"}');`} />
            <FlowList items={[
              { title: "Commit both writes.", children: "The business row and the outbox row commit atomically in the same database transaction." },
              { title: "Capture the outbox.", children: "Debezium CDC on the outbox table emits rich domain events to Kafka." },
              { title: "Clean up safely.", children: "Remove outbox rows only after CDC has safely advanced past them and the configured safety window has elapsed." },
            ]} />
            <p>The outbox row exists if and only if the business transaction commits. Emission to Kafka is asynchronous and normally at least once, so consumers must remain idempotent.</p>
          </section>
          <section>
            <h3>Governance at 5,000 Topics</h3>
            <p>At 5,000 Kafka topics, metadata overhead and ACL sprawl become operational risks. Strict governance keeps the platform maintainable as teams self serve connectors.</p>
            <p>
              One Kafka topic per table across 100 databases yields approximately 5,000 topics, which is manageable but metadata heavy.
              Governance rules enforce the naming convention <code>cdc.{'{db}'}.{'{schema}'}.{'{table}'}</code>, ensure automatic registration in the schema registry, and categorize topics by priority tier, such as P0 for orders and P3 for audit logs.
              Retention tiers range from 7 days for P0 event topics, with older data archived to S3, down to 24 hours for lower priority event topics. The 150 TB sizing assumes every topic keeps 7 days, so these tiers reduce it. Compaction is reserved for reconstructable state topics rather than historical audit streams. Access control lists isolate consumer teams so that service teams cannot inspect sensitive tables outside their domain.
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
            <p>The baseline is one topic per captured table, partitioned by primary-key hash:</p>
            <CodeBlock language="text" code={`cdc.ecommerce.public.orders
cdc.ecommerce.public.users`} />
            <p>With <code>topic.prefix = cdc.ecommerce</code>, names follow <code>cdc.&lt;db&gt;.&lt;schema&gt;.&lt;table&gt;</code>.</p>
            <ul>
              <li><strong>Key</strong>: serialized primary key, so the same row routes to the same partition while the key remains stable.</li>
              <li><strong>Value</strong>: Debezium change event envelope containing <code>before</code>, <code>after</code>, <code>source</code>, <code>op</code>, and optional transaction metadata.</li>
            </ul>
            <p>A primary-key update can change the message key. Consumers must handle the old-key <code>DELETE</code> and new-key <code>CREATE</code> transition.</p>
          </section>
          <section>
            <h3>Connect Offset Storage</h3>
            <p>Distributed Kafka Connect stores connector state in internal Kafka topics:</p>
            <ContentTable headers={["Topic", "Contents", "Storage policy"]} rows={[
              { Topic: <code>connect-offsets</code>, Contents: "Source connector offsets", "Storage policy": "Compacted, replicated" },
              { Topic: <code>connect-configs</code>, Contents: "Connector configuration", "Storage policy": "Compacted, highly replicated" },
              { Topic: <code>connect-status</code>, Contents: "Connector and task status", "Storage policy": "Compacted, replicated" },
            ]} />
            <p>An offset key identifies the connector and server, and its value records the source position:</p>
            <CodeBlock language="json" code={`{
  "key": ["pg-ecommerce-connector", {"server": "cdc.ecommerce"}],
  "value": {"lsn": 987654321, "txId": 12345678}
}`} />
            <p>On restart, the connector reads the saved offset and resumes from the corresponding WAL position when that WAL remains available.</p>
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
            <p>If Debezium is down for 6 hours, PostgreSQL retains all WAL the slot still needs until the disk fills up. The critical failure is the production database running out of disk space.</p>
            <p>Assuming about 2 KB of WAL per row change including overhead:</p>
            <FormulaList items={[
              { label: "Average source write rate", formula: String.raw`5{,}000\ \mathrm{changes/sec} \times 2\ \mathrm{KB} \approx 10\ \mathrm{MB/sec} = 36\ \mathrm{GB/hour}` },
              { label: "Average source, 6-hour outage", formula: String.raw`36\ \mathrm{GB/hour} \times 6\ \mathrm{hours} \approx 216\ \mathrm{GB}` },
              { label: "Hot source at ~50K changes/sec", formula: String.raw`50{,}000\ \mathrm{changes/sec} \times 2\ \mathrm{KB} \approx 100\ \mathrm{MB/sec} \approx 360\ \mathrm{GB/hour}` },
              { label: "Coverage of a 100 GB cap", formula: String.raw`\frac{100\ \mathrm{GB}}{10\ \mathrm{MB/sec}} \approx 2.8\ \mathrm{hours}` },
            ]} />
            <FlowList items={[
              { title: "Monitor slot lag.", children: <>Track <code>pg_replication_slots</code>, <code>restart_lsn</code>, and <code>confirmed_flush_lsn</code> lag. Alert on lag that threatens the source disk budget or the recovery window.</> },
              { title: "Cap retained WAL.", children: <>Set <code>max_slot_wal_keep_size = 100GB</code> on PostgreSQL 13 or later. This limits how far a slot can fall behind before required WAL may be removed, which can invalidate the slot. Size the cap and the disk for the outage you want to survive: 100 GB covers only about 2.8 hours on an average source, while 6 hours needs about 216 GB. Otherwise, accept a re-snapshot after longer outages.</> },
              { title: "Recover an invalidated slot.", children: "If required WAL is removed and the slot becomes invalid, recover with a new consistent snapshot rather than blindly advancing to the current LSN." },
              { title: "Advance quiet sources.", children: <>Use <code>heartbeat.interval.ms</code> to emit periodic heartbeat records so the connector can advance its acknowledged WAL position when captured tables are quiet. Optional <code>heartbeat.action.query</code> can update a heartbeat table when the source configuration requires it.</> },
              { title: "Page on connector failure.", children: <>Send a PagerDuty alert if connector status is not <code>RUNNING</code> for more than 5 minutes.</> },
            ]} />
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
            <ContentTable headers={["Approach", "How", "Pros", "Cons"]} rows={[
              { Approach: "CDC (log based)", How: "Read database WAL or binlog", Pros: "Low ongoing source query load, captures committed DML changes, ordered per key", Cons: "Operational complexity" },
              { Approach: "Dual writes", How: "App writes to DB + Kafka", Pros: "Simple", Cons: "Race condition: DB succeeds, Kafka fails" },
              { Approach: "Outbox pattern", How: "App writes to outbox, CDC reads outbox", Pros: "Transactional consistency", Cons: "Extra table, cleanup needed" },
              { Approach: "Polling (query)", How: "SELECT WHERE updated_at > last_poll", Pros: "Simple", Cons: "Misses deletes, adds DB load, and introduces polling latency" },
            ]} />
            <p>CDC is usually a strong fit for real-time synchronization, search index updates, cache invalidation, analytics pipelines, event-driven microservices, and CQRS read-model updates.</p>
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
            <CodeBlock language="bash" code="Primary DB (us-east) -> Debezium -> Kafka -> MirrorMaker 2 -> Kafka (eu-west)" />
            <p>Cross-region lag is typically seconds, depending on the link and MirrorMaker 2 batching, so size regional consumers for that delay.</p>
            <p>Consumer offsets are translated with MirrorMaker 2 checkpoints before consumers resume in the recovery region. For failover, promote the recovery region and redirect connectors and consumers only after source log and offset continuity are verified.</p>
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
            <ContentTable headers={["Approach", "Latency", "DB impact", "Completeness"]} rows={[
              { Approach: "Log Mining (Debezium/WAL)", Latency: "Low latency", "DB impact": "Minimal ongoing query load (read only), with replication slot lag risk if the consumer stalls", Completeness: "Captures committed DML changes for captured tables, ordered per partition key" },
              { Approach: "Query Polling (WHERE updated_at > last_seen)", Latency: "Seconds to minutes (poll interval)", "DB impact": "Adds SELECT load on hot tables", Completeness: "Misses DELETEs and rows updated twice within the polling gap" },
              { Approach: "Dual Write (App -> DB + Kafka)", Latency: "Milliseconds", "DB impact": "App-side complexity and two network calls", Completeness: "Inconsistent if the app crashes after the DB write but before Kafka" },
            ]} />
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
