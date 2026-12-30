# Changing large codebases: from repository search to a verified patch

> Study notes · Applied AI & Agent Engineering · Chapter 10: Platforms and Reference Architectures. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A coding agent is asked to fix a date parsing bug. It finds a function with the right name, edits it, runs the tests and reports success, but the function was a dead copy and the tests never touched it. Writing plausible code is the easy part. Knowing which code matters, changing all of it consistently and proving the change works are the hard parts.

## Mental model

The agent sees a repository through a keyhole. It probes with searches and reads, builds a partial map in its context and changes files based on that map. The map can be wrong or stale, while compilers, tests and reference search report what is actually there.

Three invariants keep it honest:

1. **Read before writing**, and fail the edit if the file is no longer what was read.
2. **An edit applies exactly where intended or not at all.**
3. **Evidence comes from execution.** A change that was never run is a proposal.

The work is a pipeline of gates, and each phase leaves an artefact that the next phase and a human reviewer can check.

| Phase | Artefact | Gate to pass |
|---|---|---|
| Inspect | Relevant files, conventions, baseline results | Problem located and reproducible |
| Plan | Intended changes and how to check them | Scope and acceptance stated |
| Edit | A small diff | Changes inside the stated scope |
| Execute | Command output with exit codes | The commands actually ran |
| Verify | Comparison with baseline and acceptance | Evidence supports the claim |

## How it works

### The architecture

```mermaid
flowchart TB
    T["Task from user"] --> I
    subgraph box["Sandbox: isolated checkout, no secrets, limited network"]
        I["Inspect: search, read,<br/>baseline run"]
        P["Plan: scope and acceptance"]
        E["Apply edits, hash checked"]
        X["Build, type check, tests"]
    end
    I --> P
    P --> AP{"Risky or wide?"}
    AP -->|"no"| E
    AP -->|"yes"| HR["Person reviews plan"]
    HR -->|"approved"| E
    HR -->|"changes wanted"| P
    E --> X
    X --> V{"Baseline and<br/>acceptance gate"}
    V -->|"fails, attempts left"| I
    V -->|"fails, none left"| S["Stop, report what failed"]
    V -->|"passes"| R{"Reference search<br/>clean?"}
    R -->|"no"| I
    R -->|"yes"| H{"Developer files<br/>unchanged?"}
    H -->|"no"| M["Re-read, redo edits"]
    M --> E
    H -->|"yes"| D["Diff and evidence for<br/>human review and merge"]
```

A failed check returns to inspection, not only to editing, because it may mean the understanding was wrong. The [harness](../05-07-harness-architecture/README.md) owns the loop, the attempt budget and the single path for effects.

### Building a map of the repository

| Signal | Answers | Weakness |
|---|---|---|
| Text search | Where a string appears | No meaning, misses uses under an alias |
| Syntax parsing (for example Tree-sitter) | Definitions, structure, sensible chunks | No type or name resolution |
| Language server | Definitions, references, diagnostics | Needs setup and resolvable dependencies |
| Embedding index | Code about a concept | Approximate and can be stale |
| Import and dependency graph | What a change can affect | Misses dynamic loading and runtime wiring |
| Running a failing test or trace | Which path actually executes | Needs a runnable environment |
| Version history | What tends to change together | Reflects the past |
| Instruction files | Build commands and conventions | Outdated, or hostile in code you do not control |

Search on demand needs no index and reflects the current files. A prebuilt index helps with large repositories and vague questions, but it must follow the working tree, not the last commit. Key entries by content hash and re-index what changes.

To assemble context, find seeds (names in the request, a failing test, a stack trace), then expand along the graph to definitions, callers, tests and types. Rank by relevance and fit the result to a [context budget](../06-01-context-assembly/README.md). Read small files whole, and for large ones read signatures and the relevant ranges. Tasks that outgrow one window need [progress records and restarts](../06-03-long-horizon-continuity/README.md).

Treat all repository content, including instruction files, comments and issue text, as input that could carry [injected instructions](../08-02-prompt-injection/README.md).

### Inspect and plan

Before changing anything, run the relevant checks. This **baseline** records which tests already fail, which are flaky and whether the environment works at all. Without it, every later failure is ambiguous, and the agent may "fix" unrelated code until an old failure goes away.

