# Compaction and summarisation without losing decisions or constraints

> Study notes · Applied AI & Agent Engineering · Chapter 6: Context, State and Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Forty steps into a migration the context window is nearly full. The runtime drops the oldest messages, which held the one instruction not to change the public interface, and the next edit changes it. Or a summary keeps the conclusion of an experiment and loses the reason, so the agent retries an approach it had already rejected. The window is a hard limit, so something has to decide what leaves it and what must never leave.

## Mental model

Think of the history as a working set that keeps growing inside a fixed space. Some content is pinned, some is evictable and one region is reserved for the answer. Compaction is eviction with a duty of care: what leaves should be recoverable or no longer needed.

Three invariants:

1. **The goal, constraints and record of side effects survive every compaction.**
2. **A rewritten history is still a valid request.** Tool calls and results stay paired.
3. **Anything removed is either stored elsewhere with a reference or knowingly discarded.**

[Context assembly](../06-01-context-assembly/README.md) decides what goes into one request. This topic covers how the history inside one run is shrunk. Carrying a task across fresh contexts and sessions is [long-horizon continuity](../06-03-long-horizon-continuity/README.md).

## How it works

### When to compact

Before each call, count tokens with the provider's tokeniser or token-counting facility where one exists, and keep a margin where you can only estimate. Start compacting when usage passes a high-water mark and reduce to a clearly lower target. A single threshold causes a compaction on almost every step once it is reached.

Prefer a natural boundary near the mark: after a test run, at the end of a plan step or before switching subsystem. Never cut between a tool call and its result, or between a side effect and the record of it.

### Drop, externalise, then summarise

Reclaim space in order of increasing loss:

1. **Drop superseded content.** An earlier read of a file that has since been re-read is stale as well as large.
2. **Clear old tool results.** Keep the call and replace the body with a stub and a reference to a stored copy.
3. **Move working notes out.** Plans and findings go to a file or store the agent can read back.
4. **Summarise older turns.** This costs a model call and loses detail.
5. **Start a fresh context** from a handover record when the history itself is the problem.

The first two usually need no model at all.

```python
def clear_old_results(history, store, keep_recent=5):
    boundary = max(len(history.turns) - keep_recent, 0)
    for turn in history.turns[:boundary]:
        for result in turn.tool_results:
            if result.tokens > 200 and not result.cleared:
                ref = store.put(result.body)
                result.body = f"[result removed, {result.tokens} tokens, ref {ref}]"
                result.cleared = True
    return history
```

The turns remain, so pairing holds and the model still sees that it ran the search. It can fetch the body again if it matters. A stored copy is the value at the time of the call. If the agent needs the current state, it must run the call again.

### Stop oversized results at the door

Compaction works on history, so it cannot save a single new result that is larger than the free space. Cap every tool's output where it is produced, page or filter at the source and store the full body by reference. A cap set as a share of history capacity keeps one careless query from forcing an immediate, lossy compaction of everything that came before it. The envelope for this belongs to the [tool execution pipeline](../04-02-tool-execution-pipeline/README.md).

### What a summary must keep

Ask for a fixed structure instead of "summarise the conversation":

```text
goal and acceptance criteria    (copied verbatim, not paraphrased)
constraints and user corrections
done, with evidence references
tried and rejected, with reasons
side effects performed, with identifiers
current state: files, identifiers, branch, open errors
next step
```

"Tried and rejected" is easy to lose, and without it the agent repeats dead ends. Copy identifiers, numbers and error messages exactly.

Better still, do not ask the summariser for what code already knows. Goal text, constraints and the ledger of side effects can be rendered from the harness's own state and placed beside the summary. Code that appends to a ledger cannot paraphrase a failure into a success.

Summarising a summary compounds drift, because each pass treats the last one as ground truth. Keep the original events in a durable log and rebuild the summary from them where their size allows, or in chunks with the structured fields merged by code.

The summariser also reads untrusted tool output. An instruction hidden in a web page can survive into the summary and reappear without its source. Summarise such spans separately and label the result with its origin. The label helps a reader and does not stop the influence, so side effects still need [policy enforcement](../08-06-tool-security-policy/README.md).

### Checking that nothing important was lost

A summary that reads well proves nothing. Check it in layers, before it replaces anything.

| Check | How | What it does not catch |
|---|---|---|
| Structure | Required sections present, request valid, calls and results paired | Wrong content in a well formed section |
| Pinned text | Exact string comparison of goal and constraints | A constraint never promoted to pinned state |
| Ledger | Every side effect id in the log appears in the rebuilt context | Effects that were never logged, or a wrong outcome shown beside an id |
| Exact values | Every identifier and number in the summary occurs in the source events | A value that was left out, or a real value attached to the wrong thing |
| Probe questions | Ask questions with known answers against the compacted context | Anything you did not think to ask |
| Next-step replay | In offline tests, choose the next action from full and from compacted history, then compare | Damage that shows only many steps later |

The first four are cheap enough to run on every compaction. The last two cost model calls and belong in your [evaluation set](../02-02-evaluation-datasets/README.md), run whenever the summary prompt or model changes. Repeat them, since one sample per case can pass by chance.

When a runtime check fails, do not send the damaged context. Fall back to a less lossy step, or stop and report. Because the original log is kept, a failed compaction is recoverable.

