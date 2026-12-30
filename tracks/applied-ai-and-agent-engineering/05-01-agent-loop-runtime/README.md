# The agent loop as a runtime: who owns each decision between model, tools, state and policy

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A support agent reads an order, decides a refund is due and calls the payment tool. The process crashes before the result is saved, the job is retried and the customer is refunded twice. Nothing in the model caused that, and no prompt change will fix it, because the fault lives in the loop that surrounds the model. That loop is what lets a system react to what it finds, and also where runs spin and costs climb.

## Mental model

A model call is a stateless function. It takes messages and tool schemas and returns text, requests to call tools, or both. An agent is the program that calls this function repeatedly, carries out some of the requests and remembers what happened.

Think of a control system whose controller, the model, keeps nothing between calls. Every observation it should act on must be placed in front of it again.

Five invariants follow:

1. **The model proposes and the runtime decides.** A tool call is a structured request, and nothing happens until your code executes it. Tools that a model provider runs on its own side, such as hosted search or code execution, can be an exception, because they often run inside the model call where your runtime cannot gate each use.
2. **State lives outside the model.** What is not in the next request or in your storage does not exist for the next step.
3. **Instructions guide and code enforces.** A rule in the prompt changes how likely a behaviour is. A check in the runtime decides whether it can happen.
4. **Every requested action gets exactly one observation**, including when it failed, timed out, was denied or was cancelled.
5. **The runtime owns the exit.** A final answer is one way out. Budgets and cancellation are others.

## How it works

### Who owns each decision

Many design faults in agents are a decision left to the wrong part.

| Decision | Owner | What it must not be left to |
|---|---|---|
| Which action to try next | Model | A rigid script, when the path depends on findings |
| Whether the arguments are well formed | Runtime, against the tool's schema | The tool backend failing half way |
| Whether this user may do this now | Policy check in code | The system prompt |
| Whether a retry is safe | Tool contract and runtime | The model reading an error string |
| What actually happened | Tool backend, recorded by the runtime | The model's summary |
| What the model sees next | Context builder | Whatever the tool happened to return |
| Whether the goal is met | A check, or a person | The model saying it is done |
| Whether to continue | Runtime budgets and cancellation | The model's own judgement |

A wrong choice made from correct inputs points at the model or its instructions. A correct choice with the wrong effect points at tools, state or runtime.

### The definition that the loop runs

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

The `effect` field is not sent to the model. The runtime uses it to decide what needs approval, what may be retried and what needs an idempotency key. The whole definition changes behaviour as a unit, so it is released as one, which [versioned release units](../01-05-prompt-release-units/README.md) covers.

### One turn of the loop

Observe means assembling context for this step. Reason means one model call. Act means validating, authorising and executing what was asked for, then appending the results.

```mermaid
sequenceDiagram
    participant R as Runtime
    participant S as State store
    participant M as Model API
    participant P as Policy check
    participant T as Tool backend
    R->>S: load run state and check budgets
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

The order of the two writes matters. Recording intent before execution means a restart can see that an action may already have happened and look it up by key instead of repeating it. [Idempotency and unknown outcomes](../04-03-idempotency-unknown-outcomes/README.md) covers the protocol, and the work between the request and the result belongs to [the tool execution pipeline](../04-02-tool-execution-pipeline/README.md).

### The transcript is a protocol

The common chat APIs represent a tool request as part of an assistant turn, with an identifier for each call, and expect a result that refers to the same identifier.

```json
[
  {"role": "user", "content": "Why did the nightly job fail?"},
  {"role": "assistant", "tool_calls": [{"id": "c1", "name": "read_log", "arguments": {"job": "nightly"}}]},
  {"role": "tool", "tool_call_id": "c1", "content": "exit 137 after loading partition 9"}
]
```

Field names differ between providers, and a request with an unmatched call is usually rejected. So if the process dies between call and result, recovery must supply a result, even one that says the outcome is unknown. Trimming history must remove a call and its result together.

A model can ask for several tools in one reply, and their order does not promise independence. A reasonable rule is to run them concurrently only when all are read-only, otherwise one at a time, and to return every result before the next model call.

### What the model observes

The model sees only what you return. Cap each result, say when content was cut and give a way to fetch the rest, otherwise the model reasons as though it saw everything. Retry transient faults inside the runtime, provided the call is read-only or carries a key the server honours. Return faults that need a different choice, such as a missing record, as data. [Tool interfaces](../04-01-tool-schema-design/README.md) covers result shaping.

### Three kinds of state

- **Transcript.** The messages the model sees. It can be trimmed or summarised.
- **Task state.** Structured fields your code reads, such as the order identifier, the current plan and counters. Never parse these back out of prose.
- **Effect ledger.** What was attempted and what happened. It is append-only and is never summarised.

The ledger is what prevents the double refund.

Whatever the model returns and whatever tools bring back is untrusted input. A retrieved document can contain text that reads like an instruction, and the model may follow it. So credentials stay in the runtime and never enter the context, and tools run with the permissions of the user being served rather than a shared administrator. Keeping secrets out of context does not stop a misled model from misusing a tool it is allowed to call, which is why [tool boundary policy](../08-06-tool-security-policy/README.md) checks each action.

### The smallest useful runtime

```python
def run(agent, ctx, store, llm):
    for step in range(agent.max_steps):
        if ctx.cancelled():
            return "stopped: cancelled"
        if store.tokens_used(ctx.run_id) >= agent.max_total_tokens:
            return "stopped: token budget reached"
        reply = llm(agent.model, agent.instructions, agent.tools, store.history(ctx.run_id))
        store.append(ctx.run_id, reply)
        if not reply.tool_calls:
            return reply.text            # the model stopped asking, which is not proof of success
        for call in reply.tool_calls:
            store.append(ctx.run_id, dispatch(agent, ctx, store, call))
    return "stopped: step limit reached"
