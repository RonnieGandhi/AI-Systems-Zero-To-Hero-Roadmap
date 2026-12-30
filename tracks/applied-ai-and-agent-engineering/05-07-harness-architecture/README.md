# Harness design: the policy and verification layer around the loop

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

The same model can pass or fail the same task depending on the code around it: what it is shown, which calls are checked and what counts as done. When that code is a loose script, a bad run cannot be reproduced and a safety rule cannot be demonstrated. The harness is that code, and most of an agent's reliability is engineered there.

## Mental model

A harness is everything in an agent except the model. It feeds the model a view, turns model output into proposals, decides which proposals run, runs them, checks the result and keeps a record.

Two invariants define a sound design:

1. **One choke point for effects.** Every action the model requests passes through the same policy, execution and recording path. There is no second way to reach the outside world.
2. **Success is established, not announced.** Something other than the model's own claim decides whether the task is done.

## How it works

### Components

```mermaid
flowchart TB
    subgraph trusted["Harness (trusted)"]
        RT["Runtime<br/>(state machine, budgets)"]
        CB["Context builder"]
        MA["Model adapter"]
        PL{"Policy layer"}
        TL["Tool layer<br/>(registry, dispatcher)"]
        V["Verifier"]
        TR["Trace and event log"]
    end
    subgraph untrusted["Untrusted"]
        M["Model output"]
        SB["Sandbox<br/>(code, files, network)"]
    end
    RT --> CB
    CB --> MA
    MA --> M
    M -->|"proposal"| RT
    RT --> PL
    PL -->|"allow"| TL
    PL -->|"deny with reason"| RT
    PL -->|"needs approval"| H["Human"]
    H --> RT
    TL --> SB
    SB -->|"result (data)"| RT
    RT -->|"goal claimed"| V
    V -->|"findings"| RT
    RT --> TR
```

| Component | Responsibility | Canonical notes |
|---|---|---|
| Runtime | Loop, state, budgets, resume | [State machines](../05-03-agent-state-machines/README.md) |
| Context builder | What the model sees | [Context assembly](../06-01-context-assembly/README.md) |
| Model adapter | Provider differences, parsing, retries | [Retries and recovery](../09-04-deadlines-retries-degraded-modes/README.md) |
| Policy layer | Allow, deny or escalate | [Tool policy](../08-06-tool-security-policy/README.md) |
| Tool layer | Validate, execute, normalise | [Tool execution](../04-02-tool-execution-pipeline/README.md) |
| Verifier | Independent check of outcomes | This page |
| Trace | Replayable record | [Observability](../09-01-agent-observability/README.md) |

### The interfaces

Narrow interfaces let each part be replaced by a fake in tests.

```python
class Model(Protocol):
    def propose(self, request: Request) -> Proposal: ...

class Policy(Protocol):
    def decide(self, principal: Principal, call: ToolCall, state: Task) -> Decision: ...

class Tool(Protocol):
    def execute(self, call: ToolCall, key: str) -> ToolResult: ...

class Verifier(Protocol):
    def check(self, task: Task, workspace: Workspace) -> Verdict: ...
```

A `ToolResult` should carry a status (succeeded, failed or unknown), content, whether a retry is safe and an identifier for any effect. A string that says "error: something went wrong" forces the model to guess all four.

### The loop

```python
while task.runnable:            # not finished and not waiting on a person
    request = context.build(task)
    proposal = model.propose(request)
    trace.model_call(request, proposal)

    events = to_events(proposal, task)
    while events:
        event = events.pop(0)
        version = task.version
        task, commands = step(task, event)
        store.commit(task, event, commands, expected_version=version)   # before any effect
        for command in commands:
            events = run(command) + events   # policy check or tool call, results handled first
    budgets.charge(task, proposal.usage)
```

The loop is short on purpose. Behaviour belongs in the transition table, the policy rules and the verifiers, each of which can be tested alone. Hooks before and after model calls and tool calls are useful for logging and redaction. A hook that enforces a rule must fail closed: if it throws or times out, the action is denied.

The choke point governs what the harness executes. It does not see what a script does once an allowed command is running, so the [sandbox](../08-03-sandboxed-execution/README.md) has to limit that separately.

### Verification

Verification is a ladder. Use the cheapest rung that can actually detect the failure.

| Rung | Example | Misses |
|---|---|---|
| Format | Output matches a schema | Wrong but well formed content |
| Deterministic checks | Tests, type check, invariants | Anything no check covers |
| State inspection | The ticket exists with these fields | Side effects nobody looked for |
| Model review | A separate judge with a rubric | Errors shared with the agent, and text written to sway the judge |
| Human review | Approval of a diff or message | Fatigue and rubber stamping |

