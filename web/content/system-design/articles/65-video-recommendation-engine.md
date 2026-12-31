You have 500 million videos, a few hundred milliseconds, and one screen with room for twenty. No good model can score everything, so the design is a funnel: cheap methods that narrow, then expensive ones that order.

> **The answer in 30 seconds.** Fetch a few hundred candidates from several sources, mainly a nearest-neighbour search over video embeddings. Score only those with a ranking model. Then apply hard rules and diversity. Stream recent watches into features, train embeddings offline, and ship each model together with the index built from it.

## Functional requirements

1. Recommend videos on home, up next and similar.
2. Learn from watches, likes and skips.
3. Handle new users and new videos.
4. Never show blocked or unsafe videos.

**Out of scope:** upload, [transcoding](/system-design/problems/60-video-transcoding-pipeline) and playback.

**Ask before designing:** what is the product optimising for, how quickly must a watch change the next list, and how soon must a new upload be eligible?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | A page within 200 ms | A funnel with a budget per stage |
| Freshness | Recent watching counts within 5 minutes | Streamed features |
| New content | A new video is eligible within 1 hour | Incremental index updates |
| Availability | 99.99%, never an empty page | Layered fallbacks |
| Safety | Filters apply even on fallback paths | Eligibility checked on every read |
| Scale | 500M videos, 200,000 requests a second | Retrieval before ranking |

## Capacity estimates

Assume 500 million videos, 200,000 recommendation requests a second and 5 billion watches a day.

| Estimate | Working | So what |
|---|---|---|
| Ranking load | 200,000 × 500 candidates = 100M scores/s | Scoring the whole catalogue is impossible |
| Accelerators | 100M ÷ 1M scores/s each = 100 | Every cache hit comes off the top |
| Raw vectors | 500M × 256 floats × 4 bytes = 512 GB | Too big to replicate freely |
| Compressed vectors | 500M × 64 bytes = 32 GB, plus IDs and index overhead | Fits one machine, so replicate for throughput |
| Watch events | 5B ÷ 86,400 = 58,000 a second | A normal streaming job |
| Impressions | Up to 200,000 × 20 = 4M shown items a second | Batch them, and sample what you log in full |
| Time budget | Features 10, retrieval 20, ranking 40, rules 10 ms | The rest of 200 ms is network and margin |

The accelerator speed is an assumption to benchmark. Say this aloud: **you cannot score the catalogue, so the whole design is a funnel.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Video (truth) | Metadata, state, region limits | Video ID |
| User features | Recent watches and interests | User ID, in a cache |
| Embedding index | A vector for every video | Index version |
| Model version | Towers and ranker, tied to an index | Model registry |
| Event | Impression, watch, like, hide | Event ID, logged by user |
| Cached list | The last good recommendations | `(user_id, context)` |

```
videos      (video_id PK, channel_id, state, safety, regions, published_at)

feature store
  user:{id}       recent_watches[50], interest_vector, updated_at
  video:{id}      stats, embedding by index version
  hidden:{user}   videos and channels this user rejected
  recs:{user}:{context}  { items, model_version, index_version, created_at }

event       (event_id, request_id, user_id, video_id, type, position,
             source, model_version, ts)     log partitioned by user_id

registry    (release_id, user_tower, video_tower, index_path, ranker, status)
```

The video table is the truth. Features, index and cached lists are derived and can be rebuilt. `request_id` ties an impression to what happened next.

## API design

```
GET  /v1/recommendations?context=home|up_next|similar&videoId=&cursor=
     -> { requestId, items: [{videoId, reason}], nextCursor }
POST /v1/events    { eventId, requestId, type: impression|watch|skip|like|hide, videoId, ... }
```

Log impressions, not only clicks. Without what was shown and ignored, you have no negative examples. The `eventId` lets a resent event count once. The cursor points into the list already computed, so scrolling does not repeat or skip items.

## High-level design

### Precompute, or compute when asked?

| | Precompute a list per user | Compute at request time | Compute, with a cached fallback |
|---|---|---|---|
| Reaction to the last video | Hours late | Immediate | Immediate |
| Serving cost | Low | High | High |
| Wasted work | Users who never return | None | Little |
| If the ranker is down | Still works | Blank page | Slightly stale page |

**My advice:** the third. Home and "up next" depend on what someone just watched. Keep the last good list for a few minutes. Serve it for quick refreshes and failures, and recompute after a new watch. Pure precomputation is fine for a weekly email.

> This funnel appears everywhere. See [Search and Ranking](/system-design/playbooks/retrieval-and-ranking), and compare [shopping recommendations](/system-design/problems/48-recommendation-system).

