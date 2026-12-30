# Agent anatomy: model, instructions, tools, state and runtime

> Study notes · Applied AI & Agent Engineering · Chapter 3: Single-Agent Architecture. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A support agent reads an order, decides a refund is due and calls the payment tool. The process crashes before the result is saved, the job is retried and the customer is refunded twice. Nothing in the model caused that, and no prompt change will fix it, because the fault lives in the parts around the model.

## Mental model

A model call is a stateless function. It takes a list of messages and tool schemas and returns text, requests to call tools, or both. An agent is the program that calls this function repeatedly, carries out some of the requests and remembers what happened.

Three invariants follow from that picture:

1. **The model proposes and the runtime decides.** A tool call in the response is a structured request. Nothing happens until your code chooses to execute it. Tools that the model provider runs on its own side, such as hosted search or code execution, can be an exception, because they often run inside the model call where your runtime cannot gate each use.
2. **State lives outside the model.** Anything that is not in the next request or in your own storage does not exist for the next step.
3. **Instructions guide and code enforces.** A rule written in the system prompt changes how likely a behaviour is. A check in the runtime decides whether it can happen.

## How it works

### The five components

| Component | What it owns | How it changes | What breaks without it |
|---|---|---|---|
| Model | Choosing the next action and writing text | Version or provider change | No judgement about ambiguous input |
| Instructions | Goal, constraints, tone, output shape | Prompt release | Behaviour drifts between runs |
| Tools | Typed actions with side effects | API or schema change | The agent can only talk |
| State | History, task variables, record of effects | Every step | No continuity and no safe retry |
| Runtime | Loop, validation, policy, budgets, persistence | Code release | Model output executes unchecked |

The table also shows where to look when something goes wrong. A wrong decision with correct inputs points at the model or instructions. A correct decision that had the wrong effect points at tools, state or runtime.

### The agent definition as a versioned artefact

Treat the whole configuration as one release unit, because a change to any part changes behaviour.

```python
from dataclasses import dataclass
from typing import Callable, Literal

@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    input_schema: dict            # JSON Schema for the arguments
    effect: Literal["read", "write", "irreversible"]
    timeout_s: float
    handler: Callable[[dict, "RunContext"], dict]

@dataclass(frozen=True)
class AgentDefinition:
    name: str
    version: str                  # recorded on every run
    model: str                    # a pinned model version, not a floating alias
    instructions: str
    tools: tuple[ToolSpec, ...]
    max_steps: int
    max_total_tokens: int
```

The `effect` field is not sent to the model. The runtime uses it to decide what needs approval, what may be retried and what needs an idempotency key. Recording `version` on each run lets you answer which configuration produced a given action.

### One step, end to end

```mermaid
sequenceDiagram
    participant R as Runtime
    participant S as State store
    participant M as Model API
    participant P as Policy check
    participant T as Tool backend
    R->>S: load run state
    R->>M: instructions, tool schemas, history
    M-->>R: tool call request (untrusted)
    R->>R: validate arguments against schema
    R->>P: may this user do this action now
    P-->>R: allow, deny or needs approval
    alt allowed
        R->>S: record intent with idempotency key
        R->>T: execute with scoped credential
        T-->>R: result or error (untrusted)
        R->>S: record outcome
        R->>M: next call includes the result
    else denied
        R->>M: next call includes the denial as the result
    else needs approval
        R->>S: save the pending action and pause the run
    end
```

The order of the two writes matters. Recording intent before execution means a restart can see that an action may already have happened. It can then look it up by key instead of doing it again. [Long-running tasks: checkpoints, resume and durable state](../03-05-checkpoints-durable-state/README.md) covers this properly.

### What counts as state

State is more than the chat history. Keep three things apart:

- **Transcript.** The messages the model sees. It can be trimmed or summarised.
- **Task state.** Structured fields your code reads, such as the order identifier, the current plan and counters. Never parse these back out of prose.
- **Effect ledger.** What was actually attempted and what happened. It is append-only and is never summarised.

The ledger is the one teams tend to skip, and it is the one that prevents the double refund.

### Instructions

Instructions should state the goal, the boundaries, what to do when blocked and what a finished answer looks like. "If the order is older than the refund window, explain the policy and offer escalation" gives the model a path. "Be careful with refunds" gives it nothing to act on.

Keep volatile facts out of instructions. Today's limits, prices or permissions belong in tool results or in code, because a stale sentence in a prompt is followed with full confidence.

### Trust boundaries

Whatever the model returns and whatever tools bring back is untrusted input to the runtime. A retrieved document can contain text that reads like an instruction, and the model may follow it. So credentials stay in the runtime and never enter the context, and tools run with the permissions of the user being served rather than a shared administrator. The enforcement details belong to [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md).

