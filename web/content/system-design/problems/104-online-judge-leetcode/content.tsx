import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, executionEngineAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Daily Active Users (DAU)", calculation: "Given", value: "1M" },
  { metric: "Peak concurrent users", calculation: "DAU × 10%", value: "100K" },
  { metric: "Submissions / sec (peak)", calculation: "100K × (1 sub / min)", value: "~1,600 subs/s" },
  { metric: "Problem reads / sec", calculation: "10x submissions", value: "~16,000 reads/s" },
  { metric: "Storage per submission", calculation: "Code + Meta", value: "~2 KB" },
  { metric: "Storage per year (subs)", calculation: "1M DAU × 2 subs/day × 365 × 2KB", value: "~1.5 TB/year" },
  { metric: "Compute power (Sandboxes)", calculation: "1600/s × 2s execution", value: "~3,200 cores" },
];

const submitCodeExample = `POST /api/v1/submissions
Authorization: Bearer <token>
Content-Type: application/json

{
  "problem_id": 123,
  "language": "python3",
  "code": "def twoSum(nums, target):\\n    d = {}\\n    for i, n in enumerate(nums):\\n        if target - n in d:\\n            return [d[target - n], i]\\n        d[n] = i"
}

Response: 202 Accepted
{
  "submission_id": "sub_987654321",
  "status": "PENDING"
}`;

const sseExample = `GET /api/v1/submissions/sub_987654321/stream
Authorization: Bearer <token>

Response: 200 OK
Content-Type: text/event-stream

data: {"status": "IN_PROGRESS", "testcases_passed": 10}
data: {"status": "IN_PROGRESS", "testcases_passed": 30}
data: {"status": "ACCEPTED", "runtime_ms": 45, "memory_kb": 14200}`;

