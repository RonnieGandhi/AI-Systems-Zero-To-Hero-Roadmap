# Long-horizon continuity: progress records, handoffs and fresh-context restarts

> Study notes · Applied AI & Agent Engineering · Chapter 6: Context, State and Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent working for hours will fill its context window many times, and its process or session may end before the task does. The failure that follows is rarely a crash. The second half of the task retries an approach that was already rejected, reports a test as fixed when it was only skipped or sends the same notification twice.

## Mental model

Treat every context reset as a handover to a new engineer who has the repository, the tools and the written notes but none of your memory. The invariant is simple: **the task can be resumed from durable artefacts alone.** Anything that exists only in the window is scratch space.

This changes the question from "how do I compress the conversation" to "what would the next worker need, and who is responsible for writing it down".

## How it works

### Compaction is not enough

[Compaction](../06-02-context-compaction/README.md) shrinks history inside a running session. It cannot help when the process dies, when the work resumes tomorrow, when a different agent or person takes over, or when the history itself has become the problem because it is full of dead ends. A fresh context built from a record handles all four.

This is also different from [checkpoints and replay](../05-04-checkpoints-durable-state/README.md), which restore the runtime's execution state after a restart. A continuity record is what a model with an empty window reads to understand the work. A long-running agent commonly needs both.

### What has to survive

| Item | Why it matters | Best written by |
|---|---|---|
| Goal and acceptance criteria, verbatim | Paraphrase drifts | Harness, from the request |
| Constraints and permissions | A lost rule becomes a violation | Harness |
| Completed steps and how each was verified | Separates done from claimed | Harness, from tool results |
| Side effects already performed, with ids | Prevents sending or deploying twice | Harness, from tool results |
| Decisions and their reasons | Stops reopening settled questions | Model |
| Rejected approaches | Stops retrying them | Model |
| Next action and open questions | Restores momentum | Model |

The split in the last column is the main design choice. Facts that the harness can observe should be recorded by code and never rewritten by a model. The model contributes interpretation.

### The progress record

```json
{
  "task_id": "t_2291",
  "version": 14,
  "goal": "Make the export job resumable",
  "acceptance": ["pytest tests/export passes", "no schema change outside job_state"],
  "done": [
    {"step": "add cursor column to job state", "verified_by": "run_77", "result": "pass"}
  ],
  "effects": [
    {"type": "branch_push", "ref": "feat/resume-export", "sha": "9f1c2aa", "status": "confirmed"}
  ],
  "rejected": [{"approach": "checkpoint in memory", "reason": "lost on restart"}],
  "next": "handle partial batch on resume",
  "open_questions": ["Is at-least-once export acceptable?"],
  "artifacts": {"full_log": "blob:run_77/log"}
}
```

Structured fields are merged rather than regenerated. Appending to `rejected` cannot erase an earlier entry, whereas asking a model to rewrite a prose summary can. Add a free-text notes field for reasoning that has no home, and treat it as the least reliable part.

The record does not have to be the only artefact. In a code task the repository already carries state: commits with descriptive messages, a checklist of features with their tests and the test results themselves. Point to these instead of copying them, so there is one place where each fact can be wrong.

### Writing it as you go

Do not wait for the end of a session to write the record, because sessions end without warning. Update it at each event.

```python
# save() raises on a version conflict and advances record.version on success.
def before_tool_call(record, call):
    if call.tool.side_effecting:
        record.effects.append(intent_from(call))       # status "pending"
        store.save(record, expected_version=record.version)

def on_tool_result(record, call, result):
    if call.tool.side_effecting:
        record.settle_effect(call.id, result)          # "confirmed", "failed" or "unknown"
    if call.tool.name == "run_tests" and result.passed:
        record.done.append(evidence(record.current_step, result))
    store.save(record, expected_version=record.version)
```

Writing intent before the call matters because the process can die between an effect and the write that records it. A `pending` entry found on resume means the outcome is unknown, not that nothing happened. The version check stops a stalled earlier session from overwriting anything its replacement has saved. It protects the record only, and does not stop that session from performing further effects, which needs the leases and fencing described in [background runs](../05-08-background-and-event-driven-runs/README.md).

### The fresh-context restart

A new session should start the same way every time, by code where possible:

1. Load the goal, constraints and record.
2. Verify the record against the environment and settle pending effects.
3. Run the cheapest relevant check to confirm the starting state works.
4. Pick one unit of work that can be finished and verified within the session.

The matching discipline at the other end is to leave a clean state: work committed or clearly marked as partial, the record updated and the next action named. A session that stops mid-edit with no note forces its successor to guess at intent.

Restart proactively at a natural boundary, such as the end of a plan step, instead of waiting for the window to fill.

### Resuming against reality

A record says what was true when it was written. Before acting, reconcile it with the world.

```mermaid
stateDiagram-v2
    state "Load progress record" as load
    state "Verify against environment" as verify
    state "Reconcile differences" as reconcile
    state "Escalate to human" as escalate
    [*] --> working
    working --> saving : safe boundary reached
    saving --> working : same session continues
    saving --> load : fresh context
    working --> load : crash or restart
    load --> verify
    verify --> working : matches
    verify --> reconcile : drift or pending effect
    reconcile --> working : record updated
    reconcile --> escalate : effect state unknown
    escalate --> working : human resolves
    working --> [*] : acceptance met
```

