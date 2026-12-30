# End-to-end agentic platforms for production workloads

> Study notes · Applied AI & Agent Engineering · Chapter 8: Real-World Agentic Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Every part of an agent platform can work on its own while the whole still misbehaves. A worker pauses, its lease expires, a second worker repeats a payment and the trace shows two successful calls. Production workloads need the hand-offs between queue, state, model, tools and telemetry to hold under crashes, overload and releases.

## Mental model

Split the system into a control plane that decides what is allowed (agent versions, policy, budgets, releases) and a data plane that executes runs. Four invariants hold the data plane together:

1. Every run is a durable state machine that any worker can continue.
2. Every side effect passes through one gateway with a stable key.
3. Every step is traced and names the release bundle that produced it.
4. Your own changes to behaviour reach production only through a release, and monitoring catches the drift in providers and tools that you do not control.

## How it works

### Reference architecture

```mermaid
flowchart TB
    C["Clients and event triggers"] --> API["Run API<br/>(idempotent submit, admission)"]
    API --> S["Run state and history"]
    API --> Q["Queues by priority and tenant"]
    Q --> W["Workers running the harness"]
    W <--> S
    W --> MG["Model gateway"]
    W --> TG["Tool gateway"]
    W --> MEM["Memory and retrieval"]
    TG --> SB["Sandbox"]
    TG --> X["Systems of record"]
    subgraph cp["Control plane"]
        REG["Registry, policy, budgets"]
        REL["Evaluation and release"]
    end
    REG --> API
    REG --> TG
    REL --> W
    W --> O["Telemetry and audit"]
    TG --> O
```

Each box has a fuller treatment elsewhere in these notes:

| Concern | Where it is covered |
|---|---|
| Loop, states and transitions | [State machines](../05-05-agent-state-machines/README.md), [harness architecture](../05-06-harness-architecture/README.md) |
| Durable execution and waits | [Workflow engines](../08-01-workflow-engines/README.md) |
| Context and memory | [Context assembly](../05-01-context-assembly/README.md), [memory architecture](../04-06-memory-architecture/README.md) |
| Failure handling and quotas | [Retries and recovery](../07-04-retries-timeouts-recovery/README.md), [rate limits and fallbacks](../07-05-rate-limiting-fallbacks/README.md) |
| Identity and governance | [Agent identity](../08-07-agent-identity-governance/README.md), [platform enablement](../08-06-agent-developer-platforms/README.md) |
| Telemetry and release | [Observability](../07-01-agent-observability/README.md), [release management](../07-09-release-and-continuous-eval/README.md) |

### The life of a run

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Run API
    participant S as State store
    participant W as Worker
    participant M as Model gateway
    participant T as Tool gateway
    C->>A: submit task with request key
    A->>A: authenticate, admit, choose bundle
    A->>S: create run as queued
    A-->>C: run id
    W->>S: take lease, fencing token 7
    W->>M: model call within budget
    M-->>W: proposed tool call
    W->>S: record intent with token 7
    W->>T: call with idempotency key
    T->>T: check policy and execute
    T-->>W: result
    W->>S: record result with token 7
    W->>S: park for approval, release lease
    C->>A: approve the action
    A->>S: record approval and requeue
```

### The client contract

A run can outlast any HTTP request, so the API returns a run ID at once. Clients then poll or subscribe to an ordered event stream in which every event has a sequence number. After a disconnect they resume from the last number they saw, and the server replays from the stored history. Closing the connection is not cancellation. Offer an explicit cancel call, and report which effects had already happened when it arrived.

### What every internal message carries

Subsystems stay composable when they agree on a small envelope: run ID, step ID, call ID, tenant and principal, bundle version, deadline, remaining budget, trace context and the current fencing token. A component that drops one of these breaks a feature somewhere else, usually attribution or cancellation.

### Leases and fencing

A worker holds a run under a lease with an expiry. A paused or partitioned worker may not know its lease has lapsed, so each new lease gets a higher fencing token and the store rejects older ones.

```sql
UPDATE runs
SET state = :next_state, version = version + 1
WHERE run_id = :run_id
  AND fencing_token = :token
  AND version = :expected_version;
