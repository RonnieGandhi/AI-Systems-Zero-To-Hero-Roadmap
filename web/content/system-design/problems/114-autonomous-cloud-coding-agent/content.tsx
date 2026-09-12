import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, reactLoopAscii, snapshotAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const agentSystemPrompt = `System: You are an autonomous software engineering agent.
You operate inside an isolated cloud sandbox. You may use tools without asking the user.

Available tools:
1. read_file(path, start_line?, end_line?): max 500 lines per call
2. write_file(path, content): creates or overwrites
3. shell(command, timeout_sec=120): runs in /workspace with filtered network egress
4. browser_navigate(url): headless Chromium with screenshots returned as refs
5. git_clone(url, branch?): clones into /workspace with credentials injected by platform
6. search_docs(query): optional RAG over framework and internal documentation

Rules:
- Maintain a scratchpad of your plan and key findings.
- After each action, observe results before planning the next step.
- Prefer small, verifiable steps (run tests after each change).
- Stop when the task is complete or you hit the token budget.`;

const createSessionApi = `POST /api/v1/sessions
Authorization: Bearer <token>
Content-Type: application/json

{
  "task": "Fix flaky auth integration test and open a PR",
  "repo_url": "https://github.com/acme/auth-service",
  "branch": "main",
  "budget": {
    "max_tokens": 500000,
    "max_wall_clock_hours": 48
  },
  "options": {
    "enable_browser": true,
    "enable_docs_rag": true
  }
}

Response: 201 Created
{
  "session_id": "sess_8k2m9x",
  "status": "PROVISIONING",
  "stream_url": "wss://agent.example.com/v1/sessions/sess_8k2m9x/stream"
}`;

const sseStreamExample = `GET /api/v1/sessions/sess_8k2m9x/stream
Authorization: Bearer <token>
Accept: text/event-stream

HTTP/1.1 200 OK
Content-Type: text/event-stream

event: thought
data: {"turn": 3, "content": "Running npm test to reproduce the flake..."}

event: tool_call
data: {"tool": "shell", "args": {"command": "npm test -- auth.integration"}, "status": "started"}

event: tool_result
data: {"tool": "shell", "output_preview": "FAIL auth.integration.spec.ts...", "truncated": true, "full_ref": "blob://out_7a2"}

event: state
data: {"status": "RUNNING", "tokens_used": 84200, "vm_uptime_sec": 340}

event: completed
data: {"status": "COMPLETED", "pr_url": "https://github.com/acme/auth-service/pull/42"}`;

const eventStoreSchema = `-- Event-sourced agent state (append-only, replayable)
-- Pattern: ride lifecycle events and workflow execution history

CREATE TABLE agent_events (
    session_id    UUID NOT NULL,
    event_id      BIGINT NOT NULL,          -- monotonic per session
    event_type    TEXT NOT NULL,            -- SessionCreated, ToolCallCompleted, ...
    payload       JSONB NOT NULL,
    created_at    TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (session_id, event_id)
);

CREATE TABLE session_scratchpad (
    session_id    UUID PRIMARY KEY,
    plan_summary  TEXT,                     -- LLM-maintained plan (survives truncation)
    key_facts     JSONB,                    -- file paths, error signatures, commit SHAs
    updated_at    TIMESTAMPTZ
);

CREATE TABLE vm_snapshots (
    snapshot_id   UUID PRIMARY KEY,
    session_id    UUID NOT NULL,
    s3_key        TEXT NOT NULL,
    rootfs_hash   TEXT,
    created_at    TIMESTAMPTZ,
    event_id_at_snapshot BIGINT            -- causal link to event log
);`;

const contextTruncationPolicy = `Context assembly budget (200K token model, reserve 20K for output):

Priority order (never drop first; drop from bottom):
  1. System prompt + tool schemas           (~4K)
  2. Scratchpad (plan + key_facts)          (~2K, always pinned)
  3. Current user task + acceptance criteria (~1K)
  4. Last 3 tool results (full, if small)   (~15K)
  5. Older tool results → summary only      (1-line per call)
  6. Conversation turns (newest first)      (fill remainder)

Tool output limits:
  - shell stdout/stderr: cap 8K chars; spill to S3 blob, pass ref to LLM
  - read_file: max 500 lines; use grep for search
  - browser: screenshot as ref; DOM text cap 4K

When over budget: summarize turns 4..N into scratchpad via cheap model (Haiku),
then drop raw turns. Never drop scratchpad or latest failing test output.`;

