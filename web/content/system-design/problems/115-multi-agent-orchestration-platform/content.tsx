import Link from "@/components/link";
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
  - researcher: web search, document RAG, summarize sources
  - coder: draft and edit documents, optional cloud sandbox execution
  - reviewer: policy check, redline, compliance flags
  - human_gate: pause until operator approves (required before external send)
  - END: task complete, emit final artifact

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
  "stream_url": "https://orchestrator.example.com/api/v1/graph-runs/grun_9x2k4m/stream"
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

const graphStateSchema = `-- Shared graph state and durable checkpoints (event log and workflow history)

CREATE TABLE graph_runs (
    run_id           UUID PRIMARY KEY,
    tenant_id        UUID NOT NULL,
    graph_id         TEXT NOT NULL,
    graph_version    TEXT NOT NULL,           -- immutable graph definition pinned for this run
    status           TEXT NOT NULL,          -- RUNNING, WAITING_HITL, COMPLETED, FAILED
    input            JSONB NOT NULL,
    budget           JSONB NOT NULL,
    state_version    BIGINT NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE graph_checkpoints (
    run_id           UUID NOT NULL,
    checkpoint_id    BIGINT NOT NULL,        -- monotonic per run
    step             INT NOT NULL,
    state_version    BIGINT NOT NULL,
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
    idempotency_key  TEXT,                   -- deduplicates effect attempts within a run
    created_at       TIMESTAMPTZ DEFAULT now(),
    PRIMARY KEY (run_id, event_id),
    UNIQUE (run_id, idempotency_key)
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

Node            Max tokens   Max latency   Model tier (via LLM Gateway)
────────────────────────────────────────────────────────────────────────
supervisor      4K           3s p95        fast router (Haiku / GPT-4o-mini)
researcher      32K          60s p95       Sonnet + tool calls
coder           48K          120s p95      Sonnet, cloud sandbox billed separately
reviewer        16K          30s p95       Sonnet or dedicated compliance model
human_gate      0            24h SLA       no LLM, Temporal timer

Global run budget is waterfall: child nodes cannot exceed run.tokens_remaining.
On breach: supervisor forced-routes to END with partial artifact + budget_exhausted flag.

Checkpoint every N=5 steps (configurable):
  - Persist full shared state to graph_checkpoints at the checkpoint boundary
  - Append GraphCheckpointCreated to graph_events (append-only log)
  - Await the durable checkpoint before dispatching the next node so the recovery point is committed
  - Low N causes write amplification, while high N increases replay cost on failure`;

const capacityRows = [
  { metric: "Enterprise tenants", calculation: "Given", value: "5K" },
  { metric: "Concurrent graph runs (peak)", calculation: "Given", value: "10K" },
  { metric: "Graph runs started / day", calculation: "Given", value: "500K" },
  { metric: "Avg graph nodes executed per run", calculation: "Given", value: "12" },
  { metric: "Supervisor routing turns per run", calculation: "Given", value: "8" },
  { metric: "LLM tokens per graph node (avg)", calculation: "Given", value: "8K" },
  { metric: "Concurrency-derived graph-node LLM rate", calculation: "10K runs x 0.3 node/min x 8K", value: "~400K tokens/s" },
  { metric: "Daily-volume graph-node LLM rate", calculation: "500K runs/day x 12 nodes x 8K ÷ 86,400s", value: "~556K tokens/s average" },
  { metric: "Supervisor routing token upper bound", calculation: "500K runs/day x 8 turns x 4K ÷ 86,400s", value: "~185K tokens/s average" },
  { metric: "Combined LLM capacity upper bound", calculation: "556K graph-node + 185K supervisor tokens/s", value: "~741K tokens/s average" },
  { metric: "Checkpoint writes / sec", calculation: "10K x 0.3 node/min ÷ 5 ÷ 60", value: "~10 writes/s" },
  { metric: "Shared state size (avg)", calculation: "Given", value: "64 KB JSON" },
  { metric: "Checkpoint data generated / day", calculation: "500K runs x 2.4 periodic ckpts x 64 KB", value: "~73 GiB/day, before extra on-HitL checkpoints" },
  { metric: "Checkpoint data / 30-day month", calculation: "73 GiB/day x 30", value: "~2.15 TiB/month before compression" },
  { metric: "Hot checkpoint working set", calculation: "10K active runs x 3 retained x 64 KB", value: "~1.83 GiB" },
  { metric: "HitL waits concurrently", calculation: "10% of peak runs", value: "~1K Temporal signals pending" },
  { metric: "Concurrency-derived message bus rate", calculation: "10K runs x 3 events/node x 12 nodes ÷ 60 min", value: "~6K events/min if peak runs average 1h" },
  { metric: "Daily-volume message bus rate", calculation: "500K runs/day x 3 events/node x 12 nodes ÷ 1,440 min", value: "~12.5K events/min average" },
];