```mermaid
flowchart TB
    M["Count tokens before call"] --> H{"Above high-water<br/>mark?"}
    H -->|"no"| C["Call model"]
    H -->|"yes"| T["Clear stale and old<br/>tool results"]
    T --> B{"Below target?"}
    B -->|"yes"| V{"Structure, pinned text,<br/>ledger and values pass?"}
    B -->|"no"| S["Summarise older turns<br/>from the original log"]
    S --> V
    V -->|"yes"| C
    V -->|"no"| F["Fall back to a less lossy step<br/>or stop and report"]
    T -.->|"full bodies"| A["Artefact store"]
    A -.->|"fetch by ref"| C
```

### Side effects on caching and protocol

Prefix caches reuse work only up to the first changed token. Editing early history therefore forces the rest to be processed again, so compact occasionally in large steps instead of trimming a little on every call. [Context assembly](../06-01-context-assembly/README.md) covers the layout. Some providers also require certain blocks, such as reasoning content tied to a tool call, to be returned unchanged, so check the rules before rewriting turns.

## Worked example

### One compaction cycle

[SIMULATED] Assume a 200,000 token window, a 16,000 output reserve, a 4,000 margin, 10,000 of instructions and tools, 3,000 pinned and 5,000 of memory. Each step adds 500 tokens of model text and 5,500 of tool result.

```text
history capacity = 200,000 - 16,000 - 4,000 - 10,000 - 3,000 - 5,000 = 162,000
high water (80%) = 129,600, crossed at step 22 (132,000)

clear results older than 5 steps, leaving a 100-token stub each:
  17 old steps x 600  =  10,200
  5 recent x 6,000    =  30,000
  total               =  40,200

steps until the next compaction = (129,600 - 40,200) / 6,000 = 14 full steps
```

No summarisation was needed, because tool results were most of the history. That is common for agents that read files and query systems, but measure your own mix.

### Why repeated rewriting is dangerous

[SIMULATED] Assume, purely for illustration, that each free-text summary keeps a particular detail with probability 0.97 and that passes are independent.

```text
survival after 12 passes = 0.97 ^ 12 = 0.69
```

A detail that looks safe in one pass is missing in roughly three runs out of ten by the end. Real summarisers do not fail independently, so the number means nothing precise. The shape is the point: anything that must survive should not be exposed to repeated rewriting at all.

## Trade-offs

| Technique | You gain | You pay |
|---|---|---|
| Truncate oldest | Trivial | Loses the goal unless pinned |
| Clear tool results | Large savings, exact and reversible | A fetch if needed again |
| Summarise | Compresses reasoning and decisions | A model call, possible errors |
| External notes | Survives any compaction | The agent must maintain them well |
| Subagent for bulky work | Bulk never enters the context | Loss at the handover |
| Larger window | Less compaction | Higher cost per call, and attention to the middle can degrade |

Prefer reversible techniques first, and summarise only what clearing cannot fix. An early trigger leaves room for large results at the price of more passes.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Constraint violated late in a run | It was evicted or paraphrased | The request after compaction | Pin constraints verbatim |
| Request rejected after trimming | Call and result separated | Pairing in the rewritten history | Evict whole exchanges |
| Rejected approach tried again | Summary omitted it or its reason | Summary against the log | A rejected list that is only appended to |
| Claims success without evidence | Summary turned intent into fact | Whether "done" cites a tool result | Let code write completion entries |
| Compaction on every step | Target too close to the threshold | Size before and after | Lower the target |
| Cost jumps after compaction | Prefix cache invalidated | Cached token counts per call | Compact less often |
| Confident wrong detail | Summary invented or altered a value | Exact values against originals | Copy identifiers, verify before writes |
| Summary contains odd instructions | Hostile tool output was summarised | Source spans behind the summary | Summarise untrusted content separately, keep enforcement outside the model |

## Build it yourself

Drive a fake agent for 60 steps with large random tool results and one constraint given at the first turn. Force a low threshold so that compaction happens often.

1. Implement truncation, result clearing and summarisation.
2. Add the structural, pinned text, ledger and exact value checks.
3. Inject a result bigger than the history capacity, and a summariser that drops the constraint or alters one identifier. Confirm which check catches each.
4. Replace the fake with a real model and ask questions whose answers were evicted. Record how often it fetches, guesses or says it does not know.

## Check your understanding

1. **Why use a low target and not just the threshold?** To avoid compacting again on the next step.
2. **What is the least lossy way to shrink history?** Removing stale content and clearing tool bodies that can be fetched again.
3. **What belongs in a compaction summary that people forget?** Approaches that were tried and rejected, with the reason.
4. **Why rebuild summaries from original events?** Summarising a summary compounds earlier omissions and errors.
5. **What can probe questions not tell you?** Whether something you did not ask about was lost.
6. **Why does compaction affect cost beyond its own call?** It changes the prefix, so cached work after the change is lost.

## Related topics

- [Context assembly: priority, ordering, provenance and cache-friendly layout](../06-01-context-assembly/README.md)
- [Long-horizon continuity: progress records, handoffs and fresh-context restarts](../06-03-long-horizon-continuity/README.md)
- [Execution state, working memory and durable memory as separate stores](../06-04-memory-architecture/README.md)
- [The tool execution pipeline: validation, deadlines and result envelopes](../04-02-tool-execution-pipeline/README.md)
- [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md)

## Further reading

- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", Transactions of the Association for Computational Linguistics, 2024.
- Packer et al., "MemGPT: Towards LLMs as Operating Systems", arXiv, 2023.
