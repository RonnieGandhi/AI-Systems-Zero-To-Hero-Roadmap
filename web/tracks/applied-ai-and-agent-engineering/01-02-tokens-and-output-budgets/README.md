# Tokenisation, context limits and output budgets as interface constraints

> Study notes · Applied AI & Agent Engineering · Chapter 1: The Model Contract. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A request that works in testing fails in production when a user pastes a long log, or writes in a language that produces more tokens per sentence than English. Another returns a list that looks complete and is missing its last third, because generation hit the output limit and nothing checked. Token limits are part of the model's interface, and code that calls a model has to honour them the way it honours any request size limit.

## Mental model

A call has a fixed-size buffer measured in tokens. Everything the model reads and everything it writes draws on it, and many APIs also cap the written part separately. The caller's job has three steps: count what is about to be sent, reserve room for the reply, then check how generation ended.

```mermaid
flowchart TB
    I["Rendered request<br/>(messages, schemas, documents)"] --> N["Count tokens for<br/>this model"]
    N --> F{"Input plus reserve plus<br/>margin within window?"}
    F -->|"no"| R["Reduce or reject<br/>before sending"]
    R -->|"reduced, count again"| N
    F -->|"yes"| M["Model call with<br/>output cap"]
    M --> S{"Why did<br/>generation stop?"}
    S -->|"finished"| U["Check and use<br/>the output"]
    S -->|"limit reached"| T["Treat as incomplete"]
    T -->|"larger cap or smaller task"| N
    S -->|"refused or filtered"| H["Separate handling"]
```

Room in the window is not a reason to fill it. Every extra token costs money and time, and it can distract.

## How it works

### Tokens are not words or characters

Tokenisers split text into subword pieces from a fixed vocabulary, commonly using byte pair encoding (Sennrich et al.) or the methods in SentencePiece (Kudo and Richardson). Frequent English words may be one token. Identifiers, long numbers, whitespace-heavy data and many non-Latin scripts take more.

Practical consequences:

- Counts differ between models, so a count is only valid for the tokeniser that produced it. Recount when you change model.
- Chat formats add tokens per message. Hugging Face tokenisers expose `apply_chat_template`, which renders the conversation the way the model will see it.
- Tool schemas, and in many APIs output schemas, are input tokens too.
- Images and files are converted to tokens by rules that vary by provider.
- The model sees tokens, not letters, which is one reason character counting and exact string manipulation are better done in code.

### Two limits, one inequality

```text
input tokens + reserved output tokens + safety margin <= context window
reserved output tokens <= the model's maximum output
```

The maximum output is often much smaller than the window, so a model that can read a very long document may not be able to rewrite it in one call. In many APIs reasoning or thinking tokens count against the output allowance, so a small cap can be consumed before the visible answer starts. What happens when the input plus the requested cap exceeds the window also varies. Some services reject the request, and others accept it and stop when the window is full, which can be reported with a different stop reason from the output cap.

### Counting before sending

Use the tokeniser of the model you call, or the provider's token counting facility where one exists. Character-to-token ratios are fine for a rough plan and unsafe for enforcing a limit, because the ratio moves with language and content type.

Count the rendered request, not the strings you assembled it from. The margin covers what you cannot see exactly, such as template overhead added by the service.

```python
class ContextOverflow(Exception):
    pass

def preflight(rendered, window, max_output, reserve, margin, count):
    if reserve > max_output:
        raise ValueError("reserve is above the model's output limit")
    used = count(rendered)
    room = window - reserve - margin
    if used > room:
        raise ContextOverflow(f"input is {used - room} tokens over")
    return used
```

`count` is your adapter around the tokeniser or counting call. Raising is deliberate. Deciding what to remove or compact is a separate policy, covered in [context assembly](../06-01-context-assembly/README.md).

### Reserving output

Set the reserve per operation from the shape of the expected output. A label needs very little. A rewrite of a file needs at least as much as the file. A schema with a long array needs room for the largest array you accept, so bound the array in the request as well.

The cap is a ceiling, not a target. The model does not generally plan its answer around it. State the length you want in the instructions and keep the cap as a backstop against runaway generation. A cap set very high protects against cut-offs and also raises the cost of a model stuck in repetition.

### What truncation looks like

| Where | What you observe | Loud or silent |
|---|---|---|
| Input over the window | An API error | Loud |
| Trimming by a framework, gateway, local server or your own history code | A normal answer that ignores a rule or document | Silent |
| Output cap reached | Stop reason reports a length limit, text ends early | Silent unless checked |
| Cap consumed by reasoning | Empty or very short visible answer | Silent unless checked |
| Tool result cut upstream | Model reasons over half a record | Silent |

A cut-off output is not always visibly broken. A half-written JSON object fails to parse, which is the lucky case. A list of findings, a summary or a diff can end on a sentence boundary and read as finished. Branch on the stop reason before you look at the content. The field and its values differ between providers, so map them in one adapter.

When the output was cut, you can retry with a larger cap, ask the model to continue or split the task so that each call produces a bounded piece. Splitting is usually the most dependable. Continuation can repeat or skip content at the seam, and a continued structured object is easy to stitch wrongly. Never close brackets on a partial object and use it, as discussed in [typed outputs](../01-04-typed-outputs/README.md).

