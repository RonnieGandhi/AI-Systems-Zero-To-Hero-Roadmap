# Multi-agent production failure modes and operational runbooks

> Study notes · Applied AI & Agent Engineering · Chapter 7: Production AI Systems. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A writer agent revises, a reviewer agent rejects, each behaves reasonably at every turn and the pair never finishes. Elsewhere two agents update the same ticket and one silently overwrites the other, or a subagent reports success for work it never did and the orchestrator believes it. None of this is visible in any single transcript, so it takes system-wide invariants and rehearsed responses.

## Mental model

A multi-agent system is a distributed system whose workers are nondeterministic and talk in natural language. It inherits every distributed failure, such as deadlock, duplicate work and lost updates, and adds failures of interpretation: misread handoffs, unverified claims and injected text that travels from agent to agent. Plan for detection, containment and recovery, in that order.

## How it works

### Invariants worth enforcing in code

- Each task has at most one valid owner at a time, held as a lease with a fencing token, because an expired holder may not know it has lost the task.
- Depth, fan-out, steps and spend are bounded for the whole run tree, not only per agent.
- Every handoff uses a typed contract with an explicit status: done, failed, blocked or needs input ([shared state and inter-agent contracts](../04-05-shared-state-contracts/README.md)).
- "Done" is a claim until it has been checked against evidence.
- Writes to shared state carry a version check.
- A message never gives its receiver more authority than its sender held.

Prompts can ask for these properties. Only the runtime can guarantee them.

### Detectors

Exact repetition is easy to catch. Paraphrased repetition is not, so combine an action fingerprint with a progress measure taken from outside the conversation, such as failing tests, open review items or unanswered sub-questions.

```python
class LoopDetector:
    def __init__(self, repeat_limit=3, stall_limit=4):
        self.repeat_limit, self.stall_limit = repeat_limit, stall_limit
        self.seen, self.best, self.stalled = Counter(), None, 0

    def observe(self, agent, action, args, open_items):
        fingerprint = (agent, action, json.dumps(args, sort_keys=True))
        self.seen[fingerprint] += 1
        if self.seen[fingerprint] > self.repeat_limit:
            return "repeated_action"
        if self.best is None or open_items < self.best:
            self.best, self.stalled = open_items, 0
        else:
            self.stalled += 1
        return "no_progress" if self.stalled >= self.stall_limit else None
```

For deadlock, keep a wait-for graph of which agent is blocked on which and alert on cycles, as described in [coordination failures](../04-09-coordination-failures/README.md).

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant W as Writer agent
    participant R as Reviewer agent
    participant D as Detector
    O->>W: draft the customer reply
    W->>R: draft 1
    R-->>W: reject, add more detail
    W->>R: draft 2, longer
    R-->>W: reject, too long
    W->>R: draft 3, shorter
    R-->>W: reject, add more detail
    D->>D: open issues not falling
    D->>O: stall limit reached
    O->>O: freeze run, escalate with drafts and reasons
```

### Containment and recovery

Build controls from narrow to broad, as runtime flags rather than deployments: freeze one run tree, disable one tool for one agent, drop an agent to propose-only mode, roll back an agent version, pause intake, stop everything. Test them before you need them. Freeze rather than delete, because the state is your evidence.

To recover, reconcile side effects from the [tool journal](../07-04-retries-timeouts-recovery/README.md), compensate where needed, then resume from the last good checkpoint. If the history itself is what led the agents astray, restart with a fresh context and only verified facts.

### Diagnosing from traces

The span that raised the alert is usually far from the cause. Work backwards to the first step where the run stopped being right, then check three things at that boundary.

- **The handoff.** Compare what the sender knew with what the receiver got. A dropped constraint or a paraphrased identifier shows up as a difference between the parent's context and the child's brief.
- **The evidence.** If an agent reported a result, find the tool span that produced it. A claim with no span behind it is unsupported and may be invented.
- **The missing guard.** Note which check ran, which should have run and which did not exist. That last list becomes the follow-up work.

Classify the incident by where the fix belongs: a runtime guard, a handoff contract, a tool, a prompt or the model. Prompt fixes are the quickest to write and the weakest guarantee, so prefer a runtime guard when the invariant can be expressed in code.

Rehearse the important signatures. Inject a stalled subagent, a tool that returns success without acting and a reviewer that always rejects, then time how long detection and containment take.

### Runbooks

Write one per failure signature, not one per root cause, because the on-call person sees signatures.

```yaml
runbook: runaway-run-tree
trigger: "spend or step count of one run tree above its alert threshold"
first_actions:
  - "List the largest trees by spend with their agent versions"
  - "Freeze them and keep their state"
  - "If most share one version, roll that version back"
diagnose:
  - "Repeated action fingerprints across agents"
  - "First step where the progress measure stopped improving"
  - "Recent changes to prompts, tool schemas, tool behaviour or model"
