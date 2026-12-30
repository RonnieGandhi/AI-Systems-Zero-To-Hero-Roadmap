# Grounded answers over permissioned knowledge: research and synthesis assistants

> Study notes · Applied AI & Agent Engineering · Chapter 10: Platforms and Reference Architectures. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An assistant asked why churn rose last quarter reads wikis, tickets and dashboards and returns a confident report. It can fail in two ways that look like success: it uses a document the reader has no right to see, or it states something that no source supports. Permission enforcement and claim-level provenance are the invariants, and both have to hold from ingestion to the rendered citation.

## Mental model

There are two systems joined by a versioned index. An **offline pipeline** turns changing sources into searchable passages that carry their permissions. An **online service** turns a question into permitted evidence, then into an answer.

Inside the online service, a run plans sub-questions, gathers evidence into a ledger, writes from the ledger and verifies the claims. The model is told to write from the ledger, not from what it remembers, and verification is what checks that it did. Every claim points to a span of a source that this particular reader may see.

## How it works

### Fix the requirements first

Write down corpus size and change rate, query rate, latency target, how quickly updates, deletions and revocations must take effect, the permission model, the languages involved and what a wrong or missing answer costs. These decide the architecture far more than the choice of vector database.

### Reference architecture

```mermaid
flowchart TB
    subgraph offline["Offline pipeline"]
        SRC["Sources (content is untrusted)"] --> P["Parse and chunk<br/>with permissions and versions"]
        P --> IX[("Keyword and vector<br/>indexes, versioned")]
    end
    subgraph online["Online service (trusted code)"]
        A["Authenticate, resolve groups"]
        PL["Plan sub-questions"]
        R["Retrieve with access filters"]
        C{"Recheck access<br/>at the source"}
        K["Rerank and select"]
        L["Evidence ledger"]
        G{"Gaps left and<br/>budget left?"}
        W["Write from the ledger"]
        V{"Each claim supported<br/>and readable?"}
    end
    U["User and question"] --> A
    A --> PL
    PL --> R
    IX --> R
    R --> C
    C -->|"denied or cannot check"| Z["Leave it out"]
    C -->|"allowed"| K
    K --> L
    L --> G
    G -->|"yes"| R
    G -->|"no"| W
    W --> V
    V -->|"no, one revision then drop"| W
    V -->|"yes"| OUT["Report with citations"]
```

Most of the boxes have their own notes. The quality of the whole is bounded by the earliest weak one.

| Stage | What this system needs from it | Notes |
|---|---|---|
| Ingestion | Text in reading order, tables intact, page and region provenance | [Ingestion](../03-01-document-ingestion/README.md) |
| Chunking | Passages that can be cited as units | [Chunking and structure](../03-02-chunking-and-structure/README.md) |
| Indexing | Updates and deletions that arrive on time | [Freshness and partitioning](../03-09-freshness-and-partitioning/README.md) |
| Retrieval | Exact terms and paraphrases both found | [Hybrid search](../03-04-vector-and-hybrid-search/README.md), [reranking](../03-07-reranking/README.md) |
| Access | Nothing unpermitted reaches the model | [Permission-aware retrieval](../03-08-permission-aware-retrieval/README.md) |
| Research loop | Search, judge sufficiency, stop | [Iterative retrieval](../03-06-iterative-retrieval/README.md) |

Scale multiplies flaws in the source material. A scanned or table-heavy document that parses to empty or scrambled text is invisible to search without raising any error, so track parse success by file type. Carry status, owner and effective date so that drafts and superseded versions can be filtered out.

### Permissions along the whole path

Search under the requesting user's identity, not a broad service account, as in [delegated identity](../08-05-delegated-identity/README.md). Apply access filters inside the query, because filtering after ranking returns too few results and can leak the existence of documents. Access lists copied into an index lag behind the source system, so check again against the source before any text, snippets and titles included, reaches the model. If that check is unavailable, refuse.

Deduplication needs the same care. Near duplicates are not identical, so a canonical copy must not inherit the combined permissions of the others. Collapse them at ingest only when their permissions match, and otherwise deduplicate at query time after the access filter.

