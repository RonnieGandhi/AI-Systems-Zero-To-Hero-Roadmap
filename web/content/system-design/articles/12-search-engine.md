A search engine has to pick ten pages out of 100 billion in less time than a blink. No single machine can, so the whole design is about splitting the index, asking many machines at once and spending expensive ranking on very few documents.

> **The answer in 30 seconds.** Build an inverted index, split it by document, and put the best 1 billion pages in a fast first tier. Send each query to every shard, merge their top results, re-rank only the best 1,000, then write snippets for 10.

## Functional requirements

1. Index crawled pages and keep them up to date.
2. Answer keyword and phrase queries with a ranked top 10 and snippets.
3. Correct obvious spelling mistakes and filter by language or date.
4. Page through more results.

**Out of scope:** the crawler itself, ads, images and video, and generated answers. The [web crawler](/system-design/problems/13-web-crawler) is its own problem.

**Ask before designing:** how many pages and queries, how quickly must a changed page show up, and may a query return slightly incomplete results to stay fast?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | p99 under 200 ms | Parallel shards and a strict time budget |
| Scale | 100 billion pages, 10K queries per second at peak | Sharded and tiered index |
| Freshness | Important changes searchable within 1 hour | Incremental indexing, not only rebuilds |
| Availability | 99.99% | Replicas of every shard, partial results allowed |
| Relevance | Good results in the first 10 | Several ranking stages |

## Capacity estimates

Assume about 100 KB of raw content per page and 5 KB of compressed index per page. Treat the second figure as an assumption you would measure.

| Estimate | Working | So what |
|---|---|---|
| Raw pages | 100B × 100 KB = 10 PB | Object or distributed file storage |
| Full index | 100B × 5 KB = 500 TB, 1.5 PB with three copies | Too big to keep all in memory |
| First tier | 1B pages × 5 KB = 5 TB, split into 100 shards of 50 GB | Fits in memory on a few hundred machines |
| Load per shard | Every query hits every shard: 10K per second × 10 ms of CPU = 100 busy cores | Copies add throughput, not only safety |
| Candidates | 100 shards × top 100 = 10,000 per query | Re-rank only the best 1,000 |

The sentence to say aloud: **every query fans out to every shard, so keep the tier you usually search small and fast.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Document | URL, text, version, raw content | Document id in the document store, the truth |
| Posting list | Documents containing a term, with counts and positions | Term, inside each shard |
| Term statistics | Documents per term and average document length, corpus wide | Term and index generation |
| Document signals | Link authority, spam score, length | Document id |
| Cached result | Result list for a query | Query, language and index generation |

The index is a derived copy. You can rebuild it from the document store.

```
document store   doc_id -> url, text, raw bytes, version, fetched_at, links

segment (immutable, one of many per shard)
  dictionary     term -> {doc_count, offset into postings}
  postings       blocks of 128: doc gaps, term counts, max score in block
  positions      separate file, read only for phrases and snippets
  doc table      local number -> doc_id, version, length, authority, spam
  live bitmap    0 marks a replaced or deleted document

shard manifest   generation, list of segments, last applied offset
```

Document numbers inside a segment are small and dense. That is why the gaps between them compress well, and why the doc table maps them back to real ids.

## API design

```
GET /v1/search?q="raft consensus"&lang=en&since=&cursor=
    -> {results: [{url, title, snippet}],
        approxTotal, nextCursor, partial}

shard.search(query, k=100, generation) -> [(docId, score)]
index event {docId, version, op: upsert|delete}
```

`approxTotal` is an estimate, because counting every match exactly is wasted work. Use a cursor rather than page numbers: page 500 would make every shard rank thousands of results. `partial` says a shard did not answer in time.

## High-level design

### How do you split the index?

| | By document | By term |
|---|---|---|
| A shard holds | All terms for some pages | All pages for some terms |
| A query touches | Every shard | Only the shards for its words |
| Indexing one page | Updates one shard | Updates many shards |
| Weak point | Fan-out and tail latency | Hot terms, and long lists sent over the network |

**My advice:** split by document. Each shard intersects its own lists locally, load spreads evenly, and adding a page is one write. Term splitting looks cheaper until a two-word query has to ship millions of ids between machines.

