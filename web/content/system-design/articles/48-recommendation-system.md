A shop has 10 million products and a page has 20 slots. You have a fifth of a second to fill them for this particular shopper, and whatever you show becomes the data your next model learns from. It is a serving problem and a feedback problem at once.

> **The answer in 30 seconds.** Do not score everything. Ask several cheap sources for about 1,000 candidates, filter them, rank about 500 with a model, then adjust the list for variety. Compute the slow parts ahead of time and rank on each request. Log what you showed and the features you used, so training sees what serving saw.

## Functional requirements

1. Learn from views, clicks and purchases.
2. Recommend products on the home and product pages.
3. Rank them for this particular shopper.
4. Never show what the shopper blocked or the shop removed.

**Out of scope:** search, ads, checkout and the model research itself.

**Ask before designing:** how large is the catalogue, how fast must a click change what the shopper sees, and which mistakes are unacceptable, such as showing a blocked or withdrawn item?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | Under 200 ms at p99 | A funnel with timeouts |
| Peak load | 20,000 requests a second, 50M daily users | Stateless rankers that scale out |
| Freshness | A click counts within 5 seconds | Streaming features |
| New items | Recommendable within 5 minutes | Incremental indexing |
| Safety | Blocks and removals apply at once | A check just before returning |

Choose speed and availability over perfect freshness, with one exception: the safety row. Say this early, because it decides where caches are allowed.

## Capacity estimates

Assume a small ranking model costs 10 microseconds per item.

| Estimate | Working | So what |
|---|---|---|
| Score everything | 10M × 10 µs = 100 CPU seconds per request | Impossible, so build a funnel |
| Score 500 | 500 × 10 µs = 5 ms of CPU | Affordable |
| Fleet at peak | 20K × 500 = 10M scores/s, about 100 cores | Provision around 200 |
| Item features | 10M × 1 KB = 10 GB | Every ranker holds them in memory |
| Item vectors | 10M × 128 numbers × 4 bytes ≈ 5 GB | The index fits on one machine, replicate it |

The item features row means **scoring makes no network call per candidate**. Measure the 10 µs. The first conclusion survives being wrong by ten times.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Item | Title, price, stock, region, vector | `item_id`. The item database is the truth |
| Shopper profile | Recent views, user vector, blocks | `user_id` |
| Impression | What was shown and the features used | `request_id` |
| Event | A click, save or purchase | `event_id`, in Kafka |
| Candidate lists | Similar items, popular items, vector index | Item, region or vector |
| Model release | Models, item index and feature schema | One version number |

```
Truth
  items        PRIMARY KEY item_id      status, price, stock, region, version
  blocks       PRIMARY KEY (user_id, target_id)

Serving (all rebuildable)
  user:{id}          recent items, affinities, vector
  seen:{id}:{week}   Bloom filter
  similar:{item}     up to 100 item ids with scores
  popular:{region}   list
  served:{request}   items, positions, features, kept 24 h (also logged for training)
  vector index       item_id -> 128 numbers, per model release

Log
  events   key = user_id   {eventId, type, itemId, requestId, position, ts}
```

## API design

```
GET  /v1/recommendations?surface=home&limit=20&cursor=
     -> requestId, items, nextCursor
POST /v1/events    impressions and actions, batched -> 202
PUT  /v1/me/blocks/{targetId}   applied at once
```

The `requestId` matters more than it looks. It ties each later click to the exact ranking that caused it.

## High-level design

### When are recommendations computed?

Assume 500 million requests a day.

| | Nightly list per user | Online over precomputed parts |
|---|---|---|
| A request costs | One key lookup | Retrieval plus a model |
| Today's clicks | Ignored until tomorrow | Change the next page |
| A new product | Waits for the next run | Can appear in minutes |
| Scoring work here | 25 billion a day | 250 billion a day |
| Choose it for | Email, small catalogues, a tight budget | Home and product pages |

**My advice:** rank online, and keep vectors, similar-item tables and popular lists precomputed. Be honest that this costs about ten times more scoring. You are buying freshness, not efficiency.

### Draw this

![Recommender architecture: recommendation service calls candidate sources, feature store, ranker and item database, with events flowing to training](/diagrams/hld/48-recommendation-system/architecture-1-recommender.170c739a.svg "/diagrams/hld/48-recommendation-system/board-1-recommender.e63d5a77.svg")

Build it in this order:

1. **Request path:** candidate sources, then filter, rank and re-rank.
2. **Events:** collect impressions and actions.
3. **Training:** turn events into models and publish them through a registry.
4. **Fallbacks:** a cached popular list behind every stage.

### One home page, end to end

1. The shopper opens the home page. The service reads the model release pointer once, then the profile.
2. Five sources run in parallel and return about 1,000 IDs.
3. Duplicates, seen items, blocks and unavailable items drop out, leaving about 500.
4. The ranker scores them using item features it holds in memory.
5. The re-ranker cuts 100 to 20 with limits per seller and a slot for exploration.
6. The item database confirms the 20, and the response carries a `requestId`.
7. The features used are saved under that ID. The app reports which items appeared on screen and which were clicked.
8. Within seconds, the click updates the shopper's recent items, and the next page changes.