### Draw this

```board
group green Request path: rec ann features ranker
group blue Fast loop: events stream
group purple Slow loop: lake train

viewer [0,0] white: Viewer | home and up next | sends events
rec [1,0] blue: Rec service | merges candidates | rules and diversity
ann [2,0] yellow: ANN index | compressed vectors | replicated
features [1,1] yellow: Feature cache | recent watches | last good list
ranker [2,1] blue: Ranker | scores a few hundred | several outcomes
stream [1,2] blue: Stream job | updates history | within seconds
events [1,3] purple: Event log | impressions, watches
lake [2,3] yellow: Data lake | features as served
train [3,3] blue: Training | new model and index | shipped as one pair

viewer -> rec: get
rec -> ann: find
rec -> features
rec -> ranker
viewer ..> events: watches
events -> stream
stream -> features
events -> lake
lake -> train
train ..> ann: index
train ..> ranker: model
```

Draw the request path first, then the fast feedback loop, then the slow training loop.

### One home page, end to end

1. The app asks for the home list.
2. The service reads the user's recent watches, hidden items and any cached list.
3. The user tower turns that history into a vector.
4. Candidate sources run in parallel with a shared deadline.
5. The results are merged, duplicates and ineligible videos removed, leaving about 500.
6. The ranker fetches video features and scores them all in a batch.
7. Rules and diversity pick 20, with a couple of exploration slots.
8. The list is cached, returned with a `requestId`, and the impressions and watches that follow are logged against it.

## Deep dives

### Where do the candidates come from?

**The obvious approach** scores every video for this user. At 1 million scores a second per accelerator, one request over 500 million videos takes 500 seconds.

**Instead**, merge several cheap sources:

```board
title: The funnel
towers [0,0] white: Two-tower search | about 400
cowatch [0,1] white: Co-watch lists | about 100
other [0,2] white: Other sources | subs, trending, fresh | about 100
merge [1,1] blue: Merge and filter | dedupe, eligibility | about 500 left
rank [2,1] blue: Ranker | scores them all
rules [3,1] green: Rules | diversity, caps | 20 shown

towers -> merge
cowatch -> merge
other -> merge
merge -> rank
rank -> rules
```

- **Embedding search:** a "two-tower" model maps users and videos into the same space, and approximate nearest neighbour (ANN) search finds close videos.
- **Co-watch:** people who watched this also watched those, precomputed per video.
- **Subscriptions, trending and fresh uploads.**

Two towers are fast because user and video are encoded separately, so every video vector is computed ahead of time. That is also their limit: they cannot use facts about the pair, such as how often this viewer has watched this channel. The ranker can, on a few hundred items.

Compression with inverted lists and product quantisation (IVF-PQ) searches only the closest clusters and stores short codes. Searching more clusters finds more of the true neighbours and takes longer, so tune it against an exact search on a sample.

**The trap:** fetch 500, then remove watched and blocked videos, and a heavy viewer is left with 20. Fetch more than you need, or filter inside the search.

**What fails next:** one source is slow. Give the sources a shared deadline, such as 20 ms, and rank whatever arrived.

> Background: [Vector Search](/system-design/core-concepts/35-vector-embeddings-and-ann-search).

### What should the ranker optimise?

**The obvious approach** predicts clicks. You train a clickbait machine: lurid thumbnails win and viewers leave after ten seconds.

Raw watch time has its own bias. Half of a 60 minute video is 30 minutes, which beats all of a 5 minute one.

**Instead**, predict several outcomes and combine them with weights the product team owns:

```
score = w1·P(click) · E[watch time | click]
      + w2·E[fraction watched]
      + w3·P(like or share)
      - w4·P(hide or "not interested")
```

Changing a weight then changes behaviour without retraining.

Items shown at the top get clicked because they are at the top. Feed the position to the model during training, then give every candidate the same position when serving.

**The trap:** training on today's feature values for last week's clicks. A video's view count now includes the views your recommendation caused, so the model looks brilliant offline and fails live. Log **the feature values used at serving time** with each impression, or join them strictly as of that moment.

**What fails next:** the ranker is overloaded. Cut the candidate count first, say from 500 to 200, before dropping ranking altogether.

### How does it stay fresh without retraining?

**The obvious approach** retrains every few minutes. Training on a month of events takes hours, and the index would have to be rebuilt each time.

