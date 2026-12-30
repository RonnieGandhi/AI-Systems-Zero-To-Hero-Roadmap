# Two-stage ranking with bi-encoders and cross-encoders

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

The passage that answers the question can be retrieved and still sit at rank 27, while only the top 5 reach the model. Sending 50 passages instead raises cost and buries the answer among near misses. Reranking spends a more accurate and more expensive model on a short candidate list to move the right passages to the top.

## Mental model

Retrieval is a funnel. A cheap scorer searches the whole corpus, then an expensive scorer reorders a few dozen or a few hundred candidates. The first stage sets the ceiling on recall, because a reranker cannot promote a document it never received. The second stage improves precision and order within that ceiling.

## How it works

### Why two kinds of encoder

A **bi-encoder** turns the query and each document into vectors separately. Document vectors are computed once at indexing time, so a query costs one encoding plus a nearest neighbour search. The price is that the two texts never see each other. All that the document can contribute is one fixed vector, built before the question existed.

A **cross-encoder** feeds the query and one document into the model together and outputs a relevance score. Attention can relate specific words across the two texts, which gives it a better chance of noticing a negation or a mismatched date. Nothing can be precomputed, so cost grows with the number of candidates and their length (Nogueira and Cho showed the approach with BERT).

```text
bi-encoder:     enc(query)  .  enc(doc)         doc side cached
cross-encoder:  model(query, doc) -> score      one forward pass per pair
late interaction (ColBERT):
  score = sum over query tokens of  max over doc tokens of sim
```

**Late interaction** (Khattab and Zaharia) stores a vector per token and compares them at query time. It keeps finer detail than one vector at the cost of a much larger index.

A language model can also rerank from a prompt, scoring one passage at a time or ordering a list. It accepts instructions such as "prefer current policy documents", costs more and can be sensitive to the order in which candidates are presented.

### Building the second stage

```python
from sentence_transformers import CrossEncoder

reranker = CrossEncoder(MODEL_NAME)

def rerank(query, candidates, keep=5):
    scores = reranker.predict([(query, c.title + "\n" + c.text) for c in candidates])
    ranked = sorted(zip(candidates, scores), key=lambda pair: pair[1], reverse=True)
    return ranked[:keep]
```

Four details decide whether it helps:

- **Candidate depth.** Choose how many to rerank from measured first-stage recall, not by habit.
- **Truncation.** A cross-encoder has a maximum input length shared by query and passage. Score chunks, or split long passages and take the maximum.
- **Score meaning.** Scores rank candidates for one query. They are not comparable across models and are usually uncalibrated across queries, so set a "nothing relevant" threshold only from labelled data.
- **Redundancy.** The top results may be five copies of one paragraph. Deduplicate, or use maximal marginal relevance (Carbonell and Goldstein), which picks each next item by relevance minus similarity to those already chosen.

Apply hard rules such as permissions and validity dates as filters before reranking, not as hopes about the score.

```mermaid
flowchart TB
    Q["Query"] --> H["First stage: filtered<br/>hybrid retrieval, top 100"]
    H --> F["Recheck permission<br/>and freshness"]
    F --> D["Deduplicate chunks"]
    D --> T{"Reranker available<br/>within deadline?"}
    T -->|"yes"| R["Cross-encoder scores"]
    T -->|"no"| B["Keep first stage order,<br/>flag degraded"]
    R --> M["Threshold and<br/>diversity selection"]
    M -->|"nothing above threshold"| A["Abstain or ask<br/>a clarifying question"]
    M --> C["Top passages to model"]
    B --> C
```

### Serving and combining scores

Load on a reranker is queries per second multiplied by candidates per query, so it is many times the request rate and grows with both. Batch pairs, group similar lengths to limit padding and set a deadline after which first-stage order is used. Scores can be cached by query text, chunk content hash and model version. Treat the reranker as a model dependency with its own version, rollout and capacity plan.

Relevance is rarely the only criterion. Recency, source authority or a verified flag can be combined with the rerank score by a simple rule or a small learned ranker. Keep the inputs in the trace so that you can say why a passage won. Where possible prefer a filter for absolute requirements, such as withdrawn documents, over a small penalty that a confident score can overcome.

