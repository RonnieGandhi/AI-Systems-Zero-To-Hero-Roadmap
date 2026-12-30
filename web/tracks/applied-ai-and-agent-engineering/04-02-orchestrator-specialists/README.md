# Orchestrator, planner and specialist-agent architectures

> Study notes · Applied AI & Agent Engineering · Chapter 4: Multi-Agent Systems & Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An orchestrator tells a specialist to "look into the billing issue". The specialist does not know which customer, which month or what has already been checked, so it returns a tidy general essay about billing problems, which the orchestrator then passes to the user. Most failures of these architectures live in what gets delegated and what gets accepted back.

## Mental model

The orchestrator owns the goal, the state, the budget and the final answer. A specialist is a function whose implementation happens to be an agent loop. Call it the way you would call an unreliable remote service: a complete typed request, a typed response, a deadline and validation of what comes back.

Two invariants keep the design tractable:

1. **One component owns each decision.** Someone specific decides that the task is done.
2. **Nothing is shared implicitly.** If a specialist needs a fact, it is in the request or reachable through a reference the request contains.

## How it works

### Choose who holds control

| Pattern | Who decides what happens next | Shape |
|---|---|---|
| Router | A classifier picks one specialist once | Dispatch and return |
| Hand-off | The current agent transfers the conversation | Control moves and stays moved |
| Agents as tools | The orchestrator calls specialists and keeps control | Hub and spoke |
| Planner and executor | A planner writes steps, a scheduler assigns them | Plan drives execution |
| Hierarchy | Orchestrators delegate to sub-orchestrators | Tree |

A planner is not necessarily a separate agent. It can be one model call that returns a plan as data, after which ordinary code schedules the steps. That code is cheaper and more predictable than a model deciding the order each time. Plan representation is covered in [ReAct, planning and structured task execution](../03-03-react-and-planning/README.md).

A hand-off suits a support conversation where one specialist should talk to the user for several turns. Agents as tools suit work where results must be combined or checked before anyone sees them.

### The delegation contract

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

`already_known` cuts down repeated work. `evidence` lets the orchestrator check claims instead of trusting fluent prose. `unresolved` and `status` give the specialist an honest way to fail.

### The orchestrator loop

```python
def delegate(spec, specialist, budget, attempts=2):
    child = budget.carve(spec.budget)          # charged back to the parent
    for _ in range(attempts):
        reply = specialist.run(spec, budget=child, tools=specialist.allowed_tools)
        problems = validate(reply, spec)       # schema, evidence resolves, scope
        if not problems:
            return reply
        spec = spec.with_feedback(problems)
    return Failed(spec.task_id, problems)
```

Validate in code where possible. Each cited reference should exist and belong to the same customer. That does not show the reference supports the claim, so check the claims that matter against the cited content. A reply that fails validation is a tool error, not an answer.

### When a specialist needs more

A specialist that lacks a fact should not guess, and in an agents-as-tools design it should not turn to the user either. Give the reply schema a `needs_input` status carrying one specific question and the findings so far. The orchestrator answers from its own state, asks the user or drops the subtask. It then sends a new request that includes the answer and those findings, so the work is not repeated.

This keeps specialists stateless between calls, which makes them easy to retry and replace. It also gives each specialist a narrow interface that can be tested and versioned on its own, with recorded requests and expected reply properties. Release a specialist prompt the way you would release a service that others depend on.

### What makes a specialist

Define it by its tools, context and permissions more than by a persona line. A billing specialist has billing read tools and billing documentation. It should not inherit the orchestrator's credentials. The permission model is the same as for any tool, as described in [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md).

```mermaid
sequenceDiagram
    participant U as User
    participant O as Orchestrator
    participant B as Billing specialist
    participant D as Docs specialist
    U->>O: why is my invoice higher
    O->>O: plan two subtasks
    O->>B: task spec, read-only billing tools
    O->>D: task spec, documentation search
    B-->>O: findings with evidence refs
    D-->>O: policy text with source refs
    O->>O: validate refs and check for conflicts
    O->>B: one follow-up, gap named
    B-->>O: revised finding
    O-->>U: answer with sources and open points
```

