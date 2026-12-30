# Context assembly: selecting and ordering information for each step

> Study notes · Applied AI & Agent Engineering · Chapter 5: Context Engineering & Agent Harnesses. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent that respects a user's constraint at step two and breaks it at step nine has often not reasoned worse. The constraint fell out of the request, or it sits under thousands of tokens of tool output. The model sees only what the harness sends on this call, so the code that builds that call sets a ceiling on everything the model can get right.

## Mental model

Treat the context as a view compiled from durable state, not as a transcript that grows until it breaks. The stores hold the truth: task record, plan, message history, files, memory and tool results. Assembly is a function that selects, transforms, orders and budgets from those stores for one model call.

Three invariants keep the view trustworthy:

1. **Anything the next decision depends on is either in the view or reachable through a tool.** If it is neither, the model will guess.
2. **Every item carries provenance and a trust level.** The assembler knows whether a span came from the operator, the user or a web page.
3. **Assembly is reproducible.** Given the same state and the same assembler version, you get the same request. Without this you cannot replay a bad step. A model-written summary is therefore generated once and stored, not regenerated during assembly.

## How it works

### The layers of a request

| Layer | Changes | Trust | Rule |
|---|---|---|---|
| System instructions | Per release | Operator | Always included |
| Tool definitions | Per release or per phase | Operator or tool provider | Include what this phase can call |
| Pinned state: goal, constraints, plan, open items | Rarely within a task | Derived from user and harness | Always included, never summarised away |
| Retrieved documents and memories | Every step | Mixed, often untrusted | Scored and budgeted |
| Conversation and tool history | Every step | Mixed | Recent verbatim, older compacted |
| Latest observation | Every step | Tool dependent | Included, truncated if large |

Pinned state is an easy layer to forget. A constraint such as "do not change the public API" should live in a structured task record that the assembler renders on every call, not only in the fourth user message of a long history.

### From candidates to a request

```mermaid
flowchart LR
    subgraph stores["Durable state"]
        T["Task record<br/>(goal, constraints, plan)"]
        H["History and tool results"]
        M["Memory and documents"]
    end
    subgraph asm["Assembler (versioned)"]
        F["Filter: access control,<br/>superseded items"]
        X["Transform: truncate,<br/>extract, summarise"]
        S["Score and budget"]
        O["Order"]
    end
    R["Model request"]
    L["Assembly manifest<br/>(in trace)"]
    T --> F
    H --> F
    M -->|"untrusted content"| F
    F --> X
    X --> S
    S --> O
    O --> R
    S -->|"included and dropped"| L
    S -->|"pinned items exceed budget"| E["Fail the step loudly"]
```

Filtering runs first and is absolute. An item the current user may not read, or one that a newer version replaces, never reaches scoring. If a file was read at step 3 and edited at step 6, the step 3 content is now a trap, because the model may quote it back into an edit.

Selection is a budgeted choice. Pinned items go in first. If they alone exceed the budget, fail the step, since silently dropping a constraint is worse than an error. The rest compete on a score, often some blend of relevance to the current goal, recency and explicit references. Retrieval scoring is covered in [memory retrieval policies](../05-02-memory-retrieval-policies/README.md).

One structural rule overrides the score. A tool result and the call that produced it travel together, because chat APIs commonly reject either one without the other, and where they do not, a call with no result reads to the model as unfinished work.

### Transforming large items

A 2,000-line log rarely needs to appear whole. Useful transforms, from least to most lossy:

- **Field extraction.** Return the three columns the task needs from a wide record.
- **Head and tail truncation with a handle.** Keep the start and end, state how much was removed and give an identifier the model can pass to a `read_range` tool.
- **Summarisation.** Cheap on tokens, but it can drop the one line that mattered and can carry injected instructions forward as if they were facts.

Never truncate silently. A model that sees half a test report with no marker can easily conclude that the unseen tests passed.

### Ordering

Two pressures shape order. Position affects how well models use information, and material in the middle of a long input is often used less reliably than material near the start or end. Separately, many serving engines and hosted APIs can reuse work for an identical leading span, so anything volatile placed early destroys that reuse for everything after it. The mechanics belong to [prefix caching](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md).

A workable default:

```text
[ system instructions ]        stable across tasks
[ tool definitions ]           stable within a release or phase
[ task record: goal, rules ]   stable within a task
[ older history, compacted ]   append mostly
[ recent turns and results ]   append mostly
[ retrieved material ]         volatile
[ current step instruction ]   volatile, restates the next decision
```

A timestamp with seconds in the system prompt is a classic way to lose prefix reuse on every call. Put it near the end.

Delimit untrusted spans and label their source. This helps the model treat them as data, but it is a hint and not a security boundary. Enforcement belongs outside the model, as described in [prompt injection](../06-05-prompt-injection/README.md).

### The assembler as code

