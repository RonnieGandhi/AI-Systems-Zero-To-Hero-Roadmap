import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Log lines / sec", value: "1M" },
  { metric: "Avg log line size", value: "500 bytes" },
  { metric: "Ingestion throughput", value: "500 MB/s" },
  { metric: "Storage / day (raw)", value: "43 TB" },
  { metric: "With compression (~10Ã—)", value: "4.3 TB/day" },
  { metric: "30-day retention", value: "~130 TB" },
  { metric: "1-year (with tiering)", value: "~400 TB" },
];

const storageComparison = `| Feature | Elasticsearch | Grafana Loki | ClickHouse |
|---|---|---|---|
| Index model | Full-text inverted index on ALL fields | Index only labels (not log content) | Columnar with full-text index |
| Storage cost | High (index = 1.5Ã— raw data) | Low (just compressed chunks) | Medium |
| Query speed | Fast (indexed) | Slower for full-text (grep-like) | Fast for structured queries |
| Best for | Search-heavy, ad-hoc queries | Large volume, label-based filtering | Structured logs, SQL queries |
| Operations | Complex (JVM, cluster management) | Simple | Moderate |`;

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
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <>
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
            <h3>Log Collection Agents</h3>
            <p><strong>Why agents on every host?</strong> Applications write logs to stdout/files → agent tails and ships. Agent handles: batching, compression, backpressure, retry, buffering. Agent options: <strong>Filebeat</strong> (lightweight), <strong>Fluentd</strong> (plugin ecosystem), <strong>Vector</strong> (high performance, Rust).</p>
            <p><strong>Log Pipeline</strong>:</p>
            <CodeBlock language="text" code={`Application → stdout → Container runtime captures → Agent tails →
  → Parse (JSON/regex) → Enrich (add hostname, service name, env) →
  → Buffer locally (in case Kafka is slow) → Send to Kafka`} />
          </section>

          <section>
            <h3>Log Parsing and Transformation</h3>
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
}

Parsing approaches:
  - JSON logs: zero-cost parsing (already structured)
  - Grok patterns: regex-based parsing for unstructured logs
  - Multiline: Java stack traces → combine into single log entry`} />
          </section>

          <section>
            <h3>Storage: Elasticsearch vs Loki vs ClickHouse</h3>
            <CodeBlock language="text" code={storageComparison} />
            <p><strong>Recommendation</strong>: <strong>Loki</strong> for cost-efficient, label-based log aggregation (Kubernetes-native). <strong>Elasticsearch</strong> for full-text search on unstructured logs (Splunk alternative). <strong>ClickHouse</strong> for structured/semi-structured logs with SQL queries.</p>
          </section>

          <section>
            <h3>Storage Tiering</h3>
            <CodeBlock language="text" code={`Hot tier (0-48 hours): Elasticsearch / Loki local storage
  → Full indexing, fastest queries
  → SSD-backed

Warm tier (2-30 days): S3 with compressed Parquet
  → Loki/Elasticsearch can query S3 directly (slower)
  → Cost: ~$0.023/GB/month (vs $0.10/GB on SSD)

Cold tier (30+ days): S3 Glacier
  → Compliance/audit purposes only
  → Cost: ~$0.004/GB/month
  → Access time: minutes to hours`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Search Logs</h3>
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
            <CodeBlock language="json" code={`// Client subscribes:
{"type": "subscribe", "filter": "service=payment-service AND level=ERROR"}

// Server pushes matching logs in real-time:
{"type": "log", "data": {"timestamp": "...", "message": "...", "level": "ERROR"}}`} />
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
            <h3>Elasticsearch Index</h3>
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
            <h3>Index Lifecycle Management (ILM)</h3>
            <CodeBlock language="text" code={`Hot:  0-2 days  → 5 shards, 1 replica, SSD, force merge at rollover
Warm: 2-30 days → shrink to 1 shard, read-only, HDD, compressed
Cold: 30-90 days → freeze index, S3 snapshot
Delete: > 90 days → delete index`} />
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
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={faultToleranceRows}
          />

          <section>
            <h3>1. Log Volume Spike — Cascading Failure</h3>
            <CodeBlock language="text" code={`Normal: 500K log lines/sec
Error loop: Service encounters an error → logs it → retries → logs again
  → 50M log lines/sec from ONE service (100Ã— normal)

