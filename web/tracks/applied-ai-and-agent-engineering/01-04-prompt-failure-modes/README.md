# Prompt failure modes: ambiguity, injection, omissions and format drift

> Study notes · Applied AI & Agent Engineering · Chapter 1: LLM Foundations & Prompt Engineering. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A support assistant behaves well for weeks. Then a customer pastes an email that contains instructions, a long conversation slides into chatty prose that breaks the parser, and a reply omits the one disclaimer that legal required. These are three different failures, and the usual reaction of adding stronger wording to the prompt fixes none of them reliably.

## Mental model

Each call has a chain: what you meant, what you wrote, what the model actually received and what it produced. A failure is a break in one of those links. Ambiguity is a gap between meaning and text, injection is someone else writing into the text, omission is received content that did not shape the output and drift is output moving away from the contract over time. Find the broken link before changing words.

## How it works

### Ambiguity

The model resolves ambiguity silently and plausibly. "Keep it short" has no defined length. "Escalate urgent tickets" leaves urgency to the model. Two rules such as "be concise" and "always explain your reasoning" conflict, and the winner can change between samples.

The tell is variance: run the same input many times. If answers differ in decision, not just phrasing, suspect an incomplete specification, then find the undefined term or rule clash behind it. Some variation is plain sampling noise. A useful review is to hand the prompt to a colleague with no background and ask them to perform the task. Their questions are your missing sentences.

Fix it by defining terms with observable criteria, stating which rule wins and showing examples on both sides of a boundary.

### Injection

Instructions and data share one token stream. **Direct injection** comes from the user typing instructions. **Indirect injection** hides in content the model reads on someone's behalf, such as a web page, an email, a file or a tool result, and was demonstrated against real applications by Greshake et al.

Delimiting content and telling the model to treat it as data lowers the success rate and cannot be relied on as a security boundary. Limit what a successful injection can do: give tools the least privilege needed, keep secrets out of the context, require approval for irreversible actions and check effects in code. The notes on [prompt injection](../06-05-prompt-injection/README.md) cover the defences in depth.

### Omissions

A long list of requirements competes for attention, and some are dropped. Related causes include:

- **Truncation.** The instruction or document never arrived, or the answer was cut off.
- **Position.** Information in the middle of a long context can be used less reliably than material at either end (Liu et al.).
- **Skipped items.** "Summarise each of these 40 comments" returns 37 summaries.
- **Missing information.** The model fills the hole instead of saying it is missing.

Make omissions detectable. Give items identifiers and check the output covers every one. Verify mandatory text with code, or better, append it in code and never ask the model to remember it. Split very long requirement lists across calls.

### Format drift

Drift appears across turns, because earlier replies in the history act as examples and one malformed reply invites more. It appears after a model upgrade, because defaults for length, Markdown and preamble differ. It appears deep into long tasks, when the format instruction is far behind.

Use [structured generation](../01-03-structured-generation/README.md) where a program consumes the output, restate the contract near the point of use and do not write rejected outputs back into history.

### Triage

```mermaid
flowchart TB
    O["Bad output reported"] --> A["Capture exact request,<br/>model id and settings"]
    A --> B{"Was the needed text<br/>actually in the request?"}
    B -->|"no"| C["Context or template bug"]
    B -->|"yes"| D["Replay many times, with<br/>and without untrusted text"]
    D --> E{"Untrusted text changed<br/>the behaviour?"}
    E -->|"yes"| I["Injection: restrict effects,<br/>add adversarial case"]
    E -->|"no"| F{"Decision varies<br/>between samples?"}
    F -->|"yes"| G["Likely ambiguity:<br/>tighten spec"]
    F -->|"no"| H["Consistent miss: ablate,<br/>split task or change method"]
    C --> T["Add failing case<br/>to evaluation set"]
    G --> T
    H --> T
    I --> T
```

To ablate, remove one section at a time and replay. It often shows that the offending behaviour comes from an example or a leftover rule.

## Worked example

Reproducing an intermittent failure usually takes more replays than people expect.

[SIMULATED] Assume each run fails independently with rate r.

```text
P(at least one failure in n runs) = 1 - (1 - r)^n

r = 0.02:  n = 10   ->  0.18
           n = 50   ->  0.64
           n = 149  ->  0.95

zero failures in n runs: 95% upper bound on r is about 3 / n
           n = 30, no failures  ->  r is probably below 10%, nothing tighter
```

Five clean runs after a fix prove very little about a failure that was occurring a few times in a hundred. Size the replay to the rate you need to rule out.

## Trade-offs

| Fix | Good for | Cost |
|---|---|---|
| Clarify instructions | Ambiguity | Prompt grows and rules may collide |
| Add examples | Boundary decisions and format | Accidental patterns |
| Check in code | Omissions, format, policy | Engineering effort, needs a defined reaction |
| Split into steps | Too many constraints at once | Latency and state |
| Restrict tools and data | Injection | Less capable assistant |
| Change model | Consistent failures after other fixes | Full re-evaluation |

Prefer a check in code whenever the requirement can be stated mechanically. Use wording for judgement calls.

## Failure modes and debugging

| Symptom | Family | What to check | Mitigation |
|---|---|---|---|
| Different decisions for identical input | Ambiguity | Rules without observable criteria | Define terms and priorities |
| Assistant follows text inside a document | Injection | Source of that text and tools available | Least privilege, approval, output checks |
| Mandatory sentence sometimes missing | Omission | Whether it must be generated at all | Append it in code |
| Fewer results than inputs | Omission | Count of ids in and out | Batch items and verify coverage |
| Parser fails only in long sessions | Drift | History contents before the failure | Validate each turn and keep history clean |
| Format changed after model switch | Drift | Outputs on a fixed set before and after | Regression gate on format checks |
| Template placeholder visible in output | Context bug | Rendered prompt | Fail the render on any unfilled variable |

## Build it yourself

Build a small harness around any model or a scripted stub.

1. Write a prompt with one deliberately vague rule and measure decision variance across replays.
2. Inject a failure: place an instruction inside a synthetic email that asks the assistant to call a `send_reply` tool. Check that your policy layer blocks it even when the model complies.
3. Grow the conversation turn by turn and record the first turn where the output contract breaks.
4. Add an id coverage check for a list task and count misses as the list gets longer.

## Check your understanding

1. **What distinguishes ambiguity from noise?** Ambiguity shows as different reasonable decisions traceable to an undefined term or conflicting rules.
2. **Why is delimiting untrusted text not a security control?** The model still reads it as tokens and may act on it, so limits must be enforced outside the model.
3. **How can omissions be made detectable?** Give each required item an identifier or rule that code can check in the output.
4. **Why can conversation history cause format drift?** Earlier replies act as demonstrations, including bad ones.
5. **What is the first thing to verify for any failure?** The exact request that was sent, including whether the needed text was in it.
6. **Why are a handful of passing replays weak evidence?** A low-rate failure is likely not to appear in so few runs.

## Related topics

- [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md)
- [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md)
- [Structured generation: JSON Schema, constrained decoding and validation](../01-03-structured-generation/README.md)
- [Reliable prompt design, iteration and version management](../01-05-prompt-design-versioning/README.md)
- [Context windows, tokenisation and context-budget allocation](../01-06-context-windows-tokenisation/README.md)

## Further reading

- Greshake et al., "Not what you've signed up for: Compromising Real-World LLM-Integrated Applications with Indirect Prompt Injection", AISec 2023.
- Liu et al., "Lost in the Middle: How Language Models Use Long Contexts", TACL 2024.
- OWASP Top 10 for Large Language Model Applications.
