export const architectureAscii = `
                    ┌─────────────────────────────────────────────┐
                    │   Client (Studio / API / SDK consumers)     │
                    │   SSE stream + HitL approval UI             │
                    └──────────────────────┬──────────────────────┘
                                           │ HTTPS / WSS
                    ┌──────────────────────▼──────────────────────┐
                    │        Graph Control Plane                  │
                    │  (run API, auth, quotas, graph registry)    │
                    └──────┬─────────────────────────┬────────────┘
                           │                         │
              ┌────────────▼──────────────┐   ┌──────▼──────────────┐
              │  Graph Runtime            │   │   LLM Gateway Router│
              │  (supervisor router,      │   │   per-node budgets, │
              │   state graph executor,   │   │   model routing)    │
              │   Temporal worker engine) │   └──────┬──────────────┘
              └──────┬────────────────────┘          │
                     │                               │
         ┌───────────┼───────────────┬───────────────┘
         │           │               │
  ┌──────▼─────┐ ┌───▼────┐ ┌────────▼─┐    ┌──────────────┐
  │ Checkpoint │ │ Shared │ │ Tool     │    │ Specialized  │
  │ Store      │ │ State  │ │ Router   │    │ Agent Pool   │
  │ (every N   │ │ Store  │ │          │    │ researcher / │
  │  steps)    │ │(Redis/ │ │          │    │ coder /      │
  └──────┬─────┘ │ PG)    │ └────┬─────┘    │ reviewer     │
         │       └────────┘      │          └──────┬───────┘
         │                       │                 │
  ┌──────▼───────────────────────▼─────────────────▼──────────┐
  │              Durable Execution Layer (Temporal)           │
  │  Temporal workflows: timers, retries, HitL signals,       │
  │  idempotent activity dispatch guarantees                  │
  └──────────────────────────┬────────────────────────────────┘
                             │
              ┌──────────────▼──────────────┐
              │  Async Tool & Data Plane    │
              │  RAG search, vector index   │
              │  code sandbox, message bus  │
              │  queues for async fan-out   │
              └─────────────────────────────┘
`;

export const stateGraphAscii = `
--- Supervisor-Worker State Graph (LangGraph-style) ---

  USER: "Research ACME's Q3 earnings, draft a memo, get legal review."

  ┌──────────────┐
  │   START      │
  └──────┬───────┘
         ▼
  ┌──────────────────────────────────────────────────────────────┐
  │ SUPERVISOR NODE (router LLM gateway)                         │
  │ Reads shared state: {task, artifacts[], budget_remaining}    │
  │ Decides next worker OR human checkpoint OR END               │
  └──────┬───────────────────────────────────────────────────────┘
         │
    ┌────┴────┬────────────┬─────────────┐
    ▼         ▼            ▼             ▼
┌────────┐ ┌────────┐ ┌──────────┐ ┌──────────┐
│RESEARCH│ │ CODER  │ │ REVIEWER │ │ HitL     │
│ AGENT  │ │ AGENT  │ │ AGENT    │ │ GATE     │
│        │ │        │ │          │ │ (pause)  │
│ tools: │ │ tools: │ │ tools:   │ │ await    │
│ web,   │ │ write, │ │ policy,  │ │ human    │
│ RAG,   │ │ cloud  │ │ redline  │ │ approve  │
│ search │ │ sandbox│ │          │ │ signal   │
└───┬────┘ └───┬────┘ └────┬─────┘ └────┬─────┘
    │          │           │            │
    └──────────┴───────────┴────────────┘
                    │
         merge into SHARED STATE (not chat history alone)
         checkpoint every N=5 steps → durable store
                    ▼
  ┌──────────────────────────────────────────────────────────────┐
  │ SUPERVISOR (re-route until acceptance criteria met)          │
  └──────┬───────────────────────────────────────────────────────┘
         ▼
  ┌──────────────┐
  │     END      │  → stream final artifact + cost/latency report
  └──────────────┘

  Contrast with Autonomous Cloud Coding Agent: single ReAct loop in one sandbox.
  Multi-Agent Orchestration: multiple specialized agents, explicit graph edges, and HitL gates.
`;
