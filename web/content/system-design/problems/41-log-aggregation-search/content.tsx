import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList } from "@/content/components";

const capacityRows = [
  { metric: "Log lines / sec", calculation: "Scenario peak ingestion rate", value: "1M" },
  { metric: "Avg log line size", calculation: "Typical production workload assumption", value: "500 bytes" },
  { metric: "Ingestion throughput", calculation: "1M lines/sec x 500 bytes/line", value: "500 MB/s" },
  { metric: "Storage / day (raw)", calculation: "500 MB/s x 86,400 seconds", value: "43 TB" },
  { metric: "With compression (~10x)", calculation: "43 TB/day raw ÷ 10x compression ratio", value: "4.3 TB/day" },
  { metric: "30 day retention", calculation: "4.3 TB/day x 30 days", value: "~130 TB" },
  { metric: "1 year compressed retention", calculation: "4.3 TB/day x 365 days", value: "~1.57 PB before index and replica overhead" },
  { metric: "30 day active hot and warm footprint", calculation: "4.3 TB/day x 30 days", value: "~130 TB before index and replica overhead" },
];

const storageComparisonRows = [
  {
    feature: "Index model",
    elasticsearch: "Full text inverted index on configured text fields",
    loki: "Index metadata labels only without log message indexing",
    clickhouse: "Columnar store with secondary skip indices",
  },
  {
    feature: "Storage cost",
    elasticsearch: "High (illustrative index and segment footprint can reach 1.5x to 2x logical log volume)",
    loki: "Low (compressed chunks plus a small label index)",
    clickhouse: "Medium (efficient columnar compression)",
  },
  {
    feature: "Query speed",
    elasticsearch: "Fast for arbitrary ad hoc full text queries",
    loki: "Slower for broad unstructured text queries because it narrows by labels, then scans matching chunks",
    clickhouse: "Fast for structured aggregations and SQL filtering",
  },
  {
    feature: "Best for",
    elasticsearch: "Search heavy investigations and ad hoc troubleshooting",
    loki: "High volume ingest with label based operational filtering",
    clickhouse: "Structured event streams and real time analytical SQL",
  },
  {
    feature: "Operational complexity",
    elasticsearch: "Complex (JVM tuning, master node state, shard management)",
    loki: "Moderate (distributed components backed by object storage)",
    clickhouse: "Moderate to high (cluster management and Keeper or ZooKeeper coordination, depending on deployment)",
  },
];

const faultToleranceRows = [
  { concern: "Agent failure", solution: "Agent uses a persistent local disk buffer that survives process restart and resumes shipping after recovery. Host loss requires replicated remote buffering for the same durability guarantee" },
  { concern: "Kafka down", solution: "Each agent buffers locally up to 1 GB, retries with backoff, and stops accepting events into the durable buffer once that per agent limit is reached, or follows the explicitly configured overflow policy. The 1 GB limit is per agent, not an aggregate platform buffer" },
  { concern: "Elasticsearch overload", solution: "Kafka absorbs bursts while indexer workers scale horizontally and query load is rate limited" },
  { concern: "Index corruption", solution: "Elasticsearch replicas help with node or shard failures, while daily S3 snapshots provide a recovery point for broader corruption. Tested restore procedures are required, and recent data after the latest snapshot may still need replay from Kafka" },
  { concern: "Query overload", solution: "Query timeout set at 30 seconds alongside per user rate limiting and bounded search ranges" },
  { concern: "Disk full", solution: "ILM enforces retention, alerts when disk usage exceeds 80%, and emergency deletion is limited to data already beyond policy" },
];

const kafkaEventDesign = `topic: logs-raw
  partitions: 1,024
  partition_key: hash(service_name, source_id)  # spreads a busy service across sources while preserving per-source ordering
  retention: 48 hours  # buffer for reprocessing and live tail
  replication.factor: 3
  min.insync.replicas: 2
  producer_durability: acks=all, enable.idempotence=true, retries enabled
  broker_safety: unclean.leader.election.enable=false  # prefer availability loss over acknowledged data loss

producer: Log Agent (Vector or Filebeat) after parse, enrich, PII redaction, and compress stages
  event: "{ timestamp, event_id, service_name, source_id, host, level, message, trace_id, labels }"
  event_id: stable unique identifier assigned once at collection and retained across retries and replays

consumer_groups:
  log-processor:
    action: deep parse, PII validation, and bulk index into Elasticsearch
    throughput: 5,000 docs per 5 seconds per worker equivalent
    document_id: event_id for idempotent indexing
    retries: Retry failed bulk items before offset acknowledgement
    failures: Permanently failed records go to logs-raw-dlq before the source offset is acknowledged
  alert-evaluator: pattern match for critical alerts (OOM, disk full, error rate) and forward to PagerDuty or Slack
  live-tail: shared consumer pool reads a bounded set of filtered topics and routes matching events to WebSocket sessions through a subscription registry, with event_id deduplication at the routing layer

capacity_note: 5,000 docs per 5 seconds is 1,000 docs/sec per worker equivalent. At 1M log lines/sec, the system needs approximately 1,000 effective worker equivalents or higher per-worker throughput, so Kafka partitions and indexer capacity must scale together. The 1,024 partition configuration leaves enough source parallelism for this illustrative target, with additional headroom provided by faster workers or future partition expansion.

ingestion_path: Agent local buffer to Kafka to stream processor to Elasticsearch hot tier (0 to 48 hours)
lifecycle_tiering: Hot SSD cluster to warm HDD cluster to cold S3 Parquet to Glacier archive
dead_letter_queue: logs-raw-dlq for records that fail processing after bounded retries. Alert on DLQ growth separately from consumer lag, and alert on log-processor lag exceeding 60 seconds`;

