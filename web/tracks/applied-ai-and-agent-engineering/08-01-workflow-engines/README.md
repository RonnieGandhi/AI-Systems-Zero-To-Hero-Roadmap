# Natural-language workflow engines and durable execution

> Study notes · Applied AI & Agent Engineering · Chapter 8: Real-World Agentic Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A user writes "when a vendor contract arrives, extract the terms, check them against policy and ask legal about anything unusual". If a model re-reads that sentence on every run, behaviour varies between runs, and a worker crash halfway through can file the contract or send the email twice. The design goal is to interpret the language once, into a plan that people can inspect, and then execute that plan durably.

## Mental model

There are two phases with different levels of trust. In **authoring**, a model proposes a workflow definition that code validates and a person approves. In **execution**, a deterministic engine runs that definition, and models act only inside named steps.

Durable execution rests on an append-only history. The state of a run is whatever you get by replaying its history, so no progress depends on one process staying alive.

## How it works

### Resolve ambiguity before compiling

The request above leaves "anything unusual", "legal" and "arrives" undefined. A model will happily invent meanings for all three. Make the authoring step return questions for every term it cannot bind to a real event, role or testable condition, and keep the answers in the definition. "Unusual" might become a list of clause types and value thresholds that the policy tool evaluates. If a judgement really does need a model, make it a step with an enumerated output and a written rubric, and route the uncertain value to a person.

Triggers need the same care. Event delivery is commonly at least once, so derive the run ID from the workflow and event IDs, which makes a redelivered contract find its existing run instead of starting a second one.

### Compile language into a typed definition

```yaml
workflow: vendor-contract-intake
version: 4
trigger: {event: contract.received}
steps:
  - id: extract
    type: llm
    output_schema: ContractTerms
    retry: {max_attempts: 3}
  - id: check
    type: tool
    tool: policy.evaluate
    input: "{{ steps.extract.output }}"
  - id: route
    type: branch
    when: "steps.check.output.exceptions == 0"
    then: store
    else: legal_review
  - id: legal_review
    type: approval
    role: legal
    timeout: 3d
    on_timeout: escalate
    on_reject: stop
  - id: store
    type: tool
    tool: documents.store
    side_effect: write
```

Generate this with [schema-constrained output](../01-03-structured-generation/README.md), then validate what a schema cannot express. Every tool exists and the author may use it ([tool-level policy](../06-06-tool-security-policy/README.md)). Every branch is reachable and terminates. No loop is unbounded. Each input refers to an output produced earlier. Every write is listed, with an approval where policy requires one.

Then show the author a plain-language rendering generated from the definition, not from their original sentence, plus a dry run on sample data. A mismatch between what they meant and what was compiled is cheapest to catch here.

```mermaid
flowchart LR
    subgraph author["Authoring (model proposes)"]
        N["Request in natural language"] --> M["Model drafts definition"]
        M --> V{"Static validation"}
        V -->|"errors"| M
        V -->|"valid"| R["Person reviews rendering<br/>and dry run"]
        R -->|"changes wanted"| M
    end
    subgraph run["Execution (engine decides)"]
        A["Active version"] --> E["Engine"]
        E <--> H["History store"]
        E --> Q["Step queue"]
        Q --> W["Workers: model and tool steps"]
        W --> H
    end
    R -->|"approve"| A
```

### Durable execution

The engine records each event: run started, step scheduled, step completed, timer set, signal received. When a worker picks up a run it replays the history, and completed steps return their recorded results without running again.

```python
class Run:
    def __init__(self, run_id, history):
        self.run_id, self.history = run_id, history   # history is durable

    def step(self, step_id, action, *args):
        if step_id in self.history:
            return self.history[step_id]              # replay, nothing executes
        result = action(*args, idempotency_key=f"{self.run_id}:{step_id}")
        self.history[step_id] = result                # persisted before moving on
        return result
```

This gives one hard rule for code-based engines: orchestration logic must be deterministic. Clock reads, random numbers, network calls and model calls belong inside steps whose results are recorded. Temporal, for example, separates workflow code, which is replayed, from activities, which do the side effects.

The code also shows the gap that replay cannot close. A crash after `action` and before the history write runs the action again. Exactly-once execution across external systems is not available, so combine at-least-once execution with [idempotency keys](../07-04-retries-timeouts-recovery/README.md).

```mermaid
sequenceDiagram
    participant E as Engine
    participant W1 as Worker 1
    participant W2 as Worker 2
    participant D as Document system
    participant H as History store
    E->>W1: run step store
    W1->>D: store contract with key run7-store
    D-->>W1: stored
    W1--xH: crash before recording the result
    E->>W2: lease expired, resume run
    W2->>H: load history
    H-->>W2: extract, check and approval are complete
    W2->>D: store contract with key run7-store
    D-->>W2: already stored
    W2->>H: record step store complete
```