Silent input trimming needs a different defence: log the token count you sent and compare it with the input token usage the service reports. Some APIs report cached input tokens in separate fields, so add those back first. A large remaining shortfall means something removed content after you.

### Long input has other costs

Latency and price grow with input tokens, and the serving side holds key and value tensors for every token in the sequence, as described in [KV cache lifecycle](../../ai-infrastructure-and-llm-systems/03-05-kv-cache-lifecycle/README.md). Quality can also fall. Material in the middle of a long input may be used less reliably (Liu et al.), and irrelevant passages compete with relevant ones.

## Worked example

### Reserving from the window

[SIMULATED] Assume a 128,000 token window and these reservations.

```text
system rules and tool schemas   4,500
output reserve                  4,000
safety margin                   2,000
current input, maximum          8,000
left for history and documents  128,000 - 18,500 = 109,500
```

### A cap consumed by reasoning

[SIMULATED] Assume an output cap of 4,000 tokens that reasoning and the visible answer share. The model spends 3,200 tokens reasoning and the answer needs 1,500.

```text
left for the answer = 4,000 - 3,200 = 800
shortfall           = 1,500 - 800   = 700 tokens
```

The call succeeds at the transport level and returns a little over half an answer.

### Cumulative input across a conversation

[SIMULATED] Assume each turn sends 12,000 tokens of fixed content plus all earlier turns at 700 tokens each, with no compaction.

```text
input over n turns = 12,000 x n + 700 x n x (n - 1) / 2

n = 40:   480,000 +   546,000 = 1,026,000 tokens
n = 80:   960,000 + 2,212,000 = 3,172,000 tokens
```

Doubling the conversation roughly triples the cumulative input, long before the window itself is full. That makes [compaction](../06-02-context-compaction/README.md) a cost control as well as a capacity control.

## Trade-offs

| When it does not fit | You keep | You pay |
|---|---|---|
| Reject and ask the user to narrow | Correctness and predictability | Friction |
| Drop or trim content | A single call | Whatever was removed, possibly unnoticed |
| Summarise first | The gist in little space | An extra call, lost detail and persistent summary errors |
| Split into several calls | All of the content | Latency, cost and a merge step |
| Larger window model | Simpler code | Cost, latency and possible quality dilution |

Reject when a partial input would give a dangerous answer, such as a contract review that skipped a clause. Split when the task decomposes cleanly. Trim only when you can say what was dropped and record it.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Context length errors for some users | Estimated rather than counted tokens | Counts by language and content type | Count with the real tokeniser and keep a margin |
| Rules ignored in long chats | Something trimmed the start | Reported input tokens against your count | Trim explicitly and mark rules as unremovable |
| Answer stops early | Output cap too small | Stop reason | Raise the reserve or split the task |
| Empty answer from a reasoning model | Reasoning used the cap | Output token breakdown, where reported | Larger cap or lower reasoning effort |
| One tool call exhausts the window | Unbounded tool result | Tokens per component | Paginate and cap results at the tool boundary |
| Errors after a model switch | Old limits or tokeniser kept | Configured window and cap per model | Keep limits with the model in the release config |

## Build it yourself

Wrap any model, or a stub with a small configurable window, behind `preflight` and a stop reason check.

1. Print a per-component token table for each request.
2. Feed the same content in several languages and as JSON, and compare counts.
3. Inject failures: add a layer that silently drops the oldest messages, set the output cap low on a list task, and return a tool result many times larger than normal.
4. Check which failures your code detects and which reach the user.

Measure how far your estimate is from the reported usage, and how many cut-off outputs would have parsed or read as complete.

## Check your understanding

1. **What shares the context window?** Instructions, schemas, history, documents, the current input and, in most APIs, the output.
2. **Why count with the model's tokeniser?** Token boundaries differ between models and vary with language and content.
3. **Why can a model read a document it cannot rewrite?** The maximum output is often far smaller than the window.
4. **Why check the stop reason even when the output parses?** A truncated answer can be well formed and still incomplete.
5. **How do you detect trimming done by another layer?** Compare your own token count with the input usage reported for the call.
6. **How should an unbounded tool result be handled?** Cap or paginate it where it is produced and tell the model that more exists.

## Related topics

- [Context assembly: priority, ordering, provenance and cache-friendly layout](../06-01-context-assembly/README.md)
- [Compaction and summarisation without losing decisions or constraints](../06-02-context-compaction/README.md)
- [Typed outputs: constrained decoding, validation and bounded repair](../01-04-typed-outputs/README.md)
- [KV cache lifecycle, eviction, offloading and capacity planning](../../ai-infrastructure-and-llm-systems/03-05-kv-cache-lifecycle/README.md)
- [Latency and unit economics measured per successful task](../09-08-latency-and-cost/README.md)

## Further reading

- Sennrich, Haddow and Birch, "Neural Machine Translation of Rare Words with Subword Units", ACL 2016.
- Kudo and Richardson, "SentencePiece: A simple and language independent subword tokenizer and detokenizer for Neural Text Processing", EMNLP 2018 system demonstrations.
- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", TACL 2024.
