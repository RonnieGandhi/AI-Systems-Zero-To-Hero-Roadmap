A Q&A site is judged by the first answer on the page. Put a bad one there, or let the same question exist twenty times with one thin answer each, and the product fails even though every server is healthy. The hard parts are ranking, duplicates and serving pages that search engines love.

> **The answer in 30 seconds.** Keep questions, answers and votes in sharded MySQL, grouped by question. Order answers by a confidence-adjusted score, not by upvotes minus downvotes. Feed search, ranking and home feeds from the database's change log. Suggest existing questions before a new one is posted, and serve public pages as server-rendered HTML through a CDN.

## Functional requirements

1. Ask, answer and edit.
2. Vote, follow topics and people, and see a home feed.
3. Search questions and answers.
4. Warn about duplicate questions before posting.

**Out of scope:** chat and ads.

**Ask before designing:** how much traffic comes from search engines, how fresh must search and ranking be, and may duplicates be merged automatically?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | Feed and search under 500 ms at p99 | Precomputed feeds, a search index |
| Freshness | New content searchable within 30 seconds | Change capture, not nightly jobs |
| Availability | 99.99% for public pages | A CDN and few dependencies |
| Integrity | One vote per user per answer | A unique row in a transaction |
| Scale | 100 million daily users | Sharding and caching |

## Capacity estimates

| Estimate | Working | So what |
|---|---|---|
| Content writes | 500K questions + 2M answers a day ≈ 30/s, peak 100/s | A relational database copes |
| Votes | 50M a day, peak about 1,500/s | So do votes |
| Reads | Peak 30K feed loads/s and 10K searches/s | Precompute and cache |
| Feed pushes | 2.5M new items a day × 200 followers (assumed) ≈ 5,800/s | Push is affordable for small sources |
| Vectors | 500M questions × 768 floats × 4 bytes ≈ 1.5 TB | Compress them |

**Writes are small, so keep transactions and integrity. Reads are large, so precompute and cache them.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Question | Title, body, topics, merged-into pointer | `question_id`, the shard key |
| Answer | Text, revision, score | `(question_id, answer_id)` |
| Vote | Up, down or none | Unique `(user_id, answer_id)`, same shard |
| Follow | A followed topic or person | `user_id`, plus a reverse index |
| Feed list | Content IDs for one reader | `user_id`, in Redis |
| Search document | Question and answer text, derived | Elasticsearch |

```
MySQL, sharded by question_id (the truth)
  questions  (question_id PK, title, current_revision, merged_into)
  answers    (answer_id, question_id, up, down, rank_up, rank_down,
              score, status, current_revision, row_version)
             INDEX (question_id, score DESC, answer_id)
  votes      PRIMARY KEY (question_id, answer_id, user_id)
             direction, counted
  revisions  PRIMARY KEY (question_id, content_id, revision_id)

Follows      by follower (whom I follow) and by target (who follows it)
Redis        feed:{user}, recent:{topic}, recent:{author}
```

Votes and counters share a shard with their answer, so one local transaction covers both.

## API design

```
GET  /v1/questions/similar?title=
POST /v1/questions              Idempotency-Key
POST /v1/questions/{id}/answers Idempotency-Key
PUT  /v1/answers/{id}           {base_revision, body}
PUT  /v1/answers/{id}/vote      {direction: up|down|none}
PUT  /v1/follows/{topic_or_user_id}
GET  /v1/questions/{id}?cursor=
GET  /v1/search?q=
GET  /v1/feed?cursor=
```

A vote states the direction you want, so sending it twice changes nothing.

## High-level design

### How are answers ordered?

Take three real-looking answers:

| Answer | Up minus down | Share of upvotes | Wilson lower bound |
|---|---|---|---|
| 500 up, 400 down | 100 | 56% | 0.52 |
| 90 up, 10 down | 80 | 90% | 0.83 |
| 5 up, 0 down | 5 | 100% | 0.57 |

Subtraction puts the controversial answer first. The plain percentage puts five votes above a hundred. The **Wilson lower bound** asks "what share of upvotes can I be fairly confident of?", so it rewards both a good ratio and enough votes.

