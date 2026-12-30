# Embedding models, similarity geometry and re-embedding migrations

> Study notes · Applied AI & Agent Engineering · Chapter 3: Knowledge Infrastructure. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

"The refund was approved" and "the refund was not approved" can land close together in embedding space, while a search for an exact error code returns passages that merely discuss errors. Swap in a different embedding model with the same vector size without rebuilding the index and search returns nonsense without raising an error. Knowing what a vector does and does not encode prevents all three surprises.

## Mental model

An embedding model maps a piece of text to a fixed-length vector so that texts the training process treated as related end up near each other. "Near" therefore means "similar in the way this model learned", which is not the same as true, relevant or equivalent. Vectors from different models live in unrelated spaces and cannot be compared. Preprocessing changes within one model also move the vectors, so version them with the model.

## How it works

### From text to vector

The text is tokenised, encoded by a transformer and reduced to one vector by pooling, for example by averaging token vectors or taking a designated token. Many models then normalise it to unit length. Retrieval models are usually trained contrastively: pull a query towards its correct passage and push it away from others.

```text
loss = -log( exp(sim(q, d+) / t) / sum over candidates d of exp(sim(q, d) / t) )
d+ = the matching passage, t = temperature
```

Some models are **asymmetric** and expect a different prefix or instruction for queries than for documents. Omitting it degrades results without any failure, so follow the model's documentation exactly.

### Similarity measures

```text
dot(a, b)    = sum of a_i x b_i
cosine(a, b) = dot(a, b) / (|a| x |b|)
L2(a, b)     = sqrt( sum of (a_i - b_i)^2 )

for unit vectors:  L2(a, b)^2 = 2 - 2 x cosine(a, b)
```

For normalised vectors all three give the same ranking and the dot product is cheapest. For unnormalised vectors they can disagree, because the dot product rewards length:

```text
q = (1, 0)    a = (3, 4)       b = (0.9, 0.1)

dot:     a = 3.00    b = 0.90    ->  a ranks first
cosine:  a = 0.60    b = 0.99    ->  b ranks first
```

Use the metric the model was trained for and configure the index to match. Treat scores as ranking signals. A value of 0.8 is not a probability and a threshold chosen for one model or corpus does not transfer.

```mermaid
flowchart LR
    subgraph ingest["Indexing path"]
        D["Documents"] --> C["Chunk and add<br/>title context"]
        C --> E1["Embed as document<br/>(model version v1)"]
        E1 --> I[("Vector index<br/>tagged v1")]
    end
    subgraph serve["Query path"]
        Q["Query"] --> E2["Embed as query<br/>(same model version v1)"]
        E2 --> S["Nearest neighbour search"]
    end
    I --> S
    S --> R["Candidate chunks"]
    E2 -.->|"version mismatch"| X["Reject the query"]
```

### What gets lost

One vector summarises the whole input, so detail competes for space. Expect weak handling of negation, exact identifiers, numbers, dates and rare names. Long passages covering several topics produce a blurred average. Each model also has a maximum input length, and text beyond it may be cut off silently.

**Chunking** is therefore part of representation. Split on document structure, keep each chunk about one thing, prepend the title or heading path so a fragment is interpretable alone and record offsets so the answer can cite the source. Small chunks match precisely and lack context. A common compromise is to search small chunks and pass their parent section to the model.

### Dimensions and compression

More dimensions can carry more distinctions and always cost more memory and compute. Matryoshka representation learning (Kusupati et al.) trains vectors whose leading components remain useful when truncated. Scalar (int8) and binary quantisation shrink storage further, usually with a second pass that rescores the top candidates using higher precision. Truncate only models trained for it, and renormalise afterwards.

```python
import numpy as np

def normalise(x):
    return x / np.linalg.norm(x, axis=-1, keepdims=True)

def top_k(query, matrix, k):
    scores = matrix @ query                       # rows already normalised
    idx = np.argpartition(-scores, k - 1)[:k]
    return idx[np.argsort(-scores[idx])]
```

This exact search is the right baseline. Approximate indexes are measured against it.

### Choosing and operating a model

