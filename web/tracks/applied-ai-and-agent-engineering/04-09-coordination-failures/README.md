# Agent synchronisation, contention, deadlocks and coordination failures

> Study notes · Applied AI & Agent Engineering · Chapter 4: Multi-Agent Systems & Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A coding agent waits for the review agent to approve before it pushes. The review agent waits for the push before it can review. No error is raised, no tool fails and the run sits there until someone asks what happened. Other runs fail noisily, with two agents politely thanking each other and asking for one more change until the budget is gone.

## Mental model

Agents that share anything inherit the classic concurrency failures, and add their own because each one acts on a partial and possibly outdated view. No participant can see the whole system. Detecting and breaking coordination failures therefore belongs to the runtime or orchestrator, which can.

Three invariants:

1. **Every wait has a deadline and a defined outcome.**
2. **Every task and every writable resource has at most one owner at a time**, proven at the moment of writing.
3. **Every loop between agents has a bound that does not depend on their agreement.**

## How it works

### Know which failure you have

| Failure | What it looks like | Root |
|---|---|---|
| Deadlock | Nothing happens | Circular waiting |
| Livelock | Much happens, no progress | Each reacts to the other's reaction |
| Lost update | A contribution vanishes | Unconditional overwrite |
| Write skew | Each write is valid, the result is not | Decisions based on a shared stale read |
| Duplicate work | Two agents do the same task | No claim on tasks |
| Starvation | One task never gets a turn | Unfair access to a scarce resource |
| Thundering herd | Everyone retries at once | Synchronised backoff |

### Deadlock

A deadlock over resources needs exclusive resources, holding one while waiting for another, no forced release and a cycle of waiting. Removing any one prevents it. Agents that wait on each other's messages or approvals can deadlock too, which deadlines and cycle detection catch. In agent systems the simplest choices are to forbid holding a resource while waiting on another agent, to acquire resources in a fixed order and to expire every claim.

Delegation hides cycles. If agent A calls B as a tool, and B asks A for clarification through a queue that A only reads after B returns, both wait. Where calls can form cycles, record who is waiting for whom and check it.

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

```mermaid
flowchart LR
    A["Coding agent"] -->|"waits for approval"| B["Review agent"]
    B -->|"waits for push"| A
    S["Supervisor:<br/>wait-for graph and deadlines"] -.->|"observes"| A
    S -.->|"observes"| B
    S -->|"cycle or timeout"| R["Cancel one wait,<br/>record reason, escalate"]
```

### Claims, leases and fencing

Let agents pull tasks through an atomic claim rather than deciding among themselves who does what. In PostgreSQL:

```sql
UPDATE tasks
   SET owner = 'agent-7', epoch = epoch + 1,
       lease_until = now() + interval '5 minutes'
 WHERE id = (SELECT id FROM tasks
              WHERE status <> 'done'
                AND (lease_until IS NULL OR lease_until < now())
              ORDER BY priority DESC
              LIMIT 1
                FOR UPDATE SKIP LOCKED)
RETURNING id, epoch;
```

The lease frees work held by a dead agent. The epoch protects against a slow one that wakes after its lease has passed: every later write states the epoch it was granted and is made conditional on it, so a stale write is refused. A target that does not check the epoch gets no protection.

### Livelock and ping-pong

Two agents told to be helpful and thorough will keep refining. Bound the exchange with a hop limit and a shared budget. Require a measurable change for another round, such as fewer failing tests or a new piece of evidence. Name an arbiter whose decision ends the discussion, which may be code, the orchestrator or a person.

Agreement is not proof. Copies of one model voting on a claim can all share the same mistake, so decide with a check where one exists.

### Write skew

Two agents each confirm that another engineer remains on call, then each removes a different one. Neither overwrote the other, and the rule is now broken. Version checks on individual rows do not catch this. Enforce the rule in the data layer. Re-read everything the rule depends on inside the transaction that writes, under serialisable isolation or with an explicit lock that covers all of it, or route all changes of that kind through one owner. A transaction opened after the agent has decided protects nothing if it only writes.