**My advice:** rank by the Wilson lower bound. Pick something with learned signals only once you have the data to train it and a way to explain it to authors.

Its weakness is real: a great new answer with one upvote scores about 0.21 and may never be seen. Show recent answers in a marked slot so they can earn votes.

### Draw this

```board
group blue Read side: similar search feed
group purple Change pipeline: workers cdc

cdn [0,0] white: CDN | readers and crawlers | server-rendered HTML
app [1,0] white: App servers | post, vote, read
db [2,0] green: MySQL (truth) | sharded by question_id | vote + counters together
similar [0,1] yellow: Similar questions | embeddings in a | vector index
search [1,1] yellow: Elasticsearch | match words, then re-rank
workers [2,2] blue: Workers | Wilson score, feed lists | search and vector indexing
cdc [3,2] purple: CDC into Kafka | reads the database log
feed [2,1] yellow: Feed cache | content IDs per reader

cdn -> app: miss
app -> db: write
db ..> cdc
cdc -> workers
app -> similar: check
app -> search: query
app -> feed
workers ..> feed: push
workers ..> search
workers ..> similar
```

Change data capture (CDC) reads the database's own log, so the app never has to write to two places and hope both succeed.

Build it in this order:

1. **One app and database:** questions, answers and votes.
2. **Public traffic:** server-rendered pages behind a CDN.
3. **Search:** capture changes into an index.
4. **Ranking and feeds:** workers that read the same change stream.
5. **Duplicates:** an embedding lookup at submission.

### One answer, end to end

1. The author posts. The app writes the answer and revision 1 on the question's shard and returns.
2. It purges the question page from the CDN.
3. CDC reads the committed row and publishes it, keyed by `question_id`.
4. An indexer adds it to Elasticsearch. A feed worker pushes its ID to followers.
5. Readers vote. Each vote changes a row and its counters in one transaction.
6. Within about 30 seconds a ranking worker rescores the answer, and the page order changes. A cached public page shows it when its CDN copy expires.

## Deep dives

### What happens on a vote?

**The obvious approach** runs `UPDATE answers SET up = up + 1`. A retried request counts twice, and a user who changes their mind is counted on both sides.

**Instead**, the vote row is the fact and the counters follow it, in one transaction on the question's shard:

```
BEGIN
  old = SELECT direction, counted FROM votes WHERE <this user, answer>
        FOR UPDATE
  if old.direction == wanted: COMMIT, done
  counted = old exists ? old.counted : account_age > 7 days
  write the vote row (wanted, counted)
  UPDATE answers SET up = up + du, down = down + dd,
         rank_up = rank_up + (counted ? du : 0), rank_down = ...
COMMIT
```

Changing from up to down is `du = -1, dd = +1`. Two simultaneous first votes collide on the primary key. One fails, retries and finds the row.

**Vote rings** are why there are two sets of counters. Ten new accounts can lift an answer in minutes, so you display every vote and rank only established accounts. Store `counted` on the vote row. An account that was new when it voted may be old when it changes its mind, and you must subtract from the same place you added.

Your own vote is read back from the vote row on the primary, so the arrow stays lit after a reload even while the order is still old. A client that times out simply sends the same direction again.

**What fails next:** a very popular answer makes its row a lock queue, since each transaction holds it until commit. Keep the lock short by updating the counters last, then split the counter into several rows or apply vote deltas in small batches.