Solutions:
  1. Per-service rate limiting at the agent level
  2. Kafka per-service topic or quotas
  3. Circuit breaker in application
  4. Tiered ingestion: ERROR > WARN > INFO/DEBUG`} />
          </section>

          <section>
            <h3>2. Multi-Line Log Parsing — Stack Traces</h3>
            <CodeBlock language="text" code={`Without multiline handling: 6 separate log entries, each incomplete
With multiline handling: 1 log entry with the full stack trace

Implementation:
  Agent rule: "Lines starting with whitespace or 'at' are continuations"
  Pattern: negate: true, match: after, pattern: '^\\s|^Caused by|^at '
  
  Timeout: After 500ms without a continuation line → flush the multiline buffer`} />
          </section>

          <section>
            <h3>3. Index Management — The Elasticsearch Scale Problem</h3>
            <CodeBlock language="text" code={`Daily index rollover: logs-2026.03.14, logs-2026.03.15, etc.

Elasticsearch rule of thumb: max ~1000 shards per node
Solutions:
  1. Data streams (ES 7.9+): Auto-manage rollover, ILM, and deletion
  2. Merge small indices: Use one "logs" data stream with service as a field
  3. Force merge cold indices: Reduce 5 shards → 1 shard after rollover
  4. Shrink replicas: cold indices → 0 replicas`} />
          </section>

          <section>
            <h3>4. Live Tail Scaling — Streaming Matching Logs</h3>
            <CodeBlock language="text" code={`Implementation:
  Option 1: Query Elasticsearch repeatedly (poll every 1 second) — Inefficient
  Option 2: Kafka consumer with server-side filter
    Practical limit: ~50 concurrent live tail sessions
    Beyond that: Use pre-filtered topics or accept polling-based approach`} />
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
            <h3>PII Redaction — Preventing Sensitive Data in Logs</h3>
            <CodeBlock language="text" code={`Solutions (defense in depth):

Layer 1: Code-level prevention (best)
  Use structured logging with allowlisted fields
  Linting rules: fail CI if log statement contains "email", "ssn", "password"

Layer 2: Agent-level redaction
  Vector/Fluentd transforms matching email/SSN/CC regex patterns

Layer 3: Tokenization
  Replace PII with a reversible token stored in a separate vault`} />
          </section>

          <section>
            <h3>Structured vs Unstructured Logging — Why JSON Wins</h3>
            <CodeBlock language="text" code={`Unstructured:
  2026-03-14 10:00:00 ERROR [payment-service] User 12345 payment failed

Structured (JSON):
  {"timestamp":"...","level":"ERROR","service":"payment-service",
   "user_id":"12345","message":"payment failed","duration_ms":5000}

  ✓ Zero parsing overhead   ✓ Typed fields   ✓ No regex maintenance
  ✓ Consistent schema       ✓ trace_id enables correlation`} />
          </section>

          <section>
            <h3>Log-Trace-Metric Correlation — The Observability Triangle</h3>
            <CodeBlock language="text" code={`With correlation:
  Every log line includes trace_id and span_id
  1. Find the error log → extract trace_id
  2. Click trace_id → opens Jaeger with full request trace
  3. See exactly which service/DB call was slow
  4. Click "View metrics" → see the service's error rate dashboard`} />
          </section>

          <section>
            <h3>Cost Optimization</h3>
            <CodeBlock language="text" code={`At 43 TB/day raw:
  Hot tier (Elasticsearch, 2 days):  43 TB Ã— 2 Ã— $0.10 = $8,600
  Warm tier (ES HDD, 28 days):       43 TB Ã— 28 Ã— $0.03 = $36,120
  Cold tier (S3, 335 days):           43 TB Ã— 335 Ã— $0.023 = $331,385
  Total annual: ~$376K (with tiering) vs $1.57M (all in hot)
  Savings: 76% cost reduction from tiering alone`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Indexing Everything vs Indexing Labels Only</h3>
            <CodeBlock language="text" code={`Full indexing (Elasticsearch):
  Every word indexed → instant ad-hoc search
  ✗ Index is 1-2Ã— the size of raw data
  ✗ Index build is CPU-intensive

Label-only indexing (Loki):
  Only metadata labels indexed; content searched via brute-force grep
  ✓ 10Ã— less storage   ✓ 10Ã— higher ingestion throughput
  ✗ Full-text search is slower`} />
          </section>
        </div>
      ),
    },
  ],
};