```

The interesting behaviour sits in `dispatch`: check for cancellation, look up, validate, authorise, deduplicate, execute with a timeout and turn any failure into a readable result. The loop can be constrained further with [a state machine](../05-03-agent-state-machines/README.md) or an explicit plan, as compared in [control flow choices](../05-02-control-flow-choices/README.md).

## Worked example

### Why twenty steps cost more than twice ten

[SIMULATED] Assume instructions of 1,500 tokens and 10 tools at 250 tokens of schema each, so a fixed prefix of 4,000 tokens. Assume each step adds 1,500 tokens of model output and tool results to history, with no trimming.

```text
input on step k   = 4,000 + 1,500 x (k - 1)
total for n steps = 4,000 n + 1,500 x n (n - 1) / 2

n = 10:  40,000 +  67,500 = 107,500 input tokens
n = 20:  80,000 + 285,000 = 365,000 input tokens

with 40 tools the prefix is 11,500 tokens
n = 10: 115,000 +  67,500 = 182,500 input tokens
```

Doubling the steps multiplies input tokens by about 3.4. Every registered tool is paid for on every call, and it is one more option the model can pick wrongly. A result of 20,000 tokens is not paid for once, because it is read again on every later step. Provider prompt caching can lower the price of an unchanged prefix, but the tokens still occupy the context window. See [context assembly](../06-01-context-assembly/README.md).

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Agent loop instead of a fixed workflow | Handles inputs you did not enumerate | Less predictable path, harder testing, variable cost |
| Fine-grained tools | Each step is easy to check and recover | More steps and more re-read history |
| Coarse tools that do several things | Fewer model calls | Harder partial failure and less flexibility |
| Parallel read calls | Lower wall-clock time | Concurrency limits and larger single observations |
| Rich task state outside the transcript | Safe resume and exact checks | Schema to design and migrate |

Choose an agent only where the path depends on what is discovered along the way. If you can draw the steps in advance, write them as code and call the model inside individual steps.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Action happens twice | Retry after an unrecorded success | Effect ledger and keys | Record intent first and deduplicate downstream |
| API rejects the history | Call without a result after a crash or trim | Pairing of identifiers | Synthesise an "outcome unknown" result and trim in pairs |
| Same call repeated | The observation did not change what the model knows | Results of the repeated calls | More useful errors and repeat detection |
| Success claimed but nothing changed | No check after the final answer | Downstream state against the claim | Verify before accepting |
| One user sees another's data | Tools run with a shared credential | Identity used by the handler | Delegate the user's scope to every call |
| Behaviour changed with no deploy | Floating model alias or live prompt edit | Versions recorded on the run | Pin and release as one unit |

Debug from the exact request sent to the model, where truncated, duplicated or missing content shows.

## Build it yourself

Build the runtime with `get_order` and `refund` tools backed by a SQLite file, so state survives a restart. Replace the model with a scripted fake, so the runtime can be tested without randomness.

1. Add argument validation and confirm that a malformed call becomes a readable result.
2. Kill the process after the refund is applied but before the outcome is recorded, then restart.
3. Count refunds with and without an idempotency key.
4. Add a tool that sleeps past its timeout and one that returns 200,000 characters.
5. Swap in a real model.

Measure duplicate effects, invalid tool calls, input tokens per step and how often a resumed run completes.

## Check your understanding

1. **What is the difference between a tool call and a tool execution?** A call is data the model returned. Execution is a decision the runtime makes after validating and authorising it.
2. **Why must a denied action still produce an observation?** The call is already in history, so the request is malformed without a result, and the model would not learn that the route is closed.
3. **Why does input cost grow faster than step count?** Each call re-reads all earlier messages, so the total grows roughly with the square of the steps.
4. **Why keep an effect ledger apart from the transcript?** The transcript may be trimmed or summarised, while retries need an exact record of attempts.
5. **Is a reply without tool calls a success signal?** No. It ends the model's requests, and success needs its own check.

## Related topics

- [Reactive loops, explicit plans and fixed graphs: choosing the control flow](../05-02-control-flow-choices/README.md)
- [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md)
- [Termination: budgets, loop detection and verified completion](../05-06-stopping-and-budgets/README.md)
- [Harness design: the policy and verification layer around the loop](../05-07-harness-architecture/README.md)
- [The tool execution pipeline: validation, deadlines and result envelopes](../04-02-tool-execution-pipeline/README.md)

## Further reading

- Yao et al., "ReAct: Synergizing Reasoning and Acting in Language Models", ICLR 2023.
- Schick et al., "Toolformer: Language Models Can Teach Themselves to Use Tools", NeurIPS 2023.
- Sumers et al., "Cognitive Architectures for Language Agents", Transactions on Machine Learning Research, 2024.