> See [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### How does the score stay current?

**The obvious approach** recomputes on every vote. At 1,500 votes a second you do the maths inside the hot transaction and reorder the index each time.

**Instead**, a worker reads vote changes from the change log, collects the changed answer IDs for about 30 seconds, and rescores each once. It computes from the **current counters**, never by adding deltas, so running it twice gives the same result. The page then reads one index:

```
SELECT ... FROM answers
 WHERE question_id = :q AND status = 'visible'
 ORDER BY score DESC, answer_id LIMIT 20
```

Rank inputs such as the established-account counts stay on the answer row, so a rescore is one row read and one row written.

**The trap:** writing the score is itself a change, which comes back through the log and triggers another rescore. React only when the ranking counters changed.

A new answer starts with a score of zero and would sit at the bottom. Reserve one marked slot near the top for a recent answer, rotate it, and stop once the answer has enough votes to be judged.

**What fails next:** scores move while someone pages through, so an answer can repeat or be skipped. The client drops IDs it has already shown. For a public page that is good enough.

### How do you stop duplicate questions?

**The obvious approach** searches for matching words. "Why is my laptop slow?" and "How can I speed up my computer?" share almost none.

**Instead**, turn the title into an embedding, a list of numbers that places similar meanings close together. Search for near neighbours and, above a tuned similarity such as 0.85, show the matches before posting. Tune that number on pairs humans have labelled, because it depends on the model.

Comparing against 500 million vectors one by one is far too slow, so use an approximate nearest neighbour index. It visits a small part of the data and may miss a neighbour now and then, which is fine for a hint. When a question is posted, a worker reads it from the change log and adds its vector, so two people asking the same thing a minute apart can still find each other.

The check must never block asking. Give it a few hundred milliseconds, then let the question through and look for duplicates in the background.

Show at most three or four suggestions, with their answer counts, so the asker can see at once that an answer already exists. Log which suggestions they open or dismiss. Those choices are free labels for tuning the threshold.

**The trap:** merging automatically. "How do I learn Java?" and "How do I learn JavaScript?" sit close together and are different questions. Suggest, let humans confirm merges, and redirect the old URL to the surviving one.

> See [Vector Search](/system-design/core-concepts/35-vector-embeddings-and-ann-search).

### How do search and the feed stay fresh?

**The obvious approach** writes to MySQL and then to Elasticsearch from the app. One of the two writes eventually fails, and nobody notices until a user cannot find their own answer.

**Instead**, everything derived reads the change log:

```board
title: One change, three views
db [0,0] green: Committed row | row_version 7
log [1,0] purple: Change log | keyed by question
idx [2,0] yellow: Search index | rejects older versions
rank [2,1] blue: Ranker | rescores
fan [1,1] blue: Feed worker | pushes IDs

db -> log
log -> idx
log -> rank
log -> fan
```

Index each document with `row_version` as an external version, so a replay or backfill cannot put old text over new. Search matches words first, then re-orders the top few hundred using answer quality and engagement. Group hits by question, so one question with ten matching answers does not fill the page. Filter removed and merged items at query time too, because the index trails the database.

For the home feed, push new content IDs into followers' lists when the author or topic has a modest following, say under 5,000. For huge ones, fetch their recent items at read time and merge. Then dedupe, rank and keep each list to a few hundred.

A feed read is then:

```
ids  = ZREVRANGE feed:{user}             -- pushed
ids += recent items of followed big sources
ids  = dedupe, drop removed and already read
rank, keep top 50, cache for a minute
```

**The trap:** the lists were built earlier, so they can hold removed content. Check status at the end.

**What fails next:** the worker is redelivered an event. Because a sorted set holds each ID once, pushing again changes nothing. Trim each list, or inactive readers grow theirs for ever, and skip pushes to people who have not visited in weeks. Their feed is built by pulling when they return.

> [Search and Ranking](/system-design/playbooks/retrieval-and-ranking), [Elasticsearch](/system-design/technologies/elasticsearch-for-retrieval) and [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views) cover the machinery.

### What breaks, and what happens next?

Much of the traffic arrives from search engines, so protect the public page first. Send complete HTML, cache it at the CDN for about five minutes, and purge it after an edit or removal commits. Never bake your own vote into that page. Load personal details separately, so one copy serves everyone.

| Failure | What the user sees | How you recover |
|---|---|---|
| One database shard down | Those questions cannot be changed | Cached pages still serve, promote a replica |
| CDC lags | Search, ranking and feeds go stale | Alert on lag, scale consumers |
| Elasticsearch down | Limited search | Cached common queries and title lookup, no table scans |
| Feed cache lost | Slow first feed | Rebuild from recent items per topic and author, rate limited |
| Embedding service down | No duplicate hint | Post anyway, check later |
| A purge is lost | A removed answer lingers | The five-minute expiry, plus a retried purge |

> See [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Sharding by question | A question page reads one shard | Author and topic views need their own indexes |
| Scores recomputed in batches | No rescoring on every vote | Order lags by up to half a minute |
| Views fed by change capture | No dual writes to drift apart | Search and feeds lag the database |
| Push for small, pull for popular | Bounded write fan-out | Merge work on every feed read |
| Suggest, never auto-merge | No wrong merges | Some duplicates survive |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Sort by upvotes" | Show why a ratio with few votes and a controversial total both mislead |
| "Write to the database and to Elasticsearch" | One write, then capture the change. Dual writes drift |
| "NoSQL because it is big" | Votes peak near 1,500 a second. Keep transactions and shard by question |
| "Auto-merge similar questions" | Suggest, and let a person decide |
| "Fan out every post to every follower" | Pull for the very popular |

**How deep to go:** with one to two years of experience, correct voting, a sensible ranking and search kept in step by CDC are a strong answer. Senior candidates add manipulation, the new-answer problem and hybrid fan-out.

## 60-second recall

- **Store:** MySQL, sharded by question.
- **Vote:** one row per user per target, counters change in the same transaction.
- **Rank:** Wilson lower bound, recomputed in batches, established accounts only.
- **Duplicates:** embeddings suggest, humans merge, old URLs redirect.
- **Derived:** CDC feeds search, ranking and feeds.
- **Pages:** server-rendered, CDN, purged on change.
- **Numbers:** 100 content writes and 1,500 votes a second, 30K feed and 10K search.

:::depth Senior | The Wilson formula in plain terms | It is the pessimistic end of a confidence range.
With `p` the share of upvotes, `n` the number of votes and `z = 1.96` for 95% confidence:

```
(p + z²/2n - z * sqrt(p(1-p)/n + z²/4n²)) / (1 + z²/n)
```

As `n` grows the result approaches `p`. With few votes it sits well below. Give an answer with no votes a score of zero rather than dividing by zero.

Some designs multiply by an author expertise factor per topic, computed offline. Keep it narrow, such as 1.0 to 1.5, so reputation can break near-ties but cannot rescue a bad answer.
:::

:::depth Senior | Two people edit one answer | Reject the second save rather than overwrite the first.
Every edit carries the revision it started from. In one transaction, insert the new revision and advance `current_revision` only if it still equals that base. The loser gets a conflict and sees the newer text.

History is append only. Restoring an old version creates a new revision, so nothing is lost and vandalism is easy to undo. Include the revision in the cache key or purge on commit, so a stale page does not linger.
:::

:::depth Senior | Fitting 500 million vectors in memory | Compress for the search, keep the originals for the final check.
At 768 four-byte numbers each vector is about 3 KB, and 1.5 TB in all before any index links. Product quantisation splits a vector into small pieces and replaces each piece with a one-byte code. With 96 pieces a vector becomes 96 bytes, so 500 million take about 48 GB.

Distances from codes are approximate. Take the best 100 candidates, fetch their full vectors from disk and compare exactly before applying the threshold.

Partition the index too. Partitioning by topic saves work but misses duplicates filed under another topic, so fall back to a wider search when nothing is found. A model change means re-embedding everything, so version the index and switch at once.
:::

:::depth Staff | What merging really involves | A merge is a data migration that must be reversible.
Mark the duplicate with a pointer to the surviving question instead of moving rows at once. Point directly at the final target, so merges never form chains. Answers, followers and votes are then shown under the survivor, and a background job updates feeds and the search index.

The two questions may sit on different shards, so the survivor's page reads both until answers are copied, if they ever are.

Someone will merge two questions that differ. Keeping the original rows and the pointer lets you undo it by clearing one field. Moving everything into one shard makes that far harder.
:::

:::depth Staff | A question goes viral | The page is cacheable, the writes are not.
A question in the news can draw a huge spike. Anonymous reads are the easy part: the CDN absorbs them, and letting only one request refresh an expired page stops a stampede on the shard.

Writes concentrate instead. Votes and answers for one question all land on one shard, because that was the point of the shard key. Batch vote deltas for that question, rate limit new answers, and serve the vote count from a short cache. Do not reshard during the spike. Move the other questions off that shard later if it stays hot.
:::