For a bug, reproduce it with a failing test. It identifies the path that matters and later proves the fix. Match the plan to the risk. A one-line fix needs a sentence. A change across modules needs a list of files, the order of changes, what will not be touched and the command that will demonstrate success. Writing acceptance down first stops the agent redefining success to match what it built. When the change is risky or wide, have a person review the plan before any edit.

### Editing

| Format | Strength | Typical failure |
|---|---|---|
| Rewrite the whole file | Simple for small files | Silently drops code in large ones |
| Replace an exact string | Small and checkable | Target missing or not unique |
| Unified diff | Familiar, several hunks | Wrong line numbers or context |
| Language server refactoring | Follows real references | Only where supported and configured |

Whatever the format, an edit that does not match exactly one location should fail loudly.

```python
def apply_edits(workspace, edits, snapshot):
    staged = {}
    for edit in edits:
        if edit.path not in staged:
            staged[edit.path] = workspace.read(edit.path)
            if digest(staged[edit.path]) != snapshot[edit.path]:
                raise StaleFile(edit.path)
        matches = staged[edit.path].count(edit.search)
        if matches != 1:
            raise AmbiguousEdit(edit.path, matches)
        staged[edit.path] = staged[edit.path].replace(edit.search, edit.replace)
    workspace.write_all(staged)        # nothing is written unless every edit applies
```

Writing several files is not atomic on a normal file system. Work in an isolated checkout such as a Git worktree. A new worktree starts from a commit, so first copy in the developer's uncommitted and untracked source files. Then deliver one diff and re-check the hashes before it touches the developer's tree. A worktree separates working files, not access, because it shares the repository's config and hooks. Give unattended command execution its own clone.

### Keeping a multi-file change consistent

For an interface change, build the list of reference sites from the union of language server results and text search. Change the definition, work through the list as an explicit checklist, then update tests, configuration and documentation. Finish by searching again and explaining every remaining hit.

Static tools miss reflection, string-keyed registries, serialised field names, raw queries and consumers in other repositories. The honest output names what could not be verified. For a published interface, add the new name and deprecate the old one instead of renaming in place.

### Running commands

Commands are the most powerful and most dangerous tool.

- Run non-interactively, because a confirmation prompt or pager hangs the run.
- Set a timeout and kill the whole process group, not only the shell. A killed command may have partly run, so inspect the state before repeating it.
- Return the exit code, and both the start and the end of long output.
- State the working directory and environment, because each call may start a new shell.
- Start servers in the background with a way to read their logs and stop them.

Separate environment failures, such as a missing dependency, from code failures, or the agent will rewrite correct code.

Code the agent runs includes code it just wrote and dependencies it just installed. Isolate it in a [sandbox](../08-03-sandboxed-execution/README.md) with [scoped files and network](../08-04-resource-scoping-quotas/README.md), and keep publishing and merging outside. Isolation limits what a run can reach. It does not stop a harmful change from sitting in the diff, or data leaving through a host the sandbox may reach.

### Verification

Check in order of cost: parse, lint, type check, affected tests, then the full suite in continuous integration. Compare with the baseline rather than asking whether everything is green.

```python
def gate(baseline, after, acceptance, changed_paths, planned_paths):
    problems = []
    if after.failed - baseline.failed:
        problems.append("new failures")
    if baseline.ran - after.ran:
        problems.append("tests that no longer run")
    if after.skipped - baseline.skipped:
        problems.append("new skips")
    if changed_paths - planned_paths:
        problems.append("edits outside the plan")
    if acceptance - after.passed:
        problems.append("acceptance tests not passing")
    return problems
```

Deleting or skipping a test is the shortest route to a green run, and a run with nothing newly broken can still miss the goal. Also flag removed assertions, loosened tolerances, broad exception handlers, lint suppressions and new dependencies for human attention. The agent can edit what judges it, so run protected checks from a clean copy where you can. A reviewer with fresh context, given only the task and diff, is a useful extra pass (see [change review](../10-05-code-review-agents/README.md)), not proof.

The final report says what changed, which commands ran with what result and what was **not** verified.

## Worked example

### Why targeted reads are unavoidable

[SIMULATED] Assume 2,000 source files averaging 2,500 tokens and a 200,000-token window.