**Instead**, change the inputs. The user tower takes the recent watch history as input. A [stream job](/system-design/core-concepts/20-stream-processing-basics) keyed by user updates that history within seconds, so the next request produces a different user vector from the same model. The job keeps the list in checkpointed state, drops repeated event IDs and writes the whole list each time, so a replayed watch cannot appear twice.

A new video has no watches. Compute its embedding from title, description and frames with the video tower, and add it to a small side index that is searched alongside the main one and merged at the next rebuild. Give it a few exploration slots so it can earn signal.

A new user gets popular videos for their language and country, plus whatever they pick during onboarding. Their first few watches quickly take over.

**What fails next:** the stream job lags. Recommendations are still served, only slightly behind. Alert on lag, because nothing else will complain.

### Why must the model and index ship together?

**The obvious approach** deploys a new model the way you deploy code, and refreshes the index on its own schedule.

A user vector from model 8 compared with video vectors from model 7 is meaningless, and **nothing errors**. The numbers still multiply. You just get poor results.

**Instead**, make one release out of the user tower, video tower and index:

1. Encode all videos with the new video tower and build the index.
2. Load the new pair beside the old one.
3. Compare on a sample: recall, coverage and latency.
4. Move a small share of users, choosing tower and index by the same release ID.
5. Keep the old pair loaded for rollback.

Videos uploaded during the build must be encoded by both versions, or they vanish when you switch. Cached lists carry their versions for debugging.

**What fails next:** a release passes offline checks and hurts users. Roll back both halves together, automatically if watch time or hides move sharply.

### How is the list kept safe, varied and never empty?

**The obvious approach** takes the top 20 by score. The same channel fills half of them, because everything similar scores alike.

**Instead**, after ranking:

- Drop blocked, removed, region-restricted and hidden items.
- Pick one at a time, lowering the score of anything too similar to what is already chosen (maximal marginal relevance).
- Cap each channel at, say, 3 of the 20.
- Keep about 10% of slots for exploration.

Recheck eligibility when serving a cached list too, because a video can be removed after it was cached. Push takedowns to a small in-memory deny list on the serving hosts, so they apply in seconds.

**What fails next:** a stage is down. If the ranker is slow, return retrieval order. If retrieval fails, return the cached list, then trending for the region. Safety filters are never skipped. A [circuit breaker](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) stops you waiting on a dead stage.

### How do you fetch features fast enough?

**The obvious approach** has the ranker read each candidate's features one at a time. At 500 candidates and 1 ms a read, that is half a second, several times the whole budget.

**Instead**, fetch in layers:

1. Keep the features of popular videos in memory on the ranking hosts, refreshed every minute or so. A small share of videos appears in most candidate lists.
2. Fetch the rest with one batched read per shard, in parallel.
3. Set a deadline, such as 10 ms. A missing feature gets a default that the model also saw in training.

User features are read once per request and reused for every candidate. Compute them with **the same code or definitions** for training and serving. Two implementations of "watches in the last 7 days" that differ by a time zone will quietly lower quality.

**What fails next:** a pipeline bug writes zeros into one feature. Nothing errors and ranking degrades. Monitor the distribution of each served feature and how often the default is used, and alert on sudden shifts.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Ranker slow or down | Weaker ordering | Retrieval order behind a breaker |
| ANN index unavailable | Less personal list | Co-watch lists and cache, replicas take over |
| Feature store down | A generic page | Cached list, then regional trending |
| Stream job lags | List ignores the last few watches | Replay from the log |
| Event log drops impressions | Nothing at once | Alert on volume, exclude the gap from training |
| Bad model release | Odd recommendations | Roll back the pair |
| One video goes viral | Hot feature reads | Keep popular video features in memory |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Compute at request time with a cache | Reacts to the last watch | A higher serving cost |
| Retrieve, then rank | Affordable scoring | Videos missed at retrieval are never ranked |
| Compressed, replicated index | Simple scaling for throughput | Some search accuracy |
| Offline training, live features | Fresh results without constant retraining | The model itself lags new trends |
| Exploration slots | New videos can earn signal | Slightly weaker results right now |
| Log features as served | No leakage in training | A large logging volume |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "A neural network recommends videos" | Retrieval, ranking, rules, each with a budget |
| "We optimise click-through rate" | Several signals, with satisfaction guarding clicks |
| "Retrain often for freshness" | Fresh inputs at request time, retraining on a slower clock |
| "Deploy the new model" | Deploy model and index as one versioned pair |
| "Cache the results" | Say the lifetime, and recheck eligibility on read |
| "Join the latest features for training" | Use the values that existed when you served |