## Deep dives

### Where do candidates come from?

**The obvious approach** runs the ranking model over the catalogue. At 100 CPU seconds a request, it cannot work. A single cheap source cannot either, because each has a blind spot.

![The funnel from a 10 million item catalogue down to 20 results](/diagrams/hld/48-recommendation-system/funnel.d4e7834c.svg)

So run several in parallel, each with a quota and a 50 ms timeout:

| Source | Quota | Strong at | Weak at |
|---|---|---|---|
| Nearest vectors to the user | 400 | Items never linked before | Brand new items |
| Similar to recent views | 300 | This session | Needs shared history |
| Followed brands and sellers | 100 | Stated interest | Often empty |
| Popular by region | 150 | Anyone | Not personal |
| Fresh items | 50 | Giving new items a chance | Unproven quality |

The vector source uses two small networks. One turns the shopper into a vector, one turns each item into one, and a good match has a high dot product. Item vectors are computed ahead and placed in an approximate nearest neighbour index such as HNSW, so only the shopper side runs per request. Similar items are a nightly table of what is viewed or bought together, divided by each item's popularity so bestsellers do not match everything.

The orchestrator waits for all five up to the deadline, takes what arrived, and merges by item ID while remembering which sources proposed each one. That list of sources is itself a useful ranking feature.

**The trap:** ordering the merged list by each source's own score. A co-purchase count and a vector similarity are different units. The ranker puts everything on one scale.

> The funnel pattern is in [Search and Ranking](/system-design/playbooks/retrieval-and-ranking), and the index in [Vector Search](/system-design/core-concepts/35-vector-embeddings-and-ann-search).

### How do you make sure the wrong item never shows?

**The obvious approach** filters inside the index and trusts it. The index is minutes behind, so a product withdrawn for safety keeps appearing.

**Instead**, filter three times, each for a different reason:

| Where | What it removes | Why here |
|---|---|---|
| Inside retrieval | Wrong region or category | Keeps enough survivors |
| Before ranking | Seen, blocked, flagged unavailable | No model time wasted |
| Before returning | Anything the item database now rejects | The only up-to-date answer |

Price and stock are checked again at checkout. Blocks are read from their exact store, never only from a cache, so they apply to the next request.

**What fails next:** you take the nearest 400 and filter afterwards, and if only 1% match, you keep about 4. Push big fixed splits such as region into separate indexes, and retrieve again with a larger limit when too few survive.

Already-seen items can live in a [Bloom filter](/system-design/core-concepts/26-bloom-filter), a few KB per user per week, because hiding one unseen item is harmless. Blocks stay in an exact set.

### Why log what you showed?

![Feedback loop from served list to events, joined with served features into training data](/diagrams/hld/48-recommendation-system/feedback-loop.757ad01e.svg)

**The obvious approach** logs clicks. A click says yes, and only "shown and ignored" says no. Without it the model has no negative examples. So record impressions that actually reached the screen, not everything the server returned.

The second obvious approach rebuilds the features at training time by joining events to today's tables. Today's tables already include the purchase you are trying to predict. The model looks excellent offline and fails live, and nothing throws an error. This is called training/serving skew.

**Instead**, save the feature values at serving time and join on them:

```
SELECT s.features, COALESCE(MAX(label(e.type)), 0) AS y  -- no action is 0
  FROM served s                                -- the logged copy
  JOIN impressions i USING (request_id, item_id)      -- it was seen
  LEFT JOIN actions e                                  -- and then what
    ON e.request_id = i.request_id AND e.item_id = i.item_id
   AND e.ts < i.ts + window(e.type)
 GROUP BY s.request_id, s.item_id, s.features  -- one row per impression
```

**What fails next:** labels arrive late. A click follows in seconds, a purchase may take days. Choose a window per action, such as 30 minutes for a click and 7 days for a purchase, and do not treat a row as negative before its window closes.