> The index structure itself: [Inverted Index](/system-design/core-concepts/40-search-and-inverted-index-fundamentals).

### Draw this

```board
group blue Query path: client coord t0 low
group purple Index build: docs bus indexer offline

client [0,0] white: Client | search box
coord [1,0] blue: Query coordinator | spell, parse, check cache | scatter and merge
t0 [2,0] green: Tier 0 shards | 100 shards, 3 copies | BM25 top 100 each
low [3,0] yellow: Tiers 1 and 2 | 99B colder pages | only if Tier 0 is thin

rerank [0,1] blue: Re-ranker | learned model | best 1,000 only
docs [1,1] yellow: Document store | page text | snippets for the final 10
indexer [2,1] blue: Index builders | ignore old versions | write new segments
offline [3,1] blue: Offline jobs | link authority | corpus term statistics

crawler [0,2] white: Crawler | fetches pages
bus [1,2] purple: Kafka | index events

client -> coord
coord -> t0
t0 ..> low
coord -> rerank
coord -> docs: snippets
crawler -> docs: save page
crawler ..> bus
bus ..> indexer
indexer -> t0: segments
offline ..> t0: statistics
```

Build it up in this order:

1. **One machine:** an inverted index and a text score.
2. **Too many pages:** shard by document and merge top results.
3. **Too slow:** replicas, a result cache and a small first tier.
4. **Results are weak:** add link authority, then a re-ranking stage.
5. **Pages change:** stream new versions into small index segments.

### One query, end to end

1. The client sends `raft consensus`. The coordinator normalises and spell checks it.
2. It looks in the result cache under query, language and index generation.
3. On a miss it sends the query to one replica of each Tier 0 shard, with a deadline.
4. Each shard walks its posting lists and returns its best 100 ids with scores.
5. The coordinator merges them into the best 1,000.
6. The re-ranker scores those with many features and picks 10.
7. The snippet step fetches the text of those 10 and highlights the query words.
8. The reply carries results, a cursor and `partial` if a shard was missed.

## Deep dives

### What is inside an inverted index?

**The obvious approach** is to scan pages for the words. At 10 PB that is hopeless, and a database `LIKE '%raft%'` is the same scan with nicer syntax.

**Instead**, turn the data around. For each term, keep a sorted list of the documents that contain it:

```
"raft"      -> (doc 12, tf 3, positions 4,19,80), (doc 57, ...)
"consensus" -> (doc 12, tf 1, positions 5), (doc 90, ...)
```

To answer `raft consensus`, walk both lists together:

```
a = postings("raft"), b = postings("consensus")
while both have documents:
  if a.doc < b.doc: a.skip_to(b.doc)      -- jump whole blocks
  elif b.doc < a.doc: b.skip_to(a.doc)
  else: score(a.doc), advance both
```

Positions tell you that in document 12 the words are adjacent, which is how phrase queries work. Lists are sorted by document number so you can store the **gaps** between numbers, which are small and compress well. Skip pointers let `skip_to` jump over blocks without decoding them.

**What fails next:** common words have enormous lists, and a query with any-word matching would score millions of documents. Methods such as WAND keep the highest possible score of each term and block, and skip any document that cannot beat the current 100th result.

### How do you merge scores from 100 shards?

**The obvious approach** is for each shard to score with its own numbers and for the coordinator to sort what comes back.

```diagram
             +--> shard 1    top 100 --+
coordinator -+--> shard 2    top 100 --+--> merge to 1,000 --> re-rank --> 10
             +--> shard 100  top 100 --+
```

**The trap:** BM25 depends on how rare a word is and on the average document length. If each shard computes those from its own pages, the same page can score differently on different shards, and the merge is wrong.

```
idf(t)   = log(1 + (N - df(t) + 0.5) / (df(t) + 0.5))
score    = sum over terms of
           idf(t) * tf * (k1 + 1) / (tf + k1 * (1 - b + b * len / avg_len))
```

`N`, `df` and `avg_len` must be computed **across the whole corpus**, not per shard or per tier. An offline job computes them, they are published with the index generation, and every shard uses the same ones. New segments reuse them until the next refresh, which is slightly stale but consistent. Asking every shard for its counts before each query also works, at the price of a second round trip.

