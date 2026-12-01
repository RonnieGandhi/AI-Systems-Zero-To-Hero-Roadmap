import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, executionEngineAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Daily Active Users (DAU)", calculation: "Given", value: "1M" },
  { metric: "Peak concurrent users", calculation: "DAU x 10%", value: "100K" },
  { metric: "Submissions / sec (peak)", calculation: "100K x (1 submission / min ÷ 60)", value: "~1,600 submissions/s" },
  { metric: "Problem reads / sec", calculation: "10x submissions", value: "~16,000 reads/s" },
  { metric: "Storage per submission", calculation: "Metadata + S3 pointer", value: "~2 KB" },
  { metric: "Storage per year (subs)", calculation: "1M DAU x 2 subs/day x 365 x 2KB", value: "~1.5 TB/year" },
  { metric: "Concurrent sandbox slots", calculation: "1,600 submissions/s x 2s execution", value: "~3,200 concurrent slots at 1 CPU core/slot" },
];

const submitCodeExample = `POST /api/v1/submissions
Authorization: Bearer <token>
Idempotency-Key: 7f6c8a2d-1
Content-Type: application/json

{
  "problem_id": 123,
  "contest_id": "550e8400-e29b-41d4-a716-446655440000",
  "language": "python3",
  "code": "def twoSum(nums, target):\\n    d = {}\\n    for i, n in enumerate(nums):\\n        if target - n in d:\\n            return [d[target - n], i]\\n        d[n] = i"
}

HTTP/1.1 202 Accepted
Content-Type: application/json

{
  "submission_id": "sub_987654321",
  "status": "QUEUED"
}`;

const sseExample = `GET /api/v1/submissions/sub_987654321/stream HTTP/1.1
Authorization: Bearer <token>
Accept: text/event-stream
Last-Event-ID: 0

HTTP/1.1 200 OK
Content-Type: text/event-stream

: heartbeat

id: 1
data: {"sequence": 1, "status": "COMPILING"}

id: 2
data: {"sequence": 2, "status": "RUNNING", "testcases_passed": 10}

id: 3
data: {"sequence": 3, "status": "RUNNING", "testcases_passed": 30}

id: 4
data: {"sequence": 4, "status": "ACCEPTED", "runtime_ms": 45, "memory_kb": 14200}`;

const sqlSchema = `CREATE TABLE problems (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    difficulty VARCHAR(20) NOT NULL CHECK (difficulty IN ('EASY', 'MEDIUM', 'HARD')),
    current_version INT NOT NULL DEFAULT 1
);

CREATE TABLE problem_versions (
    problem_id INT NOT NULL REFERENCES problems(id),
    version INT NOT NULL,
    statement_s3_key TEXT NOT NULL,
    time_limit_ms INT NOT NULL DEFAULT 2000,
    memory_limit_kb INT NOT NULL DEFAULT 256000,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (problem_id, version)
);

CREATE TABLE test_suites (
    problem_id INT NOT NULL REFERENCES problems(id),
    version INT NOT NULL,
    manifest_sha256 CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (problem_id, version),
    FOREIGN KEY (problem_id, version) REFERENCES problem_versions(problem_id, version)
);

CREATE TABLE submissions (
    id VARCHAR(50) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id),
    contest_id UUID,
    problem_id INT NOT NULL REFERENCES problems(id),
    problem_version INT NOT NULL,
    test_suite_version INT NOT NULL,
    language VARCHAR(20) NOT NULL,
    language_version VARCHAR(50) NOT NULL,
    runtime_image_digest VARCHAR(128) NOT NULL,
    code_s3_url TEXT NOT NULL, -- Raw source is private in S3
    code_sha256 CHAR(64) NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('QUEUED', 'COMPILING', 'RUNNING', 'ACCEPTED', 'WRONG_ANSWER', 'TLE', 'MLE', 'COMPILE_ERROR', 'RUNTIME_ERROR', 'SYSTEM_ERROR', 'CANCELED')),
    result_sequence INT NOT NULL DEFAULT 0,
    runtime_ms INT,
    memory_kb INT,
    idempotency_key VARCHAR(128) NOT NULL,
    request_sha256 CHAR(64) NOT NULL, -- Hash of the normalized request for idempotency conflict detection
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    UNIQUE (user_id, idempotency_key),
    FOREIGN KEY (problem_id, problem_version) REFERENCES problem_versions(problem_id, version),
    FOREIGN KEY (problem_id, test_suite_version) REFERENCES test_suites(problem_id, version)
);

CREATE INDEX idx_submissions_user_created ON submissions(user_id, created_at DESC);
CREATE INDEX idx_submissions_problem_created ON submissions(problem_id, created_at DESC);
CREATE INDEX idx_submissions_contest_created ON submissions(contest_id, created_at DESC);

CREATE TABLE submission_dispatch_outbox (
    id UUID PRIMARY KEY,
    submission_id VARCHAR(50) NOT NULL UNIQUE REFERENCES submissions(id),
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    published_at TIMESTAMPTZ
);

CREATE INDEX idx_submission_dispatch_pending
    ON submission_dispatch_outbox(created_at)
    WHERE published_at IS NULL;

CREATE TABLE test_cases (
    problem_id INT NOT NULL,
    suite_version INT NOT NULL,
    test_case_id INT NOT NULL,
    input_s3_key TEXT NOT NULL, -- Hidden test data stays private
    output_s3_key TEXT NOT NULL, -- Expected output stays outside the untrusted process
    is_hidden BOOLEAN NOT NULL,
    PRIMARY KEY (problem_id, suite_version, test_case_id),
    FOREIGN KEY (problem_id, suite_version) REFERENCES test_suites(problem_id, version)
);`;

