export const architectureAscii = `
                    ┌─────────────────────────────────────────────────────┐
                    │   Client (Studio / API / SDK consumers)             │
                    │   SSE node/state stream + HitL approval UI          │
                    └────────────────────────┬────────────────────────────┘
                                             │ HTTPS
                    ┌────────────────────────▼────────────────────────────┐
                    │              Graph Control Plane                    │
                    │  run API, auth, quotas, graph registry/versioning   │
                    │  tenant/run budgets, graph admission + validation   │
                    └───────────────┬──────────────────────┬──────────────┘
                                    │                      │
              ┌─────────────────────▼────────────┐   ┌─────▼────────────────┐
              │        Graph Runtime             │   │   LLM Gateway Router │
              │  supervisor routing + graph      │   │  model routing       │
              │  execution + state transitions   │   │  token/cost/latency  │
              │  immutable graph_version per run │   │  budgets + fairness  │
              └──────────────┬───────────────────┘   └─────────┬────────────┘
                             │                                 │
                             │ durable workflow/activity       │ LLM calls
                             ▼                                 ▼
              ┌───────────────────────────────────────────────────────────┐
              │                 Durable Execution Layer                   │
              │  Temporal workflows per run • retries • timers • signals  │
              │  HitL waits • activity dispatch • continue-as-new         │
              └───────────────┬──────────────────────┬────────────────────┘
                              │                      │
             ┌────────────────▼────────────┐   ┌─────▼─────────────────────┐
             │   Authoritative Run State   │   │     Worker / Tool Plane   │
             │  PostgreSQL state + CAS     │   │  specialized agents       │
             │  state_version + checkpoints│   │  researcher / coder /     │
             │  append-only graph events   │   │  reviewer activities      │
             └───────────────┬─────────────┘   └────────────┬──────────────┘
                             │                              │
                 ┌───────────▼────────────┐       ┌─────────▼────────────────┐
                 │ Checkpoint + Event Log │       │       Tool Router        │
                 │ durable boundary       │       │ role-scoped allowlists   │
                 │ full/delta snapshots   │       │ tenant isolation + auth  │
                 │ latest hot + cold S3   │       │ idempotency keys         │
                 └────────────────────────┘       └──────────┬───────────────┘
                                                             │
                                      ┌──────────────────────┼──────────────────────┐
                                      │                      │                      │
                         ┌────────────▼───────────┐ ┌────────▼───────────┐ ┌────────▼──────────┐
                         │ RAG / Document QA      │ │ Cloud Code Sandbox │ │ Async Message Bus │
                         │ vector search + tenant │ │ isolated execution │ │ Kafka/queues      │
                         │ access-control scopes  │ │ separate billing   │ │ telemetry/fan-out │
                         └────────────────────────┘ └────────────────────┘ └───────────────────┘
`;

export const stateGraphAscii = `
--- Supervisor-Worker State Graph (LangGraph-style) ---

  USER: "Research ACME's Q3 earnings, draft a memo, get legal review."

  ┌──────────────┐
  │    START     │
  └──────┬───────┘
         ▼
  ┌──────────────────────────────────────────────────────────────────────┐
  │ SUPERVISOR NODE                                                      │
  │ Reads authoritative shared state + latest checkpoint + graph version │
  │ Uses the LLM gateway for routing, but cannot invoke tools directly   │
  │ Decides next worker, HitL gate, retry/recovery path, or END          │
  └──────┬───────────────────────────────────────────────────────────────┘
         │
    ┌────┴──────┬────────────┬────────────┐
    ▼           ▼            ▼            ▼
┌─────────┐ ┌─────────┐ ┌──────────┐ ┌──────────┐
│RESEARCH │ │ CODER   │ │ REVIEWER │ │  HitL    │
│ AGENT   │ │ AGENT   │ │ AGENT    │ │  GATE    │
│         │ │         │ │          │ │  (pause) │
│ tools:  │ │ tools:  │ │ tools:   │ │  await   │
│ web,    │ │ write,  │ │ policy,  │ │  human   │
│ RAG,    │ │ cloud   │ │ redline  │ │  approve │
│ search  │ │ sandbox │ │          │ │  signal  │
└────┬────┘ └────┬────┘ └────┬─────┘ └────┬─────┘
     │           │           │            │
     └───────────┴───────────┴────────────┘
                         │
                         ▼
          ┌───────────────────────────────────────────────┐
          │ MERGE + VALIDATE SHARED STATE                 │
          │ schema/permission checks + state_version CAS  │
          │ append StatePatched / node events             │
          └───────────────────────┬───────────────────────┘
                                  │
                                  ▼
          ┌───────────────────────────────────────────────┐
          │ DURABLE CHECKPOINT BOUNDARY                   │
          │ every N=5 steps by default, configurable      │
          │ persist checkpoint + GraphCheckpointCreated   │
          │ before dispatching the next graph node        │
          └───────────────────────┬───────────────────────┘
                                  │
                                  ▼
  ┌──────────────────────────────────────────────────────────────────────┐
  │ SUPERVISOR RE-ROUTES                                                 │
  │ Continue until acceptance criteria are met, a HitL decision is made, │
  │ a retry/recovery policy terminates the run, or the budget is spent.  │
  └──────┬───────────────────────────────────────────────────────────────┘
         │
         ▼
  ┌──────────────┐
  │     END      │
  │ stream final │
  │ artifact +   │
  │ cost/latency │
  │ report       │
  └──────────────┘

  Contrast with Autonomous Cloud Coding Agent: a single ReAct loop in one sandbox.
  Multi-Agent Orchestration: multiple specialized agents, explicit graph topology,
  durable checkpoints, budget enforcement, and HitL gates.
`;