Compare candidates on your own data: a labelled set of queries with their relevant passages, split by type such as paraphrase, identifier, multilingual and negation. Exact search over a sample of the corpus is enough for this comparison and removes the index from the result. Include plenty of plausible distractors, because recall measured on a tiny collection is far easier than on the real one.

When a general model misses your domain's vocabulary, fine-tuning on query and passage pairs can help. The most useful negatives are passages the current model ranks highly but which are wrong. A fine-tune that changes how documents are encoded creates a new embedding space, so plan for a full re-embedding.

At ingestion time, batch texts of similar length to reduce padding, key a cache on model id plus content hash so unchanged chunks are not recomputed, and keep the source text so you can always rebuild. Embeddings are not anonymisation: they are derived from the content, can leak information about it and belong under the same access and deletion rules.

## Worked example

[SIMULATED] Raw vector storage for 10 million chunks, before index structures and metadata.

```text
1024 dimensions, float32   10,000,000 x 4,096 bytes = 40.96 GB
1024 dimensions, int8      10,000,000 x 1,024 bytes = 10.24 GB
1024 dimensions, binary    10,000,000 x   128 bytes =  1.28 GB
 256 dimensions, float32   10,000,000 x 1,024 bytes = 10.24 GB
```

Two options give the same size and different quality. Only recall measured on your queries can choose between them.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| More dimensions | Potentially finer distinctions | Memory, latency |
| Quantised vectors | Much smaller index | Recall loss, rescoring step |
| Hosted embedding model | No serving work | Data leaves your boundary, retirement risk |
| Self-hosted model | Version control | GPU or CPU capacity and operations |
| Domain fine-tuning | Better matches on your jargon | Labelled pairs and re-embedding |
| Small chunks | Precise matches | More vectors, missing context |

Public leaderboards such as MTEB help shortlist models. Decide with your own queries and documents.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Results turn random after a release | Query and index models differ | Model id stored with vectors | Block mismatches and migrate with a second index |
| Exact codes or names missed | Dense vectors blur rare tokens | Whether the term is in the right chunk | Add [keyword search](../03-04-vector-and-hybrid-search/README.md) |
| Opposite statements retrieved | Negation weakly encoded | Pairs differing by one word | Rerank and let the model read the text |
| Later parts of documents never found | Input truncation | Chunk token counts against the limit | Chunk before embedding |
| Odd ranking after enabling an index | Metric mismatch | Index metric and normalisation | Align with the model |
| Weak results for some languages | Model coverage | Recall by language | Multilingual model |

## Build it yourself

Index a few hundred synthetic support articles and write fifty queries with known answers.

1. Use exact search and record recall at 1, 5 and 20.
2. Add pairs that differ only by negation, a version number or an error code, and see which are confused.
3. Inject a failure: embed queries with a different model or drop the query prefix, then detect it from metrics alone.
4. Quantise to int8 and binary and measure recall with and without rescoring.

## Check your understanding

1. **What does closeness between two embeddings mean?** They are similar under what the model learned, not necessarily equivalent or relevant.
2. **When do cosine and dot product rank identically?** When the vectors are normalised to unit length.
3. **Why can vectors from two models not be mixed?** Their coordinate spaces are unrelated.
4. **Why does chunking affect retrieval?** One vector has to summarise the chunk, so mixed topics blur it and fragments lose context.
5. **What is the baseline for judging an approximate index?** Exact nearest neighbour search over the same vectors.
6. **Why is a fixed score threshold fragile?** Score distributions differ by model, corpus and query type.

## Related topics

- [Vector and hybrid search: approximate indexes, filtered queries and score fusion](../03-04-vector-and-hybrid-search/README.md)
- [Two-stage ranking with bi-encoders and cross-encoders](../03-07-reranking/README.md)
- [Response, semantic and retrieval caches: correctness and invalidation](../09-07-result-caching/README.md)
- [Freshness, deletion propagation and partitioning at corpus scale](../03-09-freshness-and-partitioning/README.md)

## Further reading

- Reimers and Gurevych, "Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks", EMNLP 2019.
- Karpukhin et al., "Dense Passage Retrieval for Open-Domain Question Answering", EMNLP 2020.
- Kusupati et al., "Matryoshka Representation Learning", NeurIPS 2022.
- Muennighoff et al., "MTEB: Massive Text Embedding Benchmark", EACL 2023.
