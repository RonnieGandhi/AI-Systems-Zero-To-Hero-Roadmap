# Delegation topologies: orchestrators, specialists, handoffs and subagents

> Study notes · Applied AI & Agent Engineering · Chapter 7: Concurrency and Delegation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An orchestrator tells a specialist to "look into the billing issue". The specialist does not know which customer, which month or what has already been checked, so it returns a tidy general essay about billing, which the orchestrator passes to the user. A worse variant gives the specialist the orchestrator's credentials to save setup, and an instruction hidden in an invoice note now has write access. Delegation is a decision about what context and what authority move, and to whom.

## Mental model

Every delegation moves up to three things: an objective, some context and some authority. It also answers one question about control. Either it **returns** to the delegator, like a function call, or it **transfers** and stays moved, like a forwarded phone call.

A specialist is a function whose implementation happens to be an agent loop. Call it the way you would call an unreliable remote service: a complete request, a typed response, a deadline and checks on what comes back.

Three invariants keep the design tractable:

1. **One component owns each decision.** Someone specific decides that the task is done.
2. **Nothing is shared implicitly.** If the receiver needs a fact, it is in the request or reachable through a reference the request contains.
3. **Authority never grows on the way down.** A child can do no more than its parent may delegate.

## How it works

### Choose who holds control

| Pattern | Who decides what happens next | Shape |
|---|---|---|
| Router | A classifier or rule picks one specialist once | Dispatch |
| Handoff | The current agent transfers the conversation | Control moves and stays moved |
| Subagent (agent as tool) | The orchestrator calls and keeps control | Hub and spoke |
| Planner and executor | A planner writes steps, a scheduler assigns them | Plan drives execution |
| Hierarchy | Orchestrators delegate to sub-orchestrators | Tree |

A subagent is a child task with its own context, scoped tools, budget and deadline. It belongs to the parent, which collects its outcome. Running several at once raises separate problems, covered in [Concurrent branches: fan-out limits, backpressure and shared budgets](../07-04-concurrent-branches/README.md).

A planner need not be a separate agent. It can be one model call that returns a plan as data, after which ordinary code schedules the steps, as described in [Task graphs: decomposition, dependencies, scheduling and aggregation](../07-03-task-decomposition/README.md). A handoff suits a support conversation where one specialist should talk to the user for several turns. Subagents suit work where results must be combined or checked before anyone sees them.

```mermaid
flowchart TB
    U["User and their permissions"] --> O["Orchestrator<br/>owns goal, budget, answer"]
    O -->|"task spec, read-only billing scope"| B["Billing subagent"]
    O -->|"task spec, docs search only"| D["Docs subagent"]
    B -->|"typed findings"| V["Validate reply"]
    D -->|"typed findings"| V
    V --> O
    O -->|"handoff, control does not return"| H["Refunds agent<br/>own tool grant"]
    H -->|"replies from now on"| U
```

### Decide what context moves

| What moves | Receiver gets | Risk |
|---|---|---|
| Full history | Everything the sender saw | Noise, token cost, wider data exposure and any hostile text in it |
| Summary | The sender's reading of events | Dropped constraints and paraphrased identifiers |
| Task spec | Named inputs and constraints | Whatever the sender forgot to include |
| References | Pointers to records and files | Fails if the receiver cannot resolve them |

For subagents, a task spec with references is a good default. A handoff usually needs more, because the new agent faces the user and should not ask again for what was already said. Pass the user's constraints verbatim in either case.

```json
{
  "task_id": "t-19",
  "objective": "Explain why invoice inv-7 is higher than the previous month",
  "inputs": {"customer_id": "c-104", "invoice_ref": "inv-7", "compare_ref": "inv-6"},
  "already_known": ["The plan did not change", "No manual adjustments were applied"],
  "constraints": ["Read only", "Do not contact the customer"],
  "budget": {"steps": 8, "tokens": 40000},
  "output_schema": "billing_finding_v2"
}
```

And the reply:

