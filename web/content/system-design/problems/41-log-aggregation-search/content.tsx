import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Log lines / sec", calculation: "From Log lines / day ÷ 86400 (+ peak factor in value)", value: "1M" },
  { metric: "Avg log line size", calculation: "Given (typical workload assumption)", value: "500 bytes" },
  { metric: "Ingestion throughput", calculation: "Given (assumption documented in value)", value: "500 MB/s" },
  { metric: "Storage / day (raw)", calculation: "Derived from upstream throughput × size", value: "43 TB" },
  { metric: "With compression (~10x)", calculation: "Given (assumption documented in value)", value: "4.3 TB/day" },
  { metric: "30-day retention", calculation: "Given", value: "~130 TB" },
  { metric: "1-year (with tiering)", calculation: "Given", value: "~400 TB" },
];

const storageComparisonRows = [
  {
    feature: "Index model",
    elasticsearch: "Full-text inverted index on ALL fields",
    loki: "Index only labels (not log content)",
    clickhouse: "Columnar with full-text index",
  },
  {
    feature: "Storage cost",
    elasticsearch: "High (index = 1.5x raw data)",
    loki: "Low (just compressed chunks)",
    clickhouse: "Medium",
  },
  {
    feature: "Query speed",
    elasticsearch: "Fast (indexed)",
    loki: "Slower for full-text (grep-like)",
    clickhouse: "Fast for structured queries",
  },
  {
    feature: "Best for",
    elasticsearch: "Search-heavy, ad-hoc queries",
    loki: "Large volume, label-based filtering",
    clickhouse: "Structured logs, SQL queries",
  },
  {
    feature: "Operations",
    elasticsearch: "Complex (JVM, cluster management)",
    loki: "Simple",
    clickhouse: "Moderate",
  },
];

const faultToleranceRows = [
  { concern: "Agent failure", solution: "Agent buffers to local disk; retry on restart" },
  { concern: "Kafka down", solution: "Agent buffers locally (up to 1 GB); retries with backoff" },
  { concern: "Elasticsearch overload", solution: "Kafka absorbs bursts; auto-scale indexer workers" },
  { concern: "Index corruption", solution: "Elasticsearch replicas; daily S3 snapshots" },
  { concern: "Query overload", solution: "Query timeout (30s); rate limiting per user" },
  { concern: "Disk full", solution: "ILM auto-deletes oldest indices; alert on disk usage > 80%" },
];



