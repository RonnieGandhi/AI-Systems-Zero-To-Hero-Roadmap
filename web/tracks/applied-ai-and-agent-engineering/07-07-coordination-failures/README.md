# Deadlock, livelock and failure propagation, with recovery

> Study notes · Applied AI & Agent Engineering · Chapter 7: Concurrency and Delegation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A coding agent waits for the review agent to approve before it pushes. The review agent waits for the push before it can review. No error is raised, no tool fails and the run sits there until someone asks. Other runs fail noisily, with two agents politely asking each other for one more change until the budget is gone, or with one agent's failed lookup turning into another agent's confident conclusion.

## Mental model

A multi-agent system is a distributed system whose workers are nondeterministic and talk in natural language. Each acts on a partial and possibly outdated view, so no participant can see the whole. Detecting and breaking coordination failures therefore belongs to the runtime or orchestrator, which can see more.

Three invariants:

1. **Every wait has a deadline and a defined outcome.**
2. **Every loop between agents has a bound that does not depend on their agreement.**
3. **Failure is passed on as failure**, never as an empty or plausible result.

Plan for detection, containment and recovery, in that order.

## How it works

### Know which failure you have

| Failure | What it looks like | Root |
|---|---|---|
| Deadlock | Nothing happens | Circular waiting |
| Orphaned wait | Nothing happens | The awaited party is gone or never got the message |
| Livelock | Much happens, no progress | Each reacts to the other's reaction |
| Starvation | One task never gets a turn | Unfair access to a scarce resource |
| Retry storm | Load rises as health falls | Synchronised or layered retries |
| Cascade | One fault appears in many places | Errors or bad data consumed downstream |

Lost updates, write skew and duplicate work are failures of shared writes, covered in [Shared-state consistency: versions, leases, fencing and merge conflicts](../07-06-shared-state-consistency/README.md).

### Deadlock

A deadlock over resources needs exclusive resources, holding one while waiting for another, no forced release and a cycle of waiting. Removing any one prevents it. In agent systems the simplest choices are to forbid holding a resource while waiting on another agent, to acquire resources in a fixed order and to expire every claim. Messages and approvals deadlock too, with no lock anywhere.

Delegation hides cycles. If agent A calls B as a tool, and B asks A for clarification through a queue that A only reads after B returns, both wait. Record who is waiting for whom and check it.

```python
def find_cycle(waits_for):              # {agent: set of agents it waits on}
    state, path = {}, []

    def visit(node):
        state[node] = "active"
        path.append(node)
        for nxt in waits_for.get(node, ()):
            if state.get(nxt) == "active":
                return path[path.index(nxt):] + [nxt]
            if nxt not in state and (found := visit(nxt)):
                return found
        state[node] = "done"
        path.pop()
        return None

    for node in list(waits_for):
        if node not in state and (cycle := visit(node)):
            return cycle
    return None
```

The graph has limits. A cycle proves deadlock only when each waiter needs that specific party. If any one of several could release it, a cycle may resolve. Reported edges can be stale, so confirm them before acting. Resources that are not agents, such as worker slots, must appear as nodes, or a parent holding the last slot while its child queues for one shows no cycle at all. Deadlines catch what the graph misses, although a deadline cannot tell slow from dead.

To break a cycle, cancel one wait, preferring the participant with the fewest external effects. Give it a result it can handle, such as "approval not obtained". A victim that simply retries rebuilds the cycle.

```mermaid
flowchart LR
    A["Coding agent"] -->|"waits for approval"| B["Review agent"]
    B -->|"waits for push"| A
    S["Supervisor<br/>wait-for graph and deadlines"] -.->|"observes"| A
    S -.->|"observes"| B
    S -->|"cycle or timeout"| R["Cancel one wait,<br/>record reason, escalate"]
```

### Livelock and ping-pong

Two agents told to be helpful and thorough will keep refining. Bound the exchange with a hop limit and a shared budget. Require a measurable change for another round, such as fewer failing tests or a new piece of evidence. Name an arbiter whose decision ends the discussion, which may be code, the orchestrator or a person. Agreement is not proof, since copies of one model can share the same mistake.

Exact repetition is easy to catch. Paraphrased repetition is not, so combine an action fingerprint with a progress measure taken from outside the conversation, such as failing tests, open review items or unanswered sub-questions.

