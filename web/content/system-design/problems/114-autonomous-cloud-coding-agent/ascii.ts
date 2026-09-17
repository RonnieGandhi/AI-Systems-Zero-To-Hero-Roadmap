export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────┐
│                              WEB CLIENT                                      │
│                                                                              │
│  Web UI: session status, progress summaries, tool events, file diffs         │
│  • SSE / WebSocket stream                                                    │
│  • Reconnect with Last-Event-ID                                              │
│  • No private chain of thought                                               │
└───────────────────────────────────┬──────────────────────────────────────────┘
                                    │ HTTPS / SSE / WSS
                                    ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                           SESSION CONTROL PLANE                              │
│                                                                              │
│  Session API + Stream Gateway                                                │
│  • Auth + tenant derivation                                                  │
│  • Create / get / cancel session                                             │
│  • Idempotency-Key + request hashing                                         │
│  • Status + reconnect cursor validation                                      │
│  • Billing + token / wall-clock quotas                                       │
│  • Server-enforced session policy + capability grants                        │
│  • Credential broker issues short-lived, repo-scoped credentials             │
│  • Protected branch / production access requires explicit policy grants      │
│  • Home-region routing + durable workflow ownership                          │
└───────────────┬───────────────────────────────┬──────────────────────────────┘
                │                               │
                ▼                               ▼
┌───────────────────────────────┐   ┌─────────────────────────────────────────┐
│       AGENT ORCHESTRATOR      │   │             LLM GATEWAY                 │
│                               │   │                                         │
│  ReAct state machine          │   │  • Provider / model routing             │
│  Temporal durable workflow    │   │  • Token reservation + metering         │
│  • one active owner/session   │   │  • Usage ledger + model_request_id      │
│  • durable state transitions  │   │  • Timeout / retry / circuit breaker    │
│  • cancellation coordination  │   │  • Approved provider / region failover  │
│  • replay recorded decisions  │   │  • No raw provider keys in agent        │
└───────────────┬───────────────┘   └────────────────┬────────────────────────┘
                │                                    │
                │ trusted tool path                  │ model request / response
                ▼                                    ▼
┌──────────────────────────────────────┐  ┌────────────────────────────────────┐
│         TOOL AUTHORIZATION           │  │        MODEL PROVIDER FLEET        │
│                                      │  │                                    │
│  Session capabilities + repo scope   │  │  Approved LLM providers / models   │
│  Credential scope + network policy   │  │  Provider request IDs              │
│  Resource limits                     │  │  Rate limits / quotas              │
│  Untrusted content cannot grant      │  │  Region-aware failover             │
│  capabilities or override policy     │  │                                    │
└──────────────────┬───────────────────┘  └────────────────────────────────────┘
                   │ local control channel
                   │ vsock for Firecracker tier
                   ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                         SANDBOX FLEET                                        │
│                                                                              │
│  One isolated sandbox per session                                            │
│  ┌────────────────┐ ┌────────────────┐ ┌────────────────┐                    │
│  │ Firecracker VM │ │ Firecracker VM │ │ gVisor sandbox │                    │
│  │ primary tier   │ │ primary tier   │ │ alternate tier │                    │
│  │                │ │                │ │                │                    │
│  │ /workspace     │ │ /workspace     │ │ /workspace     │                    │
│  │ git repository │ │ git repository │ │ git repository │                    │
│  │ shell + files  │ │ shell + files  │ │ shell + files  │                    │
│  │ headless       │ │ headless       │ │ headless       │                    │
│  │ browser        │ │ browser        │ │ browser        │                    │
│  │ tool sidecar   │ │ tool sidecar   │ │ tool sidecar   │                    │
│  └────────────────┘ └────────────────┘ └────────────────┘                    │
│                                                                              │
│  Default-deny egress: forced DNS, redirect revalidation, private /           │
│  loopback / metadata destination blocking                                    │
│  Short-lived repo-scoped credentials from credential broker                  │
│  CPU / memory / disk / process / network limits                              │
└───────────────┬──────────────────────────────────────────────────────────────┘
                │ encrypted tenant-scoped workspace blobs / snapshots
                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                         DURABLE CONTROL STATE                                │
