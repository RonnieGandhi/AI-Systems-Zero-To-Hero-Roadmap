# The agent platform: shared runtime, gateway, registry and supported paths

> Study notes · Applied AI & Agent Engineering · Chapter 10: Platforms and Reference Architectures. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Five teams build five agents, each with its own retry logic, tool credentials, logging and evaluation. Nobody can say what the organisation spends on models or which agent can call a delete endpoint. A shared platform fixes this only if its hand-offs hold, because every part can work alone while a paused worker still repeats a payment. It also has to be the easiest way to ship, or teams route around it.

## Mental model

Think of a paved road with two layers underneath. A **control plane** decides what is allowed (agent versions, policy, budgets, releases) and a **data plane** executes runs. The platform owns what must be consistent across agents, and product teams own what needs domain knowledge.

Four invariants hold the data plane together:

1. Every run is a durable state machine that any worker can continue.
2. Every side effect passes through one gateway with a stable key.
3. Every step is traced and names the release bundle that produced it.
4. Your own behaviour changes reach production only through a release, and monitoring catches drift in providers and tools you do not control.

## How it works

### Split the responsibilities

| Capability | Platform provides | Team owns |
|---|---|---|
| Models | Gateway, quotas, approved catalogue | Choice within the catalogue, prompts |
| Tools | Registry, gateway, credential brokering | Tool behaviour and schema |
| Runtime | Harness, durable state, sandbox | Workflow and stopping rules |
| Quality | Evaluation runner, release gates | Cases, graders, thresholds |
| Operations | Traces, cost reports, kill switches | On-call and incident response |

The contract between the two sides is a manifest.

```yaml
# synthetic example, the limits are not recommendations
agent: billing-helper
owner: team-billing
on_call: billing-oncall
models: [tier-small, tier-large]
tools:
  - {name: invoices.read, version: 3}
  - {name: refunds.create, version: 1, approval: required}
data_classes: [internal, customer]
budgets: {tokens_per_run: 200000, max_steps: 30, daily_spend_units: 5000}
evaluation: {suite: billing-regression, min_pass_rate: 0.92, safety_suite: required}
```

The platform validates it, generates permissions from it, attributes cost to it and refuses anything outside it. Ownership, risk tiers and retirement across many such manifests are [fleet governance](../10-02-agent-fleet-governance/README.md).

### The system as a whole

```mermaid
flowchart TB
    T["Team: manifest, prompts,<br/>domain tools, eval cases"]
    C["Clients and event triggers"]
    subgraph cp["Control plane"]
        REL["Release gates"]
        REG["Agent and tool registry,<br/>policy, budgets"]
    end
    subgraph dp["Data plane"]
        API["Run API (admission)"]
        S["Run state and history"]
        Q["Queues by tenant and priority"]
        W["Workers running the harness"]
        MG["Model gateway"]
        TG["Tool gateway"]
    end
    T --> REL
    REL -->|"pass"| REG
    C --> API
    REG --> API
    REG --> MG
    REG --> TG
    API --> S
    API --> Q
    Q --> W
    W <--> S
    W --> MG
    W --> TG
    MG --> M["Model providers"]
    TG --> X["Sandbox and systems of record"]
    W --> O["Telemetry and audit"]
    TG --> O
    MG --> O
```

The workers run a shared [harness](../05-07-harness-architecture/README.md), which holds the loop, budgets, verification and the single path for effects.

### Gateways and the registry

A **model gateway** holds provider keys, authenticates callers, applies [quotas and fallbacks](../09-05-rate-limiting-fallbacks/README.md), supports [routing](../09-06-model-routing/README.md), records usage and redacts where required.

A **tool registry** describes each tool once: owner, schema, version, side-effect class, risk tier and idempotency support. The **tool gateway** reads it, enforces [policy](../08-06-tool-security-policy/README.md) at call time and attaches short-lived [delegated credentials](../08-05-delegated-identity/README.md). [Interoperability protocols](../04-06-interoperability-protocols/README.md) standardise how tools are described and called. A protocol is not a policy, so the gateway still decides who may call what.

