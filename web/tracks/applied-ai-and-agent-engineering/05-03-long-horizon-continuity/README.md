# Context compaction, summarisation and long-horizon continuity

> Study notes · Applied AI & Agent Engineering · Chapter 5: Context Engineering & Agent Harnesses. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent working for hours will fill its context window many times. The failure that follows is rarely a crash. The second half of the task retries an approach that was already rejected, or reports a test as fixed when it was only skipped, because a summary kept the conclusion and lost the reason.

## Mental model

Treat every context reset as a handover to a new engineer who has the repository, the tools and the written notes but none of your memory. The invariant is simple: **the task can be resumed from durable artefacts alone.** Anything that exists only in the window is scratch space.

This changes the question from "how do I compress the conversation" to "what would the next worker need, and who is responsible for writing it down".

## How it works

### What has to survive

| Item | Why it matters | Best written by |
|---|---|---|
| Goal and acceptance criteria, verbatim | Paraphrase drifts | Harness, from the request |
| Constraints and permissions | A lost rule becomes a violation | Harness |
| Completed steps and how each was verified | Separates done from claimed | Harness, from tool results |
| Side effects already performed, with ids | Prevents sending or deploying twice | Harness, from tool results |
| Decisions and their reasons | Stops relitigating | Model |
| Rejected approaches | Stops retrying them | Model |
| Next action and open questions | Restores momentum | Model |

The split in the last column is the main design choice. Facts that the harness can observe should be recorded by code and never rewritten by a summariser. The model contributes interpretation.

### Three ways to shrink, in order of preference

1. **Drop what can be fetched again.** A file that was read can be re-read. Replace the body with its path and a note.
2. **Offload and keep a handle.** Write a long result to a store and leave an identifier plus two lines about what it contains.
3. **Summarise.** Lossy and irreversible unless the originals are kept.

The mechanics of budgets and in-window compaction belong to [working-memory limits and compaction](../04-08-working-memory-compaction/README.md). It covers when to trim and how to allocate the window, while these notes cover what keeps a long task coherent across many such passes.

### A handoff record

```json
{
  "task_id": "t_2291",
  "goal": "Make the export job resumable",
  "acceptance": ["pytest tests/export passes", "no schema change"],
  "done": [
    {"step": "add cursor column to job state", "verified_by": "run_77", "result": "pass"}
  ],
  "effects": [{"type": "branch_push", "ref": "feat/resume-export", "sha": "9f1c2aa"}],
  "rejected": [{"approach": "checkpoint in memory", "reason": "lost on restart"}],
  "next": "handle partial batch on resume",
  "open_questions": ["Is at-least-once export acceptable?"],
  "artifacts": {"full_log": "blob:run_77/log"}
}
```

Structured fields are merged rather than regenerated. Appending to `rejected` cannot erase an earlier entry, whereas asking a model to rewrite a prose summary can.

### When to compact

Trigger on a fraction of the window, but prefer a natural boundary: after a test run, at the end of a plan step or before switching subsystem. Never cut between a tool call and its result, or between a side effect and the record of it.

Repeated summarisation compounds loss, because each pass treats the previous summary as ground truth. Keep the original events in an event log that is not sampled and rebuild narrative summaries from those events, or from the structured record, rather than from the last summary.

### Resuming

A record says what was true when it was written. Before acting, reconcile it with the world.

```mermaid
stateDiagram-v2
    state "Load handoff record" as load
    state "Verify against environment" as verify
    state "Reconcile differences" as reconcile
    state "Escalate to human" as escalate
    [*] --> working
    working --> compacting : budget threshold at a safe boundary
    compacting --> working : record saved and window rebuilt
    compacting --> load : new process or session
    working --> load : crash or restart
    load --> verify
    verify --> working : matches
    verify --> reconcile : drift found
    reconcile --> working : record updated
    reconcile --> escalate : effect state unknown
    escalate --> working : human resolves
    working --> [*] : acceptance met
```

Typical checks are the working tree status, the current revision, a rerun of the cheapest relevant tests and a lookup of each external effect by its id. An effect whose outcome is unknown is the dangerous case. Query the target system before repeating it, and rely on idempotency keys as described in [durable state and resume](../03-05-checkpoints-durable-state/README.md).

### The harness side