## Worked example

[SIMULATED] Assume these first-stage recall values for your evaluation set and a cross-encoder that takes 40 ms per batch of 32 pairs, run sequentially.

```text
candidates k     recall at k     batches     rerank time
      10            0.70            1           40 ms
      50            0.86            2           80 ms
     100            0.90            4          160 ms
     200            0.91            7          280 ms
```

Going from 50 to 100 candidates buys 4 points of ceiling for 80 ms. Going from 100 to 200 buys 1 point for 120 ms. Where to stop depends on the latency budget. If recall at 200 is still poor, fix the first stage, chunking or the query, because no reranker can help.

## Trade-offs

| Approach | You gain | You pay |
|---|---|---|
| No reranker | Lowest latency and least to run | Precision limited by single vectors |
| Cross-encoder | Often clearly better ordering | Latency per candidate, serving capacity |
| Late interaction | Fine-grained matching at scale | Much larger index |
| Language model reranker | Custom criteria without training | Cost, latency, order sensitivity |
| Fine-tuned reranker | Fits your domain | Labels, hard negatives, retraining |

Add a reranker when evaluation shows relevant passages retrieved but ranked too low. If they are missing entirely, work on retrieval instead. Fine-tune using hard negatives taken from your own first stage, since random negatives teach little.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Reranking does not help | Relevant passage never retrieved | Recall at k before reranking | Improve first stage or raise k |
| Long documents rank low | Answer lies beyond the truncation point | Token length per pair | Rerank chunks and take the maximum |
| Top results are duplicates | Overlapping chunks or copied pages | Similarity among results | Deduplicate and diversify |
| Threshold rejects good queries | Uncalibrated scores | Score distribution by query type | Tune per type or drop the threshold |
| Tail latency spikes | Batch queueing on a shared model | Queue time against compute time | Cap k, set a deadline and fall back |
| Old policy outranks current | Model knows nothing of validity | Metadata of winners | Filter or boost on effective date |

## Build it yourself

Take fifty labelled queries over a small corpus.

1. Record recall at 5, 20 and 100 for first-stage retrieval.
2. Add a cross-encoder over different candidate depths and record precision at 5 and added latency.
3. Inject a failure: make the reranker slow or unavailable and verify the degraded path returns first-stage results within the deadline.
4. Add duplicated documents to the corpus and measure how much of the top 5 they take before and after deduplication.

## Check your understanding

1. **Why are bi-encoders fast?** Document vectors are computed once and only the query is encoded per request.
2. **Why are cross-encoders more accurate?** They read both texts together, so interactions between specific words can affect the score.
3. **What can reranking never fix?** A relevant document missing from the candidate set.
4. **Why not compare rerank scores across queries?** They are generally uncalibrated, so the same number can mean different things.
5. **How do you pick candidate depth?** From first-stage recall at different depths against the latency budget.
6. **Why deduplicate before the final cut?** Near copies waste context slots that should hold different evidence.

## Related topics

- [Embedding models, similarity geometry and re-embedding migrations](../03-03-embeddings-and-similarity/README.md)
- [Vector and hybrid search: approximate indexes, filtered queries and score fusion](../03-04-vector-and-hybrid-search/README.md)
- [Separating retrieval failures from generation failures: recall, groundedness and citations](../03-10-retrieval-vs-generation-failures/README.md)
- [Freshness, deletion propagation and partitioning at corpus scale](../03-09-freshness-and-partitioning/README.md)
- [Latency and unit economics measured per successful task](../09-08-latency-and-cost/README.md)

## Further reading

- Nogueira and Cho, "Passage Re-ranking with BERT", 2019.
- Khattab and Zaharia, "ColBERT: Efficient and Effective Passage Search via Contextualized Late Interaction over BERT", SIGIR 2020.
- Carbonell and Goldstein, "The Use of MMR, Diversity-Based Reranking for Reordering Documents and Producing Summaries", SIGIR 1998.