Enforce rules at the gateways, not only in an SDK, which a team can skip. A gateway is hard to skip when three things hold: [egress controls](../../ai-infrastructure-and-llm-systems/07-07-network-boundaries-egress/README.md) block direct routes from the runtime, provider keys live only in the gateway and internal systems reject calls that did not come through it. Those conditions make it safe to let teams bring their own loop. They do not cover code that runs elsewhere with its own credentials, and they do not make a permitted call a correct one.

### The life of a run

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Run API
    participant S as State store
    participant W as Worker
    participant T as Tool gateway
    C->>A: submit task with request key
    A->>S: create run as queued, pin release bundle
    A-->>C: run id
    W->>S: take lease, fencing token 7
    W->>W: model call through model gateway
    W->>S: record intent with token 7
    W->>T: call with idempotency key
    T->>T: check policy, execute
    alt result arrives
        T-->>W: result
        W->>S: record result with token 7
    else response lost
        W->>T: retry same key if tool supports it
        W->>S: otherwise record outcome unknown, reconcile
    end
    W->>S: next action needs approval, park and release lease
    C->>A: approve the exact action
    A->>S: record approval, requeue
```

A run can outlast any HTTP request, so the API returns a run ID at once. Clients poll or subscribe to an ordered event stream in which every event has a sequence number, and after a disconnect they resume from the last number seen. Closing the connection is not cancellation. Offer an explicit [cancel call](../05-05-cancellation-and-steering/README.md), and report which effects had already happened when it arrived.

Internal messages share a small envelope: run ID, step ID, call ID, tenant and principal, bundle version, deadline, remaining budget, trace context and fencing token. A component that drops one of these breaks a feature somewhere else, usually attribution or cancellation.

### Hand-offs that must survive a crash

A worker holds a run under a lease with an expiry. A paused or partitioned worker may not know its lease has lapsed, so each new lease gets a higher fencing token and the store rejects older ones.

```sql
UPDATE runs
SET state = :next_state, version = version + 1
WHERE run_id = :run_id
  AND fencing_token = :token
  AND version = :expected_version;
