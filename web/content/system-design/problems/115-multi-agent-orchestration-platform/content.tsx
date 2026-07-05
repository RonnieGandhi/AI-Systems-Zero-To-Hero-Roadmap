import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, stateGraphAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const supervisorSystemPrompt = `System: You are the supervisor router for a multi-agent workflow.
You read the shared graph state and decide which specialized worker runs next.

Shared state (authoritative):
  task: string
  artifacts: {type, content_ref, producer_agent}[]
  open_questions: string[]
  budget: {tokens_remaining, usd_remaining, wall_clock_deadline}
  hitl_pending: boolean

Available next nodes:
  - researcher  — web search, #111 RAG, summarize sources
  - coder       — draft/edit documents; may invoke #114 sandbox for code
  - reviewer    — policy check, redline, compliance flags
  - human_gate  — pause until operator approves (required before external send)
  - END         — task complete; emit final artifact

Rules:
  - Never route to coder until researcher has at least one cited source (unless task is code-only).
  - Route to human_gate before any action with external side effects (email, PR merge, API write).
  - If budget.tokens_remaining < 10%: prefer reviewer summary + END over more research.
  - Output JSON only: {"next_node": "...", "reason": "...", "state_patch": {...}}`;

const createRunApi = `POST /api/v1/graph-runs
Authorization: Bearer <token>
Content-Type: application/json
Idempotency-Key: run-create-7f3a

{
  "graph_id": "memo-with-legal-review-v2",
  "input": {
    "task": "Research ACME Q3 earnings and draft an investor memo",
    "constraints": ["cite all figures", "no forward-looking statements without disclaimer"]
  },
  "budget": {
    "max_tokens": 200000,
    "max_usd": 12.00,
    "max_wall_clock_minutes": 90
  },
  "checkpoint_policy": {
    "every_n_steps": 5,
    "on_hitl": true
  },
  "options": {
    "enable_rag": true,
    "enable_sandbox": false
  }
}

Response: 201 Created
{
  "run_id": "grun_9x2k4m",
  "status": "RUNNING",
  "stream_url": "wss://orchestrator.example.com/v1/runs/grun_9x2k4m/stream"
}`;

const sseStreamExample = `GET /api/v1/graph-runs/grun_9x2k4m/stream
Authorization: Bearer <token>
Accept: text/event-stream

HTTP/1.1 200 OK
Content-Type: text/event-stream

event: node_started
data: {"step": 3, "node": "researcher", "budget": {"tokens_used": 18400}}

event: state_patch
data: {"artifacts_added": [{"type": "research_brief", "ref": "blob://art_3f2"}], "open_questions": []}

event: checkpoint
data: {"checkpoint_id": "ckpt_5", "step": 5, "state_hash": "sha256:..."}

event: hitl_required
data: {"gate": "legal_review", "preview_ref": "blob://memo_draft_v2", "expires_at": "..."}

event: node_completed
data: {"step": 7, "node": "reviewer", "latency_ms": 4200, "tokens": 6200}

event: completed
data: {"status": "COMPLETED", "final_artifact_ref": "blob://memo_final", "cost_usd": 4.82}`;

const graphStateSchema = `-- Shared graph state + durable checkpoints (#19 event log, #103 workflow history)

CREATE TABLE graph_runs (
    run_id           UUID PRIMARY KEY,
    tenant_id        UUID NOT NULL,
    graph_id         TEXT NOT NULL,
    status           TEXT NOT NULL,          -- RUNNING, WAITING_HITL, COMPLETED, FAILED
    input            JSONB NOT NULL,
    budget           JSONB NOT NULL,
    created_at       TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE graph_checkpoints (
    run_id           UUID NOT NULL,
    checkpoint_id    BIGINT NOT NULL,        -- monotonic per run
    step             INT NOT NULL,
    node             TEXT,                   -- last completed node
    state_blob       JSONB NOT NULL,         -- full shared state snapshot
    state_hash       TEXT NOT NULL,
    created_at       TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (run_id, checkpoint_id)
);

CREATE TABLE graph_events (
    run_id           UUID NOT NULL,
    event_id         BIGINT NOT NULL,
    event_type       TEXT NOT NULL,          -- NodeStarted, StatePatched, HitlSignaled, ...
    payload          JSONB NOT NULL,
    idempotency_key  TEXT UNIQUE,            -- #34 exactly-once side effects
    created_at       TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (run_id, event_id)
);

CREATE TABLE hitl_approvals (
    run_id           UUID NOT NULL,
    gate_id          TEXT NOT NULL,
    status           TEXT NOT NULL,          -- PENDING, APPROVED, REJECTED
    reviewer_id      UUID,
    decided_at       TIMESTAMPTZ,
    PRIMARY KEY (run_id, gate_id)
);`;

