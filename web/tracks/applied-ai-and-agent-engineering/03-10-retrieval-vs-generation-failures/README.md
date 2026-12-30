# Separating retrieval failures from generation failures: recall, groundedness and citations

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A retrieval augmented answer is wrong. The right document may never have been retrieved, it may have been retrieved and ignored, the source may be out of date or the model may have invented the claim. One end-to-end score cannot tell these apart, and each needs a different fix.

## Mental model

Evaluate the stages separately, then the chain. Retrieval asks whether the evidence arrived. Generation asks whether the answer used that evidence faithfully and addressed the question. **Groundedness** means supported by the provided sources, which is not the same as **correct**: an answer can faithfully repeat a stale page.

## How it works

### The evaluation set

Each case needs a query, the facts a good answer must contain and the evidence that supports them. Tag cases by type: single fact, multi-document, unanswerable, time sensitive and permission restricted. Label evidence as document and passage span, not only chunk id, so labels survive a change of chunking.

Real queries from logs are the most representative. Questions generated from documents are cheap for bootstrapping but tend to reuse the source wording, which flatters retrieval.

### Retrieval metrics

```text
recall@k     relevant passages in top k / all relevant passages
precision@k  relevant passages in top k / k
MRR          mean over queries of 1 / rank of the first relevant result
DCG@k        sum over ranks i of rel_i / log2(i + 1)
nDCG@k       DCG@k / DCG@k of the ideal ordering
```

Recall at the number of passages you actually send is the one that bounds answer quality. MRR and nDCG describe ordering. Unjudged documents usually count as irrelevant, so a new retriever that finds good unlabelled passages looks worse than it is. Review its top results and extend the labels.

### Generation metrics

- **Groundedness**: split the answer into claims and check each against the retrieved text. Report supported claims over total claims.
- **Answer relevance**: whether the answer addresses the question asked.
- **Correctness**: whether it contains the required facts and nothing that contradicts them.
- **Citation accuracy**: whether each cited passage supports the sentence citing it.
- **Abstention**: unanswerable cases should be declared unanswerable, and answerable ones should not be refused.

```mermaid
flowchart TB
    W["Wrong answer"] --> R{"Evidence in the<br/>retrieved passages?"}
    R -->|"no"| I{"Evidence in<br/>the index?"}
    I -->|"no"| G["Ingestion or freshness gap"]
    I -->|"yes"| S["Retrieval: query, filters,<br/>chunking or ranking"]
    R -->|"yes"| F{"Claims supported<br/>by passages?"}
    F -->|"no"| H["Generation: unsupported claims"]
    F -->|"yes"| C{"Sources themselves<br/>right and current?"}
    C -->|"no"| D["Content problem"]
    C -->|"yes"| Q["Answered a different question<br/>or missed a required fact"]
```

### Isolating a stage

Run the generator with the **gold passages** supplied directly, bypassing retrieval. If answers are still wrong, the problem is the prompt or model. Then add distractor passages and see how quickly quality falls, which shows how much precision the generator needs from retrieval. In the other direction, changes to chunking, embeddings or ranking can be compared on retrieval metrics alone, which is cheap and involves no generation sampling noise.

Report every metric by case type. An overall score can rise while permission cases or multi-document cases get worse. Permission cases are not a quality metric at all: any retrieved passage the test user may not see is a failed build.

### Model judges

A language model can grade groundedness and relevance at scale, and frameworks such as RAGAS (Es et al.) package such metrics. Make the judge do one narrow task per call with a structured verdict and the evidence it used. Then **validate the judge**: compare it with human labels on a sample, report chance-corrected agreement and repeat when the judge model or prompt changes. Judges can favour longer answers and their own style, and text in a passage can influence them.

Use code wherever possible: citation ids exist, required numbers match, forbidden phrases are absent. The [evaluation methods](../02-03-evaluation-methods/README.md) notes compare these options.

## Worked example

[SIMULATED] A query has 3 relevant passages. The top 5 results contain relevant ones at ranks 2 and 4.

```text
recall@5     = 2 / 3                                  = 0.67
precision@5  = 2 / 5                                  = 0.40
reciprocal rank = 1 / 2                               = 0.50
DCG@5        = 1/log2(3) + 1/log2(5) = 0.631 + 0.431  = 1.062
ideal DCG@5  = 1 + 0.631 + 0.500                      = 2.131
nDCG@5       = 1.062 / 2.131                          = 0.50
```