## Worked example

### Fixed overhead per step

[SIMULATED] Assume instructions of 1,500 tokens, 12 tools at 250 tokens of schema each and a task that takes 10 model calls.

```text
fixed input per call = instructions + tool schemas
                     = 1,500 + 12 x 250
                     = 4,500 tokens
over 10 calls        = 45,000 tokens before any history or results

with 40 tools:  1,500 + 40 x 250 = 11,500 per call, 115,000 over 10 calls
```

Every tool you register is paid for on every call, and it is one more option the model can pick wrongly. Prompt or prefix caching can lower the price of the repeated part with many providers, but it does not remove the tokens from the context window.

### The smallest useful runtime

```python
def run(agent, ctx, store, llm):
    for step in range(agent.max_steps):
        history = store.history(ctx.run_id)
        reply = llm(agent.model, agent.instructions, agent.tools, history)
        store.append(ctx.run_id, reply)
        if not reply.tool_calls:
            return reply.text
        for call in reply.tool_calls:
            store.append(ctx.run_id, dispatch(agent, ctx, store, call))
    return "stopped: step limit reached"
```

All the interesting behaviour sits in `dispatch`: look up the tool, validate arguments, authorise, deduplicate, execute with a timeout and turn any failure into a result the model can read.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Agent loop instead of a fixed workflow | Handles inputs you did not enumerate | Less predictable path, harder testing, variable cost |
| Many tools on one agent | No hand-offs | Larger context and more selection errors |
| Rich task state outside the transcript | Safe resume and exact checks | Schema to design and migrate |
| Rules in code instead of the prompt | Guarantees | Slower iteration and more engineering |
| Pinned model version | Reproducible behaviour | Deliberate upgrade work |

Choose an agent only where the path genuinely depends on what is discovered along the way. If you can draw the steps in advance, write them as code and call the model inside individual steps.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Action happens twice | Retry after an unrecorded success | Effect ledger and idempotency keys | Record intent first and deduplicate downstream |
| Model calls a tool that does not exist | Stale history or vague tool names | Tool list sent on that call | Return a clear error listing valid tools |
| Constraint ignored after many turns | Rule trimmed or buried by history | The exact request payload | Keep rules in a stable position and enforce in code |
| One user sees another's data | Tools run with a shared service credential | Identity used by the handler | Delegate the user's scope to every call |
| Behaviour changed with no deploy | Floating model alias or live prompt edit | Model and definition version on the run | Pin versions and release prompts like code |

When debugging, start from the exact request that was sent to the model, not from your idea of it. Most surprising behaviour looks reasonable once you see what was truncated, duplicated or missing.

## Build it yourself

Build the runtime above with two tools, `get_order` and `refund`, backed by a SQLite file so that state survives a restart. Replace the model with a scripted fake that returns a fixed sequence of tool calls, so the runtime can be tested without randomness.

1. Add argument validation and confirm a malformed call becomes a readable error result.
2. Inject a failure by killing the process after the refund is applied but before the outcome is recorded, then restart the run.
3. Count refunds with and without an idempotency key.
4. Swap in a real model and count how often its first call is valid.

Measure duplicate effects, invalid tool calls and steps per completed task.

## Check your understanding

1. **What is the difference between a tool call and a tool execution?** A tool call is data the model returned. Execution is a decision your runtime makes after validating and authorising it.
2. **Why keep an effect ledger separate from the transcript?** The transcript may be trimmed or summarised to fit the window, while retries need an exact record of what was attempted.
3. **Why is a floating model alias risky for an agent?** The behaviour can change without any release on your side, so evaluations and incident analysis no longer refer to the same system.
4. **A rule must never be broken. Where does it go?** In the runtime or in the downstream service. The prompt can repeat it to reduce wasted attempts.
5. **What grows when you register more tools?** Input tokens on every call and the chance of choosing the wrong tool.
6. **When should you not build an agent?** When the sequence of steps is known in advance and a normal workflow with a few model calls would do.

## Related topics

- [Observe-reason-act loops and iterative execution](../03-02-observe-reason-act-loop/README.md)
- [Function calling and robust tool-schema design](../02-01-tool-schema-design/README.md)
- [Harness architecture: runtime, policies, tools and verification](../05-06-harness-architecture/README.md)
- [Agent state machines, execution graphs and transition control](../05-05-agent-state-machines/README.md)
- [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md)

## Further reading

- Yao et al., "ReAct: Synergizing Reasoning and Acting in Language Models", ICLR 2023.
- Sumers et al., "Cognitive Architectures for Language Agents", Transactions on Machine Learning Research, 2024.