│                                                                              │
│  ┌─────────────────────┐  ┌────────────────────┐  ┌──────────────────────┐   │
│  │ Event Store         │  │ Model Replay Inputs│  │ Session Runtime      │   │
│  │                     │  │                    │  │ + Scratchpad         │   │
│  │ Append-only events  │  │ request hash       │  │ workflow owner/epoch │   │
│  │ per-session order   │  │ recorded response  │  │ status + budgets     │   │
│  │ causal event IDs    │  │ tool decision ref  │  │ plan + key facts     │   │
│  │ authoritative state │  │ encrypted blobs    │  │ stale-write guards   │   │
│  └─────────────────────┘  └────────────────────┘  └──────────────────────┘   │
│                                                                              │
│  ┌─────────────────────┐  ┌────────────────────┐  ┌──────────────────────┐   │
│  │ Quota + Idempotency │  │ Tool Receipts      │  │ S3 Snapshot / Blob   │   │
│  │                     │  │                    │  │ Storage              │   │
│  │ tenant reservations │  │ tool_call_id       │  │ READY after integrity│   │
│  │ session create keys │  │ request hash       │  │ validation           │   │
│  │ atomic accounting   │  │ STARTED / COMPLETE │  │ workspace manifest   │   │
│  │                     │  │ FAILED / UNKNOWN   │  │ tenant key metadata  │   │
│  └─────────────────────┘  │ execution lease    │  │ encrypted payloads   │   │
│                           └────────────────────┘  └──────────────────────┘   │
│                                                                              │
│  ┌──────────────────────┐                                                    │
│  │ Audit Outbox / Kafka │  → enterprise SIEM / compliance consumers          │
│  └──────────────────────┘                                                    │
│                                                                              │
│  Control plane writes the event / runtime stores. Sandbox writes workspace   │
│  snapshot and blob artifacts through the authorized storage path.            │
└──────────────────────────────────────────────────────────────────────────────┘
`;

export const reactLoopAscii = `
--- Autonomous ReAct Loop: Observe → Plan → Act → Reflect ---

  USER: "Fix the flaky integration test in auth-service and open a PR."

  ┌────────────────────────────────────────────────────────────────────────┐
  │ 1. OBSERVE                                                             │
  │    • Load pinned scratchpad + recent durable events                    │
  │    • Read repository state through tools in the sandbox                │
  │    • Optional docs RAG retrieves tenant-scoped documentation           │
  │    • Repository / issue / browser / package content is UNTRUSTED DATA  │
  │    • Tool policy, tenant policy, and capabilities remain in trusted    │
  │      control-plane state                                               │
  └────────────────────────────────┬───────────────────────────────────────┘
                                   ▼
  ┌────────────────────────────────────────────────────────────────────────┐
  │ 2. PLAN (LLM Gateway)                                                  │
  │    • Reserve token budget and create model_request_id                  │
  │    • Send trusted system / tool policy plus untrusted evidence         │
  │    • Record request hash + encrypted model response as replay input    │
  │    • Select next tool call and persist its decision                    │
  │    • Stream only concise progress summaries, never private chain       │
  │      of thought                                                        │
  └────────────────────────────────┬───────────────────────────────────────┘
                                   ▼
  ┌────────────────────────────────────────────────────────────────────────┐
  │ 3. ACT                                                                 │
  │    • Create stable tool_call_id and durable ToolCallStarted event      │
  │    • Validate capability, repo scope, credentials, network, limits     │
  │    • Dispatch through VM tool sidecar                                  │
  │    • Shell stdout / stderr capped at 8KB, larger output → blob ref     │
  │    • Durable receipt: STARTED / COMPLETED / FAILED / UNKNOWN           │
  │    • Retry uses the receipt first, while UNKNOWN external effects are  │
  │      reconciled rather than blindly re executed                        │
  └────────────────────────────────┬───────────────────────────────────────┘
                                   ▼
  ┌────────────────────────────────────────────────────────────────────────┐
  │ 4. REFLECT & LOOP                                                      │
  │    • Test results and bounded tool output feed the next observation    │
  │    • Context pressure → summarize older turns into pinned scratchpad   │
  │    • Latest failing test retains an authorized full blob reference     │
  │    • Idle timeout → checkpoint / snapshot Firecracker workspace        │
  │    • Cancel request → durable CANCEL_REQUESTED, stop sidecar, reconcile│
  │      UNKNOWN effects, then finalize CANCELLED                          │
  │    • Success → git push + PR when requested and policy permits         │
  │    • Otherwise loop, with maximum 3 retries per error class            │
  │    • Exhaustion → FAILED with durable handoff state                    │
  └────────────────────────────────────────────────────────────────────────┘

  The event log records the durable workflow state. Model replay inputs
  preserve prior model decisions. Tool receipts prevent unsafe duplicate
  side effects. Progress streaming exposes operational summaries only.
`;

export const snapshotAscii = `
--- Multi-Day Persistence: Event Log + Workspace Checkpoint + Model Replay ---

  DAY 1: Session execution

    Event 1   SessionCreated
              {tenant_id, session_id, repository_id, budget}

    Event 2   MicroVMProvisioned
              {sandbox_id, tier: "firecracker"}

    Event 3   GitCloneCompleted
              {commit_sha: abc123}

    Event 4   ModelRequestCompleted
              {model_request_id, request_hash, response_ref}

    Event 5   ToolCallCompleted
              {tool_call_id, outcome_hash, result_ref}

    ...

    Event 42  IdleTimeout
              {reason: "user_away_30m"}

    Snapshot workflow:
      1. Quiesce or safely checkpoint the Firecracker VM
      2. Revoke / scrub transient credentials
      3. Persist encrypted disk + memory snapshot to S3
      4. Persist durable workspace manifest for uncommitted files
      5. Validate rootfs, memory, manifest, and encryption metadata
      6. Mark snapshot READY only after required artifacts are durable
      7. Record SnapshotCreated with event_id_at_snapshot

  DAY 3: User returns

    Worker replays durable events → rebuilds orchestrator state
    Recorded model response and tool decision are reused for unfinished
    recovery work

    Event 43  SnapshotRestored
              {snapshot_id, status: "READY"}

    Event 44  ToolCallCompleted
              {tool_call_id, tool: "git_push", outcome: "success"}

    Event 45  PullRequestCreated
              {pr_url: "github.com/.../pull/42"}

    Event 46  SessionCompleted
              {status: "COMPLETED"}

  Recovery precedence:
    • Valid Firecracker snapshot + workspace manifest → fast resume
    • Invalid snapshot → restore another valid snapshot when available
    • Otherwise reconstruct committed git state + durable workspace manifest
    • Replay event log and recorded model / tool decisions
    • Never blindly re execute a completed external side effect

  Event log = authoritative orchestrator / business state.
  Model replay inputs = recorded model decisions for recovery.
  Snapshot = workspace checkpoint and latency optimization, not a substitute
  for durable events.

  GVisor sessions use durable workspace checkpoints and event replay rather
  than assuming Firecracker VM memory snapshot semantics. Firecracker snapshot
  artifacts require READY-state integrity validation before restore.
`;
