# Query understanding: rewriting, decomposition and source routing

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A user asks "Does the Pro plan include single sign-on?" and then "what about the team one?". Searching for the second message retrieves nothing useful. A question comparing two policies needs two searches, and "thanks, that helps" needs none. What a person types is often not the query a retriever should run.

## Mental model

Put a query understanding step between the conversation and the index. It answers four questions: should we retrieve at all, what exactly should we search for, how many searches and against which sources. Every transformation can change the intent, so keep the original available and make the step measurable and skippable.

## How it works

### Rewriting

Conversational rewriting turns a follow-up into a standalone query by resolving pronouns, ellipsis and references. Give the model the recent turns and ask for one query in a structured field, instructing it to copy identifiers exactly and to change nothing when the input already stands alone. Expanding internal acronyms from a glossary is safer done in code than guessed by a model.

### Expansion

- **Synonym or glossary expansion** is deterministic and cheap.
- **Multi-query** generates a few paraphrases, searches each and merges the lists with [rank fusion](../03-04-vector-and-hybrid-search/README.md).
- **HyDE** (Gao et al.) asks the model to write a hypothetical answer and embeds that, because an answer often resembles the target passage more than a short question does. If the model invents the wrong product or version, retrieval follows it, so keep the original query in the fusion.

Expansion buys recall and tends to cost precision. A reranker scored against the **original** question rather than the expansions pulls precision back. For a follow-up, that means its standalone form, because the raw message cannot be judged alone.

### Decomposition

Two shapes need different handling. **Parallel** sub-questions are independent ("compare the retention rules of A and B") and run together. **Sequential** or multi-hop questions depend on earlier answers ("who approves spend for the team that owns service X?"), so the second query cannot be written until the first returns. Decomposing into simpler steps is the idea behind least-to-most prompting (Zhou et al.) and self-ask (Press et al.). Cap the number of sub-questions and the depth, and stop when a hop returns nothing rather than inventing its result.

### Routing

Routing picks the source: a document index, a code search, a SQL or API call for current values, or no retrieval. Implementations range from rules and keyword patterns, to a small classifier, to embedding similarity against example queries, to a language model choosing from an enum.

```python
ROUTES = {"docs", "tickets", "account_api", "none"}

def plan(history, message, model, rules):
    if (route := rules.match(message)):           # cheap and predictable first
        return Plan(routes=[route], queries=[message])
    try:
        out = model.structured(history, message, schema=PlanSchema, timeout=TIMEOUT)
        routes = [r for r in out.routes if r in ROUTES]
        return Plan(routes or ["docs"], unique([message, *out.queries])[:4])
    except Exception:                             # timeout, API error or bad plan: log it
        return Plan(routes=["docs"], queries=[message])   # safe default
```

`PlanSchema`, `model.structured` and `unique` are your own helpers. Note two choices: the original message is always searched and any failure falls back to the plain path.

Routing and rewriting must never widen access. Tenant and permission filters come from the session, not from anything in the rewritten text.

```mermaid
flowchart TB
    U["Message and history"] --> R{"Rule match?"}
    R -->|"yes"| S["Run chosen source"]
    R -->|"no"| P["Planner model:<br/>routes and queries"]
    P -->|"timeout, error or bad output"| F["Fallback: original<br/>message against docs"]
    P --> N{"Retrieval needed?"}
    N -->|"no"| A["Answer directly"]
    N -->|"yes"| D{"Sub-questions<br/>dependent?"}
    D -->|"no"| M["Search in parallel"]
    D -->|"yes"| Q["Hop one, then write<br/>the next query"]
    Q -->|"more hops and under cap"| Q
    M --> X["Fuse and rerank against<br/>the standalone question"]
    Q --> X
    S --> X
    F --> X
```

### Extracting filters

Queries often carry constraints, such as "since March" or "for the mobile app". A planner can turn them into structured filters, which is more reliable than hoping similarity respects them. Validate every extracted value against the allowed set, resolve relative dates in code using the request time and show or log what was applied. A wrongly inferred hard filter removes the right document silently, so if a filtered search returns little, retry without the inferred filter. Filters from the session are never relaxed this way.

