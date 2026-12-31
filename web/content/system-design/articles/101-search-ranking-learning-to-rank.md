You have 100 billion documents, 200 milliseconds and ten slots on a page. No single model can do that, so search ranking is a funnel, and the interview is about what each stage may spend and how you learn from clicks without fooling yourself.

> **The answer in 30 seconds.** Retrieve about 10,000 candidates with keyword and vector search in parallel. Cut them to 100 with a cheap tree model, reorder those with a neural model, then apply business rules and return 10. Log what you showed, correct clicks for position, and ship new models in steps.

## Functional requirements

1. Return the 10 most relevant documents for a text query.
2. Find exact terms and also paraphrases of them.
3. Personalise lightly using language, location and history.
4. Learn from clicks, dwell time and human judgements.
5. Roll a new ranking model out, and back, without a code deploy.

**Out of scope:** crawling, building the index, and ads. Crawling and indexing belong to [the search engine problem](/system-design/problems/12-search-engine).

**Ask before designing:** how large is the corpus, what is the whole latency budget, and do you have human relevance grades or only clicks?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | p99 under 200 ms end to end | A time budget per stage |
| Throughput | 100,000 queries per second | Cheap stages do almost all the work |
| Freshness | Index within 1 hour, model daily | Two separate pipelines |
| Quality | No release with worse NDCG@10 | An offline gate before any traffic |
| Availability | Degrade, never fail the query | A fallback for every model |

NDCG@10 scores the top ten against human grades and gives more weight to the higher positions.

## Capacity estimates

Take 100,000 queries per second and 100 billion documents.

| Estimate | Working | So what |
|---|---|---|
| Coarse scoring | 100K × 10,000 = 1 billion scores per second | Use a tree model, on the index machines |
| Neural scoring | 100K × 100 = 10 million pairs per second | About 2,000 GPUs at 5,000 pairs each |
| Neural at 500 | 100K × 500 = 50 million pairs per second | 10,000 GPUs, so do not |
| Impression logs | 100K × 10 × 86,400 = 86 billion rows a day at most | Sample before training |

The GPU rate is an assumption you should state. The sentence worth saying aloud: **the number of documents that reach the expensive model sets the bill and the latency.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Document | Text, embedding, static features | Term or vector, in an index shard |
| User features | Language, interests, recent history | `user_id` in a feature store |
| Impression | What was shown, where, with which features and model | `request_id`, the training truth |
| Feedback | Click or dwell on one result | `request_id` + `doc_id` |
| Judgement | A human grade from 0 to 4 | Query + `doc_id` |
| Model | Weights and the feature version it expects | Model version |

```
Index shard (one slice of documents, replicated)
  term      -> postings (doc_id, term frequency, block max score)
  vectors   -> approximate nearest neighbour graph
  doc_id    -> text, static features (popularity, spam, age)

Feature store
  user_id   -> language, interests, last queries

Event log, immutable
  impressions (request_id, position, doc_id, query, features[],
               model_version, feature_version, index_version,
               retrieval_source, experiment, exploratory)
  feedback    (event_id, request_id, doc_id, type, dwell_ms)
```

Document features such as popularity and spam score live **inside the index shard**, next to the document. Fetching them over the network for 10,000 candidates on every query is not possible at this rate.

## API design

```
GET  /v1/search?q={text}&cursor={c}
     returns request_id, results[{doc_id, position}]
POST /v1/feedback   {event_id, request_id, doc_id, type, dwell_ms}
```

The browser does not send the position, model or experiment. Training looks them up from the impression stored under `request_id`, so a client cannot invent them. `event_id` removes duplicate clicks on retry. Feedback is fire and forget, and must never slow a search.

## High-level design

### One big model or a funnel?

| | One strong model on everything | Funnel of cheap to costly stages |
|---|---|---|
| Quality | Best in theory | Close, if retrieval finds the right documents |
| Cost per query | 100 billion model calls | About 10,000 cheap and 100 costly |
| The risk | Cannot be built | A good document dropped early is gone for ever |

**My advice:** the funnel, always. Then spend your attention on the risk in the last row. Measure Recall@10K (how many of the known good documents survive retrieval) separately from final ranking quality, because no ranker can restore a document it never saw.

> The general shape of retrieve then rank is in [Search and Ranking](/system-design/playbooks/retrieval-and-ranking).

### Draw this