```

If no row is updated, the worker has lost ownership or holds stale state, and it must stop. This protects platform state only. A stale worker can still call an external system, so writes also need [idempotency keys](../04-03-idempotency-unknown-outcomes/README.md), and the tool gateway can check the token too. Replay and resume are covered in [durable execution](../05-04-checkpoints-durable-state/README.md).

### Overload and component failure

| Component down | Intended behaviour |
|---|---|
| Worker | Lease expires, another worker resumes from history |
| Model provider | Evaluated fallback, otherwise runs wait with a deadline |
| Tool or system of record | Breaker opens, affected runs park or report partial results |
| State store | Stop accepting runs and stop executing side effects |
| Policy engine | Writes fail closed, reads follow an explicit rule |
| Telemetry | Drop and count, never block the run |
| Audit log | Block the effects that must be recorded |
| Control plane | Data plane uses cached configuration for a bounded time |

The gateways sit on every request path, so their failure behaviour is a platform decision, not a per-team one. Cached policy decisions need a short, explicit lifetime. Admission control at the API, separate capacity and queues per tenant, and a maximum attempt count contain overload and poison inputs. A run that crashes three workers belongs in quarantine, not at the head of the queue.

### Supported paths

A supported path is a choice the platform has already made safe. Offer a template that produces a working agent with tracing, budgets and one evaluation case on the first day. Provide the harness, durable state, sandboxes and an [evaluation and release pipeline](../09-09-release-and-continuous-eval/README.md) as services. Define trust tiers, such as sandbox, internal read-only, internal write and customer-facing, with requirements that rise at each step, so that low-risk experiments move fast.

To build the platform itself, start with one agent that has a tool journal, budgets and traces. Add the tool gateway and policy, then durable waits and approvals, then multi-tenant quotas, then automated release gates. Skipping the journal makes every later step harder.

### Changing the platform safely

A change to the harness, a gateway default or the model catalogue reaches every agent at once, and the platform team rarely knows what each one depends on. Run every team's evaluation suite against a platform release, move a few volunteer agents first and keep the previous version available. Retiring a model needs a published date, a suggested replacement and each owner's evaluation results on it, because a prompt tuned to one model may not carry over.

### Measuring whether it works

Track time from an empty repository to a first agent in production, the share of model and tool calls through the gateways, the share of agents with a passing suite and the share of spend with no owner. Calls that bypass the gateways will not appear in gateway logs, so estimate that share from network and provider billing data.

## Worked example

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

The process and database numbers are modest. The token rate is not, so check model quota or [serving capacity](../../ai-infrastructure-and-llm-systems/06-08-capacity-planning-cost/README.md) first.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Mandatory gateways | Policy that is hard to skip | A critical dependency you must operate well |
| Optional SDK only | Easy adoption | Inconsistent behaviour, weak guarantees |
| Shared managed runtime | Consistent guarantees, fast shipping | Shared failure domain, unusual agents fit badly |
| Protocol integration only | Framework freedom | Teams rebuild state and recovery |
| Queue with durable state | Survives crashes and long waits | Asynchronous client APIs, more parts |
| Manual review of every agent | Careful oversight | Lead time that drives people around it |

A reasonable default is mandatory gateways, an optional but attractive runtime and automated gates whose strictness follows the trust tier.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| An action executed twice | Stale worker or missing key | Fencing rejections, tool-side records | Keys on every write, fence at the gateway |
| Runs stay `running` for hours | Lost lease with no reaper | Age of runs by state | Heartbeats and a reaper |
| Queue grows without bound | No admission control | Age of the oldest queued run | Reject early, shed batch work |
| Parked runs fail after a deploy | State schema or tool change | Versions stored on the run | Compatible changes, pinned bundles |
| One tenant exhausts model quota | Shared pool without limits | Tokens by tenant | Per-tenant budgets and queues |
| All agents stop together | Gateway outage | Gateway health and dependencies | Redundancy, a defined degraded mode |
| Teams call providers directly | Platform is slow or restrictive | Outbound traffic skipping the gateway | Block egress and fix the friction |
| Spend cannot be explained | Calls without ownership tags | Unattributed usage | Reject calls with no run identity |

## Build it yourself

Build a small platform: a queue, two workers, SQLite for state and history, a gateway that reads a manifest and one fake tool that records every effect.

1. Kill a worker between a tool call and its record.
2. Pause a worker beyond its lease, then let it continue.
3. Request an unlisted tool, and script a loop that exceeds its step budget.
4. Stop the policy store while requests are in flight.

Measure duplicate effects, rejected stale writes, runs lost, blocked calls and how writes and reads behave during the outage.

## Check your understanding

1. **Why enforce policy at gateways and not only in the SDK?** A library can be bypassed, while a network path can be closed.
2. **Why does fencing alone not protect external effects?** The outside system never sees the token unless something passes and checks it.
3. **Why release the lease while waiting for approval?** The wait can be long and needs no compute.
4. **What should stay with product teams?** Domain behaviour, evaluation cases and accountability for results.
5. **Why is a platform release riskier than an agent release?** It reaches every agent at once, including ones whose dependencies the platform team does not know.
6. **What is likely to saturate first in the sizing above?** Model token throughput, since each run makes several large calls.

## Related topics

- [Harness design: the policy and verification layer around the loop](../05-07-harness-architecture/README.md)
- [Governing many agents: inventory, ownership, data handling and retirement](../10-02-agent-fleet-governance/README.md)
- [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [Admission control, rate limits and provider fallback](../09-05-rate-limiting-fallbacks/README.md)
- [Tracing one run end to end across model calls, tools and agents](../09-01-agent-observability/README.md)

## Further reading

- Martin Kleppmann, "Designing Data-Intensive Applications", O'Reilly, 2017, on leases and fencing tokens.
- Skelton and Pais, "Team Topologies", IT Revolution, 2019.
- Model Context Protocol specification.
