# Working-memory limits, context budgeting and compaction

> Study notes · Applied AI & Agent Engineering · Chapter 4: Multi-Agent Systems & Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Forty steps into a migration the context window is nearly full. The runtime drops the oldest messages, which held the one instruction not to change the public interface, and the next edit changes it. The window is a hard limit on what the model can consider at once, so something has to decide what leaves it and what must never leave.

## Mental model

Think of the context as a fixed-size working set that is rebuilt for every call. Some regions are pinned, some are evictable and one is reserved for the answer. Compaction is eviction with a duty of care: what leaves should be recoverable or no longer needed.

Three invariants:

1. **The goal, constraints and record of side effects survive every compaction.**
2. **A rewritten history is still a valid request.** Tool calls and results stay paired.
3. **Anything removed is either stored elsewhere with a reference or knowingly discarded.**

## How it works

### Budget the window

```text
| instructions + tool schemas | pinned: goal, constraints, plan | memory and documents |
| older history (evictable first) | recent turns (kept verbatim) | output reserve + margin |
```

Give each region a ceiling. Before each call, count tokens with the provider's tokenizer or token-counting endpoint where one exists, and keep a margin where you can only estimate. Tokenisation and initial allocation are covered in [Context windows, tokenisation and context-budget allocation](../01-06-context-windows-tokenisation/README.md). The subject here is what happens as a run keeps adding to it.

### Compact with two thresholds

Start when usage passes a high-water mark and reduce to a clearly lower target. A single threshold causes a compaction on almost every step once it is reached.

Reclaim in order of increasing loss:

1. **Drop superseded content.** An earlier read of a file that has since been re-read is stale as well as large.
2. **Clear old tool results.** Keep the call and replace the body with a stub and a reference.
3. **Move working notes out.** Plans and findings go to a file or store the agent can read back.
4. **Summarise older turns.** This costs a model call and loses detail.
5. **Start a fresh context** from a hand-over document when the history itself is the problem.

```python
def compact(history, store, keep_recent=5):
    boundary = len(history.turns) - keep_recent
    for turn in history.turns[:max(boundary, 0)]:
        for result in turn.tool_results:
            if result.tokens > 200 and not result.cleared:
                ref = store.put(result.body)
                result.body = f"[result removed, {result.tokens} tokens, ref {ref}]"
                result.cleared = True
    return history
```

The turns remain, so pairing holds and the model still sees that it ran the search. It can fetch the body again if it matters.

```mermaid
flowchart TB
    M["Count tokens before call"] --> H{"Above high-water<br/>mark?"}
    H -->|"no"| C["Call model"]
    H -->|"yes"| T["Clear stale and old<br/>tool results"]
    T --> B{"Below target?"}
    B -->|"yes"| V{"Request valid and pinned<br/>content present?"}
    B -->|"no"| S["Summarise older turns<br/>from the original log"]
    S --> V
    V -->|"yes"| C
    V -->|"no"| F["Stop and report,<br/>never send a broken request"]
    T -.->|"full bodies"| A["Artefact store"]
    A -.->|"fetch by ref"| C
```

### Stop oversized results at the door

Compaction works on history, so it cannot save a single new result that is larger than the free space. Cap every tool's output where it is produced, page or filter at the source, and store the full body by reference. A cap set as a share of history capacity keeps one careless query from forcing an immediate, lossy compaction of everything that came before it.

### What a summary must keep

Ask for a fixed structure instead of "summarise the conversation":

```text
goal and acceptance criteria    (copied verbatim, not paraphrased)
constraints and user corrections
done, with evidence references
tried and rejected, with reasons
current state: files, identifiers, branch, open errors
next step
```

"Tried and rejected" is the section most often lost, and without it the agent repeats dead ends. Copy identifiers, numbers and error messages exactly. Build each summary from the stored log where possible, because summarising a summary compounds drift. Continuity across many such boundaries is the subject of [Context compaction, summarisation and long-horizon continuity](../05-03-long-horizon-continuity/README.md).

