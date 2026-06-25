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



const kafkaEventDesign = `Topic: log_aggregation_search-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "log_aggregation_search-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: log_aggregation_search-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Log Aggregation and Search System (like Splunk / ELK): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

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
  "preamble": {
    "prompt": "Design Log Aggregation and Search System (like Splunk / ELK).",
    "clarifyingQuestions": [
      {
        "question": "Query QPS vs document corpus size vs index freshness SLA?",
        "why": "Separates retrieval path from indexing pipeline design."
      },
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
      "Index staleness of minutes is acceptable unless real-time is stated",
      "Clarify query QPS vs index update rate early",
      "Managed search/stream stack (Elasticsearch, Kafka) is fine to propose"
    ]
  },
  "probes": [
    {
      "question": "How would you design Agent → collector → indexer pipeline?",
      "answer": "Agent → collector → indexer pipeline: When designing agent → collector → indexer pipeline in log aggregation search, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare agent → collector → indexer pipeline to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design structured logging?",
      "answer": "structured logging: agent → collector → Elasticsearch/Loki. JSON logs with trace_id. ILM rotate indices; hot-warm-cold tiers.",
      "level": "senior"
    },
    {
      "question": "How would you design index rotation & retention?",
      "answer": "index rotation & retention: agent → collector → Elasticsearch/Loki. JSON logs with trace_id. ILM rotate indices; hot-warm-cold tiers.",
      "level": "senior"
    },
    {
      "question": "How would you design full-text search at scale?",
      "answer": "full-text search at scale: When designing full-text search at scale in log aggregation search, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare full-text search at scale to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design hot-warm-cold tiering?",
      "answer": "hot-warm-cold tiering: When designing hot-warm-cold tiering in log aggregation search, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare hot-warm-cold tiering to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Consumer lag and state backend size — partition skew leaves hot keys processing 10× events while others idle. Checkpoint duration exceeds interval, so recovery never catches up. Fix: rebalance partitions, increase parallelism on hot operators, tune RocksDB compaction, and alert on lag p99 before SLO breach.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core log aggregation search flows. Optimize for shipping speed and correctness over scale.",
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
          <li><strong>Cost Efficient</strong>: Storage costs are the dominant expense: compress and tier aggressively</li>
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
          <CapacityTable rows={capacityRows} />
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
        <div className="stack-md">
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