The merge itself is small. Each reply is 100 pairs of about 12 bytes, so 100 shards send 120 KB per query, and a heap keeps the best 1,000.

Then narrow in stages:

| Stage | Documents | Uses |
|---|---|---|
| Per shard | Millions of matches to 100 | BM25 and cheap stored signals |
| Merge | 10,000 to 1,000 | Score order |
| Re-rank | 1,000 to 10 | Learned model with many features |
| Snippets | 10 | Page text around the query words |

**What fails next:** one site fills all ten places, or ten near-copies of one article do. Cap results per host and collapse duplicates after the merge.

> More on staged ranking: [Search and Ranking](/system-design/playbooks/retrieval-and-ranking).

### One shard is slow. Now what?

**The obvious approach** waits for all 100 replies. The query is then as slow as its slowest shard. As an illustration, if each shard is slow 1% of the time, independently, then `1 - 0.99^100` = 63% of queries hit at least one slow shard. A shard's rare bad moment becomes your normal latency.

**Instead**, set a budget and act on it. A rough one is 10 ms to understand the query, 50 ms for shards, 30 ms to re-rank and 20 ms for snippets.

```
send query to replica A of each shard
after 30 ms, for each shard with no reply:
    if hedge budget remains: send to replica B, use whichever answers first
at 50 ms: merge what you have, set partial if any shard is missing
```

- **Hedge late.** Waiting until about the 95th percentile time means only a few percent of requests are sent twice.
- **Cap the hedging.** During overload every request is slow, so hedging doubles load exactly when you can least afford it. Allow at most a few percent extra.
- **Do not cache partial results** for long, or one bad second is served for an hour.

**What fails next:** one query is expensive on every replica, such as a long phrase of common words. Hedging cannot help. Bound the work per shard with a time check inside the scoring loop and return the best found so far.

> [Circuit Breakers](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) explains why unbounded retries backfire.

### How does a changed page become searchable within an hour?

**The obvious approach** rebuilds the index. A full build over 100 billion pages takes many hours, and editing posting lists in place would need locks on the structures every query reads.

**Instead**, segments are immutable. A builder gathers new documents, writes a small new segment and lets replicas load it. An update adds the new copy and clears the old one in its segment's live bitmap. That mark is a **tombstone**.

```
on event(docId, version, op):
  if version <= latest_version[docId]: ignore     -- replay or out of order
  mark any older copy dead
  if op == upsert: add to the in-memory segment
  latest_version[docId] = version
every few minutes: save the segment with latest_version, then commit the offset
```

Route by `hash(docId)`, so every version of a page reaches the same shard. Events carry a version number, so replays are harmless. Commit the offset only after the segment is saved, or a crash loses pages. Keep the latest version of deleted pages too, or an old event can bring one back.

**What fails next:** many small segments slow every query, since each must be searched. Merge them in the background, which also drops dead entries and needs spare disk while it runs. Once in a while, rebuild the whole index offline to apply new analysis rules and authority scores, then switch generations.

### What goes in the first tier?

**The obvious approach** searches all 100 billion pages every time. That is 10,000 shards of the same size, and every query would touch all of them.

**Instead**, rank pages by how useful they are likely to be, using link authority, past clicks, language and spam score. The top 1 billion form Tier 0, held in memory and searched by every query. The next 9 billion form Tier 1, and the rest Tier 2, both on disk.

Fall back when Tier 0 gives too few results or only weak ones. **Lower tiers break the latency budget** if you call them after Tier 0 has already finished. So either give the fallback its own short timeout and accept what arrives, or predict from the query that it is rare and search both tiers in parallel.