> The events are facts and everything else is derived: [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### How does a click change the next page?

A nightly job is far too slow for the 5 second target, and updating the profile inside the click request ties two services together.

**Instead**, events go to Kafka keyed by `user_id`, and a stream job updates the shopper's recent items and each item's counts. The stream job replays events after a crash, and apps resend batches, so writes must be safe to repeat:

- Recent items are a sorted set keyed by item, so adding one twice changes nothing.
- Counts are written as window totals, "item 42, 10:00 window, 317 views", never "add one".
- Events are deduplicated by `eventId` for a day.

**What fails next:** the shopper refreshes before the stream job has run and sees the same items. The service records the IDs it just served and filters them at once, without waiting for the pipeline.

### What about a product nobody has seen?

![A new item gets a content vector, trial impressions, and then competes or fades](/diagrams/hld/48-recommendation-system/cold-start.d0ef9cbb.svg)

It has no behaviour, so build its vector from title, category, price and image. Then buy it some attention. Trying 100,000 new items a day on 1,000 impressions each is 100 million, about 2% of the 5 billion items seen daily (half of the 10 billion returned). A new **user** gets popular items for their region, then similar items from their first clicks.

**The trap:** "write the database, then send an event" silently loses products when the process dies in between. Publish the item through an [outbox or change data capture](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox), and have the indexer upsert by item version so a late event cannot restore old data.

### What breaks, and what happens next?

![Latency budget of 180 ms and the ladder of fallbacks from full pipeline to cached popular list](/diagrams/hld/48-recommendation-system/degradation.0cee7dd5.svg)

Every stage has a timeout and a cheaper answer behind it.

| Failure | What the shopper sees | How you recover |
|---|---|---|
| One source is slow | Slightly less variety | Drop it at 50 ms, rank the rest |
| Ranker down | A less personal order | Order by source rank and popularity |
| Feature store down | Popular and page-related items | Use request context only |
| Block store unreachable | A safe generic list | Cached vetted list, never an unfiltered one |
| Stream job lags | Recommendations feel stale | Keep serving, alert on lag |
| Bad model or index | Strange results | Point the release back to the last one |

**The trap:** fallbacks are quiet. Mark such responses and alert on their rate, or a broken model hides for weeks.

> See [Circuit Breakers](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Several candidate sources | Cover for intent, popularity and new items | More calls and quotas to tune |
| Item features in ranker memory | No lookup per candidate | Every update must reach every ranker |
| A final check before returning | Removed items never show | An extra read on each request |
| Exploration slots | You learn about new items | Slots spent on weaker ones |
| One release for models and index | Vectors never get mixed | Heavier rollouts |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| Start with the model architecture | Start with the funnel and the data loop |
| "Recommend the most popular items" | Popularity is one source and the last fallback |
| "Nightly job, and it is real-time" | Choose one, and name the cost |
| "Log clicks" | Log impressions too, with a `requestId` |
| "Deploy the new model" | Deploy model and index together |

**How deep to go:** with one to two years of experience, a funnel with several sources, event collection and a fallback make a strong answer. Senior candidates add skew, cold start, the latency budget and the feedback loop.

## 60-second recall

- **Funnel:** 10M, about 1,000 retrieved, about 500 ranked, 20 returned.
- **Sources:** vectors, similar items, followed, popular, fresh.
- **Filters:** at retrieval, before ranking, and at the end.
- **Training:** impressions plus the features as served.
- **Cold start:** content vectors and about 2% exploration.
- **Numbers:** 20K requests a second, 10M scores a second, 180 of 200 ms budgeted.
- **Line to remember:** you only learn about what you showed.

:::depth Senior | Ranking for more than clicks | Predict several outcomes and let the product set the weights.
A click-only model learns to love clickbait. Predict several things and combine them:

```
score = P(click) + 5*P(save) + 20*P(purchase) - 30*P(hide)
```

The weights here are examples. They are a product decision and can change without retraining. Start with logistic regression or boosted trees, and move to a neural network when data and gains justify it.

After ranking, look at the list as a whole: limit items from one seller or category, drop near duplicates, and reserve a slot for exploration.
:::

:::depth Senior | Releasing a model without silent garbage | Vectors from two model versions cannot be compared.
Search version 6 item vectors with a version 7 user vector and you get confident nonsense with no error.

Release the user model, item index, ranking model and feature schema as one version. Build the new index beside the old one, adding new products to both. A request reads the version pointer once and uses it throughout. Shadow it, move a small share of traffic, run an A/B test, and keep the old release loaded so rollback is one pointer change.
:::

:::depth Senior | Page two of a moving list | Rank once, then page through that answer.
If page two is ranked from scratch, scores have moved and the shopper sees repeats or misses items.

Rank more than you show, say 100, and keep that ordered list in a session cache for a few minutes. The cursor names the list, the offset, the viewer and the surface, and is rejected if the viewer or surface differs. Page two is then a slice.

Still run the final item check on each page, because an item can be withdrawn between pages. When the list expires or runs out, rank again and filter out what was already served. Each page needs its own impressions logged against the same `requestId` and its real position.
:::

:::depth Staff | The biases your own system creates | The data reflects your choices as much as the user's taste.
The first slot gets clicked because it is first. Feed position to the model in training and fix it to one value at serving. Popular items get shown, so they get more popular. Cap them and keep exploring.

You also learn nothing about items you never show. Keep a small randomised slice and log the probability of each choice, which lets you correct for it later. Hold back a small group of users for months to measure what the system does in the long run, beyond any two-week test.
:::

:::depth Staff | A catalogue 100 times larger | Memory assumptions break first.
At 1 billion items, 128-number vectors are 512 GB raw. Shard the index and compress vectors, accepting some lost recall. Every query now asks all shards, so tail latency grows.

Item features no longer fit in each ranker. Keep the hot ones locally and fetch the rest in one batched call, or add a light pre-ranker so fewer candidates need full features. Retrieval quotas and the latency budget need re-measuring, not scaling on paper.
:::
