# Repository-aware coding assistants and multi-file editing

> Study notes · Applied AI & Agent Engineering · Chapter 8: Real-World Agentic Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Renaming a function looks trivial until the assistant updates eleven of fourteen call sites, misses one that is looked up by string and writes over a file the developer changed while it was working. Multi-file editing needs a reliable view of what refers to what, a known snapshot to edit against and an independent check that the result still works.

## Mental model

The repository is too large to read, so the assistant works through indexes and targeted reads. A set of edits behaves like a transaction: read a snapshot, compute changes, apply them only if the snapshot still holds, verify and then present. Compilers, tests and reference search are the source of truth, not the model's belief about the code.

The general loop is covered in [coding agents](../03-07-coding-agents/README.md) and [coding-agent workflows](../05-09-coding-agent-workflows/README.md). This page concentrates on repository understanding and consistency across files.

## How it works

### Building a map of the repository

| Signal | Answers | Weakness |
|---|---|---|
| Text search | Where a string appears | No meaning, misses uses under an import alias |
| Syntax parsing (for example Tree-sitter) | Definitions, structure, sensible chunks | No type or name resolution |
| Language server | Definitions, references, diagnostics | Needs per-language setup and dependencies that resolve |
| Embedding index | Code about a concept | Approximate and can be stale |
| Import and dependency graph | What a change can affect | Misses dynamic loading and runtime wiring |
| Version history | What tends to change together | Reflects the past |
| Repository instruction files | Build commands and conventions | Outdated, or hostile in code you do not control |

The index must follow the working tree, not the last commit. Key entries by content hash and re-index changed files, or the assistant will reason about code that no longer exists.

### Assembling context for a task

Find seeds (names in the request, a failing test, a stack trace), then expand along the graph to definitions, callers, tests and types. Rank by distance and relevance and fit the result to a [context budget](../05-01-context-assembly/README.md). Read small files whole. For large ones, read signatures and the relevant ranges, and fetch more on demand.

### Edit formats

Whole-file rewrites are robust for small files and dangerous for large ones, where the model may silently drop a function. Search-and-replace blocks are cheap and local. Unified diffs are standard, but models can get line counts wrong. Refactoring operations from a language server are the safest choice where they exist, because they follow real references. Whatever the format, an edit that does not match exactly one location should fail loudly.

### Applying edits as a unit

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

Writing several files is not atomic on a normal file system. Do the work in an isolated checkout such as a Git worktree, inside a [sandbox](../05-07-sandboxed-execution/README.md). A new worktree starts from a commit, so first copy in the developer's uncommitted and untracked source files. Then deliver one diff and re-check the hashes before it touches the developer's tree.

```mermaid
flowchart TB
    T["Task"] --> S["Find seeds: search and symbol index"]
    S --> X["Expand: definitions, callers, tests"]
    X --> P["Plan edits, record file hashes"]
    P --> E["Apply in isolated worktree"]
    E --> V{"Build, type check,<br/>tests pass?"}
    V -->|"no, budget left"| R["Read errors and revise"]
    R --> E
    V -->|"no, budget spent"| F["Report what failed"]
    V -->|"yes"| C{"Reference search clean?"}
    C -->|"no"| X
    C -->|"yes"| H{"Developer files unchanged?"}
    H -->|"no"| M["Re-read and redo the edits"]
    M --> E
    H -->|"yes"| D["Show diff for review"]
```

### Keeping changes consistent

For an interface change, build the list of reference sites from the union of language server results and text search. Change the definition, then work through the list as an explicit checklist, then update tests, configuration and documentation. Finish by searching again and explaining every remaining hit.

Static tools miss reflection, string-keyed registries, serialised field names, raw queries and consumers in other repositories. The honest output names what could not be verified. For a published interface, add the new name and deprecate the old one instead of renaming in place.

### Verification ladder

Check in order of cost: parse, lint and format, type check, affected tests, then the full suite in continuous integration. Treat test changes as a separate item in the diff and flag removed assertions and newly skipped tests, because an agent under pressure to pass may weaken the check instead of fixing the code. Command execution needs the [permission boundaries](../05-08-permissions-model/README.md) of any other untrusted program.

## Worked example

### Why targeted reads are unavoidable

[SIMULATED] Assume 2,000 source files averaging 2,500 tokens and a 200,000-token context window.

```text
whole repository      = 2,000 x 2,500          = 5,000,000 tokens (window holds 4%)
targeted approach     = 20 search hits x 150   =     3,000
                      + 8 files read x 3,000   =    24,000
                                                 ----------
                                                    27,000 tokens

output to change 8 files
  full rewrites       = 8 x 3,000              =    24,000 tokens
  search and replace  = 8 x 200                =     1,600 tokens
```

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Prebuilt index | Fast, broad lookup | Freshness and maintenance |
| Search on demand, no index | Always current | More steps and tokens |
| Language server integration | Accurate references | Setup per language and project |
| Whole-file output | Fewer apply failures | Output cost and accidental deletions |
| Ask before each edit | Developer control | Slow multi-file work |
| Work autonomously, review the diff | Throughput | Large diffs that are harder to review |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Developer's edits disappear | No snapshot check before writing | Hash at read against hash at write | Optimistic concurrency, separate worktree |
| Refactor is half done | One search method, or truncated results | Reference search after editing | Union of methods, paginate to the end |
| Change lands in the wrong place | Search block matched more than once | Match count | Require exactly one match |
| Calls an API that does not exist | No type check, guessed signature | Compiler output | Read the dependency source, type check |
| Tests pass, behaviour is wrong | Tests weakened or do not cover the change | Diff of test files | Flag test edits, check changed lines are exercised |
| Secrets appear in context | No path exclusions | Files read during the run | Deny list and redaction |
| Unreviewable diff | Scope crept beyond the request | Files touched against the plan | Limit scope and split changes |

## Build it yourself

Create a small project with one function that is also referenced by a string key.

1. Implement the hash-checked applier and a rename task.
2. Edit one of the files yourself while the assistant is planning.
3. Add a test that the assistant could make pass by deleting an assertion.

Measure missed references, detected conflicts and unflagged test changes.

## Check your understanding

1. **Why must the index follow the working tree?** Uncommitted changes are what the developer is actually asking about.
2. **Why require a unique match for an edit?** Guessing between matches puts correct code in the wrong place.
3. **How do you handle concurrent edits by the developer?** Compare content hashes at apply time and redo the work on the new content.
4. **Why are passing tests not proof?** Coverage may be missing and the tests themselves may have changed.
5. **Which references can static tools miss?** Reflection, string lookups, serialised names and other repositories.
6. **Why apply in an isolated checkout first?** Failed attempts never reach the developer's files.

## Related topics

- [Coding agents: repository understanding, editing and command execution](../03-07-coding-agents/README.md)
- [Coding-agent workflows: inspect, plan, edit, execute and verify](../05-09-coding-agent-workflows/README.md)
- [Sandboxed execution and isolated development environments](../05-07-sandboxed-execution/README.md)
- [File-system, process and network permissions](../05-08-permissions-model/README.md)
- [Automated code review and software engineering agents](../08-04-code-review-agents/README.md)

## Further reading

- Jimenez et al., "SWE-bench: Can Language Models Resolve Real-World GitHub Issues?", ICLR 2024.
- Yang et al., "SWE-agent: Agent-Computer Interfaces Enable Automated Software Engineering", NeurIPS 2024.
- Microsoft, Language Server Protocol specification.
