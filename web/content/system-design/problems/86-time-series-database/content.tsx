import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Data points / sec (ingestion)", calculation: "From Data points / day ÷ 86400 (+ peak factor in value)", value: "10M" },
  { metric: "Unique time series (cardinality)", calculation: "Given (assumption documented in value)", value: "10M" },
  { metric: "Avg tags per series", calculation: "Given (typical workload assumption)", value: "5–10" },
  { metric: "Raw data point size", calculation: "Given (assumption documented in value)", value: "16 bytes (8B timestamp + 8B value)" },
  { metric: "Compressed data point", calculation: "Given (assumption documented in value)", value: "2–4 bytes (Gorilla compression)" },
  { metric: "Raw ingestion bandwidth", calculation: "10M × 16B", value: "160 MB/sec" },
  { metric: "Compressed storage / day", calculation: "Given", value: "~3.5 TB/day" },
  { metric: "Query rate", calculation: "Given (assumption documented in value)", value: "10K queries/sec" },
];



const kafkaEventDesign = `Topic: time_series_database-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "time_series_database-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: time_series_database-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Time-Series Database: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("86-time-series-database");
export const content: ProblemContent = {
  slug: "86-time-series-database",
  title: "Design a Time-Series Database",
  order: 86,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Write Throughput</strong>: 10M+ data points/sec ingestion</li>
          <li><strong>Low Query Latency</strong>: &lt; 100ms for recent data; &lt; 5s for large historical queries</li>
          <li><strong>Storage Efficiency</strong>: 2–4 bytes per data point after compression</li>
          <li><strong>High Availability</strong>: 99.99% for writes</li>
          <li><strong>Horizontal Scalability</strong>: add nodes for more throughput and storage</li>
          <li><strong>Durability</strong>: no data loss for committed writes</li>
          <li><strong>Write-Optimized</strong>: 95% writes, 5% reads (typical monitoring workload)</li>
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
        <>
          <p><em>Time-series database architecture based on the Prometheus TSDB model: WAL → in-memory HEAD block → immutable blocks on disk → compaction → downsampling to object store.</em></p>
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
          <section>
            <h3>Gorilla Compression (Facebook's Time-Series Compression)</h3>
            <p><strong>Key insight</strong>: consecutive data points in a time series are similar.</p>
            <p><strong>Timestamp compression (Delta-of-Delta)</strong>: t0 stored full (64 bits), t1 stores delta (variable bits), t2 stores delta-of-delta (if regular interval → 1 bit). Most points: 1 bit per timestamp when scrape interval is regular.</p>
            <p><strong>Value compression (XOR)</strong>: v0 stored full (64 bits), v1 stores XOR with v0 (only changed bits), v2 same as v1 → 1 bit. For slowly changing metrics: ~2 bits per value.</p>
            <p><strong>Result</strong>: 16 bytes raw → 1.37 bytes average (12× compression). This is why TSDBs can handle 10M points/sec on modest hardware.</p>
          </section>

          <section>
            <h3>Block-Based Storage (Prometheus TSDB Model)</h3>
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
            <p>Client → Write Gateway → WAL (fsync) → ACK client → batch to storage node → storage node WAL + in-memory HEAD. Replication options: A) Write to N replicas independently (simple, slight gaps). B) Kafka buffer → multiple consumers (no data loss). C) Storage-level replication with S3 (Cortex/Thanos).</p>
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
                { aspect: "Storage", pg: "Row-based → 100+ bytes/point", tsdb: "Column/chunk → 2-4 bytes/point (50× less)" },
                { aspect: "Write pattern", pg: "B-tree index → write amplification", tsdb: "Append-only → no index maintenance during write" },
                { aspect: "Compression", pg: "No time-series patterns", tsdb: "Gorilla compression → 12×" },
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
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame as fundamentally different from OLTP: append-only time-ordered writes, not random read/write on indexed rows — justify why PostgreSQL fails at 10M points/sec.</li>
              <li>Explain Gorilla compression: delta-of-delta timestamps and XOR value encoding exploit temporal locality — ~12× compression vs raw storage.</li>
              <li>Walk through block-based storage: in-memory HEAD block → flush immutable 2-hour blocks → background compaction merges adjacent blocks.</li>
              <li>WAL for write durability; inverted index (label → series IDs) for query-time series filtering via bitwise AND on label matchers.</li>
              <li>High cardinality is the silent killer — unbounded tags like <code>user_id</code> or <code>request_id</code> explode the index; enforce limits and route high-cardinality data to ClickHouse.</li>
              <li>Query optimization: block pruning by time range, chunk LRU cache, parallel sub-queries, and step alignment to storage resolution.</li>
              <li>Common pitfall: using a TSDB as a general-purpose database with joins — it excels at time-range scans, not relational queries across entities.</li>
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
            <p><strong>B-Tree</strong> (PostgreSQL, MySQL): Good for random reads, but random writes cause page splits (write amplification). Not optimized for sequential time-range writes. At 10M writes/sec: too slow.</p>
            <p><strong>LSM-Tree</strong> (Cassandra, InfluxDB, Prometheus): Write to in-memory MemTable (sorted by timestamp) → flush to immutable SSTable → background compaction merges and compresses. Sequential disk writes, perfect for ordered timestamps, high write throughput (in-memory buffer absorbs bursts). Gorilla compression achieves 1.37 bytes per data point. Read amplification is the trade-off (check multiple SSTables).</p>
          </section>

          <section>
            <h3>Cardinality Explosion: The TSDB Killer</h3>
            <p><strong>Low cardinality:</strong> <code>{"cpu_usage{host=\"web-01\"}"}</code> → 100 series for 100 hosts.</p>
            <p><strong>High cardinality (dangerous):</strong> <code>{"http_requests{path=\"/api/users/12345\"}"}</code> → 500M unique paths. Cardinality bomb: adding user_id tag → 1M users × 100 metrics = 100M series → OOM crash.</p>
            <p><strong>Solutions:</strong> label value limits (reject &gt; 10K unique values), label normalization (use cohort labels instead of user_id), hierarchical metrics (roll up to coarser granularity), Bloom filter on series existence (1 GB for 100M series, O(1) check). Rule of thumb: max 1M unique series per Prometheus instance.</p>
          </section>

          <section>
            <h3>Downsampling and Retention: The Storage Cost Equation</h3>
            <p><strong>Tier 1 (0-7 days raw)</strong>: Every data point. 24 TB total.</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 2 (7-90 days, 1-min aggregates)</strong>: MAX, AVG, MIN, P95 per minute. 28 GB (1000x compression).</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 3 (90 days - 2 years, 1-hour aggregates)</strong>: ~1 GB. Total: ~25 TB vs ~10 PB without downsampling (400x reduction). Implementation: Flink + Kafka for streaming aggregation, or TimescaleDB continuous aggregates.</p>
          </section>
        </div>
      ),
    },
  ],
};
