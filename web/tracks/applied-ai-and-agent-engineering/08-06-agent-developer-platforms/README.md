# Internal developer platforms and agent enablement

> Study notes · Applied AI & Agent Engineering · Chapter 8: Real-World Agentic Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Five teams build five agents, each with its own retry logic, tool credentials, logging and evaluation. Nobody can say what the organisation spends on models or which agent is able to call a delete endpoint. A platform's job is to make the safe way the easiest way. If it turns into a ticket queue instead, teams route around it.

## Mental model

Think of a paved road. The platform owns what must be consistent across agents: identity, policy, budgets, telemetry and the paths to models and tools. Product teams own what requires domain knowledge: instructions, domain tools, evaluation cases and responsibility for outcomes. The platform is a product whose users are developers, and it has to win adoption.

## How it works

### Split the responsibilities

| Capability | Platform provides | Team owns |
|---|---|---|
| Models | Gateway, quotas, approved catalogue | Choice within the catalogue, prompts |
| Tools | Registry, gateway, credential brokering | Tool behaviour and schema |
| Runtime | Harness, durable state, sandbox | Workflow and stopping rules |
| Quality | Evaluation runner, release gates | Cases, graders and thresholds |
| Operations | Traces, cost reports, kill switches | On-call and incident response |

### The agent manifest

The manifest is the contract between a team and the platform.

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

The platform can validate it, generate permissions from it, attribute cost to it and refuse anything outside it.

### Two gateways

A **model gateway** holds provider keys, authenticates callers, applies [quotas and fallbacks](../07-05-rate-limiting-fallbacks/README.md), supports [routing](../07-06-model-routing/README.md), records usage and redacts where required.

A **tool gateway** and registry describe each tool once (owner, schema, side-effect class, risk tier, idempotency support) and enforce [tool-level policy](../06-06-tool-security-policy/README.md) at call time. It attaches short-lived credentials, as described in [agent identity and governance](../08-07-agent-identity-governance/README.md). Protocols such as the Model Context Protocol standardise how tools are described and called. A protocol is not a policy, so the gateway still decides who may call what.

Enforce rules at the gateways, not in an SDK. An SDK is a convenience that a team can skip. A gateway is hard to skip when [egress controls](../../ai-infrastructure-and-llm-systems/07-07-network-boundaries-egress/README.md) block direct routes from the runtime, provider keys live only in the gateway and internal systems reject calls that did not come through it. Those three conditions are what make it safe to let teams bring their own loop. They do not cover code that runs elsewhere with its own credentials.

```mermaid
flowchart TB
    subgraph teams["Product teams"]
        A["Manifest, prompts, domain tools,<br/>evaluation cases"]
    end
    subgraph control["Platform control plane"]
        G["Release gates"]
        R["Agent and tool registry"]
        P["Policy and budgets"]
    end
    subgraph data["Platform data plane"]
        H["Managed runtime and sandbox"]
        MG["Model gateway"]
        TG["Tool gateway"]
    end
    A --> G
    G -->|"fail"| A
    G -->|"pass"| R
    R --> H
    P --> MG
    P --> TG
    H --> MG
    H --> TG
    MG --> M["Model providers"]
    TG --> S["Internal systems"]
    MG --> O["Traces, cost, audit"]
    TG --> O
```

### Paved road services

Offer a template that produces a working agent with tracing, budgets and one evaluation case on the first day. Provide the [harness](../05-06-harness-architecture/README.md), [durable execution](../08-01-workflow-engines/README.md), sandboxes and an [evaluation and release pipeline](../07-09-release-and-continuous-eval/README.md) as services. Define trust tiers, for example sandbox, internal read-only, internal write and customer-facing, with requirements that rise at each step, so that low-risk experiments move fast and risky ones get review.

### Changing the platform safely

A change to the harness, a gateway default or the model catalogue reaches every agent at once, and the platform team rarely knows what each one depends on. Run every team's evaluation suite against a platform release before rolling it out, move a few volunteer agents first and keep the previous version available. Retiring a model needs a published date, a suggested replacement and each owner's evaluation results on it, because a prompt tuned to one model may not carry over to another.

