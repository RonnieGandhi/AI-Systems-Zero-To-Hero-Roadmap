import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total scheduled jobs", value: "100M" },
  { metric: "Jobs executing / minute", value: "100K" },
  { metric: "Jobs executing / sec", value: "~1,700" },
  { metric: "Avg job duration", value: "30 seconds" },
  { metric: "Concurrent running jobs", value: "~50K" },
  { metric: "Job metadata size", value: "1 KB" },
  { metric: "Storage", value: "100M \u00d7 1 KB = 100 GB" },
];

const ftRows = [
  { concern: "Scheduler crash", solution: "Leader election via ZooKeeper. Standby scheduler takes over in < 5 seconds" },
  { concern: "Worker crash mid-execution", solution: "Job lock expires {'\u2192'} job re-dispatched to another worker" },
  { concern: "Missed job (scheduler was down)", solution: "On recovery, scan for jobs with execute_at < NOW() AND status = 'scheduled' {'\u2192'} dispatch immediately" },
  { concern: "Duplicate execution", solution: "Distributed lock + idempotent job handlers + status check before execution" },
  { concern: "Kafka unavailable", solution: "Buffer jobs in local queue + retry. If prolonged {'\u2192'} direct DB polling as fallback" },
  { concern: "Clock skew", solution: "Use NTP; timer buckets have 1-minute granularity {'\u2192'} tolerant of small skew" },
];