export const content: ProblemContent = {
  slug: "41-log-aggregation-search",
  quickCard: {
    kind: "hld",
    archetype: "A write-heavy firehose where Kafka decouples log agents from indexers, and tiered storage plus edge redaction keep retention affordable.",
    decisions: [
      { choice: "Agent with a durable local disk buffer ahead of Kafka", why: "The agent acks only after the disk write, then buffers up to 1 GB per agent if Kafka is unreachable." },
      { choice: "Elasticsearch document ID equals the event_id", why: "Redelivery from Kafka overwrites instead of duplicating, and offsets are acked only after the bulk write is confirmed." },
      { choice: "Hot SSD, warm HDD, cold S3, then Glacier lifecycle", why: "Under the stated prices tiering costs about $451K a year against $1.88M all hot, a 76% cut." },
      { choice: "Structured JSON logs and PII redaction in the agent", why: "JSON avoids fragile Grok parsing. Cleaning PII out of petabytes after indexing is slow, so redact at the source." },
      { choice: "Elasticsearch for full text, Loki for label queries", why: "Elasticsearch indexes message bodies and can reach 1.5x to 2x log volume. Loki indexes labels only." },
    ],
    numbers: [
      { label: "peak ingestion rate, log lines per second", value: "1M" },
      { label: "ingestion throughput at 500 bytes per line", value: "500 MB/s" },
      { label: "compressed storage per day", value: "4.3 TB/day" },
      { label: "search p99 latency target", value: "< 5 seconds (last 24h)" },
    ],
    failures: [
      { what: "Retry storm floods ingest at 50M lines/sec", fix: "Agent cap of 1,000 lines/sec per container, Kafka per-service quotas, and severity shedding that keeps ERROR and CRITICAL." },
      { what: "Elasticsearch master OOM from shard explosion", fix: "Shared data streams instead of per-service indices, shrink warm indices to 1 shard, and alert above 1,000 active shards." },
      { what: "Kafka unreachable from the agents", fix: "Retry with backoff against the 1 GB local buffer, then stop accepting events or follow the configured overflow policy." },
    ],
    followUps: [
      "How do you scale live tail without polling Elasticsearch for every connected user?",
      "How do you paginate deep results while the index keeps refreshing underneath you?",
      "When would you choose Loki over Elasticsearch, and what query power do you give up?",
    ],
  },
  category: "observability-devops",
  difficulty: "hard",
  companies: ["Splunk", "Elastic", "Datadog", "AWS"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["18-kafka-architecture-and-guarantees", "10-indexing-and-query-optimization", "29-observability-and-distributed-tracing", "20-stream-processing-basics", "40-search-and-inverted-index-fundamentals"],
  seniorDepth: {
    "slug": "41-log-aggregation-search",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Diagram the pipeline from host agent to Kafka buffer to indexer workers and Elasticsearch cluster. Quantify 1M lines/sec ingest and 4.3 TB/day compressed storage. Cover structured JSON logging and hot, warm, and cold ILM.",
      "arch50": "Add PII redaction at the agent, multiline stack trace assembly, live tail WebSocket scaling, and Elasticsearch vs Loki indexing trade-offs.",
      "arch75": "Staff depth: log volume cascades (50M lines/sec during outages), shard explosion at 4.3 TB/day, tiered storage cost economics (~$451K vs ~$1.88M/year), and OpenTelemetry trace_id correlation."
    },
    "preamble": {
      "prompt": "Design a log aggregation and search system like Splunk or the ELK stack. Ingest from thousands of services, search with under 5 seconds latency, stream live tails, and alert on error patterns.",
      "clarifyingQuestions": [
        {
          "question": "What is the ingest rate and retention window?",
          "why": "1M lines/sec at 30 day retention produces about 130 TB of compressed logical data before index and replica overhead, making storage tiering a major design decision."
        },
        {
          "question": "Full text search on message bodies or label based filtering only?",
          "why": "Elasticsearch indexes message content for full text search, which can materially increase stored index footprint, while Loki indexes labels and uses them to narrow the set of compressed chunks that must be scanned. Treat the ten-fold storage reduction as an illustrative workload assumption rather than a universal product ratio."
        },
        {
          "question": "How fresh must search results be after ingestion?",
          "why": "Near real time availability within seconds requires bulk indexing with short refresh intervals, whereas batch indexing over several minutes significantly reduces operating costs."
        },
        {
          "question": "Do we need live tail, or is search only sufficient?",
          "why": "Live tail requires WebSocket fan-out and shared filtered Kafka consumers, which creates a separate scaling problem from historical search."
        }
      ],
      "inScope": [
        "Agent to Kafka to indexer pipeline",
        "Structured logging",
        "Index rotation and retention",
        "Full text search at scale",
        "Hot, warm, and cold tiering",
        "Log based alerting"
      ],
      "outOfScope": [
        "Application instrumentation SDK design",
        "Full distributed tracing system (explored in Distributed Tracing)",
        "On call paging and escalation policy (explored in On Call Escalation System)"
      ],
      "assumptions": [
        "1M log lines/sec, 500 bytes average size, producing 4.3 TB/day compressed after 10x compression ratio and ~1.57 PB for one year before index and replica overhead",
        "Bounded search queries return in under 5 seconds for the last 24 hours of logs",
        "30 day hot and warm retention, 30 to 90 days searchable cold snapshots, and one-year cold archive enabled through tiering"
      ]
    },
    "probes": [
      {
        "question": "Walk through the agent to Kafka to indexer pipeline.",
        "answer": "The local agent tails standard output and log files, assembles multiline stack traces, redacts PII using regular expressions, batches 1,000 lines or 5 seconds of data, compresses with ZSTD, and ships batches to Kafka. Kafka absorbs ingest bursts, decoupling ingestion from downstream indexing (43 TB/day raw equals 500 MB/s sustained). The agent durably writes an event to its local disk buffer before acknowledging it, so the durability SLO covers agent and process failures. Host loss requires a separate replicated buffering mechanism if the same no loss guarantee must survive loss of the machine itself. Indexer consumers parse JSON, route documents to the Elasticsearch bulk API in 500-document batches using event_id as the deterministic document ID, and acknowledge Kafka offsets only after Elasticsearch confirms the write. This makes repeated Kafka delivery idempotent at the Elasticsearch sink. Each agent buffers up to 1 GB locally if Kafka becomes unreachable, then stops accepting additional events into the durable buffer or follows the explicitly configured overflow policy when that per-agent buffer is full. The primary operational alert monitors indexer consumer lag exceeding 60 seconds, which signals that search results are becoming stale.",
        "level": "senior"
      },
      {
        "question": "Why mandate structured JSON logging?",
        "answer": "Unstructured logs require fragile Grok regular expression parsing that breaks when developers change log formats. In contrast, structured JSON logs avoid application specific regex parsing, preserve numeric types so fields like duration_ms remain numbers rather than strings, and compress efficiently because schema keys repeat predictably. A 500-byte JSON line compared to a 200-byte plain text line increases raw storage by 2.5x, but saves indexer CPU and eliminates parsing failures across 1M lines/sec.",
        "level": "senior"
      },
      {
        "question": "How does index lifecycle management work at 4.3 TB/day?",
        "answer": "The ILM policy transitions indices through distinct stages: hot for 0 to 2 days on SSD with 5 shards and rollover force merges, warm for 2 to 30 days shrunk to 1 shard on HDD, cold for 30 to 90 days using searchable snapshots in object storage with 0 replicas, archive after 90 days to Glacier, and delete after one year. With the stated compressed logical log volume of 4.3 TB/day and illustrative storage prices of $0.10/GB-month for hot, $0.03/GB-month for warm, and $0.023/GB-month for cold, tiered storage costs approximately $451K/year vs approximately $1.88M/year for keeping the same compressed volume hot, a 76% reduction. This storage-only model excludes index overhead, replicas, compute, requests, and egress. The cold tier calculation conservatively prices the full 335 day tail at the stated object storage rate even though the retention policy moves data to Glacier after 90 days, so the tiered estimate is an upper bound for that tail. Alerts trigger when active shard count exceeds 1,000 to prevent master node heap exhaustion.",
        "level": "senior"
      },
      {
        "question": "Elasticsearch vs Loki: when do you pick each?",
        "answer": "Elasticsearch builds an inverted index for message text and can execute bounded full text and wildcard queries within the 5 second search target, but its stored index footprint is workload dependent and can reach 1.5 to 2x the logical log volume. Loki indexes metadata labels such as service, level, and host, then scans only the compressed chunks selected by those labels. Treat the stated 10x storage and 10x ingestion differences as illustrative workload assumptions rather than universal product ratios. Loki is ideal when queries are structured around known service labels, whereas Elasticsearch is preferable when incident response requires broad arbitrary text search across many services. A common hybrid pattern uses Loki for high volume DEBUG and INFO tiers, reserving Elasticsearch for ERROR retention.",
        "level": "staff"
      },
      {
        "question": "What happens when a cascading failure floods logs at 50M lines/sec?",
        "answer": "A database timeout across 500 pods can sharply increase log volume when retries and error logging amplify the failure. In this scenario, the stated 50M lines/sec incident rate is 50x the 1M lines/sec baseline. Without protection, Kafka disks can fill, indexer lag can climb to hours, and Elasticsearch can run out of disk space. Multi-tier defense includes agent level rate limiting capped at 1,000 lines/sec per container, Kafka per service quotas, severity shedding to drop DEBUG and INFO while preserving ERROR, and circuit breakers in application logging libraries. When throttling, the agent emits a summary log line recording dropped volume for each affected service.",
        "level": "staff"
      },
      {
        "question": "How do you scale live tail without melting the search cluster?",
        "answer": "Polling Elasticsearch every second per user does not scale under load. The system instead routes common patterns like ERROR logs into prefiltered Kafka topics, caps concurrent WebSocket live tail sessions at 50 as an illustrative protective threshold, and applies distributed session filtering so each shared tail consumer reads a low volume filtered stream rather than the raw 1M lines/sec stream. If session demand exceeds 50 concurrent users per cluster, the platform falls back to 5 second polling against indexed logs.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single-node ELK for a single team",
        "description": "Filebeat agents ship logs to a single Elasticsearch cluster without a Kafka buffer, retaining logs on SSD for 7 days. This is an illustrative single node indexing benchmark and should be validated against the deployed Elasticsearch version and workload before using it for capacity planning.",
        "components": [
          "Filebeat agents",
          "Single Elasticsearch cluster",
          "Kibana dashboards"
        ],
        "trigger": "Indexer queue backlog exceeds 5 minutes, or disk fills within 48 hours at the current ingest rate"
      },
      {
        "phase": "Phase 2: Kafka buffer with ILM tiering",
        "description": "Kafka decouples agents from indexers, while ILM rotates indices through hot, warm, and cold storage tiers. Agents handle PII redaction and multiline parsing, and new microservices are mandated to emit structured JSON.",
        "components": [
          "Kafka (64 partitions)",
          "Indexer worker pool",
          "ILM hot, warm, and cold",
          "Agent PII redaction"
        ],
        "trigger": "Storage cost exceeds budget at 4.3 TB/day, requiring 30 day retention without linear cost growth"
      },
      {
        "phase": "Phase 3: Petabyte scale with tiered backends",
        "description": "Loki handles high volume label queries while Elasticsearch indexes ERROR logs for full text search. Live tail scales over filtered Kafka topics, intelligent sampling retains 10% of INFO and 100% of ERROR, and cross service trace_id links to Jaeger.",
        "components": [
          "Dual backend (Loki + ES)",
          "Live tail WebSocket service",
          "Sampling pipeline",
          "OpenTelemetry trace correlation"
        ],
        "trigger": "Elasticsearch shard count exceeds 5,000, master node GC pauses spike, or query p99 latency breaches the 5 second SLO"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Search query p99 latency",
          "target": "< 5 seconds (last 24h)",
          "rationale": "Engineers debugging production incidents cannot wait minutes for log search results"
        },
        {
          "metric": "Ingest durability",
          "target": "99.99% (no log loss after agent ack)",
          "rationale": "Losing ERROR logs during an outage blinds responders during post-incident investigation. The agent acknowledges an event only after durable local buffering, while host loss requires a separate replicated buffering guarantee."
        },
        {
          "metric": "Indexer consumer lag",
          "target": "< 60 seconds",
          "rationale": "Consumer lag beyond 60 seconds causes search results to become stale during active incident response"
        },
        {
          "metric": "Platform availability",
          "target": "99.99%",
          "rationale": "An outage in the logging platform during an infrastructure incident compounds operational failures"
        }
      ],
      "incidents": [
        {
          "scenario": "Cascading failure floods ingest at 50M lines/sec",
          "detection": "Kafka bytes-in rate spikes toward 50x baseline, agent drop counters rise rapidly, and indexer lag exceeds 10 minutes",
          "mitigation": "Enable severity shedding for ERROR only, tighten per service Kafka quotas, scale indexer workers, and identify and fix the retry storm in the source service"
        },
        {
          "scenario": "Elasticsearch master node OOM from shard explosion",
          "detection": "Master heap utilization exceeds 90%, cluster state update latency spikes, and new index creation attempts fail",
          "mitigation": "Force-merge and shrink warm indices, unify small services into data streams, expand master heap allocation, and alert when shard count exceeds 1,000"
        },
        {
          "scenario": "PII discovered in production logs",
          "detection": "Compliance scanner flags SSN or email patterns in indexed logs",
          "mitigation": "Block ingest for the affected service, deploy agent redaction rules, and remove or reindex affected data using the platform deletion workflow. Retrospective cleanup across petabytes of logs can be expensive and slow, so prevention at the source remains mandatory"
        }
      ],
      "costDrivers": [
        "Indexer compute: 1M lines/sec with parsing and bulk indexing is a major CPU cost",
        "Kafka retention: 48 hour buffer at 500 MB/s represents approximately 86.4 TB of logical unreplicated payload. With replication factor 3, that is approximately 259 TB of broker storage before compression and filesystem overhead. Actual disk usage depends on producer compression and broker batch compression",
        "Sampling INFO and DEBUG at 10% reduces total ingest volume by approximately 70% only when INFO and DEBUG comprise about 77.8% of baseline traffic"
      ],
      "multiRegion": "Logs remain in their originating geographic region to satisfy data residency requirements. Each region operates independent Kafka and Elasticsearch clusters. Cross-region log searches execute as federated queries with higher latency, and cold archives persist to regional S3 buckets governed by automated lifecycle policies."
    }
  },
  title: "Design a Log Aggregation and Search System (like Splunk / ELK)",
  order: 41,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>
            Log collection requires centralized ingestion across heterogeneous fleets, high speed full text indexing, retention tiers, and structured field extraction, while balancing real time tailing against historical investigation queries.
          </p>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              This architecture covers the log ingestion pipeline using Elasticsearch as a sink, incorporating log agents, Kafka message buffering, and lifecycle tiers. For operating an Elasticsearch cluster as a dedicated product, including cluster roles, shard topologies, and scatter-gather execution, see the{" "}
              <Link prefetch={false} href="/system-design/problems/117-elasticsearch-search-cluster" className="content-internal-link">
                Elasticsearch Search Cluster
              </Link>{" "}
              guide.
            </p>
          </div>
          <ul>
            <li><strong>Log Ingestion</strong>: Collect and ingest logs continuously from thousands of microservices, physical hosts, container clusters, and cloud platform components.</li>
            <li><strong>Format Support</strong>: Parse and normalize structured and unstructured log payloads, including JSON, syslog, raw text, and multiline exception stack traces.</li>
            <li><strong>Full Text Search</strong>: Execute substring and full text searches across all ingested log events with under 5 seconds query latency across recent data.</li>
            <li><strong>Multidimensional Filtering</strong>: Filter event streams dynamically by service name, severity level, time window, host identifier, and custom structured attributes.</li>
            <li><strong>Live Tail Streaming</strong>: Stream matching log events to connected client consoles in real time over persistent connections.</li>
            <li><strong>Aggregation and Dashboards</strong>: Aggregate volume metrics, error rates, and operational trends for visualization across real time dashboards.</li>
            <li><strong>Automated Alerting</strong>: Trigger incident alerts when error log frequencies breach configured thresholds or when critical error patterns emerge.</li>
            <li><strong>Configurable Retention</strong>: Enforce data retention policies per log source across a lifecycle spanning 7 days to 1 year.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <div className="stack-md">
          <p>
            The platform must ingest tens of terabytes daily without dropping acknowledged logs during sudden traffic bursts, while returning bounded recent-data search results within the under 5 second target.
          </p>
          <ul>
            <li><strong>High Throughput</strong>: Ingest over 1,000,000 log lines per second sustained (translating to 500 MB/s sustained ingestion bandwidth).</li>
            <li><strong>Low Latency Search</strong>: Return query results in under 5 seconds across logs generated in the preceding 24 hours.</li>
            <li><strong>Scalability</strong>: Scale horizontally to store petabytes of historical logs originating from thousands of distinct services.</li>
            <li><strong>Durability</strong>: Guarantee zero log loss after the local collection agent durably writes an event to its persistent buffer and acknowledges it. If the durable buffer reaches capacity, the agent must stop acknowledging additional events or apply an explicitly documented loss policy to unacknowledged data.</li>
            <li><strong>Cost Efficiency</strong>: Apply aggressive compression and automated hot, warm, and cold storage tiering to control infrastructure spend.</li>
            <li><strong>High Availability</strong>: Provide 99.99% uptime for both log ingestion and active query services.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>
            Daily ingest volume and retention duration directly determine the sizing of hot, warm, and cold storage tiers because physical input/output throughput and storage footprints dominate costs at scale. Sustaining 1,000,000 log lines per second requires aggressive compression and automated lifecycle tiering to maintain predictable operating expenses. The one-year retention calculation is based on 4.3 TB/day of compressed logical data, while the cost example applies the stated storage prices to that compressed volume and excludes index, replica, compute, request, and egress costs.
          </p>
          <CapacityTable rows={capacityRows} />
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
            Logs travel from host level collection agents into a distributed message buffer, proceed through stream processors into a search indexing cluster, and are accessed via dedicated query and live tail APIs. Because storage footprint and I/O throughput dominate operating expenses at scale, the architecture pairs high performance SSD hot tiers with aggressive compression and progressive migration to object storage.
          </p>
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
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              The ingestion path is fully decoupled from search. Local agents handle host level concerns such as buffering, multiline stack trace assembly, and PII redaction, while Kafka and downstream indexer workers absorb volume bursts without creating backpressure on the applications that emit logs.
            </p>
            <p>
              Kafka acts as the primary absorption shock absorber between thousands of log generating producers and the search indexing cluster.
            </p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "⚡",
      content: (
        <div className="stack-md">
          <div className="stack-lg">
            <section>
              <h3>Log Search and Live Tail Interfaces</h3>
              <p>
                The log aggregation platform exposes search query endpoints with precise time range filters, alongside persistent WebSocket connections for live log streaming. Each immutable log event carries a stable event ID so downstream indexing and live tail routing can safely deduplicate retries.
              </p>
              <CodeBlock language="typescript" code={`type LogTimestamp = string; // ISO-8601 UTC timestamp
type LogCursor = string; // Opaque cursor containing search_after and optional PIT state
type LogQuery = string;
type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR" | "CRITICAL";
type LogFieldValue = string | number | boolean;
type LogSort = "timestamp:desc,event_id:desc" | "timestamp:asc,event_id:asc";

type LogFilter = Record<string, LogFieldValue>;

export interface LogSearchRequest {
  query: LogQuery;
  fromTimestamp: LogTimestamp;
  toTimestamp: LogTimestamp;
  limit?: number;
  sort?: LogSort;
  filterFields?: LogFilter;
  cursor?: LogCursor;
}

export interface LogEntry {
  timestamp: LogTimestamp;
  service: string;
  host: string;
  level: LogLevel;
  message: string;
  event_id: string;
  trace_id?: string;
  span_id?: string;
  labels?: Record<string, string>;
}

export interface LogSearchResponse {
  totalHits: number;
  tookMs: number;
  logs: LogEntry[];
  nextCursor?: LogCursor;
}

export interface LiveTailSubscription {
  type: "subscribe" | "unsubscribe";
  filter: string;
  maxLinesPerSecond?: number;
}

export interface LiveTailMessage {
  type: "log" | "heartbeat" | "error";
  data?: LogEntry;
  message?: string;
}`} />
            </section>

            <section>
              <h3>Search Logs Endpoint</h3>
              <p>
                Queries indexed logs using full text search syntax, supporting Boolean operators and timestamp filters. Wildcard searches use a dedicated wildcard field and should be bounded by time range and result limits because broad leading wildcard searches can be expensive.
              </p>
              <CodeBlock language="http" code={`POST /api/v1/logs/search
Content-Type: application/json

{
  "query": "level:ERROR AND service:payment-service AND message_wildcard:*timeout*",
  "from": "2026-03-14T04:00:00Z",
  "to": "2026-03-14T10:00:00Z",
  "limit": 100,
  "sort": "timestamp:desc,event_id:desc"
}`} />
            </section>

            <section>
              <h3>Deep Pagination</h3>
              <p>
                The <code>nextCursor</code> should encapsulate Elasticsearch <code>search_after</code> sort values rather than relying on deep <code>from</code> and <code>size</code> offsets. The sort includes <code>event_id</code> as a deterministic tie breaker. For pagination that must remain consistent while the index refreshes, the service can pair <code>search_after</code> with a point in time snapshot and return the snapshot identifier inside the cursor. The point in time context should have a bounded lifetime, and an expired cursor should return a clear pagination error so the client can restart the query.
              </p>
            </section>

            <section>
              <h3>Live Tail (WebSocket)</h3>
              <p>
                Establishes a persistent bidirectional connection to stream matching log events to the client in real time.
              </p>
              <p>Client subscription message:</p>
              <CodeBlock language="json" code={`{
  "type": "subscribe",
  "filter": "service=payment-service AND level=ERROR"
}`} />
              <p>Server event message:</p>
              <CodeBlock language="json" code={`{
  "type": "log",
  "data": {
    "timestamp": "2026-03-14T10:05:00.123Z",
    "service": "payment-service",
    "level": "ERROR",
    "message": "Gateway timeout: Stripe API failed to respond",
    "event_id": "evt_99f2b8a_170",
    "trace_id": "trace_99f2b8a",
    "host": "payment-pod-84b"
  }
}`} />
            </section>
          </div>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-lg">
          <section>
            <h3>Elasticsearch Index Mapping</h3>
            <p>
              Structured logs map to specific field data types to optimize disk footprint and query performance. Exact-match and aggregation fields such as service, host, level, and trace_id can use <code>keyword</code> mappings, while arbitrary custom attributes use <code>flattened</code> to avoid uncontrolled dynamic field growth. The <code>message_wildcard</code> field is dedicated to grep-like wildcard queries so the main full text field remains optimized for analyzed search.
            </p>
            <CodeBlock language="json" code={`{
  "mappings": {
    "properties": {
      "timestamp": {"type": "date"},
      "level": {"type": "keyword"},
      "service": {"type": "keyword"},
      "host": {"type": "keyword"},
      "env": {"type": "keyword"},
      "message": {"type": "text", "analyzer": "standard", "copy_to": "message_wildcard"},
      "message_wildcard": {"type": "wildcard"},
      "event_id": {"type": "keyword"},
      "trace_id": {"type": "keyword"},
      "custom_fields": {"type": "flattened"}
    }
  },
  "settings": {
    "index.number_of_shards": 5,
    "index.number_of_replicas": 1,
    "index.lifecycle.name": "logs-policy"
  }
}`} />
          </section>

          <section>
            <h3>Index Lifecycle Management (ILM) Policy</h3>
            <p>
              Automates the progression of indices down the physical storage hierarchy according to log age and access patterns:
            </p>
            <CodeBlock language="yaml" code={`# Illustrative lifecycle model, not a direct Elasticsearch ILM API payload
# Elasticsearch ILM uses hot, warm, cold, frozen, and delete phases.
# Long term Glacier archival is handled through the snapshot/archive workflow.
hot_phase:
  retention: "0 to 2 days"
  storage_media: "NVMe SSD"
  sharding: "5 primary shards, 1 replica"
  actions: "Force merge after rollover when the index is no longer actively written"

warm_phase:
  retention: "2 to 30 days"
  storage_media: "Attached HDD"
  sharding: "Shrink to 1 primary shard, read only"
  actions: "Best-effort block compression"

cold_phase:
  retention: "30 to 90 days"
  storage_media: "Object Storage (S3 Standard-IA)"
  sharding: "Searchable snapshot, 0 replicas"
  actions: "Searchable snapshot mount"

archive_phase:
  retention: "90 days to 1 year"
  storage_media: "Glacier archive"
  actions: "Archive after searchable retention ends"

delete_phase:
  retention: "Older than 1 year"
  storage_media: "Permanent deletion after policy retention"
  actions: "Purge index metadata and delete underlying archived data"`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-lg">
          <section>
            <h3>Log Volume Spikes and Cascading Retries</h3>
            <p>
              The ingestion pipeline must handle physical bottlenecks, downstream system failures, and unexpected log volume surges.
            </p>
            <ContentTable
              headers={["Concern", "Solution"]}
              rows={faultToleranceRows}
            />
            <p>
              When an upstream dependency fails (such as a database connection timeout), hundreds of microservice pods may log errors, retry immediately, and generate duplicate log entries. In a cluster of 500 pods, this failure cascade can suddenly flood the logging platform with 50,000,000 log lines per second (50x the 1,000,000 line per sec baseline), threatening to exhaust Kafka disk space, push consumer lag to multiple hours, and run search cluster nodes out of storage.
            </p>
            <ul>
              <li><strong>Agent Level Rate Limiting</strong>: The local log daemon caps outbound shipping at 1,000 log lines per second per container. Excess logs are sampled or dropped with an aggregated periodic summary line recording dropped counts.</li>
              <li><strong>Kafka Per Service Quotas</strong>: Broker quotas throttle misbehaving client producers sending disproportionate traffic, propagating backpressure upstream to the application logging framework.</li>
              <li><strong>Circuit Breaking in Log Appenders</strong>: If the logging transport blocks or drops frames, asynchronous log appenders drop entries gracefully or convert them to lightweight telemetry counters.</li>
              <li><strong>Tiered Ingestion via Severity Shedding</strong>: During ingestion emergencies, indexer workers discard <code>DEBUG</code> and <code>INFO</code> logs to guarantee ingestion capacity for <code>ERROR</code> and <code>CRITICAL</code> events.</li>
            </ul>
          </section>

          <section>
            <h3>Multiline Stack Trace Assembly</h3>
            <p>
              Multiline runtime exceptions, such as Java or Python stack traces, emit separate lines to standard output. If ingested naively line by line, a single exception splits into multiple distinct log entries, destroying search context and corrupting trace correlations.
            </p>
            <ul>
              <li><strong>Agent Level Pattern Buffering</strong>: The collection agent buffers multiline blocks using regex continuation patterns (such as lines starting with whitespace, <code>Caused by</code>, or <code>at </code>).</li>
              <li><strong>Flushing Timeouts</strong>: If no new continuation lines arrive within 500 milliseconds, the agent flushes the buffered block immediately to keep delivery latencies minimal.</li>
              <li><strong>Structured JSON Logging</strong>: Forcing applications to serialize exception stack traces directly into a structured JSON string on a single line eliminates multiline regex assembly entirely.</li>
            </ul>
          </section>

          <section>
            <h3>Elasticsearch Shard Explosion and Heap Pressure</h3>
            <p>
              An infrastructure ingesting 4.3 TB of compressed logs daily across 50 distinct services can create severe shard growth if every service creates daily indices. With 5 primary shards and 1 replica, retaining 30 days of daily indices creates roughly 50 x 30 x 5 x 2 = 15,000 shard copies. High active shard counts increase cluster-state size, coordination work, and master JVM heap pressure.
            </p>
            <ul>
              <li><strong>Unified Data Streams</strong>: Group smaller services into shared time based data streams rather than dedicated per service indices, filtering by the indexed <code>service</code> keyword at query time.</li>
              <li><strong>Rollover Force Merging</strong>: Shrink 5 primary shards down to a single read only shard during warm rollover, reducing Lucene segment overhead and open file descriptors.</li>
              <li><strong>Replica Pruning</strong>: Drop read replicas on indices older than 7 days once write traffic ceases only when the retained snapshot and recovery policy provides the required durability and recovery point objective.</li>
            </ul>
          </section>

          <section>
            <h3>Live Tail Streaming at High Scale</h3>
            <p>
              Users observing live tails expect instantaneous log output in their console. However, polling Elasticsearch every second causes severe cluster query load, while streaming directly from the raw 1,000,000 lines/sec Kafka topic for every active user session exhausts consumer bandwidth.
            </p>
            <ul>
              <li><strong>Pre Filtered Kafka Topics</strong>: Dedicated stream processors route high frequency matching patterns, such as <code>ERROR</code> events per service, to a bounded set of secondary filtered Kafka topics. Do not create one Kafka topic per live tail session.</li>
              <li><strong>Distributed WebSocket Session Filtering</strong>: Cap concurrent live tail sessions at 50 active users per cluster, falling back to 5 second polling against indexed storage beyond this illustrative threshold to safeguard ingestion stability.</li>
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
        <div className="stack-lg">
          <section>
            <h3>Storage Engine Architecture Comparison</h3>
            <p>
              Selecting the appropriate storage engine requires balancing full text query flexibility, ingestion throughput, and petabyte scale storage costs.
            </p>
            <ContentTable
              headers={["Feature", "Elasticsearch", "Grafana Loki", "ClickHouse"]}
              rows={storageComparisonRows}
            />
          </section>

          <section>
            <h3>Indexing Everything vs Indexing Labels Only</h3>
            <p>
              The core architectural decision centers on whether to index every word across all message bodies into inverted indices, or to index only metadata labels while storing raw compressed message blocks.
            </p>
            <ContentTable
              headers={["Approach", "Index and storage", "Query and ingestion trade-off"]}
              rows={[
                {
                  Approach: "Full Inverted Indexing (Elasticsearch)",
                  "Index and storage": "Every word in every log line is indexed into an inverted index. Illustrative storage assumption: index files consume 1.5x to 2x the logical log volume.",
                  "Query and ingestion trade-off": "Bounded wildcard search queries on the dedicated message_wildcard field can meet the under 5 second target for recent data. Ingestion CPU overhead is substantial during tokenization and segment creation.",
                },
                {
                  Approach: "Label-Only Indexing (Grafana Loki)",
                  "Index and storage": "Only metadata labels are indexed (such as service, level, host, and environment). Log message bodies persist as raw compressed chunks without inverted index overhead. Illustrative workload assumption: achieves a 10x reduction in storage footprint and 10x higher ingestion throughput.",
                  "Query and ingestion trade-off": "Full text search narrows streams by labels, then scans matching compressed chunks, increasing query latency for broad time ranges.",
                },
              ]}
            />
            <p>
              <strong>Decision Matrix</strong>. Select <strong>Grafana Loki</strong> when operational queries predominantly filter by known service tags, environments, or container metadata. Select <strong>Elasticsearch</strong> when engineering incident response requires arbitrary full text wildcard searches and complex distributed aggregations across the entire microservice fleet. High cardinality labels should be controlled explicitly in either design because unbounded label growth can increase memory, index, and query costs.
            </p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-lg">
          <section>
            <h3>PII Redaction: Preventing Sensitive Data in Logs</h3>
            <p>
              Developers frequently log sensitive customer details by accident, including email addresses, authentication secrets, Social Security numbers, and credit card credentials. Storing sensitive data in plaintext can violate security and privacy requirements such as GDPR and CCPA. Retrospective cleanup across petabytes of indexed data can be expensive and slow, so prevention at the source is mandatory.
            </p>
            <p><strong>Defense in Depth Solution</strong>:</p>
            <ul>
              <li><strong>Layer 1 (Code Linting)</strong>: Reduce accidental PII logging through CI rules that flag typical sensitive parameter names and known logging anti-patterns.</li>
              <li><strong>Layer 2 (Agent Redaction)</strong>: Local agent executes high speed regex sanitization matches:
                <ul>
                  <li>Email regex: <code>[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]&#123;2,&#125;</code></li>
                  <li>SSN regex: <code>\d&#123;3&#125;-\d&#123;2&#125;-\d&#123;4&#125;</code></li>
                  <li>Credit Card regex: <code>\d&#123;4&#125;[- ]?\d&#123;4&#125;[- ]?\d&#123;4&#125;[- ]?\d&#123;4&#125;</code></li>
                </ul>
              </li>
              <li><strong>Layer 3 (Tokenization Vaults)</strong>: Replace identified PII parameters with reversible transaction tokens (such as <code>tok_39d8c4</code>). The tokenization service controls key access through managed key storage and role based authorization, so individual operators do not hold the underlying cryptographic keys.</li>
            </ul>
          </section>

          <section>
            <h3>Access Control and Tenant Isolation</h3>
            <p>
              Logs often contain sensitive production data, so search and live tail access must be authenticated and authorized independently of the ingestion path. The service injects tenant, environment, and service scope from the authenticated identity rather than trusting equivalent values supplied only in the query, and it audits sensitive log access. Encryption in transit and at rest is mandatory, while agent side redaction remains the first line of defense for secrets and regulated fields.
            </p>
          </section>

          <section>
            <h3>Structured vs Unstructured Logging: Why JSON Wins</h3>
            <p>
              Unstructured logs require complex and fragile Grok or regular expression processing pipelines that break easily when log formats evolve:
            </p>
            <p>Unstructured raw log line:</p>
            <CodeBlock language="text" code={`2026-03-14 10:00:00 ERROR [payment-service] User 12345 payment failed: timeout after 5000ms`} />
            <p>Structured JSON log line:</p>
            <CodeBlock language="json" code={`{"timestamp":"2026-03-14T10:00:00Z","level":"ERROR","service":"payment-service","user_id":"12345","message":"payment failed","event_id":"evt_abc123","error":"timeout","duration_ms":5000,"trace_id":"abc123"}`} />
            <p><strong>Why JSON wins</strong>:</p>
            <ol>
              <li><strong>No application specific regex parsing</strong>: Structured fields avoid runtime Grok or regex extraction in the indexer for fields that are already typed, while JSON parsing itself remains necessary.</li>
              <li><strong>Type preservation</strong>: Numeric values (such as <code>duration_ms</code>) remain queryable numbers rather than strings.</li>
              <li><strong>Compression friendly</strong>: JSON structures repeating identical field keys are highly deduplicated by block compression algorithms like LZ4 and ZSTD.</li>
            </ol>
          </section>

          <section>
            <h3>Log, Trace, and Metric Correlation: The Observability Triangle</h3>
            <p>
              Tracing a user request failure across multiple microservices is challenging without system-wide correlation.
            </p>
            <p><strong>Unified Troubleshooting Workflow</strong>:</p>
            <ol>
              <li>The application SDK injects <code>trace_id</code> and <code>span_id</code> from OpenTelemetry tracing contexts into every structured log event payload.</li>
              <li>When an error log alert triggers, engineers click the attached <code>trace_id</code> to open a distributed waterfall trace view.</li>
              <li>After pinpointing the specific database call causing latency, responders navigate directly to the database metrics dashboard for root cause analysis.</li>
            </ol>
            <CodeBlock language="json" code={`{
  "level": "ERROR",
  "message": "payment timeout",
  "trace_id": "abc123",
  "span_id": "def456"
}`} />
          </section>

          <section>
            <h3>Cost Optimization: Calculations &amp; Levers</h3>
            <p>
              At 4.3 TB/day compressed logical volume, keeping one year of data on hot SSD at the stated $0.10/GB-month price costs approximately <strong>$1.88M / year</strong> before index and replica overhead.
              Applying an aggressive tiering lifecycle architecture reduces the storage-only estimate to approximately <strong>$451K / year</strong> under the stated illustrative prices:
            </p>
            <p>Assumptions: 4.3 TB/day compressed logical log volume, with storage prices stated per GB-month. This excludes Elasticsearch index overhead, replicas, compute, requests, and egress.</p>
            <FormulaList items={[
              { label: "Hot tier (2 days)", formula: String.raw`4.3 \times 2 \times 1000 \times \$0.10 \times 12 = \$10{,}320/\mathrm{year}` },
              { label: "Warm tier (28 days)", formula: String.raw`4.3 \times 28 \times 1000 \times \$0.03 \times 12 = \$43{,}344/\mathrm{year}` },
              { label: "Cold tier (335 days)", formula: String.raw`4.3 \times 335 \times 1000 \times \$0.023 \times 12 = \$397{,}578/\mathrm{year}` },
              { label: "Tiered total", formula: String.raw`\approx \$451{,}242/\mathrm{year}` },
              { label: "Pure hot storage", formula: String.raw`4.3 \times 365 \times 1000 \times \$0.10 \times 12 \approx \$1{,}883{,}400/\mathrm{year}` },
              { label: "Estimated reduction through architectural tiering", formula: String.raw`\approx 76\%` },
            ]} />
            <p style={{ marginTop: "0.8rem" }}>
              <strong>Additional Cost Levers</strong>
            </p>
            <ul>
              <li><strong>Intelligent Sampling</strong>: Retain 100% of <code>ERROR</code> and <code>WARN</code> logs, but sample only 10% of high volume <code>INFO</code> and <code>DEBUG</code> lines. This cuts total volume by approximately 70% only when INFO and DEBUG together account for about 77.8% of baseline traffic, so the actual reduction must be measured from production mix.</li>
              <li><strong>Heartbeat Filtering</strong>: Filter out continuous, redundant health check probe logs at the host agent level before they traverse the network.</li>
            </ul>
          </section>

          <section>
            <h3>OpenTelemetry Logs &amp; Trace Correlation</h3>
            <p>
              Shipping logs with <code>trace_id</code> and <code>span_id</code> fields via the OpenTelemetry log bridge allows engineers to jump seamlessly from an individual log event to the full distributed transaction trace explored in{" "}
              <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">
                Distributed Tracing
              </Link>.
              Sampling verbose DEBUG lines aggressively while retaining all ERROR events with complete context ensures that correlating logs to metric exemplars closes outage investigations significantly faster than search queries alone.
            </p>
          </section>

          <section>
            <h3>Related Problems and Core Concepts</h3>
            <p>
              Log aggregation and real time observability intersect directly with several platform design problems:
            </p>
            <p>
              For deep-dive query execution, shard allocation, and cluster operations in search engines, explore{" "}
              <Link prefetch={false} href="/system-design/problems/117-elasticsearch-search-cluster" className="content-internal-link">
                Elasticsearch Search Cluster
              </Link>.
              Distributed trace propagation and context bridge mechanisms are analyzed in{" "}
              <Link prefetch={false} href="/system-design/problems/33-distributed-tracing" className="content-internal-link">
                Distributed Tracing
              </Link>,
              while automated incident routing is detailed in{" "}
              <Link prefetch={false} href="/system-design/problems/37-oncall-escalation-system" className="content-internal-link">
                On Call Escalation System
              </Link>.
              For time series telemetry and high throughput streaming pipelines, see{" "}
              <Link prefetch={false} href="/system-design/problems/39-distributed-metrics-aggregation" className="content-internal-link">
                Distributed Metrics Aggregation
              </Link>{" "}
              and{" "}
              <Link prefetch={false} href="/system-design/problems/38-user-analytics-pipeline" className="content-internal-link">
                User Analytics Pipeline
              </Link>.
            </p>
            <p>
              To master the architectural concepts underpinning this design, review{" "}
              <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">
                Kafka Architecture and Guarantees
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">
                Indexing and Query Optimization
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/29-observability-and-distributed-tracing" className="content-internal-link">
                Observability and Distributed Tracing
              </Link>,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">
                Stream Processing Basics
              </Link>, and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Diagram the pipeline from host agent to Kafka buffer to indexer workers and Elasticsearch, explaining each component&apos;s backpressure role (5 min)</li>
                  <li>Quantify ingestion scale at 1,000,000 lines/sec and 4.3 TB/day compressed, justifying the Kafka buffer and ILM storage tiers (6 min)</li>
                  <li>Mandate structured JSON logging with low cardinality index fields configured at the edge (5 min)</li>
                  <li>Detail hot, warm, and cold ILM: active logs on SSD, aged indices on HDD, and long-term retention on object storage (5 min)</li>
                  <li>Staff level: multiline stack trace assembly and edge PII redaction in the collector pipeline (4 min)</li>
                </ul>
              </li>
              <li>Trace the ingestion path: application runtime to local host agent with buffering and redaction, through Kafka and indexer workers, down to hot, warm, and cold storage tiers.</li>
              <li>Mandate structured JSON logging across services because unstructured Grok parsing breaks on format drift and introduces parsing latency.</li>
              <li>Redact PII at the host agent layer using regex detection and replacement before logs leave the node, because retrospective cleanup across petabyte archives can be expensive and slow.</li>
              <li>Implement progressive storage tiering: 2 days on hot SSD Elasticsearch, 28 days on warm HDD, and 335 days on cold object storage for an estimated 76% reduction in storage cost under the stated pricing assumptions.</li>
              <li>Inject trace_id from OpenTelemetry contexts into every log record to enable one click navigation from error logs to distributed trace waterfalls and metrics.</li>
              <li>Apply intelligent sampling by retaining 10% of INFO and DEBUG logs while preserving 100% of ERROR and WARN events, reducing ingest volume by approximately 70% when INFO and DEBUG comprise about 77.8% of baseline traffic.</li>
              <li>Quantify scale: 500,000 to 1,000,000 logs/sec produces 500 MB/s to 1 GB/s ingestion bandwidth, requiring local agents to batch and compress before network transfer.</li>
              <li>Address the critical pitfall of retaining all logs in hot Elasticsearch indefinitely, which costs approximately $1.88M annually under the stated compressed volume and $0.10/GB-month storage assumption, before index and replica overhead.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
