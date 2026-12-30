# Context assembly: priority, ordering, provenance and cache-friendly layout

> Study notes · Applied AI & Agent Engineering · Chapter 6: Context, State and Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent that respects a user's constraint at step two and breaks it at step nine has often not reasoned worse. The constraint fell out of the request, or it sits under thousands of tokens of tool output. The model sees only what the harness sends on this call, so the code that builds that call sets a ceiling on everything the model can get right.

## Mental model

Treat the context as a view compiled from durable state, not as a transcript that grows until it breaks. The stores hold the truth: task record, plan, message history, files, memory and tool results. Assembly is a function that selects, transforms, orders and budgets from those stores for one model call.

Three invariants keep the view trustworthy:

1. **Anything the next decision depends on is either in the view or reachable through a tool.** If it is neither, the model will guess.
2. **Every item carries provenance and a trust level.** The assembler knows whether a span came from the operator, the user or a web page.
3. **Assembly is reproducible.** The same state and assembler version give the same request, without which you cannot replay a bad step. A model-written summary is therefore generated once and stored, not regenerated during assembly.

## How it works

### The layers of a request

| Layer | Changes | Trust | Rule |
|---|---|---|---|
| System instructions | Per release | Operator | Always included |
| Tool definitions | Per release or phase | Operator or tool provider | Include what this phase can call |
| Pinned state: goal, constraints, decisions, identifiers in use | Rarely within a task | Derived from user and harness | Always included, never summarised away |
| Retrieved documents and memories | Every step | Mixed, often untrusted | Scored and budgeted |
| Conversation and tool history | Every step | Mixed | Recent verbatim, older compacted |
| Latest observation | Every step | Tool dependent | Included, truncated if large |

Pinned state is an easy layer to forget. A constraint such as "do not change the public API" should live in a structured task record that the assembler renders on every call, not only in the fourth user message of a long history. The block needs a size limit and entries with an owner and a way to be removed, or it grows into a second unmanaged history.

### Budget before you select

The window is shared, so reserve space for the output and a safety margin before allocating anything else. [Tokenisation and output budgets](../01-02-tokens-and-output-budgets/README.md) covers how to count and what to reserve. What remains is the input budget.

Give every component a priority, a maximum and a rule for what happens when it does not fit. Trim documents by retrieval rank, history by whole turns and tool results by structure, never mid-record. A per-component maximum stops one noisy source from starving the rest.

Priority decides what is kept and position decides where it appears. The current question ranks as high as the system rules and normally goes near the end.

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

Pinned items go in first. If they alone exceed the budget, fail the step, since silently dropping a constraint is worse than an error. The rest compete on a score, often a blend of relevance to the current goal, recency and explicit references. Scoring for remembered items is covered in [the memory read path](../06-06-memory-read-path/README.md).

One structural rule overrides the score. A tool result and the call that produced it travel together, because chat APIs commonly reject either one without the other, and where they do not, a call with no result reads to the model as unfinished work.

### The assembler as code

```python
def assemble(items, budget):
    # budget already excludes the output reserve and safety margin.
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

The manifest pays off in production. A stored list of included and dropped item ids shows whether the model had the information.

### Transforming large items

A 2,000-line log rarely needs to appear whole. Useful transforms, from least to most lossy:

- **Field extraction.** Return the three columns the task needs from a wide record.
- **Head and tail truncation with a handle.** Keep the start and end, state how much was removed and give an identifier the model can pass to a `read_range` tool.
- **Summarisation.** Cheap on tokens, but it can drop the one line that mattered and can carry injected instructions forward as if they were facts.

Never truncate silently. A model that sees half a test report with no marker can easily conclude that the unseen tests passed. Deciding what to shrink as a run fills the window is the subject of [compaction](../06-02-context-compaction/README.md).

### Ordering

Two pressures shape order. Position affects how well models use information, and material in the middle of a long input is often used less reliably than material near the start or end. Separately, many serving engines and hosted APIs can reuse work for an identical leading span, so anything volatile placed early destroys that reuse for everything after it.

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

### Stable prefixes for provider prompt caches

A prompt cache reuses internal state for a token prefix when a later request begins with the same tokens. The model still generates from the same input, so a hit adds no risk of a stale answer, unlike [caching the responses themselves](../09-07-result-caching/README.md). The serving mechanics belong to [prefix caching](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md). What the application controls is how long the shared prefix stays identical.

Several ordinary choices break it without raising any error:

- A timestamp, request id or user name near the top of the system prompt.
- Tool lists or JSON built from unordered maps, so the serialised order changes between calls.
- Rewriting, re-summarising or trimming earlier turns. Everything after the first changed token is processed again.
- Adding or removing a tool mid-run, which is a real tension with [on-demand tool loading](../04-05-large-tool-catalogues/README.md).
- Placing retrieved material, which differs per step, ahead of the history.

Providers differ. Some cache automatically and some need explicit markers, writes and reads may be priced differently, entries expire (often after a period of inactivity) and short prefixes may not qualify. The provider's request format also decides whether tool schemas or system instructions come first, so treat the layout above as a typical one and check the documentation. Read the cached token counts in the usage response and alert when the cached share falls.

### Labelling and provenance

Render each non-operator span inside a delimiter that states what it is, where it came from and when it was read, for example a file path and revision or a document id and version. This lets the model weigh sources and cite them, and lets you trace an answer back to an item.

A label helps the model treat content as data, but it is a hint and not a security boundary. It does not stop hostile text in a retrieved page from steering the model. Enforcement belongs outside the model, as described in [prompt injection](../08-02-prompt-injection/README.md).

## Worked example

### Fitting one request

[SIMULATED] Assume a 128,000 token window, 8,000 tokens reserved for output and margin, 6,000 for tool definitions, 2,000 for system instructions and 1,500 for the task record.

```text
available for history, retrieval and observations
  = 128,000 - 8,000 - 6,000 - 2,000 - 1,500 = 110,500 tokens