### Side effects on caching and protocol

Prefix caches reuse work only up to the first changed token. Editing early history therefore forces the rest to be processed again, so compact occasionally in large steps instead of trimming a little on every call. The mechanism is explained in [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md). Some providers also require certain blocks, such as reasoning content tied to a tool call, to be returned unchanged, so check the rules before rewriting turns.

## Worked example

### One compaction cycle

[SIMULATED] Assume a 200,000-token window, a 16,000 output reserve, a 4,000 margin, 10,000 of instructions and tools, 3,000 pinned and 5,000 of memory. Each step adds 500 tokens of model text and 5,500 of tool result.

```text
history capacity = 200,000 - 16,000 - 4,000 - 10,000 - 3,000 - 5,000 = 162,000
high water (80%) = 129,600, crossed at step 22 (132,000)

clear results older than 5 steps, leaving a 100-token stub each:
  17 old steps x 600  =  10,200
  5 recent x 6,000    =  30,000
  total               =  40,200

steps until the next compaction = (129,600 - 40,200) / 6,000 = 14 full steps
```

No summarisation was needed. Tool results were most of the history, which is common for agents that read files and query systems, but measure your own mix.

## Trade-offs

| Technique | You gain | You pay |
|---|---|---|
| Truncate oldest | Trivial | Loses the goal unless pinned |
| Clear tool results | Large savings, exact and reversible | A fetch if needed again |
| Summarise | Compresses reasoning and decisions | A model call, possible errors |
| External notes | Survives any compaction | The agent must maintain them well |
| Subagent for bulky work | Bulk never enters the context | Hand-off loss |
| Larger window | Less compaction | Higher cost per call, and attention to the middle can degrade |

Prefer reversible techniques first, and summarise only what clearing cannot fix.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Constraint violated late in a run | It was evicted or paraphrased | The request after compaction | Pin constraints verbatim |
| Request rejected after trimming | Call and result separated | Pairing in the rewritten history | Evict whole exchanges |
| Agent repeats earlier work | Summary omitted what was done or rejected | Summary against the log | Structured summary template |
| Compaction on every step | Target too close to the threshold | Size before and after | Lower the target |
| Cost jumps after compaction | Prefix cache invalidated | Cached token counts per call | Compact less often |
| Confident wrong detail | Summary invented or altered a value | Exact values against originals | Copy identifiers, verify before writes |

## Build it yourself

Drive a fake agent for 60 steps with large random tool results and one constraint given at the first turn.

1. Implement truncation, result clearing and summarisation.
2. Inject a failure with one result bigger than the history capacity.
3. After each compaction, assert that pinned text is present and pairs are intact.
4. Replace the fake with a real model and ask questions whose answers were evicted. Measure how often it fetches, guesses or says it does not know.

## Check your understanding

1. **Why reserve space for output?** The window holds input and output together in many APIs, so a full input leaves nothing for the answer.
2. **Why use a low target and not just the threshold?** To avoid compacting again on the next step.
3. **What is the least lossy way to shrink history?** Removing stale content and clearing tool bodies that can be fetched again.
4. **What belongs in a compaction summary that people forget?** Approaches that were tried and rejected.
5. **Why does compaction affect cost beyond its own call?** It changes the prefix, so cached work after the change is lost.
6. **Does a larger window remove the problem?** It delays it, while each call gets more expensive and irrelevant content still competes for attention.

## Related topics

- [Context windows, tokenisation and context-budget allocation](../01-06-context-windows-tokenisation/README.md)
- [Context assembly: selecting and ordering information for each step](../05-01-context-assembly/README.md)
- [Context compaction, summarisation and long-horizon continuity](../05-03-long-horizon-continuity/README.md)
- [Memory architecture: short-term, long-term and episodic memory](../04-06-memory-architecture/README.md)
- [Prefix caching and shared-context reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md)

## Further reading

- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", Transactions of the Association for Computational Linguistics, 2024.
- Packer et al., "MemGPT: Towards LLMs as Operating Systems", arXiv, 2023.