The checker must be outside the agent's control. If the agent can edit the test file, delete the assertion or write to the grader's inputs, then a pass proves little. Run checks from a protected copy, or compare the protected paths before trusting the result, and count test configuration and hooks among those paths. Tests that import the new code run it inside the runner's own process, so a determined change could still tamper with the verdict. Findings go back to the model as observations, with a bounded number of attempts.

### Record and replay

Store each model request and response, each tool call and result, each policy decision and the versions of prompt, model, tools and policy. Replay needs this record complete, so do not sample it. Replay mode then feeds recorded responses and results through the same runtime, which reproduces a failure without repeating effects. Sampling settings do not make a hosted model reliably deterministic, so replay must use recorded output rather than call again.

The same harness with sandboxed or fake tools and a grader becomes an [evaluation harness](../02-01-evaluation-design/README.md). Keeping one runtime for both means you test the code you ship.

### Deployment shape

Keep workers stateless and put task state in a store, so that any worker can continue any run. Give each run its own [sandbox](../08-03-sandboxed-execution/README.md) and short-lived credentials. Cap concurrent runs per tenant, because a fan-out of agents multiplies model and tool traffic quickly.

## Worked example

[SIMULATED] Assume an agent's output is correct 70 percent of the time. A verifier catches 90 percent of wrong outputs and wrongly flags 5 percent of correct ones. Flagged work goes to a person, who is assumed to catch every wrong output sent there.

```text
wrong and shipped     = 0.30 x (1 - 0.90)           = 0.030
correct and shipped   = 0.70 x (1 - 0.05)           = 0.665
sent to a person      = 0.30 x 0.90 + 0.70 x 0.05   = 0.305
```

Without the verifier, 30 percent of outputs would ship wrong. With it, 3 percent do, at the price of reviewing about three in ten runs. The useful questions follow from the arithmetic: the escape rate is the agent's error rate times what the verifier misses, while the review load here comes mostly from the agent's own errors.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Thin harness | Simple, fast to change | Rules live in prompts and drift |
| Thick harness | Enforceable and testable | Code to maintain as models improve |
| Third-party framework | Loop, tracing and adapters provided | Hidden defaults you must audit |
| Central policy layer | One place to review and audit | It becomes a critical dependency |
| Checks inside each tool | Close to the domain | Easy to forget in the next tool |
| Verify every step | Early detection | Latency and cost on every step |
| Verify at the end | Cheap | Late discovery and wasted steps |

Put checks before irreversible actions and verification at the end of a unit of work. Keep domain validation in tools and cross-cutting authorisation in the policy layer.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Reports success, work is broken | Model claim accepted as completion | Whether a verifier ran and on what | Require a passing verdict to finish |
| Forbidden action happened anyway | A second path, often a shell tool | Every route to that resource | Enforce at the resource and the sandbox |
| Cannot reproduce a bad run | Inputs or versions not recorded | Trace completeness | Record requests, results and versions |
| Checks pass after odd edits | Agent modified the checks | Diff of protected paths | Read-only or clean-copy verification |
| Actions run during a policy outage | Failed open | Behaviour on policy error | Deny on error and alert |
| Runs vanish on deploy | State held in worker memory | Where phase and budgets live | External store with versioned state |

## Build it yourself

Build a harness with a file tool, a test runner tool, an in-memory policy and a scripted model.

1. Implement the loop, the event log and replay.
2. Add a verifier that runs tests from a clean copy of the test directory.
3. Inject failures: make the policy call time out, give the agent a tool that reports success but writes nothing, script an edit that weakens a test and kill the worker mid-run.
4. Replay each failed run from the log.

Measure which injected failures are caught, by which component, and whether replay reproduces the same sequence of states without performing any effect.

## Check your understanding

1. **What makes the choke point important?** A rule enforced on one path means nothing if another path reaches the same resource.
2. **Why must the verifier be outside the agent's control?** An agent optimising to pass will otherwise change the thing that judges it.
3. **What should happen when the policy layer errors?** The action is denied.
4. **Why replay recorded model output?** Calling the model again may give a different answer and may repeat effects.
5. **Why share the runtime between production and evaluation?** Results then describe the system you actually run.
6. **Does strong verification remove the need for policy?** No. Verification finds bad results afterwards, while policy can stop an action before it happens, which matters when it cannot be undone.

## Related topics

- [Execution state machines with guarded transitions](../05-03-agent-state-machines/README.md)
- [Sandboxed execution: process, container and microVM isolation](../08-03-sandboxed-execution/README.md)
- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [The agent loop as a runtime: who owns each decision between model, tools, state and policy](../05-01-agent-loop-runtime/README.md)

## Further reading

- Yang et al., "SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering", NeurIPS 2024.