const kafkaEventDesign = `Topic: logs-raw
  Partitions: 128
  Partition key: hash(service_name) (spreads load; ordering per service preserved)
  Retention: 48 hours (buffer for reprocessing and live tail)
  Replication factor: 3, min.insync.replicas: 2

Producer: Log Agent (Vector/Filebeat) after parse + enrich + compress
  Event: { timestamp, service_name, host, level, message, trace_id, labels }

Consumer groups:
  1. log-processor — deep parse, PII redact → bulk index Elasticsearch (5K docs / 5s)
  2. alert-evaluator — pattern match (OOM, disk full, error rate) → PagerDuty/Slack
  3. live-tail — filter per active WebSocket tail session

Ingest path: agent buffer → Kafka → processor → ES hot tier (0-48h)
ILM: hot ES → warm HDD → cold S3 Parquet → Glacier archive
DLQ: logs-raw-dlq; alert when consumer lag > 60s`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "41-log-aggregation-search",
  category: "observability-devops",
  difficulty: "hard",
  companies: ["Splunk","Elastic","Datadog","AWS"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["18-kafka-architecture-and-guarantees","10-indexing-and-query-optimization","29-observability-and-distributed-tracing","20-stream-processing-basics"],
  seniorDepth: {
  "slug": "41-log-aggregation-search",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Draw agent → Kafka → indexer → Elasticsearch. Quantify 1M lines/sec ingest and 4.3 TB/day compressed storage. Cover structured JSON logging and hot-warm-cold ILM.",
    "arch50": "Add PII redaction at the agent, multiline stack trace assembly, live tail WebSocket scaling, and Elasticsearch vs Loki indexing trade-off.",
    "arch75": "Staff: log volume cascade (50M lines/sec during outages), shard explosion at 4.3 TB/day, tiered storage cost ($376K vs $1.5M/year), and trace_id correlation."
  },
  "preamble": {
    "prompt": "Design a log aggregation and search system like Splunk or the ELK stack. Ingest from thousands of services, search with sub-5-second latency, stream live tails, and alert on error patterns.",
    "clarifyingQuestions": [
      {
        "question": "What is the ingest rate and retention window?",
        "why": "1M lines/sec at 30-day retention is 130 TB — storage tiering becomes the dominant design decision."
      },
      {
        "question": "Full-text search on message bodies or label-based filtering only?",
        "why": "Elasticsearch indexes everything (fast search, 2× storage); Loki indexes labels only (10× cheaper, slower grep)."
      },
      {
        "question": "How fresh must search results be after ingestion?",
        "why": "Near-real-time (seconds) needs bulk indexing with short refresh intervals; batch indexing (minutes) is cheaper."
      },
      {
        "question": "Do we need live tail, or is search-only sufficient?",
        "why": "Live tail requires WebSocket fan-out and filtered Kafka consumers — a separate scaling problem from batch search."
      }
    ],
    "inScope": [
      "Agent → collector → indexer pipeline",
      "Structured logging",
      "Index rotation & retention",
      "Full-text search at scale",
      "Hot-warm-cold tiering",
      "Log-based alerting"
    ],
    "outOfScope": [
      "Application instrumentation SDK design",
      "Full distributed tracing system (#33)",
      "On-call paging and escalation policy (#37)"
    ],
    "assumptions": [
      "1M log lines/sec, 500 bytes avg, 4.3 TB/day compressed after 10× compression",
      "Search queries return in < 5 seconds for last 24 hours",
      "30-day hot+warm retention, 1-year cold archive with tiering"
    ]
  },
  "probes": [
    {
      "question": "Walk through the agent → Kafka → indexer pipeline.",
      "answer": "Agent tails stdout/log files, assembles multiline stack traces, redacts PII via regex, batches 1000 lines or 5 seconds, compresses with ZSTD, and ships to Kafka. Kafka absorbs ingest bursts (43 TB/day raw = 500 MB/s sustained). Indexer consumers parse JSON, route to Elasticsearch bulk API (500-doc batches), and ack Kafka offset after ES confirms write. Agent buffers 1 GB locally if Kafka is down. First alert: indexer consumer lag > 60s, which means search results are stale.",
      "level": "senior"
    },
    {
      "question": "Why mandate structured JSON logging?",
      "answer": "Unstructured logs need fragile Grok regex parsing that breaks on format drift. JSON logs inject directly into Elasticsearch with zero parsing overhead, preserve numeric types (duration_ms as a number, not a string), and compress well because field keys repeat. A 500-byte JSON line vs a 200-byte plain line costs 2.5× storage but saves indexer CPU and eliminates parsing failures at 1M lines/sec.",
      "level": "senior"
    },
    {
      "question": "How does index lifecycle management work at 4.3 TB/day?",
      "answer": "ILM policy: hot (0-2 days, SSD, 5 shards, force merge on rollover) → warm (2-30 days, shrink to 1 shard, HDD) → cold (30-90 days, freeze + S3 snapshot, 0 replicas) → delete (> 90 days). Without tiering, 43 TB/day on hot SSD costs ~$1.57M/year. With tiering the annual cost drops to ~$376K — a 76% reduction. Alert when active shard count exceeds 1000 (Elasticsearch master node heap pressure).",
      "level": "senior"
    },
    {
      "question": "Elasticsearch vs Loki — when do you pick each?",
      "answer": "Elasticsearch: full inverted index on message text, ad-hoc wildcard queries in < 5s, but index files are 1.5-2× raw log size. Loki: indexes only labels (service, level, host), stores message bodies as compressed chunks, 10× less storage and 10× higher ingest. Pick Loki when queries are structured ('errors from payment-service'); pick Elasticsearch when engineers grep arbitrary text across all services. Hybrid: Loki for high-volume DEBUG/INFO, Elasticsearch for ERROR retention.",
      "level": "staff"
    },
    {
      "question": "What happens when a cascading failure floods logs at 50M lines/sec?",
      "answer": "A DB timeout in 500 pods retrying every second can spike ingest 100×. Without protection, Kafka fills, indexer lag hits hours, and ES disks exhaust. Defense: agent rate limit (1000 lines/sec/container), Kafka per-service quotas, severity shedding (drop DEBUG/INFO, keep ERROR), and circuit breakers in app log libraries. The agent emits a summary line: 'Dropped 49,000 entries from payment-service in the last minute.'",
      "level": "staff"
    },
    {
      "question": "How do you scale live tail without melting the search cluster?",
      "answer": "Polling Elasticsearch every second per user does not scale. Instead: pre-filtered Kafka topics for common patterns (ERROR per service), WebSocket sessions capped at 50 concurrent, and distributed session filtering so each tail consumer reads a low-volume filtered topic rather than the raw 1M lines/sec stream. Beyond 50 sessions, fall back to 5-second polling against indexed logs.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Single-node ELK (single team)",
      "description": "Filebeat agents ship to a single Elasticsearch cluster. No Kafka buffer. 7-day retention on SSD. Works until ingest exceeds one node's 50K docs/sec indexing capacity.",
      "components": [
        "Filebeat agents",
        "Single Elasticsearch cluster",
        "Kibana dashboards"
      ],
      "trigger": "Indexer queue backlog > 5 min; disk fills within 48 hours at current ingest rate"
    },
    {
      "phase": "Phase 2 — Kafka buffer + ILM tiering",
      "description": "Kafka decouples agents from indexers. ILM rotates indices through hot/warm/cold. Agent-side PII redaction and multiline parsing. Structured JSON mandated for new services.",
      "components": [
        "Kafka (64 partitions)",
        "Indexer worker pool",
        "ILM hot-warm-cold",
        "Agent PII redaction"
      ],
      "trigger": "Storage cost exceeds budget at 4.3 TB/day; need 30-day retention without linear cost growth"
    },
    {
      "phase": "Phase 3 — Petabyte scale with tiered backends",
      "description": "Loki for high-volume label queries, Elasticsearch for ERROR full-text. Live tail via filtered Kafka topics. Intelligent sampling (10% INFO, 100% ERROR). Cross-service trace_id correlation with Jaeger.",
      "components": [
        "Dual backend (Loki + ES)",
        "Live tail WebSocket service",
        "Sampling pipeline",
        "OpenTelemetry trace correlation"
      ],
      "trigger": "Elasticsearch shard count > 5000; master node GC pauses; query p99 exceeds 5s SLO"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Search query p99 latency",
        "target": "< 5 seconds (last 24h)",
        "rationale": "Engineers debugging incidents cannot wait minutes for log results"
      },
      {
        "metric": "Ingest durability",
        "target": "99.99% (no log loss after agent ack)",
        "rationale": "Lost ERROR logs during an outage means flying blind on the next incident"
      },
      {
        "metric": "Indexer consumer lag",
        "target": "< 60 seconds",
        "rationale": "Lag beyond 60s means search results are stale during active debugging"
      },
      {
        "metric": "Platform availability",
        "target": "99.99%",
        "rationale": "Logging platform down during an incident compounds every other failure"
      }
    ],
    "incidents": [
      {
        "scenario": "Cascading failure floods ingest at 50M lines/sec",
        "detection": "Kafka bytes-in rate 100× baseline; agent drop counters spike; indexer lag > 10 min",
        "mitigation": "Enable severity shedding (ERROR only); tighten per-service Kafka quotas; scale indexer workers; identify and fix retry storm in source service"
      },
      {
        "scenario": "Elasticsearch master node OOM from shard explosion",
        "detection": "Master heap > 90%; cluster state update latency spikes; new index creation fails",
        "mitigation": "Force-merge and shrink warm indices; unify small services into data streams; increase master heap; alert on shard count > 1000"
      },
      {
        "scenario": "PII discovered in production logs",
        "detection": "Compliance scanner flags SSN/email patterns in indexed logs",
        "mitigation": "Block ingest for affected service; deploy agent redaction rules; tokenize existing fields; retrospective deletion at petabyte scale is impossible — prevention only"
      }
    ],
    "costDrivers": [
      "Hot Elasticsearch storage: 43 TB/day × 2 days × $0.10/GB = $8.6K/day without tiering",
      "Indexer compute: 1M lines/sec × parsing + bulk indexing = largest CPU cost",
      "Kafka retention: 7-day buffer at 500 MB/s = ~30 TB Kafka disk",
      "Sampling INFO/DEBUG at 10% cuts ingest volume ~70% with minimal observability loss"
    ],
    "multiRegion": "Logs stay in the region where they originate (data residency). Per-region Kafka + Elasticsearch clusters. Cross-region search requires federated queries with added latency. Cold archive to regional S3 with lifecycle policies."
  }
} as any,
  title: "Design a Log Aggregation and Search System (like Splunk / ELK)",
  order: 41,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Confirm log sources and search patterns with your interviewer. You&apos;ll want centralized collection, indexing for full-text search, retention tiers, and structured field extraction — ask about real-time tailing vs historical search.</p>
          <div className="p-4 rounded-xl border border-line bg-panel mb-4">
            <p className="text-sm">
              <strong>Log pipeline using Elasticsearch as a sink</strong> — agents, Kafka, ILM tiers. Operating
              Elasticsearch as a product (cluster roles, shards, scatter-gather): <strong>#117 Elasticsearch Search Cluster</strong>.
            </p>
          </div>
        <ul>
          <li><strong>Collect logs</strong>: Ingest logs from thousands of services, servers, containers, cloud resources</li>
          <li><strong>Structured and unstructured</strong>: Handle JSON, syslog, plain text, multi-line stack traces</li>
          <li><strong>Search</strong>: Full-text search across all logs with &lt; 5 second latency</li>
          <li><strong>Filter</strong>: By service, severity, time range, hostname, custom fields</li>
          <li><strong>Live tail</strong>: Stream new logs matching a filter in real-time</li>
          <li><strong>Dashboards</strong>: Visualize log volume, error rates, trends</li>
          <li><strong>Alerting</strong>: Alert when error log rate exceeds threshold or specific patterns appear</li>
          <li><strong>Retention</strong>: Configurable per log source (7 days to 1 year)</li>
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
          <p>Ingest terabytes per day without dropping logs during spikes. Search latency under a few seconds across billions of documents.</p>
          <ul>
          <li><strong>High Throughput</strong>: Ingest 1M+ log lines/sec</li>
          <li><strong>Low Latency Search</strong>: Query results in &lt; 5 seconds for last 24 hours</li>
          <li><strong>Scalability</strong>: Petabytes of logs, thousands of data sources</li>
          <li><strong>Durability</strong>: Ingested logs must not be lost</li>
          <li><strong>Cost Efficient</strong>: Storage costs are the dominant expense: compress and tier aggressively</li>
          <li><strong>High Availability</strong>: 99.99%</li>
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
          <p>Daily ingest volume and retention window drive hot/warm/cold tier sizing — run this before picking Elasticsearch vs columnar.</p>
          <p>
            At scale, storage costs and physical input/output throughput dominate the design. 
            Aggressive compression and smart data lifecycle tiering are required.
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
        <>
          <p>
            We ship logs from agents to a buffer, index in a search cluster, and serve queries through a search API with retention-based tiering.
            At scale, storage costs and physical input/output throughput dominate the design — aggressive compression and smart data lifecycle tiering are required.
          </p>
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
          <p>Start with collection and parsing, then index layout — shard count and hot/warm architecture matter at scale.</p>
          <p>
            The ingestion path is fully decoupled from search. Agents handle local concerns (buffering, redaction, multiline assembly)
            while Kafka and indexer workers absorb volume spikes without blocking the applications that emit logs.
          </p>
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
          <p>Show log ship format and search query API with time-range filters.</p>
          <div className="stack-lg">
          <section>
            <h3>Search Logs</h3>
            <p>
              Queries logs using a powerful query syntax, supporting wildcards, logical operators, and precise filters.
            </p>
            <CodeBlock language="http" code={`POST /api/v1/logs/search
{
  "query": "level:ERROR AND service:payment-service AND message:*timeout*",
  "from": "2026-03-14T04:00:00Z",
  "to": "2026-03-14T10:00:00Z",
  "limit": 100,
  "sort": "timestamp:desc"
}`} />
          </section>

          <section>
            <h3>Live Tail (WebSocket)</h3>
            <p>
              Establishes a persistent bi-directional connection to stream matching logs to the user in real-time.
            </p>
            <CodeBlock language="json" code={`// Client sends subscription request:
{
  "type": "subscribe",
  "filter": "service=payment-service AND level=ERROR"
}

// Server pushes matching logs in real-time as they arrive in Kafka:
{
  "type": "log",
  "data": {
    "timestamp": "2026-03-14T10:05:00.123Z",
    "service": "payment-service",
    "level": "ERROR",
    "message": "Gateway timeout: Stripe API failed to respond"
  }
}`} />
          </section>
          </div>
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
        <div className="stack-lg">
          <section>
            <h3>Elasticsearch Index Mapping</h3>
            <p>
              Structured logs mapped to specific field data types to optimize space and query speeds. 
              High-cardinality fields are marked as <code>keyword</code> (non-analyzed) to prevent indexing overhead.
            </p>
            <CodeBlock language="json" code={`{
  "mappings": {
    "properties": {
      "timestamp": {"type": "date"},
      "level": {"type": "keyword"},
      "service": {"type": "keyword"},
      "host": {"type": "keyword"},
      "env": {"type": "keyword"},
      "message": {"type": "text", "analyzer": "standard"},
      "trace_id": {"type": "keyword"},
      "custom_fields": {"type": "object", "dynamic": true}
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
            <h3>Index Lifecycle Management (ILM) Flow</h3>
            <p>
              Automates the migration of indices down the storage hierarchy:
            </p>
            <CodeBlock language="text" code={`Hot Phase:  0-2 days  → 5 shards, 1 replica, SSD, force merge at rollover
Warm Phase: 2-30 days → shrink to 1 shard, read-only, HDD, compressed
Cold Phase: 30-90 days → freeze index, S3 snapshot, 0 replicas
Delete Phase: > 90 days → delete index (or archive snapshot to Glacier)`} />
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
          <p>
            The ingestion pipeline must handle physical bottlenecks, downstream system failures, and unexpected log volume surges.
          </p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={faultToleranceRows}
          />

          <section>
            <h3>1. Log Volume Spike: Cascading Failure Floods Logs</h3>
            <p>
              <strong>The Problem</strong>: An application encounters an error (e.g., database connection timeout), 
              logs it, retries immediately, and logs it again. In a cluster of 500 pods, this can suddenly flood the logging 
              system with <strong>50M log lines/sec</strong> (100x normal load). 
              This causes Kafka topics to fill up, indexing queues to fall behind (hours of query lag), and node disks to run out of space.
            </p>
            <p><strong>Solutions</strong>:</p>
            <ul>
              <li><strong>Agent-level Rate Limiting</strong>: The local agent throttles log shipping. Configured to emit maximum 1,000 log lines/sec per container. Excess logs are sampled or dropped with a summary line: <code>"Dropped 49,000 log entries from payment-service in the last minute"</code>.</li>
              <li><strong>Kafka Per-Service Quotas</strong>: Throttles producers sending too much data, introducing backpressure to the logging framework.</li>
              <li><strong>Circuit Breaker in Log Libraries</strong>: If logging starts blocking or failing, the application-level log library drops logs gracefully or falls back to basic counters.</li>
              <li><strong>Tiered Ingestion (Severity Shedding)</strong>: During cluster spikes, indexers drop <code>DEBUG</code> and <code>INFO</code> logs to preserve <code>ERROR</code> and <code>CRITICAL</code> events.</li>
            </ul>
          </section>

          <section>
            <h3>2. Multi-Line Log Parsing: Stack Traces</h3>
            <p>
              <strong>The Problem</strong>: Multi-line runtime exceptions (e.g., Java stack traces) are printed on separate lines. 
              If parsed naively, a single stack trace gets split into 10 separate log entries, making it impossible to search or debug.
            </p>
            <p><strong>Solutions</strong>:</p>
            <ul>
              <li><strong>Agent-level Regexp Assembly</strong>: The agent buffers multiline blocks. Configured rule: <code>"Lines starting with whitespace or 'at' are continuations"</code> (e.g., <code>pattern: '^\s|^Caused by|^at '</code>).</li>
              <li><strong>Flushing Timeouts</strong>: After 500ms without new continuation lines, the agent flushes the multiline buffer to prevent delay.</li>
              <li><strong>Structured JSON Logging</strong>: By forcing applications to serialize exception objects directly into structured JSON strings on a single stdout line, multi-line agent parsing is eliminated entirely.</li>
            </ul>
          </section>

          <section>
            <h3>3. Index Management: The Elasticsearch Scale Problem</h3>
            <p>
              <strong>The Problem</strong>: A cluster ingesting 4.3 TB/day of compressed logs across 50 distinct services 
              will produce thousands of shards. If every service creates a daily index, the sheer count of active shards 
              will overload the Elasticsearch cluster master node (leading to metadata heap bottlenecks).
            </p>
            <p><strong>Solutions</strong>:</p>
            <ul>
              <li><strong>Unified Data Streams</strong>: Combine small services into a single unified index stream, filtering by a <code>service</code> keyword field at query time.</li>
              <li><strong>Force Merge Rollovers</strong>: Shrink 5 shards into a single unified read-only shard during warm rollover phase, reducing active file handles.</li>
              <li><strong>Replica Pruning</strong>: Drop read replicas on indices older than 7 days, relying on automatic S3 snapshots for recovery.</li>
            </ul>
          </section>

          <section>
            <h3>4. Live Tail Scaling: Streaming Matching Logs to Users</h3>
            <p>
              <strong>The Problem</strong>: Users tailing logs expect real-time logs in their console. 
              Polling Elasticsearch every second is expensive and causes severe search cluster load. 
              Running a direct filter consumer on the main raw Kafka topic (1M lines/sec) per user session does not scale.
            </p>
            <p><strong>Solutions</strong>:</p>
            <ul>
              <li><strong>Pre-Filtered Event Topics</strong>: The log processor routes log events matching common high-frequency parameters (such as error alerts) to a secondary, pre-filtered low-volume Kafka topic.</li>
              <li><strong>Distributed Session Filtering</strong>: Restrict concurrent live tail sessions to 50 active users, fallback to short-poll indexing searches beyond this threshold to protect system integrity.</li>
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
          <p>Index everything vs label-only indexing, and Elasticsearch vs Loki-style storage, are the usual closing debates on this problem.</p>
          <section>
            <h3>Indexing Everything vs Indexing Labels Only</h3>
            <p>
              How much index metadata do we write? Full-text index on all message lines vs metadata indexing.
            </p>
            <CodeBlock language="text" code={`Full indexing (Elasticsearch):
  ✓ Every word in every log line is indexed into an inverted index.
  ✓ Ad-hoc search queries (e.g., "timeout in database transaction") execute instantly.
  ✗ Ingestion CPU overhead is massive.
  ✗ Index files occupy 1.5x - 2x the raw log size, doubling storage costs.

Label-only indexing (Grafana Loki):
  ✓ Only metadata tags are indexed (service, level, host, environment).
  ✓ Log message bodies are stored as raw compressed chunks without indices.
  ✓ 10x less storage, and 10x higher ingestion rates.
  ✗ Searching log messages requires brute-force grep scan across chunks (slow for large data ranges).`} />
            <p style={{ marginTop: "0.8rem" }}>
              <strong>Decision Matrix</strong>: Use **Loki** if your operational queries are highly structured around known services 
              (e.g., "logs for payment pod"). Use **Elasticsearch** if your workflow demands arbitrary search engine capabilities 
              across all system components simultaneously.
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
              Developers frequently log sensitive customer details by accident (such as emails, passwords, SSNs, credit cards). 
              Leaving these in raw text violates security audits and data protection laws (GDPR, CCPA). 
              Performing a retrospective deletion scan across petabytes of index logs is physically impossible.
            </p>
            <p><strong>Defense-in-Depth Solution</strong>:</p>
            <ul>
              <li><strong>Layer 1: Code Linting</strong>: Prevent PII commit via CI rules checking for typical sensitive parameter names.</li>
              <li><strong>Layer 2: Agent Redaction</strong>: Local agent executes high-speed regex sanitization matches:
                <ul>
                  <li>Email regex: <code>[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]&#123;2,&#125;</code></li>
                  <li>SSN regex: <code>\d&#123;3&#125;-\d&#123;2&#125;-\d&#123;4&#125;</code></li>
                  <li>Credit Card regex: <code>\d&#123;4&#125;[- ]?\d&#123;4&#125;[- ]?\d&#123;4&#125;[- ]?\d&#123;4&#125;</code></li>
                </ul>
              </li>
              <li><strong>Layer 3: Tokenization Vaults</strong>: Replace identified PII parameters with reversible transaction tokens (e.g. <code>tok_39d8c4</code>). Only compliance auditors have decryption keys to reverse these tokens in secure vaults.</li>
            </ul>
          </section>

          <section>
            <h3>Structured vs Unstructured Logging: Why JSON Wins</h3>
            <p>
              Unstructured logs require complex, fragile Grok/Regex regex processing pipelines, which fail easily on format drift:
            </p>
            <CodeBlock language="text" code={`Unstructured raw log line:
2026-03-14 10:00:00 ERROR [payment-service] User 12345 payment failed: timeout after 5000ms

Structured JSON log line:
{"timestamp":"2026-03-14T10:00:00Z","level":"ERROR","service":"payment-service","user_id":"12345","message":"payment failed","error":"timeout","duration_ms":5000,"trace_id":"abc123"}`} />
            <p><strong>Why JSON wins</strong>:</p>
            <ol>
              <li><strong>Zero parsing overhead</strong>: Direct key-value injection into indexers, no Grok matches required.</li>
              <li><strong>Type preservation</strong>: Numeric values (e.g., <code>duration_ms</code>) remain queryable numbers rather than strings.</li>
              <li><strong>Compression friendly</strong>: JSON structures repeating identical field keys are highly deduplicated by compression algorithms (like LZ4/ZSTD).</li>
            </ol>
          </section>

          <section>
            <h3>Log-Trace-Metric Correlation: The Observability Triangle</h3>
            <p>
              Tracing a user request failure across multiple microservices is challenging without system-wide correlation.
            </p>
            <p><strong>Unified Troubleshooting Workflow</strong>:</p>
            <ol>
              <li>The SDK auto-injects <code>trace_id</code> and <code>span_id</code> from OpenTelemetry contexts into every application log payload.</li>
              <li>When an error log is flagged, click the <code>trace_id</code> link to load a Jaeger transaction waterfall trace.</li>
              <li>Identify the slow DB call, then select "View metrics" to inspect the database engine dashboard instantly.</li>
            </ol>
            <CodeBlock language="json" code={`{"level":"ERROR","message":"payment timeout","trace_id":"abc123","span_id":"def456"}`} />
          </section>

          <section>
            <h3>Cost Optimization: Calculations & Levers</h3>
            <p>
              At 43 TB/day raw, naive SSD storage in Elasticsearch costs <strong>$1.57M / year</strong>. 
              Applying an aggressive tiering lifecycle architecture shrinks this expenditure dramatically:
            </p>
            <CodeBlock language="text" code={`Annual Ingest Cost Breakdown with Tiering:
  - Hot tier (Elasticsearch, 2 days):   43 TB × 2 × $0.10 = $8,600
  - Warm tier (ES HDD, 28 days):        43 TB × 28 × $0.03 = $36,120
  - Cold tier (S3 Object, 335 days):    43 TB × 335 × $0.023 = $331,385
  -------------------------------------------------------------
  Annual Cost: ~$376,105 (vs $1,570,000 for pure hot storage).
  
  This represents a 76% cost reduction through architectural tiering.`} />
            <p style={{ marginTop: "0.8rem" }}>
              <strong>Additional Cost Levers</strong>:
            </p>
            <ul>
              <li><strong>Intelligent Sampling</strong>: Retain 100% of <code>ERROR</code> and <code>WARN</code> logs, but sample only 10% of high-volume <code>INFO</code> and <code>DEBUG</code> lines, slashing log ingestion volume by 70%.</li>
              <li><strong>Heartbeat/Health Filtering</strong>: Filter out constant, redundant health check logs at the agent level before they ever hit the network.</li>
            </ul>
          </section>

          <section>
            <h3>OpenTelemetry Logs &amp; Trace Correlation</h3>
            <p>
              Ship logs with <code>trace_id</code> and <code>span_id</code> fields (OTel log bridge) so engineers jump
              from a log line to the distributed trace in #33. Sample DEBUG lines aggressively but always retain ERROR
              with full trace context — correlating logs to metrics exemplars closes the outage loop faster than search alone.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Draw agent → Kafka → indexer → Elasticsearch and name each hop&apos;s backpressure role (5 min)</li>
                <li>Quantify ingest: 1M lines/sec and ~4.3 TB/day compressed — justify Kafka buffer + ILM tiers (6 min)</li>
                <li>Mandate structured JSON logging with low-cardinality index fields at the edge (5 min)</li>
                <li>Cover hot-warm-cold ILM: recent logs on SSD, aged logs on object storage (5 min)</li>
                <li>Staff only: multiline assembly, PII redaction in the collector pipeline (4 min)</li>
              </ul>
            </li>
              <li>Draw the pipeline: app → local agent (buffer + redact) → Kafka → indexer → hot/warm/cold storage tiers.</li>
              <li>Mandate structured JSON logging — unstructured Grok parsing breaks on format drift and adds ingest latency.</li>
              <li>Redact PII at the agent layer (regex + tokenization vault) before logs leave the host — retrospective deletion at petabyte scale is impossible.</li>
              <li>Tier storage lifecycle: hot Elasticsearch (2 days) → warm HDD (28 days) → cold S3 (335 days) for 76% cost reduction.</li>
              <li>Inject <code>trace_id</code> from OpenTelemetry into every log line to enable one-click jump from error log → trace waterfall → metrics.</li>
              <li>Sample INFO/DEBUG at 10%, retain 100% of ERROR/WARN — cuts ingest volume ~70% with minimal observability loss.</li>
              <li>Quantify scale: 500K logs/sec × 2 KB ≈ 1 GB/s ingest — agents must batch and compress before network upload.</li>
              <li>Common pitfall: indexing all logs in hot Elasticsearch indefinitely — storage cost reaches ~$1.5M/year at 43 TB/day raw volume.</li>
            </ul>
          </section>
        </div>
      ),
    },
  ],
};