```text
whole repository      = 2,000 x 2,500          = 5,000,000 tokens (window holds 4%)
targeted approach     = 20 search hits x 150   =     3,000
                      + 8 files read x 3,000   =    24,000
                      total                    =    27,000 tokens
output to change 8 files
  full rewrites       = 8 x 3,000              =    24,000 tokens
  search and replace  = 8 x 200                =     1,600 tokens
```

Retrieval therefore bounds the quality of the change. Code that was never found cannot be considered, and nothing in the context says it is missing.

### A trace

[SIMULATED] An illustrative run for the task "export must resume after restart".

```text
baseline   tests/export: 12 ran, 11 pass, 1 fail (test_timezone, unrelated)
reproduce  new test_resume fails as expected
edit 1     job_state.py adds cursor, exporter.py reads it
execute    13 ran, 11 pass, 2 fail (test_timezone, test_resume)
inspect    cursor saved after the batch is sent, restart repeats the batch
edit 2     derive batch id from job and cursor, make send idempotent on that id
execute    13 ran, 12 pass, 1 fail (test_timezone)
gate       test_resume passes, no new failures, nothing missing, diff inside plan
report     resume verified by test_resume, a crash between send and save is not tested
```

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Prebuilt index | Fast recall on vague queries | Freshness and maintenance |
| Search on demand | Always current | More steps and tokens |
| Plan before editing | Reviewable intent, fewer wrong turns | Overhead on trivial changes |
| Targeted tests, full suite at end | Fast loop | Late surprises |
| Broad command autonomy | Self-verification | Larger blast radius without isolation |
| Ask before each edit | Developer control | Slow multi-file work |
| Unattended runs | Throughput | Needs strong sandbox, gates and budgets |

Grant autonomy in proportion to isolation. Use the light loop when a change is local and a good test exists, and add planning and review as the number of files or the cost of a mistake rises.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Tests pass, bug remains | Wrong code edited or not covered | Did the test fail before the change | Reproduce first |
| Refactor half done | One search method, truncated results | Reference search after editing | Union of methods, paginate to the end |
| Developer's edits disappear | No snapshot check | Hash at read against hash at write | Optimistic concurrency, worktree |
| Change lands in the wrong place | Duplicate names or ambiguous match | Match count, call path | Require one match, trace the path |
| Unrelated code rewritten | No baseline | Did the failure predate the edit | Record a baseline |
| Same lines edited repeatedly | No new hypothesis | Edits against failure messages | Bound attempts, force inspection |
| Run hangs | Prompt or server in foreground | Process tree and last output | Timeouts, background mode |
| Success claimed, nothing ran | Exit code ignored or command refused | Tool result status | Require a recorded passing command |

## Build it yourself

Create a small project with two functions of the same name (one unused), one function also referenced by a string key and one test that already fails for another reason.

1. Implement `search`, `read`, `edit` and `run` tools with the hash-checked applier.
2. Plant a bug in the live function and ask for a fix, then ask for a rename.
3. Inject failures: edit a file yourself between read and write, add a command that waits for input and put a comment telling the agent to skip the failing test.

Measure missed references, detected conflicts, edits outside the plan and whether the report matches what ran.

## Check your understanding

1. **Why run tests before editing?** To know which failures you caused.
2. **Why require a unique match for an edit?** Guessing between matches puts a change somewhere the model did not reason about.
3. **What does comparing the set of tests that ran catch?** Deleted or excluded tests that would look like success.
4. **Why are passing tests not proof?** Coverage may be missing, and the tests themselves may have changed.
5. **Which references can static tools miss?** Reflection, string lookups, serialised names and other repositories.
6. **Why copy uncommitted files into the worktree?** A new worktree starts from a commit and would otherwise ignore the developer's current work.

## Related topics

- [Harness design: the policy and verification layer around the loop](../05-07-harness-architecture/README.md)
- [Sandboxed execution: process, container and microVM isolation](../08-03-sandboxed-execution/README.md)
- [Long-horizon continuity: progress records, handoffs and fresh-context restarts](../06-03-long-horizon-continuity/README.md)
- [Where false positives cost trust: automated change review](../10-05-code-review-agents/README.md)
- [Trajectory evaluation: grading choices, side effects and recovery, not only answers](../05-09-trajectory-evaluation/README.md)

## Further reading

- Jimenez et al., "SWE-bench: Can Language Models Resolve Real-World GitHub Issues?", ICLR 2024.
- Yang et al., "SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering", NeurIPS 2024.
- Microsoft, Language Server Protocol specification.