one unfiltered build log = 90,000 tokens
left for everything else = 20,500 tokens

same log as head 1,000 + tail 3,000 + handle 100 = 4,100 tokens
left for everything else = 106,400 tokens
```

### What one volatile line costs

[SIMULATED] Assume a 6,000-token stable prefix, history that grows 800 tokens per step, 10 calls and 300 output tokens per call. Assume prices in units per 1,000 tokens: input 1.0, cache write 1.25, cache read 0.1, output 5.0. Each call reads what the previous call cached and writes the new part.

```text
input tokens      = 10 x 6,000 + 800 x (0 + 1 + ... + 9)  = 96,000
output cost       = 10 x 300 / 1,000 x 5.0                = 15.0

no caching        : 96.0 input + 15.0 output              = 111.0

incremental caching
  written         = 6,000 + 9 x 800 = 13,200 tokens x 1.25 = 16.5
  read            = 96,000 - 13,200 = 82,800 tokens x 0.1  =  8.3
  total           = 16.5 + 8.3 + 15.0                      = 39.8

per-call timestamp in the first line, cache markers left on
  everything is written, nothing is read: 96.0 x 1.25 = 120.0, total 135.0
```

The same feature cuts the bill by almost two thirds or raises it above the uncached figure. Note too that the largest request is 13,200 tokens while the run consumed 96,000 input tokens, because history is resent on every step. Caching reduces the price of the repeated span and gives back no room in the window.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Send the whole transcript | Simple code, nothing lost until the limit | Fast-growing token totals, stale content, hard cliff |
| Compile a view per step | Control, pinned constraints, smaller requests | An assembler to test and a new class of omission bugs |
| Preload likely material | Fewer tool round trips | Noise, cost and more untrusted text in view |
| Fetch on demand through tools | Small requests, clear provenance | Extra steps, and the model must know what to ask for |
| Strict stable-prefix ordering | Better cache reuse | Less freedom to move relevant items near the end |

Start with the full transcript for short tasks. Move to a compiled view when runs routinely pass a few dozen steps, when tool outputs are large or when you must prove what the model saw.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Earlier constraint ignored late in a run | Constraint lived only in old history | Manifest for that step | Promote constraints to pinned state |
| Same tool call repeated | Result was dropped or summarised away | Dropped list for the earlier result | Keep a compact ledger of actions taken |
| Edit uses stale file content | Superseded reads still in view | Two versions of one path in the manifest | Supersede on write |
| Model misses a fact that was included | Buried among weak passages | Position and number of passages | Send fewer, better passages |
| Cached token share collapses after a release | Volatile or reordered content early in the prompt | Diff two consecutive requests from the first byte | Stable serialisation, move volatile parts later |
| Answer cites another tenant's record | Filtering done after scoring or not at all | Access check on each candidate | Enforce access control in the store query |

## Build it yourself

Build an assembler over a scripted 25-step task with a fake model.

1. Add the pinned task record, grouping, superseding and a manifest.
2. Return one tool output fifty times larger than the others at step 8.
3. Edit a file that was read earlier, then ask about its contents.
4. Put a timestamp in the first line and compare the common prefix of consecutive requests.

Measure whether the pinned constraint appears in every request, tokens sent per step and whether any stale span survives.

## Check your understanding

1. **What should happen when pinned items exceed the budget?** The step should fail with a clear error, because continuing without a constraint produces a confident and wrong action.
2. **Why separate priority from position?** What must survive overflow is a different question from where it reads best.
3. **How can ordering change cost without changing content?** A volatile span placed early prevents prefix reuse of every token after it.
4. **What does a source label not do?** It does not enforce anything, so hostile content can still influence the model.
5. **What does a manifest let you decide during an incident?** Whether the model lacked the information or had it and used it badly, which lead to different fixes.

## Related topics

- [Tokenisation, context limits and output budgets as interface constraints](../01-02-tokens-and-output-budgets/README.md)
- [Compaction and summarisation without losing decisions or constraints](../06-02-context-compaction/README.md)
- [The memory read path: retrieval policy and relevance under a budget](../06-06-memory-read-path/README.md)
- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)
- [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md)

## Further reading

- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", TACL 2024.
- Packer et al., "MemGPT: Towards LLMs as Operating Systems", 2023.
- Anthropic documentation, "Prompt caching".
- OpenAI documentation, "Prompt caching".