exit_criteria: "Spend rate at baseline and no new trees over the threshold"
follow_up: "Turn the trace into a regression case"
---
runbook: duplicate-or-conflicting-writes
trigger: "reconciliation finds two effects for one intent, or version conflicts spike"
first_actions:
  - "Put the affected write tool in approval-required mode"
  - "List affected records from the journal"
diagnose:
  - "Were the two writes from one task (retry) or two tasks (ownership)?"
  - "Did a lease expire while the holder was still working?"
exit_criteria: "Affected records corrected and verified"
follow_up: "Add an idempotency key or ownership check that would have blocked it"
```

```mermaid
flowchart TB
    A["Alert or user report"] --> T{"Effects on the outside world?"}
    T -->|"yes, ongoing"| W["Disable the write path first"]
    T -->|"no"| F["Freeze affected run trees"]
    W --> F
    F --> Q["Diagnose from traces and journal"]
    Q --> C{"Caused by a release?"}
    C -->|"yes"| B["Roll back the bundle"]
    C -->|"no"| P["Patch guard, limit or contract"]
    B --> V["Reconcile, resume and verify"]
    P --> V
    V --> E["Add regression case, update runbook"]
```

## Worked example

[SIMULATED] Assume an orchestrator starts 5 specialists, each starts 3 helpers, every agent makes 4 model calls and each call costs 10,000 tokens.

```text
agents          = 1 + 5 + 15        = 21
model calls     = 21 x 4            = 84
tokens per run  = 84 x 10,000       = 840,000

with only a per-agent cap of 100,000 tokens:
worst case      = 21 x 100,000      = 2,100,000 tokens, with every agent "within budget"

review loop at 15,000 tokens a round:
30 rounds       = 450,000 tokens
cap of 4 rounds =  60,000 tokens
```

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Central orchestrator | One place to enforce limits and see state | A bottleneck and a single point of failure |
| Peer-to-peer messaging | Flexibility | Loops and ownership are much harder to reason about |
| Tight turn and spend caps | Bounded damage | Some legitimate hard tasks are cut off |
| Automatic containment | Fast response at any hour | False positives freeze healthy work |
| Resume from checkpoint | Saves completed work | May replay the reasoning that failed |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Revise and reject without end | No shared acceptance criteria | Progress measure over rounds | Explicit criteria, turn cap, arbiter |
| Run idle but not finished | Agents waiting on each other | Cycle in the wait-for graph | Timeouts on waits, delegation without cycles |
| Same work done twice | Ambiguous ownership | Overlapping task goals | One owner per task, leases |
| An update disappears | Concurrent writes to shared state | Version history of the record | Compare-and-set writes |
| "Done" but nothing changed | Self-report accepted | Evidence for the claim | Verification step owned by the runtime |
| Constraint ignored downstream | Lossy summary in the handoff | Brief against the original request | Typed contract, pass constraints verbatim |
| Odd behaviour spreads across agents | Tool text relayed as instruction | Origin of the message content | Label provenance, never grant authority by message |
| Many runs fail after one change | A shared prompt or tool changed | Version on the first failing span | Roll back the bundle |

## Build it yourself

Build a writer and reviewer pair over a shared document, with a detector and a run-tree budget.

1. Give the two agents contradictory acceptance criteria and watch them loop.
2. Add a subagent that reports success without doing anything.
3. Kill the orchestrator mid-run and check that no task ends up with two owners.

Measure rounds and tokens before detection, and false positives on a set of healthy runs.

## Check your understanding

1. **What separates deadlock from livelock here?** In deadlock agents wait and do nothing. In livelock they stay busy without progressing.
2. **Why are per-agent budgets not enough?** The tree can multiply agents while each stays within its own limit.
3. **How do you catch false completion?** Check the claim against evidence the runtime gathers itself, such as test results or a record lookup.
4. **Why freeze instead of delete during an incident?** State and traces are needed to reconcile effects and find the cause.
5. **Why use a progress measure as well as action fingerprints?** Agents can loop with slightly different wording each round.
6. **When should recovery start from a fresh context?** When the accumulated history is what caused the bad behaviour.

## Related topics

- [Agent synchronisation, contention, deadlocks and coordination failures](../04-09-coordination-failures/README.md)
- [Shared state, message passing and inter-agent contracts](../04-05-shared-state-contracts/README.md)
- [Agent stopping conditions, budgets and termination policies](../03-08-stopping-and-budgets/README.md)
- [Retries, timeouts, cancellation and failure recovery](../07-04-retries-timeouts-recovery/README.md)
- [Agent and LLM observability: traces, spans and execution timelines](../07-01-agent-observability/README.md)

## Further reading

- Cemri et al., "Why Do Multi-Agent LLM Systems Fail?", 2025.
- Beyer, Jones, Petoff and Murphy (eds.), "Site Reliability Engineering", O'Reilly, 2016.
