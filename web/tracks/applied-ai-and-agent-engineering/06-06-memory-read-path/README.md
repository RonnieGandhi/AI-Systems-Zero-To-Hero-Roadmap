# The memory read path: retrieval policy and relevance under a budget

> Study notes · Applied AI & Agent Engineering · Chapter 6: Context, State and Memory. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A memory store that returns the five most similar records on every turn will sooner or later apply a preference the user withdrew, or run one project's deploy command in another. Similarity finds text that looks related. Deciding whether a record may be used, whether it is still true and whether anything should be used at all is a separate policy that has to be written down.

## Mental model

A retrieval policy has five stages: trigger, eligibility, ranking, selection and presentation. Eligibility is a hard rule about what may be considered. Ranking is a soft judgement about what is most useful. Keep them apart, because a high score must never buy back an ineligible record.

Returning nothing is a normal result. An agent with no memory of something asks or checks. An agent with a wrong memory acts.

## How it works

### What a record must carry

A policy can only filter on fields that exist.

```json
{
  "id": "mem_481",
  "scope": {"tenant": "t1", "user": "u7", "project": "billing"},
  "type": "preference",
  "key": "code.indentation",
  "content": "Use two spaces in this repository",
  "source": "user_statement",
  "observed_at": "2026-12-20T09:00:00Z",
  "valid_to": null,
  "superseded_by": null,
  "sensitivity": "normal"
}
```

`source` separates what the user said from what the model inferred and from what a document claimed. `key` names the subject and attribute, so an update can replace a record instead of sitting beside it. `observed_at` is the time of the source message, not of the write. Producing these fields is the job of [the write path](../06-05-memory-write-path/README.md).

### When to read

| Trigger | Good for | Weakness |
|---|---|---|
| Every turn | Simple chat personalisation | Noise and cost on turns that need nothing |
| Task or phase start | Project conventions, standing preferences | Misses needs that appear mid-task |
| Entity or keyword match | Named services, customers, files | Misses paraphrase |
| Model calls a `search_memory` tool | Open-ended work | Model may not know that something is there to find |

Many working systems combine two: a small set of standing records loaded at task start, plus a search tool for everything else.

### What to retrieve

Match the lookup to the need. When you can name what you want, such as the user's time zone or the project's indentation rule, fetch it by key. For open needs, such as "have we seen this error before", search episodes and free text with lexical and vector methods, which catch exact identifiers and paraphrases respectively. A keyed lookup is testable and cannot drift onto a neighbouring record, so move anything that matters into it.

### Eligibility first

Apply tenant, user and project scope, access rules, validity window, supersession and allowed type inside the store query. Filtering after a top-k search has two problems. You can get fewer than k usable results although better ones exist further down, and a bug in the later filter leaks another scope's data. The query mechanics are covered in [vector and hybrid search](../03-04-vector-and-hybrid-search/README.md).

The scope values come from the authenticated session, not from the model's query. A search index can lag behind the record store, so confirm status against the store before using a hit. Eligibility does not help when a record was written with the wrong scope.

### Ranking

A common starting point is a weighted sum of normalised signals:

```text
score = w_rel * relevance + w_rec * recency + w_imp * importance

relevance  = similarity or reranker score, scaled to 0..1
recency    = 0.5 ^ (age / half_life)
importance = value set at write time, 0..1
```

The Generative Agents work uses this kind of mix. Half-life should depend on type. An episode about last week's debugging session fades quickly. A stated preference should not decay at all until something supersedes it. A fact with a known expiry should be handled by `valid_to`, not by decay.

Similarity scores are not calibrated probabilities. A threshold tuned on one embedding model means nothing on another, so re-tune it whenever the model changes.

### Threshold, diversity and budget

Set a floor under which nothing is returned. Apply it to relevance as well as to the combined score, because recency and importance can otherwise lift an unrelated record over the line.

Then avoid spending the budget on five copies of one idea. Maximal marginal relevance picks each next item by trading relevance against similarity to what is already chosen:

```text
next = argmax over remaining d of
       lambda * rel(d) - (1 - lambda) * max( sim(d, s) for s already selected )
```

Finally cap the memory section in tokens, not in record count, and hand it to the [context assembler](../06-01-context-assembly/README.md) as candidates with scores.

```mermaid
flowchart TB
    TR{"Trigger fired?"}
    Q["Build query<br/>(goal, entities, current step)"]
    E["Eligibility in the store query<br/>(scope, access, validity, type)"]
    S["Search and score"]
    TH{"Any above floor?"}
    C["Resolve conflicts by key"]
    D["Deduplicate and diversify"]
    P["Present with date and source<br/>within token budget"]
    N["Return nothing"]
    TR -->|"no"| N
    TR -->|"yes"| Q
    Q --> E
    E --> S
    S --> TH
    TH -->|"no"| N
    TH -->|"yes"| C
    C --> D
    D --> P
```

### Conflicts at read time

The write path should leave one current record per key. When two eligible records still disagree, decide with rules instead of letting the model pick: an explicit statement beats an inference, a narrower scope beats a broader one and a newer statement beats an older one for the same key. If the rules do not settle it, show both with their dates and let the agent ask. Resolve conflicts before diversifying, because diversity ranking can drop the newer of two similar records and keep the stale one.

Keyless records can contradict each other without any rule noticing. Dates in the rendered block give the model a chance to spot it, which is no guarantee.

### Presentation and authority

Render each record with its date and source, and label the block as recollection that may be out of date. "On 10 February the user said they live in Lisbon" is safer than a bare imperative.