const commonApiErrors = buildApiErrors(
  ["realtime", "queue"],
  [
    "402 Payment Required: requested run budget exceeds the tenant allowance, so increase the permitted budget or abort. Running workflows terminate with budget_exhausted when their runtime budget is exhausted.",
    "412 Precondition Failed: requested run mutation conflicts with a WAITING_HITL state, so use the HitL approval or rejection endpoint",
  ],
);

export const content: ProblemContent = {
  slug: "115-multi-agent-orchestration-platform",
  quickCard: {
    kind: "hld",
    archetype: "A supervisor LLM routes a shared-state graph across researcher, coder and reviewer nodes, made durable by Temporal checkpoints and capped by waterfall budgets.",
    decisions: [
      { choice: "Shared state in PostgreSQL plus an append-only event log", why: "One patched JSON document gives the supervisor a global view, and the event log rebuilds state if a checkpoint is corrupt." },
      { choice: "One Temporal workflow per run with node calls as activities", why: "Timeouts, heartbeats and retries survive worker crashes and multi-day approval waits, which an in-memory loop cannot." },
      { choice: "Checkpoint every N=5 steps", why: "Low N amplifies write load, while high N forces replaying more costly LLM turns after a crash." },
      { choice: "Role-scoped tool allowlists in the tool router", why: "Worker credentials enforce access, so the supervisor model cannot grant itself a privileged tool." },
      { choice: "Waterfall run budget enforced at the LLM gateway", why: "Children cannot exceed `run.tokens_remaining`, and a breach forces the supervisor to END with a partial artifact." },
    ],
    numbers: [
      { label: "peak concurrent graph runs", value: "10K" },
      { label: "graph runs started per day", value: "500K" },
      { label: "graph-node LLM rate at daily volume", value: "~556K tokens/s average" },
      { label: "node dispatch p99 excluding LLM", value: "< 500ms" },
    ],
    failures: [
      { what: "Supervisor loops between researcher and reviewer", fix: "A circuit breaker trips when one node pair repeats more than 6 times, forcing END with an escalation flag." },
      { what: "Duplicate external send after a HitL approve double-click", fix: "Idempotency keys on the approval API and a durable effect key on the post-approval activity, plus a disabled UI button." },
      { what: "Checkpoint store write saturation", fix: "Raise N for eligible graphs, store deltas, spill large artifacts to S3 and keep UI reads off the primary." },
    ],
    followUps: [
      "When should a task stay on a single ReAct loop instead of a supervisor graph?",
      "A worker dies right after an approved email was sent. How do you resume without sending it twice?",
      "How do parallel nodes avoid overspending one run's token budget?",
    ],
  },
  stars: 5,
  category: "ai-applied-systems",
  difficulty: "hard",
  companies: ["OpenAI", "Anthropic", "Google", "Microsoft", "LangChain"],
  apiErrorDomains: ["realtime", "queue"],
  customApiErrors: [
    "402 Payment Required: requested run budget exceeds the tenant allowance, so increase the permitted budget or abort. Running workflows terminate with budget_exhausted when their runtime budget is exhausted.",
    "412 Precondition Failed: requested run mutation conflicts with a WAITING_HITL state, so use the HitL approval or rejection endpoint",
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
        "LangGraph-style state graph where the supervisor routes to specialized agents such as the researcher, coder, and reviewer, using a shared state store, an LLM gateway for all model calls, and live SSE streaming.",
      arch50:
        "Temporal durable execution, checkpointing every N steps, per-node token and latency budgets, HitL gates with signals, and idempotent tool dispatch guarantees.",
      arch75:
        "Staff: shared state vs message passing trade-offs, horizontal sharding for 10K concurrent runs, the contrast between a single-agent ReAct loop and a multi-agent graph, tool integration with RAG and sandboxes, and message queue backpressure.",
    },
    preamble: {
      prompt:
        "Design a multi-agent orchestration platform (LangGraph / supervisor-worker architecture) for 5K enterprise tenants, 10K concurrent graph runs, specialized agents (researcher, coder, reviewer), human-in-the-loop checkpoints, durable execution with checkpointing every N steps, and strict per-node cost and latency budgets, integrating with an LLM gateway, optional RAG, vector search, and cloud sandboxes.",
      clarifyingQuestions: [
        {
          question: "How is this different from an autonomous cloud coding agent?",
          why: "An autonomous cloud coding agent runs a single ReAct loop inside one isolated microVM. A multi-agent orchestration platform coordinates multiple specialized agents via an explicit state graph, shared state, and supervisor routing, reflecting LangGraph and AutoGen architectures.",
        },
        {
          question: "Shared state store or message passing between agents?",
          why: "This is a core design fork. Shared state enables any agent to read full context, whereas message passing scales better but loses global view. Production hybrid designs pair an authoritative shared state store with an append-only event log.",
        },
        {
          question: "Where does durable execution live?",
          why: "Graph runs span minutes to days due to human-in-the-loop waits. This requires Temporal workflows for timers, retries, and crash recovery rather than an in-memory asyncio loop.",
        },
        {
          question: "What triggers human-in-the-loop?",
          why: "Regulated workflows need approval before external side effects. HitL is a graph node that blocks until Temporal receives an approve/reject signal.",
        },
        {
          question: "How are cost and latency controlled per node?",
          why: "Multi-agent graphs consume tokens rapidly. Each node type receives strict budget caps enforced at the LLM gateway, and the supervisor must route to the END node when global budgets run low.",
        },
      ],
      inScope: [
        "Supervisor-worker state graph execution (LangGraph-style)",
        "Specialized agents: researcher, coder, reviewer with tool routing",
        "Authoritative shared state store with append-only graph events",
        "Graph checkpointing every N steps with resume on worker crash",
        "Durable orchestration via Temporal workflows",
        "Human-in-the-loop gates with approve/reject signals",
        "Per-node and per-run token, USD, and latency budgets via the LLM gateway",
        "SSE and WebSocket streaming of node transitions and state patches",
        "Integration hooks: document RAG, vector search, and cloud sandboxes",
      ],
      outOfScope: [
        "Training foundation models or fine-tuning agent policies",
        "Building a general IDE copilot with local human-in-the-loop editing",
        "Defining the LLM gateway itself, consuming it as an upstream dependency",
        "Authoring UI for graph DSL (assume graphs pre-registered)",
      ],
      assumptions: [
        "Tenants register graph definitions (nodes, edges, HitL gates) via admin API",
        "All LLM inference routes through the LLM gateway, and the orchestrator holds no provider keys",
        "Tool calls that mutate external systems require HitL unless tenant disables gates",
        "Checkpoint store is strongly consistent per run_id, while cross-run analytics are asynchronous",
      ],
    },
    probes: [
      {
        question: "Walk through one supervisor routing cycle.",
        answer:
          "Worker loads shared state from the latest checkpoint or run start. The supervisor node queries the LLM gateway with a compact state summary and routing schema. The LLM returns next_node and state_patch. The runtime validates the patch schema, graph version, tenant permissions, and budget, then merges it into shared state and appends a StatePatched event. The tool router dispatches work to the researcher, coder, or reviewer activity, each running as an idempotent Temporal activity with an idempotency key. Upon completion, the worker increments the step counter and persists a durable checkpoint when step modulo N equals zero. The supervisor repeats this cycle until reaching END or exhausting budgets, while streaming node transition events to the client over Server-Sent Events.",
        level: "senior",
      },
      {
        question: "Shared state store vs message passing: when do you pick each?",
        answer:
          "Shared state excels when agents need access to common artifacts such as memo drafts, citations, and review comments, and the supervisor requires a holistic view of progress, matching the typical LangGraph pattern. Message passing excels at very high fan-out with over one hundred micro-agents or when strict isolation is required between organizational teams. A production hybrid uses PostgreSQL as the authoritative transactional state store and Kafka for durable asynchronous domain events. Redis can serve derived hot state or streaming buffers, but it is not the sole source of truth. Never rely on raw chat transcripts alone because they grow unbounded and obscure structured fields. Rebuilding from checkpoints plus an append-only event log provides a clean disaster recovery path.",
        level: "staff",
      },
      {
        question: "How do you checkpoint every N steps without killing throughput?",
        answer:
          "Checkpoint persistence occurs at the checkpoint boundary after activity completion: write state_blob to PostgreSQL and append GraphCheckpointCreated in the same transaction, persist large artifacts to blob storage, and only then dispatch the next node. The default N=5 frequency balances replay overhead (re-executing roughly five nodes on worker failure) against database write load (about 10 checkpoint writes per second at 10K runs under the stated peak model). A state hash allows the runtime to skip an unchanged snapshot payload when the checkpoint semantics permit it, while step metadata still advances durably. Temporal activities emit heartbeats during lengthy tool chains, diff patches replace full snapshots when state exceeds 256 KB, and cold checkpoints transition to S3 upon run completion while the hot database retains the latest three per active run.",
        level: "senior",
      },
      {
        question: "How does human-in-the-loop work with Temporal?",
        answer:
          "A human-in-the-loop gate is a graph node mapped to a Temporal workflow wait condition or signal handler. The runtime sets status to WAITING_HITL, persists the approval request and preview reference, streams a hitl_required event, and starts an expiration timer with a 24-hour SLA. The client invokes the approval API with an idempotency key. The received signal unblocks the workflow, allowing the supervisor to route based on approval or rejection. Rejections can loop back to the coder with reviewer comments embedded in the state patch. Crucially, external side effects such as sending emails or merging pull requests execute only in activities triggered after approval. The effect operation also uses a durable idempotency record. When the downstream provider supports provider-side idempotency, the same key is forwarded so retries converge on one external effect. If the provider does not support idempotency, the platform cannot honestly guarantee exactly-once external effects and must use reconciliation or an outbox plus provider-specific confirmation. Workflow activity execution itself remains at-least-once.",
        level: "staff",
      },
      {
        question: "How do you enforce per-node cost and latency budgets?",
        answer:
          "Pre-dispatch checks verify remaining run tokens, USD, wall-clock budget, and node-type ceilings against the budget table. The LLM gateway enforces hard token and spend limits, while the orchestrator maintains the authoritative run budget so concurrent nodes cannot overspend it. HTTP 402 is returned when the configured run budget is exhausted. For per-node latency, Temporal enforces start-to-close timeouts per activity type. Upon timeout, the supervisor receives a ToolTimeout event and can retry with a narrower scope or route to the END node. Node completion events emit token and cost reports for tenant dashboards. The supervisor is biased toward termination when remaining budget drops below 10%, and model tiers can optionally downgrade dynamically, such as from Sonnet to Haiku, for summary-only passes.",
        level: "senior",
      },
      {
        question: "How do researcher, coder, and reviewer agents share tools safely?",
        answer:
          "The tool router exposes role-scoped allowlists. The researcher can call web search, RAG retrieval, and blob reading. The coder can write blobs and optionally spawn cloud sandbox sessions. The reviewer can run policy checks and diff artifacts without web access. The supervisor cannot invoke tools directly, only route between nodes. Actual authorization remains enforced by worker credentials and the role-scoped tool router, preventing the supervisor model from granting itself a privileged tool. Sandboxed code execution delegates to the cloud sandbox service with a distinct billing line item. RAG queries hit the document QA platform, which uses vector search under the hood, while the orchestrator enforces tenant isolation and access control scopes. This prevents the reviewer from exfiltrating confidential data through open web searches.",
        level: "senior",
      },
      {
        question: "10K concurrent runs: how do you scale the runtime?",
        answer:
          "Shard work by tenant home region and graph or run identifiers across Temporal task queues, while keeping a single run logically pinned to one workflow execution. Stateless graph executor workers scale horizontally and coordinate through Temporal plus the authoritative state store. Do not make Redis the coordination authority for a run. LLM traffic dominates runtime load, requiring the LLM gateway to maintain tenant-fair scheduling and admission control. An asynchronous message bus handles telemetry fan-out off the critical execution path. Cap concurrent researcher activities per tenant to prevent a single graph from launching dozens of unthrottled searches, and pre-warm worker pools to maintain sub-500ms node dispatch latency. For long-lived runs, keep large prompts, artifacts, and state snapshots out of Temporal workflow history and use continue-as-new when workflow history approaches configured limits.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single-process graph executor",
        description:
          "In-memory LangGraph-style loop, a single relational table for state, synchronous LLM calls via the LLM gateway, Server-Sent Events streaming, no human-in-the-loop gates, and 1-hour maximum run duration.",
        components: ["Graph API", "In-memory executor", "PostgreSQL state", "LLM gateway"],
        trigger: "Worker crashes lose runs, while customers need approval gates and multi-day workflows",
      },
      {
        phase: "Phase 2: Durable execution and checkpointing",
        description:
          "Dedicated Temporal workflows per run, checkpointing every N steps, append-only graph event log, human-in-the-loop signals, per-node budgets, and a tool router connecting to RAG and sandbox platforms.",
        components: ["Temporal", "Checkpoint store", "Event log", "HitL service", "Tool router"],
        trigger: "10K concurrent runs, compliance requiring audit replay, and exactly-once external side-effect guarantees",
      },
      {
        phase: "Phase 3: Multi-tenant platform at scale",
        description:
          "Tenant-fair LLM scheduling, Kafka telemetry, cross-region read replicas for checkpoints, graph versioning, cost attribution dashboards, and optional semantic caching for the researcher.",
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
          rationale: "Keeps durable recovery points inexpensive while the checkpoint boundary intentionally gates the next node dispatch",
        },
        {
          metric: "SSE event latency (node to UI)",
          target: "< 300ms p95",
          rationale: "Operators watch graphs execute, so stale UI erodes trust in HitL previews",
        },
        {
          metric: "HitL signal processing",
          target: "< 2s from approve click to resume",
          rationale: "Legal reviewers expect immediate continuation after approval",
        },
      ],
      incidents: [
        {
          scenario: "Supervisor infinite loop (researcher and reviewer cycling repeatedly)",
          detection: "Same node pair > 6 times or token burn rate alert",
          mitigation: "Graph-level circuit breaker, force END with an escalation flag, and tenant graph version rollback",
        },
        {
          scenario: "Checkpoint store write saturation",
          detection: "Postgres write latency, WAL growth, or checkpoint p99 > 1s",
          mitigation: "Increase N for eligible graphs, reduce snapshot size with deltas, spill large artifacts to S3, and keep UI reads off the primary",
        },
        {
          scenario: "Duplicate external send after HitL approve double-click",
          detection: "Idempotency_key collision logs",
          mitigation: "Activity-layer deduplication using idempotency keys, with the UI disabling the button after the first approval click",
        },
        {
          scenario: "Temporal task queue backlog during peak",
          detection: "Schedule-to-start latency > 30s",
          mitigation: "Auto-scale workers, enforce per-tenant concurrency caps, and defer batch analytics graphs",
        },
      ],
      costDrivers: [
        "LLM tokens across supervisor and worker nodes (dominant)",
        "Researcher tool calls (document RAG ingestion, vector queries, and web search APIs)",
        "Cloud sandbox minutes when coder node is active",
        "Checkpoint and event log storage retention",
        "Temporal workflow history storage for long human-in-the-loop approval waits",
      ],
      multiRegion:
        "The control plane can operate active-active across regions, but each run is pinned to one home region so its Temporal workflow and authoritative state have a single execution authority. Checkpoint storage uses regional PostgreSQL with asynchronous cross-region replicas for disaster recovery. The LLM gateway can route inference to an approved nearby region subject to tenant data-residency policy, while the human-in-the-loop interface reads and approves against the same regional run state.",
    },
  },
  title: "Design a Multi-Agent Orchestration Platform (LangGraph / Supervisor-Worker)",
  order: 115,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by distinguishing this design from an <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link>. Clarify supervisor routing, human-in-the-loop gates, shared state vs message passing, and per-run token budgets before detailing worker agent roles.
          </p>
          <ul>
            <li>
              <strong>State-graph execution</strong>: Tenants run immutable graph versions (nodes and edges) inside a LangGraph-style engine where the supervisor dynamically chooses the next node from shared state rather than traversing a static pipeline. Every run pins one graph version so retries and audit replay use the same topology and node policies.
            </li>
            <li>
              <strong>Specialized worker agents</strong>: The tool router dispatches tasks to a <em>researcher</em> (web search and <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link>), a <em>coder</em> (drafting artifacts with an optional <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link> sandbox), and a <em>reviewer</em> (policy validation and redlines), each constrained to role-scoped tools.
            </li>
            <li>
              <strong>Shared state store</strong>: Authoritative JSON state (task description, artifacts, budgets, and open questions) merged through validated patches with a monotonic state version, backed by an append-only graph event log for replay as discussed in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>.
            </li>
            <li>
              <strong>Human-in-the-loop checkpoints</strong>: The execution graph halts at designated gates until an operator approves or rejects through the UI, unlike the unsupervised loop in an <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link> or the continuous inline suggestions of an <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">AI Coding Assistant</Link>.
            </li>
            <li>
              <strong>Durable execution</strong>: Multi-hour and multi-day runs survive worker crashes and approval pauses through <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration (Temporal)</Link> workflows paired with checkpointing every N steps.
            </li>
            <li>
              <strong>Live observability</strong>: Stream node transitions, state patches, checkpoints, and approval prompts to client applications via Server-Sent Events and WebSockets.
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
          <p>
            Interviewers will stress-test LLM throughput through the <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM Gateway</Link>. The concurrency model yields approximately 400K tokens per second, but the 500K runs per day requirement with 12 nodes and 8K tokens per node requires approximately 556K tokens per second on average. That mismatch must be resolved explicitly through higher node throughput, additional execution concurrency, or a lower token budget. Checkpoint frequency, Temporal workflow history growth during multi-day waits, and <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> following approval represent the key staff-level topics.
          </p>
          <ul>
            <li>
              <strong>Scale</strong>: 10K concurrent graph runs and 500K runs per day across 5K enterprise tenants.
            </li>
            <li>
              <strong>Per-node budgets</strong>: Token, dollar, and latency caps per node type enforced at the <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM Gateway</Link> under a waterfall run budget.
            </li>
            <li>
              <strong>Exactly-once side effects</strong>: External writes such as emails and API mutations require durable idempotency keys and effect records (covered in <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>), especially upon resuming after operator approval. When the downstream system honors the idempotency key, retries converge on one external effect. Otherwise, the platform must use reconciliation and cannot promise exactly-once external effects.
            </li>
            <li>
              <strong>Auditability</strong>: Full execution reconstruction from graph event logs and checkpoints, with optional fan-out to <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues</Link> for SIEM compliance. Replay must pin the immutable graph version and distinguish deterministic orchestration decisions from non-deterministic external tool results.
            </li>
            <li>
              <strong>Tenant isolation</strong>: State, tools, and retrieval scopes are partitioned by <code>tenant_id</code> to prevent cross-tenant artifact access.
            </li>
            <li>
              <strong>High availability</strong>: Crashed workers resume from the latest durable checkpoint. Activities may be retried, so completed external effects must be protected by idempotency rather than assuming the activity itself executes exactly once.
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
          <p>
            LLM tokens passing through the <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM Gateway</Link> dominate capacity requirements, making tenant-fair queue sizing essential before database tuning. Checkpoint write throughput and shared state blob sizes dictate whether checkpoint intervals require per-tenant customization.
          </p>
          <CapacityTable rows={capacityRows} />
          <p>
            LLM throughput is the primary bottleneck. The concurrency-derived model produces approximately 400K tokens per second, while the daily workload requires approximately 556K tokens per second on average, so production capacity must exceed the latter rather than treating 400K as a sustainable ceiling. Checkpoint write traffic is approximately 10 writes per second, while larger artifacts are offloaded to blob storage. Temporal manages roughly 10K long-lived workflows alongside 1K concurrent approval waits, where workflow history retention and large workflow payloads are important cost and reliability concerns for 24-hour gates. The message bus handles roughly 6K events per minute as an asynchronous observability pipeline rather than a synchronous routing dependency.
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
            Frame the system as a state graph rather than a linear pipeline. Unlike the single ReAct loop inside a microVM featured in <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link>, a supervisor LLM inspects shared state and dynamically routes tasks to specialized workers (researcher, coder, and reviewer) until goals are met or budgets are exhausted.
          </p>
          <p>
            The runtime persists authoritative shared state and records checkpoints every N steps, delegating durability to <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration (Temporal)</Link> so multi-day runs survive worker restarts and operator review pauses. All LLM inference routes through the <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM Gateway</Link>, while retrieval tools query the <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> and <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database</Link> as needed.
          </p>
          <p>
            The architecture divides into three tiers: the graph API and streaming gateway, the supervisor-worker executor with tool routing, and the checkpoint and event store. Human-in-the-loop gates act as first-class graph nodes, pausing regulated workflows until operators approve external side effects.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">
              Contrast with <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link> early: multi-agent architectures introduce supervisor routing overhead but enable composable domain expertise and selective approval gates. If asked about shared state vs messaging, advocate for authoritative JSON state complemented by append-only event logs as detailed in <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link>.
            </p>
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
          <section>
            <h3>1. Supervisor-Worker State Graph ⭐</h3>
            <p>
              Next we explore each architectural component. Supervisor routing and durable execution form the operational core, while role-scoped tool allowlists prevent privilege escalation by underlying models.
            </p>
            <p>
              The graph operates as a state machine rather than a DAG batch pipeline. After each worker completes, control returns to the supervisor node, which evaluates the updated shared state and determines the next hop, including cycles between coder and reviewer or routing to the terminal END state.
            </p>
            <AsciiDiagram diagram={stateGraphAscii} />
            <CodeBlock language="text" code={supervisorSystemPrompt} />
          </section>

          <section>
            <h3>2. Shared State vs Message Passing</h3>
            <p>
              Shared state serves as the architectural default: a single structured JSON document exists per run and is patched after each node execution. Both the supervisor and worker agents inspect the same artifacts and budget meters, comfortably scaling to roughly 256 KB of structured metadata per run.
            </p>
            <ul>
              <li>
                <strong>Pros</strong>: Presents a clean mental model (matching LangGraph <code>StateGraph</code>), provides the supervisor with a global view of task progress, and simplifies human-in-the-loop preview generation.
              </li>
              <li>
                <strong>Cons</strong>: Creates a hot database row requiring frequent transactional updates, necessitating that large artifacts are stored as blob references rather than embedded inline.
              </li>
              <li>
                <strong>Message passing complement</strong>: Appends events to <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues</Link> for analytics and downstream ingestion, ensuring worker execution never depends on broker availability for correctness.
              </li>
              <li>
                <strong>Replay recovery</strong>: Reconstructs state from the event log via <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link> in the event of checkpoint corruption.
              </li>
            </ul>
          </section>

          <section>
            <h3>3. Tool Router and Specialized Agents</h3>
            <p>
              Role-scoped tool allowlists enforce strict least privilege across workers, preventing sensitive data exfiltration or unintended resource allocation.
            </p>
            <ul>
              <li>
                <strong>Researcher</strong>: Restricted to <code>web_search</code>, <code>rag_query</code> (via <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform</Link> backed by <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database</Link>), and <code>summarize</code>, with no mutation rights on external systems.
              </li>
              <li>
                <strong>Coder</strong>: Authorized for <code>write_artifact</code> and <code>edit_section</code>, with optional access to <code>spawn_sandbox</code> delegating to an <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link> environment for code validation.
              </li>
              <li>
                <strong>Reviewer</strong>: Permitted to run <code>policy_check</code>, <code>redline</code>, and append review comments into shared state, with network and sandbox tools completely blocked.
              </li>
              <li>
                <strong>Supervisor</strong>: Limited exclusively to routing decisions without direct tool invocation capabilities. Worker credentials and the tool router remain the enforcement boundary, so the supervisor model cannot grant itself a privileged tool.
              </li>
            </ul>
          </section>

          <section>
            <h3>4. Durable Execution via Temporal and Checkpointing ⭐</h3>
            <p>
              Each graph run maps directly to a dedicated <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration (Temporal)</Link> workflow. Node executions run as discrete activities equipped with timeouts, heartbeats, and retry policies. Checkpointing every N steps materializes shared state to ensure rapid worker recovery.
            </p>
            <CodeBlock language="text" code={nodeBudgetPolicy} />
            <ul>
              <li>
                <strong>Workflow lifecycle</strong>: Coordinates the supervisor loop, activity dispatch, checkpoint persistence, and graph-version pinning across process restarts. Long runs use continue-as-new before workflow history approaches configured limits.
              </li>
              <li>
                <strong>Idempotent activities</strong>: Uses idempotency keys (as detailed in <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>) on tool executions to avoid duplicate side effects upon retry.
              </li>
              <li>
                <strong>Signals</strong>: Handles external events such as approval, rejection, run cancellation, or runtime operator steering hints merged into the state patch.
              </li>
            </ul>
          </section>

          <section>
            <h3>5. Human-in-the-Loop Gates</h3>
            <p>
              Human-in-the-loop nodes suspend workflow execution until an external signal arrives. Unlike the continuous inline suggestions of an <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">AI Coding Assistant</Link> or the fully autonomous execution of an <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link>, here operator review represents a first-class graph node reserved for sensitive or regulated actions.
            </p>
            <ul>
              <li>
                <strong>Triggers</strong>: Activated prior to outbound email dispatch, pull request merges, or high-risk tool operations.
              </li>
              <li>
                <strong>Reviewer UI</strong>: Presents artifact previews referenced directly from shared state, where approve or reject button clicks invoke the signaling endpoint.
              </li>
              <li>
                <strong>Timeouts</strong>: Applies a configurable 24-hour SLA to either escalate to an alternate reviewer or gracefully fail the run according to tenant policy.
              </li>
            </ul>
          </section>

          <section>
            <h3>6. Streaming and Observability</h3>
            <p>
              Operators watch multi-agent graphs execute in real time. Stale telemetry degrades trust in approval previews, requiring node transitions to stream with sub-second latency.
            </p>
            <ul>
              <li>
                <strong>Event stream</strong>: Emits granular events including <code>node_started</code>, <code>state_patch</code>, <code>checkpoint</code>, <code>hitl_required</code>, <code>node_completed</code>, and <code>completed</code>.
              </li>
              <li>
                <strong>Reconnection handling</strong>: Uses the <code>Last-Event-ID</code> header backed by a Redis stream buffer with a one-hour time-to-live to ensure gapless replay upon client reconnection.
              </li>
              <li>
                <strong>Cost attribution</strong>: Appends consumed tokens, computed dollar cost, and elapsed execution latency to every <code>node_completed</code> event for real-time tenant quota tracking.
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
          <section>
            <h3>Create Graph Run</h3>
            <p>
              Graph run initialization pins an immutable graph version and includes budget ceilings and checkpoint intervals, with the orchestrator enforcing waterfall spending limits across the supervisor and worker nodes. Human-in-the-loop approval and rejection endpoints enforce idempotency keys (as explored in <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>) to ensure repeated clicks cannot cause duplicate external actions.
            </p>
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
  "comment": "Disclaimer added and approved for distribution"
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
            Graph runs persist authoritative shared state snapshots inside <code>graph_checkpoints</code>, while <code>graph_events</code> records an append-only audit log adhering to <Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing and CQRS</Link> principles. Approval records maintain durable state transitions linked directly to Temporal workflow signal histories.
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
                  "Temporal retries a failed activity according to its retry policy, where a retry normally starts the activity again rather than resuming from an arbitrary acknowledgement point. Heartbeats can record resumable progress for long-running activities, while graph checkpoints restore completed nodes after a worker crash. Idempotent tools and a durable effect ledger suppress duplicate external side effects.",
              },
              {
                "Failure Case": "Supervisor routes to invalid node",
                "System Solution Design":
                  "Schema validation rejects malformed node destinations, triggering a retry with the routing error feedback injected into prompt context and failing the run if three invalid routes occur consecutively.",
              },
              {
                "Failure Case": "Shared state patch conflict",
                "System Solution Design":
                  "Optimistic checks on the monotonic state_version reject stale patches, prompting the supervisor to re-read the latest validated checkpoint. The state hash remains a content-integrity and deduplication aid rather than the concurrency version.",
              },
              {
                "Failure Case": "LLM rate limit (429) from model gateway",
                "System Solution Design":
                  "The activity enters exponential backoff and emits a waiting status event to client streams. Provider backoff does not bypass the overall wall-clock run budget, and the activity timeout policy must leave enough margin for the configured retry schedule.",
              },
              {
                "Failure Case": "Human-in-the-loop signal delivery failure",
                "System Solution Design":
                  "The approval endpoint is idempotent, using unique idempotency keys and a durable approval record to deduplicate repeated signals while the client interface polls run state. The post-approval effect activity reuses a durable effect key so a workflow retry cannot submit the external mutation twice when the downstream system supports idempotency.",
              },
              {
                "Failure Case": "Checkpoint database unavailable",
                "System Solution Design":
                  "The runtime fails closed at checkpoint boundaries by pausing new node dispatches when the authoritative state store is unavailable. In-flight activities continue only when their results can be safely replayed or their side effects are protected by idempotency. Processing resumes after state-store recovery, with an alert if downtime exceeds 60 seconds.",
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip internal scheduler algorithms unless targeting staff-level evaluation.</p>
                <ul className="minute-cut-list">
                  <li>5 minutes: Contrast with <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link>, highlighting multi-agent supervisor coordination vs single-sandbox ReAct loops.</li>
                  <li>6 minutes: State graph architecture covering supervisor routing, specialized agents (researcher, coder, reviewer), and human-in-the-loop gates.</li>
                  <li>5 minutes: Shared state store paired with event logging (<Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing</Link>), contrasting against chat transcript histories.</li>
                  <li>5 minutes: Durable execution using <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration (Temporal)</Link> and checkpointing intervals.</li>
                  <li>4 minutes: Per-node budget waterfall at the <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM Gateway</Link> and supervisor fallback strategies.</li>
                </ul>
              </li>
              <li>
                Frame architectural trade-offs vs an <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link>: multi-agent graphs introduce supervisor routing overhead but enable composable specialist models and selective governance.
              </li>
              <li>
                Illustrate the state graph: supervisor evaluates shared state, delegates to researcher, coder, or reviewer, and loops until completion, with approval gates acting as blocking nodes.
              </li>
              <li>
                Authoritative shared state store backed by event logs (<Link prefetch={false} href="/system-design/core-concepts/19-event-sourcing-and-cqrs" className="content-internal-link">Event Sourcing</Link>), justifying why raw chat histories break down at scale.
              </li>
              <li>
                Durable execution: explain how <Link prefetch={false} href="/system-design/problems/103-workflow-orchestration-temporal" className="content-internal-link">Workflow Orchestration (Temporal)</Link> manages multi-day wait timers, retries, and checkpoint restoration upon worker crashes.
              </li>
              <li>
                Cost governance: enforce strict token and dollar ceilings at the <Link prefetch={false} href="/system-design/problems/108-llm-chat-application-chatgpt" className="content-internal-link">LLM Gateway</Link> with automated supervisor termination on budget depletion.
              </li>
              <li>
                Human-in-the-loop mechanics: leverage workflow signals and ensure <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency Guarantees</Link> on approval APIs.
              </li>
              <li>
                Integration ecosystem: route retrieval to <Link prefetch={false} href="/system-design/problems/111-document-qa-platform-rag" className="content-internal-link">Document QA Platform (RAG)</Link> and <Link prefetch={false} href="/system-design/problems/113-vector-database-semantic-search" className="content-internal-link">Vector Database</Link>, and sandbox execution to <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link>, maintaining role-based tool allowlists.
              </li>
              <li>
                Scale to 10K runs: shard by tenant across workflow queues and isolate telemetry onto <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues</Link> off the critical path.
              </li>
              <li>
                Contrast with local developer copilots: an <Link prefetch={false} href="/system-design/problems/109-ai-coding-assistant-cursor" className="content-internal-link">AI Coding Assistant</Link> relies on continuous inline human approval, whereas orchestration platforms apply selective gates for high-stakes actions.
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
            <h3>Multi-Agent Graph vs Single Autonomous Agent</h3>
            <p>
              An <Link prefetch={false} href="/system-design/problems/114-autonomous-cloud-coding-agent" className="content-internal-link">Autonomous Cloud Coding Agent</Link> optimizes for deep autonomous coding within a single environment. In contrast, an <Link prefetch={false} href="/system-design/problems/115-multi-agent-orchestration-platform" className="content-internal-link">orchestration platform</Link> optimizes for composable expertise and modular governance, allowing the researcher and reviewer to employ different models, prompts, and budget tiers. The trade-off is that supervisor routing adds latency and token overhead, meaning simpler tasks should remain on single-agent loops.
            </p>
          </section>
          <section>
            <h3>Shared State vs Pure Message Passing</h3>
            <p>
              Shared state simplifies supervisor routing decisions and approval preview generation, though it centralizes transactional database writes. Pure actor message passing scales horizontally for massive agent swarms but complicates global budget enforcement and deterministic audits. A hybrid design featuring authoritative relational state alongside an asynchronous event bus provides the optimal production architecture.
            </p>
          </section>
          <section>
            <h3>Checkpoint Frequency (N)</h3>
            <p>
              A low checkpoint interval improves recovery point objectives but amplifies database write throughput. A high interval reduces write overhead but forces the system to replay more costly LLM turns after a worker crash. Checkpointing every N=5 steps serves as a robust baseline. Large states should move to blob references and delta patches rather than forcing full JSON snapshots, with the threshold chosen from measured serialization and storage costs rather than a fixed universal cutoff.
            </p>
          </section>
          <section>
            <h3>Synchronous Approval vs Fully Autonomous Execution</h3>
            <p>
              Selective approval gates can introduce days of wall-clock latency while waiting for humans, yet they are essential for regulated and high-risk workflows. Fully autonomous execution suits internal exploratory drafts, whereas approval gates remain enabled by default for external communications. This behavior is configured per graph edge rather than through a global toggle.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
