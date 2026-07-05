import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, reactLoopAscii, snapshotAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const agentSystemPrompt = `System: You are an autonomous software engineering agent.
You operate inside an isolated cloud sandbox. You may use tools without asking the user.

Available tools:
1. read_file(path, start_line?, end_line?) — max 500 lines per call
2. write_file(path, content) — creates or overwrites
3. shell(command, timeout_sec=120) — runs in /workspace; network egress filtered
4. browser_navigate(url) — headless Chromium; screenshots returned as refs
5. git_clone(url, branch?) — clones into /workspace; credentials injected by platform
6. search_docs(query) — optional RAG over framework docs (#111)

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
-- Pattern: #19 ride lifecycle events, #103 Temporal history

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
        "Cloud agent = MicroVM sandbox (#104) + ReAct loop + LLM gateway (#108) + SSE/WebSocket stream to UI.",
      arch50:
        "Event-sourced state machine, scratchpad context management, tool output truncation, multi-day Temporal workflows (#103).",
      arch75:
        "Staff: contrast #109 local copilot vs cloud autonomy; egress filtering, tenant isolation, cost caps, optional Kafka audit, optional #111 docs RAG.",
    },
    preamble: {
      prompt:
        "Design an autonomous cloud coding agent (Devin / SWE-agent style) for 50K teams, 20K concurrent sandbox sessions, multi-hour to multi-day tasks, and full tool access (filesystem, shell, browser, git) inside hardware-isolated MicroVMs — streamed to a web UI with strict multi-tenant isolation and cost controls.",
      clarifyingQuestions: [
        {
          question: "How is this different from #109 (Cursor / local IDE copilot)?",
          why: "#109 is human-in-the-loop with local filesystem/LSP access. #114 runs unsupervised in cloud MicroVMs — different trust model, persistence, and isolation requirements.",
        },
        {
          question: "What does 'autonomous' mean for approval and safety?",
          why: "Agent may run shell, write files, and push git without per-step user approval. Safety comes from MicroVM isolation (#104), egress allowlists, and session budgets — not HitL gates.",
        },
        {
          question: "How long can a session run?",
          why: "Tasks span minutes to days. Requires event-sourced state (#19, #103), MicroVM pause/resume via snapshots, and idle-timeout policies.",
        },
        {
          question: "Where does the LLM run and how is spend controlled?",
          why: "All reasoning goes through #108 LLM gateway with per-tenant token metering, model routing, and hard budget caps per session.",
        },
      ],
      inScope: [
        "ReAct observe-plan-act orchestration loop",
        "Firecracker/gVisor MicroVM per session (#104 sandbox patterns)",
        "Event-sourced agent state machine with replay",
        "Context management: scratchpad, truncation, tool output limits",
        "Tools: read/write files, shell, headless browser, git clone",
        "Multi-day persistence via workflow engine + MicroVM snapshots",
        "WebSocket/SSE streaming of thoughts and tool events to UI",
        "Multi-tenant isolation, egress filtering, per-session cost controls",
      ],
      outOfScope: [
        "Training foundation coding models",
        "Local IDE extension and Fast Apply (#109)",
        "General-purpose chat without sandbox (#108 alone)",
      ],
      assumptions: [
        "User provides git repo URL and task description via web UI",
        "Each session gets one dedicated MicroVM; no shared filesystem between tenants",
        "LLM API via managed gateway (#108); agent never holds provider API keys",
        "Enterprise customers may require Kafka audit trail of all tool calls",
      ],
    },
    probes: [
      {
        question: "Walk through one ReAct turn end to end.",
        answer:
          "Orchestrator loads scratchpad + last events from append-only log. OBSERVE: assemble context (pinned scratchpad, recent tool results, truncated history). PLAN: call #108 gateway with tool schemas; LLM returns thought + planned tool call(s). Stream thought to UI via WebSocket. ACT: dispatch tool to MicroVM agent-sidecar over vsock; cap output (8K stdout, spill rest to blob store). Append ToolCallStarted/Completed events. REFLECT: if tests pass and PR opened, emit SessionCompleted; else loop. Max retries per error class (3) before escalating to FAILED.",
        level: "senior",
      },
      {
        question: "Why MicroVMs instead of Docker containers?",
        answer:
          "Agent runs arbitrary LLM-generated shell — equivalent to malicious untrusted code (#104). Firecracker MicroVMs provide KVM hardware virtualization with <125ms boot; kernel attack surface is tiny vs shared-host containers. gVisor is an alternative (syscall interception) with faster density but different threat model. Per-session VM means blast radius is one tenant workspace; destroy VM on session end. Pre-warm VM pool for p99 provision < 2s.",
        level: "senior",
      },
      {
        question: "How do you persist a session across days?",
        answer:
          "Dual persistence: (1) Event log is source of truth — every LLM turn, tool call, state transition appended (#103 Temporal history pattern; #19 lifecycle events). On resume, worker replays events to rebuild orchestrator state. (2) MicroVM snapshot (memory + disk) to S3 on idle timeout — avoids re-cloning 5GB repos. Snapshot is optimization; if corrupt, replay events + git_clone again. Long-running orchestration delegated to Temporal (#103): durable timers for idle, retry policies for LLM 429s.",
        level: "staff",
      },
      {
        question: "Context window is full after 30 tool calls. What do you do?",
        answer:
          "Scratchpad is always pinned: plan summary, key file paths, last error signature, current branch. Older tool outputs replaced with 1-line summaries; full output in blob store addressable by ref. Summarize turns 1–20 with cheap model into scratchpad.key_facts, drop raw messages. Never truncate latest failing test stderr. Tool design enforces limits: read_file max 500 lines, grep instead of cat. Interview tip: autonomous agents fail without aggressive context discipline — unlike #109 where user can point at files.",
        level: "senior",
      },
      {
        question: "How do you prevent one tenant from exhausting sandbox fleet or LLM budget?",
        answer:
          "Per-tenant quotas: max concurrent sessions, max tokens/day, max wall-clock hours. Session-level hard cap enforced by orchestrator — gateway returns 402 when exceeded. Sandbox scheduler uses weighted fair queue across tenants. Alert on single tenant > 20% fleet. Egress proxy rate-limits outbound git/npm. Optional: spot/preemptible VMs for free tier with checkpoint resume.",
        level: "staff",
      },
      {
        question: "Network egress from the sandbox — how is it secured?",
        answer:
          "Default deny. All outbound traffic via tenant-aware egress proxy. Allowlist: github.com, npm registry, PyPI, docs CDNs. Block metadata endpoints (169.254.169.254), internal RFC1918 ranges, and crypto mining pools. Browser tool uses same proxy. Per-tenant credential injection for private git (short-lived token, scoped to repo). Log every egress attempt to optional Kafka audit topic.",
        level: "staff",
      },
      {
        question: "When would you add optional docs RAG (#111)?",
        answer:
          "When agent frequently hallucinates framework APIs (e.g., internal SDK, obscure Terraform provider). search_docs tool queries tenant-scoped vector index (#113) over uploaded docs — not the whole internet. Keep optional: cloning repo + reading source is often sufficient. RAG adds latency (~200ms) and ingest cost; enable per session flag. Cross-link: #111 owns chunking/ACL; #113 stores vectors; agent only calls search_docs API.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1 — Synchronous sandbox agent",
        description:
          "Single-region API spins Docker container per session, synchronous ReAct loop, SSE stream, 1-hour max duration. No snapshots.",
        components: ["API", "Container sandbox", "LLM API", "SSE"],
        trigger: "Sessions exceed 1 hour; container escapes are unacceptable at scale",
      },
      {
        phase: "Phase 2 — MicroVM fleet + event sourcing",
        description:
          "Firecracker per session (#104). Append-only event log. Scratchpad context manager. Temporal for durable orchestration (#103).",
        components: ["MicroVM pool", "Event store", "Temporal workflows", "Context manager"],
        trigger: "Multi-day tasks, pause/resume, enterprise audit requirements",
      },
      {
        phase: "Phase 3 — Multi-tenant platform",
        description:
          "Per-tenant quotas, egress proxy, snapshot tiering, optional Kafka audit, optional #111 docs RAG, cross-region snapshot replication.",
        components: ["Egress proxy", "Quota service", "Kafka audit", "Snapshot GC", "Docs RAG"],
        trigger: "50K teams, compliance (SOC2), cost attribution per engineering org",
      },
    ],
    operational: {
      slos: [
        {
          metric: "MicroVM provision p99",
          target: "< 2s",
          rationale: "User sees 'Agent starting...' — long waits feel broken",
        },
        {
          metric: "Thought stream latency (LLM → UI)",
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
        "LLM tokens (dominant — 12K × 40 turns × $/M)",
        "MicroVM fleet RAM-hours (20K × 4GB)",
        "Snapshot S3 storage and egress",
        "Optional Kafka audit retention",
      ],
      multiRegion:
        "Control plane multi-region active-active. Sandbox fleet regional (data residency). Snapshots replicate within region; cross-region only for enterprise DR. LLM calls route to nearest #108 gateway region.",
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
          <p>Start by asking your interviewer how this differs from a local IDE copilot (#109). Clarify autonomous execution in an isolated MicroVM, multi-day persistence, and whether the agent runs unsupervised without per-step approval.</p>
          <ul>
          <li>
            <strong>Autonomous task execution</strong>: User describes a goal (e.g., fix bug, add feature, open PR);
            agent plans and executes without per-step approval — the cloud counterpart to the local HitL copilot in{" "}
            <strong>#109</strong>.
          </li>
          <li>
            <strong>Isolated cloud sandbox</strong>: Each session runs in a dedicated MicroVM with full dev
            environment: git clone, read/write files, shell, and headless browser — reuse isolation patterns from{" "}
            <strong>#104</strong> (Firecracker / gVisor).
          </li>
          <li>
            <strong>ReAct loop</strong>: Observe repository state and tool results → plan next steps → act via tools →
            reflect until done or budget exhausted.
          </li>
          <li>
            <strong>Multi-day persistence</strong>: Pause idle sessions, snapshot VM disk, resume days later with
            event replay — durable orchestration via <strong>#103 Temporal</strong>-style workflows.
          </li>
          <li>
            <strong>Live streaming UI</strong>: WebSocket/SSE stream of agent thoughts, tool calls, and file diffs to
            a web dashboard (not an IDE extension).
          </li>
          <li>
            <strong>Optional docs retrieval</strong>: <strong>#111</strong> RAG for framework/internal docs when repo
            alone is insufficient.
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
          <p>Your interviewer will stress-test MicroVM isolation and default-deny egress — the agent runs arbitrary LLM-generated shell without human approval. Sandbox fleet RAM and LLM token spend usually dominate cost; model routing through #108 is your primary spend lever.</p>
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
            <strong>Cost governance</strong>: Per-session token and wall-clock budgets enforced at{" "}
            <strong>#108 LLM gateway</strong>; per-tenant concurrent session caps.
          </li>
          <li>
            <strong>Auditability</strong>: Append-only event log per session; optional Kafka fan-out for compliance
            replay of every tool invocation.
          </li>
          <li>
            <strong>Availability</strong>: Session state survives orchestrator crashes via event sourcing (
            <strong>#19</strong> lifecycle event pattern).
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
          <p>Sandbox fleet RAM and LLM token volume are your two dominant cost lines — run this math before sizing the control plane. Concurrent sessions × average turns × tokens per turn tells you gateway throughput; MicroVM count tells you infra spend.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Sandbox fleet dominates infra cost: 20K concurrent MicroVMs × 4 GB ≈ 80 TB RAM. Pre-warmed pools and
            aggressive idle pause (snapshot + terminate VM) keep average occupancy closer to 30–40% of peak. LLM cost
            still exceeds compute: 200K sessions/day × 40 turns × 12K tokens ≈ 96B tokens/day — model routing (Sonnet
            for coding, Haiku for summarization/truncation) cuts spend 30–50%. Event store at ~500 events/sec is modest
            PostgreSQL/Cassandra workload; snapshot storage grows with paused sessions (~60 TB/month at given assumptions).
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
            Open with the contrast to <strong>#109</strong>: local copilot has filesystem and LSP fidelity; cloud agent trades that for safety and autonomy in a disposable MicroVM. The user describes a task; the agent plans and executes without per-step approval.
          </p>
          <p>
            The control plane owns orchestration, billing, and streaming; the data plane is an ephemeral dev environment the LLM controls through a narrow tool API. Every model call routes through <strong>#108</strong>; the orchestrator never holds provider keys.
          </p>
          <p>
            I draw three layers: session API and stream gateway, ReAct orchestrator with event-sourced state, and a per-session Firecracker VM with a tool sidecar. Persistence is dual — append-only events as source of truth (#19, #103), VM snapshots as a latency optimization on resume.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Say: &quot;This is not remote desktop copilot — isolation and multi-day persistence are the hard parts.&quot; If they ask about context limits, pivot to scratchpad pinning and tool output caps before mentioning model choice.</p>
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
          <p>Next we walk through each box. The ReAct loop and context manager are where autonomous agents succeed or fail — interviewers probe both before sandbox hardware details.</p>
          <section>
            <p>Each turn is idempotent: state derives from the event log, thoughts stream immediately, tool execution may take minutes.</p>
            <h3>1. ReAct Loop: Observe → Plan → Act ⭐</h3>
            <p>
              The orchestrator implements a durable ReAct cycle. Each iteration is idempotent: state is derived from
              the event log, not mutable in-memory fields alone. Thoughts stream to the UI immediately; tool execution
              may take seconds to minutes.
            </p>
            <AsciiDiagram diagram={reactLoopAscii} />
            <CodeBlock language="text" code={agentSystemPrompt} />
          </section>

          <section>
            <p>Agent-generated shell is untrusted — Firecracker MicroVMs (#104) give hardware isolation that shared containers cannot match at this threat model.</p>
            <h3>2. MicroVM Sandbox Fleet (#104 patterns)</h3>
            <p>
              Agent-generated shell is untrusted — same threat model as LeetCode submissions. Use Firecracker MicroVMs
              (or gVisor for higher density) with per-session <code>/workspace</code>, injected git credentials, and
              no host mounts.
            </p>
            <ul>
              <li>
                <strong>Provisioning</strong>: Scheduler assigns VM from warm pool; clone repo via{" "}
                <code>git_clone</code> tool; install language runtimes from cached layer.
              </li>
              <li>
                <strong>Tool sidecar</strong>: Lightweight agent inside VM receives gRPC/vsock commands — read_file,
                write_file, shell — and returns capped output.
              </li>
              <li>
                <strong>Browser</strong>: Headless Chromium for CI logs, issue trackers, or docs; screenshots stored as
                blob refs, not raw pixels in LLM context.
              </li>
              <li>
                <strong>Teardown</strong>: On COMPLETED/FAILED/CANCELLED, destroy VM; retain event log and optional
                snapshot for audit window (7–30 days).
              </li>
            </ul>
          </section>

          <section>
            <p>Every transition appends to an immutable event log — the log is the state machine, not mutable in-memory fields alone.</p>
            <h3>3. Event-Sourced State Machine (#19, #103)</h3>
            <p>
              Every transition — session created, VM provisioned, LLM turn, tool result, idle pause, resume — appends an
              immutable event. The log <em>is</em> the state machine, analogous to ride lifecycle events in{" "}
              <strong>#19</strong> and workflow history in <strong>#103 Temporal</strong>.
            </p>
            <AsciiDiagram diagram={snapshotAscii} />
            <ul>
              <li>
                <strong>Replay</strong>: New orchestrator worker crashes mid-session → replay events, rebuild scratchpad,
                reattach to live or restored VM.
              </li>
              <li>
                <strong>Temporal integration</strong>: Long idle timers, LLM retry with backoff, and human
                &quot;cancel session&quot; signals map cleanly to durable workflows.
              </li>
              <li>
                <strong>Snapshots</strong>: Checkpoint disk (not a substitute for events) for fast resume; store in S3
                with <code>event_id_at_snapshot</code> for causal consistency.
              </li>
            </ul>
          </section>

          <section>
            <p>Autonomous agents burn context fast — a pinned scratchpad and aggressive truncation are not optional optimizations.</p>
            <h3>4. Context Management ⭐</h3>
            <p>
              Autonomous agents burn context fast — 40+ tool calls per session is normal. Without discipline, the model
              forgets the plan. A pinned <strong>scratchpad</strong> (plan + key facts) survives truncation passes.
            </p>
            <CodeBlock language="text" code={contextTruncationPolicy} />
            <ul>
              <li>
                <strong>Scratchpad</strong>: LLM updates <code>plan_summary</code> and <code>key_facts</code> each turn;
                orchestrator enforces max size (2K tokens).
              </li>
              <li>
                <strong>Tool output caps</strong>: Large stdout spills to blob store; LLM sees preview + ref. Forces
                agent to use <code>grep</code> and targeted <code>read_file</code> ranges.
              </li>
              <li>
                <strong>Summarization pass</strong>: Cheap model compresses old turns into scratchpad before dropping
                them — same role Haiku plays in #109&apos;s context pruning, but automated.
              </li>
            </ul>
          </section>

          <section>
            <p>Users watch the agent work for minutes or hours — SSE/WebSocket push beats polling for perceived liveness.</p>
            <h3>5. Streaming to UI (WebSocket / SSE)</h3>
            <p>
              Users watch the agent work over minutes or hours. Push beats poll: open SSE or WebSocket on session
              create; gateway fans out events from orchestrator via Redis pub/sub.
            </p>
            <ul>
              <li>
                <strong>Event types</strong>: <code>thought</code>, <code>tool_call</code>, <code>tool_result</code>,{" "}
                <code>file_diff</code>, <code>state</code>, <code>completed</code>.
              </li>
              <li>
                <strong>Reconnect</strong>: Client sends <code>Last-Event-ID</code>; server replays missed events from
                short TTL buffer (Redis stream, 1 hour).
              </li>
              <li>
                <strong>Backpressure</strong>: Thought tokens batched every 50ms to avoid flooding mobile clients.
              </li>
            </ul>
          </section>

          <section>
            <p>One tenant must not exhaust the sandbox fleet or LLM budget — quotas and egress allowlists are product requirements, not ops nice-to-haves.</p>
            <h3>6. Multi-Tenant Isolation &amp; Cost Controls</h3>
            <ul>
              <li>
                <strong>Tenant boundary</strong>: <code>tenant_id</code> on every session; scheduler never co-locates
                two tenants on same VM; API keys scoped to org.
              </li>
              <li>
                <strong>Quotas</strong>: Max concurrent sessions, daily tokens, snapshot GB — enforced before VM
                provision.
              </li>
              <li>
                <strong>Egress proxy</strong>: Allowlist per tenant tier; block lateral movement to cloud metadata APIs.
              </li>
              <li>
                <strong>Optional Kafka audit</strong>: Fan-out <code>ToolCallCompleted</code> events for SIEM; not on hot
                path — async producer with at-least-once delivery.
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
          <p>Session create returns a stream URL immediately — clients open SSE/WebSocket before the MicroVM finishes provisioning. Budget caps on the create request are enforced by the orchestrator and #108 gateway together.</p>
          <section>
            <h3>Create Session</h3>
            <CodeBlock language="http" code={createSessionApi} />
          </section>
          <section>
            <h3>Stream Session Events (SSE)</h3>
            <CodeBlock language="http" code={sseStreamExample} />
          </section>
          <section>
            <h3>Tool Dispatch (internal, orchestrator → VM sidecar)</h3>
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
            Event-sourced tables are the core. Scratchpad is materialized state updated each turn. Snapshots are
            blob metadata only — bytes live in S3.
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
                  "Temporal/workflow worker replays event log; idempotent tool calls use dedup keys; resume from last completed event.",
              },
              {
                "Failure Case": "MicroVM OOM during npm install",
                "System Solution Design":
                  "Sidecar catches OOM; return truncated error to LLM; orchestrator may retry with NODE_OPTIONS=--max-old-space-size or suggest incremental install.",
              },
              {
                "Failure Case": "LLM rate limit (429)",
                "System Solution Design":
                  "Exponential backoff via #108 gateway queue; emit 'waiting for model' state event; do not count backoff time against wall-clock budget.",
              },
              {
                "Failure Case": "Context overflow despite truncation",
                "System Solution Design":
                  "Emergency summarize-all-old-turns pass; if still over, fail gracefully with partial PR and summary for human takeover.",
              },
              {
                "Failure Case": "Snapshot restore corruption",
                "System Solution Design":
                  "Fall back to event replay + fresh git_clone; slower but correct; alert if restore failure rate > 0.1%.",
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
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>contrast: #109 local HitL copilot (LSP, Fast Apply,… (5 min)</li>
                <li>ReAct loop: observe</li>
                <li>plan</li>
                <li>act</li>
                <li>reflect; event… (6 min)</li>
                <li>Sandbox: Firecracker per session (#104); why not… (5 min)</li>
                <li>Persistence: event log + Temporal (#103) + optional VM… (5 min)</li>
                <li>Context: scratchpad pinned; tool output caps;… (4 min)</li>
              </ul>
            </li>
              <li>
                Open with contrast: <strong>#109</strong> local HitL copilot (LSP, Fast Apply, shadow workspace) vs{" "}
                <strong>#114</strong> cloud autonomous agent (MicroVM, unsupervised, multi-day).
              </li>
              <li>Draw ReAct loop: observe → plan → act → reflect; event append per step.</li>
              <li>Sandbox: Firecracker per session (#104); why not Docker alone for arbitrary shell.</li>
              <li>Persistence: event log + Temporal (#103) + optional VM snapshot; replay on resume.</li>
              <li>Context: scratchpad pinned; tool output caps; summarize old turns — autonomous agents die without this.</li>
              <li>Streaming: SSE/WebSocket for thoughts and tool events; Redis fan-out.</li>
              <li>Security: egress allowlist, tenant isolation, per-session budgets via #108 gateway.</li>
              <li>Optional: Kafka audit trail; #111 docs RAG for framework hallucinations.</li>
              <li>Common pitfall: treating cloud agent like #109 with a remote desktop — isolation and persistence are the hard parts.</li>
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
            <h3>Cloud Autonomous (#114) vs Local Copilot (#109)</h3>
            <p>
              <strong>#109</strong> wins on environment fidelity: uncommitted local changes, private VPNs, active dev
              servers, sub-100ms Fast Apply. <strong>#114</strong> wins on safety and autonomy: destructive commands
              stay inside a disposable MicroVM; agent can run for hours without user attention. Trade-off: cloud agent
              must git-clone and cannot see local-only state — tasks must be expressible against remote repos.
            </p>
          </section>
          <section>
            <h3>Firecracker vs gVisor vs Containers</h3>
            <p>
              Firecracker: strongest isolation, ~125ms boot, lower density. gVisor: syscall interception, faster
              churn, Google-scale proven. Containers: highest density but unacceptable for arbitrary LLM shell — cite
              #104 kernel-escape risk. Interview answer: Firecracker default; gVisor for cost-sensitive batch tier.
            </p>
          </section>
          <section>
            <h3>Event Log vs Snapshot-Only Checkpointing</h3>
            <p>
              Snapshots alone cannot reconstruct <em>why</em> the agent chose a path — bad for audit and replay debugging.
              Events alone can resume logic but re-cloning large repos is slow. Production uses both: events as source of
              truth (#19, #103), snapshots as latency optimization.
            </p>
          </section>
          <section>
            <h3>Sync vs Async Audit (Kafka)</h3>
            <p>
              Synchronous audit on every tool call adds 10–30ms and couples availability to Kafka. Default: append to
              PostgreSQL event store (durable), async Kafka fan-out for enterprise SIEM. Sync only for regulated tenants
              with compliance SLA.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