```json
{
  "task_id": "t-19",
  "status": "partial",
  "findings": [{"claim": "Seat count rose from 40 to 55", "evidence": ["inv-7:line-2"]}],
  "unresolved": ["Usage charges for the last three days are not yet final"],
  "assumptions": ["Amounts are in the account currency"]
}
```

`already_known` cuts down repeated work. `evidence` lets the orchestrator check claims instead of trusting fluent prose. `unresolved` and `status` give the specialist an honest way to fail. Schema versioning and receiver checks belong to [Contracts between agents: messages, artefacts and verifiable handoffs](../07-05-agent-contracts/README.md).

### Decide what authority moves

The child's effective authority should be an intersection:

```text
child authority = what the user may do
                  AND what the parent may delegate
                  AND what the child's role needs
                  AND what this task allows
```

The runtime computes it and enforces it at the tool boundary. A line in the child's prompt saying "read only" is a request, not a control. Do not copy the parent's credentials into the child. Issue narrower ones, as in [Delegated identity: acting for a user without borrowing all their power](../08-05-delegated-identity/README.md). A handoff needs its own calculation: the new agent runs under its own grant, bounded by the user's rights, and does not inherit whatever the previous agent held.

Narrowing has limits. It does not stop a child from misusing what it was granted, from copying sensitive data it may read into its reply, or from returning text that steers the parent. A handoff that carries history also carries any injected instructions in it.

### The orchestrator loop

```python
def delegate(spec, specialist, parent, attempts=2):
    # For read-only specialists. Retrying one that writes needs more care.
    # The user's rights and the task's limits are enforced at each tool call.
    tools = specialist.allowed_tools & parent.delegable_tools
    child = parent.budget.carve(spec.budget)        # charged back to the parent
    problems = []
    for _ in range(attempts):
        reply = specialist.run(spec, budget=child, tools=tools)
        if reply.status == "needs_input":
            return reply
        problems = validate(reply, spec)            # schema, evidence resolves, scope
        if not problems:
            return reply
        spec = spec.with_feedback(problems)
    return Failed(spec.task_id, problems)
```

Validate in code where possible. Each cited reference should exist and belong to the same customer. That does not show the reference supports the claim, so check the claims that matter against the cited content. A reply that fails validation is a tool error, not an answer. A specialist that writes cannot simply be run again after a timeout, because the outcome of its actions may be unknown. See [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md).

### When a specialist needs more

A subagent that lacks a fact should not guess, and it should not turn to the user either. Give the reply a `needs_input` status carrying one specific question and the findings so far. The orchestrator answers from its own state, asks the user or drops the subtask. It then sends a new request that includes the answer and those findings, so work is not repeated. This keeps specialists stateless between calls, which makes read-only ones easy to retry, replace and test against recorded requests.

```mermaid
sequenceDiagram
    participant U as User
    participant O as Orchestrator
    participant B as Billing subagent
    U->>O: why is my invoice higher
    O->>B: task spec with read-only billing tools
    B-->>O: needs_input, which month to compare
    O->>O: answer from own state
    O->>B: new request with answer and prior findings
    B-->>O: findings with evidence refs
    O->>O: validate refs and check claims
    O-->>U: answer with sources and open points
```

The specialist never addresses the user. That keeps one voice and one place where output policy applies.

### What makes a specialist, and how work reaches it

Define a specialist by its tools, context and permissions more than by a persona line. A billing specialist has billing read tools and billing documentation. Release its prompt the way you would release a service that others depend on.

To route, use rules where the signal is explicit, such as a product identifier, and a small classifier or model call where it is not. Always provide a fallback for unclear cases. Count handoffs per conversation and cap them, so two agents cannot bounce a request forever.

### Background delegation

Some work should not block the parent. That breaks the rule that the parent collects the child, so hand the child to an owner that outlives the parent. A background child needs a durable record, a completion notification and someone who collects or cancels it. Its authority needs its own expiry. While it is pending, the parent must not guess the result.

## Worked example