const sqlSchema = `CREATE TABLE problems (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    difficulty VARCHAR(20) CHECK (difficulty IN ('EASY', 'MEDIUM', 'HARD')),
    time_limit_ms INT DEFAULT 2000,
    memory_limit_kb INT DEFAULT 256000
);

CREATE TABLE submissions (
    id VARCHAR(50) PRIMARY KEY,
    user_id UUID REFERENCES users(id),
    problem_id INT REFERENCES problems(id),
    language VARCHAR(20),
    code_s3_url VARCHAR(255), -- Offloaded to S3!
    status VARCHAR(20) CHECK (status IN ('PENDING', 'ACCEPTED', 'WRONG_ANSWER', 'TLE', 'MLE', 'ERROR')),
    runtime_ms INT,
    memory_kb INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE test_cases (
    id SERIAL PRIMARY KEY,
    problem_id INT REFERENCES problems(id),
    input_s3_key VARCHAR(255), -- Massive test cases stored in S3
    output_s3_key VARCHAR(255),
    is_hidden BOOLEAN
);`;

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "104-online-judge-leetcode",
      stars: 4,
  category: "web-services",
  difficulty: "hard",
  companies: ["LeetCode","HackerRank","Google","Meta"],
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
        "why": "Contests drive massive traffic spikes in short windows (e.g., 50k submissions in 5 minutes)."
      },
      {
        "question": "What programming languages must we support?",
        "why": "Different languages need different compilation and sandboxing strategies (e.g., JVM vs C++)."
      },
      {
        "question": "Is this for real-time interviews or asynchronous contests?",
        "why": "Real-time execution requires sub-second P99 latency, whereas contests can queue evaluations."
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
      "Submissions are usually small (< 100KB)",
      "We must assume all submitted code is highly malicious",
      "Execution time is strictly bounded (e.g., 2 seconds)"
    ]
  },
  "probes": [
    {
      "question": "How do you securely execute user-submitted code?",
      "answer": "We cannot trust the code. We use strict sandboxing. In Linux, this means combining cgroups (to limit memory/CPU), namespaces (to isolate network and PID), and seccomp-bpf (to whitelist only safe syscalls). At a staff level, we should discuss using Firecracker MicroVMs or gVisor for strong hardware-virtualized boundaries, preventing kernel-level escapes that standard Docker containers are vulnerable to.",
      "level": "senior"
    },
    {
      "question": "During a contest, millions of users hit 'Submit' within a 5-minute window. How does your system survive?",
      "answer": "Decouple ingestion from execution. API servers simply validate the request and drop it into a distributed queue (Kafka). Auto-scaling worker nodes pull from this queue. To prevent the database from melting down under status polling, we use Redis to cache the execution state, and ideally push updates via WebSockets or Server-Sent Events to avoid polling storms.",
      "level": "staff"
    },
    {
      "question": "A malicious user writes code that attempts a fork bomb or allocates infinite memory. How does your system handle this?",
      "answer": "The orchestrator strictly defines limits before launching the sandbox. `cgroups` enforce memory limits. If the process exceeds this threshold, the OOM killer terminates it. `ulimit` can restrict maximum processes to prevent fork bombs. Time limits are enforced by a watchdog process that sends SIGKILL if the process exceeds the wall-clock timeout.",
      "level": "staff"
    },
    {
      "question": "How do you prevent status-polling from melting Redis/PostgreSQL during contests?",
      "answer": "Push over poll: client opens SSE stream on submit; Result Aggregator forwards Kafka result events to the holding API connection. Redis caches latest status for reconnects. If Redis fails, rate-limit DB fallback to 1 poll/2s per submission. At 100K concurrent users polling every 500ms = 200K reads/sec, which is unacceptable without push delivery.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as submission rate grows 10×?",
      "answer": "Sandbox fleet capacity is the first bottleneck: 16K subs/sec × 2s execution requires 32K concurrent MicroVMs. Fix: pre-warmed sandbox pool, spot-instance worker fleet, contest-mode queue with visible ETA. Alert on Kafka consumer lag > 30s or sandbox startup p99 > 200ms.",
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
      "trigger": "Execution blocks the API server; security risks of shared kernels."
    },
    {
      "phase": "Phase 2: Queuing & Sandboxing",
      "description": "Introduce asynchronous processing and robust security boundaries.",
      "components": [
        "Message Queue (Kafka)",
        "Worker pool",
        "Firecracker MicroVMs / gVisor",
        "Redis for status caching"
      ],
      "trigger": "Contest spikes overwhelm the system; need for real-time feedback."
    },
    {
      "phase": "Phase 3: Scale & Global Contests",
      "description": "Multi-region execution to reduce latency and handle millions of users.",
      "components": [
        "WebSocket push notifications",
        "CDN for static assets and problem descriptions",
        "Sharded database for contest leaderboards"
      ],
      "trigger": "Global user base; leaderboards take too long to compute."
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Submission Ingestion Latency",
        "target": "99.9% < 200ms",
        "rationale": "Users must instantly know their submission was received."
      },
      {
        "metric": "Execution Queue Time",
        "target": "99% < 5 seconds",
        "rationale": "Delays in execution ruin the contest experience."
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
        "detection": "Consumer lag metrics spike; P99 execution time exceeds 30 seconds.",
        "mitigation": "Auto-scale worker nodes based on queue depth. If cloud limits reached, temporarily increase timeout visibility to users."
      },
      {
        "scenario": "A zero-day Linux kernel exploit is discovered",
        "detection": "Security bulletins; anomaly detection showing unusual syscalls.",
        "mitigation": "Because we use Firecracker (hardware virtualization) or gVisor (user-space kernel), we are insulated from standard host kernel panics."
      },
      {
        "scenario": "Redis goes down, causing polling failures",
        "detection": "Elevated 5xx errors on the submission status endpoint.",
        "mitigation": "Fall back to querying the primary database directly, but apply strict rate limiting to prevent cascading database failure."
      }
    ],
    "costDrivers": [
      "Compute instances for the worker pool (code execution is CPU intensive)",
      "Bandwidth costs for streaming large test cases to workers",
      "Database IOPS for rapidly updating submission statuses"
    ],
    "multiRegion": "Code execution can be localized. Route the user to the nearest regional worker pool. However, user profiles and global contest leaderboards must be synchronized across regions (often using an active-passive DB architecture)."
  }
} as any,
  title: "Design an Online Judge System (Leetcode)",
  order: 104,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which programming languages must be supported and whether real-time contest spikes or steady practice-mode traffic dominates. Confirm whether result streaming via SSE is required before designing the sandbox fleet.</p>
          <ul>
          <li><strong>View Problems</strong>: Users can browse and view coding problems, including descriptions, constraints, and public test cases.</li>
          <li><strong>Code Submission</strong>: Users can write and submit code in multiple programming languages (e.g., Python, Java, C++).</li>
          <li><strong>Code Execution</strong>: The system evaluates submitted code against hidden test cases.</li>
          <li><strong>Results Reporting</strong>: Return execution results (Accepted, Wrong Answer, Time Limit Exceeded (TLE), Memory Limit Exceeded (MLE), Runtime Error).</li>
          <li><strong>Leaderboard</strong>: Rank users based on problems solved and competition ratings.</li>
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
          <p>Your interviewer will stress-test sandbox isolation (since every submission is malicious until proven otherwise) and whether your system survives 100× contest spikes without polling storms melting Redis. Call out Firecracker or gVisor and push-over-poll before discussing leaderboard sharding.</p>
          <ul>
          <li><strong>High Availability</strong>: The platform must be highly available for browsing and submissions.</li>
          <li><strong>Scalability</strong>: Must handle sudden spikes during contests (e.g., 100x normal load).</li>
          <li><strong>Security & Isolation</strong>: User-submitted code must be executed in a strictly isolated environment to prevent malicious actions (e.g., infinite loops, network access, file system tampering).</li>
          <li><strong>Low Latency Execution</strong>: The overhead of setting up the environment should be minimal so users get feedback quickly (&lt; 2-3 seconds for normal execution).</li>
          <li><strong>Fairness</strong>: Resource allocation (CPU, RAM) must be strictly enforced so execution times are consistent and deterministic.</li>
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
          <p>Size the sandbox fleet for peak contest load rather than average: 1,600 submissions/sec with a 2-second runtime requires approximately 3,200 concurrent isolated environments. Kafka absorbs bursts, while workers auto-scale on consumer lag.</p>
          <CapacityTable rows={capacityRows} />
          <h4>Compute Constraints</h4>
          <p>
            If a peak submission spike during a contest reaches 1,600 submissions/sec, and each submission takes ~2 seconds to compile and run against 50 test cases, 
            we need <code>1600 × 2 = 3200</code> concurrent sandbox environments available. This necessitates a horizontally scalable fleet of execution workers.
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
            An online judge splits cleanly into a read-heavy web tier (problem browsing, leaderboards) and a
            write-isolated execution pipeline for untrusted code. The API never runs user submissions synchronously;
            instead, it validates the request, enqueues it to Kafka, and returns a 202 Accepted response while a
            horizontally scaled sandbox fleet compiles, executes, and streams results back via SSE.
          </p>
          <p>
            Contest spikes can push submission rate 100× above steady state; Kafka absorbs the burst and auto-scaling
            workers drain the queue. S3 holds massive test-case files and raw source code so the message broker
            carries only metadata, not multi-megabyte payloads.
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
            The execution path is the security boundary: every submission is treated as malicious until proven
            otherwise. Workers pull from Kafka, provision an isolated sandbox, run all test cases in a single
            container boot, and push incremental status to clients through SSE rather than polling storms.
          </p>
          <section>
            <h3>1. Submission Queue & Dispatcher (Kafka & Worker Fleet)</h3>
            <p>The API must never block on code execution. Kafka absorbs contest bursts while a horizontally scaled worker fleet drains the queue at its own pace. See <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues Fundamentals</Link>.</p>
            <p>
              Synchronous execution is impossible at scale; a slow Python script could lock an API thread for 10 seconds. Thus, the API Gateway immediately pushes submission payloads to a <strong>Kafka Topic</strong> partitioned by <code>problem_id</code> or user geography.
            </p>
            <ul>
              <li><strong>Why Kafka?</strong> It provides extreme throughput and durability. If the execution fleet crashes during a contest, Kafka retains the submissions until workers recover.</li>
              <li><strong>Dispatcher/Consumer Group</strong>: A pool of Go/Rust worker nodes listens to the Kafka topic. Each worker pulls a batch of code submissions, provisions a sandbox, and streams the standard output and execution metrics back to a Result Aggregator.</li>
              <li><strong>Backpressure</strong>: If Kafka lag grows (e.g., during a coding contest), an Auto-Scaler triggers the provisioning of additional EC2 Spot Instances to expand the worker fleet dynamically.</li>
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
              <li><strong>Resource Quotas (cgroups v2)</strong>: We strictly enforce CPU (e.g., 1 core max) and Memory (e.g., 256MB max). If user code exceeds this threshold, the kernel OOM Killer immediately terminates the process, resulting in an <code>MLE (Memory Limit Exceeded)</code>.</li>
              <li><strong>System Call Filtering (seccomp/AppArmor)</strong>: We drop almost all Linux capabilities. The code is forbidden from calling <code>fork()</code> (preventing fork bombs), <code>socket()</code> (preventing network access), and <code>execve()</code>.</li>
              <li><strong>MicroVMs (Firecracker / gVisor)</strong>: For absolute security, standard Docker is often insufficient. Platforms like Leetcode and AWS Lambda use Firecracker MicroVMs, which provide hardware-level virtualization that boots a tiny Linux kernel in &lt;125ms, ensuring complete tenant isolation.</li>
            </ul>
          </section>

          <section>
            <h3>3. Test Case Execution Strategy</h3>
            <p>Boot one sandbox per submission and batch all test cases inside, because 150 container boots per submission would make contest latency unacceptable.</p>
            <p>
              A single problem might have 150 hidden test cases. Booting 150 isolated containers per submission would be disastrously slow.
            </p>
            <ul>
              <li><strong>In-Memory Injection</strong>: We boot <em>one</em> container per submission. Inside the container, a specialized runner script written by the platform dynamically loads the user's compiled code or function.</li>
              <li><strong>Batch Execution</strong>: The runner script iterates through all 150 test cases, capturing the output and timing for each. If a test case fails, the runner immediately halts and reports <code>Wrong Answer</code> or <code>Runtime Error</code>.</li>
              <li><strong>Test Data Storage</strong>: Huge test cases (such as arrays with 100,000 elements) are not sent over Kafka. They are pulled directly from AWS S3 or a local read-heavy Redis cache by the worker node before booting the sandbox.</li>
            </ul>
          </section>

          <section>
            <h3>4. Result Aggregation & Real-time Delivery</h3>
            <p>Polling at contest scale exhausts Redis and PostgreSQL, making Server-Sent Events push delivery from the result aggregator essential to avoid 200,000 reads per second.</p>
            <p>
              Once the sandbox completes, the execution worker publishes the result to a Kafka <code>results</code> topic. A dedicated Result Aggregator consumes this and updates the PostgreSQL database.
            </p>
            <ul>
              <li><strong>Client Delivery (SSE / WebSockets / Polling)</strong>: The user UI needs the result fast. Instead of forcing the UI to poll the database heavily, the API uses Server-Sent Events (SSE). When the result hits Kafka, a routing layer forwards the event directly to the specific API server holding the user's open SSE connection.</li>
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
          <p>Submit returns 202 immediately, and the client opens an SSE stream for incremental status. Show both endpoints so your interviewer sees asynchronous ingestion and push delivery as a single coherent flow.</p>
          <section>
            <h3>Submit Code</h3>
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
          <p>We use a relational database (<Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">PostgreSQL</Link>) for managing problems, users, and submission metadata.</p>
          <CodeBlock language="sql" code={sqlSchema} />
          <p>
            <em>Note on Code & Test Storage:</em> The actual raw text for the submitted code and massive test cases (which can be gigabytes of integers) are completely offloaded to <strong>AWS S3</strong>. The PostgreSQL database only holds the URI pointers (<code>code_s3_url</code>), maintaining strict B-Tree index efficiency and preventing DB bloat.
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
              { scenario: "Contest Spikes (100x traffic)", handling: "Auto-scale the Execution Worker fleet based on the Kafka topic lag. Use pre-warmed container pools to avoid cold start latency." },
              { scenario: "Infinite Loops (TLE)", handling: "The container runtime monitors CPU time using cgroups. A supervisor process kills the container if execution exceeds the problem's time limit." },
              { scenario: "Worker Node Crash", handling: "If a worker dies mid-execution, the message is not ACKed in Kafka. Another worker will pick up the message and re-run it." },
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
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>the trust boundary: all user code is malicious (5 min)</li>
                <li>Decouple ingest from execution: API validates</li>
                <li>Kafka… (6 min)</li>
                <li>Capacity math: peak subs/sec × avg execution seconds =… (5 min)</li>
                <li>One sandbox per submission, batch all test cases inside (5 min)</li>
                <li>Deliver results via SSE/WebSocket push; polling at… (4 min)</li>
              </ul>
            </li>
              <li>Lead with the trust boundary: treat all user code as malicious and enforce sandbox isolation before anything else via Firecracker or gVisor, seccomp, and disabled networking.</li>
              <li>Decouple ingest from execution: API validates, forwards to Kafka, and workers drain the queue. Never block HTTP threads on compilation or execution.</li>
              <li>Capacity math: peak submissions/sec × average execution seconds = concurrent sandboxes needed (~3,200 at 1,600/s × 2s).</li>
              <li>One sandbox per submission, batch all test cases inside to avoid 150 container boots per submission.</li>
              <li>Deliver results via SSE or WebSocket push; polling at contest scale exhausts Redis and the database. For leaderboard rankings, see the <Link prefetch={false} href="/system-design/problems/09-real-time-gaming-leaderboard" className="content-internal-link">Real-Time Gaming Leaderboard</Link>.</li>
              <li>Store code and large test cases in S3; PostgreSQL holds metadata and status only.</li>
              <li>Common pitfall: running user code synchronously on the API server, where one infinite loop can take down the entire web tier.</li>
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
              MicroVMs (like AWS Firecracker) provide hardware-virtualized isolation, which is much safer, but have slightly higher cold-start times (~120ms vs ~50ms). 
              Modern OJ systems trade the slight overhead of MicroVMs for the absolute security they provide against kernel exploits.
            </p>
          </section>
          
          <section>
            <h3>2. Real-time Delivery: SSE vs. WebSockets vs. Polling</h3>
            <p>
              For returning execution results, we need real-time UI updates.
            </p>
            <ul>
              <li><strong>Polling</strong>: Simplest to implement, entirely stateless. But polling every 500ms creates massive read-heavy load on the DB/Redis layer.</li>
              <li><strong>WebSockets</strong>: Full duplex, low latency. But highly stateful, requiring sticky sessions or complex Pub/Sub routing, overkill for a unidirectional status update.</li>
              <li><strong>Server-Sent Events (SSE)</strong>: The perfect middle ground. Unidirectional (Server to Client), runs over standard HTTP, natively supported by browsers, and much easier to scale than WebSockets.</li>
            </ul>
          </section>

          <section>
            <h3>3. Code Storage: DB vs. Object Storage</h3>
            <p>
              Storing submitted code strings directly in PostgreSQL is convenient but degrades DB performance as the table grows to Terabytes of text.
              A better architecture offloads the actual code string to <strong>AWS S3</strong> (or a similar object store) and only stores the S3 URI path in PostgreSQL. This keeps the relational database lean and index-efficient, trading slight read latency for massive scalability.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
