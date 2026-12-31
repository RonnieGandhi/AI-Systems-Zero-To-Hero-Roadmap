Search, feeds and recommendations all ask the same thing: out of millions of items, which ten should this person see now? You cannot score millions carefully, so you narrow first and spend more on fewer.

> **The answer in 30 seconds.** Start with database search, move to an inverted index, then add semantic retrieval if users phrase things differently from your content. Retrieve a few hundred candidates cheaply, rank them, and apply permission and policy filters before anything leaves. Measure recall at retrieval and quality at ranking separately.

## The problem

A user types "cheap waterproof jacket" into a shop with 10 million products. You need results in about 200 ms that match the words, suit the intent, are in stock in their country and are ordered usefully.

A ranker cannot recover an item that retrieval never supplied. So there are two different questions:

- **Retrieval:** did the good items make it into the candidate set? This is recall.
- **Ranking:** are the best of those at the top? This is precision at the top.

Decide the eligible set as well: tenant, language, region, stock, moderation and permissions.

## Solutions, simplest first

### 1. Query the database

```sql
SELECT id, title FROM products
WHERE title ILIKE '%jacket%' AND in_stock
LIMIT 20;
```

A pattern with a leading wildcard cannot use an ordinary B-tree index, so it scans. It has no idea of relevance. It is still fine for an admin screen over a few thousand rows.

### 2. Full-text search in the database

```sql
CREATE INDEX products_search ON products
USING gin (to_tsvector('english', title || ' ' || description));

SELECT id, title,
       ts_rank(to_tsvector('english', title || ' ' || description), q) AS score
FROM products, plainto_tsquery('english', 'waterproof jacket') q
WHERE to_tsvector('english', title || ' ' || description) @@ q
ORDER BY score DESC LIMIT 20;
```

You get word stems, an index and basic scoring with no second system to keep in sync. Add trigram indexes for typos. For many products this is enough.

**Move on when** you need better relevance control, facets, heavy query load or more data than one node searches comfortably.

### 3. A search engine with an inverted index

An inverted index maps each word to the list of documents containing it.

```
waterproof -> [3, 17, 52, 90]
jacket     -> [3, 9, 17, 64, 90]
both       -> [3, 17, 90]
```

Documents are scored with BM25, which rewards rare words and repeated matches, with diminishing returns, and adjusts for document length. You can boost a title match over a description match.

The index is a [derived view](/system-design/playbooks/ordered-facts-and-derived-views). The database stays the truth, and changes flow in from an outbox or change capture, so new items appear after a short delay. See [inverted indexes](/system-design/core-concepts/40-search-and-inverted-index-fundamentals) and [Elasticsearch](/system-design/technologies/elasticsearch-for-retrieval).

**Sharding** splits documents across nodes. A query goes to every shard, each returns its top results, and a coordinator merges them. The slowest shard sets the latency. With 20 shards, each slow 1% of the time, about 18% of queries meet at least one slow shard. Use replicas, timeouts and no more shards than needed.

### 4. Add semantic retrieval

Keyword search misses "rain coat" when the listing says "waterproof jacket". An embedding model turns text into a vector so that similar meanings are close together, and an approximate nearest neighbour index finds close vectors quickly.

| Source | Finds | Misses |
|---|---|---|
| Inverted index | Exact words, model numbers, rare terms | Paraphrases |
| Vector index | Similar meaning | Exact identifiers, and it is approximate |
| Behaviour | What similar users liked, what is trending | New items and new users |
| Structured or spatial filters | Nearby, recent, in a price range | Anything about meaning |

Run the sources in parallel and merge. Their scores are not comparable, so merge by rank. Reciprocal rank fusion adds `1 / (k + rank)` across lists, with `k` often set to 60.

```
item A: rank 1 lexical, rank 8 vector -> 1/61 + 1/68 = 0.0311
item B: rank 3 lexical, rank 3 vector -> 1/63 + 1/63 = 0.0317
item C: rank 2 vector only            -> 1/62        = 0.0161
```

B wins by doing well in both. See [vector search](/system-design/core-concepts/35-vector-embeddings-and-ann-search) and [vector retrieval](/system-design/technologies/vector-retrieval).

### 5. A ranking funnel

```board
title: Spend more on fewer items
query [0,0] white: Query service | parses intent and filters
lex [1,0] yellow: Inverted index | about 500 hits
vec [1,1] yellow: Vector index | about 500 hits
fuse [2,0] white: Fuse and filter | dedup, eligibility
rank [3,0] blue: Light ranker | scores hundreds
heavy [3,1] blue: Heavy reranker | scores top 50
policy [2,1] green: Final rules | permissions, diversity
feat [3,2] yellow: Feature store | fresh item and user data

query -> lex
query -> vec
lex -> fuse
vec -> fuse
fuse -> rank
rank -> heavy
heavy -> policy
feat ..> rank
```

A simple model on cheap features handles hundreds in a few milliseconds. An expensive model such as a cross-encoder reads the query and each item together, so give it only the top few dozen, and only if it measurably improves results. Then apply product rules: no five near-identical items, room for new ones, safety filters.

Give each stage a time budget, such as 30 ms for parallel retrieval, 30 ms for light ranking and 80 ms for reranking.

### 6. Learn the ranking

Hand-tuned boosts stop scaling once you have dozens of signals. A learned ranker trains on impressions, clicks, purchases and human relevance labels. It becomes a data system as much as a model, covered in [learning to rank](/system-design/problems/101-search-ranking-learning-to-rank).

## Hard parts

### Filtering without losing results

If you fetch the top 100 and then remove items this user cannot see, you may be left with three. Push filters into retrieval. Text engines do this well. Vector indexes vary: filtering during the graph walk, or searching a partition per tenant, keeps recall, while filtering afterwards needs a much larger candidate set.