### Waiting, compensating and versioning

An approval or a webhook is a signal that wakes a parked run, so a three-day wait holds no thread or connection. Bind each approval to the exact action and inputs shown, as in [human approval patterns](../03-06-human-in-the-loop/README.md), and give every wait a timeout with an owner.

For partial failure, define a compensating step for each effect and run them in reverse order, which is the saga pattern. Some effects, such as a sent email, cannot be undone, so order irreversible steps last.

Runs can outlive definitions. Pin each run to the version it started on, or migrate it at an explicit point where the old and new histories agree. In replayed code, reordering steps under a live run causes a non-determinism error at best and wrong behaviour at worst.

### Where the model is allowed to decide

Let models extract, classify and draft inside steps with typed outputs. Let branches test typed fields, never free text. Where a step needs exploration, make it an agent step with a fixed tool list, a [budget](../03-08-stopping-and-budgets/README.md) and one recorded result. The [state machine](../05-05-agent-state-machines/README.md) around it stays in the engine.

## Worked example

### What history costs

[SIMULATED] Assume 5 steps per run, 3 events per step and 4 KB of inline payload per event, with 10,000 runs parked awaiting approval.

```text
history per run        = 5 x 3 x 4 KB          = 60 KB
10,000 waiting runs    = 10,000 x 60 KB        = 600 MB, and no worker capacity

if a 200 KB contract is copied inline into 2 events per run:
history per run        = 60 KB + 400 KB        = 460 KB
10,000 waiting runs    = 4.6 GB
```

Store documents by reference with a content hash, and keep the history for decisions.

## Trade-offs

| Approach | You gain | You pay |
|---|---|---|
| Definition compiled from language | Inspectable and repeatable | Limited to the step types you offer, translation needs review |
| Free agent loop on each trigger | Handles novelty | Variable behaviour that is hard to approve or audit |
| Hand-written workflow code | Full control and ordinary testing | An engineer for every workflow |
| Compiled workflow with agent steps | Flexibility inside a fixed frame | Two execution models to operate |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Workflow does something the author did not mean | Translation error approved unnoticed | Rendering and dry run against intent | Require a dry run with edge cases |
| Non-determinism error on resume | Code changed, or clock or random used in orchestration | Diff since the run started | Move into steps, version the definition |
| Duplicate effect after a crash | Step is not idempotent | Gap between effect and history write | Keys, or an outbox with a deduplicating consumer |
| Runs parked forever | Wait without timeout or owner | Age of the oldest waiting run | Timeout and escalation on every wait |
| Replay gets slow | Large payloads or long loops in history | History size per run | References, or continue in a fresh run |
| Approval applied to changed inputs | Approval not tied to a digest | Approval record against executed arguments | Bind approval to an action digest |

## Build it yourself

Write a small engine with a JSON-lines history, three steps and one approval signal.

1. Kill the process at random points, including between an effect and its record.
2. Inject a branch on the current time inside orchestration code and observe replay diverging.
3. Edit the definition while a run is parked.

Measure effects per run, the share of runs that resume correctly and history size.

## Check your understanding

1. **Why compile the request instead of interpreting it on each run?** Behaviour becomes repeatable and reviewable, and permissions can be checked before anything executes.
2. **What must not appear in replayed orchestration code?** Clock reads, randomness, network calls and model calls.
3. **Why is replay not enough for exactly-once effects?** A crash between the effect and the history write repeats the effect.
4. **Why record model outputs?** A second call may decide differently from the path already taken.
5. **How do you change a workflow that has runs in flight?** Pin runs to their version or migrate at an explicit compatible point.
6. **Where should irreversible steps go?** As late as possible, after everything that can still fail.

## Related topics

- [Long-running tasks: checkpoints, resume and durable state](../03-05-checkpoints-durable-state/README.md)
- [Agent state machines, execution graphs and transition control](../05-05-agent-state-machines/README.md)
- [Retries, timeouts, cancellation and failure recovery](../07-04-retries-timeouts-recovery/README.md)
- [Human approval, escalation and intervention patterns](../03-06-human-in-the-loop/README.md)
- [End-to-end agentic platforms for production workloads](../08-08-end-to-end-agentic-platform/README.md)

## Further reading

- Garcia-Molina and Salem, "Sagas", ACM SIGMOD 1987.
- Temporal documentation, on workflows, activities and event history.