Typical checks are the working tree status, the current revision, a rerun of relevant tests and a lookup of each external effect by its id. An effect whose outcome is unknown is the dangerous case. Query the target system before repeating it. Rely on the idempotency keys described in [idempotency and unknown outcomes](../04-03-idempotency-unknown-outcomes/README.md), and if the target offers neither lookup nor deduplication, ask a person rather than retry.

### Handing to another worker

When the next worker is a different agent or a person, the record is a message across a boundary. Include what the receiver may do, not only what was done, because authority does not travel with a note. The receiver should verify claims that matter instead of trusting them, especially anything a model wrote after reading untrusted content. Verifiable handoffs between agents are covered in [contracts between agents](../07-05-agent-contracts/README.md).

## Worked example

[SIMULATED] Restarting has a price: each new session spends tokens finding its bearings. Assume a 128,000 token window with a restart at 80 percent of it, 8,000 tokens of instructions and tools, a 2,000 token record, 6,000 new tokens per productive step and a 150 step task. Compare a weak record, after which the agent reads 15,000 tokens to orient itself, with a good one that points to the right files and needs 5,000.

```text
restart point = 0.8 x 128,000 = 102,400

                          weak record          good record
start of session          25,000               15,000
full steps per session    77,400 / 6,000 = 12  87,400 / 6,000 = 14
sessions for 150 steps    13                   11
orientation tokens        13 x 15,000          11 x 5,000
                          = 195,000            = 55,000
share of 900,000 work     about 22%            about 6%
```

These are tokens newly added to context, not billed input, which also counts resends. The comparison also leaves out the larger risk of a weak record: the agent may skip the reading and act on an assumption.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| One long session with compaction | No handover code | Fails hard when the process ends, and dead ends stay in view |
| Fresh session per phase | Clean context, explicit handover | Repeated orientation reads |
| Structured record | Stable fields, diffable, testable | Schema work, nuance that does not fit |
| Free-text progress notes | Flexible, captures nuance | Drift, silent omission, hard to test |
| Record in the repository | Visible, versioned with the work | The agent can edit it, so it is not an audit source |
| Record in the harness store | Code controls the factual fields | Less visible to people, needs its own tooling |

Use a structured record as soon as a task has side effects or can outlive one session. Add free-text notes on top for reasoning that has no field.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Rejected approach tried again | Rejection or its reason not recorded | The record around the restart | Dedicated `rejected` list, append only |
| Claims success without evidence | A model wrote the completion entry | Whether `done` entries cite a run id | Only the harness writes `done` |
| Same effect performed twice | Crash between action and record | Effect log against target system | Record intent first, use idempotency keys |
| Goal slowly changes | Each handover paraphrased it | Goal text across sessions | Keep the original, never regenerate it |
| Resume edits the wrong version | Repository moved while paused | Stored revision against current | Verify and rebase before editing |
| Declares the task complete early | A new session saw progress and no remaining list | Whether acceptance criteria are checkable | Keep an explicit list with a check per item |
| Two sessions overwrite each other | A stalled worker woke up | Versions and timestamps on saves | Versioned writes plus a lease |

## Build it yourself

Take a multi-step task in a small repository and end the session every few steps, so that restarts happen often.

1. Restart with a free-text summary only.
2. Add the structured record with harness-written facts and intent before effects.
3. Inject failures: kill the process right after a side effect and before its result is saved, change a file between sessions and reject one approach early in the run.
4. Resume and watch what the agent does first.

Measure whether acceptance criteria are still quoted exactly, how often a rejected approach returns, how many effects are duplicated and whether drift is noticed before the first edit.

## Check your understanding

1. **What is the test for good continuity?** A new worker with only the durable artefacts can continue without repeating or undoing work.
2. **Why should the harness write facts about tool results?** It observed them directly, and code cannot paraphrase a failure into a success.
3. **What does a pending effect found on resume mean?** The outcome is unknown, so query the target system before doing anything that repeats it.
4. **What must happen before acting on a loaded record?** Reconciliation with the live environment, including the state of past effects.
5. **When is a fresh context better than compaction?** When the process or session changes, another worker takes over or the history is dominated by failed attempts.
6. **What does a structured record not solve?** It cannot capture a consideration nobody wrote down, and it can be confidently out of date.

## Related topics

- [Compaction and summarisation without losing decisions or constraints](../06-02-context-compaction/README.md)
- [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md)
- [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md)
- [Execution state, working memory and durable memory as separate stores](../06-04-memory-architecture/README.md)
- [Contracts between agents: messages, artefacts and verifiable handoffs](../07-05-agent-contracts/README.md)
- [Changing large codebases: from repository search to a verified patch](../10-04-codebase-change-agents/README.md)

## Further reading

- Packer et al., "MemGPT: Towards LLMs as Operating Systems", 2023.
