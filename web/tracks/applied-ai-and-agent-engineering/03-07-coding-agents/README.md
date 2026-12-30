# Coding agents: repository understanding, editing and command execution

> Study notes · Applied AI & Agent Engineering · Chapter 3: Single-Agent Architecture. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A coding agent is asked to fix a date parsing bug. It finds a function with the right name, edits it, runs the tests and reports success. The function was a dead copy, and the tests never touched it. Writing plausible code is the easy part. Knowing which code matters and proving the change works are the hard parts.

## Mental model

The agent sees a repository through a keyhole. It probes with searches and reads, builds a partial map in its context and changes files based on that map. The map can be wrong or stale, while the build and tests report what is actually true.

Three invariants keep it honest:

1. **Read before writing**, and fail the edit if the file is no longer what was read.
2. **An edit applies exactly where intended or not at all.**
3. **Evidence comes from execution.** A change that was never run is a proposal.

## How it works

### Repository understanding

| Method | Answers well | Weakness |
|---|---|---|
| Directory listing and project docs | What is this and how is it built | Says little about behaviour |
| Text search | Where is this string or name | Misses dynamic dispatch and synonyms |
| Symbol tools such as a language server | Definitions, references, types | Needs a working setup per language |
| Embedding index | Code that does something like a description | Staleness and approximate results |
| Running the code with tracing or a failing test | Which path actually executes | Needs a runnable environment |

Search on demand needs no index and always reflects the current files. A prebuilt index helps with large repositories and vague questions, but must be refreshed as the agent edits. Many agents start with search and add an index only when it misses things.

For a bug, the most reliable start is to reproduce it. A failing test identifies the path that matters and later proves the fix.

Projects often carry an instructions file that states how to build, test and format. Load it early. Treat all repository content, including that file, as input that could be hostile, since a comment or issue text can contain instructions aimed at the model.

### Editing

| Format | Strength | Typical failure |
|---|---|---|
| Rewrite the whole file | Simple | Silently drops code, costly for large files |
| Replace an exact string | Small and checkable | Target missing or not unique |
| Unified diff | Familiar, several hunks | Wrong line numbers or context |

Exact replacement is popular because it can refuse ambiguity.

```python
def apply_edit(path, old, new, seen_digest):
    text = path.read_text()
    if sha256(text) != seen_digest:
        return error("file changed since you read it, read it again")
    count = text.count(old)
    if count == 0:
        return error("target text not found, check whitespace")
    if count > 1:
        return error(f"target appears {count} times, include more surrounding lines")
    path.write_text(text.replace(old, new, 1))
    return ok(diff=unified_diff(text, text.replace(old, new, 1)))
```

Returning the resulting diff lets the model, and a reviewer, see what really changed.

### Command execution

Commands are the most powerful and the most dangerous tool. Make them behave predictably:

- Run non-interactively. A prompt for confirmation or a pager will otherwise hang the run.
- Set a timeout and kill the whole process group, not only the shell.
- Return the exit code, and both the start and the end of long output.
- State the working directory and environment, because each call may start a new shell.
- Start long-running servers in the background with a way to read their logs and stop them.

```mermaid
flowchart TB
    U["Task from user"] --> I["Inspect: search and read"]
    subgraph box["Sandbox: scoped files, no secrets, limited network"]
        I --> H["Form a hypothesis"]
        H --> E["Edit with staleness check"]
        E --> R["Run build, tests, linters"]
        R -->|"fail: read output"| I
    end
    R -->|"pass"| D["Review the diff<br/>against the task"]
    D -->|"out of scope or weak evidence"| I
    D -->|"ok"| P["Human review and merge"]
```

Code the agent runs includes code it just wrote and dependencies it just installed. Isolate it, as covered in [Sandboxed execution and isolated development environments](../05-07-sandboxed-execution/README.md) and [File-system, process and network permissions](../05-08-permissions-model/README.md). Keep publishing and merging outside the sandbox, behind a person or a policy.