const capacityRows = [
  { metric: "Paying teams (tenants)", calculation: "Given", value: "50K" },
  { metric: "Concurrent active sessions (peak)", calculation: "Given", value: "20K" },
  { metric: "Session starts / day", calculation: "Given", value: "200K" },
  { metric: "Avg session duration", calculation: "Given", value: "2 hours (tail: days)" },
  { metric: "ReAct turns per session (avg)", calculation: "Given", value: "40" },
  { metric: "LLM tokens per turn (avg)", calculation: "Given", value: "12K" },
  { metric: "Peak LLM tokens / sec", calculation: "20K sessions × 0.5 turn/min × 12K", value: "~2M tokens/s" },
  { metric: "MicroVMs concurrently running", calculation: "Peak concurrent sessions", value: "20K VMs" },
  { metric: "MicroVM RAM each", calculation: "Given (dev workload)", value: "4 GB" },
  { metric: "Sandbox fleet RAM (peak)", calculation: "20K × 4 GB", value: "~80 TB" },
  { metric: "Event log writes / sec", calculation: "20K × 0.5 turn/min × 3 events", value: "~500 events/s" },
  { metric: "Snapshot storage / month", calculation: "30K paused sessions × 2 GB", value: "~60 TB" },
];

const commonApiErrors = buildApiErrors(["realtime"], []);

