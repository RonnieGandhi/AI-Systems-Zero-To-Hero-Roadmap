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
              │  Graph Runtime            │   │   LLM Gateway (#108)│
              │  (supervisor router,      │   │   per-node budgets, │
              │   state graph executor,   │   │   model routing)    │
              │   Temporal worker #103) │   └──────┬──────────────┘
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
  │              Durable Execution Layer (#103)               │
  │  Temporal workflows: timers, retries, HitL signals,       │
  │  idempotent activity dispatch (#34)                       │
  └──────────────────────────┬────────────────────────────────┘
                             │
              ┌──────────────▼──────────────┐
              │  Async Tool & Data Plane    │
              │  #111 RAG  #113 vectors │
              │  #114 sandbox  message bus│
              │  (#17 queues for fan-out)   │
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
  │ SUPERVISOR NODE (router LLM via #108)                      │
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
│ #111   │ │ #114   │ │ redline  │ │ approve  │
│ RAG    │ │ sandbox│ │          │ │ signal   │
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

  Contrast #114: single ReAct loop in one sandbox.
  Here: multiple specialized agents + explicit graph edges + HitL.
`;