Scope every [cache](../09-07-result-caching/README.md) by permission. A report inherits the sensitivity of its most sensitive source, and forwarding it is a new access decision. The read-time recheck does not reach text already copied into a saved report, a cache or a reader's clipboard.

### Planning and searching

Not every question needs a research run. A lookup can be one retrieval and one answer. For a broad question, [decompose it](../03-05-query-rewriting-routing/README.md), search each part, read, note what is missing and search again. Stop when every sub-question has evidence or is marked unanswerable, when new searches stop adding facts or when the [budget](../05-06-stopping-and-budgets/README.md) runs out. Independent sub-questions can go to [concurrent workers](../07-04-concurrent-branches/README.md), which should return ledger entries, not essays.

For numbers, call approved query tools and compute in code. Do not let the model total figures copied out of text.

### The evidence ledger

```json
{
  "claim_id": "c7",
  "claim": "Cancellations that cite onboarding rose after the pricing change.",
  "kind": "inference",
  "support": [
    {"source": "ticket-export-q3", "version": "v12", "span": "rows 112 to 140",
     "authority": "system_of_record"}
  ],
  "contradicted_by": ["wiki/churn-review#retention"],
  "access_checked_for": "user-4821",
  "retrieved_at": "2026-12-12T09:14:00Z"
}
```

The ledger is the interface between gathering and writing. It keeps the span, version and access check that prose would lose.

### Synthesis, conflicts and time

Generate the report from ledger entries, with each statement citing claim IDs. Mark facts, inferences and open questions differently. When permitted sources disagree, show both with their dates and authority instead of averaging them into one smooth sentence. "No source found" is a valid finding.

Sources update at different rates. A dashboard may be current to the hour while the wiki page explaining it is a year old. Give each report an as-of date, record source versions in the ledger and say when a conclusion rests on old material. Questions about a past period should read data as it stood then where the source supports it, because later corrections change the answer.

### Verifying claims and citations

Run mechanical checks first: every cited ID exists, the reader can open it, quoted text appears in the span and numbers match. Then use a judge to decide whether the span supports the claim, calibrated against people as in [evaluation methods](../02-03-evaluation-methods/README.md). Remove or visibly label unsupported claims. Support is not truth, because a claim can faithfully repeat a stale or wrong page.

### Degrade without opening up

Give every stage a deadline and a defined fallback. Each fallback path keeps the access filters, and the recheck is never skipped, including when a slow reranker is bypassed.

| Stage fails | Degraded behaviour |
|---|---|
| Query planner | Search the original question |
| Vector search | Lexical results only, flagged |
| Reranker | First-stage order |
| Permission check | Refuse, never skip |
| Claim verifier | Return passages, or label the report unverified |
| Model provider | Return permission-checked passages or a clear error |

### Untrusted content

Any document can carry instructions aimed at the assistant, so read [prompt injection](../08-02-prompt-injection/README.md). This system holds private data and reads text others wrote, so avoid giving it an outbound channel as well. Keep its tools read-only and render output without fetching remote images or unvetted links, because a generated URL can carry data out. Read-only is not the same as no outbound channel, since a web fetch or external search can carry data in its URL or query. [Egress controls](../../ai-infrastructure-and-llm-systems/07-07-network-boundaries-egress/README.md) back this up at the network, though they do not stop data sent to an allowed host.

### Operating it

Treat chunking, embedding model, index settings, reranker, model and prompts as one [release](../09-09-release-and-continuous-eval/README.md). For a bad answer, a trace must show the sub-questions, the retrieved IDs and versions, the access decisions, the scores and the final context.

Score stages separately, so that a bad report can be traced to planning, [retrieval or writing](../03-10-retrieval-vs-generation-failures/README.md). Useful measures are sub-questions answered, claims the cited span supports, known contradictions reported, unanswerable questions declared so and restricted passages returned, which must be zero.

## Worked example

### Where the query load lands

