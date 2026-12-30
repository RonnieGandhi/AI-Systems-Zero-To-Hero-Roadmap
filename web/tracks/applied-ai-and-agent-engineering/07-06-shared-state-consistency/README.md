# Shared-state consistency: versions, leases, fencing and merge conflicts

> Study notes · Applied AI & Agent Engineering · Chapter 7: Concurrency and Delegation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Two agents investigate the same incident. One reads the record, spends a minute querying logs and writes its finding back. The other did the same in the meantime, and the first agent's write replaces that finding without a trace. Agents hold a read for far longer than ordinary programs do, because a model call sits between reading and writing, so stale writes are the normal case rather than a rare race.

## Mental model

A write is safe only if **the store can check, at the moment of writing, that what the writer believed is still true**. A version number checks belief about one record. A fencing token checks belief about ownership. A rule that spans several records needs all of them checked together.

Three invariants:

1. **Every piece of state has a rule for who may change it**, either one owner or a condition on the write.
2. **The condition is enforced where the data lives**, not by the agent looking first and writing second.
3. **A conflict is a visible result**, never a silent overwrite.

## How it works

### Shape writes so they cannot conflict

Give fields owners where you can. The log agent writes `log_findings`, the deploy agent writes `recent_changes` and only the orchestrator writes `conclusion`. Where several agents add to one list, insert entries rather than rewriting the list. Where records divide cleanly by key, partition so each has one writer. What remains, values that several writers must replace, needs a check.

### Optimistic concurrency

```python
def update(db, key, expected_version, new_value, author):
    cur = db.execute(
        "UPDATE facts SET value = ?, version = version + 1, author = ? "
        "WHERE key = ? AND version = ?",
        (new_value, author, key, expected_version))
    db.commit()
    if cur.rowcount == 0:
        return "conflict"          # re-read, reconsider, then retry
    return "ok"
```

On conflict the agent should re-read and reconsider, not resubmit the same text with a newer version number. The new information may change its conclusion. Bound the number of rounds and escalate when they run out.

If the connection drops during the commit, the outcome is unknown. A blind retry can report a conflict caused by your own successful write. Store a write identifier with the change and look for it before deciding, keeping history if a later writer could replace it.

```mermaid
sequenceDiagram
    participant L as Log agent
    participant S as Shared record
    participant D as Deploy agent
    L->>S: read cause (version 3)
    D->>S: read cause (version 3)
    D->>S: write if version is 3
    S-->>D: ok, now version 4
    L->>S: write if version is 3
    S-->>L: conflict
    L->>S: read cause (version 4)
    L->>L: reconsider with deploy finding
    L->>S: write if version is 4
    S-->>L: ok, now version 5
```

### Claims and leases

Holding a lock while a model thinks blocks everyone for the whole call, so version checks usually fit agents better. Sometimes you do need exclusive ownership of a task, because doing it twice is expensive or harmful. Let agents pull tasks through an atomic claim rather than deciding among themselves. In PostgreSQL:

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

A lease is ownership that expires, so work held by a dead agent is freed. The holder renews it with a heartbeat that names its `epoch`, and a renewal that changes no row means ownership is lost. Cap the number of claims per task, or a task that crashes its worker is reclaimed forever. Leases for keeping a single run active are covered in [Background and event-driven runs: triggers, leases and wake-ups](../05-08-background-and-event-driven-runs/README.md).

### Fencing

A lease alone does not give mutual exclusion. A worker can be paused, partitioned or stuck in a long model call past its expiry, then carry on believing it still owns the task. Checking the clock before writing does not help, because the pause can fall between the check and the write.

The `epoch` is a fencing token: it increases with every grant, and every later write is made conditional on it at the store. When the state lives on the task row, one statement does it.

```sql
UPDATE tasks SET status = 'done', result = 'root cause found'
 WHERE id = 42 AND epoch = 7;    -- zero rows: a newer holder exists
```

This refuses a holder that has been superseded. A holder whose lease expired but who has no successor still passes, which is often acceptable. Where it is not, also require `lease_until > now()` in the condition.

For other tables in the same database, lock the task row, compare the epoch and write in one transaction. A claimer using `SKIP LOCKED` passes over that row until you commit.

```sql
BEGIN;
SELECT epoch FROM tasks WHERE id = 42 FOR UPDATE;
-- if the epoch is not the one granted to this worker, ROLLBACK
UPDATE reports SET body = 'root cause found' WHERE task_id = 42;
COMMIT;
```

Keep that transaction short and never hold it across a model call. A worker that stalls inside it keeps the task unclaimable until the transaction ends.

```mermaid
sequenceDiagram
    participant A as Agent A
    participant T as Task store
    participant B as Agent B
    A->>T: claim task
    T-->>A: epoch 7, lease granted
    A->>A: long model call, lease expires
    B->>T: claim task
    T-->>B: epoch 8, lease granted
    B->>T: write result with epoch 8
    T-->>B: accepted
    A->>T: write result with epoch 7
    T-->>A: rejected, stale epoch
```

Note what fencing does not do:

- **A target that does not check the token gets no protection.** A lease in your database does nothing to an email API.
- **A target in another system** can reject tokens lower than the highest it has seen for that task. That only stops the old holder after the new one has presented its token there, so have the new holder register it before starting work.
- **A gateway that checks the epoch and then calls an external API** narrows the window but does not close it. For such effects, use an idempotency key derived from the task and intended effect, not from the epoch, so that a target which supports such keys deduplicates the successor's retry. See [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md).
- **It does not stop the stale worker spending tokens**, or undo what it did while it held the lease. Cancel it as well.