```python
def assemble(items, budget):
    # A group is a tool call plus its result, or a single free item.
    # Large items arrive already transformed, so tokens is the size sent.
    pinned, rest, dropped = [], [], []
    for group in group_items(items):
        if not all(i.visible and not i.superseded for i in group):
            dropped.extend((i.id, "filtered") for i in group)
        elif any(i.pinned for i in group):
            pinned.extend(group)
        else:
            rest.append(group)

    used = sum(i.tokens for i in pinned)
    if used > budget:
        raise ContextBudgetError("pinned items exceed budget")

    chosen = list(pinned)
    for group in sorted(rest, key=score, reverse=True):
        cost = sum(i.tokens for i in group)
        if used + cost <= budget:
            chosen.extend(group)
            used += cost
        else:
            dropped.extend((i.id, "budget") for i in group)

    chosen.sort(key=lambda i: (i.layer, i.sequence))
    return render(chosen), Manifest(chosen, dropped, used, ASSEMBLER_VERSION)
```

The manifest is the part that pays off in production. When a run goes wrong, the first question is whether the model had the information. A stored list of included and dropped item ids answers it without guesswork.

## Worked example

[SIMULATED] Assume a 128,000 token window, 8,000 tokens reserved for output, 6,000 for tool definitions, 2,000 for system instructions and 1,500 for the task record.

```text
available for history, retrieval and observations
  = 128,000 - 8,000 - 6,000 - 2,000 - 1,500 = 110,500 tokens

one unfiltered build log = 90,000 tokens
left for everything else = 20,500 tokens

same log as head 1,000 + tail 3,000 + handle 100 = 4,100 tokens
left for everything else = 106,400 tokens
```

[SIMULATED] Now ignore truncation and look at growth. Assume a 10,000 token fixed prefix and 4,000 new history tokens per step, never compacted, over 20 steps.

```text
input tokens at step k (k from 0) = 10,000 + 4,000 x k
total over 20 steps = 20 x 10,000 + 4,000 x (0 + 1 + ... + 19)
                    = 200,000 + 4,000 x 190
                    = 960,000 input tokens
```

The last request is only 86,000 tokens, yet the run consumed more than eleven times that, because history is resent on every step. Prefix caching can reduce the cost of the repeated span. It does not give back any room in the window.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Send the whole transcript | Simple code, nothing lost until the limit | Quadratic token growth, stale content, hard cliff |
| Compile a view per step | Control, pinned constraints, smaller requests | An assembler to test and a new class of omission bugs |
| Preload likely material | Fewer tool round trips | Noise, cost and more untrusted text in view |
| Fetch on demand through tools | Small requests, clear provenance | Extra steps, and the model must know what to ask for |
| Strict stable-prefix ordering | Better cache reuse | Less freedom to move relevant items near the end |
| Aggressive truncation | Room for reasoning | Missed details unless the handle gets used |

Start with the full transcript for short tasks, because an assembler you do not need is just more surface for bugs. Move to a compiled view when runs routinely pass a few dozen steps, when tool outputs are large or when you must prove what the model saw.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Earlier constraint ignored late in a run | Constraint lived only in old history | Manifest for that step | Promote constraints to pinned state |
| Same tool call repeated | Result was dropped or summarised away | Dropped list for the earlier result | Keep a compact ledger of actions taken |
| Edit uses stale file content | Superseded reads still in view | Two versions of one path in the manifest | Supersede on write |
| Cache reuse collapses after a release | Volatile value moved into the prefix | Diff two consecutive requests byte by byte | Move it late, freeze tool order |
| API rejects the request | Call and result split by selection | Unpaired call ids | Select them as one group |
| Answer cites another tenant's record | Filtering done after scoring or not at all | Access check on each candidate | Enforce access control in the store query |

## Build it yourself

Build an assembler over a scripted 25-step task with a fake model that you can replace with a real one later.

1. Start with the full transcript and log input tokens per step.
2. Add the pinned task record, grouping, superseding and a manifest.
3. Inject a failure by returning one tool output fifty times larger than the others at step 8.
4. Inject a second one by editing a file that was read earlier, then ask a question about its contents.

Measure whether the pinned constraint appears in every request, how many tokens each step sends, whether any stale span survives and, with a real model, how often it uses the handle to read the removed middle.

## Check your understanding

1. **Why is a transcript a poor definition of context?** It keeps stale and irrelevant material, drops nothing until the hard limit and gives no place to pin facts that must survive.
2. **What should happen when pinned items exceed the budget?** The step should fail with a clear error, because continuing without a constraint produces a confident and wrong action.
3. **Why keep a tool call and its result together?** Many APIs require the pairing, and the model reads an orphaned call as work that never completed.
4. **How can ordering change cost without changing content?** A volatile span placed early prevents reuse of every token after it.
5. **Why is a summary a security concern?** An instruction hidden in a tool result can survive summarisation and reappear without its untrusted label.
6. **What does a manifest let you decide during an incident?** Whether the model lacked the information or had it and used it badly, which lead to different fixes.

## Related topics

- [Context windows, tokenisation and context-budget allocation](../01-06-context-windows-tokenisation/README.md)
- [Working-memory limits, context budgeting and compaction](../04-08-working-memory-compaction/README.md)
- [Memory retrieval policies and relevance-aware context selection](../05-02-memory-retrieval-policies/README.md)
- [Context compaction, summarisation and long-horizon continuity](../05-03-long-horizon-continuity/README.md)
- [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md)

## Further reading

- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", TACL 2024.
- Packer et al., "MemGPT: Towards LLMs as Operating Systems", 2023.