```board
group green Serving path: client api shards neural
group purple Learning loop: train rollout

client [0,0] white: Client | query and clicks
api [1,0] white: Search API | rewrites query | holds the deadline
shards [2,0] green: Index shards | BM25 and vector search | tree model cuts to 100
neural [3,0] blue: Neural ranker | cross encoder on GPUs | orders top 100
rules [3,1] white: Business rules | diversity, safety | returns 10
feats [1,1] yellow: Feature store | user and query features
log [0,1] purple: Impression log | shown, position, features
train [0,2] blue: Training | debiased clicks + grades
rollout [1,2] red: Staged rollout | shadow, interleave, canary

client -> api
api -> shards
shards -> neural
neural -> rules
api -> feats
api ..> log
log ..> train
train ..> rollout
rollout ..> shards: new model
```

Build it up in this order:

1. **Keyword search** with BM25, the classic term-matching score, over sharded indexes.
2. **Rank better:** a tree model using document and query features.
3. **Catch paraphrases:** add vector search beside BM25 and merge by `doc_id`.
4. **Understand text:** a neural model on the last 100 only.
5. **Learn:** log impressions, train, and release in steps.

### One query, end to end

1. The API corrects spelling, finds the language and embeds the query. It reads the user's features once.
2. It sends the terms, the vector and those features to every shard of the first tier.
3. Each shard runs both searches, scores its share of the candidates (about 50 of the 10,000) with the tree model and returns at most 100.
4. The API merges those lists into a global top 100 and fetches their text.
5. The neural model scores 100 query and document pairs.
6. Rules remove disallowed results, limit repeats from one site and return 10.
7. The impression is logged with features and versions. A click arrives later and is joined by `request_id`.

## Deep dives

### How do you fit in 200 ms?

**The obvious approach** gives each team a target for its own box. It breaks because nobody owns the sum, and five boxes that each "usually take 60 ms" miss 200 ms on any bad day.

**Instead**, write the budget for the path the query actually walks.

```diagram
query rewrite  10 ms
   |
BM25 search  ---+
vector search --+-- in parallel, then tree model   80 ms
   |
merge shard results + fetch text for 100           20 ms
   |
neural ranker on 100 pairs                         60 ms
   |
business rules and response                        10 ms
                                          total   180 ms, 20 ms spare
```

These numbers are targets to verify with load tests. Stage p99s do not add exactly, but you have little room.

The API passes the **remaining** deadline to each call. Every stage has a cheaper exit: skip vector search, answer with the shards that replied, or return the tree model's order. That trade is deliberate, since a slightly worse page beats a timeout.

**What fails next** is the GPU queue. At 5,000 pairs a second, 100 pairs take 20 ms of one GPU. Batching requests together raises throughput, but waiting to fill a batch eats budget, so cap the wait at a few milliseconds. When the queue still grows, rerank 50 instead of 100.

### How do you search 100 billion documents?

**The obvious approach** splits the index by document and asks every shard. At 50 million documents per shard that is 2,000 shards, so 100,000 queries become 200 million shard requests a second.

**Instead**, tier the index. Put the popular, high-quality 10% in a first tier that every query searches, 200 shards. Visit the long tail only when the first tier returns too few strong results.

Inside a shard:

- **BM25** walks the posting lists and skips blocks that cannot beat the current worst result (the WAND family of algorithms), so it need not score every match.
- **Vector search** walks an approximate neighbour graph or a few clusters. It may miss some true neighbours, which is why you measure recall.
- **The tree model** scores the merged candidates using features stored beside each document.

Every shard uses the same model, so merging the shard lists gives exactly the global top 100 of what was scored. The 10,000 candidates are a total across 200 shards, about 50 each, so no shard sends a large list.

**What fails next** is stragglers. Even if each shard is slow only 1% of the time, a query touching 200 shards hits at least one slow shard about 87% of the time. So send a second copy of a late request to another replica after, say, the 95th percentile, and stop waiting at the deadline.

> See [Vector Search](/system-design/core-concepts/35-vector-embeddings-and-ann-search) and [Inverted Index](/system-design/core-concepts/40-search-and-inverted-index-fundamentals).

### Can you train on clicks?

**The obvious approach** treats clicked results as relevant and the rest as not. It breaks because position 1 gets clicked since people see it. The model learns to repeat its own order.

**Instead**, use **inverse propensity scoring**. Estimate how likely each position is to be looked at, then weight a click by one over that:

```
weight = 1 / max(seen[position], 0.1)        # clipped
seen[1] = 1.0   →  weight 1
seen[5] = 0.2   →  weight 5
```

- **Get the estimate** by swapping neighbouring results for a small slice of traffic. Guessing it from ordinary clicks mixes up position with relevance.
- **Clip large weights**, or one rare click dominates training.
- **Read dwell time.** A click followed by a quick return is a complaint, not a vote.

A missing click is not proof of irrelevance, and clickbait earns clicks. Keep human grades as an independent check.

**What fails next** is the new document. It has no clicks, so a click-heavy model buries it, so it never gets any. Give the model signals that exist on day one (text match, embedding similarity, source quality). Then reserve a small share of slots for exploration, mainly on rare queries, and mark the impression as exploratory.

### How do you stop training and serving from disagreeing?

**The obvious approach** logs only query, document and click, then rebuilds features at training time. Today's popularity count already includes the click you are trying to predict, so the model looks excellent offline and fails live.

**Instead**, **log the feature values you served** with each impression, and train from those. At 86 billion rows a day you cannot keep them all, so sample whole requests. Keeping 1% still leaves 860 million rows a day, and keeping all ten results of a request preserves the comparisons pairwise training needs.

Two more guards:

- Each model names the feature version it expects, and serving refuses a mismatch.
- A new feature is backfilled with the value **as it was at impression time**, or it is logged for a few weeks before any model uses it.

**What fails next:** the logger breaks for one country and the model quietly forgets that country. Nothing errors. Compare row counts, click rates and feature distributions per segment before every training run, and block the run when they jump. A [feature store](/system-design/problems/99-ml-feature-store) helps, but it does not do this for you.

### How do you ship a new model?

**The obvious approach** releases whatever has the best offline score. Offline grades cover a small, older set of queries, so a gain there can be a loss live.

| Step | Traffic | What it catches |
|---|---|---|
| Offline NDCG@10 and Recall | None | A worse model |
| Shadow | Live queries, results discarded | Latency, errors, odd features |
| Interleaving | One page mixes both rankers | Which order users prefer |
| Canary | 1% | Real damage to clicks and abandonment |
| Ramp | 5%, 25%, 100% | Problems that need volume |

Interleaving lets the two rankers take turns picking, like choosing teams:

```
while page not full:
    coin decides who picks first this round
    each ranker adds its best result not already shown, tagged with its name
credit each click to the ranker that picked that result
```

It compares two models with less traffic than a normal A/B test, because each user judges both. It does not tell you how large the gain is, so the canary is still needed.

Rollback is a config change that points back to the previous model, which stays loaded. Set the triggers before you start: satisfied-click rate, error rate and p99.

**What fails next:** a model and an index built at different times. Version them together and refuse a mismatch at load.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Neural ranker slow or down | Slightly worse order | Return the tree model's order |
| Ranking models fail | Plainer results | BM25 order, safety filters still on |
| Vector index down | Fewer paraphrase matches | BM25 only |
| Feature store down | Less personal results | Default features |
| A shard replica dies | Nothing | Other replicas serve, hedged requests cover |
| All replicas of a shard die | Some documents missing | Answer partially, rebuild from the indexer |
| Feedback pipeline lags | Nothing at first | Keep the current model, do not train on a half day |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Keyword plus vector retrieval | Exact terms and paraphrases | Two indexes to keep in step |
| Neural ranker on 100, not 500 | Latency and far fewer GPUs | Some good documents ranked 101 or lower |
| Tiered index | A tenth of the fan-out | Rare documents found only on the second pass |
| Training on clicks | Cheap labels at huge volume | Bias you must keep correcting |
| Daily retraining | A stable, testable release | Slow reaction to breaking news |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "We use a transformer to rank the documents" | Say how many documents reach it and what that costs |
| "Click-through rate is our label" | Correct for position, and check against human grades |
| "The feature store serves all features" | Document features sit in the shard, user features are fetched |
| "We A/B test the new model" | Gate offline, shadow, then expose a little traffic |
| "If ranking fails we return an error" | Fall back to the cheaper order |

**How deep to go:** with one to two years of experience, a clear funnel with a latency budget and an offline metric is a strong answer. Senior candidates are expected to raise position bias and feature skew unprompted.

## 60-second recall

