export const architectureAscii = `
                    ┌─────────────────────────────────────┐
                    │   Web UI (Devin / SWE-agent client) │
                    │   WebSocket + SSE (thought stream)  │
                    └──────────────────┬──────────────────┘
                                       │ HTTPS / WSS
                    ┌──────────────────▼────────────────────┐
                    │        Agent Control Plane            │
                    │  (session API, auth, billing, quotas) │
                    └──────┬───────────────────────┬────────┘
                           │                       │
              ┌────────────▼────────────┐   ┌──────▼───────────────┐
              │  Agent Orchestrator     │   │   LLM Gateway (#108) │
              │  (ReAct loop, state     │   │   model router,      │
              │   machine, Temporal)    │   │   token metering)    │
              └──────┬──────────────────┘   └───────┬──────────────┘
                     │                              │
         ┌───────────┼───────────┐                  │
         │           │           │                  │
  ┌──────▼─────┐ ┌───▼────┐ ┌────▼─────┐     ┌──────▼────────┐
  │ Event Store│ │Scratch-│ │ Tool     │     │ Inference     │
  │ (append-   │ │ pad &  │ │ Registry │     │ Fleet         │
  │  only log) │ │Context │ │          │     │ (Claude/GPT)  │
  └──────┬─────┘ │Manager │ └────┬─────┘     └───────────────┘
         │       └────────┘      │
         │                       │ gRPC / vsock
  ┌──────▼───────────────────────▼──────────────────────────┐
  │              Sandbox Fleet (#104 patterns)              │
  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐      │
  │  │ MicroVM #1  │  │ MicroVM #2  │  │ MicroVM #N  │      │
  │  │ Firecracker │  │ Firecracker │  │ gVisor opt  │      │
  │  │ per session │  │ per session │  │ per session │      │
  │  │             │  │             │  │             │      │
  │  │ /workspace  │  │ /workspace  │  │ /workspace  │      │
  │  │ git clone   │  │ git clone   │  │ git clone   │      │
  │  │ shell, fs   │  │ shell, fs   │  │ shell, fs   │      │
  │  │ headless    │  │ headless    │  │ headless    │      │
  │  │ browser     │  │ browser     │  │ browser     │      │
  │  └─────────────┘  └─────────────┘  └─────────────┘      │
  │         ▲ egress proxy (allowlist) + snapshot store (S3)│
  └─────────────────────────────────────────────────────────┘
                           │
              ┌────────────▼──────────┐
              │  Optional: Kafka      │
              │  (audit / compliance) │
              └───────────────────────┘
`;

export const reactLoopAscii = `
--- Autonomous ReAct Loop (Observe → Plan → Act) ---

  USER: "Fix the flaky integration test in auth-service and open a PR."

  ┌─────────────────────────────────────────────────────────────┐
  │ 1. OBSERVE                                                  │
  │    - Read scratchpad + last N events from event store       │
  │    - Tool: git_clone(repo_url) → MicroVM /workspace         │
  │    - Tool: read_file, grep, list_dir (truncated output)     │
  │    - Optional RAG (#111): retrieve framework docs           │
  └───────────────────────────┬─────────────────────────────────┘
                              ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ 2. PLAN (LLM reasoning turn via #108 gateway)             │
  │    - Decompose: reproduce failure → patch → run tests → PR  │
  │    - Write plan steps to scratchpad (survives truncation)   │
  │    - Emit thought stream to UI over WebSocket               │
  └───────────────────────────┬─────────────────────────────────┘
                              ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ 3. ACT                                                      │
  │    - Tool: shell("npm test -- auth.integration")            │
  │    - Tool: write_file(patch) → validate in sandbox          │
  │    - Tool: browser (CI logs URL) if external context needed │
  │    - Append ToolCallStarted / ToolCallCompleted to event log│
  └───────────────────────────┬─────────────────────────────────┘
                              ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ 4. REFLECT & LOOP (until done or budget exhausted)          │
  │    - If tests fail: feed stderr (capped) back to LLM        │
  │    - If context full: summarize older turns → scratchpad    │
  │    - If idle > 30 min: snapshot MicroVM → pause workflow    │
  │    - On success: git push branch, open PR, mark COMPLETED   │
  └─────────────────────────────────────────────────────────────┘

  Contrast #109 (local IDE copilot): user approves every diff;
  here the agent runs unsupervised inside an isolated MicroVM.
`;

export const snapshotAscii = `
--- Multi-Day Persistence: Event Sourcing + MicroVM Snapshots ---

  Day 1 — Session started
    Event 1:  SessionCreated        {user_id, repo, budget_tokens}
    Event 2:  MicroVMProvisioned    {vm_id, image: ubuntu-22-dev}
    Event 3:  GitCloneCompleted     {commit: abc123}
    Event 4:  LLMTurnCompleted      {tokens: 12K, plan: "..."}
    Event 5:  ToolCallCompleted     {tool: shell, output_hash: ...}
    ...
    Event 42: IdleTimeout           {reason: "user_away_30m"}
    Event 43: SnapshotCreated       {s3_key: snap_7f3a, vm_paused}

  Day 3 — User returns, workflow resumes (#103 Temporal pattern)
    Worker replays events 1–43 → rebuilds scratchpad + tool state
    Event 44: SnapshotRestored      {from: snap_7f3a, boot_ms: 800}
    Event 45: LLMTurnCompleted      {tokens: 8K, action: "open_pr"}
    Event 46: SessionCompleted        {pr_url: "github.com/.../pull/42"}

  Event log IS the source of truth (like #19 trip lifecycle, #103 workflows).
  MicroVM snapshot = ephemeral filesystem checkpoint; not a substitute for events.
`;