The specialists never address the user. That keeps one voice and one place where policy applies to output.

### Routing

Use rules where the signal is explicit, such as a product identifier, and a small classifier or model call where it is not. Always provide a fallback for unclear cases, and limit the number of hand-offs so two agents cannot bounce a request forever.

## Worked example

### Where to invest first

[SIMULATED] Assume the router picks correctly 90% of the time, a specialist succeeds 92% of the time when routed correctly and 40% when not.

```text
overall = 0.90 x 0.92 + 0.10 x 0.40 = 0.868

router to 95%:       0.95 x 0.92 + 0.05 x 0.40 = 0.894
specialist to 95%:   0.90 x 0.95 + 0.10 x 0.40 = 0.895
allow a specialist to reject a misrouted task, recovering half of them:
                     0.90 x 0.92 + 0.10 x 0.50 x 0.92 + 0.10 x 0.50 x 0.40 = 0.894
```

A cheap "this is not mine" status is worth about as much here as a significant router or specialist improvement. Measure the parts separately, or you cannot know which one to work on.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Model-driven orchestrator | Adapts the plan to findings | Variable cost and harder testing |
| Code-driven orchestration | Predictable and testable | Only handles anticipated shapes |
| Full history passed to specialists | Less lost context | Tokens, noise and wider data exposure |
| Narrow task spec | Focus and less data exposure | Omissions when the spec is incomplete |
| Deeper hierarchy | Manages very large tasks | Each level loses detail and adds delay |

Keep the tree shallow. Add a level only when the orchestrator's own context is demonstrably the limit.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Generic or off-target results | Underspecified delegation | The literal spec sent | Required fields and known facts |
| Wrong claim reaches the user | Reply accepted unchecked | Whether evidence resolves | Validate references and verify key claims |
| Specialist acts beyond its role | Inherited credentials | Identity on downstream calls | Scope per specialist |
| Orchestrator context fills up | Full transcripts returned | Size of each reply | Return findings and references only |
| Requests bounce between agents | Overlapping scopes, no hop limit | Hand-off trace | Clear ownership, hop cap and fallback |

## Build it yourself

Build an orchestrator with two specialists backed by scripted fake models.

1. Define the request and reply schemas and reject anything that does not validate.
2. Inject a specialist that returns a confident claim citing a reference that does not exist.
3. Inject a second fault in which one specialist times out.
4. Check that the final answer states what is missing. Then swap in real models and measure routing and specialist success separately.

## Check your understanding

1. **How does a hand-off differ from calling an agent as a tool?** A hand-off moves control of the conversation. A tool-style call returns to the caller.
2. **Why include what is already known?** It reduces repeated work and makes it less likely that the specialist contradicts established facts without saying so.
3. **What should the orchestrator do with an unsupported claim?** Reject or verify it before it reaches the user.
4. **Why should specialists have their own permissions?** A mistake or injection in one then has limited reach.
5. **When is a planner better as a single call plus code?** When the plan can be fixed up front and scheduling needs no judgement.
6. **What is the role of a fallback route?** To handle requests no specialist clearly owns instead of forcing a wrong one.

## Related topics

- [When to use multi-agent systems and when not to](../04-01-when-to-use-multi-agent/README.md)
- [Parallel agents, subagents and delegated execution](../04-03-parallel-agents-subagents/README.md)
- [Task decomposition, dependency graphs and result aggregation](../04-04-task-decomposition/README.md)
- [Shared state, message passing and inter-agent contracts](../04-05-shared-state-contracts/README.md)
- [Model selection and routing based on task requirements](../07-06-model-routing/README.md)

## Further reading

- Wu et al., "AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation", arXiv, 2023.
- Hong et al., "MetaGPT: Meta Programming for A Multi-Agent Collaborative Framework", ICLR 2024.