### Measuring whether it works

Track time from an empty repository to a first agent in production, the share of model and tool calls that pass through the gateways, the share of agents with a passing evaluation suite and the share of spend that has no owner. Low adoption with high satisfaction among the few users usually means that onboarding is the barrier.

### Availability

The gateways sit on every request path. Decide in advance how they fail: writes fail closed when policy cannot be evaluated, telemetry fails open and drops with a counter, and cached policy decisions have a short, explicit lifetime. Separate capacity by tenant so that one team's burst cannot exhaust connection pools for everyone.

## Worked example

### Sharing a model quota

[SIMULATED] Assume 1,000,000 input tokens per minute from a provider. Three agents hold reservations and the rest is shared. Unused reservations are lent out and reclaimed when the owner returns.

```text
                 reserved    demand     granted
support agent    400,000     150,000    150,000
billing agent    200,000     200,000    200,000
research job     100,000     600,000    600,000
shared pool      300,000
total                        950,000    950,000   (within 1,000,000)

the research job draws: 100,000 own + 300,000 shared + 200,000 lent by support
support returns to 400,000: the research job drops to 400,000 as buckets refill
```

Without lending, the research job would have been held at 400,000 while capacity sat idle.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Mandatory gateways | Policy that is hard to skip | A critical dependency you must operate well |
| Optional SDK only | Easy adoption | Inconsistent behaviour and weak guarantees |
| Opinionated managed runtime | Teams ship quickly | Unusual agents do not fit |
| Protocol-level integration only | Framework freedom | Teams rebuild state and recovery |
| Manual review for every agent | Careful oversight | Lead time that drives people to work around it |

A reasonable default is mandatory gateways, an optional but attractive runtime and automated gates whose strictness follows the trust tier.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Teams call providers directly | Platform is slow or restrictive | Outbound traffic that skips the gateway | Block egress and fix the friction |
| All agents stop together | Gateway outage | Gateway health and dependencies | Redundancy and a defined degraded mode |
| One agent starves others | Shared quota without reservations | Tokens by agent | Reservations and budgets |
| Registry full of unused tools | No owner or expiry | Date of last call | Require owners, deprecate |
| Agents break after a tool change | Unversioned schema | Errors after the tool deploy | Versioned tools and compatibility tests |
| Spend cannot be explained | Calls without ownership tags | Share of unattributed usage | Gateway rejects calls with no run identity |

## Build it yourself

Build a gateway that reads a manifest, rejects unlisted tools and over-budget calls and tags every call with agent and run.

1. Register two agents and two fake tools.
2. Inject a call to an unlisted tool and a loop that exceeds its step budget.
3. Stop the policy store while requests are in flight.

Measure blocked calls, the share of usage attributed to an owner and how writes and reads behave during the outage.

## Check your understanding

1. **Why enforce policy at gateways and not in the SDK?** A library can be bypassed, while a network path can be closed.
2. **What should stay with product teams?** Domain behaviour, evaluation cases and accountability for results.
3. **Why version tools?** Running agents and stored state depend on the old shape.
4. **How should a gateway fail when policy is unavailable?** Closed for writes and according to an explicit rule for reads.
5. **What shows that a platform is failing its users?** Teams working around it, or long waits to ship a first agent.
6. **Why use trust tiers?** Review effort should follow risk, not apply uniformly.

## Related topics

- [Harness architecture: runtime, policies, tools and verification](../05-06-harness-architecture/README.md)
- [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md)
- [Rate limiting, concurrency control and provider fallbacks](../07-05-rate-limiting-fallbacks/README.md)
- [Enterprise agent identity, governance and lifecycle management](../08-07-agent-identity-governance/README.md)
- [End-to-end agentic platforms for production workloads](../08-08-end-to-end-agentic-platform/README.md)

## Further reading

- Model Context Protocol specification.
- Skelton and Pais, "Team Topologies", IT Revolution, 2019.