**What fails next:** a page becomes popular overnight while sitting in Tier 2. Let the freshness pipeline promote news and fast-rising pages into Tier 0 without waiting for the next rebuild.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| One replica dies | Nothing | Others serve, restore it from snapshots |
| Every replica of a shard fails | Results missing some pages | Return `partial`, rebuild from snapshot and replay |
| Corrupt segment | Errors from one copy | Drop the copy, restore its segments, replay events |
| Indexing lags | Old content for a while | Queries keep working, scale builders, alert on lag |
| Re-ranker is slow | Slightly worse ordering | Return the BM25 order |
| A query goes viral | Nothing | Result cache, one recompute while others wait |
| Bad new generation | Odd results everywhere | Switch back to the previous generation |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Split by document | Simple updates, even load | Every query hits every shard |
| Tiered index | Most queries search 1% of pages | A rare page may be missed or slow |
| Hedged requests and partial results | A short latency tail | Extra load and occasionally lower recall |
| Re-ranking only the best 1,000 | An expensive model becomes affordable | A page ranked 1,001 never gets a chance |
| Immutable segments | Lock-free reads | Merge work and temporary extra disk |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Use Elasticsearch" and stop | Explain postings, shards and the merge |
| "Each shard computes its own scores" | Share corpus statistics, or the scores do not compare |
| "Run the ML model over all matches" | Filter cheaply first, then re-rank 1,000 |
| "Store everything in memory" | Work out the size, then tier it |
| Nothing about slow shards | Hedge, set a deadline, allow partial results |

**How deep to go:** with one to two years of experience, a clear inverted index, document sharding and a merge is a strong answer. Senior candidates are expected to raise score comparability and tail latency themselves.

## 60-second recall

- **Index:** term to sorted documents, with counts and positions.
- **Split:** by document, replicated, small first tier.
- **Query:** understand, scatter, merge, re-rank, snippet.
- **Scores:** same corpus statistics on every shard.
- **Tail:** hedge, deadline, partial results.
- **Fresh:** new segments plus tombstones, versions ignore stale events.
- **Line to remember:** spend the expensive model on the fewest documents.

:::depth Senior | Where link authority comes from | A page matters if pages that matter link to it.
PageRank gives each page a score from the links pointing at it, with each linking page sharing its own score among its links. It is computed by iterating over the whole link graph until the values settle, typically a few dozen rounds in a batch engine such as Spark.

It is far too slow for query time, so store it per document and refresh it periodically. It is one feature among many. Text match, freshness, click behaviour and spam scores all feed the final model. Do not just add raw BM25 to raw PageRank: their scales differ, so normalise them or let a learned model combine them.

Ordering document numbers by authority has a bonus: shards meet the strongest pages first and can stop early when the rest cannot win.
:::

:::depth Senior | Caching queries | Popular queries repeat, but the long tail does not.
Query popularity is heavily skewed, so a result cache answers a good share of traffic without touching any shard. A large share of queries are still rare or new, so the shards must be sized for them.

Include the normalised query, language, region and index generation in the key. Do not cache personalised results under a shared key.

A second cache holds hot posting lists in memory inside each shard, which helps even new queries that reuse common words. When one query suddenly explodes, let only one request recompute it while the others wait.
:::

:::depth Senior | Understanding the query | Small fixes before retrieval are worth more than a bigger model.
Lowercase and tokenise the query the same way you tokenised pages. Correct spelling using candidates within one or two edits, weighted by how often people type each. Recognise quoted phrases and filters.

Expand carefully. Adding synonyms finds more pages and also lets in wrong ones, so give expanded terms less weight than the original words. Stopwords are not always noise: dropping them ruins a search for a band or a quotation made of them.

Semantic search with embeddings catches matches that share no words. It adds a vector index alongside the inverted one, and you merge the two candidate lists before re-ranking. Offer it as an extension, not the base design.
:::

:::depth Staff | Web spam | The people being ranked are trying to game you.
Common attacks are keyword stuffing, pages that show crawlers different content from users, and farms of sites that link to each other to inflate authority.

Detect them offline: unnatural word frequencies, link clusters with few outside links, sudden bursts of new links, and near-duplicate pages across many hosts. Attach a spam score to each document and let ranking and tier placement use it.

Demote more often than you delete, keep the reason, and make it reversible. A detector with false positives that silently removes pages is hard to debug and harder to explain.
:::

:::depth Staff | Rolling out a new index | Ship it like code, because a bad one breaks every query.
A full rebuild produces a new generation next to the old one. Load it on spare replicas, run a fixed set of queries and compare the results, then send it a small slice of real traffic.

Term statistics and segments must switch together. A query that mixes generations can merge incomparable scores, so the coordinator picks one generation per query and sends it to every shard.

Keep the previous generation until the new one has survived real load. You need roughly double the space for that window.
:::