- **Funnel:** 10,000 retrieved, 100 to the neural model, 10 shown.
- **Retrieval:** BM25 and vectors in parallel. Recall is measured on its own.
- **Numbers:** 1 billion cheap scores and 10 million neural pairs per second.
- **Clicks:** weight by the inverse of the chance of being seen, and clip.
- **Features:** train on what you served.
- **Release:** offline, shadow, interleave, canary, ramp.
- **Line to remember:** a ranker cannot rescue what retrieval dropped.

:::depth Senior | Why LambdaMART for the middle stage | Trees that learn order, not scores.
Pointwise training predicts a grade for each document alone. Pairwise training learns which of two should come first. LambdaMART is pairwise with a twist: each pair's push is scaled by how much swapping the two would change NDCG, so mistakes near the top matter most.

```
push(i above j) = 1 / (1 + exp(score_i − score_j)) × |change in NDCG|
```

The first part is large when the model currently has the pair the wrong way round. The second is large near the top. Each new tree is fitted to the sum of pushes on each document.

It is gradient-boosted trees, so it runs on CPUs beside the index, takes mixed features without much preparation, and is easy to inspect. A neural model reads query and document together and understands meaning better, but costs far more per pair. A further option is to distil the neural model: train the cheap one to imitate its order.

Train it on candidates that retrieval really returns, including poor ones, or it never learns to reject them.
:::

:::depth Senior | NDCG by hand | Interviewers ask, and it takes one minute.
Each result earns `(2^grade − 1) / log2(position + 1)`. Say the five results have grades 3, 2, 0, 1, 0.

| Position | Grade | Gain |
|---|---|---|
| 1 | 3 | 7.000 |
| 2 | 2 | 1.893 |
| 3 | 0 | 0 |
| 4 | 1 | 0.431 |
| 5 | 0 | 0 |

The total is 9.32. The ideal order 3, 2, 1, 0, 0 earns 7 + 1.893 + 0.5 = 9.39. NDCG is 9.32 ÷ 9.39 = 0.99.

Two cautions. A result nobody graded is usually counted as 0, so a new model that surfaces good but ungraded documents looks worse than it is. Send those for grading before you reject the model. And an average over queries hides damage: report head, tail and each major language separately.

Track zero-result rate and reformulation rate beside it, since NDCG says nothing about queries with no results.
:::

:::depth Senior | Merging keyword and vector results | The two scores are not comparable.
A BM25 score and a cosine similarity are on different scales, so adding them is meaningless. Two sound choices:

- **Rank fusion:** score each document by the sum of `1 / (k + rank)` over both lists, with `k` often set to 60. No training, hard to break.
- **Let the ranker decide:** pass both scores and the source as features. Better once you have data.

Start with fusion and move to features. Keep the source and index version on each impression, so you can tell whether a bad result came from retrieval or ranking.

Apply permission and safety filters inside retrieval, or the candidate slots fill with documents you must later discard. Also embed queries and documents with the **same** model version. A new embedding model means building a second vector index and switching both together.

Log how often each source supplies the clicked result.
:::

:::depth Staff | What the index costs | Vectors are the part that surprises people.
128 numbers of 4 bytes each is about 51 TB raw for 100 billion documents, before the graph links and replicas. Compressing each vector to 64 bytes brings it near 6 TB at some loss of recall, which the neural stage partly repairs.

Tiering helps here too: keep full precision and a graph for the popular tier, and a compressed, disk-backed index for the tail.

Replicas, not shards, set the machine count at this traffic. If one replica of a first-tier shard handles 1,000 queries a second, each of 200 shards needs 100 replicas, which is 20,000 machines. That is why caching matters: results for very common, non-personalised queries, kept for minutes, remove a large share of the load. State the hit rate as an assumption and measure it.

New documents go into a small fresh index that is merged later, so hourly updates do not rebuild the large graph.
:::

:::depth Staff | Feedback loops and drifting quality | The model shapes the data it learns from.
Only shown documents collect clicks, so each model tends to reinforce the last. Keep a permanent slice of traffic with controlled randomness, and a fixed set of judged queries that training never sees.

When offline NDCG rises but live clicks fall, check in this order: feature mismatch, broken impression logging, judged queries that no longer resemble real traffic, then position estimates gone stale.

Attack traffic matters too. Spammers click their own results, so filter automated sessions before training and cap how much one user can contribute to any query and document pair.

Personal data flows through all of this. Set retention on raw queries, restrict who reads user history, and make deletion reach the training data.

Keep one long-running holdout on an old model to measure what a year of releases really gained, since small wins do not always add up.

Review it yearly.
:::