[SIMULATED] Assume the router picks correctly 90% of the time, and a specialist succeeds 92% of the time when routed correctly and 40% when not.

```text
overall = 0.90 x 0.92 + 0.10 x 0.40 = 0.868

router to 95%:       0.95 x 0.92 + 0.05 x 0.40 = 0.894
specialist to 95%:   0.90 x 0.95 + 0.10 x 0.40 = 0.895
specialist rejects half of misrouted tasks, which then route correctly:
                     0.90 x 0.92 + 0.05 x 0.92 + 0.05 x 0.40 = 0.894
```

The last line also assumes that no correctly routed task is rejected. Under these inputs a cheap "this is not mine" status is worth about as much as a five point router improvement. Measure routing and specialist success separately, or you cannot know which to work on.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Model-driven orchestrator | Adapts the plan to findings | Variable cost and harder testing |
| Code-driven orchestration | Predictable and testable | Only handles anticipated shapes |
| Handoff | A specialist converses directly | Harder to keep one place for policy and verification |
| Subagent | Parent checks results and keeps control | Every exchange passes through the parent |
| Narrow task spec | Focus and less data exposure | Omissions when the spec is incomplete |
| Deeper hierarchy | Manages very large tasks | Each level loses detail and adds delay |

Default to subagents under one orchestrator. Use a handoff when the specialist truly has to own the conversation, and add a level of hierarchy only when the orchestrator's own context is demonstrably the limit.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Generic or off-target results | Underspecified delegation | The literal spec sent | Required fields and known facts |
| Wrong claim reaches the user | Reply accepted unchecked | Whether evidence resolves and supports it | Validate references and verify key claims |
| Specialist acts beyond its role | Inherited credentials | Identity on downstream calls | Intersected, per-child authority |
| Orchestrator context fills up | Full transcripts returned | Size of each reply | Return findings and references only |
| Requests bounce between agents | Overlapping scopes, no hop limit | Handoff trace | Clear ownership, hop cap and fallback |
| User repeats themselves after a handoff | History or constraints not carried | What the new agent received | Carry stated facts and constraints verbatim |

## Build it yourself

Build an orchestrator with two specialists backed by scripted fake models.

1. Define the request and reply schemas and reject anything that does not validate.
2. Compute each child's tools as an intersection, and log every denied call.
3. Inject a specialist that returns a confident claim citing a reference that does not exist.
4. Inject a second fault: an input record containing an instruction to call a write tool.
5. Measure which faults are caught and where. Then swap in real models and measure routing and specialist success separately.

## Check your understanding

1. **How does a handoff differ from calling an agent as a tool?** A handoff moves control of the conversation. A tool-style call returns to the caller.
2. **Why include what is already known?** It reduces repeated work and makes it less likely that the specialist silently contradicts established facts.
3. **What bounds a child's authority?** The intersection of the user's rights, what the parent may delegate, the child's role and the task.
4. **What does downscoping not prevent?** Misuse within the granted scope, leaking readable data in the reply and injected text travelling back to the parent.
5. **When is a planner better as a single call plus code?** When the plan can be fixed up front and scheduling needs no judgement.
6. **What changes for a background child?** It needs a durable owner, a notification path, its own authority expiry and someone to collect or cancel it.

## Related topics

- [The case for a second agent: isolation and parallelism against coordination cost](../07-01-when-to-use-multi-agent/README.md)
- [Task graphs: decomposition, dependencies, scheduling and aggregation](../07-03-task-decomposition/README.md)
- [Concurrent branches: fan-out limits, backpressure and shared budgets](../07-04-concurrent-branches/README.md)
- [Contracts between agents: messages, artefacts and verifiable handoffs](../07-05-agent-contracts/README.md)
- [Delegated identity: acting for a user without borrowing all their power](../08-05-delegated-identity/README.md)

## Further reading

- Wu et al., "AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation", arXiv, 2023.
- Hong et al., "MetaGPT: Meta Programming for A Multi-Agent Collaborative Framework", ICLR 2024.