```python
import json
from collections import Counter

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

It will flag healthy polling and slow hard work, so exempt declared waits and tune it on successful runs.

### Starvation and retry storms

A scheduler that always takes the highest priority can leave a low priority task waiting indefinitely. Raise priority with age or reserve some capacity. A retry storm starts when many agents back off in step, or when the tool client, the agent and the orchestrator each retry the same failure. Add jitter, retry at one layer and share a retry budget, as described in [Deadlines, retry budgets, circuit breakers and degraded modes](../09-04-deadlines-retries-degraded-modes/README.md).

### How failure propagates

A fault crosses agent boundaries in a few recognisable ways. A timed-out lookup returns an empty list and reads as "none found". An unverified claim becomes the premise of the next step. A summary drops a constraint. Text from a tool result is relayed and obeyed. Stop it at each boundary:

- carry an explicit status such as done, failed, blocked or needs input,
- treat "done" as a claim until checked, as in [Contracts between agents: messages, artefacts and verifiable handoffs](../07-05-agent-contracts/README.md),
- declare per dependency whether a failed input skips, degrades or aborts the consumer,
- record `caused_by` links, so everything derived from a bad item can be found and quarantined,
- never let a message grant authority.

Prompts can ask for these properties. Only the runtime can enforce them.

### Containment

Build controls from narrow to broad, as runtime flags rather than deployments: freeze one run tree, disable one tool for one agent, drop an agent to propose-only mode, roll back an agent version, pause intake, stop everything. Test them before you need them. A freeze must be checked at the point of effect. A flag that workers read only between model calls will not stop a call already in flight.

Freeze rather than delete, because the state is your evidence.

### Recovery

```mermaid
flowchart TB
    D["Detected"] --> F["Freeze the run tree"]
    F --> N["Fence old workers<br/>(bump epochs, revoke credentials)"]
    N --> J["Read the tool journal"]
    J --> K{"Every effect's<br/>outcome known?"}
    K -->|"no"| Q["Query the target"]
    Q -->|"established and recorded"| J
    Q -->|"cannot establish"| H["Keep as unknown,<br/>escalate to a person"]
    K -->|"yes"| C["Compensate or keep<br/>each effect"]
    C --> R{"History itself<br/>misleading?"}
    R -->|"no"| P["Resume from last<br/>good checkpoint"]
    R -->|"yes"| X["Fresh context with<br/>verified facts only"]
```

Do not resume while an outcome is unknown if the resumed run could repeat that action. A target that shows nothing yet has not established that nothing will happen, because a delayed or queued request can still take effect. Fencing helps only at targets that check the epoch, and revoking a credential does not recall a request already accepted. Some effects cannot be compensated, so report them. See [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md), [Previews, compensating actions and partial failure across multi-step changes](../04-04-previews-and-compensation/README.md) and [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md).

## Worked example

A review loop that the detector ends:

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

[SIMULATED] Assume one review round costs 15,000 tokens. Separately, assume a tool client, an agent and an orchestrator each make up to 3 attempts against a dependency that is down.

```text
review loop, 30 rounds            = 450,000 tokens
review loop capped at 4 rounds    =  60,000 tokens

layered retries, worst case       = 3 x 3 x 3 = 27 calls per original request
retries at one layer only         = 3 calls
```

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Central orchestrator | One place to enforce limits and see state | A bottleneck and a single point of failure |
| Peer-to-peer messaging | Flexibility | Loops and ownership are much harder to reason about |
| Short wait deadlines | Fast detection | Slow healthy work is cancelled |
| Tight turn and spend caps | Bounded damage | Some legitimate hard tasks are cut off |
| Automatic containment | Response at any hour | False positives freeze healthy work |
| Resume from checkpoint | Saves completed work | May replay the reasoning that failed |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Run idle with no errors | Circular or orphaned wait | Who each agent is waiting for | Deadlines and cycle detection |
| Costs climb, artefact barely changes | Ping-pong | Diff and open items per round | Hop limit, progress rule, arbiter |
| Outage lasts past the dependency's recovery | Retry storm | Retry counts per layer | One retry layer, jitter, breaker |
| Conclusion built on a failed lookup | Error turned into empty data | First span with an error status | Explicit statuses and join rules |
| Low priority work never runs | Starvation | Age of the oldest queued task | Ageing or reserved capacity |
| Effects continue after a freeze | Flag not checked at the effect | Where the flag is read | Enforce at the tool gateway |

A merged timeline of every agent's events, tagged with run and cause identifiers, is usually the only way to see these.

## Build it yourself

Use scripted agents so failures are reproducible.

1. Inject a deadlock with two agents that wait on each other, and detect it by timeout and by cycle.
2. Inject a ping-pong with a reviewer that always requests one more change.
3. Inject a tool that times out and a wrapper that turns the timeout into an empty result. Follow where it goes.
4. Kill the orchestrator mid-write and run your recovery steps.

Measure time and tokens to detection, false positives on healthy runs and actions repeated during recovery.

## Check your understanding

1. **How does livelock differ from deadlock?** In deadlock nothing runs. In livelock agents keep acting without getting closer to the goal.
2. **When does a wait-for cycle not prove deadlock?** When a waiter could be released by any one of several parties, or the edges are stale.
3. **Why use a progress measure as well as fingerprints?** Agents can loop with slightly different wording each round.
4. **Why do layered retries matter?** Attempts multiply across layers and can keep a recovering dependency down.
5. **Why freeze instead of delete?** State and traces are needed to reconcile effects and find the cause.
6. **When should recovery start from a fresh context?** When the accumulated history is what caused the bad behaviour.

## Related topics

- [Shared-state consistency: versions, leases, fencing and merge conflicts](../07-06-shared-state-consistency/README.md)
- [Concurrent branches: fan-out limits, backpressure and shared budgets](../07-04-concurrent-branches/README.md)
- [Termination: budgets, loop detection and verified completion](../05-06-stopping-and-budgets/README.md)
- [A failure taxonomy for agent systems and the runbooks attached to it](../09-02-failure-taxonomy-runbooks/README.md)
- [Tracing one run end to end across model calls, tools and agents](../09-01-agent-observability/README.md)

## Further reading

- Coffman, Elphick and Shoshani, "System Deadlocks", ACM Computing Surveys, 1971.
- Cemri et al., "Why Do Multi-Agent LLM Systems Fail?", arXiv, 2025.
