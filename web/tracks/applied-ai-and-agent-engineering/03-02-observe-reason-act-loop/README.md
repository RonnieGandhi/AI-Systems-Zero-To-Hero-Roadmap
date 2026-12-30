# Observe-reason-act loops and iterative execution

> Study notes · Applied AI & Agent Engineering · Chapter 3: Single-Agent Architecture. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A single model call cannot fix a failing build, because the next step depends on what the compiler says. The loop that feeds results back to the model is what makes that possible. It is also where runs spin forever, costs grow faster than step counts and one missing tool result breaks the whole request.

## Mental model

The loop is a control system. The model is the controller, tools are the actuators and observations are the sensor readings. The controller has no memory of its own, so every reading it should act on must be placed in front of it again.

Three invariants keep the loop well behaved:

1. **Every requested action gets exactly one observation**, including when it failed, timed out, was denied or was cancelled.
2. **The history only grows during a run unless the runtime deliberately rewrites it.** Each step is therefore more expensive than the one before.
3. **The runtime, not the model, owns the exit.** A final answer is one way out, and budgets and cancellation are others.

## How it works

### One iteration

Observe means assembling the context for this step. Reason means one model call. Act means validating and executing whatever the model asked for, then appending the results.

```mermaid
flowchart TB
    O["Observe: assemble context<br/>(instructions, history, results)"]
    R["Reason: one model call"]
    K{"Tool calls<br/>in the reply?"}
    G{"Valid and<br/>allowed?"}
    X["Act: execute with timeout"]
    E["Error or denial<br/>as observation"]
    A["Append observations"]
    B{"Budget left and<br/>not cancelled?"}
    D["Final answer<br/>(check success where possible)"]
    H["Stop with partial result"]
    O --> R
    R --> K
    K -->|"no"| D
    K -->|"yes"| G
    G -->|"yes"| X
    G -->|"no"| E
    X -->|"result or failure"| A
    E --> A
    A --> B
    B -->|"yes"| O
    B -->|"no"| H
```

A reply with no tool call does not prove the task is done. It only means the model stopped asking. Where success can be checked, check it before returning.

### The transcript is a protocol

The common chat APIs represent a tool request as part of an assistant turn, with an identifier for each call, and expect a result that refers to the same identifier. A request with a call and no matching result is usually rejected.

```json
[
  {"role": "user", "content": "Why did the nightly job fail?"},
  {"role": "assistant", "tool_calls": [{"id": "c1", "name": "read_log", "arguments": {"job": "nightly"}}]},
  {"role": "tool", "tool_call_id": "c1", "content": "exit 137 after loading partition 9"}
]
```

This is a neutral shape, and field names differ between providers. The practical consequence holds wherever the pairing is enforced. If your process dies between the call and the result, recovery must supply a result, even one that says the outcome is unknown. Trimming history must remove a call and its result together.

### Parallel calls in one step

Many models can ask for several tools in one reply. Running independent reads concurrently cuts wall-clock time. Writes are different. Two edits to the same record can race, and the order in the reply is not a promise that they are independent.

A reasonable rule is to run calls concurrently only when all of them are read-only, and otherwise run them one at a time in the order given. Either way, return every result before the next model call.

### Design the observation

The model sees only what you return, so shape it for the next decision. A raw response from a list endpoint can be thousands of lines of which three matter.

```python
def observe(result, limit=4000):
    text = result.to_text()
    if len(text) <= limit:
        return {"status": result.status, "body": text}
    head, tail = text[: limit // 2], text[-limit // 2 :]
    ref = blobs.put(text)                     # full output kept outside context
    return {"status": result.status, "body": head + "\n[cut]\n" + tail,
            "truncated": True, "full_output_ref": ref}
```

Keeping both ends matters for logs, where the error is often last. Say that content was cut and give a way to fetch more, otherwise the model reasons as though it saw everything.

### Errors are observations

A tool failure should come back as data the model can act on: what failed, whether retrying can help and what would be valid. Transient faults such as a dropped connection are better retried inside the runtime, without spending a model call, as long as the call is read-only or carries an idempotency key that the server honours. Faults that need a different decision, such as a missing record, belong in the context.

### Interrupts

