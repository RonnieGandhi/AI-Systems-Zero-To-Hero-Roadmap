import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Log lines / sec", value: "1M" },
  { metric: "Avg log line size", value: "500 bytes" },
  { metric: "Ingestion throughput", value: "500 MB/s" },
  { metric: "Storage / day (raw)", value: "43 TB" },
  { metric: "With compression (~10x)", value: "4.3 TB/day" },
  { metric: "30-day retention", value: "~130 TB" },
  { metric: "1-year (with tiering)", value: "~400 TB" },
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

export const content: ProblemContent = {
  slug: "41-log-aggregation-search",
  title: "Design a Log Aggregation and Search System (like Splunk / ELK)",
  order: 41,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: Ingest 1M+ log lines/sec</li>
          <li><strong>Low Latency Search</strong>: Query results in &lt; 5 seconds for last 24 hours</li>
          <li><strong>Scalability</strong>: Petabytes of logs, thousands of data sources</li>
          <li><strong>Durability</strong>: Ingested logs must not be lost</li>
          <li><strong>Cost Efficient</strong>: Storage costs are the dominant expense — compress and tier aggressively</li>
          <li><strong>High Availability</strong>: 99.99%</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>
            At scale, storage costs and physical input/output throughput dominate the design. 
            Aggressive compression and smart data lifecycle tiering are required.
          </p>
          <ContentTable
            headers={["Metric", "Value"]}
            rows={capacityRows}
          />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <>
          <p>
            The system employs a pull-collect-push architecture: local agents tail log files, enrich and compress events, 
            and stream them to Kafka. Ingestors consume from Kafka, parse raw payloads into structured documents, 
            redact sensitive PII, and route them to tiered storage.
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
        <div className="stack-lg">
          <section>
            <h3>Log Collection Agents</h3>
            <p><strong>Why agents on every host?</strong></p>
            <ul>
              <li>Applications write logs to stdout/files → agent tails and ships asynchronously.</li>
              <li>Decouples logging throughput from application thread latency.</li>
              <li>Agent handles batching, compression, local disk buffering (backpressure), and retry with exponential backoff.</li>
              <li><strong>Agent options</strong>: <strong>Vector</strong> (high performance, written in Rust, minimal CPU/memory footprint), <strong>Filebeat</strong> (lightweight log harvester), or <strong>Fluentd</strong> (extensive plugin ecosystem).</li>
            </ul>
            <p><strong>Log Ingestion Pipeline</strong>:</p>
            <CodeBlock language="text" code={`Application → stdout → Container runtime captures → Agent tails →
  → Parse (JSON/regex) → Enrich (add hostname, service name, env) →
  → Buffer locally (in case Kafka is slow) → Send to Kafka`} />
          </section>

          <section>
            <h3>Log Parsing and Transformation</h3>
            <p>
              To make unstructured text logs searchable and filterable, they must be parsed into key-value documents.
            </p>
            <CodeBlock language="text" code={`Raw log: "2026-03-14T10:00:00.123Z ERROR [user-service] Failed to process payment: timeout after 5000ms"

After parsing:
{
  "timestamp": "2026-03-14T10:00:00.123Z",
  "level": "ERROR",
  "service": "user-service",
  "message": "Failed to process payment: timeout after 5000ms",
  "host": "user-svc-pod-abc",
  "env": "production",
  "cluster": "us-east-1"
}`} />
            <p><strong>Common parsing approaches</strong>:</p>
            <ul>
              <li><strong>JSON logs</strong>: Zero-cost parsing (native structure, no regex overhead).</li>
              <li><strong>Grok patterns</strong>: Regex-based parsing for legacy log files (syslog, web server access logs).</li>
              <li><strong>Multiline handling</strong>: Aggregates multiline application stack traces into a single logical log entry.</li>
            </ul>
          </section>

          <section>
            <h3>Storage Engines: Elasticsearch vs Loki vs ClickHouse</h3>
            <p>
              Choosing the right storage engine dictates storage efficiency, cost, and query execution models.
            </p>
            <ContentTable
              headers={["Feature", "Elasticsearch", "Grafana Loki", "ClickHouse"]}
              rows={storageComparisonRows}
            />
            <p style={{ marginTop: "0.8rem" }}>
              <strong>Recommendation</strong>: 
            </p>
            <ul>
              <li>Use <strong>Loki</strong> for cost-efficient, label-based log aggregation (Kubernetes-native environments).</li>
              <li>Use <strong>Elasticsearch</strong> for intensive, ad-hoc full-text search across unstructured log lines (Splunk alternative).</li>
              <li>Use <strong>ClickHouse</strong> for structured/semi-structured analytical dashboards and SQL-based log queries.</li>
            </ul>
          </section>

          <section>
            <h3>Storage Tiering</h3>
            <p>
              Because log access rates decay exponentially over time, data must be continuously moved to cheaper storage tiers:
            </p>
            <CodeBlock language="text" code={`Hot tier (0-48 hours): Elasticsearch / Loki local storage
  → Full inverted indexing, fastest search queries
  → SSD-backed for high IOPS

Warm tier (2-30 days): S3 with compressed Parquet files
  → Loki/Elasticsearch can query S3 directly via metadata lookup (slower)
  → Cost: ~$0.023/GB/month (vs $0.10/GB on hot SSD storage)

Cold tier (30+ days): S3 Glacier
  → Used primarily for compliance/audit purposes
  → Cost: ~$0.004/GB/month
  → Access latency: minutes to hours`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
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
      title: "Fault Tolerance & Scale Challenges",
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
            <h3>1. Log Volume Spike — Cascading Failure Floods Logs</h3>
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
            <h3>2. Multi-Line Log Parsing — Stack Traces</h3>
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
            <h3>3. Index Management — The Elasticsearch Scale Problem</h3>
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
            <h3>4. Live Tail Scaling — Streaming Matching Logs to Users</h3>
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
      title: "Deep Dive: Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-lg">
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
            <h3>PII Redaction — Preventing Sensitive Data in Logs</h3>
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
            <h3>Structured vs Unstructured Logging — Why JSON Wins</h3>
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
            <h3>Log-Trace-Metric Correlation — The Observability Triangle</h3>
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
            <h3>Cost Optimization — Calculations & Levers</h3>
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
        </div>
      ),
    },
  ],
};