export const content: ProblemContent = {
  slug: "114-autonomous-cloud-coding-agent",
  stars: 5,
  category: "ai-applied-systems",
  difficulty: "hard",
  companies: ["Cognition", "OpenAI", "Anthropic", "Google", "Amazon"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: [
    "19-event-sourcing-and-cqrs",
    "12-caching-patterns-and-invalidation",
    "09-sharding-and-partitioning",
  ],
  seniorDepth: {
    slug: "114-autonomous-cloud-coding-agent",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Cloud agent = MicroVM sandbox with isolated execution, ReAct loop, LLM gateway, and SSE/WebSocket streaming to the web UI.",
      arch50:
        "Event-sourced state machine, scratchpad context management, tool output truncation, and multi-day durable workflows.",
      arch75:
        "Staff: contrast local copilot vs cloud autonomy; egress filtering, tenant isolation, cost caps, optional Kafka audit, and optional documentation RAG.",
    },
    preamble: {
      prompt:
        "Design an autonomous cloud coding agent (Devin / SWE-agent style) for 50K teams, 20K concurrent sandbox sessions, multi-hour to multi-day tasks, and full tool access (filesystem, shell, browser, git) inside hardware-isolated MicroVMs, with execution streamed to a web UI alongside strict multi-tenant isolation and cost controls.",
      clarifyingQuestions: [
        {
          question: "How is this different from a local IDE coding assistant?",
          why: "Local IDE coding assistants operate with a human in the loop accessing local filesystems and language servers, whereas cloud coding agents run unsupervised in cloud MicroVMs with different trust models, persistence guarantees, and isolation requirements.",
        },
        {
          question: "What does 'autonomous' mean for approval and safety?",
          why: "The agent may execute shell commands, write files, and push git commits without per-step user approval. Safety originates from MicroVM isolation, egress network allowlists, and strict session budgets rather than human-in-the-loop gates.",
        },
        {
          question: "How long can a session run?",
          why: "Tasks span minutes to days, requiring event-sourced state, MicroVM pause and resume via disk snapshots, and durable workflow idle-timeout policies.",
        },
        {
          question: "Where does the LLM run and how is spend controlled?",
          why: "All model reasoning routes through an LLM gateway with per-tenant token metering, model routing, and hard budget caps per session.",
        },
      ],
      inScope: [
        "ReAct observe-plan-act orchestration loop",
        "Firecracker or gVisor MicroVM sandbox per session",
        "Event-sourced agent state machine with replay",
        "Context management: scratchpad, truncation, tool output limits",
        "Tools: read/write files, shell, headless browser, git clone",
        "Multi-day persistence via workflow engine + MicroVM snapshots",
        "WebSocket/SSE streaming of thoughts and tool events to UI",
        "Multi-tenant isolation, egress filtering, per-session cost controls",
      ],
      outOfScope: [
        "Training foundation coding models",
        "Local IDE extension and Fast Apply (covered in AI Coding Assistant)",
        "General-purpose chat without sandbox execution",
      ],
      assumptions: [
        "User provides git repo URL and task description via web UI",
        "Each session gets one dedicated MicroVM; no shared filesystem between tenants",
        "LLM API calls route through a managed gateway; the agent never holds raw provider credentials",
        "Enterprise customers may require Kafka audit trail of all tool calls",
      ],
    },
    probes: [
      {
        question: "Walk through one ReAct turn end to end.",
        answer:
          "The orchestrator loads the pinned scratchpad and recent events from the append-only log. OBSERVE: assemble context from the pinned scratchpad, recent tool outputs, and truncated history. PLAN: call the LLM gateway with tool schemas, and the LLM returns its thought and planned tool invocation while streaming thoughts to the UI via WebSockets. ACT: dispatch the tool to the MicroVM sidecar over vsock, capping output at 8KB and spilling the remainder to blob storage, followed by appending ToolCallStarted and ToolCallCompleted events. REFLECT: if tests pass and a pull request is created, emit SessionCompleted, otherwise loop with a maximum of 3 retries per error class before failing.",
        level: "senior",
      },
      {
        question: "Why MicroVMs instead of Docker containers?",
        answer:
          "The agent runs arbitrary LLM-generated shell commands, which represent untrusted code execution. Firecracker MicroVMs provide KVM hardware virtualization with sub-125ms boot times and a minimal kernel attack surface compared to shared-host containers. gVisor offers syscall interception with higher density under an alternate threat model. Dedicated per-session VMs isolate the blast radius to a single tenant workspace and are terminated on session completion. Pre-warmed VM pools keep provisioning latency under 2 seconds.",
        level: "senior",
      },
      {
        question: "How do you persist a session across days?",
        answer:
          "Dual persistence ensures both correctness and speed. First, the append-only event log is the authoritative source of truth: every LLM turn, tool call, and state transition is appended, allowing workers to replay events on resume to rebuild orchestrator state. Second, MicroVM disk and memory snapshots save to S3 on idle timeouts to avoid re-cloning large multi-gigabyte repositories. Snapshots serve as a latency optimization; if corrupt, the system replays events and clones fresh. Long-running orchestration is managed via durable workflow engines like Temporal, providing resilient timers and retry policies.",
        level: "staff",
      },
      {
        question: "Context window is full after 30 tool calls. What do you do?",
        answer:
          "The scratchpad is permanently pinned with the plan summary, key file paths, last error signature, and active branch. Older tool outputs are condensed into single-line summaries while full outputs reside in addressable blob storage. Early turns are summarized using a lightweight model into scratchpad facts. Crucially, the latest failing test output is never truncated. Unlike local IDE assistants where users point directly to relevant files, autonomous agents require aggressive context discipline to avoid catastrophic context overflow.",
        level: "senior",
      },
      {
        question: "How do you prevent one tenant from exhausting sandbox fleet or LLM budget?",
        answer:
          "Per-tenant quotas enforce maximum concurrent sessions, daily token allotments, and total wall-clock execution hours. The orchestrator enforces hard session-level caps, prompting the gateway to return HTTP 402 once budgets are exhausted. The sandbox scheduler applies a weighted fair queue across tenants, raising automated alerts if any single tenant consumes over 20% of fleet capacity. In addition, an egress proxy rate-limits outbound git and package operations, while optional spot or preemptible VMs can serve lower-tier workloads with checkpoint resumption.",
        level: "staff",
      },
      {
        question: "How is network egress from the sandbox secured?",
        answer:
          "Default deny. All outbound traffic routes through a tenant-aware egress proxy with an allowlist including github.com, public package registries, and documentation CDNs. Cloud provider metadata endpoints (such as 169.254.169.254), internal RFC1918 private subnets, and known cryptocurrency pools are strictly blocked. The browser automation tool routes through the identical proxy. Private repository access utilizes short-lived, repository-scoped credentials injected per session, and every egress attempt is logged to an audit topic.",
        level: "staff",
      },
      {
        question: "When would you add optional docs RAG?",
        answer:
          "Add documentation RAG when the agent frequently hallucinates internal SDKs or obscure framework APIs. The search_docs tool queries a tenant-scoped vector database over indexed documentation rather than searching the open internet. This remains optional because cloning the repository and reading source code directly is often sufficient. Documentation RAG adds roughly 200ms of retrieval latency and ingestion overhead, so it is controlled via a session flag.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Synchronous sandbox agent",
        description:
          "Single-region API spins Docker container per session, synchronous ReAct loop, SSE stream, 1-hour max duration. No snapshots.",
        components: ["API", "Container sandbox", "LLM API", "SSE"],
        trigger: "Sessions exceed 1 hour; container escapes are unacceptable at scale",
      },
      {
        phase: "Phase 2: MicroVM fleet and event sourcing",
        description:
          "Firecracker MicroVM per session, append-only event log, scratchpad context manager, and Temporal for durable workflow orchestration.",
        components: ["MicroVM pool", "Event store", "Temporal workflows", "Context manager"],
        trigger: "Multi-day tasks, pause/resume, enterprise audit requirements",
      },
      {
        phase: "Phase 3: Multi-tenant platform",
        description:
          "Per-tenant quotas, egress proxy, snapshot tiering, optional Kafka audit trail, optional documentation RAG, and cross-region snapshot replication.",
        components: ["Egress proxy", "Quota service", "Kafka audit", "Snapshot GC", "Docs RAG"],
        trigger: "50K teams, compliance (SOC2), cost attribution per engineering org",
      },
    ],
    operational: {
      slos: [
        {
          metric: "MicroVM provision p99",
          target: "< 2s",
          rationale: "Users see an 'Agent starting...' status, making long initialization delays detrimental to user experience",
        },
        {
          metric: "Thought stream latency (LLM to UI)",
          target: "< 500ms p95",
          rationale: "Autonomous agents must feel 'alive' even without user typing",
        },
        {
          metric: "Session resume after idle",
          target: "< 30s p99",
          rationale: "Snapshot restore + event replay must beat re-clone",
        },
        {
          metric: "Cross-tenant isolation",
          target: "Zero leaks",
          rationale: "One VM per session; network policies; no shared volumes",
        },
      ],
      incidents: [
        {
          scenario: "LLM infinite tool loop (repeated failed npm test)",
          detection: "Same tool+args > 5 times; token burn rate alert",
          mitigation: "Circuit breaker in orchestrator; inject 'try different approach' system nudge; fail session after 3 nudges",
        },
        {
          scenario: "MicroVM kernel escape attempt",
          detection: "Host IDS alert; Firecracker metrics anomaly",
          mitigation: "Kill VM; isolate host; replay session from last snapshot on clean host; postmortem",
        },
        {
          scenario: "Egress proxy bypass via DNS tunnel",
          detection: "Anomaly on outbound bytes per session",
          mitigation: "Force DNS through proxy; block non-HTTP on 443 without SNI allowlist",
        },
      ],
      costDrivers: [
        "LLM tokens represent the dominant cost driver (12K context × 40 turns × cost per million tokens)",
        "MicroVM fleet RAM-hours (20K × 4GB)",
        "Snapshot S3 storage and egress",
        "Optional Kafka audit retention",
      ],
      multiRegion:
        "Control plane multi-region active-active. Sandbox fleet regional (data residency). Snapshots replicate within region; cross-region only for enterprise DR. LLM calls route to nearest LLM gateway region.",
    },
  } as any,
  title: "Design an Autonomous Cloud Coding Agent (Devin / SWE-agent)",
  order: 114,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer how this differs from a local IDE copilot. Clarify autonomous execution in an isolated MicroVM, multi-day persistence, and whether the agent runs unsupervised without per-step approval.</p>
          <ul>
          <li>
            <strong>Autonomous task execution</strong>: User describes a goal (e.g., fix bug, add feature, open PR);
            agent plans and executes without per-step approval, representing the cloud counterpart to the local human-in-the-loop copilot in{" "}
            <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">
              AI Coding Assistant
            </Link>.
          </li>
          <li>
            <strong>Isolated cloud sandbox</strong>: Each session runs in a dedicated MicroVM with a full dev
            environment (git clone, file reads and writes, shell execution, and headless browser navigation), building on isolation patterns from{" "}
            <Link prefetch={false} href="/system-design/problems/104-online-judge-leetcode" className="content-internal-link">
              Online Code Execution Sandbox
            </Link>{" "}
            using Firecracker or gVisor.
          </li>
          <li>
            <strong>ReAct loop</strong>: Observe repository state and tool results, plan next steps, act via tools, and
            reflect until done or budget exhausted.
          </li>
          <li>
            <strong>Multi-day persistence</strong>: Pause idle sessions, snapshot VM disk state, and resume days later with
            event replay through durable orchestration via{" "}
            <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">
              Workflow Orchestrator (Temporal)
            </Link>{" "}
            workflows.
          </li>
          <li>
            <strong>Live streaming UI</strong>: WebSocket/SSE stream of agent thoughts, tool calls, and file diffs to
            a web dashboard (not an IDE extension).
          </li>
          <li>
            <strong>Optional docs retrieval</strong>: Optional{" "}
            <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">
              Document QA Platform (RAG)
            </Link>{" "}
            retrieval for framework and internal documentation when repository source code alone is insufficient.
          </li>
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
          <p>Your interviewer will stress-test MicroVM isolation and default-deny egress policies because the agent runs arbitrary LLM-generated shell commands without human approval. Sandbox fleet RAM and LLM token spend usually dominate cost, making model routing through an LLM gateway your primary spend control lever.</p>
          <ul>
          <li>
            <strong>Strong isolation</strong>: One MicroVM per session; no shared filesystem between tenants; destroy
            VM on completion.
          </li>
          <li>
            <strong>Egress control</strong>: Default-deny outbound network; allowlisted git, package registries, and
            docs CDNs only.
          </li>
          <li>
            <strong>Cost governance</strong>: Per-session token and wall-clock budgets enforced at the{" "}
            <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">
              LLM Gateway
            </Link>, alongside per-tenant concurrent session caps.
          </li>
          <li>
            <strong>Auditability</strong>: Append-only event log per session; optional Kafka fan-out for compliance
            replay of every tool invocation.
          </li>
          <li>
            <strong>Availability</strong>: Session state survives orchestrator crashes via event sourcing, following the pattern established in{" "}
            <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">
              Ride Hailing
            </Link>.
          </li>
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
          <p>Sandbox fleet RAM and LLM token volume are your two dominant cost lines: run this math before sizing the control plane. Concurrent sessions multiplied by average turns and tokens per turn reveals gateway throughput, while MicroVM count dictates infrastructure spend.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Sandbox fleet dominates infra cost: 20K concurrent MicroVMs × 4 GB ≈ 80 TB RAM. Pre-warmed pools and
            aggressive idle pause (snapshot plus terminating the VM) keep average occupancy closer to 30–40% of peak. LLM cost
            still exceeds compute: 200K sessions/day × 40 turns × 12K tokens ≈ 96B tokens/day. Model routing (Sonnet
            for coding, Haiku for summarization and truncation) cuts spend by 30–50%. Event store at ~500 events/sec is a modest
            PostgreSQL workload, while snapshot storage grows with paused sessions (~60 TB/month at given assumptions).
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
            Open with the contrast to an{" "}
            <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">
              AI Coding Assistant
            </Link>: a local copilot preserves filesystem and LSP fidelity, while a cloud agent trades that for safety and autonomy in a disposable MicroVM. The user describes a task, and the agent plans and executes without per-step approval.
          </p>
          <p>
            The control plane owns orchestration, billing, and streaming, while the data plane is an ephemeral dev environment the LLM controls through a narrow tool API. Every model call routes through the{" "}
            <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">
              LLM Gateway
            </Link>{" "}
            so the orchestrator never holds provider keys.
          </p>
          <p>
            Structure the design into three layers: session API and stream gateway, ReAct orchestrator with event-sourced state, and a per-session Firecracker VM with a tool sidecar. Persistence is dual: append-only events serve as the source of truth as seen in{" "}
            <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">
              Ride Hailing
            </Link>{" "}
            and{" "}
            <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">
              Workflow Orchestrator (Temporal)
            </Link>, while VM snapshots act as a latency optimization on session resumption.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say: &quot;This is not a remote desktop copilot, because isolation and multi-day persistence are the hardest engineering challenges.&quot; If asked about context limits, pivot to scratchpad pinning and tool output caps before mentioning model choice.</p>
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
          <p>Next we walk through each box. The ReAct loop and context manager are where autonomous agents succeed or fail, and interviewers probe both before diving into sandbox hardware details.</p>
          <section>
            <h3>1. ReAct Loop: Observe, Plan, Act ⭐</h3>
            <p>
              Each turn is idempotent: state derives from the event log, thoughts stream immediately, and tool execution runs asynchronously inside the sandbox.
            </p>
            <AsciiDiagram diagram={reactLoopAscii} />
            <CodeBlock language="text" code={agentSystemPrompt} />
          </section>

          <section>
            <h3>2. MicroVM Sandbox Fleet</h3>
            <p>
              Agent-generated shell commands are untrusted, matching the isolation threat model described in{" "}
              <Link prefetch={false} href="/system-design/problems/104-online-judge-leetcode" className="content-internal-link">
                Online Code Execution Sandbox
              </Link>. Use Firecracker MicroVMs or gVisor with per-session <code>/workspace</code> isolation, injected git credentials, and no host filesystem mounts.
            </p>
            <ul>
              <li>
                <strong>Provisioning</strong>: Scheduler assigns a VM from a warm pool, clones the repo via the <code>git_clone</code> tool, and installs cached language runtimes.
              </li>
              <li>
                <strong>Tool sidecar</strong>: Lightweight agent inside the VM receives gRPC and vsock commands (read_file, write_file, shell) and returns capped output.
              </li>
              <li>
                <strong>Browser</strong>: Headless Chromium accesses CI logs, issue trackers, and documentation, storing screenshots as blob references rather than raw pixels in the LLM context.
              </li>
              <li>
                <strong>Teardown</strong>: On COMPLETED, FAILED, or CANCELLED status, destroy the VM while retaining event logs and snapshots for the audit retention window.
              </li>
            </ul>
          </section>

          <section>
            <h3>3. Event-Sourced State Machine</h3>
            <p>
              Every transition (session created, VM provisioned, LLM turn, tool result, idle pause, and resume) appends an immutable event. The log is the definitive state machine, analogous to ride lifecycle events in{" "}
              <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">
                Ride Hailing
              </Link>{" "}
              and workflow execution history in{" "}
              <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">
                Workflow Orchestrator (Temporal)
              </Link>.
            </p>
            <AsciiDiagram diagram={snapshotAscii} />
            <ul>
              <li>
                <strong>Replay</strong>: If an orchestrator worker crashes mid-session, a replacement worker replays events to rebuild scratchpad state and reattaches to the sandbox VM.
              </li>
              <li>
                <strong>Temporal integration</strong>: Long idle timers, LLM exponential backoff, and user cancellation signals map cleanly into durable workflows.
              </li>
              <li>
                <strong>Snapshots</strong>: Checkpoint VM disk state for rapid resumption, storing images in S3 with <code>event_id_at_snapshot</code> for causal consistency.
              </li>
            </ul>
          </section>

          <section>
            <h3>4. Context Management ⭐</h3>
            <p>
              Autonomous agents burn context quickly across 40 or more tool calls per session. A pinned <strong>scratchpad</strong> containing the active plan and key facts survives truncation passes to prevent the model from drifting.
            </p>
            <CodeBlock language="text" code={contextTruncationPolicy} />
            <ul>
              <li>
                <strong>Scratchpad</strong>: The LLM updates <code>plan_summary</code> and <code>key_facts</code> each turn, with the orchestrator capping scratchpad size at 2K tokens.
              </li>
              <li>
                <strong>Tool output caps</strong>: Verbose stdout spills to blob storage while the LLM receives a brief preview and blob reference, forcing targeted <code>grep</code> and line-range reads.
              </li>
              <li>
                <strong>Summarization pass</strong>: A lightweight model compresses older turns into the scratchpad before raw messages are dropped, similar to automated context pruning in an{" "}
                <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">
                  AI Coding Assistant
                </Link>.
              </li>
            </ul>
          </section>

          <section>
            <h3>5. Streaming to UI (WebSocket / SSE)</h3>
            <p>
              Users observe agent progress over minutes or hours, where push updates over SSE or WebSocket connections deliver far superior perceived liveness compared to polling.
            </p>
            <ul>
              <li>
                <strong>Event types</strong>: <code>thought</code>, <code>tool_call</code>, <code>tool_result</code>, <code>file_diff</code>, <code>state</code>, and <code>completed</code>.
              </li>
              <li>
                <strong>Reconnect</strong>: Clients reconnect using <code>Last-Event-ID</code>, and the server replays missed events from a Redis stream buffer.
              </li>
              <li>
                <strong>Backpressure</strong>: Thought tokens are batched every 50ms to prevent client rendering stutter.
              </li>
            </ul>
          </section>

          <section>
            <h3>6. Multi-Tenant Isolation and Cost Controls</h3>
            <p>
              Multi-tenant safety requires that individual tenants cannot starve sandbox capacity or exceed token budgets, making quotas and egress policies fundamental product boundaries.
            </p>
            <ul>
              <li>
                <strong>Tenant boundary</strong>: Every session carries a <code>tenant_id</code>, and the scheduler never co-locates two tenants within the same VM.
              </li>
              <li>
                <strong>Quotas</strong>: Enforce maximum concurrent sessions, daily token allotments, and snapshot storage caps before provisioning VMs.
              </li>
              <li>
                <strong>Egress proxy</strong>: Restrict outbound networking to an allowlist of package registries and git hosts while blocking cloud metadata endpoints.
              </li>
              <li>
                <strong>Optional Kafka audit</strong>: Fan out <code>ToolCallCompleted</code> events to SIEM systems asynchronously without blocking hot execution paths.
              </li>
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
          <p>
            Session creation returns a stream URL immediately so that clients can open Server-Sent Events or WebSockets before the MicroVM finishes provisioning. Budget caps on the create request are enforced jointly by the orchestrator and the <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM Gateway</Link>.
          </p>
          <section>
            <h3>Create Session</h3>
            <CodeBlock language="http" code={createSessionApi} />
          </section>
          <section>
            <h3>Stream Session Events (SSE)</h3>
            <CodeBlock language="http" code={sseStreamExample} />
          </section>
          <section>
            <h3>Tool Dispatch (Internal Orchestrator to VM Sidecar)</h3>
            <CodeBlock
              language="json"
              code={`POST /sidecar/v1/tools/invoke
{
  "session_id": "sess_8k2m9x",
  "tool": "shell",
  "args": { "command": "npm test", "cwd": "/workspace" },
  "limits": { "timeout_sec": 120, "max_output_bytes": 8192 }
}`}
            />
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
          <p>
            Event-sourced tables form the persistence core. The scratchpad represents materialized state updated on each turn, while snapshot records store blob metadata pointing to raw bytes in S3.
          </p>
          <CodeBlock language="sql" code={eventStoreSchema} />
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
            headers={["Failure Case", "System Solution Design"]}
            rows={[
              {
                "Failure Case": "Orchestrator crash mid-turn",
                "System Solution Design":
                  "Temporal workflow workers replay the event log using deduplication keys for idempotent tool invocations, resuming execution from the last completed event.",
              },
              {
                "Failure Case": "MicroVM OOM during npm install",
                "System Solution Design":
                  "The VM sidecar catches out-of-memory signals and returns a truncated error to the LLM, allowing the orchestrator to retry with NODE_OPTIONS=--max-old-space-size or suggest incremental package installation.",
              },
              {
                "Failure Case": "LLM rate limit (429)",
                "System Solution Design":
                  "Exponential backoff managed by the LLM gateway queue, emitting a 'waiting for model' state event and exempting backoff time from the wall-clock budget.",
              },
              {
                "Failure Case": "Context overflow despite truncation",
                "System Solution Design":
                  "Execute an emergency full-history summarization pass across older turns, failing gracefully with a partial pull request and handoff summary if the payload still exceeds token limits.",
              },
              {
                "Failure Case": "Snapshot restore corruption",
                "System Solution Design":
                  "Fall back to replaying events from a fresh repository clone, which is slower but guarantees correctness, while raising an alert if snapshot restore failure rates exceed 0.1%.",
              },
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
                <strong>25-minute interview pacing:</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep internal scheduler algorithms unless targeting staff-level evaluation.</p>
                <ul className="minute-cut-list">
                  <li>5 minutes: Contrast with local copilots like <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">AI Coding Assistant (Cursor)</Link>, highlighting LSP, Fast Apply, and shadow workspaces.</li>
                  <li>6 minutes: ReAct loop, explaining the observe, plan, act, and reflect cycle with event append operations per step.</li>
                  <li>5 minutes: Sandbox isolation via Firecracker microVMs per session as covered in <Link prefetch={false} href="/system-design/problems/104-online-judge-leetcode" className="content-internal-link">Online Judge (LeetCode)</Link>, explaining why Docker alone is insufficient.</li>
                  <li>5 minutes: Persistence architecture combining event logs with <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration (Temporal)</Link> and optional VM snapshots.</li>
                  <li>4 minutes: Context window management including pinned scratchpad, tool output truncation caps, and multi-turn summarization.</li>
                </ul>
              </li>
              <li>
                Open with architectural contrast: <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">AI Coding Assistant</Link> focuses on local human-in-the-loop developer velocity (LSP, Fast Apply, shadow workspace), whereas an <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link> runs unsupervised in disposable microVMs across multi-day execution tasks.
              </li>
              <li>Detail the ReAct execution loop covering observe, plan, act, and reflect cycles with event appends after every step.</li>
              <li>Isolate sandbox execution: dedicate a Firecracker microVM per session (referencing <Link prefetch={false} href="/system-design/problems/104-online-judge-leetcode" className="content-internal-link">Online Judge</Link>) and explain why standard Docker containers cannot safely isolate untrusted shell scripts.</li>
              <li>Durable persistence model: maintain an append-only event log orchestrated by <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration</Link> paired with disk snapshots to ensure deterministic replay upon resumption.</li>
              <li>Context window management: pin the scratchpad, cap raw tool output size, and summarize older turns because unbounded autonomous loops quickly exhaust context limits.</li>
              <li>Streaming telemetry: publish thoughts and tool events over Server-Sent Events or WebSockets backed by Redis Pub/Sub fan-out.</li>
              <li>Security and governance: enforce egress domain allowlists, strict tenant isolation boundaries, and per-session token budgets via the <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM Gateway</Link>.</li>
              <li>Optional enterprise enhancements: stream audit trails to Kafka and integrate documentation retrieval through <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> to combat library API hallucinations.</li>
              <li>Common interview pitfall: mistaking a cloud autonomous agent for a remote desktop copilot, when in reality secure sandbox isolation and durable state persistence represent the primary engineering hurdles.</li>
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
            <h3>Autonomous Cloud Coding Agent vs Local Coding Copilot</h3>
            <p>
              A local copilot such as <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">AI Coding Assistant</Link> excels at local environment fidelity by accessing uncommitted file diffs, local VPN services, active dev servers, and sub-100ms Fast Apply edits. Conversely, an <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link> excels at sandbox safety and independence because destructive shell commands run within isolated disposable microVMs without requiring human monitoring. The trade-off is that cloud agents must clone remote git branches and lack visibility into uncommitted local editor buffers, requiring engineering tasks to be fully expressible against remote repositories.
            </p>
          </section>
          <section>
            <h3>Firecracker vs gVisor vs Traditional Containers</h3>
            <p>
              Firecracker provides the strongest hardware-level virtualization with approximately 125ms boot latency at the cost of lower host density. gVisor implements user-space syscall interception to allow rapid container churn with production-proven multi-tenancy. Standard Linux containers offer the highest packing density but are unsuitable for arbitrary LLM-generated shell execution due to kernel-escape risks discussed in <Link prefetch={false} href="/system-design/problems/104-online-judge-leetcode" className="content-internal-link">Online Judge</Link>. A balanced production strategy uses Firecracker as the default isolation layer and reserves gVisor for cost-sensitive batch evaluation tiers.
            </p>
          </section>
          <section>
            <h3>Event Log vs Snapshot-Only Checkpointing</h3>
            <p>
              Disk snapshots alone cannot reconstruct why an agent selected a specific tool path, making audit compliance and replay debugging difficult. Conversely, relying solely on event logs requires re-cloning repositories and re-running long setup scripts during recovery. Robust architectures combine both approaches: append-only event logs serve as the authoritative source of truth (as explored in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link> and <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration</Link>), while disk snapshots act as latency optimizations for fast warm recovery.
            </p>
          </section>
          <section>
            <h3>Synchronous vs Asynchronous Audit Streaming</h3>
            <p>
              Synchronously emitting audit logs on every tool call adds 10 to 30ms of latency and couples agent availability to the messaging broker. The standard design appends state changes directly to the durable relational event store and asynchronously fans out events to Kafka for enterprise SIEM ingestion. Synchronous streaming is reserved exclusively for highly regulated tenants requiring strict compliance guarantees.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
