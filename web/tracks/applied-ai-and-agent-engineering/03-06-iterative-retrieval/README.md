# Iterative retrieval: letting a model search, judge the evidence and stop

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

"Can a contractor on the data team expense the conference their manager approved?" The first search finds the expense policy, which refers to an approval matrix, which refers to a definition of contractor held elsewhere. A single pass cannot write the third query before reading the second document. A loop can, and it can also search until the budget is gone or stop as soon as it finds text that agrees with its first guess.

## Mental model

Iterative retrieval is a small agent with read-only tools. It keeps a list of what the answer needs, searches for what is missing and records what it found. The model proposes queries and judges evidence. **Code owns the budgets, the permissions and the right to stop.**

The central object is not the transcript but an **evidence ledger**: requirements on one side, supporting passages on the other. Progress means an open requirement changed state.

## How it works

### The loop

```mermaid
flowchart TB
    Q["Question"] --> P["List the facts<br/>the answer needs"]
    P --> B{"Budget left and<br/>progress recently?"}
    B -->|"yes"| S["Write next query<br/>for an open requirement"]
    S --> R["Search with session<br/>permissions"]
    R -->|"timeout or error"| F["Record failure,<br/>not absence"]
    F --> B
    R --> J["Read passages and<br/>judge each requirement"]
    J --> L[("Evidence ledger")]
    L --> D{"Any requirement<br/>still open?"}
    D -->|"no, all supported"| A["Answer with citations"]
    D -->|"no, otherwise"| X["Partial, conflicting,<br/>not found or out of budget"]
    D -->|"yes"| B
    B -->|"no"| X
```

[Query understanding](../03-05-query-rewriting-routing/README.md) covers rewriting and planned decomposition. The difference here is that results feed back: each round's evidence decides whether and how to search again.

### The evidence ledger

```json
{
  "requirement": "Are contractors eligible to claim conference fees?",
  "status": "open",
  "evidence": [],
  "queries_tried": ["contractor conference expense eligibility"],
  "leads": ["Policy section 2 refers to 'engaged workers', defined in the HR glossary"]
}
```

Use a few statuses: `open`, `supported`, `conflicting` and `not_found`. A `supported` entry needs a passage id, document version and the quoted words. Verify in code that the quote exists in a passage actually returned in this run. That check stops invented quotes and ids. It does not stop a real quote that fails to support the claim, or one taken from an outdated or wrong document.

The list of requirements is itself a model output. If it misses one, the loop can report success while the answer is wrong. Let new requirements be added when the evidence reveals a condition, within a cap.

### Judging sufficiency

"Do you have enough?" invites a yes. Ask per requirement: does this passage state the fact, state the opposite or not address it, and which words show that? Ask also whether the passage applies to this case, since the right rule for another region or an older version looks convincing.

The judge errs both ways. A lenient judge stops early. A strict one keeps searching for wording that will never appear. Calibrate it against human labels as for any [model grader](../02-03-evaluation-methods/README.md).

### Reformulating

A second query should use something learned: a term from a document, a reference it points to, a different source, a narrower date or a broader concept. Rephrasing the same words tends to return the same passages. Reject queries already tried after normalising them, and count how many returned passages are new.

Searching only for support biases the loop. When a claim matters, issue a query for exceptions, superseding versions or the opposite case.

### Stopping rules

Enforce these in the controller:

```python
def run(question, session, limits):
    ledger = plan_requirements(question)
    stale = 0
    while ledger.open() and stale < limits.stale_rounds:
        if limits.exhausted():                    # searches, tokens, wall clock
            return result("budget_exhausted", ledger)
        query = propose_query(ledger)
        if query is None or ledger.tried(query):
            stale += 1
            limits.charge(query_attempt=True)
            continue
        try:
            hits = search(query, principal=session.principal, deadline=limits.remaining())
        except SearchError as error:
            ledger.record_failure(query, error)
            stale += 1
            limits.charge(search=True)
            continue
        ledger.record_query(query)
        changed = ledger.apply(verified(judge(ledger.requirements(), hits), hits))
        limits.charge(search=True)
        stale = 0 if changed else stale + 1
    return result(ledger.outcome(), ledger)
```

The helpers are yours, and `limits.charge` must also account for model tokens. New passages are judged against supported requirements too, so that a later one can turn a requirement into `conflicting`. Keep outcomes distinct: `answered`, `partial`, `conflicting`, `not_found` and `budget_exhausted`. A search that failed is not evidence of absence, so an unfinished requirement with failed searches should say so. "Not found" means not found in the sources and queries tried, and the response should not turn it into "no such rule exists". When two current sources disagree, show both with their dates instead of searching until one side outnumbers the other.

General loop detection and budgets are covered in [termination](../05-06-stopping-and-budgets/README.md).

### Context across rounds

Keeping every retrieved passage in the prompt grows input each round and buries the important lines. Carry the ledger, the quoted spans and the query history, and keep passage ids so text can be reloaded. Dropping passages loses anything the judge skipped, so keep them outside the prompt for later requirements. [Compaction](../06-02-context-compaction/README.md) covers the general problem.

### Retrieved text steers the next step

In a single pass, a malicious document mainly affects the answer and whatever it renders. In a loop it can also influence which query runs next and which source is consulted. If any source is external, a query can carry private information out. Keep tools read-only, apply [access filters](../03-08-permission-aware-retrieval/README.md) from the session on every call and do not let a run that has read private material send free text to outside services. Read-only tools stop direct changes. They do not stop a misleading answer or leakage through queries. See [prompt injection](../08-02-prompt-injection/README.md).