For access control, filter during retrieval and check again against the authority before returning or quoting content. The index lags behind revocations. This matters doubly in [document question answering](/system-design/problems/111-document-qa-platform-rag), where retrieved text goes into a prompt.

### Freshness

A search engine makes new documents visible on refresh, about once a second by default in Elasticsearch, plus your pipeline delay. Behaviour features and embeddings are often older. Say how fresh each must be. Stock and price should be checked against the source for the handful of results shown.

### Changing the index or the model

Vectors from two embedding models cannot be compared. To change model, analyzer or mapping, build a new index alongside, backfill it, feed both live changes, compare on real queries and switch an alias. Keep the old one until you are sure. Record which generation served each request.

### Pagination

Asking for page 1,000 makes every shard produce 10,000 results to merge. Use a cursor on the last score and id. If the ranking changes between pages, items repeat or vanish, so pin a snapshot or cache the ranked list for the session.

### Training data that lies

Two traps come up often.

**Leakage.** Training on today's popularity to predict last month's click uses information from the future. Log the exact feature values used at serving time, or join features as they were at that moment.

**Position bias.** Items at the top get clicked because they are at the top. Correct with estimates of how likely each position was to be seen, or by randomising a small share of traffic. Raw click rate is not relevance.

### Measuring

| Stage | Offline measure | Online check |
|---|---|---|
| Retrieval | Recall at 500 against labelled queries | Zero-result rate |
| Ranking | NDCG, which rewards good items near the top | Click or purchase per search |
| System | Replay of real traffic | p99 latency and cost per query |

A better offline score does not guarantee a better product. Shadow the new model, send it a small share of traffic and keep rollback ready.

### Degrading under load

Cut expense in order: skip the heavy reranker, shrink the candidate set, use cached features, fall back to keyword search. **Never skip permission, moderation or tenant filters to meet latency.** If you cache results, include permissions scope, locale, model and index version in the key.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Database search | One system, always fresh | Relevance control and scale |
| Search engine | Relevance, facets, scale | A pipeline and a copy to keep in step |
| Vector retrieval | Matches by meaning | Memory, approximate results, model upkeep |
| Heavy reranker | Better top results | Latency and compute |
| Learned ranking | Uses many signals | Logging, training and monitoring |

[Typeahead](/system-design/problems/11-typeahead-autocomplete) is a different shape, precomputed suggestions per prefix. [Recommendations](/system-design/problems/48-recommendation-system) use the same funnel with no query text.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Use Elasticsearch as the database" | The database is the truth and the index can be rebuilt |
| "Use vector search, it understands meaning" | It misses exact identifiers, so combine both |
| "A model ranks all the items" | Retrieve hundreds first, then rank |
| "Filter permissions at the end" | Filter in retrieval and verify before returning |
| "Optimise for clicks" | Name the bias and a guard metric |

## 60-second recall

- **Funnel:** retrieve, fuse and filter, rank, rerank, apply rules.
- **Ladder:** `LIKE`, database full text, search engine, hybrid, learned ranking.
- **Recall before ranking:** a missing item cannot be ranked.
- **Fusion:** merge by rank, not by raw score.
- **Operations:** new index generation, then switch.
- **Degrade:** drop precision work, never policy work.
- **Line to remember:** each stage sees fewer items and spends more on each.

:::depth Senior | Why BM25 behaves as it does | Three ideas explain most surprising rankings.
First, rare terms count more. "Jacket" appears in thousands of listings and says little. A model number appears in three and says a lot.

Second, repeats saturate. A document that says "waterproof" twenty times is not twenty times better than one that says it once. The `k1` setting controls how quickly extra occurrences stop mattering.

Third, length is normalised. One match in a six-word title is stronger evidence than one match in a long manual. The `b` setting controls how much.

Text must be analysed the same way when indexed and when queried: lowercase, split, stem, synonyms. A field indexed with one analyzer and searched with another returns nothing and looks like a ranking bug.

Scores depend on term statistics, which many engines compute per shard. With small or uneven shards the same document can score differently depending on where it lives. It rarely matters at scale, and it puzzles people in test environments. Do not compare BM25 scores across queries or use a fixed score as a relevance threshold.
:::

:::depth Senior | Tuning approximate search | Recall, speed and memory trade against each other.
A graph index such as HNSW links each vector to near neighbours and walks the graph towards the query. More links and a wider search raise recall and cost memory and time. It is fast, updatable and memory hungry. 10 million vectors of 768 float32 values are about 31 GB before the graph.

An inverted file index clusters vectors and searches only the nearest clusters. It is smaller, and recall depends on how many clusters you probe. Quantisation compresses vectors several times over, losing some accuracy, which you recover by rescoring the top candidates with full vectors.

Measure recall by comparing against exact search on a sample of queries. Repeat it with your filters applied, because a narrow filter can leave a graph walk with few valid neighbours.

Deletes are often marked rather than removed, so a high churn index degrades and needs compaction or rebuild.
:::

:::depth Staff | The feedback loop | A ranker trains on what it chose to show.
Items that were never shown have no clicks, so the next model is even less likely to show them. Popular items grow more popular, new sellers starve and offline metrics still look healthy, because they are measured on the same biased logs.

Break the loop on purpose. Reserve a few slots for exploration, chosen with a known probability, and log that probability so training can weight those impressions correctly. Give new items features from their content so they can be ranked before anyone has clicked.

Watch distribution measures next to engagement: how many distinct items receive impressions, the share going to the top 1% and time to first impression for new items.

Also keep a long-running holdout on a simpler ranker. Many small wins can each look positive in short experiments while the combined effect narrows what users see and lowers long-term retention. The holdout is how you notice.
:::