### Contention for shared resources

Agents share rate limits, test environments, ports and repositories. Partition where possible, queue where not and add jitter to retries. Avoid holding a lock across a model call, since everyone else waits for as long as the model thinks.

## Worked example

### Optimistic concurrency under contention

[SIMULATED] Assume six agents, each needing a 20 s model call to decide what to write to one record. In the worst case every other writer conflicts and must think again. Assume a reducer call also takes 20 s.

```text
round:        1    2    3    4    5    6
model calls:  6    5    4    3    2    1     total 21, about 120 s

append-only findings, one reducer afterwards:
model calls:  6 in parallel + 1 reducer       total 7, about 40 s
```

Version checks keep the data correct, but with heavy contention they spend most of the work on retries. Change the shape of the writes: append, or partition by owner.

## Trade-offs

| Mechanism | You gain | You pay |
|---|---|---|
| Pessimistic lock | No wasted work | Blocking, deadlock risk and expiry handling |
| Version check | No blocking | Rework when contention is high |
| Single writer queue | Ordering and simplicity | A bottleneck |
| Partitioning by owner | No contention | Cross-partition rules need extra care |
| Append-only plus reducer | No conflicts | A merge step and eventual consistency |

Prefer designs where conflicts cannot occur, then optimistic checks, then locks.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Run idle with no errors | Circular or orphaned wait | Who each agent is waiting for | Deadlines and cycle detection |
| Costs climb, artefact barely changes | Ping-pong between agents | Diff per round | Hop limit and progress rule |
| Same task done twice | Lease shorter than the task | Lease renewals and epochs | Heartbeats and fencing |
| Invariant broken with all writes valid | Write skew | Reads behind each decision | Re-check inside a serialisable transaction, or one owner |
| Waves of rate limit errors | Retries in step | Retry timestamps | Jitter and a shared limiter |

A timeline that merges the events of every agent, ordered and tagged with run and cause identifiers, is usually the only way to see these. Operational responses are collected in [Multi-agent production failure modes and operational runbooks](../07-08-multi-agent-production-failures/README.md).

## Build it yourself

Use scripted agents so failures are reproducible.

1. Build a task table with claims, leases and epochs, run by three workers.
2. Inject a deadlock with two agents that wait on each other, and detect it both by timeout and by cycle.
3. Inject a ping-pong by having a reviewer that always requests one more change.
4. Pause a worker past its lease and confirm that its write is rejected.
5. Measure duplicate work, time to detection and wasted calls.

## Check your understanding

1. **How does livelock differ from deadlock?** In deadlock nothing runs. In livelock agents keep acting without getting closer to the goal.
2. **Why is a lease not enough without an epoch?** An expired holder can still write unless the write is checked.
3. **Which failure do per-row version checks miss?** Write skew, where separate rows are changed on the basis of the same stale condition.
4. **Why bound agent exchanges in code?** Agents may never agree that they are finished.
5. **When does optimistic concurrency stop being a good choice?** When many writers target the same data and redoing work is expensive.
6. **Who should detect deadlocks?** A component that can see all waits, such as the orchestrator or runtime.

## Related topics

- [Shared state, message passing and inter-agent contracts](../04-05-shared-state-contracts/README.md)
- [Parallel agents, subagents and delegated execution](../04-03-parallel-agents-subagents/README.md)
- [Agent stopping conditions, budgets and termination policies](../03-08-stopping-and-budgets/README.md)
- [Agent state machines, execution graphs and transition control](../05-05-agent-state-machines/README.md)
- [Multi-agent production failure modes and operational runbooks](../07-08-multi-agent-production-failures/README.md)

## Further reading

- Coffman, Elphick and Shoshani, "System Deadlocks", ACM Computing Surveys, 1971.
- Gray and Cheriton, "Leases: An Efficient Fault-Tolerant Mechanism for Distributed File Cache Consistency", SOSP 1989.
- Kleppmann, "Designing Data-Intensive Applications", O'Reilly, 2017.