### Testing the planner on its own

Label examples of history plus message with the expected route, the standalone query and the entities it must keep. Score route accuracy and entity preservation directly, and score retrieval recall with and without the planner. Include messages that should pass through unchanged, since an eager rewriter damages good queries and that damage hides inside an average.

## Worked example

A synthetic request: "For 40 seats, is Pro or Team cheaper once single sign-on is included?"

```text
route     docs
queries   original message
          Pro plan price per seat
          Team plan price per seat
          single sign-on availability and cost for Pro and Team
then      compute 40 x seat price + add-on for each plan in code
```

The searches are independent, so they run in parallel. The arithmetic belongs in code once the prices are retrieved.

[SIMULATED] Assume planning takes 300 ms, each search 100 ms and reranking 150 ms.

```text
four parallel searches    300 + 100 + 150             = 550 ms
two dependent hops        300 + 100 + 300 + 100 + 150 = 950 ms
no planning step          100 + 150                   = 250 ms
```

The extra 300 ms must earn its place, which is why cheap rules run first.

## Trade-offs

| Technique | Helps | Costs and risks |
|---|---|---|
| Standalone rewrite | Follow-up questions | A model call, possible intent change |
| Multi-query | Vocabulary mismatch | More searches, noisier candidates |
| HyDE | Very short queries | Hallucinated specifics steer retrieval |
| Decomposition | Comparisons and multi-hop | Latency, error propagation between hops |
| Rule routing | Speed and predictability | Brittle coverage |
| Model routing | Flexible intents | Latency, occasional wrong source |

Add one transformation at a time, each justified by a class of failing queries in your logs.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Follow-ups retrieve unrelated text | No rewrite or wrong referent | Rewritten query in the trace | Rewrite with recent turns and test pairs |
| Good queries got worse | Rewrite dropped a code or qualifier | Original against rewritten terms | Always include the original |
| Confident answer about the wrong product | HyDE or rewrite invented a detail | Entities added by the planner | Reject entities absent from the conversation |
| Current values are stale | Routed to documents, not the live API | Route per query | Add an API route and test it |
| Latency spikes | Unbounded fan-out or hops | Searches per request | Cap queries and depth, set a deadline |
| Router picks `none` wrongly | Question looks conversational | Retrieval-skip decisions | Bias towards retrieving when unsure |

## Build it yourself

Create a two-source corpus and a set of multi-turn conversations with expected routes and relevant documents.

1. Measure recall using the raw last message as the baseline.
2. Add rewriting, then multi-query, recording recall and added calls for each.
3. Inject a failure: make the planner time out or return an unknown route and confirm the fallback serves the request.
4. Add follow-ups where the referent changed two turns ago and see which strategy resolves it.

## Check your understanding

1. **Why keep the original query after rewriting?** It protects against the rewrite losing or altering the intent.
2. **How does HyDE help?** A hypothetical answer is often closer to the target passage than a short question.
3. **What separates parallel from sequential decomposition?** Whether a sub-query depends on another's result.
4. **Why should routing not set permissions?** Its output comes from a model reading user text, so it cannot be trusted with access decisions.
5. **What should the planner do on failure?** Fall back to searching the original message.
6. **How do you know a transformation is worth it?** Per-stage recall on the queries it targets against its added latency and errors elsewhere.

## Related topics

- [Vector and hybrid search: approximate indexes, filtered queries and score fusion](../03-04-vector-and-hybrid-search/README.md)
- [Two-stage ranking with bi-encoders and cross-encoders](../03-07-reranking/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)
- [Reactive loops, explicit plans and fixed graphs: choosing the control flow](../05-02-control-flow-choices/README.md)
- [Model routing and cascades with quality guards](../09-06-model-routing/README.md)

## Further reading

- Gao et al., "Precise Zero-Shot Dense Retrieval without Relevance Labels", ACL 2023.
- Zhou et al., "Least-to-Most Prompting Enables Complex Reasoning in Large Language Models", ICLR 2023.
- Press et al., "Measuring and Narrowing the Compositionality Gap in Language Models", Findings of EMNLP 2023.