const nodeBudgetPolicy = `Per-node cost/latency budgets (enforced before dispatch):

Node            Max tokens   Max latency   Model tier (via #108)
────────────────────────────────────────────────────────────────
supervisor      4K           3s p95        fast router (Haiku/GPT-4o-mini)
researcher      32K          60s p95        Sonnet + tool calls
coder           48K          120s p95       Sonnet; #114 sandbox billed separately
reviewer        16K          30s p95        Sonnet or dedicated compliance model
human_gate      0            24h SLA       no LLM — Temporal timer (#103)

Global run budget is waterfall: child nodes cannot exceed run.tokens_remaining.
On breach: supervisor forced-routes to END with partial artifact + budget_exhausted flag.

Checkpoint every N=5 steps (configurable):
  - Persist full shared state to graph_checkpoints
  - Append GraphCheckpointCreated to graph_events (#19 append-only)
  - Temporal activity completes → worker crash resumes from last checkpoint
  - N too low: write amplification; N too high: replay cost on failure`;

const capacityRows = [
  { metric: "Enterprise tenants", calculation: "Given", value: "5K" },
  { metric: "Concurrent graph runs (peak)", calculation: "Given", value: "10K" },
  { metric: "Graph runs started / day", calculation: "Given", value: "500K" },
  { metric: "Avg nodes executed per run", calculation: "Given", value: "12" },
  { metric: "Supervisor routing turns per run", calculation: "Given", value: "8" },
  { metric: "LLM tokens per node (avg)", calculation: "Given", value: "8K" },
  { metric: "Peak LLM tokens / sec", calculation: "10K runs × 0.3 node/min × 8K", value: "~400K tokens/s" },
  { metric: "Checkpoint writes / sec", calculation: "10K × 0.3 node/min ÷ 5 steps", value: "~600 writes/s" },
  { metric: "Shared state size (avg)", calculation: "Given", value: "64 KB JSON" },
  { metric: "Checkpoint storage / month", calculation: "500K runs × 2.4 ckpts × 64 KB", value: "~73 GB (hot); S3 tier for history" },
  { metric: "HitL waits concurrently", calculation: "10% of peak runs", value: "~1K Temporal signals pending" },
  { metric: "Message bus throughput", calculation: "10K runs × 3 events/node × 12 nodes / hr", value: "~100K events/min (#17)" },
];

const commonApiErrors = buildApiErrors(
  ["realtime", "queue"],
  [
    "402 Payment Required: run budget exhausted; increase max_usd or abort",
    "412 Precondition Failed: graph run waiting on HitL gate; approve or reject first",
  ],
);