[SIMULATED] Why raw agreement misleads. A human and a judge each mark 90% of claims as supported and agree on 90% of claims.

```text
chance agreement = 0.9 x 0.9 + 0.1 x 0.1 = 0.82
Cohen's kappa    = (0.90 - 0.82) / (1 - 0.82) = 0.44
```

Nine in ten sounds strong. Corrected for chance it is moderate, and the disagreements sit on the rare unsupported claims you care about most.

[SIMULATED] Precision of a score from n independent cases, assuming a true pass rate of 0.8.

```text
95% half-width = 1.96 x sqrt(p x (1 - p) / n)

n =   50   ->  plus or minus 11 points
n =  200   ->  plus or minus  5.5 points
n = 1000   ->  plus or minus  2.5 points
```

A three point gain on fifty cases is well inside the noise. Compare systems on the same cases, pair by pair, as in [prompt versioning](../01-05-prompt-release-units/README.md), and keep slices large enough to say something about them.

## Trade-offs

| Method | You gain | You pay |
|---|---|---|
| Code checks | Fast, repeatable, free to rerun | Only mechanical properties |
| Model judge | Scales to semantic properties | Bias, cost, needs calibration |
| Human review | Best judgement and new failure types | Slow, inconsistent without a rubric |
| Real queries | Representative | Labelling effort, privacy handling |
| Synthetic queries | Quick coverage | Optimistic, narrow phrasing |
| Online signals | Real behaviour | Noisy and delayed |

Run code checks and retrieval metrics on every change, judge metrics on the suite before release and human review on a sample of production traffic.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Recall drops after re-chunking | Labels tied to old chunk ids | Label mapping | Label spans and map at run time |
| High groundedness, users report errors | Sources stale or wrong | Source dates on cited passages | Fix content and add freshness cases |
| Scores high, unanswerable questions invented | No negative cases | Share of unanswerable items | Add them and track abstention |
| Metrics jump between runs | Judge or model sampling | Repeat variance on fixed inputs | Pin judge, repeat and report spread |
| Offline good, online poor | Set unlike real traffic | Query types in logs against the set | Sample failures into the set |
| Better retriever scores lower | Incomplete judgements | Unlabelled results in top k | Pool results and relabel |

## Build it yourself

Create forty cases over a small synthetic corpus, a quarter of them unanswerable.

1. Compute retrieval metrics with a script and groundedness with a claim-level judge.
2. Label sixty claims yourself and compute agreement with the judge.
3. Inject failures: delete one source document, add an outdated duplicate with a different figure and remove the instruction to cite. Check that each shows up in a different metric.
4. Change chunk size and confirm your labels still resolve.

## Check your understanding

1. **What does recall at k bound?** The answers that can possibly be grounded, since missing evidence cannot be used.
2. **Can an answer be grounded and wrong?** Yes, when the source is outdated or mistaken.
3. **Why include unanswerable questions?** Otherwise a system that always answers looks perfect.
4. **Why validate a model judge?** It has its own error rate and biases, which otherwise become your metric.
5. **Why can unjudged documents distort comparisons?** They are scored as irrelevant even when useful.
6. **Which metric reflects ordering?** MRR and nDCG.

## Related topics

- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)
- [Evaluation sets built from requirements, failures, exploration and production traffic](../02-02-evaluation-datasets/README.md)
- [Code, model and human graders, and calibrating a judge against people](../02-03-evaluation-methods/README.md)
- [Two-stage ranking with bi-encoders and cross-encoders](../03-07-reranking/README.md)
- [Freshness, deletion propagation and partitioning at corpus scale](../03-09-freshness-and-partitioning/README.md)

## Further reading

- Lewis et al., "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks", NeurIPS 2020.
- Järvelin and Kekäläinen, "Cumulated Gain-Based Evaluation of IR Techniques", ACM Transactions on Information Systems, 2002.
- Es et al., "RAGAS: Automated Evaluation of Retrieval Augmented Generation", EACL 2024 system demonstrations.
- Cohen, "A Coefficient of Agreement for Nominal Scales", Educational and Psychological Measurement, 1960.