### When one pass is better

Use a single pass for direct lookups, tight latency targets and corpora where first-pass recall is already high. A loop cannot retrieve what was never [ingested](../03-01-document-ingestion/README.md), and it is a costly way to compensate for bad chunking or ranking. A practical design runs the single pass first and escalates when a requirement stays unsupported, accepting that the sufficiency check itself adds a call.

### Evaluating it

Freeze the index and label each case with required facts, supporting spans and the correct outcome, including unanswerable and conflicting ones. Compare with the single-pass baseline on the same cases and repeat runs, because queries vary.

| Measure | What it reveals |
|---|---|
| Evidence recall in the final ledger | Whether the loop found the material |
| False `supported` rate | Lenient judging, the most harmful error |
| Premature stop and premature `not_found` | Weak requirements or reformulation |
| Rounds after evidence was complete | Strict judging or a weak stop rule |
| Gain by round number | Where to set the budget |
| Cost and latency per correct answer | Whether the loop pays for itself |

Grading the path as well as the answer is covered in [trajectory evaluation](../05-09-trajectory-evaluation/README.md).

## Worked example

A synthetic trace for the opening question:

```text
round  query                                    ledger change
  1    conference expense policy                approval needed: supported
                                                lead: "engaged workers"
  2    engaged worker definition glossary       contractor is engaged worker: supported
  3    engaged worker expense exceptions        exception: agency contractors excluded
                                                new requirement: how was this person hired?
stop   outcome partial: ask whether the contractor is agency-supplied
```

[SIMULATED] Assume each round adds 2,500 tokens of passages, the fixed prompt is 2,000 tokens, the ledger grows by 300 tokens per round and a run takes 4 rounds, with one model call per round.

```text
all passages, no ledger: input = 4,500 + 7,000 + 9,500 + 12,000 = 33,000 tokens
ledger only:             input = 4,500 + 4,800 + 5,100 +  5,400 = 19,800 tokens
```

[SIMULATED] Assume a single pass, including its sufficiency check, costs 1 unit. A loop run costs 6 units on any question, an escalated run costs 6 units in total including the first pass and 20% of questions escalate.

```text
loop on every question      6.0 units on average
escalate only               0.8 x 1 + 0.2 x 6 = 2.0 units
```

## Trade-offs

| Design | You gain | You pay |
|---|---|---|
| Single pass | Predictable latency and cost | Fails on chained evidence |
| Fixed number of rounds | Simple and bounded | Wastes rounds or stops short |
| Model-directed with ledger | Adapts to what it finds | Judge errors, variance, more tracing |
| Escalate after single pass | Spend follows difficulty | Two paths to test |
| Strict sufficiency | Fewer unsupported answers | More rounds and more abstention |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Same passages every round | Cosmetic reformulation | New ids per round | Require a new lead or source, stop when stale |
| Stops early with a wrong answer | Lenient judge or missing requirement | Ledger against gold facts | Per-requirement quotes, search for exceptions |
| Always exhausts the budget | Fact is absent or judge too strict | Outcomes on unanswerable cases | Allow `not_found`, calibrate the judge |
| Drifts to another topic | A lead replaced the question | Requirements against the original question | Keep the question fixed in every call |
| Claims absence after an outage | Errors treated as empty results | Failed searches in the trace | Separate failure from empty |
| Odd queries after reading one file | Injected instructions | Passage preceding the query | Restrict sources, treat text as data |

## Build it yourself

Build a synthetic corpus where some answers need two or three linked documents and some have no answer.

1. Implement the single pass and record correctness and cost.
2. Add the ledger, the controller and quote verification, then compare by question type.
3. Inject failures: make search time out on round two, make the judge always answer "sufficient" and plant a document that tells the reader to search for something else. Check the outcome and trace for each.

## Check your understanding

1. **What makes retrieval iterative rather than decomposed?** Evidence from one round changes what is searched next, including whether to search at all.
2. **What does quote verification prove?** The words occur in a retrieved passage, not that they support the claim.
3. **Why separate search failure from empty results?** Only one says anything about what the corpus holds.
4. **Why should code own the stop decision?** A model asked whether to continue has no reliable view of budget or repetition.
5. **When is a single pass better?** When the query can be written up front and first-pass recall is good.
6. **Which error is most harmful?** Marking an unsupported requirement as supported.

## Related topics

- [Query understanding: rewriting, decomposition and source routing](../03-05-query-rewriting-routing/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)
- [Termination: budgets, loop detection and verified completion](../05-06-stopping-and-budgets/README.md)
- [Compaction and summarisation without losing decisions or constraints](../06-02-context-compaction/README.md)
- [Grounded answers over permissioned knowledge: research and synthesis assistants](../10-03-knowledge-research-assistants/README.md)

## Further reading

- Yao et al., "ReAct: Synergizing Reasoning and Acting in Language Models", ICLR 2023.
- Trivedi et al., "Interleaving Retrieval with Chain-of-Thought Reasoning for Multi-Step Question Answering", ACL 2023.
- Jiang et al., "Active Retrieval Augmented Generation", EMNLP 2023.
- Asai et al., "Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection", ICLR 2024.