### Rules that span records

Two agents each confirm that another engineer remains on call, then each removes a different one. Neither overwrote the other, every row version check passed and the rule is broken. This is write skew.

Enforce the rule in the data layer. Re-read everything the rule depends on inside the transaction that writes, under serialisable isolation used by every such writer or with a lock that covers all of it, or route all changes of that kind through one owner. Locking the rows you read does not stop new rows that change the answer, so lock a parent record that every writer takes, or rely on serialisable isolation. A serialisation failure means rerunning the whole decision, reads included. A transaction opened after the agent has decided protects nothing if it only writes.

### Merge conflicts

Branches that edit copies of an artefact reconcile later. Keep the common base, so a three-way merge can tell an edit from an unchanged value. Apply non-overlapping changes in code and send true overlaps to one resolver with the base, both versions and the reason for each.

A clean merge is a textual statement. One branch can rename a function while another adds a call to the old name. Run the checks on the merged result. For appended findings, the reducer should deduplicate by entry identifier and order by a stable key, so that arrival order does not change its input. It should surface contradictions instead of picking the more fluent one.

## Worked example

A trace of one record, then the cost of heavy contention.

```text
without versions
  t0  L reads cause = ""          D reads cause = ""
  t1  D writes "release 58 changed the pool size"
  t2  L writes "database slow"    D's finding is gone, nothing reports it

with versions
  t2  L's write is rejected (expected 3, found 4)
  t3  L reads D's finding, checks connection waits, writes a combined cause
```

[SIMULATED] Assume six agents, each needing a 20 s model call to decide what to write to one record. In the worst case one write succeeds per round and every other writer must think again. Assume a reducer call also takes 20 s.

```text
round:        1    2    3    4    5    6
model calls:  6    5    4    3    2    1     total 21, about 120 s

append-only findings, one reducer afterwards:
model calls:  6 in parallel + 1 reducer       total 7, about 40 s
```

Version checks keep the data correct, but under heavy contention most of the work is retries. Change the shape of the writes.

## Trade-offs

| Mechanism | You gain | You pay |
|---|---|---|
| Single owner per field | No conflicts | Work must split along field lines |
| Append-only plus reducer | No lost writes | A merge step and a delay before a settled view |
| Version check | No blocking during model calls | Rework under contention |
| Lease with fencing | One accepted writer per task, and recovery after crashes | Heartbeats, expiry tuning and targets that check |
| Single writer queue | Ordering and simplicity | A bottleneck |
| Serialisable transaction | Protects multi-record rules | Aborts that must be retried |

Prefer designs where conflicts cannot occur, then optimistic checks, then leases.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| A finding disappears | Last write wins | Write history for the key | Version checks or append-only entries |
| Same task done twice | Lease shorter than the task | Renewals and epochs | Heartbeats and fencing |
| Old result replaces a newer one | Target ignores the token | Epoch on the accepted write | Conditional write at the target |
| Rule broken with all writes valid | Write skew | Reads behind each decision | Serialisable transaction or one owner |
| Agents act on old facts | Cached copy in context | Version at read and at use | Re-read before acting |
| Conflicts dominate the run | Hot record | Retries per successful write | Append or partition |

## Build it yourself

Use scripted agents over a small database so failures are reproducible.

1. Start with unconditional writes and reproduce a lost update with deliberate delays.
2. Add versions, then measure conflicts as you add writers.
3. Build a task table with claims, leases and epochs run by three workers.
4. Pause a worker past its lease and confirm that its write is rejected. Then give it an external effect that ignores epochs and watch what still happens.
5. Reproduce write skew with two removals, then fix it.

## Check your understanding

1. **Why are locks a poor fit for agent state?** A model call is slow, so a lock held across it stalls other writers.
2. **What should an agent do after a version conflict?** Re-read, reconsider with the new information and then write.
3. **Why is a lease not enough without fencing?** An expired holder can still write unless the write is checked.
4. **When does a highest-token check still admit a stale holder?** Before the newer holder has presented its token to that target.
5. **Which failure do per-row version checks miss?** Write skew, where separate rows change on the basis of the same stale condition.
6. **Why is a clean merge insufficient?** Changes can be textually compatible and behaviourally incompatible.

## Related topics

- [Contracts between agents: messages, artefacts and verifiable handoffs](../07-05-agent-contracts/README.md)
- [Deadlock, livelock and failure propagation, with recovery](../07-07-coordination-failures/README.md)
- [Concurrent branches: fan-out limits, backpressure and shared budgets](../07-04-concurrent-branches/README.md)
- [Background and event-driven runs: triggers, leases and wake-ups](../05-08-background-and-event-driven-runs/README.md)
- [Execution state, working memory and durable memory as separate stores](../06-04-memory-architecture/README.md)

## Further reading

- Gray and Cheriton, "Leases: An Efficient Fault-Tolerant Mechanism for Distributed File Cache Consistency", SOSP 1989.
- Nii, "The Blackboard Model of Problem Solving and the Evolution of Blackboard Architectures", AI Magazine, 1986.
- Kleppmann, "Designing Data-Intensive Applications", O'Reilly, 2017.