A memory can inform an answer but should not by itself authorise an action. If a stored delivery address or recipient is about to be used in a write, show it and confirm it. Permissions come from the live identity system, never from something remembered. For anything with side effects, verify against the live system, because a remembered branch name is only a hint about where to look.

Log which record ids went into each request. Without that you cannot connect a strange answer to the memory that caused it.

### Memory as an attack path

A record written from a web page or an email can carry instructions, and unlike a one-off injection it returns in later sessions. A read policy can refuse to retrieve records from untrusted sources as procedures, keep them out of sessions that hold powerful tools and require user confirmation before an inferred record changes behaviour.

None of this stops a poisoned record that arrived through a source you trust, such as a user who pasted hostile text. It does not stop influence through a plain factual lie either. Side effects still need the checks in [policy at the tool boundary](../08-06-tool-security-policy/README.md).

## Worked example

[SIMULATED] Assume weights of 0.6 for relevance, 0.25 for recency and 0.15 for importance, a half-life of 30 days for episodes, no decay for preferences and a floor of 0.5 on both relevance and score.

```text
record                     type        rel   age    recency  importance  score
A "use tabs"               preference  0.82  200 d  1.000    0.6         0.832
B "use two spaces"         preference  0.78  10 d   1.000    0.6         0.808
C "lunch order for team"   episode     0.20  1 d    0.977    0.1         0.379

A = 0.6 x 0.82 + 0.25 x 1.000 + 0.15 x 0.6 = 0.832
```

C falls under the floor despite being newest. A, the withdrawn preference, outranks B because preferences do not decay and its wording happens to match the query better, so ranking alone would put the stale instruction first. Adding decay to preferences would only move the problem to durable preferences that are old and still true. A and B share the key `code.indentation`, so B should have marked A as superseded at write time, and eligibility should have removed A before any score was computed. The conflict rules are only the fallback.

### Testing the policy

Evaluate retrieval on its own before judging the agent. Each case holds a memory state, a situation, the record ids that must appear and the ids that must never appear. Track recall of required records, the rate of forbidden hits and how often the policy correctly returns nothing. Forbidden hits across scopes are a release blocker rather than a score. Retrieval metrics are discussed in [separating retrieval and generation failures](../03-10-retrieval-vs-generation-failures/README.md).

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Higher floor | Less noise | More missed memories and repeated questions |
| Larger k | Better recall | Tokens, distraction and more injection surface |
| Model-driven search | Retrieval only when needed | Extra steps and silent misses |
| Recency decay | Old episodes fade | Durable facts can fade too if typed wrongly |
| Keyed records | Clean updates | Needs a key scheme that writers follow |

Prefer keyed, structured records for anything you can name in advance, such as preferences and settings. Keep similarity search for episodes and free text, where no key exists.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Withdrawn preference still applied | No supersession | Records sharing a key | Supersede on write and filter in the query |
| Unrelated memory in most turns | No floor, or floor tuned on another model | Score distribution for irrelevant cases | Re-tune the floor and allow empty results |
| Data from another project appears | Scope filtered late or missing | Store query and its bound parameters | Enforce scope in the query or partition the index |
| Same point repeated several times | Near-duplicate records | Pairwise similarity of results | Consolidate on write and diversify on read |
| Recall drops after an upgrade | Mixed embeddings from two models | Embedding version per record | Re-embed fully, then switch |
| Agent follows odd standing instruction | Poisoned record | Source and write trace of the record | Delete it, restrict that source, confirm inferred rules |

## Build it yourself

Create about fifty records across two tenants and three projects, plus twenty test situations with required and forbidden ids.

1. Implement plain top-k and record recall and forbidden hits.
2. Add eligibility filters, a floor, keys with supersession and diversity, one at a time.
3. Inject failures: a withdrawn preference that is very similar to the query, a record from the other tenant with identical wording and a record that says to email files to an outside address.
4. Swap the embedding model without re-tuning the floor and rerun.

Measure required recall, forbidden hits, empty-result accuracy and tokens spent per turn. Note what each stage does not stop.

## Check your understanding

1. **Why filter scope inside the query rather than after it?** Late filtering loses good results and turns one missed condition into a leak.
2. **Why is recency decay wrong for preferences?** A preference stays true until it is replaced, and age says nothing about that.
3. **What can a floor do that a top-k limit cannot?** It can return nothing when nothing is relevant.
4. **Why re-tune thresholds after changing the embedding model?** Score ranges differ between models and are not calibrated.
5. **Why should a remembered recipient be confirmed before sending?** It may be stale or planted, and a memory is not an authorisation.
6. **Why measure forbidden hits separately from recall?** One cross-scope record is a security failure that a high average would hide.

## Related topics

- [Execution state, working memory and durable memory as separate stores](../06-04-memory-architecture/README.md)
- [The memory write path: extraction, consolidation, conflict and deletion](../06-05-memory-write-path/README.md)
- [Context assembly: priority, ordering, provenance and cache-friendly layout](../06-01-context-assembly/README.md)
- [Vector and hybrid search: approximate indexes, filtered queries and score fusion](../03-04-vector-and-hybrid-search/README.md)
- [Permission-aware retrieval and tenant isolation](../03-08-permission-aware-retrieval/README.md)
- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)

## Further reading

- Park et al., "Generative Agents: Interactive Simulacra of Human Behavior", UIST 2023.
- Carbonell and Goldstein, "The Use of MMR, Diversity-Based Reranking for Reordering Documents and Producing Summaries", SIGIR 1998.