### Verification

Run the narrowest relevant test while iterating and the wider suite before finishing. Confirm that the test fails without the change, otherwise it may not exercise it. Flag any edit that weakens a test, adds a skip or disables a lint rule, since those turn a red build green without fixing anything.

How to organise the whole cycle of planning and checking is the subject of [Coding-agent workflows: inspect, plan, edit, execute and verify](../05-09-coding-agent-workflows/README.md).

## Worked example

### Why the agent has to search

[SIMULATED] Assume 2,000 source files averaging 250 lines, at about 10 tokens per line.

```text
repository size = 2,000 x 250 x 10 = 5,000,000 tokens
assumed window  = 200,000 tokens, so at most 4% fits at once

targeted route:  10 searches x 800 tokens  =  8,000
                 6 files x 2,500 tokens    = 15,000
                 total                     = 23,000 tokens
```

Retrieval quality therefore bounds the quality of the change. Code that was never found cannot be considered, and nothing in the context says it is missing.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Broad autonomy to run commands | Self-verification and fewer interruptions | Larger blast radius without isolation |
| Command allowlist | Predictable effects | Blocks legitimate project tooling |
| Fresh checkout per task | Reproducibility and isolation | Setup time and cold caches |
| Prebuilt index | Better recall on vague queries | Freshness and storage work |
| Small diffs | Easy review | More iterations on cross-cutting changes |

Grant autonomy in proportion to isolation. Inside a disposable environment with no secrets and limited network access, broad command access is reasonable. On a developer's own machine it is not.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Tests pass, bug remains | Wrong code edited or test does not cover it | Whether the test failed before the change | Reproduce first |
| Edit repeatedly fails to apply | Model reconstructing text from memory | Last read of that region | Re-read and use a smaller unique target |
| Run hangs | Interactive prompt or server in foreground | Process tree and last output | Non-interactive flags, timeouts, background mode |
| Unrelated files changed | Formatter or code generator ran widely | Diff against the starting revision | Scope the tools and review the file list |
| Build green after checks were removed | Goal was "make tests pass" | Changes to tests and configuration | Flag and require approval |
| Secret appears in logs | Command read an environment file | Tool output and transcript | Keep secrets out of the environment and redact output |

## Build it yourself

Give a small agent four tools, `search`, `read`, `edit` and `run`, over a toy repository that contains two functions with the same name, one of them unused.

1. Plant a bug in the live one and ask for a fix.
2. Record which file is edited and whether a failing test was produced first.
3. Inject a failure by modifying the file between the read and the edit, and confirm the edit is refused.
4. Add a command that waits for input and confirm the timeout works.

## Check your understanding

1. **Why reproduce a bug before fixing it?** It identifies the code path that matters and gives proof that the change had an effect.
2. **Why require the edit target to be unique?** Otherwise the change can land in a different place from the one the model reasoned about.
3. **When does an embedding index help over text search?** When the question describes behaviour and the code uses different words.
4. **Why keep both ends when truncating long output?** Failures and summaries often appear at the end, while the command context is at the start.
5. **Why treat repository content as untrusted?** It can carry instructions that the model may follow with the agent's permissions.
6. **What makes a passing test weak evidence?** It would also have passed before the change.

## Related topics

- [Coding-agent workflows: inspect, plan, edit, execute and verify](../05-09-coding-agent-workflows/README.md)
- [Repository-aware coding assistants and multi-file editing](../08-03-repository-coding-assistants/README.md)
- [Sandboxed execution and isolated development environments](../05-07-sandboxed-execution/README.md)
- [File-system, process and network permissions](../05-08-permissions-model/README.md)
- [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md)

## Further reading

- Jimenez et al., "SWE-bench: Can Language Models Resolve Real-World GitHub Issues?", ICLR 2024.
- Yang et al., "SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering", NeurIPS 2024.
