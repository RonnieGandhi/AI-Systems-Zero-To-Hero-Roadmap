import Link from "@/components/link";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Data points / sec (ingestion)", calculation: "Design target", value: "10M" },
  { metric: "Unique time series (cardinality)", calculation: "Design target", value: "10M" },
  { metric: "Implied sample interval", calculation: "10M points/sec ÷ 10M series (a 15 second scrape of 10M series would be only ~667K points/sec)", value: "1 point per series per second" },
  { metric: "Avg tags per series", calculation: "Typical workload assumption", value: "5 to 10" },
  { metric: "Raw data point size", calculation: "8B timestamp + 8B value", value: "16 bytes" },
  { metric: "Compressed data point (planning range)", calculation: "Gorilla's published average is 1.37 bytes (16 ÷ 1.37 ≈ 12x) and Prometheus documents 1 to 2 bytes, but a recomputed mix is about 2.2 bytes and noisy gauges reach about 4 bytes (derived below)", value: "2 to 4 bytes" },
  { metric: "Compressed data point (sizing)", calculation: "About 2 bits of timestamp + about 31 bits of value for a gauge whose value changes on almost every sample (33 bits, about 4 bytes)", value: "4 bytes" },
  { metric: "Raw ingestion bandwidth", calculation: "10M x 16B", value: "160 MB/sec" },
  { metric: "Data points / day", calculation: "10M x 86,400 s", value: "864 billion" },
  { metric: "Compressed storage / day", calculation: "864 billion points x 4 bytes (about 1.7 TB at 2B and 1.2 TB at 1.37B), per copy", value: "~3.5 TB/day" },
  { metric: "Raw tier (days 0 to 7)", calculation: "3.5 TB/day x 7 days", value: "~24 TB" },
  { metric: "Aggregates kept per rollup bucket", calculation: "count, sum, min and max, each stored as its own series (AVG = sum ÷ count)", value: "4" },
  { metric: "Bytes per rollup bucket", calculation: "count 1B + min 4B + max 4B + sum 7B (derived below)", value: "16 bytes" },
  { metric: "1-minute buckets per series", calculation: "1,440 per day x 90 days of retention", value: "129,600" },
  { metric: "1-hour buckets per series", calculation: "24 per day x 730 days of retention", value: "17,520" },
  { metric: "1-minute tier (days 0 to 90)", calculation: "10M series x 129,600 buckets x 16B", value: "~21 TB" },
  { metric: "1-hour tier (days 0 to 730)", calculation: "10M series x 17,520 buckets x 16B", value: "~2.8 TB" },
  { metric: "Total retained with downsampling", calculation: "24 TB + 21 TB + 2.8 TB", value: "~48 TB" },
  { metric: "Query rate", calculation: "Design target", value: "10K queries/sec" },
];

const kafkaEventDesign = `topics:
  metrics-raw:
    partitions: 256            # partition by hash(metric_name + sorted_tags)
    retention: 24h             # ingestion buffer, blocks persist to S3 after the HEAD flush
    replication_factor: 3
    min_insync_replicas: 2
    producers: [Write Gateway, Telegraf agents, Prometheus remote_write]
    consumers: [Ingester nodes]   # replay on crash before the WAL catches up

  compaction-events:
    partitions: 32             # partition by shard_id
    retention: 7d
    producers: [Block Compactor]  # emits an event when a HEAD block is flushed to an immutable block
    consumers: [Downsampler, Retention Manager]  # Downsampler builds the 1m and 1h tiers from raw

  out-of-order-drops:
    description: low volume audit stream for points that arrive outside the allowed window
    consumers: [cardinality guard alerts, client SDK telemetry]`;



