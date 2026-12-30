# Context windows, tokenisation and context-budget allocation

> Study notes · Applied AI & Agent Engineering · Chapter 1: LLM Foundations & Prompt Engineering. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A request that works in testing fails in production when a user pastes a long log, or writes in a language that produces more tokens per sentence than English. The worse case raises no error: something trims the request and the model answers without the policy it was supposed to follow. The context window is a hard shared budget, and what gets left out should be a decision rather than an accident.

## Mental model

The window is a fixed-size buffer measured in tokens. Instructions, tool definitions, history, documents, the current input and the generated output all draw on it. Reserve space for what must exist first, then spend the remainder on what is most likely to change the answer.

Room in the window is not a reason to fill it. Every extra token costs money and time and can distract.

## How it works

### Tokens are not words or characters

Tokenisers split text into subword pieces from a fixed vocabulary, commonly using byte pair encoding (Sennrich et al.) or the methods in SentencePiece (Kudo and Richardson). Frequent English words may be one token. Identifiers, long numbers, whitespace-heavy data and many non-Latin scripts take more.

Practical consequences:

- Counts differ between models, so count with the tokeniser of the model you call or the provider's counting facility. Character ratios are fine for a rough plan and unsafe for enforcing a limit.
- Chat formats add tokens per message. Hugging Face tokenisers expose `apply_chat_template`, which renders the conversation the way the model will see it.
- Tool schemas, and in many APIs output schemas, are input tokens too.
- The model sees tokens, not letters, which is one reason character counting and exact string manipulation are better done in code.

### The arithmetic of the window

```text
input tokens + reserved output tokens + safety margin <= context window
```

Some providers cap output separately at a much smaller number than the window. In many APIs reasoning or thinking tokens count against the output allowance, so a small output limit can be consumed before the visible answer starts.

### Allocate by priority

Give every component a priority, a maximum and a rule for what happens when it does not fit.

```python
def assemble(items, window, output_reserve, margin, count):
    budget = window - output_reserve - margin
    required = [i for i in items if i.required]
    budget -= sum(count(i.text) for i in required)
    if budget < 0:
        raise ContextOverflow("required content does not fit")

    chosen = list(required)
    for item in sorted((i for i in items if not i.required), key=lambda i: i.priority):
        text = item.fit(min(budget, item.max_tokens))  # trim at a boundary or return ""
        if text:
            budget -= count(text)
            chosen.append(item.with_text(text))
        else:
            item.log_dropped()
    return sorted(chosen, key=lambda i: i.position)
```

Priority decides what is kept and position decides where it appears. Keep them separate: system rules are first in priority and first in order, while the current question is just as important and normally goes last. Trim documents by retrieval rank, history by whole turns and tool results by structure, never mid-record. Log every drop, because a missing document is otherwise indistinguishable from a model error.

### State that must survive

Some facts cannot be left to whatever happens to remain in history: the user's goal, decisions already made, constraints such as "never email the customer" and identifiers in use. Keep them as structured state in your application and render them as a small pinned block on every call. Compaction can then be aggressive about the transcript, because nothing essential exists only there. Check the block's size like any other component and give its entries an owner and a way to be removed, or it grows into a second unmanaged history.

```mermaid
flowchart TB
    subgraph sources["Candidate content"]
        S["System rules<br/>and tool schemas"]
        H["Conversation<br/>history"]
        D["Retrieved<br/>documents"]
        U["Current input"]
    end
    S --> A["Allocator"]
    H --> A
    D --> A
    U --> A
    A --> R{"Required content<br/>fits?"}
    R -->|"no"| F["Reject or ask user<br/>to narrow the input"]
    R -->|"yes"| O{"Optional content<br/>overflows?"}
    O -->|"history"| C["Compact old turns"]
    O -->|"documents"| K["Keep top ranked"]
    O -->|"no"| M["Model call"]
    C --> M
    K --> M
    M --> T{"Stop reason is<br/>output limit?"}
    T -->|"no"| Z["Check and use<br/>the answer"]
    T -->|"yes"| W["Continue or retry<br/>with a larger reserve"]
    W -.->|"allocate again"| A
```

### Long context has other costs

