import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, executionEngineAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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

const pollingExample = `GET /api/v1/submissions/sub_987654321
Authorization: Bearer <token>

Response: 200 OK
{
  "submission_id": "sub_987654321",
  "status": "ACCEPTED",
  "runtime_ms": 45,
  "memory_kb": 14200,
  "language": "python3",
  "passed_testcases": 55,
  "total_testcases": 55
}`;

const sqlSchema = `CREATE TABLE problems (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    difficulty ENUM('EASY', 'MEDIUM', 'HARD'),
    time_limit_ms INT DEFAULT 2000,
    memory_limit_kb INT DEFAULT 256000
);

CREATE TABLE submissions (
    id VARCHAR(50) PRIMARY KEY,
    user_id UUID REFERENCES users(id),
    problem_id INT REFERENCES problems(id),
    language VARCHAR(20),
    code TEXT,
    status ENUM('PENDING', 'ACCEPTED', 'WRONG_ANSWER', 'TLE', 'MLE', 'ERROR'),
    runtime_ms INT,
    memory_kb INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE test_cases (
    id SERIAL PRIMARY KEY,
    problem_id INT REFERENCES problems(id),
    input_data TEXT,
    expected_output TEXT,
    is_hidden BOOLEAN
);`;

const commonApiErrors = buildApiErrorsForProblem("104-leetcode");

export const content: ProblemContent = {
  slug: "104-online-judge-leetcode",
  category: "web-services",
  difficulty: "hard",
  stars: 4,
  title: "Design an Online Judge System (Leetcode)",
  order: 104,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>View Problems</strong>: Users can browse and view coding problems, including descriptions, constraints, and public test cases.</li>
          <li><strong>Code Submission</strong>: Users can write and submit code in multiple programming languages (e.g., Python, Java, C++).</li>
          <li><strong>Code Execution</strong>: The system evaluates submitted code against hidden test cases.</li>
          <li><strong>Results Reporting</strong>: Return execution results (Accepted, Wrong Answer, Time Limit Exceeded (TLE), Memory Limit Exceeded (MLE), Runtime Error).</li>
          <li><strong>Leaderboard</strong>: Rank users based on problems solved and competition ratings.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: The platform must be highly available for browsing and submissions.</li>
          <li><strong>Scalability</strong>: Must handle sudden spikes during contests (e.g., 100x normal load).</li>
          <li><strong>Security & Isolation</strong>: User-submitted code must be executed in a strictly isolated environment to prevent malicious actions (e.g., infinite loops, network access, file system tampering).</li>
          <li><strong>Low Latency Execution</strong>: The overhead of setting up the environment should be minimal so users get feedback quickly (&lt; 2-3 seconds for normal execution).</li>
          <li><strong>Fairness</strong>: Resource allocation (CPU, RAM) must be strictly enforced so execution times are consistent and deterministic.</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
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
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>The architecture is split between a standard web tier for browsing problems and a specialized async execution pipeline for running untrusted code.</p>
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
            <h3>1. Problem Service & Database</h3>
            <p>
              Serves problem descriptions, difficulty, and boilerplate code. Because problem descriptions are read-heavy and rarely change, they are heavily cached in Redis or a CDN.
            </p>
            <ul>
              <li><strong>DB</strong>: PostgreSQL (Relational structure fits well for problems, categories, tags).</li>
              <li><strong>Cache</strong>: Redis caches problem metadata and descriptions.</li>
            </ul>
          </section>

          <section>
            <h3>2. Submission Pipeline</h3>
            <p>
              Code submission cannot be synchronous due to unpredictable execution times and the risk of server exhaustion.
            </p>
            <ol>
              <li>Client submits code to the API.</li>
              <li>API validates the request (rate limiting, payload size) and generates a <code>submission_id</code>.</li>
              <li>API pushes a message containing <code>submission_id</code>, <code>problem_id</code>, <code>language</code>, and <code>code</code> to a Message Queue (Kafka or RabbitMQ).</li>
              <li>API immediately returns 202 Accepted with the <code>submission_id</code>.</li>
              <li>Client polls the Result Store (or listens via WebSocket/SSE) using the <code>submission_id</code> to get the final status.</li>
            </ol>
          </section>

          <section>
            <h3>3. Execution Engine (The Core)</h3>
            <AsciiDiagram diagram={executionEngineAscii} />
            <p>
              The Execution Engine pulls jobs from the queue and runs them. To run untrusted code safely, we must use secure sandboxing.
            </p>
            <ul>
              <li><strong>Containers (Docker/containerd)</strong>: Each execution runs in a fresh container to isolate the filesystem.</li>
              <li><strong>cgroups (Control Groups)</strong>: Enforces strict limits on memory (e.g., 256MB) and CPU usage (e.g., 1 core). This detects MLE (Memory Limit Exceeded) and TLE (Time Limit Exceeded).</li>
              <li><strong>seccomp & AppArmor</strong>: Restricts system calls. Block network access (no sockets), block fork(), block writing to arbitrary files.</li>
              <li><strong>gVisor or Firecracker (Advanced)</strong>: For even stronger isolation, Leetcode might use lightweight microVMs (AWS Firecracker) or user-space kernels (gVisor) to prevent container escape vulnerabilities.</li>
            </ul>
          </section>

          <section>
            <h3>4. Test Case Execution Strategy</h3>
            <p>
              Running 100 test cases individually by spinning up 100 containers is too slow.
            </p>
            <ul>
              <li><strong>Optimized Execution</strong>: A runner script inside the container loads the user's function, then loops through all test cases in memory.</li>
              <li>If the code crashes on test case 5, the runner reports the crash and halts.</li>
              <li>The test case data is injected into the container via read-only volumes or piped via <code>stdin</code>.</li>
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
            <CodeBlock language="http" code={submitCodeExample} />
          </section>
          <section>
            <h3>Poll Submission Status</h3>
            <CodeBlock language="http" code={pollingExample} />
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
          <p>We use a relational database (PostgreSQL) for managing problems, users, and submission metadata.</p>
          <CodeBlock language="sql" code={sqlSchema} />
          <p>
            <em>Note on Code Storage:</em> While the <code>submissions</code> table contains a <code>code</code> text column, 
            at massive scale, code snippets might be stored in an Object Store (like AWS S3) with the DB holding a reference URL, keeping the DB lightweight.
          </p>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance & Scaling",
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
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Containers vs. MicroVMs</h3>
            <p>
              Standard Docker containers share the host kernel. A kernel vulnerability could allow a user to break out of the sandbox.
              MicroVMs (like Firecracker) provide hardware-virtualized isolation, which is much safer, but have slightly higher cold-start times. 
              Modern OJ systems trade the slight overhead of MicroVMs/gVisor for the absolute security they provide against zero-day kernel exploits.
            </p>
          </section>
          <section>
            <h3>Polling vs. WebSockets</h3>
            <p>
              For returning execution results, we can use client-side polling or server-push (WebSockets). Polling is simpler to scale and implement. Since execution usually takes 1-3 seconds, polling every 500ms is perfectly acceptable and avoids maintaining thousands of stateful WebSocket connections during a contest.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