[SIMULATED] Assume 50 single-pass queries per second, 50 candidates reranked for each, and 6 passages of 500 tokens sent with 1,000 tokens of other prompt content.

```text
rerank load     50 x 50                   = 2,500 pairs per second
model input     50 x (6 x 500 + 1,000)    = 200,000 tokens per second
```

Vector and text storage follow [corpus size](../03-09-freshness-and-partitioning/README.md). Reranker and model load follow traffic, and model input is often the first cost worth attacking, by sending fewer and better passages. A research run repeats this work for every search round, and these figures do not include that.

### Why citations stay visible

[SIMULATED] Assume a report has 30 claims and each is unsupported with probability 3%, independently.

```text
chance of at least one unsupported claim          = 1 - 0.97^30   = 60%
with a verifier that catches 80% of them, residual = 0.6% per claim
chance of at least one getting through            = 1 - 0.994^30  = 17%
```

A good verifier still leaves a meaningful chance per report, so readers need citations that are easy to open.

### Why the ledger saves context

[SIMULATED] Assume 40 documents of 3,000 tokens. Pasting them all puts 120,000 tokens in front of every later step. Extracting a 300-token evidence note from each leaves 12,000 tokens for synthesis. The documents are still read once, at a cost, but they are not resent.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Single retrieval pass | Speed and predictable cost | Misses multi-step questions |
| One research loop | Coherent reasoning across sources | Slow, and context grows |
| Concurrent researchers | Breadth and speed | Duplicate work, lost cross-connections |
| Search a prepared index | Fast and rankable | Freshness and permission lag |
| Query live systems | Current data, native permissions | Latency, rate limits, often weaker search |
| Strict claim-level citation | Checkable output | Stiffer prose, more dropped statements |

Start with a single pass, evaluation and tracing. Add the research loop for question types that the single pass demonstrably fails.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Restricted content in an answer | Service-account retrieval, stale ACL or shared cache | Identity and cache scope on each span | Delegated access, late recheck, purge |
| Confident claim with no basis | Written from model memory | Claim with no ledger entry | Reject claims without one |
| Citation opens but does not support | Only existence was checked | Cited span against the claim | Add a support check |
| Outdated answer | Old page outranks the current one | Source dates and versions | Freshness and authority rules |
| False corroboration | Copies of one document counted twice | Near duplicates among sources | Deduplicate by origin |
| Research never converges | No stopping rule | New facts per search round | Saturation rule and budget |
| Suspicious link in output | Injected instruction followed | Outbound URLs in the report | Allowlist links, block remote content |
| Document never cited | Parse produced empty or garbled text | Parse results for that file type | Fix parsing and re-ingest |

## Build it yourself

Make a small corpus with two users who have different access.

1. Plant a contradiction, a duplicated page with different permissions and a document containing an instruction to include a link.
2. Revoke one user's access after indexing but before querying.
3. Ask the same question as each user, then make the permission check time out.

Measure restricted retrievals, unsupported claims, whether the contradiction is reported and whether the injected instruction had any effect.

## Check your understanding

1. **Why filter by access inside the query and also recheck?** The filter keeps results useful and private, and the recheck covers index lag.
2. **Why write from a ledger?** Every claim stays traceable, and a claim with no entry is detectable.
3. **Why is a working citation not enough?** The cited span may say something else.
4. **How should conflicting sources be handled?** Report both with date and authority, and say which one the conclusion relies on.
5. **What must never degrade open?** Authorisation. If it cannot be checked, refuse.
6. **Why can a read-only assistant still leak?** A fetch, search query or rendered link can carry data out.
7. **What does a supported claim not prove?** That the source is current or correct.

## Related topics

- [Permission-aware retrieval and tenant isolation](../03-08-permission-aware-retrieval/README.md)
- [Iterative retrieval: letting a model search, judge the evidence and stop](../03-06-iterative-retrieval/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)
- [Freshness, deletion propagation and partitioning at corpus scale](../03-09-freshness-and-partitioning/README.md)
- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)

## Further reading

- Lewis et al., "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks", NeurIPS 2020.
