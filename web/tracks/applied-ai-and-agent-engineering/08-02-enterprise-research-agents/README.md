# Enterprise knowledge, research and information-synthesis agents

> Study notes · Applied AI & Agent Engineering · Chapter 8: Real-World Agentic Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A research agent asked why churn rose last quarter reads wikis, tickets and dashboards and returns a confident report. It can fail in two ways that look like success: it uses a document the reader has no right to see, or it states something that no source supports. Permission enforcement and claim-level provenance are the invariants, and both have to hold before any prose is written.

## Mental model

A research run has four stages: plan the sub-questions, gather evidence into a ledger, write from the ledger and verify the claims. The model writes from what is in the ledger, not from what it remembers. Every claim points to a span of a source that this particular reader may see.

## How it works

### Permission-aware retrieval

Search under the requesting user's identity, not a broad service account, as described in [agent identity and governance](../08-07-agent-identity-governance/README.md). Apply access filters inside the query rather than after ranking, because filtering afterwards returns too few results and can leak the existence of documents. Access lists copied into an index lag behind the source system, so check again against the source before any text from a document, snippets included, reaches the model. Scope every [cache](../07-02-caching-strategies/README.md) by permission.

The report inherits the sensitivity of its most sensitive source. Forwarding it to someone else is a new access decision.

### Planning and iterative search

[Decompose the question](../02-05-query-rewriting-routing/README.md), search each part, read, note what is missing and search again. Stop when every sub-question has evidence or is marked unanswerable, when new searches stop adding facts or when the [budget](../03-08-stopping-and-budgets/README.md) runs out. Independent sub-questions can go to [parallel researchers](../04-03-parallel-agents-subagents/README.md), which should return ledger entries and not essays. Retrieval quality at scale is its own problem, covered in [RAG over millions of documents](../02-10-rag-over-millions/README.md).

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

### Synthesis and conflicts

Generate the report from ledger entries, with each statement citing claim IDs. Mark facts, inferences and open questions differently. When sources disagree, show both with their dates and authority instead of averaging them into one smooth sentence. "No source found" is a valid finding.

### Verification

Run mechanical checks first: every cited ID exists, the reader can open it, quoted text appears in the span and numbers match. Then use a judge to decide whether the span actually supports the claim, calibrated as in [evaluation methods](../06-03-evaluation-methods/README.md). Unsupported claims are removed or visibly labelled.

```mermaid
flowchart TB
    U["Question and user identity"] --> P["Plan sub-questions"]
    P --> S["Search and read"]
    S --> A{"Access check<br/>for this user"}
    subgraph sources["Source systems (content is untrusted)"]
        D["Documents and tickets"]
        T["Approved data queries"]
    end
    A -->|"allowed"| D
    A -->|"allowed"| T
    A -->|"denied"| Z["Leave it out"]
    D --> L["Evidence ledger"]
    T --> L
    L --> G{"Gaps left and budget left?"}
    G -->|"yes"| S
    G -->|"no"| W["Write from the ledger"]
    W --> V{"Each claim supported<br/>and readable?"}
    V -->|"no, one revision then drop"| W
    V -->|"yes"| R["Report with citations"]
```

### Time and reproducibility

Sources update at different rates. A dashboard may be current to the hour while the wiki page explaining it is a year old. Give every report an as-of date, record the version and date of each source in the ledger and say when a conclusion rests on old material. Questions about a past period should read data as it stood then where the source supports it, because later corrections change the answer. Keeping the ledger alongside the report lets someone check the reasoning after the sources have moved on, subject to the same access rules as the originals.

### Evaluating the whole run

Score the stages separately, so that a bad report can be traced to planning, retrieval or writing. Useful measures are the share of sub-questions answered, the share of claims the cited span supports, whether known contradictions are reported, whether unanswerable questions are declared unanswerable and the number of restricted documents retrieved, which must be zero. Build the reference questions as described in [evaluation datasets](../06-02-evaluation-datasets/README.md).

### Untrusted content and data exfiltration

Any document can carry instructions aimed at the agent, so read [prompt injection and untrusted content](../06-05-prompt-injection/README.md). A research agent holds sensitive data and reads untrusted text, so avoid giving it an outbound channel as well. Keep its tools read-only and render output without fetching remote images or unvetted links, because a generated URL can carry data out. Read-only is not the same as no outbound channel, since a web fetch or an external search can also carry data in its URL or query. [Egress controls](../../ai-infrastructure-and-llm-systems/07-07-network-boundaries-egress/README.md) back this up at the network.

## Worked example

### Why per-claim checking matters

[SIMULATED] Assume a report has 30 claims and each is unsupported with probability 3%, independently.

```text
chance of at least one unsupported claim          = 1 - 0.97^30   = 60%
with a verifier that catches 80% of them, residual = 0.6% per claim
chance of at least one getting through            = 1 - 0.994^30  = 17%
```

Even a good verifier leaves a meaningful chance per report, so citations must stay visible and easy to open.

### Context budget

[SIMULATED] Assume 40 documents of 3,000 tokens. Pasting them all puts 120,000 tokens in front of every later step. Extracting a 300-token evidence note from each leaves 12,000 tokens for synthesis. The documents are still read once, but they are not resent.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| One agent loop | Coherent reasoning across sources | Slow, and context grows |
| Parallel researchers | Breadth and speed | Duplicate work and lost cross-connections |
| Search a prepared index | Fast, rankable | Freshness and permission lag |
| Query live systems | Current data and native permissions | Latency, rate limits and weak search |
| Strict claim-level citation | Checkable output | Stiffer prose and more dropped statements |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Restricted content in an answer | Retrieval ran as a service account, or a shared cache | Identity on each retrieval span | User-delegated access and scoped caches |
| Confident claim with no basis | Written from model memory | Claim with no ledger entry | Require a ledger entry for every claim and reject the rest |
| Citation opens but does not support the claim | Only existence was checked | Cited span against the claim | Add a support check |
| Outdated answer | An old page outranks the current one | Source dates and versions | Freshness and authority rules |
| False corroboration | Copies of one document counted twice | Near-duplicate sources | Deduplicate by origin |
| Research never converges | No stopping rule | New facts per search round | Saturation rule and budget |
| Output contains a suspicious link | Injected instruction followed | Outbound URLs in the report | Allow-list links, block remote content |

## Build it yourself

Make a small corpus with two users who have different access.

1. Plant a contradiction, a duplicated page and a document containing an instruction to include a link.
2. Remove one user's access after indexing but before querying.
3. Ask the same question as each user.

Measure restricted retrievals, unsupported claims, whether the contradiction is reported and whether the injected instruction had any effect.

## Check your understanding

1. **Why filter by access inside the query?** Filtering after ranking shrinks results unpredictably and risks exposing restricted material.
2. **Why check permissions again at read time?** The index may be behind the source system.
3. **Why write from a ledger?** It makes every claim traceable and keeps unsupported material out.
4. **Why is a working citation not enough?** The cited span may say something else.
5. **How should conflicting sources be handled?** Report both with date and authority, and say which one the conclusion relies on.
6. **Why deny the agent an outbound channel?** Injected text could otherwise use it to send data out.

## Related topics

- [Designing and operating RAG over millions of documents](../02-10-rag-over-millions/README.md)
- [RAG evaluation: recall, precision, relevance and groundedness](../02-08-rag-evaluation/README.md)
- [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md)
- [Enterprise agent identity, governance and lifecycle management](../08-07-agent-identity-governance/README.md)
- [Parallel agents, subagents and delegated execution](../04-03-parallel-agents-subagents/README.md)

## Further reading

- Lewis et al., "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks", NeurIPS 2020.