```

If no row is updated, the worker has lost ownership or is working from stale state, and it must stop. This protects platform state only. A stale worker can still call an external system, which is why tools also need [idempotency keys](../02-02-tool-execution-infrastructure/README.md), and why the tool gateway can check the token too.

### Failure behaviour by component

| Component down | Intended behaviour |
|---|---|
| Worker | Lease expires, another worker resumes from history |
| Model provider | Evaluated fallback, otherwise runs wait in the queue with a deadline |
| Tool or system of record | Breaker opens, affected runs park or report partial results |
| State store | Stop accepting runs and stop executing side effects |
| Policy engine | Writes fail closed |
| Telemetry | Drop and count, never block the run |
| Control plane | Data plane continues on cached configuration for a bounded time |

Admission control at the API, separate queues per tenant and priority, and a maximum attempt count keep overload and poison inputs contained. A run that crashes three workers belongs in quarantine, not at the head of the queue.

### A sensible build order

Start with one agent that has a tool journal, budgets and traces. Add the tool gateway and policy next, then durable waits and approvals, then multi-tenant quotas, then automated release gates. Each step is useful alone, and skipping the journal makes every later step harder.

## Worked example

### Sizing the data plane

[SIMULATED] Assume 20 new runs per second, 90 seconds of active time per run, 8 model calls of 6,000 input and 500 output tokens each, 8 tool calls per run and 100 concurrent runs per worker.

```text
active runs        = 20 x 90                     = 1,800
model calls        = 20 x 8                      = 160 per second
input tokens       = 160 x 6,000 x 60            = 57,600,000 per minute
output tokens      = 160 x 500 x 60              = 4,800,000 per minute
state writes       = 20 x (8 model + 8 intent + 8 result) = 480 per second
workers            = 1,800 / 100 runs each       = 18 before headroom

if 10% of runs wait one hour for approval:
parked runs        = 20 x 0.10 x 3,600           = 7,200, holding no worker
```

The process and database numbers are modest. The token rate is not, so check model quota or serving capacity first. [Capacity planning and cost attribution](../../ai-infrastructure-and-llm-systems/06-08-capacity-planning-cost/README.md) covers the serving side.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Queue with durable state | Survives crashes and long waits | More moving parts and asynchronous client APIs |
| Synchronous request handling | Simple and fast to build | Lost work on restart, poor fit for long tasks |
| One shared runtime | Consistent guarantees | A shared failure domain and release cadence |
| Runtime per team | Independence | Repeated reliability work |
| Buying an orchestration engine | Proven durability | Its execution model and operational cost |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| An action executed twice | Stale worker or missing key | Fencing rejections and tool-side records | Keys on every write, fence at the gateway |
| Runs stay in `running` for hours | Lost lease with no reaper | Age of runs by state | Heartbeats and a reaper |
| Queue grows without bound | No admission control | Age of the oldest queued run | Reject early, shed batch work |
| Workers crash in a loop | Poison run retried forever | Attempts per run | Attempt limit and quarantine |
| Parked runs fail after a deploy | State schema or tool change | Version stored on the run | Compatible changes, pinned bundles |
| All runs slow when tracing is slow | Synchronous export | Latency against exporter health | Asynchronous export with drop |
| One tenant exhausts model quota | Shared pool | Tokens by tenant | Per-tenant budgets and queues |

## Build it yourself

Build a small platform: a queue, two workers, SQLite for state and history and one fake tool that records every effect.

1. Kill a worker between a tool call and its record.
2. Pause a worker beyond its lease, then let it continue.
3. Make the model stub fail for a minute.
4. Submit a task that crashes the worker every time.

Measure duplicate effects, rejected stale writes, runs lost and time to recover.

## Check your understanding

1. **Why add a fencing token to a lease?** A worker that has lost its lease may not know it, and the token lets the store refuse its writes.
2. **Why does fencing alone not protect external effects?** The outside system never sees the token unless something passes and checks it.
3. **Why release the lease while waiting for approval?** The wait can be long and needs no compute.
4. **What should happen if the policy engine is unavailable?** Writes stop until policy can be evaluated.
5. **What is likely to saturate first?** Model token throughput, since each run makes several large calls.
6. **How do you stop one bad input from taking down the fleet?** Limit attempts per run and quarantine it.

## Related topics

- [Harness architecture: runtime, policies, tools and verification](../05-06-harness-architecture/README.md)
- [Natural-language workflow engines and durable execution](../08-01-workflow-engines/README.md)
- [Internal developer platforms and agent enablement](../08-06-agent-developer-platforms/README.md)
- [Agent and LLM observability: traces, spans and execution timelines](../07-01-agent-observability/README.md)
- [Release management, experimentation and continuous evaluation](../07-09-release-and-continuous-eval/README.md)
- [Capacity planning, performance modelling and inference cost attribution](../../ai-infrastructure-and-llm-systems/06-08-capacity-planning-cost/README.md)

## Further reading

- Martin Kleppmann, "Designing Data-Intensive Applications", O'Reilly, 2017, on leases and fencing tokens.