const submissionApiTypes = `export type SubmissionStatus =
  | "QUEUED"
  | "COMPILING"
  | "RUNNING"
  | "ACCEPTED"
  | "WRONG_ANSWER"
  | "TLE"
  | "MLE"
  | "COMPILE_ERROR"
  | "RUNTIME_ERROR"
  | "SYSTEM_ERROR"
  | "CANCELED";

export type ProblemId = number;
export type ContestId = string;
export type LanguageId = string;

export interface SubmitSubmissionRequest {
  problemId: ProblemId;
  contestId?: ContestId;
  language: LanguageId;
  code: string;
  idempotencyKey: string;
}

export interface SubmitSubmissionResponse {
  submissionId: string;
  status: SubmissionStatus;
}

export interface SubmissionStatusEvent {
  eventId: string;
  submissionId: string;
  sequence: number;
  status: SubmissionStatus;
  testcasesPassed?: number;
  runtimeMs?: number;
  memoryKb?: number;
  message?: string;
}`;

const resultEventExample = `{
  "event_id": "result-evt-21",
  "submission_id": "sub_987654321",
  "sequence": 4,
  "status": "ACCEPTED",
  "runtime_ms": 45,
  "memory_kb": 14200
}`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "104-online-judge-leetcode",
  quickCard: {
    kind: "hld",
    archetype: "Malicious code arrives in contest bursts, so the API only accepts and queues while an isolated sandbox fleet executes and pushes results back over SSE.",
    decisions: [
      { choice: "202 Accepted with a transactional outbox into Kafka", why: "The submission and outbox rows commit together, so a Kafka outage cannot drop an accepted submission." },
      { choice: "Firecracker MicroVMs or gVisor over plain Docker", why: "Docker shares the host kernel, so a kernel zero day can escape. MicroVMs start in about 120ms versus 50ms." },
      { choice: "cgroups v2, namespaces, seccomp and a supervisor timer", why: "PID, memory and CPU limits stop fork bombs, SIGKILL ends infinite loops, and capped stdout stops log floods." },
      { choice: "One sandbox per submission running every test case", why: "Booting a sandbox per test case, up to 150, would make contest latency unacceptable." },
      { choice: "SSE with a sequence number on each status event", why: "Push avoids 200K polling reads per second, and only a newer sequence is applied so stale events never overwrite a result." },
    ],
    numbers: [
      { label: "peak submissions per second", value: "~1,600 submissions/s" },
      { label: "concurrent sandbox slots at 2s runtime", value: "~3,200 concurrent slots" },
      { label: "problem reads per second", value: "~16,000 reads/s" },
      { label: "execution queue time SLO", value: "99% < 5 seconds" },
    ],
    failures: [
      { what: "Kafka queue backs up during a major contest", fix: "Autoscale workers on queue depth, show a queue ETA, prioritize contest submissions and apply admission control." },
      { what: "Worker dies before committing its Kafka offset", fix: "The job is redelivered and may run twice, so results are keyed by `submission_id` and written idempotently." },
      { what: "Redis goes down and status polling hits PostgreSQL", fix: "Allow only a tightly rate limited database fallback, one poll every 2 seconds per submission, and keep SSE push running." },
    ],
    followUps: [
      "How do you tell a malicious infinite loop from a legitimately slow algorithm?",
      "How would you build the live contest leaderboard and rebuild it after a cache loss?",
      "A user reuses an idempotency key with different code. What happens?",
    ],
  },
  stars: 4,
  category: "web-services",
  difficulty: "hard",
  companies: ["LeetCode", "HackerRank", "Google", "Meta"],
  seniorDepth: {
    "slug": "104-online-judge-leetcode",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Untrusted code routes to Kafka queue, executes in Firecracker sandbox, and streams SSE results. Never execute synchronously on API thread.",
      "arch50": "Focus on the isolation layer and secure execution environment. How are system calls restricted?",
      "arch75": "Staff angles: How do you handle malicious infinite loops vs legitimate slow algorithms? Discuss MicroVMs vs Containers for multi-tenancy."
    },
    "preamble": {
      "prompt": "Design an Online Judge (LeetCode) for 1M DAU with ~1,600 submissions/sec peak during contests, ~16K problem reads/sec, and strict sandbox isolation for 20+ programming languages.",
      "clarifyingQuestions": [
        {
          "question": "What is the peak load?",
          "why": "Contests drive massive traffic spikes in short windows. For example, 50k submissions in 5 minutes is about 167 submissions/sec, while this design reserves capacity for a 1,600 submissions/sec contest peak."
        },
        {
          "question": "What programming languages must we support?",
          "why": "Different languages need different compilation and sandboxing strategies (e.g., JVM vs C++)."
        },
        {
          "question": "Is this for real time interviews or asynchronous contests?",
          "why": "Interactive interviews may require sub-second feedback, whereas contests can tolerate queued evaluation as long as the execution queue stays within its SLO."
        }
      ],
      "inScope": [
        "Code submission and queuing workflow",
        "Secure code execution environment (Sandboxing)",
        "Result aggregation and ranking",
        "Handling massive traffic spikes during contests"
      ],
      "outOfScope": [
        "Discussion forums and comments",
        "Payment processing for premium users",
        "IDE UI implementation"
      ],
      "assumptions": [
        "Submissions are usually small (< 100KB), with source bytes stored in private S3 rather than Kafka",
        "We must assume all submitted code is highly malicious",
        "Execution time is strictly bounded (e.g., 2 seconds)",
        "Program stdout and stderr are bounded so log floods cannot exhaust worker or result-pipeline resources",
        "Every submission binds to an immutable problem version and test suite version so evaluation remains reproducible",
        "Language runtimes and compiler toolchains are pinned to known versions for deterministic judging"
      ]
    },
    "probes": [
      {
        "question": "How do you securely execute user-submitted code?",
        "answer": "We cannot trust the code. We use strict sandboxing. In Linux, this means combining cgroups v2 for CPU, memory, PID, and I/O limits, namespaces for process, mount, and network isolation, and seccomp-bpf for a narrowly scoped syscall allowlist. The sandbox has no host mounts, no cloud credentials, no access to the instance metadata service, and no network egress. For a stronger trust boundary, Firecracker provides hardware virtualized MicroVM isolation, while gVisor uses a user space kernel to reduce the host kernel attack surface. Neither should be treated as an absolute guarantee, so the platform also minimizes kernel capabilities, keeps the host patched, and monitors escape indicators.",
        "level": "senior"
      },
      {
        "question": "During a contest, millions of users hit 'Submit' within a 5-minute window. How does your system survive?",
        "answer": "Decouple ingestion from execution. API servers validate the request, persist the submission metadata and immutable problem and test suite versions, and enqueue only the execution metadata and S3 code pointer into Kafka. Autoscaling worker nodes consume the queue. Workers commit Kafka offsets only after the submission result is durably recorded or the result write is otherwise made idempotently recoverable. Redis caches the latest status for reconnects, while Server-Sent Events push incremental updates so clients do not create polling storms. Rate limits and fair queueing prevent one participant from monopolizing the contest fleet.",
        "level": "staff"
      },
      {
        "question": "A malicious user writes code that attempts a fork bomb or allocates infinite memory. How does your system handle this?",
        "answer": "The orchestrator defines limits before launching the sandbox. `cgroups v2` enforce CPU, memory, PID, file descriptor, and I/O limits. A PID limit prevents fork bombs from creating unbounded processes, while seccomp and namespace policy restrict process and kernel capabilities. The runner applies a language-specific syscall profile after its trusted launcher has started so required runtime initialization is still possible. The supervisor also enforces bounded stdout and stderr so a program cannot generate unbounded logs and exhaust the worker or result pipeline. A supervisor uses a monotonic wall-clock timer and sends SIGKILL when the problem time limit is exceeded. Compiler failure is mapped to `COMPILE_ERROR`. Memory-limit termination is mapped to `MLE`, timeout to `TLE`, and other abnormal exits are mapped to the appropriate runtime or system error.",
        "level": "staff"
      },
      {
        "question": "How do you prevent status-polling from melting Redis/PostgreSQL during contests?",
        "answer": "Push over poll. The client opens an SSE stream after submission. The Result Aggregator consumes result events and forwards status updates to the API connection holding that stream. Redis caches the latest status for reconnects. If Redis fails, rate-limit database fallback to 1 poll every 2 seconds per submission. At 100K concurrent users polling every 500ms, the system would generate 200K reads/sec, which is unacceptable without push delivery.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as submission rate grows 10x?",
        "answer": "Sandbox fleet capacity is the first bottleneck: 1,600 submissions/sec x 2s execution requires about 3,200 concurrent isolated environments. Fix with prewarmed sandbox pools, a baseline on demand fleet plus spot capacity for bursts, contest mode queueing with visible ETA, and graceful handling of spot interruptions. Alert on Kafka consumer lag > 30s or sandbox startup p99 > 200ms.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: MVP (Basic Executor)",
        "description": "A single API server parsing submissions and running them locally inside isolated Docker containers.",
        "components": [
          "Docker containers",
          "PostgreSQL database",
          "Polling for results"
        ],
        "trigger": "Execution blocks the API server, and the shared container kernel creates an unsafe isolation boundary."
      },
      {
        "phase": "Phase 2: Queuing & Sandboxing",
        "description": "Introduce asynchronous processing, durable submission dispatch through a transactional outbox, and robust security boundaries.",
        "components": [
          "Message Queue (Kafka)",
          "Worker pool",
          "Firecracker MicroVMs / gVisor",
          "Redis for status caching"
        ],
        "trigger": "Contest spikes overwhelm the system, and users need timely feedback."
      },
      {
        "phase": "Phase 3: Scale & Global Contests",
        "description": "Multi-region execution to reduce latency and handle millions of users.",
        "components": [
          "SSE result streaming with WebSocket as an optional bidirectional transport",
          "CDN for static assets and problem descriptions",
          "Sharded database for contest leaderboards"
        ],
        "trigger": "A global user base increases regional latency, while leaderboards take too long to compute centrally."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Submission Ingestion Latency",
          "target": "99.9% < 200ms",
          "rationale": "Users must quickly know that the submission was durably accepted into the execution pipeline. This SLO covers ingestion and queue admission, not final execution completion."
        },
        {
          "metric": "Execution Queue Time",
          "target": "99% < 5 seconds",
          "rationale": "This measures time waiting for an available sandbox before execution begins. Delays in execution ruin the contest experience."
        },
        {
          "metric": "Sandbox Isolation Breach",
          "target": "0 incidents",
          "rationale": "A single host-compromise destroys trust in the platform."
        }
      ],
      "incidents": [
        {
          "scenario": "Kafka queue backs up during a major contest",
          "detection": "Consumer lag metrics spike, and P99 execution time exceeds 30 seconds.",
          "mitigation": "Auto-scale worker nodes based on queue depth and execution capacity. If cloud limits are reached, surface queue ETA to users, prioritize contest submissions, and apply admission or rate controls rather than allowing unbounded queue growth."
        },
        {
          "scenario": "A zero-day Linux kernel exploit is discovered",
          "detection": "Security bulletins or anomaly detection report unusual syscall behavior.",
          "mitigation": "Isolate workloads behind Firecracker MicroVMs or gVisor, reduce the host kernel attack surface, disable unnecessary device access, and roll patched worker images through a quarantined fleet. Treat these layers as blast-radius reduction rather than absolute immunity from host kernel vulnerabilities."
        },
        {
          "scenario": "Redis goes down, causing polling failures",
          "detection": "Elevated 5xx errors on the submission status endpoint.",
          "mitigation": "Serve the latest durable status from PostgreSQL only through a tightly rate-limited fallback path, while preserving push delivery where possible and preventing a Redis outage from creating a database thundering herd."
        }
      ],
      "costDrivers": [
        "Compute instances for the worker pool (code execution is CPU intensive)",
        "Bandwidth costs for fetching large test cases from private S3 or worker-local caches",
        "Database IOPS for rapidly updating submission statuses"
      ],
      "multiRegion": "Code execution can be localized, so route a submission to the nearest healthy regional worker pool. Keep user profiles, problem versions, and submission metadata durable in a primary data region with asynchronous replication for disaster recovery. For global contests, assign one authoritative leaderboard region or partition owner and replicate read views to other regions rather than allowing conflicting active-active score writes."
    }
  },
  title: "Design an Online Judge System (LeetCode)",
  order: 104,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which programming languages must be supported and whether real time contest spikes or steady practice mode traffic dominates. Confirm whether result streaming via SSE is required before designing the sandbox fleet.</p>
          <ul>
            <li><strong>View Problems</strong>: Users can browse and view coding problems, including descriptions, constraints, and public test cases.</li>
            <li><strong>Code Submission</strong>: Users can write and submit code in multiple programming languages (e.g., Python, Java, C++).</li>
            <li><strong>Code Execution</strong>: The system compiles when required and evaluates submitted code against hidden test cases.</li>
            <li><strong>Results Reporting</strong>: Return execution results such as Accepted, Wrong Answer, Time Limit Exceeded (TLE), Memory Limit Exceeded (MLE), Runtime Error, and System Error.</li>
            <li><strong>Leaderboard</strong>: Rank users based on problems solved and competition ratings, with contest identity preserved on each submission.</li>
            <li><strong>Reproducible Evaluation</strong>: Bind every queued submission to immutable problem, test suite, and language runtime versions, and reject idempotency key reuse with a different normalized request.</li>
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
          <p>Your interviewer will stress test sandbox isolation because every submission is malicious until proven otherwise. They will also test whether the system survives 100x contest spikes without polling storms overwhelming Redis. Lead with Firecracker or gVisor, push delivery, and then leaderboard scaling.</p>
          <ul>
            <li><strong>High Availability</strong>: The platform must be highly available for browsing and submissions.</li>
            <li><strong>Scalability</strong>: Must handle sudden spikes during contests (e.g., 100x normal load).</li>
            <li><strong>Security & Isolation</strong>: User-submitted code must be executed in a strictly isolated environment to prevent malicious actions (e.g., infinite loops, network access, file system tampering).</li>
            <li><strong>Low Latency Execution</strong>: Sandbox startup overhead should be minimal. The normal execution target after a worker begins the submission is &lt; 2-3 seconds, while queued contest work remains bounded by the separate queue SLO.</li>
            <li><strong>Fairness</strong>: Resource allocation for CPU, RAM, process count, disk, and runtime must be strictly enforced so executions have bounded and comparable resource budgets. Exact wall clock time can still vary with shared host scheduling, so the judge enforces explicit resource limits rather than assuming perfect physical determinism.</li>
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
          <p>Size the sandbox fleet for peak contest load rather than average. A peak rate of 1,600 submissions/sec with a 2-second runtime requires approximately 3,200 concurrent isolated environments. Kafka absorbs bursts while workers autoscale on consumer lag and available execution capacity.</p>
          <CapacityTable rows={capacityRows} />
          <h4>Compute Constraints</h4>
          <p>
            If a peak submission spike during a contest reaches 1,600 submissions/sec, and each submission takes ~2 seconds to compile and run against 50 test cases,
            we need <code>1600 x 2 = 3200</code> concurrent sandbox environments available. This requires a horizontally scalable fleet of execution workers.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            An online judge splits cleanly into a read-heavy web tier for problem browsing and leaderboards and a
            isolated execution pipeline for writes for untrusted code. The API never runs user submissions synchronously.
            It validates the request, binds the submission to immutable problem and test suite versions plus a pinned runtime
            image digest, stores source code privately in S3, commits the submission record and a dispatch outbox row in one
            PostgreSQL transaction, and returns a 202 Accepted response. A relay publishes the durable execution metadata
            from the outbox to Kafka, while a horizontally scaled sandbox fleet compiles, executes, and streams results back via SSE.
          </p>
          <p>
            Contest spikes can push submission rate 100x above steady state, so Kafka absorbs bursts while autoscaling
            workers drain the queue. S3 holds raw source code and massive hidden test-case files. Kafka carries only
            execution metadata, submission identifiers, immutable test suite versions, and S3 pointers rather than
            multi megabyte payloads.
          </p>
          <p>
            The read path is independently scaled for the ~16K problem reads per second. A CDN serves cacheable problem
            statements and static assets, Redis can cache hot problem metadata, and PostgreSQL read replicas or a dedicated
            read pool serve cache misses. Hidden test data never enters this client-facing path.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Lead with the trust boundary: all user code is malicious. Never run submissions synchronously on the API thread, because a single infinite loop would take down the entire web tier. Mention decoupling via Kafka before interviewers probe contest spikes.</p>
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
          <p>
            The execution path is the security boundary. Every submission is treated as malicious until proven
            otherwise. Workers pull from Kafka, provision an isolated sandbox, run all test cases in a single sandbox
            session, and push incremental status to clients through SSE rather than creating polling storms.
          </p>
          <section>
            <h3>1. Submission Queue & Dispatcher (Kafka & Worker Fleet)</h3>
            <p>The API must never block on code execution. Kafka absorbs contest bursts while a horizontally scaled worker fleet drains the queue at its own pace. See <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>.</p>
            <p>
              Synchronous execution is impossible at scale because a slow Python script could occupy an API thread for 10 seconds. The API Gateway therefore commits the submission and a dispatch outbox record transactionally, then a relay publishes execution metadata to a <strong>Kafka Topic</strong> keyed by <code>submission_id</code> for even distribution. The full source code stays in private S3 storage. A separate per-user rate limiter and fair scheduling policy prevent one participant from monopolizing execution capacity.
            </p>
            <ul>
              <li><strong>Why Kafka?</strong> It provides extreme throughput and durability. If the execution fleet crashes during a contest, Kafka retains the submissions until workers recover.</li>
              <li><strong>Dispatcher/Consumer Group</strong>: A pool of Go/Rust worker nodes listens to the Kafka topic. Each worker pulls a batch of code submissions, provisions a sandbox, and streams the standard output and execution metrics back to a Result Aggregator.</li>
              <li><strong>Backpressure</strong>: If Kafka lag grows during a coding contest, an Auto-Scaler provisions additional execution capacity. Keep a baseline of on demand workers for predictable capacity and use EC2 Spot Instances for burst capacity. Handle spot interruption signals by draining workers and allowing uncommitted Kafka work to be retried.</li>
            </ul>
          </section>

          <section>
            <h3>2. Execution Engine & Secure Sandboxing</h3>
            <p>Secure sandboxing is the core security challenge, where cgroups, seccomp, and MicroVM isolation separate a production judge from a simple Docker demo.</p>
            <AsciiDiagram diagram={executionEngineAscii} />
            <p>
              Executing untrusted code is the most critical vulnerability vector. A user could write code to mine crypto, read host environment variables, or launch a DDoS attack.
            </p>
            <ul>
              <li><strong>Container Isolation (Docker/containerd)</strong>: Each submission runs in an ephemeral container. The filesystem is entirely read-only except for a tiny <code>/tmp</code> scratch space.</li>
              <li><strong>Resource Quotas (cgroups v2)</strong>: We strictly enforce CPU (e.g., 1 core max), memory (e.g., 256MB max), PID count, file descriptors, and I/O. The trusted supervisor also enforces output byte limits because cgroups alone do not provide a semantic stdout or stderr quota. If memory exceeds the configured cgroup limit, the process is terminated and the supervisor maps the outcome to <code>MLE (Memory Limit Exceeded)</code>.</li>
              <li><strong>System Call Filtering (seccomp/AppArmor)</strong>: Drop unnecessary Linux capabilities and apply language specific syscall profiles. Network access is disabled through namespace policy and network isolation. Process creation is bounded with PID limits and restricted with seccomp rather than relying on a blanket <code>fork()</code> or <code>execve()</code> denial that could break the trusted runtime launcher.</li>
              <li><strong>MicroVMs and hardened sandboxes</strong>: Standard Docker shares the host kernel. Firecracker provides hardware virtualized MicroVM isolation, while gVisor interposes a user space kernel to reduce the host kernel attack surface. A representative startup target can be &lt;125ms after prewarming, but actual startup depends on image size, host load, and the fleet configuration.</li>
            </ul>
          </section>

          <section>
            <h3>3. Test Case Execution Strategy</h3>
            <p>Boot one sandbox per submission and batch all test cases inside it, because 150 sandbox boots per submission would make contest latency unacceptable.</p>
            <p>
              The capacity baseline assumes about 50 test cases per submission, while a representative problem may have as many as 150 hidden test cases. Booting 150 isolated containers per submission would be disastrously slow.
            </p>
            <ul>
              <li><strong>In-Memory Injection</strong>: We boot <em>one</em> sandbox per submission. Inside it, a trusted runner uses an immutable language toolchain image to compile the pinned source and then invokes the resulting program or function without exposing host credentials, host mounts, or writable toolchain paths.</li>
              <li><strong>Batch Execution</strong>: The runner script loads the submission's pinned language runtime and iterates through all 150 test cases, capturing output, CPU time, wall time, memory usage, and exit status for each. If a test case fails, the runner immediately halts and reports <code>Wrong Answer</code> or <code>Runtime Error</code>. The test suite version is pinned to the submission so an in-place problem update cannot change an already queued result.</li>
              <li><strong>Test Data Storage</strong>: Huge test cases, such as arrays with 100,000 elements, are not sent over Kafka. They are fetched from private S3 storage or a bounded read through cache available only to trusted workers. Hidden inputs are exposed to the submitted program only as the test data it must process. Expected outputs remain in the trusted runner or comparison service and are never exposed to the submitted program or client. The runner compares captured program output against the expected output after the untrusted process exits.</li>
            </ul>
          </section>

          <section>
            <h3>4. Result Aggregation & Real-time Delivery</h3>
            <p>Polling at contest scale exhausts Redis and PostgreSQL, making Server-Sent Events push delivery from the result aggregator essential to avoid 200,000 reads per second.</p>
            <p>
              The execution worker publishes incremental and final result events to a Kafka <code>results</code> topic keyed by <code>submission_id</code>. Each event carries a monotonically increasing status sequence, and the Result Aggregator applies only a newer sequence than the last persisted value in PostgreSQL. It performs the durable state update before acknowledging the result event. Redis caches the latest accepted status with a short TTL for reconnects, so a delayed or duplicated status event cannot overwrite a newer terminal result.
            </p>
            <CodeBlock language="json" code={resultEventExample} />
            <ul>
              <li><strong>Client Delivery (SSE / WebSockets / Polling)</strong>: The user UI needs the result quickly. Instead of forcing the UI to poll the database heavily, the API uses Server-Sent Events (SSE) as the preferred one-way transport. When a result or incremental status event is available, a routing layer forwards it to the API server holding the user's open SSE connection. WebSockets remain an option when the product also needs bidirectional events.</li>
            </ul>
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
            <h3>Submit Code</h3>
            <p>Submit returns 202 immediately, and the client opens an SSE stream for incremental status. The submission API carries an idempotency key. The server stores a hash of the normalized request with that key, so a retry returns the original submission while reusing the same key with different code, language, problem, or contest context is rejected as an idempotency conflict.</p>
            <CodeBlock language="typescript" code={submissionApiTypes} />
            <CodeBlock language="http" code={submitCodeExample} />
          </section>
          <section>
            <h3>Stream Submission Status (SSE)</h3>
            <CodeBlock language="http" code={sseExample} />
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
          <p>We use a relational database (<Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">PostgreSQL</Link>) for problem metadata, immutable problem and test suite versions, users, contest context, submission state, and durable execution results. Raw source code and hidden test data remain in private S3 object storage.</p>
          <CodeBlock language="sql" code={sqlSchema} />
          <p>
            <em>Note on Code and Test Storage:</em> The actual submitted source and massive hidden test cases, which can contain gigabytes of integers, are offloaded to <strong>AWS S3</strong>. Buckets remain private, encryption is enabled, and trusted workers access objects through scoped IAM permissions or short-lived signed access. PostgreSQL stores only object references and metadata, keeping transactional tables small and index efficient.
          </p>
          <p>
            For submission ingestion, the platform verifies the source object and its SHA-256 hash before publishing the execution job. The database stores the object reference, code hash, request hash, exact version bindings, and idempotency key before the job becomes visible to workers. The stored content hash makes retries and integrity checks deterministic. Failed submissions can leave temporary S3 objects, so a lifecycle policy and asynchronous garbage collector remove unreferenced uploads without touching objects still referenced by durable submission records.
          </p>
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
            headers={["Scenario", "Handling Strategy"]}
            rows={[
              { scenario: "Submission DB commit succeeds but Kafka is unavailable", handling: "The transactional outbox row remains unpublished. A relay retries until Kafka accepts the job, so a broker outage cannot silently drop an accepted submission." },
              { scenario: "Contest Spikes (100x traffic)", handling: "Auto-scale the Execution Worker fleet based on the Kafka topic lag. Use prewarmed container pools to avoid startup latency." },
              { scenario: "Infinite Loops (TLE)", handling: "The container runtime monitors CPU time using cgroups. A supervisor process kills the container if execution exceeds the problem's time limit." },
              { scenario: "Unbounded Program Output", handling: "Cap stdout and stderr bytes inside the sandbox. Truncate diagnostic output for the user and terminate the process if it exceeds the configured output budget so log flooding cannot exhaust worker memory, network, or the result pipeline." },
              { scenario: "Worker Node Crash", handling: "If a worker dies before committing the Kafka offset, the submission is redelivered and may execute again. Results are keyed by submission_id and written idempotently so duplicate execution cannot create duplicate durable results." },
              { scenario: "Malicious Code Escape", handling: "Network access is disabled inside the sandbox. seccomp blocks dangerous syscalls. Firecracker microVMs provide a hardware-level isolation barrier." },
            ]}
          />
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
            <h3>Contest Fairness, Versions, and Leaderboards</h3>
            <p>Correct judging depends on more than sandbox isolation. Every submission captures the exact immutable problem version, test suite version, and language runtime image digest used for evaluation. A contest leaderboard can maintain live ranks in a Redis Sorted Set keyed by contest ID, while accepted submission results remain authoritative in PostgreSQL and durable score updates are persisted asynchronously so a cache failure does not lose the contest result. The leaderboard projection can be rebuilt from durable submission results after a cache loss. Fair scheduling uses per-user rate limits and queue isolation so one participant cannot consume the entire execution fleet.</p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Prioritize the trust boundary and execution pipeline. Add staff depth only when the interview requires it.</p>
                <ul className="minute-cut-list">
                  <li>Trust boundary and sandbox isolation for malicious user code (5 min)</li>
                  <li>Decouple ingestion from execution with Kafka and explain worker backpressure (6 min)</li>
                  <li>Capacity math: 1,600 submissions/sec x 2s = ~3,200 concurrent sandbox slots (5 min)</li>
                  <li>One sandbox per submission with batched test cases and pinned runtime versions (5 min)</li>
                  <li>Deliver incremental results through SSE and explain the polling failure mode (4 min)</li>
                </ul>
              </li>
              <li>Lead with the trust boundary. Treat all user code as malicious and enforce sandbox isolation with Firecracker or gVisor, seccomp, namespaces, resource limits, and disabled networking.</li>
              <li>Decouple ingestion from execution. The API validates and enqueues metadata, while workers drain Kafka. Never block HTTP threads on compilation or execution.</li>
              <li>Capacity math: peak submissions/sec x average execution seconds gives the required concurrent sandbox capacity, which is ~3,200 at 1,600 submissions/sec x 2 seconds.</li>
              <li>Use one sandbox per submission and batch all test cases inside it to avoid 150 sandbox boots per submission.</li>
              <li>Deliver results through SSE or WebSocket push. Polling at contest scale can exhaust Redis and the database. For leaderboard ranking patterns, see the <Link prefetch={false} href="/system-design/problems/95-leaderboard-system" className="content-internal-link">Leaderboard System</Link>.</li>
              <li>Store source code and large test cases in S3. PostgreSQL holds transactional metadata, version bindings, and durable submission status.</li>
              <li>Common pitfall: running user code synchronously on the API server, where one infinite loop can consume an HTTP worker and degrade the entire web tier.</li>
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
            <h3>1. Container Isolation vs. MicroVMs</h3>
            <p>
              Standard Docker containers share the host kernel. A kernel vulnerability (like a zero-day in eBPF) could allow a user to break out of the sandbox and compromise the worker node.
              MicroVMs (like AWS Firecracker) provide hardware virtualized isolation, which is much safer, but have slightly higher startup times (~120ms vs ~50ms).
              Modern OJ systems trade the slight overhead of MicroVMs for the absolute security they provide against kernel exploits.
            </p>
          </section>

          <section>
            <h3>2. Real-time Delivery: SSE vs. WebSockets vs. Polling</h3>
            <p>
              For returning execution results, we need real time UI updates.
            </p>
            <ul>
              <li><strong>Polling</strong>: Simplest to implement, entirely stateless. But polling every 500ms creates massive read intensive load on the DB/Redis layer.</li>
              <li><strong>WebSockets</strong>: Full duplex, low latency. But stateful, requiring sticky sessions or complex Pub/Sub routing, overkill for a unidirectional status update.</li>
              <li><strong>Server-Sent Events (SSE)</strong>: The perfect middle ground. Unidirectional (Server to Client), runs over standard HTTP, natively supported by browsers, and much easier to scale than WebSockets.</li>
            </ul>
          </section>

          <section>
            <h3>3. Code Storage: DB vs. Object Storage</h3>
            <p>
              Storing submitted code strings directly in PostgreSQL is convenient but degrades DB performance as the table grows to Terabytes of text.
              A better architecture offloads the actual code string to <strong>AWS S3</strong> (or a similar object store) and only stores the S3 URI path in PostgreSQL. This keeps the relational database lean and index efficient, trading slight read latency for massive scalability.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