```python
def on_tool_result(record, call, result):
    if call.tool.side_effecting:
        record.effects.append(effect_from(call, result))
    if call.tool.name == "run_tests" and result.passed:
        record.done.append(evidence(record.current_step, result))
    store.save(record, expected_version=record.version)
```

Writing at the moment of the event means a crash one second later loses narrative but not facts. It does not cover a crash between an effect and this write, which is why intent is also recorded before the call.

## Worked example

[SIMULATED] Assume a 128,000 token window, compaction at 80 percent of it, a rebuilt context of 30,000 tokens and 6,000 new tokens per step.

```text
trigger point          = 0.8 x 128,000 = 102,400 tokens
room per cycle         = 102,400 - 30,000 = 72,400 tokens
steps per cycle        = 72,400 / 6,000 = about 12
compactions, 150 steps = 150 / 12 = about 12
```

Now assume, purely for illustration, that each free-text summary keeps a particular detail with probability 0.97 and that passes are independent.

```text
survival after 12 passes = 0.97 ^ 12 = 0.69
```

A detail that looks safe in one pass is lost in roughly three runs out of ten by the end. Real summarisers do not fail independently, so the number means nothing precise. The shape is the point: anything that must survive should not be exposed to repeated rewriting at all.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Free-text summary | Flexible, captures nuance | Drift, silent omission, hard to test |
| Structured record | Stable fields, diffable, testable | Schema work, nuance that does not fit |
| Early compaction | Spare room for large results | More passes and more loss |
| Late compaction | Fewer passes | Crowded window and risk of overflow mid-action |
| Fresh session per phase | Clean context, clear handoff | Repeated orientation reads |
| One long session | No handoff code | Fails hard when the window or process ends |

Use a structured record as soon as a task has side effects or can outlive one session. Add free-text notes on top for reasoning that has no field.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Rejected approach tried again | Reason or rejection not recorded | Record before and after compaction | Dedicated `rejected` list, append only |
| Claims success without evidence | Summary turned intent into fact | Whether `done` entries cite a run id | Only the harness writes `done` |
| Same effect performed twice | Crash between action and record | Effect log against target system | Record intent first, use idempotency keys |
| Goal slowly changes | Summary paraphrased the goal | Compare goal text across resets | Pin the original, never regenerate it |
| Resume edits the wrong version | Repository moved while paused | Stored revision against current | Verify and rebase before editing |
| Summary contains odd instructions | Hostile tool output was summarised | Source spans behind the summary | Summarise untrusted content separately and label it, without relying on the label for safety |

## Build it yourself

Take a multi-step task in a small repository and force compaction at a very low threshold so that it happens often.

1. Compact with a free-text summary only.
2. Add the structured record with harness-written facts.
3. Inject failures: kill the process right after a side effect and before the record is saved, change a file in the repository between sessions and reject one approach early in the run.
4. Resume and watch what the agent does first.

Measure whether acceptance criteria are still quoted exactly, how often a rejected approach returns, how many effects are duplicated and whether the drift is noticed before the first edit.

## Check your understanding

1. **What is the test for good compaction?** A new worker with only the durable artefacts can continue without repeating or undoing work.
2. **Why should the harness write facts about tool results?** It observed them directly, and code cannot paraphrase a failure into a success.
3. **Why rebuild summaries from original events?** Summarising a summary compounds earlier omissions and errors.
4. **Where should compaction never cut?** Between a tool call and its result, or between a side effect and its record.
5. **What must happen before acting on a resumed record?** Reconciliation with the live environment, including the state of past effects.
6. **What does a structured record not solve?** It cannot capture a consideration nobody wrote down, and it can be confidently out of date.

## Related topics

- [Working-memory limits, context budgeting and compaction](../04-08-working-memory-compaction/README.md)
- [Long-running tasks: checkpoints, resume and durable state](../03-05-checkpoints-durable-state/README.md)
- [Context assembly: selecting and ordering information for each step](../05-01-context-assembly/README.md)
- [Agent state machines, execution graphs and transition control](../05-05-agent-state-machines/README.md)
- [Coding-agent workflows: inspect, plan, edit, execute and verify](../05-09-coding-agent-workflows/README.md)

## Further reading

- Packer et al., "MemGPT: Towards LLMs as Operating Systems", 2023.