export const content: ProblemContent = {
  slug: "86-time-series-database",
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy append-only store where Gorilla compression, immutable time blocks and a label inverted index make 10M points/sec cheap, and cardinality is what breaks it.",
    decisions: [
      { choice: "WAL then in-memory HEAD block, flushed to immutable 2-hour blocks", why: "Writes append to one memory block, and immutable blocks are easy to cache, replicate and delete whole." },
      { choice: "Gorilla compression with delta-of-delta timestamps and XOR values", why: "Consecutive points are similar, so a regular scrape interval costs about 1 bit per timestamp." },
      { choice: "Inverted index from label to series IDs", why: "Two label filters become a bitwise AND of series ID bitsets instead of a scan over 10M series." },
      { choice: "Rollups built from sealed blocks, tier picked by query range", why: "Count, sum, min and max merge exactly, so long dashboards read 16 byte buckets while raw ages out." },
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
  relatedConcepts: ["06-sql-vs-nosql", "09-sharding-and-partitioning", "10-indexing-and-query-optimization", "23-wal-and-data-durability", "33-time-series-and-metrics-storage"],
  seniorDepth: {
    slug: "86-time-series-database",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Trace the write path end to end: WAL, in-memory HEAD block, immutable 2-hour blocks and Gorilla compression. Explain why append-only storage reaches 10M points/sec where a B-tree cannot, and show the capacity math (160 MB/sec raw, about 3.5 TB/day compressed).",
      arch50:
        "Add the label inverted index with bitset intersection, the cardinality limiter at ingestion, and the three retention tiers with their storage math (24 TB raw, 21 TB at 1-minute resolution, 2.8 TB at 1-hour resolution, from a 16 byte bucket of count, sum, min and max).",
      arch75:
        "Go deep on compaction backlog and what breaks at 10x, the 30 minute out-of-order window, tiered storage with blocks on S3 in the Cortex and Thanos style, and global dashboards over regional writes with query federation.",
    },
    preamble: {
      prompt:
        "Design a time-series database that ingests 10M data points per second across 10M unique series, answers 10K aggregation queries per second, and applies downsampling and retention policies automatically.",
      clarifyingQuestions: [
        {
          question: "Is this a monitoring workload with regular scrape intervals, or IoT and tick data with irregular and bursty arrivals?",
          why: "Regular intervals cost about 1 bit per timestamp under delta-of-delta encoding, so the 2 to 4 byte plan holds comfortably. Bursty or irregular data pushes the cost toward the top of that range and forces a real out-of-order write path.",
        },
        {
          question: "What is the cardinality budget, and who owns a label that blows through it?",
          why: "10M series is manageable, but one unbounded label such as user_id can create 100M series and about 100 GB of index. The answer decides whether the Write Gateway enforces a limit of 100K unique values per label and how metric owners get alerted.",
        },
        {
          question: "How far back do queries go, and at what resolution?",
          why: "This sets the retention tiers. Raw data for 7 days, 1-minute aggregates to day 90 and 1-hour aggregates to 2 years cost about 48 TB per copy, compared with about 2.5 PB for two years of raw compressed data.",
        },
        {
          question: "How late can a data point arrive, and is it acceptable to drop a late one?",
          why: "Accepting late points inside a 30 minute window needs a separate out-of-order WAL that merges at compaction. Rejecting them is simpler but silently loses the data of IoT devices that upload batches after reconnecting.",
        },
      ],
      inScope: [
        "Ingestion path with WAL, in-memory HEAD block and Gorilla compression",
        "Label inverted index and series filtering by tag combinations",
        "Compaction, downsampling tiers and retention enforcement",
        "Cardinality limits and out-of-order write handling",
        "Query path with block pruning, chunk caching and result caching",
      ],
      outOfScope: [
        "Alert rule authoring and notification routing (the database only serves threshold queries)",
        "Dashboard UI and PromQL parser internals",
        "Tenant billing and quota management beyond per-tenant rate limits",
      ],
      assumptions: [
        "10M data points/sec across 10M unique series, so each series reports about once per second on average",
        "Gorilla compression budgeted at 2 to 4 bytes per point, which gives about 3.5 TB/day at the 4 byte end, and each rollup bucket costing 16 bytes for its count, sum, min and max",
        "10K queries/sec, with p99 under 100ms for recent data and under 5s for large historical ranges",
        "99.99% write availability and no data loss for acknowledged writes",
        "Retention of 7 days raw, 90 days at 1-minute resolution and 2 years at 1-hour resolution",
      ],
    },
    probes: [
      {
        question: "Why not just use PostgreSQL, and when would it be fine?",
        answer:
          "PostgreSQL stores each point as a row of about 100 bytes once the heap tuple and its index entry are counted, and it updates a B-tree on every insert, so one node typically sustains tens of thousands of inserts per second even with batching. That is two to three orders of magnitude below the 10M points/sec target. A time-series database appends to a WAL and an in-memory HEAD block and compresses to 2 to 4 bytes per point, so it also stores 25x to 50x less data. PostgreSQL with the TimescaleDB extension is the right call when volume stays low (roughly under a few thousand writes/sec) or when you need joins with relational data.",
        level: "senior",
      },
      {
        question: "How does Gorilla reach about 1.37 bytes per point, and why do you plan for 2 to 4 bytes?",
        answer:
          "Timestamps use delta-of-delta encoding, so a regular scrape interval costs 1 bit, and values are XORed with the previous value, so a repeated value costs 1 bit and a slowly drifting one only a few bits. Facebook measured an average of 1.37 bytes per point, a 12x reduction from 16 bytes. Recomputing from the paper's own mix of encodings gives about 2.2 bytes, and a noisy gauge whose value changes on every sample costs about 33 bits, or 4 bytes. Real fleets have noisy gauges and irregular intervals, so the capacity plan budgets 2 to 4 bytes. At 10M points/sec that is 1.7 to 3.5 TB/day per copy, and the sizing uses the 4 byte end so a noisy week does not blow the disk budget.",
        level: "senior",
      },
      {
        question: "How do you resolve a query with two label matchers quickly across 10M series?",
        answer:
          "Each label pair maps to a bitset of series IDs, so two matchers become a bitwise AND over two 10M-bit sets of about 1.25 MB each, instead of a scan over 10M series. The index holds 50M to 100M entries for 10M series with 5 to 10 tags. In the worked example the lookup returns about 50 series in roughly 2ms, block pruning limits a 24h query to 12 two-hour blocks, and the modeled total is about 650ms warm and 3s cold. The price is index memory, which is why cardinality is capped.",
        level: "senior",
      },
      {
        question: "An ingester crashes before it flushes the HEAD block. What is lost and how is it rebuilt?",
        answer:
          "Nothing acknowledged is lost. The client received its 204 only after the Write Gateway fsynced its WAL, and the ingester appends each batch to its own WAL before updating the HEAD block. On restart it replays the WAL segments to rebuild HEAD and then catches up from the metrics-raw topic, which keeps 24h at replication factor 3 with min.insync.replicas of 2. Replay time grows with WAL size, so the WAL is truncated after every 2-hour flush to keep restarts bounded.",
        level: "staff",
      },
      {
        question: "A deploy adds user_id as a label on a request metric. What happens, and how do you stop it?",
        answer:
          "With 1M users and 100 metrics that is 100M new series, about 100 GB of index and enough memory pressure to OOM the ingesters. The Write Gateway validates cardinality, so the limiter rejects new series once a label passes 100K unique values, the metric owner is alerted, and relabel config drops the label. A Bloom filter on series existence, about 120 MB for 100M series at a 1% false-positive rate (about 9.6 bits per series), lets the gateway check cheaply whether a series is new. Legitimately high-cardinality questions, such as per-user analytics, belong in ClickHouse or Druid instead.",
        level: "staff",
      },
      {
        question: "How do rollups work, and what do you give up by keeping 1-minute data instead of raw after day 7?",
        answer:
          "The compactor emits a compaction event when it seals a block, and the downsampler computes count, sum, min and max per minute and later per hour, storing each aggregate as its own series, with AVG derived as sum ÷ count. Those four merge exactly, so the hourly bucket is built from the minute buckets without error. A bucket costs about 16 bytes, so the tiers cost about 24 TB raw, 21 TB at 1-minute resolution and 2.8 TB at 1-hour resolution, about 48 TB in total instead of about 2.5 PB for raw compressed data. The query frontend picks the tier by range, so a dashboard spanning weeks reads the 1-minute tier at 1,440 points per series per day instead of 86,400 raw points, and a multi-month view reads the 1-hour tier at 24 points per day. You lose the shape inside each bucket, such as how long a spike lasted, although min and max still record its height. Percentiles are only exact inside the 7-day raw window, because a P95 cannot be rebuilt from minute P95 values.",
        level: "staff",
      },
      {
        question: "What is the first thing that breaks as traffic grows 10x?",
        answer:
          "Compaction breaks first, not ingestion. At 100M points/sec the raw stream is 1.6 GB/sec and about 35 TB/day compressed, and writes stay cheap appends, so ingesters keep accepting data while background merges fall behind. The count of uncompacted 2-hour blocks climbs, every query touches more blocks, read amplification raises latency and disks fill. The fix is more compaction workers and nodes, plus a temporary switch from leveled to tiered compaction, which accepts higher read amplification in exchange for lower write amplification, so each merge costs less while the backlog drains. Alert when the L0 block count passes 100 or compaction lag passes 4 hours.",
        level: "senior",
      },
      {
        question: "Why a 30 minute out-of-order window instead of accepting any late point?",
        answer:
          "Accepting arbitrarily late points means writing into blocks that are already sealed, which is why Prometheus offers out-of-order ingestion only as an opt-in window that adds memory, WAL and query cost as it grows. A 30 minute window fits inside the 2-hour HEAD block, so late points still land in memory, while anything older is rejected and recorded on the out-of-order-drops topic for audit. For an IoT batch upload, late points inside the window go to a separate WAL and merge at the next compaction, and uploaders are rate limited. The cost is that a device offline for longer than 30 minutes loses its oldest backlog.",
        level: "staff",
      },
      {
        question: "How do you serve one global dashboard when writes are regional?",
        answer:
          "Writes stay in the region that produces the metrics, so each region runs its own gateways, Kafka, ingesters and blocks and ingestion never crosses a WAN. A query federation layer fans the query out to every region, merges the partial results and caches them in Redis, which adds cross-region latency. That is fine for dashboards, and the rollup tiers keep it cheap because a weekly view reads 1-minute or 1-hour aggregates instead of raw points. Alert rules must evaluate inside the owning region so a broken inter-region link cannot blind them.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-node Prometheus-style TSDB",
        description:
          "One node with a WAL, an in-memory HEAD block and local SSD blocks answers PromQL queries. It handles up to about 1M points/sec on large hardware and stays within this design's budget of 1M active series per instance.",
        components: ["WAL", "In-memory HEAD block", "Local SSD storage", "PromQL query engine"],
        trigger: "Ingestion passes 1M points/sec, active series approach 1M, or retention beyond 30 days outgrows one disk.",
      },
      {
        phase: "Phase 2: Sharded ingestion with downsampling tiers",
        description:
          "Stateless Write Gateways validate cardinality and publish to the 256-partition metrics-raw topic, keyed by the hash of metric name plus sorted tags. At least 10 ingester shards own about 1M series each, compaction workers merge blocks, and the downsampler builds the 1-minute and 1-hour tiers to reach 10M points/sec and 10K queries/sec.",
        components: ["Write Gateway with cardinality limiter", "Kafka metrics-raw", "Sharded ingesters", "Compaction workers", "Downsampler", "Query frontend with Redis cache"],
        trigger: "Local SSD holding the 24 TB raw tier and the 21 TB 1-minute tier becomes the main cost, or cold range-query p99 approaches the 5 second target.",
      },
      {
        phase: "Phase 3: Tiered storage and regional federation",
        description:
          "The 24 TB raw tier stays on SSD, the 1-minute tier moves to cheaper warm disk, and the 1-hour tier lives on S3 as uploaded blocks in the Cortex and Thanos style. A federation layer merges results across regions, and an out-of-order buffer absorbs IoT batch uploads.",
        components: ["Tiered storage (SSD and S3)", "Query federation layer", "Out-of-order write buffer", "Regional Kafka clusters"],
        trigger: "Storage cost grows linearly with retention requests, or compliance requires multi-year retention across regions.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Write acknowledgement latency p99",
          target: "< 10ms",
          rationale: "The acknowledgement follows a WAL fsync at the Write Gateway, so this bounds how long a client waits at 10M points/sec before it can move on safely.",
        },
        {
          metric: "Recent-data query latency p99",
          target: "< 100ms",
          rationale: "Queries over the last 2 hours are answered from the in-memory HEAD block and the inverted index, which matches the non-functional target.",
        },
        {
          metric: "Historical range query latency p99",
          target: "< 5s",
          rationale: "Large dashboard ranges read pruned blocks and rollup tiers, and the 24h worked example lands near 3s with a cold cache.",
        },
        {
          metric: "Write availability",
          target: "99.99%",
          rationale: "A gap in metrics becomes a blind spot in alerting, so gateways are stateless and replicated, and Kafka buffers 24h behind an ingester outage.",
        },
        {
          metric: "Acknowledged points lost on a single node failure",
          target: "0",
          rationale: "The WAL is fsynced before the 204, and metrics-raw uses replication factor 3 with min.insync.replicas of 2.",
        },
        {
          metric: "Compaction lag",
          target: "< 4 hours",
          rationale: "Four hours is two 2-hour blocks of backlog, which is where read amplification starts hurting query latency and disk usage.",
        },
      ],
      incidents: [
        {
          scenario: "Cardinality explosion from a bad metric label",
          detection: "The new-series rate spikes, active series pass the 10M target, and HEAD block memory climbs on the ingesters.",
          mitigation:
            "The limiter rejects new series, the metric owner is alerted, and the offending label is dropped through relabel config. High-cardinality data is routed to ClickHouse or Druid.",
        },
        {
          scenario: "Compaction cannot keep up with ingestion",
          detection: "The L0 block count passes 100, compaction lag passes 4 hours, disk usage accelerates and query latency rises.",
          mitigation:
            "Scale compaction workers, pause non-critical ingestion, and switch to tiered compaction temporarily until the backlog drains.",
        },
        {
          scenario: "Out-of-order write storm from an IoT batch upload",
          detection: "The rate on the out-of-order-drops topic spikes and writes arrive older than the 30 minute window.",
          mitigation:
            "Buffer in-window late points in a separate WAL and merge them at the next compaction, and rate-limit the batch uploaders. Points older than the window are rejected and recorded on the out-of-order-drops topic for audit.",
        },
        {
          scenario: "Ingester crashes before flushing its HEAD block",
          detection: "The node misses heartbeats, its series ownership is reassigned, and consumer lag on its metrics-raw partitions grows.",
          mitigation:
            "The restarted ingester replays its WAL to rebuild HEAD and then catches up from Kafka, which retains 24h, so no acknowledged point is lost.",
        },
      ],
      costDrivers: [
        "SSD for the 7-day raw tier, about 24 TB per copy before replication",
        "Compaction CPU, because merges are CPU-bound and scale with block count",
        "S3 for the 1-hour tier (about 2.8 TB) and for uploaded blocks",
        "Kafka storage and network for 24h retention at replication factor 3 on metrics-raw",
        "Query fan-out compute and the Redis results cache",
      ],
      multiRegion:
        "Writes stay regional so metrics stay near their source, with each region running its own gateways, Kafka, ingesters and S3 buckets. Query federation merges results across regions for global dashboards, and the extra cross-region latency is acceptable for analytics but not for alerting, so alert rules evaluate in the region that owns the data. Cardinality limits and the 30 minute out-of-order window are enforced per region.",
    },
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
          <p>Start by confirming the write and query workload with your interviewer. Ask about retention policies and downsampling tiers, and whether alerting integration is in scope.</p>
          <ul>
            <li>Ingest time-stamped data points at high throughput (metrics, IoT, financial ticks)</li>
            <li>Write format: <code>(metric_name, tags, timestamp, value)</code></li>
            <li>Query by metric name, tag filters and time range</li>
            <li>Aggregation queries: avg, sum, min, max and percentile over time windows (percentiles are exact only while raw data exists)</li>
            <li>Downsampling: automatically roll up high-resolution data as it ages</li>
            <li>Retention policies: auto-delete data older than the configured retention</li>
            <li>Tag-based indexing: efficiently filter by any combination of tags</li>
            <li>Support rate, derivative, moving average and other time-series functions</li>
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
          <p>Your interviewer will care most about write throughput and compression efficiency. A monitoring workload is overwhelmingly writes, so call out Gorilla compression and block-based storage before they ask how you hit 10M points/sec.</p>
          <ul>
            <li><strong>High Write Throughput</strong>: 10M+ data points/sec ingestion</li>
            <li><strong>Low Query Latency</strong>: &lt; 100ms for recent data and &lt; 5s for large historical queries</li>
            <li><strong>Storage Efficiency</strong>: 2 to 4 bytes per data point after compression (Gorilla&apos;s published average of 1.37 bytes is what Facebook measured on its own fleet)</li>
            <li><strong>High Availability</strong>: 99.99% for writes</li>
            <li><strong>Horizontal Scalability</strong>: add nodes for more throughput and storage</li>
            <li><strong>Durability</strong>: no data loss for committed writes</li>
            <li><strong>Write-Optimized</strong>: 95% writes and 5% reads in a typical monitoring workload</li>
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
          <p>Start from the ingest rate and the retention window, because the byte cost of one compressed sample and of one rollup bucket decides every disk figure below. The downsampling tiers then shrink long-term storage by about 15x for the 1-minute tier and about 900x for the 1-hour tier compared with keeping raw data for the same days.</p>
          <CapacityTable rows={capacityRows} />
          <h4>Reading the Numbers</h4>
          <p>10M points/sec spread over 10M series means each series reports about once per second, so the raw tier holds one-second data. Gorilla&apos;s published average of 1.37 bytes per point (16 bytes ÷ 1.37 ≈ 12x) is what Facebook measured on its own fleet, and it is the optimistic end for a general workload. The plan budgets up to 4 bytes to leave headroom for noisy values and irregular intervals, and the ~3.5 TB/day figure uses that 4 byte budget (10M x 86,400 s x 4B ≈ 3.46 TB). All storage figures are per copy, before replication, and they cover sample chunks only, so the index, the WAL and Kafka storage come on top.</p>
          <h4>Deriving the Bytes per Sample</h4>
          <p>A compressed sample is a timestamp plus a value, and Gorilla prices each separately. A timestamp whose delta-of-delta is zero costs 1 bit, and the paper reports that about 96% of timestamps compress to that single bit. The rest cost 9 to 36 bits, so the average is about 2 bits. A value equal to the previous one costs 1 bit. Any other value costs 2 control bits plus the XOR&apos;s meaningful bits, and 11 more bits to describe the bit window when it does not fit the previous one. The paper reports that 51% of values cost 1 bit, 30% cost 26.6 bits on average and 19% cost 36.9 bits on average.</p>
          <ContentTable
            headers={["Case", "Where the figure comes from", "Bits per sample", "Bytes per sample"]}
            rows={[
              { case: "Facebook's published average", source: "Gorilla paper, measured on its production fleet", bits: "about 11", bytes: "1.37" },
              { case: "Prometheus documentation", source: "Stated as an average of 1 to 2 bytes per sample", bits: "8 to 16", bytes: "1 to 2" },
              { case: "Gorilla's reported mix, recomputed", source: "2 bits of timestamp + (0.51 x 1 + 0.30 x 26.6 + 0.19 x 36.9 = 15.5 bits of value)", bits: "about 17.5", bytes: "about 2.2" },
              { case: "Planning case, noisy gauge", source: "2 bits of timestamp + about 31 bits of value, the weighted average of the two changed-value encodings (7.98 + 7.01) ÷ 0.49", bits: "about 33", bytes: "about 4" },
              { case: "Unrounded float64 sensor data", source: "1 bit of timestamp + 65 bits of value (2 control + 5 + 6 window bits + about 52 mantissa bits)", bits: "about 66", bytes: "about 8, outside the plan" },
            ]}
          />
          <p>The recomputed mix lands above the paper&apos;s 1.37 bytes headline, so treat 1.37 as a best case and plan from the 2 to 4 byte range. The 4 byte end is the case where almost every value changes on every sample. Data that approaches 8 bytes is almost incompressible by XOR, and the fix is to round values at ingestion (for example to three decimals) before they reach the store, not to budget more disk.</p>
          <h4>Deriving the Rollup Bucket</h4>
          <p>Each rollup bucket keeps four aggregates, and each aggregate is stored as its own series with one sample per bucket. The four are count, sum, min and max because they merge exactly. The 1-hour bucket is built from 60 one-minute buckets by adding the counts, adding the sums, taking the smallest min and taking the largest max, and the average at any resolution is sum ÷ count. An average of averages is wrong whenever bucket counts differ, which is why AVG is derived and not stored. A percentile cannot be merged at all, because the P95 of 60 minute-level P95 values is not the hourly P95. So the rollup tiers do not store P95, exact percentiles are served from the 7-day raw window, and a service that needs long-range percentiles emits histogram bucket counters as ordinary series. Thanos downsampled blocks keep the same count, sum, min and max aggregates.</p>
          <ContentTable
            headers={["Aggregate", "Why it costs this much", "Bytes per bucket"]}
            rows={[
              { aggregate: "count", why: "Always 60 per minute (3,600 per hour) when no scrape is missed, so the timestamp and value cost about 1 bit each, and a byte is budgeted for gaps", bytes: "1" },
              { aggregate: "min", why: "A real raw value, so it costs what a raw sample costs at the planning budget", bytes: "4" },
              { aggregate: "max", why: "Same as min", bytes: "4" },
              { aggregate: "sum", why: "A float64 total whose low mantissa bits look random: 1 bit of timestamp + 13 bits of control and window + about 44 meaningful bits is 58 bits, which is about 7 bytes", bytes: "7" },
              { aggregate: "Bucket total", why: "1 + 4 + 4 + 7", bytes: "16" },
            ]}
          />
          <p>Per series per day, raw costs 86,400 samples x 4B = 345.6 KB, the 1-minute tier costs 1,440 buckets x 16B = 23 KB (15x less) and the 1-hour tier costs 24 buckets x 16B = 384B (900x less). If the raw values are rounded or integer-valued and compress at about 2 bytes, min and max drop to 2 bytes and the sum to about 4 bytes, so a bucket costs about 9 bytes. With 2 byte samples and 9 byte buckets the same tiers hold about 12 TB raw, 12 TB at 1 minute and 1.6 TB at 1 hour, about 25 TB in total. Disks are bought for the 48 TB planning case.</p>
          <h4>Why the Tiers Overlap in Time</h4>
          <p>The downsampler runs on every <code>compaction-events</code> message, so a rollup bucket is written within hours of its raw data being sealed. That makes the tiers overlap. The 1-minute tier holds days 0 to 90 (1,440 x 90 = 129,600 buckets per series) and the 1-hour tier holds days 0 to 730 (24 x 730 = 17,520 buckets per series), while raw data is deleted after day 7. Overlap lets a dashboard read a 30-day range from one tier without stitching raw and rollup data at the day 7 boundary, and it costs about 2 TB more than disjoint windows would (7 days of 1-minute buckets is about 1.6 TB and 90 days of 1-hour buckets is about 0.35 TB). The totals are 10M x 129,600 x 16B ≈ 20.7 TB for the 1-minute tier, 10M x 17,520 x 16B ≈ 2.8 TB for the 1-hour tier, and 24.2 + 20.7 + 2.8 ≈ 48 TB overall.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>Walk your interviewer through the write path from left to right. The design follows the Prometheus TSDB model. A point is appended to the WAL and then to the in-memory HEAD block, which later becomes an immutable block on disk. Compaction merges those blocks, and the downsampler writes coarser tiers that age out under the retention manager. A single-node deployment skips Kafka, but at the 10M points/sec target the design uses it as the burst buffer and replay log (option B under Write Path Durability). Each stage in the diagram is labeled, including the retention window of every tier.</p>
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
            <p className="text-sm text-muted">Interview tip: frame this as append-only, time-ordered writes rather than OLTP, and be ready to explain why PostgreSQL fails at 10M points/sec ingestion.</p>
          </div>

          <section>
            <h3>Gorilla Compression (Facebook&apos;s Time-Series Compression)</h3>
            <p>Gorilla works because consecutive points in a series are similar, so it stores how little each point changed instead of the point itself. Delta-of-delta encoding handles the timestamps and XOR encoding handles the values. The wider storage model around it is covered in <Link prefetch={false} href="/system-design/core-concepts/33-time-series-and-metrics-storage" className="content-internal-link">Time-Series and Metrics Storage</Link>.</p>
            <p><strong>Timestamp compression (delta-of-delta)</strong>: each block header stores the block start time in full (64 bits), the first timestamp is stored as a 14-bit delta from that start, and every later timestamp stores the delta-of-delta. When the scrape interval is regular the delta-of-delta is zero, so most points cost 1 bit per timestamp (the paper reports about 96%).</p>
            <p><strong>Value compression (XOR)</strong>: the first value v0 is stored in full (64 bits), and each later value is XORed with the previous one so that only the changed bits are kept. When v2 equals v1 the XOR is zero and costs 1 bit. A value that changes costs 2 control bits plus its meaningful bits, so a flat metric is nearly free and a noisy one is not.</p>
            <p><strong>Result</strong>: 16 bytes raw shrink to 1.37 bytes on average, which is 12x compression. The 1 bit costs above are best cases, and 1.37 bytes (about 11 bits) is Facebook&apos;s measured average over its own series with mixed behavior. Real fleets with noisier gauges and jittery intervals cost more, which is why the capacity plan budgets 2 to 4 bytes per point (derived under Capacity Estimations). Compression is a large part of why a sharded TSDB can sustain 10M points/sec with a disk budget of a few TB per day.</p>
          </section>

          <section>
            <h3>Block-Based Storage (Prometheus TSDB Model)</h3>
            <p>Block-based storage with 2-hour HEAD blocks is worth explaining because immutable blocks enable parallel scans, easy deletion and independent caching.</p>
            <p>The time axis is divided into 2-hour blocks. The HEAD block lives in memory and accepts all writes. After 2 hours the HEAD becomes an immutable block on disk and a new HEAD is created. Compaction then merges adjacent blocks up to a maximum block duration, for example 48 hours. This design pays off in four ways. Writes go to a single in-memory block, so they are fast. Immutable blocks are easy to cache, replicate and back up. Deletion removes an entire block at once. Each block also has its own index, so blocks can be scanned in parallel.</p>
          </section>

          <section>
            <h3>Compaction, Downsampling and Retention Pipeline</h3>
            <p>Three background workers turn finished blocks into the retention tiers. The Block Compactor flushes the HEAD every 2 hours, merges adjacent blocks, and publishes an event to the <code>compaction-events</code> topic whenever it seals a block. The Downsampler consumes those events and computes count, sum, min and max per minute from the raw data, then the same four aggregates per hour from the 1-minute data, and stores each result as a separate time series. The average is never stored, because it is sum ÷ count at any resolution. The Retention Manager then deletes whole blocks once they pass their tier&apos;s retention, which is 7 days for raw data, 90 days for 1-minute aggregates and 2 years for 1-hour aggregates. Because the Downsampler runs as each block seals, the tiers overlap in time and each one starts at day 0, which is why the 1-minute tier holds 90 days of buckets and not 83. The query frontend picks the tier by the age and length of the requested range, so a dashboard that reaches past day 7 reads the 1-minute or 1-hour tier instead of raw blocks. The byte cost of each bucket is derived under Capacity Estimations.</p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka sits between the Write Gateway and the ingesters as the burst absorber and replay log. Partitioning <code>metrics-raw</code> by the hash of the metric name plus the sorted tags spreads even one very hot metric across partitions (see <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>), and its 24h retention lets a crashed ingester replay whatever its WAL has not yet caught up on. The replication factor of 3 and <code>min.insync.replicas</code> of 2 follow the guarantees in <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture and Guarantees</Link>.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
            <p>The write path through these topics looks like this.</p>
            <FlowList items={[
              { title: "Ingest", children: "Receive the batch through HTTP ingest." },
              { title: "Persist", children: "Append the batch to the local WAL." },
              { title: "Publish", children: "Batch to metrics-raw." },
              { title: "Assign", children: "The ingester assigns the shard." },
            ]} />
            <p>The hot path returns 204 once the WAL fsync completes, and Kafka decouples bursts from storage nodes.</p>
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
            <p>Agents push batches of samples to the Write Gateway, which returns 204 once the batch has been appended to the WAL and fsynced.</p>
            <CodeBlock language="http" code={`POST /api/v1/write
Content-Type: application/x-protobuf

# Samples shown decoded in Prometheus exposition format for readability
cpu_usage{host="web-01", dc="us-east", env="prod"} 72.5 1710410700
memory_used_bytes{host="web-01", dc="us-east"} 8589934592 1710410700
http_requests_total{method="GET", path="/api", status="200"} 15234 1710410700

# Response: 204 No Content after the WAL fsync completes`} />
          </section>
          <section>
            <h3>Query API (PromQL-style)</h3>
            <p>Range queries take a PromQL expression, a time window and a step, and return one matrix series per label set.</p>
            <CodeBlock language="http" code={`GET /api/v1/query_range
  ?query=avg(cpu_usage{dc="us-east"}) by (host)
  &start=1710324300 &end=1710410700 &step=60`} />
            <CodeBlock language="json" code={`{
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
            <p>Operators use these endpoints to manage retention, downsampling and compaction.</p>
            <CodeBlock language="http" code={`POST /api/v1/admin/retention   # configure retention policies
POST /api/v1/admin/downsample  # configure downsampling rules
GET  /api/v1/admin/status      # storage node health, disk usage
POST /api/v1/admin/compact     # trigger manual compaction`} />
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
            <p>Each block is a directory named by a ULID timestamp and contains four things. <code>meta.json</code> holds the time range and sample counts. <code>index</code> is the inverted index that maps labels to series IDs along with series metadata. <code>chunks/</code> holds Gorilla-compressed data files of at most 512 MB each, and <code>tombstones</code> holds deletion markers. A block is built under a temporary directory name and is renamed into place only when complete, so a crash never leaves a half-written block that looks valid. A 2-hour block for 100K series with 15-second intervals holds about 48M samples (100K series x 480 samples) and takes about 66 MB, which is 48M x 1.37 bytes.</p>
          </section>
          <section>
            <h3>In-Memory (HEAD Block)</h3>
            <p>The HEAD block keeps one append-only Gorilla chunk per series plus an in-memory inverted index, so two label filters resolve with a single bitwise AND instead of a scan.</p>
            <CodeBlock language="typescript" code={`// HEAD block: one chunk per series, held in memory
type HeadBlock = Map<SeriesID, HeadChunk>;

interface HeadChunk {
  labels: Record<string, string>; // {__name__="cpu_usage", host="web-01", dc="us-east"}
  samples: bytes;                 // Gorilla-compressed buffer, appends only
  minTime: number;
  maxTime: number;
  numSamples: number;
}

// Inverted index (in memory): label_name=label_value maps to a bitset of series IDs
type InvertedIndex = Map<string, BitSet>;
// Fast intersection: host="web-01" AND dc="us-east" is a bitwise AND of the two bitsets`} />
          </section>
          <section>
            <h3>WAL (Write-Ahead Log)</h3>
            <p>Durability guarantees follow the append-only log pattern discussed in <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Log (WAL) and Data Durability</Link>. On restart the WAL is replayed to rebuild the HEAD block, and WAL segments are truncated once the HEAD has been flushed to a persistent block.</p>
            <CodeBlock language="yaml" code={`# Sequential, append-only WAL segments
segment-00001:
  - { record_type: SERIES, series_id: 1, labels: "{...}" }
  - { record_type: SAMPLES, series_id: 1, t: 1710410700, v: 72.5 }
  - { record_type: SAMPLES, series_id: 1, t: 1710410715, v: 73.1 }`} />
            <p>On restart: replay the WAL to rebuild the HEAD block. WAL truncated: after the HEAD block is flushed to a persistent block.</p>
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
            <p>Tags with unbounded values such as user_id, request_id and IP address can create 100M unique series, which takes about 100 GB for the index alone. There are four defenses. Cardinality limits reject any label with more than 100K unique values, pre-aggregation at ingestion collapses detail before it is stored, and high-cardinality data moves to a separate store such as ClickHouse or Druid. Tag value allowlisting then restricts which values may become labels. The Write Gateway applies these checks before the WAL, which is why the diagram shows it validating tag cardinality.</p>
          </section>
          <section>
            <h3>Write Path Durability</h3>
            <p>The write path is ordered so that a client is acknowledged only after its data is on durable disk.</p>
            <ol>
              <li>The client sends a batch to a Write Gateway.</li>
              <li>The gateway appends the batch to its WAL and fsyncs it.</li>
              <li>The gateway acknowledges the client.</li>
              <li>The gateway batches the points to the storage node, through the metrics-raw topic at scale.</li>
              <li>The storage node writes them to its own WAL and to its in-memory HEAD block.</li>
            </ol>
            <p>There are three replication options. Option A writes to N replicas independently, which is simple but can leave slight gaps between replicas. Option B puts a Kafka buffer in front so that multiple consumers each read the full stream, which loses no data. Option C uses storage-level replication with tiered storage such as <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3-like Object Storage)</Link>, as Cortex and Thanos do. This design uses option B for the ingest path and option C for finished blocks.</p>
          </section>
          <section>
            <h3>Query Performance Optimization</h3>
            <p>Query speed comes from doing less work at each step. Block pruning skips blocks whose time range does not overlap the query, the inverted index filters series (see <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing and Query Optimization</Link>), a chunk LRU cache avoids repeated disk reads, and the query frontend splits a long query into parallel sub-queries. Step alignment to the storage resolution avoids resampling, results caching in Redis answers repeated dashboard refreshes, and materialized views precompute common aggregations. Together these turn a scan of every block into a few cached or parallel reads, and the worked latency example under Additional Considerations shows the arithmetic.</p>
          </section>
          <section>
            <h3>Out-of-Order Writes</h3>
            <p>There are three options. Rejecting out-of-order points is simple but loses data. Accepting them within a limited window is the middle path, and Prometheus v2.39 and later offer it through the <code>out_of_order_time_window</code> setting, which is off by default and adds memory, WAL and query cost as the window grows. Accepting arbitrarily late points, as time-series stores that take any timestamp do, means merging into data that is already sealed, which costs more work at write or compaction time. The recommendation is a configurable window, for example 30 minutes, which fits inside the 2-hour HEAD block. Late points inside the window that arrive in bulk, such as an IoT batch upload, go to a separate out-of-order WAL and merge at the next compaction while the uploaders are rate limited. Points outside the window are rejected and recorded on the out-of-order-drops topic for audit.</p>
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
            <p>A general-purpose database loses on every axis that matters for metrics. The background on when relational storage is still the right tool is in <Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">SQL vs NoSQL</Link>.</p>
            <ContentTable
              headers={["Aspect", "PostgreSQL", "TSDB"]}
              rows={[
                { aspect: "Storage", pg: "Row-based storage at 100+ bytes/point", tsdb: "Column and chunk storage at 2 to 4 bytes/point (25x to 50x less)" },
                { aspect: "Write pattern", pg: "B-tree index maintenance causes write amplification", tsdb: "Append-only writes with no index maintenance during the write" },
                { aspect: "Compression", pg: "No time-series patterns", tsdb: "Gorilla compression gives about 12x at best" },
                { aspect: "Throughput", pg: "Tens of thousands of inserts/sec per node", tsdb: "10M points/sec across sharded ingesters in this design" },
              ]}
            />
            <p>PostgreSQL is the right choice when cardinality and volume are both low (under 1K writes/sec) or when you need joins with relational data. The TimescaleDB extension bridges the gap between the two.</p>
          </section>
          <section>
            <h3>Multi-Tenancy and Isolation</h3>
            <p>There are three isolation strategies. Using the tenant ID as a top-level label is the simplest but leaves you exposed to noisy neighbors. A per-tenant ingester gives better isolation at the cost of more overhead, and per-tenant storage gives the best isolation and makes billing easy. Whichever you choose, rate limit each tenant on write rate, series cardinality, query rate and query timeout.</p>
          </section>
          <section>
            <h3>Worked Query Latency Example</h3>
            <p>
              Query: <code>avg(cpu_usage) WHERE host=&quot;api-1&quot; AND region=&quot;us-east&quot; [last 24h, step=1m]</code>
            </p>
            <ul>
              <li>Index lookup: the label matchers resolve to about 50 series IDs in roughly 2ms.</li>
              <li>Block pruning: 24h at 2h per block is 12 blocks, and 12 blocks x 50 series gives 600 block reads.</li>
              <li>Cache hit (80%): the 20% of reads that miss are about 120 disk reads x 5ms = 600ms. A fully cold cache misses all 600 reads, which is 600 x 5ms = 3s.</li>
              <li>Aggregation: 1,440 points/series x 50 series are aggregated in memory in about 50ms.</li>
              <li><strong>Modeled total: ~650ms with an 80% hit rate (2 + 600 + 50), ~3s with a cold cache (2 + 3,000 + 50)</strong>. The model issues the disk reads one after another, and the parallel sub-queries from the query frontend would cut both figures. It shows why dashboards spanning weeks should read the 1-minute and 1-hour downsampled tiers instead of raw data.</li>
            </ul>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Stay on the write path and storage engine, and keep tiered storage and multi-region federation for a staff-level follow-up.</p>
                <ul className="minute-cut-list">
                  <li>Frame as append-only, not OLTP random writes (5 min)</li>
                  <li>Gorilla compression: delta-of-delta and XOR encoding (6 min)</li>
                  <li>Block storage: HEAD block, flush and compaction (5 min)</li>
                  <li>WAL durability and the inverted label index (5 min)</li>
                  <li>High cardinality is the silent killer, so cap labels (4 min)</li>
                </ul>
              </li>
              <li>Frame the problem as fundamentally different from OLTP. It is append-only, time-ordered writes rather than random reads and writes on indexed rows, and that is why PostgreSQL fails at 10M points/sec.</li>
              <li>Explain Gorilla compression. Delta-of-delta timestamps and XOR value encoding exploit temporal locality, which gives about 12x compression against raw storage at best and a 2 to 4 byte planning budget.</li>
              <li>Walk through block-based storage. Writes go to the in-memory HEAD block, which is flushed into immutable 2-hour blocks, and background compaction then merges adjacent blocks.</li>
              <li>Use the WAL for write durability, and use the inverted index from label to series IDs for query-time series filtering, where a bitwise AND resolves multiple label matchers.</li>
              <li>Call out high cardinality as the silent killer. Unbounded tags such as <code>user_id</code> or <code>request_id</code> explode the index, so enforce limits and route high-cardinality data to ClickHouse.</li>
              <li>Cover query optimization with block pruning by time range, a chunk LRU cache, parallel sub-queries and step alignment to the storage resolution.</li>
              <li>Name the common pitfall of using a TSDB as a general-purpose database with joins, because it excels at time-range scans and not at relational queries across entities.</li>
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
            <p>Time-series stores trade query flexibility against ingestion throughput, which is the contrast between wide events and a narrow metrics schema.</p>
            <p><strong>B-Tree</strong> (PostgreSQL, MySQL) is good for random reads, but random writes cause page splits, which is write amplification. It is not optimized for sequential time-range writes, and at 10M writes/sec it is too slow.</p>
            <p><strong>LSM-Tree</strong> (Cassandra, InfluxDB, and Prometheus, whose HEAD block, immutable blocks and compaction follow the same pattern) writes to an in-memory MemTable sorted by timestamp, flushes it to an immutable SSTable, and lets background compaction merge and compress the files. The disk writes are sequential, which suits ordered timestamps, and the in-memory buffer absorbs bursts, so write throughput is high. Gorilla compression averaged 1.37 bytes per data point on Facebook&apos;s fleet, and the capacity plan budgets 2 to 4 bytes. The trade-off is read amplification, because a read may have to check multiple SSTables.</p>
          </section>

          <section>
            <h3>Cardinality Explosion: The TSDB Killer</h3>
            <p><strong>Low cardinality:</strong> <code>{"cpu_usage{host=\"web-01\"}"}</code> gives 100 series for 100 hosts.</p>
            <p><strong>High cardinality (dangerous):</strong> <code>{"http_requests{path=\"/api/users/12345\"}"}</code> can produce 500M unique paths. A cardinality bomb is worse still. Adding a <code>user_id</code> tag with 1M users across 100 metrics gives 100M series, and the ingesters crash with an out-of-memory error.</p>
            <p><strong>Solutions:</strong> apply label value limits that reject a label once it passes 100K unique values, normalize labels (use cohort labels instead of user_id), use hierarchical metrics that roll up to coarser granularity, and keep a Bloom filter on series existence (about 120 MB for 100M series at a 1% false-positive rate, with an O(1) check). This design budgets about 1M active series per ingester shard, which is conservative because a single Prometheus can hold several million active series on a large host, so the 10M series target needs at least 10 ingester shards.</p>
          </section>

          <section>
            <h3>Downsampling and Retention: The Storage Cost Equation</h3>
            <p>Retention is tiered so that resolution drops as data ages. Every figure below is per copy and uses the 4 byte sample budget and the 16 byte rollup bucket derived in the capacity section. The tiers overlap in time, so each one starts at day 0 and ends at its own retention.</p>
            <p><strong>Tier 1 (raw, kept 7 days)</strong>: every data point is kept, at about 3.5 TB/day, so 24 TB in total.</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 2 (1-minute buckets, kept 90 days)</strong>: each of 10M series holds 1,440 x 90 = 129,600 buckets of 16 bytes (count, sum, min and max), which is about 21 TB, and about 15x less than keeping raw data for the same 90 days.</p>
            <p style={{ marginTop: "1rem" }}><strong>Tier 3 (1-hour buckets, kept 2 years)</strong>: each series holds 24 x 730 = 17,520 buckets of 16 bytes, which is about 2.8 TB and about 900x less than raw for the same 730 days. The total is about 48 TB, compared with about 2.5 PB for two years of raw compressed data, a reduction of roughly 53x. Implementation can use streaming aggregation through pipelines such as <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link> (Flink and Kafka), or TimescaleDB continuous aggregates.</p>
          </section>
        </div>
      ),
    },
  ],
};