export const content: ProblemContent = {
  slug: "115-multi-agent-orchestration-platform",
  stars: 5,
  category: "ai-applied-systems",
  difficulty: "hard",
  companies: ["OpenAI", "Anthropic", "Google", "Microsoft", "LangChain"],
  apiErrorDomains: ["realtime", "queue"],
  customApiErrors: [
    "402 Payment Required: run budget exhausted; increase max_usd or abort",
    "412 Precondition Failed: graph run waiting on HitL gate; approve or reject first",
  ],
  relatedConcepts: [
    "19-event-sourcing-and-cqrs",
    "34-idempotency-and-exactly-once-effects",
    "17-message-queues-fundamentals",
  ],
  seniorDepth: {
    slug: "115-multi-agent-orchestration-platform",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "LangGraph-style state graph: supervisor routes to researcher/coder/reviewer; shared state store; #108 gateway for all LLM calls; SSE stream.",
      arch50:
        "Temporal (#103) durable execution, checkpoint every N steps, per-node token/latency budgets, HitL gates with signals, idempotent tool dispatch (#34).",
      arch75:
        "Staff: shared state vs message passing trade-off; 10K concurrent runs sharding; contrast #114 single-agent ReAct vs multi-agent graph; #111/#113 tool integration; queue backpressure (#17).",
    },
    preamble: {
      prompt:
        "Design a multi-agent orchestration platform (LangGraph / supervisor-worker) for 5K enterprise tenants, 10K concurrent graph runs, specialized agents (researcher, coder, reviewer), human-in-the-loop checkpoints, durable execution with checkpointing every N steps, and strict per-node cost/latency budgets — integrating with an LLM gateway (#108), optional RAG (#111), vector search (#113), and cloud sandboxes (#114).",
      clarifyingQuestions: [
        {
          question: "How is this different from #114 (autonomous cloud coding agent)?",
          why: "#114 is a single ReAct loop in one MicroVM. #115 coordinates multiple specialized agents via an explicit state graph, shared state, and supervisor routing — closer to LangGraph / AutoGen orchestration.",
        },
        {
          question: "Shared state store or message passing between agents?",
          why: "Core design fork. Shared state enables any agent to read full context; message passing scales better but loses global view. Production hybrids: authoritative shared state + append-only event log (#19).",
        },
        {
          question: "Where does durable execution live?",
          why: "Graph runs span minutes to days (HitL waits). Requires #103 Temporal workflows for timers, retries, and crash recovery — not an in-memory asyncio loop.",
        },
        {
          question: "What triggers human-in-the-loop?",
          why: "Regulated workflows need approval before external side effects. HitL is a graph node that blocks until Temporal receives an approve/reject signal.",
        },
        {
          question: "How are cost and latency controlled per node?",
          why: "Multi-agent graphs burn tokens fast. Each node type gets budget caps enforced at #108 gateway; supervisor must route to END when global budget is low.",
        },
      ],
      inScope: [
        "Supervisor-worker state graph execution (LangGraph-style)",
        "Specialized agents: researcher, coder, reviewer with tool routing",
        "Authoritative shared state store + append-only graph events (#19)",
        "Graph checkpointing every N steps with resume on worker crash",
        "Durable orchestration via #103 Temporal workflows",
        "Human-in-the-loop gates with approve/reject signals",
        "Per-node and per-run token/USD/latency budgets via #108",
        "SSE/WebSocket streaming of node transitions and state patches",
        "Integration hooks: #111 RAG, #113 vectors, #114 sandbox",
      ],
      outOfScope: [
        "Training foundation models or fine-tuning agent policies",
        "Building a general IDE copilot (#109 local HitL editing)",
        "Defining the LLM gateway itself (#108) — consume it as dependency",
        "Authoring UI for graph DSL (assume graphs pre-registered)",
      ],
      assumptions: [
        "Tenants register graph definitions (nodes, edges, HitL gates) via admin API",
        "All LLM inference routes through #108; orchestrator holds no provider keys",
        "Tool calls that mutate external systems require HitL unless tenant disables gates",
        "Checkpoint store is strongly consistent per run_id; cross-run analytics async",
      ],
    },
    probes: [
      {
        question: "Walk through one supervisor routing cycle.",
        answer:
          "Worker loads shared state from latest checkpoint (or run start). SUPERVISOR node calls #108 with compact state summary + routing schema. LLM returns next_node + state_patch. Runtime validates patch (schema, ACL), merges into shared state, appends StatePatched event (#19). Tool router dispatches to researcher/coder/reviewer activity — each an idempotent Temporal activity with idempotency_key (#34). On completion, worker increments step counter; if step % N == 0, persist checkpoint. Supervisor runs again until END or budget exhausted. Stream node_started/node_completed to UI via SSE.",
        level: "senior",
      },
      {
        question: "Shared state store vs message passing — when do you pick each?",
        answer:
          "Shared state wins when agents need the same artifacts (memo draft, citations, review comments) and supervisor must see global progress — typical LangGraph pattern. Message passing wins at very high fan-out (100+ micro-agents) or strict isolation between teams. Production hybrid: Redis/PostgreSQL holds authoritative JSON state; agents also emit domain events to Kafka (#17) for audit and async consumers. Never rely on chat transcript alone — it grows unbounded and hides structured fields. Interview tip: cite #19 materialized view from event log for state rebuild.",
        level: "staff",
      },
      {
        question: "How do you checkpoint every N steps without killing throughput?",
        answer:
          "Checkpoint is async after activity success: write state_blob to PostgreSQL, upload large artifacts to blob store, append GraphCheckpointCreated. Default N=5 balances replay cost (~5 nodes re-executed on crash) vs write load (~600 checkpoints/sec at 10K runs). Use state_hash to skip no-op writes. Temporal activity heartbeats during long researcher tool chains. For read-heavy state, diff patches instead of full snapshot when state > 256 KB. Cold checkpoints to S3 after run completes; hot store retains last 3 per active run.",
        level: "senior",
      },
      {
        question: "How does human-in-the-loop work with Temporal (#103)?",
        answer:
          "HitL gate is a graph node mapped to workflow.awaitCondition or signal handler. Runtime sets status WAITING_HITL, streams hitl_required event with preview_ref, starts timer (24h SLA). UI calls POST /runs/{id}/hitl/{gate}/approve with Idempotency-Key. Signal unblocks workflow; supervisor routes based on approve/reject. Reject may loop to coder with reviewer comments in state_patch. Critical: external side effects (send email, merge PR) only in activities after HitL approved — activities use idempotency keys (#34) so duplicate signals do not double-send.",
        level: "staff",
      },
      {
        question: "How do you enforce per-node cost and latency budgets?",
        answer:
          "Pre-dispatch: orchestrator checks run.tokens_remaining and node-type ceiling (see node budget table). #108 gateway enforces hard stop — returns 402 when exceeded. Per-node latency: Temporal start-to-close timeout per activity type; on timeout, supervisor gets ToolTimeout event and may retry once with smaller scope or route to END. Emit cost report per node in completed event for tenant dashboards. Supervisor system prompt biased to END when budget < 10%. Optional: downgrade model tier dynamically (Sonnet → Haiku) for reviewer summarization only.",
        level: "senior",
      },
      {
        question: "How do researcher, coder, and reviewer share tools without chaos?",
        answer:
          "Tool router exposes allowlisted tools per agent role: researcher → web_search, #111 retrieve, read_blob; coder → write_blob, optional #114 sandbox session; reviewer → policy_check, diff_artifacts (no web). Supervisor cannot call tools directly — only routes. Sandboxed code execution delegates to #114 API (separate budget line item). RAG queries hit #111 which uses #113 internally — orchestrator passes tenant_id + ACL scope. Prevents reviewer from exfiltrating data via web_search.",
        level: "senior",
      },
      {
        question: "10K concurrent runs — how do you scale the runtime?",
        answer:
          "Shard runs by tenant_id hash across Temporal task queues (#103). Stateless graph executor workers scale horizontally; all coordination via checkpoint store + workflow. Shared state hot keys: partition Redis by run_id (one run never splits). LLM load dominates: #108 gateway global queue with fair scheduling across tenants. Message bus (#17) for fan-out telemetry — not on critical path. Cap concurrent researcher activities per tenant to prevent one graph from spawning 50 parallel searches. Pre-warm worker pool for p99 node dispatch < 500ms.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1 — Single-process graph executor",
        description:
          "In-memory LangGraph-style loop, one Postgres table for state, synchronous LLM calls via #108, SSE stream, no HitL, 1-hour max runs.",
        components: ["Graph API", "In-memory executor", "PostgreSQL state", "LLM gateway (#108)"],
        trigger: "Worker crashes lose runs; customers need approval gates and multi-day workflows",
      },
      {
        phase: "Phase 2 — Durable execution + checkpointing",
        description:
          "Temporal workflows (#103) per run. Checkpoint every N steps. Append-only graph_events (#19). HitL signals. Per-node budgets. Tool router to #111/#114.",
        components: ["Temporal", "Checkpoint store", "Event log", "HitL service", "Tool router"],
        trigger: "10K concurrent runs; compliance requires audit replay and exactly-once external effects (#34)",
      },
      {
        phase: "Phase 3 — Multi-tenant platform at scale",
        description:
          "Tenant-fair LLM scheduling, Kafka telemetry (#17), cross-region read replicas for checkpoints, graph versioning, cost attribution dashboards, optional #113 semantic cache for researcher.",
        components: ["Kafka bus", "Quota service", "Multi-region PG", "Graph registry", "Semantic cache"],
        trigger: "5K enterprises, SLO disputes, runaway token spend from supervisor loops",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Node dispatch p99 (excl. LLM)",
          target: "< 500ms",
          rationale: "Users perceive multi-agent flows as slow if routing overhead is visible",
        },
        {
          metric: "Checkpoint persist p99",
          target: "< 200ms",
          rationale: "Must not block next supervisor turn on critical path",
        },
        {
          metric: "SSE event latency (node → UI)",
          target: "< 300ms p95",
          rationale: "Operators watch graphs execute; stale UI erodes trust in HitL previews",
        },
        {
          metric: "HitL signal processing",
          target: "< 2s from approve click to resume",
          rationale: "Legal reviewers expect immediate continuation after approval",
        },
      ],
      incidents: [
        {
          scenario: "Supervisor infinite loop (researcher ↔ reviewer forever)",
          detection: "Same node pair > 6 times; token burn rate alert",
          mitigation: "Graph-level circuit breaker; force END with escalation flag; tenant graph version rollback",
        },
        {
          scenario: "Checkpoint store write saturation",
          detection: "Postgres replication lag; checkpoint p99 > 1s",
          mitigation: "Increase N dynamically; batch writes; spill to S3 async; read replicas for UI",
        },
        {
          scenario: "Duplicate external send after HitL approve double-click",
          detection: "Idempotency_key collision logs",
          mitigation: "#34 dedup at activity layer; UI disables button after first approve",
        },
        {
          scenario: "Temporal task queue backlog during peak",
          detection: "Schedule-to-start latency > 30s",
          mitigation: "Auto-scale workers; per-tenant concurrency caps; defer batch analytics graphs",
        },
      ],
      costDrivers: [
        "LLM tokens across supervisor + worker nodes (dominant)",
        "Researcher tool calls (#111 ingest/query, web search APIs)",
        "#114 sandbox minutes when coder node enabled",
        "Checkpoint + event storage retention",
        "Temporal workflow history storage for long HitL waits",
      ],
      multiRegion:
        "Control plane active-active. Temporal namespaces per region (runs pinned to tenant home region for data residency). Checkpoint store with regional PostgreSQL + cross-region async replica for DR. #108 gateway routes to nearest inference region. HitL UI must approve in same region as run state.",
    },
  } as any,
  title: "Design a Multi-Agent Orchestration Platform (LangGraph / Supervisor-Worker)",
  order: 115,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer how this differs from a single autonomous agent (#114). Clarify supervisor routing, human-in-the-loop gates, shared state vs message passing, and per-run token budgets before listing worker agent types.</p>
          <ul>
          <li>
            <strong>State-graph execution</strong>: Tenants run registered graphs (nodes + edges) in a
            LangGraph-style engine — supervisor decides the next node from shared state, not a fixed pipeline.
          </li>
          <li>
            <strong>Specialized worker agents</strong>: Tool router dispatches to <em>researcher</em> (web,{" "}
            <strong>#111</strong> RAG), <em>coder</em> (draft artifacts, optional <strong>#114</strong> sandbox), and{" "}
            <em>reviewer</em> (policy, redlines) — each with role-scoped tools.
          </li>
          <li>
            <strong>Shared state store</strong>: Authoritative JSON state (task, artifacts, budgets, open questions)
            merged via validated patches; append-only graph events for replay (<strong>#19</strong>).
          </li>
          <li>
            <strong>Human-in-the-loop checkpoints</strong>: Graph pauses at configured gates until an operator
            approves or rejects via UI — unlike unsupervised <strong>#114</strong> or local <strong>#109</strong>{" "}
            copilot loops.
          </li>
          <li>
            <strong>Durable runs</strong>: Multi-hour and multi-day execution with crash recovery via{" "}
            <strong>#103 Temporal</strong> workflows and checkpointing every N steps.
          </li>
          <li>
            <strong>Live observability</strong>: SSE/WebSocket stream of node transitions, state patches, checkpoints,
            and HitL prompts.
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
          <p>Your interviewer will stress-test LLM throughput through #108 at 400K tokens/sec peak and fair-queue across tenants. Checkpoint frequency, Temporal workflow history for multi-day HitL waits, and exactly-once side effects (#34) after approval are the staff-level probes.</p>
          <ul>
          <li>
            <strong>Scale</strong>: 10K concurrent graph runs; 500K runs/day across 5K tenants.
          </li>
          <li>
            <strong>Per-node budgets</strong>: Token, USD, and latency ceilings per node type enforced at{" "}
            <strong>#108 LLM gateway</strong>; global run budget waterfall.
          </li>
          <li>
            <strong>Exactly-once side effects</strong>: External writes (email, API mutations) use idempotency keys
            (<strong>#34</strong>) — especially after HitL approval.
          </li>
          <li>
            <strong>Auditability</strong>: Full replay from graph_events + checkpoints; optional Kafka fan-out (
            <strong>#17</strong>) for SIEM.
          </li>
          <li>
            <strong>Tenant isolation</strong>: State, tools, and RAG scopes partitioned by <code>tenant_id</code>; no
            cross-tenant artifact refs.
          </li>
          <li>
            <strong>Availability</strong>: Worker crash resumes from last checkpoint without re-running completed
            idempotent activities.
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
          <p>LLM tokens through #108 dominate — size gateway fair-queue before PostgreSQL. Checkpoint write rate and shared state blob size tell you whether every-N-steps checkpointing needs tuning per tenant.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            LLM throughput dominates: ~400K tokens/sec peak through <strong>#108</strong> — gateway fair-queue across
            tenants is mandatory. Checkpoint writes (~600/s) are modest PostgreSQL if state stays ~64 KB; artifact
            bytes live in blob store. Temporal handles ~10K long-lived workflows plus ~1K HitL waits concurrently;
            workflow history growth is a cost driver for 24h gates. Message bus at ~100K events/min is light Kafka
            workload for observability, not routing-critical path.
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
            Frame the problem as a state graph, not a fixed pipeline. Unlike <strong>#114</strong>&apos;s single ReAct loop in one sandbox, a <em>supervisor</em> LLM reads shared state and routes to specialized workers — researcher, coder, reviewer — in loops until the task completes or budget exhausts.
          </p>
          <p>
            The runtime persists authoritative shared state and checkpoints every N steps; durability delegates to <strong>#103 Temporal</strong> so multi-hour and multi-day runs survive worker crashes and HitL waits. All inference flows through <strong>#108</strong>; retrieval tools call <strong>#111</strong> / <strong>#113</strong> as needed.
          </p>
          <p>
            I draw three boxes: graph API and stream gateway, supervisor-worker executor with tool router, and checkpoint/event store. HitL gates are first-class graph nodes — regulated workflows pause until an operator approves external side effects.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Contrast with #114 early: &quot;Multi-agent adds supervisor routing overhead, but gives composable expertise and selective HitL.&quot; If they ask shared state vs messaging, defend authoritative JSON state plus append-only events (#19).</p>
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
          <p>Next we walk through each box. Supervisor routing and durable execution are the core — tool allowlists per role prevent privilege escalation by the LLM.</p>
          <section>
            <p>The graph is a state machine with loops — control returns to the supervisor after every worker completes.</p>
            <h3>1. Supervisor-Worker State Graph ⭐</h3>
            <p>
              The graph is a state machine, not a DAG batch job. After each worker completes, control returns to the
              supervisor node which decides the next hop — including loops (coder → reviewer → coder) and terminal END.
            </p>
            <AsciiDiagram diagram={stateGraphAscii} />
            <CodeBlock language="text" code={supervisorSystemPrompt} />
          </section>

          <section>
            <p>Shared state is the LangGraph default — one JSON document per run, patched after each node; Kafka complements for audit, not correctness.</p>
            <h3>2. Shared State vs Message Passing</h3>
            <p>
              <strong>Shared state</strong> (chosen default): one JSON document per run, patched after each node.
              Supervisor and workers read the same artifacts and budgets. Scales to ~256 KB per run comfortably.
            </p>
            <ul>
              <li>
                <strong>Pros</strong>: Simple mental model (LangGraph <code>StateGraph</code>); supervisor sees global
                picture; easy HitL previews.
              </li>
              <li>
                <strong>Cons</strong>: Hot-row writes per step; large artifacts stored as blob refs, not inline.
              </li>
              <li>
                <strong>Message passing complement</strong>: Append graph_events to Kafka (<strong>#17</strong>) for
                analytics; workers do not depend on Kafka for correctness.
              </li>
              <li>
                <strong>Replay</strong>: Rebuild state from events (<strong>#19</strong>) if checkpoint corrupt.
              </li>
            </ul>
          </section>

          <section>
            <p>Role-scoped tool allowlists prevent the reviewer from exfiltrating data via web search or spawning sandboxes.</p>
            <h3>3. Tool Router &amp; Specialized Agents</h3>
            <ul>
              <li>
                <strong>Researcher</strong>: <code>web_search</code>, <code>rag_query</code> (
                <strong>#111</strong> over <strong>#113</strong>), <code>summarize</code>. No write access to external
                systems.
              </li>
              <li>
                <strong>Coder</strong>: <code>write_artifact</code>, <code>edit_section</code>; optional{" "}
                <code>spawn_sandbox</code> delegating to <strong>#114</strong> for code execution tasks.
              </li>
              <li>
                <strong>Reviewer</strong>: <code>policy_check</code>, <code>redline</code>,{" "}
                <code>append_review_comments</code> into shared state — cannot invoke web or sandbox.
              </li>
              <li>
                <strong>Supervisor</strong>: routing only — no direct tool calls; prevents privilege escalation by LLM.
              </li>
            </ul>
          </section>

          <section>
            <p>Each graph run is one Temporal workflow — node executions are activities with timeouts, heartbeats, and idempotent side effects (#34).</p>
            <h3>4. Durable Execution (#103) &amp; Checkpointing ⭐</h3>
            <p>
              Each graph run maps to one Temporal workflow. Node executions are activities with timeouts, heartbeats,
              and retry policies. Checkpoint every N steps materializes state for fast resume.
            </p>
            <CodeBlock language="text" code={nodeBudgetPolicy} />
            <ul>
              <li>
                <strong>Workflow</strong>: Orchestrates supervisor → activity → checkpoint loop; survives process restarts.
              </li>
              <li>
                <strong>Activities</strong>: Idempotent where side effects exist (<strong>#34</strong> keys on tool
                calls).
              </li>
              <li>
                <strong>Signals</strong>: HitL approve/reject; cancel run; inject operator hint into state_patch.
              </li>
            </ul>
          </section>

          <section>
            <p>HitL is selective governance — unlike #109&apos;s continuous inline approval or #114&apos;s full autonomy.</p>
            <h3>5. Human-in-the-Loop Gates</h3>
            <p>
              HitL nodes block the workflow until a signal arrives. Contrast <strong>#109</strong> (human approves every
              edit inline) and <strong>#114</strong> (fully autonomous): here approval is a first-class graph node for
              regulated steps only.
            </p>
            <ul>
              <li>
                <strong>Triggers</strong>: Before external send, PR merge, or high-risk tool invocations.
              </li>
              <li>
                <strong>UI</strong>: Shows <code>preview_ref</code> from shared state; approve/reject calls signal API.
              </li>
              <li>
                <strong>Timeout</strong>: 24h default; escalate or fail run per tenant policy.
              </li>
            </ul>
          </section>

          <section>
            <p>Operators watch graphs execute — stale SSE erodes trust in HitL previews, so node transitions must stream within hundreds of milliseconds.</p>
            <h3>6. Streaming &amp; Observability</h3>
            <ul>
              <li>
                <strong>Events</strong>: <code>node_started</code>, <code>state_patch</code>, <code>checkpoint</code>,{" "}
                <code>hitl_required</code>, <code>node_completed</code>, <code>completed</code>.
              </li>
              <li>
                <strong>Reconnect</strong>: <code>Last-Event-ID</code> with Redis stream buffer (1h TTL).
              </li>
              <li>
                <strong>Cost attribution</strong>: Each <code>node_completed</code> carries tokens, usd, latency_ms for
                tenant billing.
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
          <p>Graph run create carries budget caps and checkpoint policy — the orchestrator enforces waterfall spend across supervisor and worker nodes. HitL approve/reject uses Idempotency-Key (#34) so double-clicks do not double-send.</p>
          <section>
            <h3>Create Graph Run</h3>
            <CodeBlock language="http" code={createRunApi} />
          </section>
          <section>
            <h3>Stream Run Events (SSE)</h3>
            <CodeBlock language="http" code={sseStreamExample} />
          </section>
          <section>
            <h3>HitL Approve / Reject</h3>
            <CodeBlock
              language="http"
              code={`POST /api/v1/graph-runs/grun_9x2k4m/hitl/legal_review/approve
Authorization: Bearer <token>
Idempotency-Key: hitl-approve-7f3a

{
  "comment": "Disclaimer added; approved for distribution"
}

Response: 200 OK
{
  "run_id": "grun_9x2k4m",
  "status": "RUNNING",
  "resumed_at": "2026-07-01T14:22:01Z"
}`}
            />
          </section>
          <section>
            <h3>Common API Errors</h3>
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
          <p>
            Graph runs own authoritative shared state in <code>graph_checkpoints</code>;{" "}
            <code>graph_events</code> is the append-only audit log (<strong>#19</strong>). HitL decisions are durable
            rows linked to Temporal signals.
          </p>
          <CodeBlock language="sql" code={graphStateSchema} />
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
                "Failure Case": "Graph executor worker crash mid-node",
                "System Solution Design":
                  "Temporal retries activity from last ack; if node completed, replay from checkpoint; idempotent tools skip duplicate side effects (#34).",
              },
              {
                "Failure Case": "Supervisor routes to invalid node",
                "System Solution Design":
                  "Schema validation rejects bad next_node; retry supervisor with error injected; fail run after 3 invalid routes.",
              },
              {
                "Failure Case": "Shared state patch conflict",
                "System Solution Design":
                  "Optimistic versioning on state_hash; reject stale patch; supervisor re-reads latest checkpoint.",
              },
              {
                "Failure Case": "LLM 429 from #108 gateway",
                "System Solution Design":
                  "Activity backoff; emit waiting event to UI; do not count backoff against node latency SLO.",
              },
              {
                "Failure Case": "HitL signal lost",
                "System Solution Design":
                  "Approve API is idempotent; Temporal signal dedup by Idempotency-Key; UI polls run status.",
              },
              {
                "Failure Case": "Checkpoint DB unavailable",
                "System Solution Design":
                  "Fail closed: pause new dispatches; in-flight activities complete; resume when store healthy; alert if lag > 60s.",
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
                <li>vs #114: multi-agent graph + supervisor vs single… (5 min)</li>
                <li>graph: supervisor</li>
                <li>researcher/coder/reviewer</li>
                <li>back… (6 min)</li>
                <li>Shared state store + event log (#19); why not… (5 min)</li>
                <li>Durable execution: #103 Temporal, checkpoint every N… (5 min)</li>
                <li>Per-node budgets at #108; global run waterfall;… (4 min)</li>
              </ul>
            </li>
              <li>
                Frame vs <strong>#114</strong>: multi-agent graph + supervisor vs single ReAct sandbox agent.
              </li>
              <li>
                Draw state graph: supervisor → researcher/coder/reviewer → back to supervisor; HitL as blocking node.
              </li>
              <li>Shared state store + event log (#19); why not chat-only history.</li>
              <li>Durable execution: #103 Temporal, checkpoint every N steps, resume story.</li>
              <li>Per-node budgets at #108; global run waterfall; supervisor forced END.</li>
              <li>HitL: Temporal signals, idempotent approve API (#34).</li>
              <li>Tool integration: #111 RAG, #113 vectors, #114 sandbox — role-scoped allowlists.</li>
              <li>Scale: 10K concurrent runs, shard by tenant, Kafka (#17) for telemetry only.</li>
              <li>
                Contrast <strong>#109</strong>: local IDE copilot is continuous HitL; platform HitL is selective graph
                gates.
              </li>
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
            <h3>Multi-Agent Graph (#115) vs Single Agent (#114)</h3>
            <p>
              <strong>#114</strong> optimizes for deep autonomous coding in one environment. <strong>#115</strong>{" "}
              optimizes for composable expertise and governance — researcher and reviewer can use different models,
              tools, and budgets. Trade-off: supervisor routing adds latency and token overhead; simple tasks should
              stay on a single-agent graph or #114 directly.
            </p>
          </section>
          <section>
            <h3>Shared State vs Pure Message Passing</h3>
            <p>
              Shared state simplifies supervisor reasoning and HitL previews but centralizes writes. Pure actor
              messaging scales horizontally for swarm patterns but makes global budget accounting harder. Hybrid
              (authoritative state + event bus) is the production answer for enterprise orchestration platforms.
            </p>
          </section>
          <section>
            <h3>Checkpoint Frequency (N)</h3>
            <p>
              Low N improves recovery RPO but amplifies DB writes. High N reduces cost but replays more LLM turns on
              crash (expensive). N=5 is a common default; dynamic N when state size &gt; 128 KB.
            </p>
          </section>
          <section>
            <h3>Sync HitL vs Always-Autonomous (#114)</h3>
            <p>
              Selective HitL gates add days of wall-clock time but unlock regulated workflows. Fully autonomous mode
              (skip gates) suits internal drafts; default-on gates for external communications. Product toggle per
              graph edge, not global flag.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
