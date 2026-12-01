import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Data points / sec (ingestion)", calculation: "From Data points / day ÷ 86400 (+ peak factor in value)", value: "10M" },
  { metric: "Unique time series (cardinality)", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Avg tags per series", calculation: "Given (typical workload assumption)", value: "5 to 10" },
  { metric: "Raw data point size", calculation: "Given (assumption documented in value)", value: "16 bytes (8B timestamp + 8B value)" },
  { metric: "Compressed data point", calculation: "Given (assumption documented in value)", value: "2 to 4 bytes (Gorilla compression)" },
  { metric: "Raw ingestion bandwidth", calculation: "10M x 16B", value: "160 MB/sec" },
  { metric: "Compressed storage / day", calculation: "Given", value: "~3.5 TB/day" },
  { metric: "Query rate", calculation: "Given (assumption documented in value)", value: "10K queries/sec" },
];



const kafkaEventDesign = `Topic: metrics-raw
  Partitions: 256 (partition by hash(metric_name + sorted_tags))
  Retention: 24h (ingestion buffer; blocks persisted to S3 after flush)
  Replication factor: 3, min.insync.replicas: 2
  Producers: Write Gateway, Telegraf agents, Prometheus remote_write
  Consumers: Ingester nodes (replay on crash before WAL catch-up)

Topic: compaction-events
  Partitions: 32 (partition by shard_id)
  Retention: 7 days
  Producers: Block Compactor (HEAD flushed → immutable block)
  Consumers: Downsampler (15s → 1m → 1h tiers), Retention Manager

Topic: out-of-order-drops
  Low volume audit stream when points arrive outside allowed window
  Consumers: cardinality guard alerts, client SDK telemetry

Write path: HTTP ingest → local WAL → batch to metrics-raw → ingester assigns shard
  Hot path returns 204 once WAL fsync completes; Kafka decouples burst from storage nodes`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "86-time-series-database",
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy append-only store where Gorilla compression, immutable time blocks and a label inverted index make 10M points/sec cheap, and cardinality is what breaks it.",
    decisions: [
      { choice: "WAL then in-memory HEAD block, flushed to immutable 2-hour blocks", why: "Writes append to one memory block, and immutable blocks are easy to cache, replicate and delete whole." },
      { choice: "Gorilla compression with delta-of-delta timestamps and XOR values", why: "Consecutive points are similar, so a regular scrape interval costs about 1 bit per timestamp." },
      { choice: "Inverted index from label to series IDs", why: "Two label filters become a bitwise AND of series ID bitsets instead of a scan over 10M series." },
      { choice: "Rollups computed during compaction, tier picked by query range", why: "Long dashboard queries read pre-aggregated blocks, while raw data ages out under retention." },
      { choice: "Cardinality limiter at ingestion", why: "An unbounded label like `user_id` can create 100M series and about 100 GB of index, so new series get rejected." },
    ],
    numbers: [
      { label: "ingestion rate", value: "10M data points/sec" },
      { label: "cardinality target", value: "10M unique series" },
      { label: "compressed storage per day", value: "~3.5 TB/day" },
      { label: "size per point after Gorilla", value: "2 to 4 bytes" },
    ],
    failures: [
      { what: "A bad metric label explodes cardinality", fix: "The limiter rejects new series, the metric owner is alerted, and the offending label is dropped through relabel config." },
      { what: "Compaction falls behind ingestion", fix: "L0 block count climbs and reads slow. Scale compaction workers, pause non-critical ingestion, or switch to tiered compaction for a while." },
      { what: "An IoT batch upload floods late points", fix: "Buffer out-of-order writes in a separate WAL, merge them at the next compaction and rate-limit the uploaders." },
    ],
    followUps: [
      "Why not PostgreSQL or TimescaleDB for this workload, and when would they be fine?",
      "An ingester crashes before it flushes the HEAD block. What is lost and how is it rebuilt?",
      "How do you serve one global dashboard when the write path is regional?",
    ],
  },
  category: "storage",
  difficulty: "hard",
  companies: ["InfluxData", "Datadog", "Prometheus", "AWS"],
  relatedConcepts: ["06-sql-vs-nosql", "09-sharding-and-partitioning", "10-indexing-and-query-optimization", "23-wal-and-data-durability"],
  seniorDepth: {
    "slug": "86-time-series-database",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "WAL → memtable → immutable blocks. Append-only writes, Gorilla compression.",
      "arch50": "10M data points/sec ingestion, 10M series cardinality, 10K queries/sec.",
      "arch75": "Downsampling tiers, retention policies, tag-based indexing, out-of-order handling."
    },
    "preamble": {
      "prompt": "Design a time-series database ingesting 10M data points/sec across 10M unique series, supporting 10K aggregation queries/sec with automatic downsampling and retention policies.",
      "clarifyingQuestions": [
        { "question": "Write-heavy (metrics/IoT) or balanced read/write?", "why": "Write-heavy favors LSM append-only; balanced may need columnar for analytics queries." },
        { "question": "Query patterns: recent data only or historical range scans?", "why": "Drives retention tiers: raw 7 days, 5-min rollup 90 days, 1-hr rollup 2 years." },
        { "question": "Cardinality limits: what happens with tag explosion?", "why": "10M series is manageable; unbounded labels (user_id as tag) kills any TSDB." },
        { "question": "Out-of-order writes expected (network delays, batch uploads)?", "why": "IoT devices buffer and burst; TSDB must handle late-arriving data within tolerance window." }
      ],
      "inScope": [
        "Write-optimized storage (LSM/columnar)",
        "Downsampling",
        "Rollup aggregation",
        "Retention policies",
        "Tag-based indexing",
        "Out-of-order write handling"
      ],
      "outOfScope": [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      "assumptions": [
        "Clarify scale (DAU, QPS, data volume) for time series database in the first 5 minutes",
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design Write-optimized storage (LSM/columnar)?", "answer": "Invariant: 10M writes/sec without random I/O. WAL append for durability → in-memory HEAD block (sorted by series) → flush to immutable block on disk every 2h. Gorilla compression: 16B raw → 2-4B compressed. LSM leveled compaction merges blocks. 160 MB/sec raw ingestion bandwidth. Alternative (B-tree in-place updates) breaks at 10M writes/sec due to random I/O.", "level": "senior" },
      { "question": "How would you design downsampling?", "answer": "Invariant: old data occupies less storage without losing trend visibility. Compaction job rolls 15s resolution → 5-min averages after 7 days → 1-hr averages after 90 days. Storage drops from ~3.5 TB/day raw to ~50 GB/day at 1-hr resolution. Query planner auto-selects resolution tier based on time range. Alert on compaction backlog > 24h.", "level": "senior" },
      { "question": "How would you design rollup aggregation?", "answer": "Invariant: dashboard queries over 30-day ranges complete in < 1s. Pre-computed rollups stored alongside raw blocks. Query: SELECT avg(value) FROM metrics WHERE tag='cpu' AND time > now()-30d uses 5-min rollup (8,640 points) not raw (2.6M points). Rollup computed during compaction, not at query time. 10K queries/sec served from pre-aggregated blocks.", "level": "senior" },
      { "question": "How would you design retention policies?", "answer": "Invariant: storage cost bounded despite infinite ingestion. Per-metric retention: raw 7d, 5-min rollup 90d, 1-hr rollup 2yr, then delete. TTL enforced during compaction (drop blocks older than retention). ~3.5 TB/day x 7 days raw + rollups = ~30 TB hot storage. Cold tier (S3) for 2yr rollups. Alert on storage growth rate exceeding projection.", "level": "staff" },
      { "question": "How would you design tag-based indexing?", "answer": "Invariant: filter by any tag combination in < 100ms. Inverted index: tag_key → tag_value → [series_ids]. Postings list compressed with Roaring bitmaps. 10M series x 5-10 tags = 50-100M index entries. Cardinality guard: reject series with > 30 tags or tag values > 100K unique. Alternative (full scan) breaks at 10M series.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Compaction backlog: 100M writes/sec generates blocks faster than leveled compaction can merge them. Disk fills with L0 blocks; read amplification spikes query latency 10x. Fix: increase compaction parallelism, switch to tiered compaction (higher write amp, lower read amp), add nodes. Alert on L0 block count > 100.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Single-node TSDB", "description": "Prometheus-style: WAL + HEAD block + local disk. 1M writes/sec. Basic PromQL queries.", "components": ["WAL", "In-memory HEAD block", "Local SSD storage", "PromQL query engine"], "trigger": "Ingestion exceeds 1M/sec or retention > 30 days" },
      { "phase": "Phase 2: Distributed ingestion", "description": "10M writes/sec via sharding by metric name hash. Compaction and downsampling. 10K queries/sec.", "components": ["Write sharding", "Compaction workers", "Downsampling pipeline", "Tag index service"], "trigger": "Query latency p99 > 500ms or storage > 30 TB" },
      { "phase": "Phase 3: Multi-tier storage", "description": "Hot SSD for 7-day raw, warm for rollups, cold S3 for 2yr archive. Global query federation.", "components": ["Tiered storage (SSD/S3)", "Query federation layer", "Cardinality limiter", "Out-of-order write buffer"], "trigger": "Storage cost linear growth or compliance requires multi-year retention" }
    ],
    "operational": {
      "slos": [
        { "metric": "Write ingestion latency p99", "target": "< 10ms", "rationale": "10M data points/sec; WAL append must be fast" },
        { "metric": "Query latency p99 (24h range)", "target": "< 500ms", "rationale": "10K queries/sec; dashboard refresh expectation" },
        { "metric": "Data durability", "target": "99.999% (WAL + replication)", "rationale": "Metrics loss causes blind spots in alerting" },
        { "metric": "Compaction lag", "target": "< 4 hours", "rationale": "Delayed compaction causes read amplification and disk pressure" }
      ],
      "incidents": [
        { "scenario": "Cardinality explosion from bad metric labels", "detection": "Active series count spikes beyond 10M; memory pressure on HEAD block", "mitigation": "Cardinality limiter rejects new series; alert metric owner; drop offending label via relabel config" },
        { "scenario": "Compaction cannot keep up with ingestion", "detection": "L0 block count growing; disk usage accelerating; query latency spike", "mitigation": "Scale compaction workers; pause non-critical ingestion; switch to tiered compaction temporarily" },
        { "scenario": "Out-of-order write storm from IoT batch upload", "detection": "Late-arriving data exceeds 1h tolerance window; HEAD block rewrite rate spikes", "mitigation": "Buffer out-of-order writes in separate WAL; merge during next compaction cycle; rate-limit batch uploaders" }
      ],
      "costDrivers": ["SSD storage for hot tier (~30 TB at steady state)", "Compaction compute (CPU-bound merges)", "S3 cold tier for 2yr rollups", "Network for cross-node replication"],
      "multiRegion": "Write path regional (metrics stay near source). Query federation aggregates across regions for global dashboards. Replication for durability within region (RF=2). Cross-region query adds latency, which is acceptable for analytics but not for alerting."
    }
  },
  title: "Design a Time-Series Database",
  order: 86,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming write vs query workload with your interviewer. Ask about retention policies, downsampling tiers, and whether alerting integration is in scope.</p>
          <ul>
            <li>Ingest time-stamped data points at high throughput (metrics, IoT, financial ticks)</li>
            <li>Write format: <code>(metric_name, tags, timestamp, value)</code></li>
            <li>Query by metric name + tag filters + time range</li>
            <li>Aggregation queries: avg, sum, min, max, percentile over time windows</li>
            <li>Downsampling: automatically roll up high-resolution data for older data</li>
            <li>Retention policies: auto-delete data older than configured retention</li>
            <li>Tag-based indexing: efficiently filter by any combination of tags</li>
            <li>Support rate, derivative, moving average, and other time-series functions</li>
            <li>Alerting integration: trigger alerts based on threshold queries</li>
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
          <p>Your interviewer will care most about write throughput and compression efficiency. TSDBs are 95% writes: call out Gorilla compression and block-based storage before they ask how you hit 10M points/sec.</p>
          <ul>
            <li><strong>High Write Throughput</strong>: 10M+ data points/sec ingestion</li>
            <li><strong>Low Query Latency</strong>: &lt; 100ms for recent data; &lt; 5s for large historical queries</li>
            <li><strong>Storage Efficiency</strong>: 2 to 4 bytes per data point after compression</li>
            <li><strong>High Availability</strong>: 99.99% for writes</li>
            <li><strong>Horizontal Scalability</strong>: add nodes for more throughput and storage</li>
            <li><strong>Durability</strong>: no data loss for committed writes</li>
            <li><strong>Write-Optimized</strong>: 95% writes, 5% reads (typical monitoring workload)</li>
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
          <p>Run this math before you size compression. Data points per second and retention window tell you disk growth; downsampling tiers reduce long-term storage by 10 to 100x.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>Walk your interviewer through the write path left to right. Time-series database architecture based on the Prometheus TSDB model: WAL → in-memory HEAD block → immutable blocks on disk → compaction → downsampling to object store. Each stage is labeled, including why metadata is written last for durability.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: frame as append-only time-ordered writes, not OLTP: justify why PostgreSQL fails at 10M points/sec ingestion.</p>
          </div>

          <section>
            <h3>Gorilla Compression (Facebook's Time-Series Compression)</h3>
            <p>Delta-of-delta timestamps and XOR value encoding are the key insight: consecutive points in a series are similar.</p>
            <p><strong>Key insight</strong>: consecutive data points in a time series are similar.</p>
            <p><strong>Timestamp compression (Delta-of-Delta)</strong>: t0 stored full (64 bits), t1 stores delta (variable bits), t2 stores delta-of-delta (if regular interval → 1 bit). Most points: 1 bit per timestamp when scrape interval is regular.</p>
            <p><strong>Value compression (XOR)</strong>: v0 stored full (64 bits), v1 stores XOR with v0 (only changed bits), v2 same as v1 → 1 bit. For slowly changing metrics: ~2 bits per value.</p>
            <p><strong>Result</strong>: 16 bytes raw → 1.37 bytes average (12x compression). This is why TSDBs can handle 10M points/sec on modest hardware.</p>
          </section>

          <section>
            <h3>Block-Based Storage (Prometheus TSDB Model)</h3>
            <p>Block-based storage with 2-hour HEAD blocks is worth explaining: immutable blocks enable parallel scan, easy deletion, and independent caching.</p>
            <p>Time axis is divided into 2-hour blocks. HEAD block: in-memory, accepts writes. After 2h: HEAD becomes immutable block on disk → new HEAD created. Compaction merges adjacent blocks up to max block duration (e.g., 48h). Benefits: writes go to single in-memory block (fast), immutable blocks are easy to cache/replicate/backup, deletion is entire-block delete, each block has its own index for parallel scan.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
            <h3>Write API</h3>
            <CodeBlock language="text" code={`POST /api/v1/write
Content-Type: application/x-protobuf

# Prometheus exposition format:
cpu_usage{host="web-01", dc="us-east", env="prod"} 72.5 1710410700
memory_used_bytes{host="web-01", dc="us-east"} 8589934592 1710410700
http_requests_total{method="GET", path="/api", status="200"} 15234 1710410700`} />
          </section>
          <section>
            <h3>Query API (PromQL-style)</h3>
            <CodeBlock language="text" code={`GET /api/v1/query_range
  ?query=avg(cpu_usage{dc="us-east"}) by (host)
  &start=1710324300 &end=1710410700 &step=60

Response:
{
  "status": "success",
  "data": {
    "resultType": "matrix",
    "result": [
      {"metric": {"host": "web-01"},
       "values": [[1710324300, "72.5"], [1710324360, "73.1"], ...]}
    ]
  }
}`} />
          </section>
          <section>
            <h3>Admin APIs</h3>
            <CodeBlock language="text" code={`POST /api/v1/admin/retention   → Configure retention policies
POST /api/v1/admin/downsample  → Configure downsampling rules
GET  /api/v1/admin/status      → Storage node health, disk usage
POST /api/v1/admin/compact     → Trigger manual compaction`} />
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
            <h3>On-Disk Block Format (Prometheus TSDB)</h3>
            <p>Each block is a directory (named by ULID timestamp) containing: <code>meta.json</code> (time range, sample counts), <code>index</code> (inverted index mapping labels to series IDs + series metadata), <code>chunks/</code> (Gorilla-compressed data files, max 512 MB each), and <code>tombstones</code> (deletion markers). A 2-hour block for 100K series with 15-second intervals ≈ 48M samples ≈ 66 MB.</p>
          </section>
          <section>
            <h3>In-Memory (HEAD Block)</h3>
            <CodeBlock language="text" code={`HashMap<SeriesID, HeadChunk>

HeadChunk:
  labels: {__name__="cpu_usage", host="web-01", dc="us-east"}
  samples: Gorilla-compressed buffer (appends only)
  min_time, max_time, num_samples

Inverted Index (in-memory):
  label_name=label_value → BitSet of series IDs
  Fast intersection: host="web-01" AND dc="us-east" → bitwise AND`} />
          </section>
          <section>
            <h3>WAL (Write-Ahead Log)</h3>
            <p>Durability guarantees follow the append-only log pattern discussed in <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Log (WAL) and Data Durability</Link>.</p>
            <CodeBlock language="text" code={`WAL segments (sequential, append-only):
  segment-00001:
    [record_type=SERIES, series_id=1, labels={...}]
    [record_type=SAMPLES, series_id=1, t=1710410700, v=72.5]
    [record_type=SAMPLES, series_id=1, t=1710410715, v=73.1]
On restart: replay WAL → rebuild HEAD block
WAL truncated: after HEAD block is flushed to persistent block`} />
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
            <h3>High Cardinality Problem</h3>
            <p>Tags with unbounded values (user_id, request_id, IP) can create 100M unique series → 100 GB just for index. Solutions: cardinality limits (reject &gt; 100K unique tag values), pre-aggregation at ingestion, separate high-cardinality data into ClickHouse/Druid, tag value allowlisting.</p>
          </section>
          <section>
            <h3>Write Path Durability</h3>
            <p>Client → Write Gateway → WAL (fsync) → ACK client → batch to storage node → storage node WAL + in-memory HEAD. Replication options: A) Write to N replicas independently (simple, slight gaps). B) Kafka buffer → multiple consumers (no data loss). C) Storage-level replication with tiered storage like <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3-like Object Storage)</Link> as used in Cortex and Thanos.</p>
          </section>
          <section>
            <h3>Query Performance Optimization</h3>
            <p>Block pruning (skip non-overlapping blocks), series filtering via inverted index, chunk LRU cache, query splitting into parallel sub-queries, step alignment to storage resolution, results caching in Redis, materialized views. Benchmark: 1M series, 6h query, 1m step → 30 seconds unoptimized → 200ms optimized.</p>
          </section>
          <section>
            <h3>Out-of-Order Writes</h3>
            <p>Options: Reject out-of-order (simple, loses data), accept with limited window (Prometheus v2.39+: within 1h), full out-of-order support (InfluxDB, VictoriaMetrics: higher memory). Recommendation: configurable out-of-order window (e.g., 30 min).</p>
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
            <h3>Comparison: TSDB vs General-Purpose DB</h3>
            <ContentTable
              headers={["Aspect", "PostgreSQL", "TSDB"]}
              rows={[
                { aspect: "Storage", pg: "Row-based → 100+ bytes/point", tsdb: "Column/chunk → 2-4 bytes/point (50x less)" },
                { aspect: "Write pattern", pg: "B-tree index → write amplification", tsdb: "Append-only → no index maintenance during write" },
                { aspect: "Compression", pg: "No time-series patterns", tsdb: "Gorilla compression → 12x" },
                { aspect: "Throughput", pg: "10K writes/sec max", tsdb: "10M writes/sec" },
              ]}
            />
            <p>When PostgreSQL IS appropriate: low cardinality + low volume (&lt; 1K writes/sec), need joins with relational data. TimescaleDB extension bridges the gap.</p>
          </section>
          <section>
            <h3>Multi-Tenancy & Isolation</h3>
            <p>Strategies: Tenant ID as top-level label (simple but noisy neighbor), per-tenant ingester (better isolation, more overhead), per-tenant storage (best isolation, easy billing). Rate limiting per tenant: write rate, series cardinality, query rate and timeout.</p>
          </section>
          <section>
            <h3>Worked Query Latency Example</h3>
            <p>
              Query: <code>avg(cpu_usage) WHERE host=&quot;api-1&quot; AND region=&quot;us-east&quot; [last 24h, step=1m]</code>
            </p>
            <ul>
              <li>Index lookup: label matchers → ~50 series IDs (~2ms)</li>
              <li>Block pruning: 24h at 2h/block → 12 blocks x 50 series = 600 block reads</li>
              <li>Cache hit (80%): ~120 disk reads x 5ms = 600ms; cache miss adds ~2s</li>
              <li>Aggregation: 1,440 points/series x 50 series in-memory (~50ms)</li>
              <li><strong>Total p99: ~800ms hot cache, ~2.5s cold</strong>, highlighting why downsampling to 5m resolution is critical for dashboards spanning weeks.</li>
            </ul>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Frame as append-only, not OLTP random writes (5 min)</li>
                  <li>Gorilla compression: delta-of-delta + XOR encoding (6 min)</li>
                  <li>Block storage: HEAD block → flush → compaction (5 min)</li>
                  <li>WAL durability + inverted label index (5 min)</li>
                  <li>High cardinality is the silent killer: cap labels (4 min)</li>
                </ul>
              </li>
              <li>Frame as fundamentally different from OLTP: append-only time-ordered writes, not random read/write on indexed rows: justify why PostgreSQL fails at 10M points/sec.</li>
              <li>Explain Gorilla compression: delta-of-delta timestamps and XOR value encoding exploit temporal locality: ~12x compression vs raw storage.</li>
              <li>Walk through block-based storage: in-memory HEAD block → flush immutable 2-hour blocks → background compaction merges adjacent blocks.</li>
              <li>WAL for write durability; inverted index (label → series IDs) for query-time series filtering via bitwise AND on label matchers.</li>
              <li>High cardinality is the silent killer: unbounded tags like <code>user_id</code> or <code>request_id</code> explode the index; enforce limits and route high-cardinality data to ClickHouse.</li>
              <li>Query optimization: block pruning by time range, chunk LRU cache, parallel sub-queries, and step alignment to storage resolution.</li>
              <li>Common pitfall: using a TSDB as a general-purpose database with joins: it excels at time-range scans, not relational queries across entities.</li>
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
            <h3>Write Path Optimization: LSM-Tree vs B-Tree for Time-Series</h3>
            <p>Time-series stores trade query flexibility against ingestion throughput, contrasting wide events with a narrow metrics schema.</p>
            <p><strong>B-Tree</strong> (PostgreSQL, MySQL): Good for random reads, but random writes cause page splits (write amplification). Not optimized for sequential time-range writes. At 10M writes/sec: too slow.</p>
            <p><strong>LSM-Tree</strong> (Cassandra, InfluxDB, Prometheus): Write to in-memory MemTable (sorted by timestamp) → flush to immutable SSTable → background compaction merges and compresses. Sequential disk writes, perfect for ordered timestamps, high write throughput (in-memory buffer absorbs bursts). Gorilla compression achieves 1.37 bytes per data point. Read amplification is the trade-off (check multiple SSTables).</p>
          </section>

          <section>
            <h3>Cardinality Explosion: The TSDB Killer</h3>
            <p><strong>Low cardinality:</strong> <code>{"cpu_usage{host=\"web-01\"}"}</code> → 100 series for 100 hosts.</p>
            <p><strong>High cardinality (dangerous):</strong> <code>{"http_requests{path=\"/api/users/12345\"}"}</code> → 500M unique paths. Cardinality bomb: adding user_id tag → 1M users x 100 metrics = 100M series → OOM crash.</p>
            <p><strong>Solutions:</strong> label value limits (reject &gt; 10K unique values), label normalization (use cohort labels instead of user_id), hierarchical metrics (roll up to coarser granularity), Bloom filter on series existence (1 GB for 100M series, O(1) check). Rule of thumb: max 1M unique series per Prometheus instance.</p>
          </section>

          <section>
            <h3>Downsampling and Retention: The Storage Cost Equation</h3>
            <p><strong>Tier 1 (0-7 days raw)</strong>: Every data point. 24 TB total.</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 2 (7-90 days, 1-min aggregates)</strong>: MAX, AVG, MIN, P95 per minute. 28 GB (1000x compression).</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 3 (90 days - 2 years, 1-hour aggregates)</strong>: ~1 GB. Total: ~25 TB vs ~10 PB without downsampling (400x reduction). Implementation: streaming aggregation via pipelines such as <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link> (Flink + Kafka), or TimescaleDB continuous aggregates.</p>
          </section>
        </div>
      ),
    },
  ],
};