Latency and price grow with input tokens, and the serving side holds key and value tensors for every token in the sequence, as described in [KV cache lifecycle](../../ai-infrastructure-and-llm-systems/03-05-kv-cache-lifecycle/README.md). Quality can also fall: material in the middle of a long input may be used less reliably (Liu et al.) and irrelevant passages compete with relevant ones. A stable prefix helps reuse, so avoid putting timestamps or request ids at the top of the prompt.

## Worked example

[SIMULATED] Assume a 128,000 token window and these shares.

```text
system rules and tool schemas   4,500
output reserve                  4,000
safety margin                   2,000
current input, maximum          8,000
left for history and documents  128,000 - 18,500 = 109,500
```

[SIMULATED] Now assume each turn sends 12,000 tokens of fixed content plus all earlier turns at 700 tokens each, with no compaction.

```text
input over n turns = 12,000 x n + 700 x n x (n - 1) / 2

n = 40:   480,000 +   546,000 = 1,026,000 tokens
n = 80:   960,000 + 2,212,000 = 3,172,000 tokens
```

Doubling the conversation roughly triples the cumulative input, long before the window itself is full. That is why compaction is a cost control as well as a capacity control. See [working-memory limits and compaction](../04-08-working-memory-compaction/README.md).

## Trade-offs

| Overflow strategy | Keeps | Loses or costs |
|---|---|---|
| Drop oldest turns | Recent exchange, simple code | Early decisions and constraints |
| Summarise old turns | Gist in little space | Detail, and errors in the summary persist |
| Retrieve from history | Relevant detail on demand | A retrieval step that can miss |
| Trim documents by rank | Best evidence | Answers that need several weak passages |
| Larger window model | Less selection logic | Cost, latency and possible quality dilution |

Most applications combine them: pinned facts that are never dropped, recent turns verbatim, older turns summarised and documents chosen per question.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Context length errors for some users | Estimated rather than counted tokens | Counts by language and content type | Count with the real tokeniser and keep a margin |
| Rules ignored in long chats | Trimming removed the start | The rendered request | Mark rules as required and unremovable |
| Answer stops mid-sentence | Output reserve too small | Stop reason | Raise the reserve and handle continuation |
| One tool call exhausts the budget | Unbounded tool result | Tokens per component | Paginate and cap results at the tool boundary |
| Cost rises faster than traffic | History resent every turn | Input tokens against turn number | Compact and reuse stable prefixes |
| Model misses a fact that was included | Buried among weak passages | Position and number of passages | Send fewer, better passages |

## Build it yourself

Implement the allocator with a real or approximate tokeniser.

1. Add components with priorities and print a per-component token table for each request.
2. Feed the same text in several languages and as JSON, and compare counts.
3. Inject a failure: return a tool result many times larger than normal. Confirm that required rules survive and that the drop is logged.
4. Run a long scripted conversation with and without compaction and plot input tokens per turn.

## Check your understanding

1. **What shares the context window?** Instructions, schemas, history, documents, input and, in most APIs, the output.
2. **Why count with the model's tokeniser?** Token boundaries differ between models and vary by language and content.
3. **Why separate priority from position?** What must survive overflow is a different question from where it reads best.
4. **Why is silent trimming dangerous?** The model answers confidently from incomplete input and nothing signals the omission.
5. **Why does conversation cost grow faster than turns?** Each turn resends all earlier turns, so the total grows roughly with the square.
6. **How should an unbounded tool result be handled?** Cap or paginate it where it is produced and tell the model that more exists.

## Related topics

- [Working-memory limits, context budgeting and compaction](../04-08-working-memory-compaction/README.md)
- [Context assembly: selecting and ordering information for each step](../05-01-context-assembly/README.md)
- [Context compaction, summarisation and long-horizon continuity](../05-03-long-horizon-continuity/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../../ai-infrastructure-and-llm-systems/03-05-kv-cache-lifecycle/README.md)
- [Latency, token usage and cost optimisation](../07-03-latency-and-cost/README.md)

## Further reading

- Sennrich, Haddow and Birch, "Neural Machine Translation of Rare Words with Subword Units", ACL 2016.
- Kudo and Richardson, "SentencePiece: A simple and language independent subword tokenizer and detokenizer for Neural Text Processing", EMNLP 2018 system demonstrations.
- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", TACL 2024.