Users change their minds while the loop is running. Check for cancellation and new input between steps, and pass a cancellation signal into long tools. Never abandon a write halfway without recording that its state is uncertain.

## Worked example

### Why twenty steps cost more than twice ten

[SIMULATED] Assume a fixed prefix of 4,000 tokens for instructions and tools, and that each step adds 1,500 tokens of model output and tool results to history. No trimming.

```text
input on step k   = 4,000 + 1,500 x (k - 1)
total for n steps = 4,000 n + 1,500 x n (n - 1) / 2

n = 10:  40,000 +  67,500 = 107,500 input tokens
n = 20:  80,000 + 285,000 = 365,000 input tokens
```

Doubling the steps multiplies input tokens by about 3.4 under these assumptions. Prefix caching reduces the price of re-reading the unchanged part where the provider offers it, and works only if earlier content stays byte-identical. The internals are covered in [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md).

This is why a tool that returns 20,000 tokens is so costly. It is not paid for once. It is read again on every later step.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Fine-grained tools | Each step is easy to check and recover | More steps and more re-read history |
| Coarse tools that do several things | Fewer model calls | Harder partial failure and less flexibility |
| Parallel read calls | Lower wall-clock time | Concurrency limits and larger single observations |
| Shaped observations | Smaller context and clearer signal | A summary can hide the detail that mattered |
| Extra self-review step | Catches some mistakes | A further call that can also be wrong |

Start with a few tools that match the user's units of work, such as "search orders", and split them when you see failures that a finer step would have caught.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| API rejects the history | Call without a matching result after a crash or trim | Pairing of identifiers in the stored transcript | Synthesise an "outcome unknown" result and trim in pairs |
| Same call repeated | Observation did not change what the model knows | Result content of the repeated calls | Return a more useful error and detect repeats |
| Context overflows mid-run | One very large observation | Token count per message | Cap output size and store the rest by reference |
| Success claimed but nothing changed | No verification after the final answer | Downstream state against the claim | Add a check step tied to the goal |
| Cancel button does nothing | Signal is only checked between runs | Long-running tool handlers | Propagate cancellation into tools |

A per-step log with the request size, tool calls, durations and result status explains most loop problems. [Agent and LLM observability: traces, spans and execution timelines](../07-01-agent-observability/README.md) shows how to structure it as traces.

## Build it yourself

Write the loop against a scripted fake model first, then against a real one.

1. Give it two tools: one that reads a file and one that runs a small test.
2. Enforce pairing by construction, so that every code path produces a result.
3. Inject failures: a tool that sleeps past its timeout, and one that returns 200,000 characters.
4. Kill the process after a tool call is stored but before its result, then resume.
5. Measure steps per task, input tokens per step and how often the resumed run completes.

## Check your understanding

1. **Why must a denied action still produce an observation?** The call is already in the history. Without a result the request is malformed, and the model would not learn that the route is closed.
2. **Why does input cost grow faster than the step count?** Each call re-reads all earlier messages, so the total grows roughly with the square of the number of steps.
3. **When is it safe to execute tool calls in parallel?** When they are independent and have no side effects that depend on order.
4. **What belongs in a runtime retry and what belongs in the context?** Transient faults with a safe retry stay in the runtime. Faults that need a different choice go to the model.
5. **Is a reply without tool calls a success signal?** No. It ends the model's requests, and success needs its own check.
6. **Why tell the model that output was truncated?** So it can fetch the rest instead of concluding that something is absent.

## Related topics

- [Agent anatomy: model, instructions, tools, state and runtime](../03-01-agent-anatomy/README.md)
- [Tool selection, execution feedback and result interpretation](../03-04-tool-selection-feedback/README.md)
- [Agent stopping conditions, budgets and termination policies](../03-08-stopping-and-budgets/README.md)
- [Working-memory limits, context budgeting and compaction](../04-08-working-memory-compaction/README.md)
- [Retries, timeouts, cancellation and failure recovery](../07-04-retries-timeouts-recovery/README.md)

## Further reading

- Yao et al., "ReAct: Synergizing Reasoning and Acting in Language Models", ICLR 2023.
- Schick et al., "Toolformer: Language Models Can Teach Themselves to Use Tools", NeurIPS 2023.