export const content: ProblemContent = {
  slug: "28-distributed-job-scheduler",
  category: "infrastructure",
  difficulty: "hard",
  stars: 4,
  title: "Design a Distributed Job Scheduler",
  order: 28,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "\u2726",
      content: (
        <ul>
          <li><strong>Submit jobs</strong>: Users/services submit jobs to be executed at a specific time or on a recurring schedule (cron-like)</li>
          <li><strong>One-time jobs</strong>: Execute once at a specific time (e.g., "send email at 3pm tomorrow")</li>
          <li><strong>Recurring jobs</strong>: Execute on a schedule (e.g., "every 5 minutes", "daily at midnight", cron expressions)</li>
          <li><strong>Job priorities</strong>: Support priority levels (critical, high, normal, low)</li>
          <li><strong>Job dependencies</strong>: Job B runs only after Job A completes (DAG execution)</li>
          <li><strong>Retry on failure</strong>: Configurable retry policy (max retries, backoff strategy)</li>
          <li><strong>Job status</strong>: Track status (pending, scheduled, running, completed, failed, cancelled)</li>
          <li><strong>Job cancellation</strong>: Cancel a pending or scheduled job</li>
          <li><strong>Exactly-once execution</strong>: A job must execute exactly once per scheduled time (no duplicates, no misses)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "\u25C8",
      content: (
        <ul>
          <li><strong>Reliability</strong>: Jobs must never be lost; scheduled jobs must execute even if nodes fail</li>
          <li><strong>Scalability</strong>: Support millions of scheduled jobs, thousands executing concurrently</li>
          <li><strong>Low Latency</strong>: Jobs execute within 1 second of their scheduled time</li>
          <li><strong>High Availability</strong>: 99.99% â€” scheduler failure means jobs don't run</li>
          <li><strong>Fault Tolerant</strong>: Survive node failures, network partitions</li>
          <li><strong>Idempotent Execution</strong>: Same job running twice should produce the same result (or be deduplicated)</li>
          <li><strong>Ordered</strong>: Respect job dependencies and priorities</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "\u229E",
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
      icon: "\u2B21",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "\u21CC",
      content: (
        <div className="stack-md">
          <section>
            <h3>Job Store (CRUD API)</h3>
            <p>Entry point for all job submissions and status queries. On job submission: validate payload, check idempotency, write to PostgreSQL, compute timer bucket, insert into Redis timer bucket. For recurring jobs: also write to recurring_jobs table. On cancellation: update PG status, remove from Redis timer bucket.</p>
          </section>
          <section>
            <h3>Schedule Manager â€” The Core Scheduling Engine</h3>
            <p><strong>Leader Election</strong>: Only ONE schedule manager is active at a time (via ZooKeeper/etcd). Standby instances watch the leader node â€” if leader dies, a standby is promoted within ~5 seconds.</p>
            <p><strong>The Timer Problem</strong>: Three approaches to efficiently trigger millions of jobs:</p>
            <ul>
              <li><strong>Polling Database</strong> (naive): Every second query DB for due jobs â€” expensive, doesn't scale</li>
              <li><strong>Delay Queue (Redis Sorted Set)</strong>: Store upcoming jobs in a Redis Sorted Set with score = execute_at. Timer thread polls every second with ZRANGEBYSCORE. O(log N) insert, O(log N + M) range query. Cons: Redis memory limits</li>
              <li><strong>Time-Bucket Approach</strong> ({'\u2B50'} recommended): Divide time into 1-minute buckets. Each bucket is a sorted set in Redis: <code>timer:bucket:{"{minute_timestamp}"}</code>. Only one bucket active at a time {'\u2192'} predictable load. Easy to shard</li>
              <li><strong>Hierarchical Timing Wheel</strong> (Kafka): Multi-level: seconds {'\u2192'} minutes {'\u2192'} hours {'\u2192'} days. O(1) insert and expiration</li>
            </ul>
          </section>
          <section>
            <h3>Timer Bucket Scanner</h3>
            <p>The core loop runs every 1 second on the leader: scan current and previous bucket for due jobs. Atomic claim via ZREM (only one scanner succeeds). Belt-and-suspenders: also acquire a distributed dispatch lock (SET NX EX). Update durable state in PostgreSQL. Dispatch to appropriate priority Kafka topic. Scanning previous bucket prevents boundary stragglers (a job scheduled at :59.9 that wasn't due when the bucket was first scanned).</p>
          </section>
          <section>
            <h3>Job Dispatcher</h3>
            <p>Receives due jobs and publishes to Kafka with priority-based routing: jobs.critical (dedicated worker pool), jobs.high, jobs.normal, jobs.low. Partition key: job_type or job_id for ordering within a job type.</p>
          </section>
          <section>
            <h3>Worker Pool (Executors)</h3>
            <p>Full lifecycle: Consume from Kafka {'\u2192'} acquire execution lock (SET NX EX) {'\u2192'} idempotency check (SELECT status) {'\u2192'} update status = running {'\u2192'} execute {'\u2192'} on success update status = completed, release lock, trigger callback/recurring/DAG {'\u2192'} on failure retry with exponential backoff + jitter or send to DLQ if retries exhausted.</p>
          </section>
          <section>
            <h3>Recurring Job Scheduler</h3>
            <p>Triggered after a recurring job completes. Parse cron_expression with timezone awareness (handle DST transitions). Compute next_execute_at. Insert new job into PostgreSQL. If within 24 hours {'\u2192'} add to Redis timer bucket (hot path). If {'>'} 24 hours {'\u2192'} stays in PG only (cold path, migrated later). Guard against overlapping executions: if previous instance is still running, skip this occurrence.</p>
          </section>
          <section>
            <h3>DAG Dependency Resolver</h3>
            <p>Manages job dependency graphs using a job_deps table (parent_job_id, child_job_id). On submission with depends_on, insert edges and set a Redis dependency counter. On each parent completion, DECR the counter. When counter reaches 0, dispatch the child. Cycle detection via topological sort at submission time.</p>
          </section>
          <section>
            <h3>Dead Letter Queue (DLQ) Consumer</h3>
            <p>Handles jobs that exhausted all retries. Critical priority {'\u2192'} page on-call engineer immediately. High {'\u2192'} create incident ticket. Normal/low {'\u2192'} log and increment metric. Admin UI for inspect, retry, or discard.</p>
          </section>
          <section>
            <h3>Callback Service</h3>
            <p>Delivers job results asynchronously via POST to callback_url with retry policy (3 attempts, exponential backoff). Callback delivery is best-effort â€” job execution itself is not retried if callback fails.</p>
          </section>
          <section>
            <h3>Hot/Cold Job Migration</h3>
            <p>Hot path (Redis): Jobs executing within the next 24 hours. Cold path (PostgreSQL): Jobs {'>'} 24 hours away. Migration job runs every hour moving tomorrow's jobs from PG to Redis. Benefit: 100M total jobs but only ~2M in Redis at any time = 400 MB vs 20 GB.</p>
          </section>
          <section>
            <h3>Exactly-Once Execution</h3>
            <p>Three layers of protection: (1) Atomic claim via ZREM ensures only one scanner claims a job, (2) Dispatch lock (SET NX) prevents duplicate publishing to Kafka, (3) Execution lock + idempotency check catches any remaining duplicates. Fencing token provides monotonic sequence number per dispatch.</p>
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
            <h3>Submit One-Time Job</h3>
            <CodeBlock language="http" code={"POST /api/v1/jobs\n{\n  \"job_type\": \"send_email\",\n  \"execute_at\": \"2026-03-14T15:00:00Z\",\n  \"priority\": \"normal\",\n  \"payload\": {\n    \"to\": \"user@example.com\",\n    \"template\": \"welcome_email\",\n    \"vars\": {\"name\": \"Alice\"}\n  },\n  \"retry_policy\": {\n    \"max_retries\": 3,\n    \"backoff\": \"exponential\",\n    \"initial_delay_sec\": 60\n  },\n  \"callback_url\": \"https://myservice.com/job-callback\"\n}\nResponse: 201 Created\n{\n  \"job_id\": \"job-uuid\",\n  \"status\": \"scheduled\",\n  \"execute_at\": \"2026-03-14T15:00:00Z\"\n}"} />
          </section>
          <section>
            <h3>Submit Recurring Job</h3>
            <CodeBlock language="http" code={"POST /api/v1/jobs/recurring\n{\n  \"job_type\": \"generate_report\",\n  \"cron_expression\": \"0 0 * * *\",    // daily at midnight\n  \"timezone\": \"America/New_York\",\n  \"payload\": {\"report_type\": \"daily_sales\"},\n  \"priority\": \"high\"\n}"} />
          </section>
          <section>
            <h3>Get Job Status</h3>
            <CodeBlock language="http" code={"GET /api/v1/jobs/{job_id}\nResponse: 200 OK\n{\n  \"job_id\": \"job-uuid\",\n  \"status\": \"completed\",\n  \"execute_at\": \"2026-03-14T15:00:00Z\",\n  \"started_at\": \"2026-03-14T15:00:01Z\",\n  \"completed_at\": \"2026-03-14T15:00:05Z\",\n  \"retries\": 0,\n  \"result\": {\"email_sent\": true}\n}"} />
          </section>
          <section>
            <h3>Cancel Job</h3>
            <CodeBlock language="http" code={"DELETE /api/v1/jobs/{job_id}\nResponse: 200 OK\n{ \"status\": \"cancelled\" }"} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "\u25EB",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL â€” Jobs</h3>
            <CodeBlock language="sql" code={"CREATE TABLE jobs (\n    job_id          UUID PRIMARY KEY,\n    job_type        VARCHAR(64) NOT NULL,\n    status          VARCHAR(20) NOT NULL,    -- scheduled, dispatched, running, completed, failed, cancelled\n    priority        SMALLINT DEFAULT 3,      -- 1=critical, 2=high, 3=normal, 4=low\n    payload         JSONB,\n    execute_at      TIMESTAMP NOT NULL,\n    started_at      TIMESTAMP,\n    completed_at    TIMESTAMP,\n    retry_count     INT DEFAULT 0,\n    max_retries     INT DEFAULT 3,\n    backoff_strategy VARCHAR(20),\n    next_retry_at   TIMESTAMP,\n    result          JSONB,\n    error_message   TEXT,\n    callback_url    TEXT,\n    created_by      VARCHAR(128),\n    created_at      TIMESTAMP,\n    updated_at      TIMESTAMP,\n    INDEX idx_execute (status, execute_at),\n    INDEX idx_type (job_type, status),\n    INDEX idx_creator (created_by, created_at DESC)\n);\n\nCREATE TABLE recurring_jobs (\n    recurring_id    UUID PRIMARY KEY,\n    job_type        VARCHAR(64),\n    cron_expression VARCHAR(64),\n    timezone        VARCHAR(64),\n    payload         JSONB,\n    priority        SMALLINT,\n    is_active       BOOLEAN DEFAULT TRUE,\n    last_executed   TIMESTAMP,\n    next_execute_at TIMESTAMP,\n    created_at      TIMESTAMP\n);"} />
          </section>
          <section>
            <h3>PostgreSQL â€” Job History & Dependencies</h3>
            <CodeBlock language="sql" code={"CREATE TABLE job_history (\n    execution_id    UUID PRIMARY KEY,\n    job_id          UUID,\n    status          VARCHAR(20),\n    worker_id       VARCHAR(128),\n    started_at      TIMESTAMP,\n    completed_at    TIMESTAMP,\n    duration_ms     INT,\n    error           TEXT,\n    attempt_number  INT\n);\n\nCREATE TABLE job_deps (\n    parent_job_id   UUID NOT NULL,\n    child_job_id    UUID NOT NULL,\n    PRIMARY KEY (parent_job_id, child_job_id),\n    INDEX idx_child (child_job_id)\n);"} />
          </section>
          <section>
            <h3>Redis â€” Timer Buckets, Locks & Dependency Counters</h3>
            <CodeBlock language="text" code={"# Time bucket (jobs due in this minute)\nKey:    timer:bucket:{minute_epoch}\nType:   Sorted Set\nMembers: job_id\nScores:  exact_timestamp_seconds\n\n# Job dispatch lock (scanner {'\u2192'} Kafka)\nKey:    job:dispatch:{job_id}\nValue:  1\nTTL:    60 seconds\n\n# Job execution lock (worker holds during execution)\nKey:    job:exec:{job_id}\nValue:  {worker_id}\nTTL:    job_timeout_seconds \u00d7 2\n\n# DAG dependency counter\nKey:    deps:{child_job_id}\nValue:  integer (number of remaining parent jobs)\n\n# Rate limit per job type\nKey:    rate_limit:{job_type}\nValue:  integer (remaining tokens)\nTTL:    auto-refills via Lua script"} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={"Topic: jobs.critical    (priority 1 â€” dedicated workers)\nTopic: jobs.high        (priority 2)\nTopic: jobs.normal      (priority 3)\nTopic: jobs.low         (priority 4)\nTopic: jobs.dead-letter (failed after all retries)"} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "\u26E8",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftRows}
          />
          <section>
            <h3>Specific: Job Failure Handling</h3>
            <p><strong>Retry Strategy</strong>: Immediate/initial_delay {'\u2192'} initial_delay {'\u00d7'} 2 {'\u2192'} initial_delay {'\u00d7'} 4 {'\u2192'} Dead Letter Queue. Backoff types: Fixed (same delay), Exponential (delay {'\u00d7'} 2^attempt), Exponential with jitter (delay {'\u00d7'} 2^attempt + random(0, delay)).</p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "\u25CE",
      content: (
        <div className="stack-md">
          <section>
            <h3>Job Dependencies (DAG Execution)</h3>
            <p>Redis dependency counter tracks remaining parent jobs. On each parent completion, DECR counter. When counter = 0, dispatch child. Cycle detection via topological sort at submission time.</p>
          </section>
          <section>
            <h3>Rate Limiting Job Execution</h3>
            <p>Some jobs shouldn't exceed a certain rate (e.g., API calls to external service). Use token bucket per job_type. Worker checks rate limit before executing; if exceeded, delay and retry.</p>
          </section>
          <section>
            <h3>Comparison with Existing Systems</h3>
            <p>Cron (single machine, simple tasks), Celery (Python task queue), Airflow (DAG scheduler, data pipelines), Quartz (Java scheduler), Temporal (complex workflows), This design (general-purpose, highly available distributed scheduler).</p>
          </section>
          <section>
            <h3>Monitoring & Alerting</h3>
            <ul>
              <li>Job execution success rate (alert if {'<'} 99%)</li>
              <li>Job execution latency (time between scheduled and actual execution)</li>
              <li>Queue depth, worker utilization, DLQ size</li>
              <li><strong>Missed jobs</strong> (scheduled time passed without execution â€” most critical alert)</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "\u21C6",
      content: (
        <div className="stack-md">
          <section>
            <h3>End-to-End Job Execution Flow</h3>
            <p>From submission (validation, PG insert, Redis ZADD) through execution (ZRANGEBYSCORE, ZREM, dispatch lock, Kafka publish, worker consume, execution lock, idempotency check, execute, status update). Total latency: execute_at to job start: ~100-500ms.</p>
          </section>
          <section>
            <h3>Race Conditions in Job Scheduling</h3>
            <p><strong>Race 1: Duplicate Dispatch</strong> â€” Solved by atomic ZREM (only one scheduler succeeds) with additional dispatch lock safety.</p>
            <p><strong>Race 2: Timer Bucket Boundary</strong> â€” A job at :59.9 might be missed. Solution: scanner always checks current AND previous bucket. Scanning both ensures no job is missed.</p>
            <p><strong>Race 3: Worker Crash After Execution But Before Status Update</strong> â€” Worker executes but crashes before UPDATE status = 'completed'. Worker lock expires {'\u2192'} job re-dispatched. Solution: idempotent execution â€” the downstream service deduplicates by idempotency_key.</p>
          </section>
          <section>
            <h3>Scaling Timer Buckets</h3>
            <p>Shard timer buckets by time range across multiple Redis instances (e.g., minutes 0-14, 15-29, 30-44, 45-59). Each shard holds ~25M jobs. Alternative: shard by job_id hash with 16 sub-buckets per minute for parallelizable scanning. Multi-scheduler architecture: N scheduler instances each responsible for a subset of buckets via consistent hashing.</p>
          </section>
          <section>
            <h3>Timer Approaches: Sorted Set vs Timing Wheel vs DB Polling</h3>
            <p>Redis Sorted Set: O(log N) insert, O(log N + M) scan, simple and fast but memory-bound. Hierarchical Timing Wheel: O(1) operations, extremely efficient but complex and must be in-process. Database Polling: simplest, no Redis dependency, but higher latency and index pressure. Recommended hybrid: Redis for next-24-hour hot jobs + PostgreSQL for cold jobs + DB polling as fallback when Redis is down.</p>
          </section>
          <section>
            <h3>At-Most-Once vs At-Least-Once vs Exactly-Once Execution</h3>
            <p>At-Most-Once: simple but silent job loss. At-Least-Once ({'\u2B50'} this design): no job loss but workers MUST be idempotent. Exactly-Once: requires transactional processing (read, execute, commit atomically) â€” complex but ideal for financial operations. Practical exactly-once = at-least-once + idempotent workers.</p>
          </section>
        </div>
      ),
    },
  ],
};