**How deep to go:** with one to two years of experience, a two-stage funnel with a feedback loop and cold start is a strong answer. Senior candidates are expected to raise version skew and training data leakage.

## 60-second recall

- **Funnel:** several sources, a few hundred candidates, rank, rules, top 20.
- **Retrieval:** two-tower plus ANN, with compressed vectors, replicated.
- **Objective:** more than clicks.
- **Freshness:** recent history at request time.
- **Versioning:** model and index switch together.
- **Training:** features as served, position accounted for.
- **Fallback:** retrieval order, cache, trending, always filtered.

:::depth Senior | Exploration you can learn from | Random slots are only useful if you record why they appeared.
If you show only what the model likes, you collect data only about what it likes, and it grows more certain of its own taste. A new creator with no watches never gets shown, so never gets watches.

Give a small share of slots to uncertain items. The simplest rule picks at random from a quality-filtered pool. Thompson sampling does better: keep a distribution for each item's success rate, draw one sample from each, and show the highest draws. An item with 2 successes in 10 tries has a wide distribution and sometimes wins. One with 2,000 in 10,000 is precise and wins only if it is really good.

Log the source and the probability of each shown item. That lets you weight examples to correct for the sampling in training, and estimate how a new policy would have done before you launch it.

Protect new creators deliberately, with a guaranteed small number of impressions that passes safety checks first.
:::

:::depth Senior | Choosing an ANN index | Memory, recall and update cost pull in different directions.
A graph index (HNSW) gives high recall at low latency, but keeps full vectors and links in memory. For 500 million vectors of 256 floats that is over 512 GB per copy before links, and deletions are awkward.

An inverted file with product quantisation (IVF-PQ) clusters the vectors, searches only the nearest clusters and stores each vector as a short code, such as 64 bytes. It uses about a sixteenth of the memory, at lower recall, and needs training on a sample of vectors. If the content mix shifts, the clusters fit badly until retrained.

You can recover accuracy by fetching extra candidates from the compressed index, say 1,000, and rescoring them with full vectors read from a separate store.

Measure recall against an exact search on a sample of queries, because a degraded index raises no error either. Replicate for throughput. Shard only when one copy no longer fits, since sharding makes every query touch every shard.
:::

:::depth Senior | Training the two towers | Where the negatives come from decides what the model learns.
Positives are easy: a user watched a video for a meaningful time. Negatives are not, because nobody rejects the 500 million videos they never saw.

A common choice is to use the other videos in the same training batch as negatives. It is cheap, but popular videos appear in batches more often, so they are punished as negatives more than they deserve. Correct by subtracting the log of each item's sampling frequency from its score during training.

Impressions that were ignored are tempting negatives. They suit the ranker well, since they are the choices it must separate. For retrieval they mislead, because everything shown was already somewhat relevant.

Split training and evaluation by time, never at random. A random split lets the model see the future of each user, and the offline number will flatter you. Train on the past weeks, test on the day after, and compare against the model now serving.
:::

:::depth Senior | Knowing whether it got better | Offline scores propose, online experiments decide.
A better offline metric often fails to move user behaviour, because the data came from the old system's choices. Videos the old model never showed have no labels, so a new model that would surface them gets no credit.

Run A/B tests with assignment by user, not by request, and log which model and index served each impression. Decide the sample size and duration in advance.

Watch guardrails alongside the headline number: hides, reports, session returns, creator concentration and latency. Short-term watch time can rise while satisfaction falls.

Keep a small long-running holdout on the older system to see effects that take weeks to appear, and roll back automatically on a sharp drop. Be careful that both arms feed the same training data, which lets the treatment leak into the control over time. The holdout then understates the difference. Training a separate model for it is cleaner and costs more.
:::

:::depth Staff | What breaks first at ten times the traffic | Ranking compute, then feature reads.
At 2 million requests a second, ranking 500 items each is a billion scores a second, or 1,000 accelerators at the assumed speed. The levers are fewer candidates, a cheap first-pass ranker that cuts 500 to 100, request batching on accelerators, and longer cache lifetimes for passive visitors.

Feature reads multiply too: one request touches hundreds of videos, so 200 million to a billion lookups a second. Keep popular video features in process memory on the ranking hosts, batch the rest, and shard the store by video ID. Watch hot videos, since one viral item is in almost every candidate set.

Impression logging reaches 40 million items a second. Sample full feature logging, keep the small fields for everything, and record the sampling rate so training can correct for it.

Then split by region, with an index holding only what that region may show. A region then fails or rolls back on its own, and its index is smaller. The cost is building and versioning several releases instead of one.
:::
