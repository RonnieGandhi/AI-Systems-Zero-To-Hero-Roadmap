You have about 10 milliseconds to guess whether a person will click each of 200 ads. Ranking them well is not enough. The number itself becomes the bid, so a model that is confidently twice too high spends twice the money.

> **The answer in 30 seconds.** Score all candidates in one request: read the user's features once, run a cheap tree model on every ad and a deeper model on the best 50 when there is time. Correct the probabilities so they match real click rates. Log the features you served, join clicks to them, retrain daily and release new models gradually.

## Functional requirements

1. Given a user, a page context and about 200 ads, return a click probability for each.
2. Learn from impressions, clicks and conversions.
3. Handle new ads and new users sensibly.
4. Deploy, compare and roll back model versions.

**Out of scope:** the [auction itself](/system-design/problems/90-realtime-bidding-system), budgets and pacing.

**Ask before designing:** how much of the auction deadline is yours, and is the output used as a price or only as a ranking?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | p99 under 10 ms per request | One batched call, features in memory |
| Throughput | 50 million requests per second | A very large stateless fleet |
| Calibration | Predicted rates within 0.05 percentage points of observed, on average | A correction step and monitoring |
| Freshness | Base model daily, adjustments under 2 hours old | An automated training pipeline |
| Degradation | Always answer in time, even with missing features | Defaults and a fallback model |
| Rollback | Under 60 seconds | Previous model kept loaded |

## Capacity estimates

Take 50 million requests per second, 200 candidates each, 1 billion users with 2 KB of features, 2.5 million impressions shown per second and a 1% click rate. Assume one request in five gets the deep model.

| Estimate | Working | So what |
|---|---|---|
| Cheap scores | 50M × 200 = 10 billion per second | The first model must be very cheap |
| Tree hosts | 50M × 1 ms = 50,000 busy cores, on 64-core hosts at half load | About 1,600 hosts |
| Deep scores | 10M requests × 50 = 500M per second | About 500 GPUs at 1M batched scores each |
| Feature reads | 50M per second ÷ 100,000 per primary | 500 Redis primaries, sized by reads |
| Feature memory | 1 billion × 2 KB = 2 TB | Only 4 GB per primary |
| Impressions | 2.5M × 86,400 = 216 billion a day at most | Log features for a sample |
| Training rows | 10% sample = 21.6 billion, keep all 216M clicks and 1 in 10 non-clicks | About 2.4 billion, trainable every day |
| Feature log | 21.6 billion × 450 bytes | About 10 TB a day |

Say this aloud: **one feature read and one batched scoring call per request**. Anything you do per candidate is multiplied by 10 billion.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| User features | Long-term and session values with timestamps | `user_id`, in Redis |
| Ad features | Category, creative, smoothed click rate | `ad_id`, cached in each server |
| Impression record | Score, position, model version, sometimes the features | `impression_id` |
| Click or conversion | Which impression it followed | `impression_id` |
| Model version | Weights, feature list, calibration table, offline results | Version, in the registry |

```
Redis, the serving copy
  user:{u_abc123}   avg_ctr_7d, clicks_30d, top_category, long_updated_at,
                    session_depth, last_click_at, session_updated_at
                    key TTL 48 h

Event log, partitioned by user_id
  impressions  {impression_id, request_id, user_id, ad_id, position,
                raw_score, pctr, model_version, sampled_features or null}
  clicks       {impression_id, user_id, ad_id, clicked_at}

Object storage, the training truth
  train/date=.../   labelled rows, immutable once written
```

Two choices matter. Long-term and session fields carry **separate timestamps**, so a stalled stream job cannot hide behind a fresh daily batch. And Redis is only a serving copy: you can rebuild it from the batch tables and the event log.

## API design

```
POST /v1/predict   {request_id, user_id, context, ad_ids[], deadline_ms}
     -> {scores: [{ad_id, pctr, stage}], model_version, degraded}
POST /v1/events    {impression_id, user_id, ad_id, type: impression|click|conversion}
POST /v1/models/{version}/deploy     {traffic_percent}
POST /v1/models/rollback
```

`predict` is never retried. A late answer is the same as no bid. Events are retried and can arrive twice, so consumers treat "this impression was clicked" as a flag, not a counter. Return `degraded` so callers and dashboards know when a fallback was used.

## High-level design

### One model or two stages?

| | One deep model on all 200 | Trees on all, deep model on the best 50 |
|---|---|---|
| Accuracy | Highest possible | Nearly as good where it matters |
| Deep scores needed | 10 billion a second | 500 million, when one request in five qualifies |
| If the deep path is slow | No answer | Use the tree scores |
| Choose it for | Small traffic | This scale |

**My advice:** two stages. The first is a gradient-boosted tree model on CPUs, which is also your fallback. If an interviewer pushes for simplicity, ship only the trees first and add the second stage when its measured lift pays for the hardware.

> The same funnel shape appears in [Search and Ranking](/system-design/playbooks/retrieval-and-ranking).

### Draw this

```board
group green Serving, 10 ms: bidder predictor trees deep
group blue Learning loop: events stream online training registry

bidder [0,0] white: Bidder | 1 user, 200 ads
predictor [1,0] green: Predictor | builds features | watches the clock
trees [2,0] blue: Stage 1 trees | all 200 on CPU
deep [3,0] blue: Stage 2 deep model | top 50 on GPU | skipped if late
events [0,1] purple: Event log | served features | impressions, clicks
online [1,1] yellow: Online features | Redis by user
registry [2,1] white: Model registry | gates and rollout | previous kept
stream [1,2] blue: Stream jobs | session features | join clicks to views
training [2,2] blue: Training | daily base, hourly delta | fits calibration

bidder -> predictor
predictor -> trees
trees -> deep
online -> predictor
predictor ..> events: log
events -> stream
stream -> online
stream -> training
training -> registry
registry -> trees: models
```

1. **Serving:** one request, one feature read, batched scoring.
2. **Calibrate:** turn model output into real probabilities.
3. **Feedback:** log, join clicks, update session features.
4. **Release:** gates, shadow, canary, rollback.

### One prediction, end to end

1. The bidder sends one user, the page context and 200 ad ids.
2. The predictor reads the user hash from Redis with a 2 ms timeout. Ad features are already in its memory.
3. It builds 200 feature rows. User and context values are shared, only the ad columns differ.
4. The trees score all 200. If the clock and the request's value allow, the deep model rescores the best 50.
5. Each score passes through the calibration table that belongs to the model that produced it.
6. The response goes back. The impression record is written only if the ad is actually shown.
7. A click arrives later, is joined by `impression_id`, and becomes a training label and a session feature.

## Deep dives

### How do you fit in 10 ms?

**The obvious approach** scores one ad at a time, reading what it needs for each. It breaks at once: 200 reads of 0.5 ms each is 100 ms, ten times the whole budget.

**Instead**, one request carries all 200 ads, so the user is read once.

| Step | Budget |
|---|---|
| Read user features and build inputs | 2 ms |
| Trees on 200 ads | 1 ms |
| Deep model on 50 ads | 4 ms |
| Network, parsing, calibration | 3 ms |

Ad features live in process memory, refreshed about once a minute, because the active ad set is small and changes slowly. Time, device and page are computed on the spot. The predictor then watches the deadline:

```
user = read(user_key, timeout = 2 ms)  or  local_cache(user)  or  defaults
scores = trees(build(user, context, ads))
if elapsed <= 3 ms and request_qualifies:
    best = top 50 by calibrate(scores) × value_per_click
    scores[best] = deep(best)        # own timeout, keep tree scores on miss
return calibrate_per_model(scores)
```

Pick the best 50 by **expected value**, not by probability alone, or a valuable ad with a modest click rate is cut early.

**What fails next** is the tail. A store that answers in 0.5 ms on average can still take 20 ms once in a hundred calls. Waiting loses the auction, so the hard timeout and default values matter more than the average. Alert on the share of answers marked `degraded`, because this failure costs money without raising an error.

> Key design and hot keys: [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems). Dropping work on purpose: [Backpressure and Load Shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).

### Why does calibration matter so much?

**The obvious approach** judges the model by how well it ranks, using AUC. It breaks because AUC only measures order. Double every prediction and AUC does not move, while every bid doubles.

If a click is worth $0.10 and the true rate is 3%, a thousand impressions are worth $3.00. A model that says 5% bids $5.00, which is 67% too high, and a first-price auction charges you exactly that.

Two things push the number away from the truth.

**Downsampling.** Clicks are rare, so you train on all clicks and only 1 in 10 non-clicks. The model now believes clicks are about ten times likelier than they are. Undo it with the keep rate `w = 0.1`:

```
p_true = w·p / (w·p + 1 − p)        model says 9.2%  →  1.0%
```

**Model shape.** Trees and neural networks bend probabilities at the edges. Fit a small monotonic correction (isotonic regression) on recent data that was **not** downsampled, after the formula above. Store that table inside the model version, so a rollback takes its calibration with it.

The tree model and the deep model need **separate** tables. Share one and every degraded answer is biased in the same direction.

**Watch it** by bucketing predictions and comparing predicted with observed clicks in each bucket. The weighted average gap is the expected calibration error. Your target is 0.0005, which is 5% of a 1% click rate. A target like 0.01 is useless here, because it is as large as the thing you measure.

**What fails next:** a new traffic source arrives and the overall gap looks fine while that segment is far off. Check calibration per exchange, country and device. Refit the table on fresh data, which takes minutes, long before you could retrain.

### Where do training labels come from?

```board
title: Delayed label join
imp [0,0] white: Impression | features as served
wait [1,0] blue: Join state | keyed by user | 30 minute timer
row [2,0] green: Labelled row | written at timer end
click [0,1] white: Click | same impression id
train [2,1] yellow: Training data | immutable by date

imp -> wait
click -> wait: sets label 1
wait -> row
row -> train
```

A click comes seconds or minutes after the impression, and most impressions never get one. So "no click" is not an event. It is a **timer firing**. The stream job holds each sampled impression in keyed state, marks it if a click arrives, and writes the row when 30 minutes pass.

Do the arithmetic on that state. Holding every impression means 2.5M × 1,800 seconds = 4.5 billion records, about 450 GB at 100 bytes each. Joining only the 10% sample brings it to 45 GB.

Three traps sit here:

- **Writing positives early.** If clicked rows go out at once and unclicked rows wait, the newest hour looks full of clicks. Write both when the timer ends.
- **Duplicate events.** A retried click must not add a second row. The label is a flag on one impression.
- **Late clicks.** A click at minute 40 was already labelled 0. Accept that small error, and measure it, or your recalibration drifts low.

Conversions can take 24 hours, so they feed a separate, slower label.

Train on **the features you served**, not ones recomputed later. A recomputed "clicks today" includes clicks that happened after the impression, so the model looks great offline and fails live. A brand new feature has no served history, so backfill it with a point-in-time join and keep that run clearly versioned. A [feature store](/system-design/problems/99-ml-feature-store) exists to make this routine.

> Timers, watermarks and replay: [Event Time and Aggregation](/system-design/playbooks/event-time-and-aggregation).

### What about new ads and ad position?

A new ad has no history. Its raw click rate is 0 out of 0, and after one lucky click in three views it is 33%. **Blend it with a prior** from its category or advertiser:

```
ctr = (clicks + k × prior) / (views + k)       k = 1,000 views, prior = 1.2%
new ad, 3 views, 1 click:  (1 + 12) / 1,003  =  1.3%
```

As views grow past `k`, the ad's own record takes over. Content features such as category and creative size help too, because they transfer between ads.

Priors alone keep a weak estimate weak forever. Give about 1% of traffic to exploration with Thompson sampling: draw a rate from each ad's uncertainty range, so unknown ads sometimes win and get measured.

**Position** is the other bias. Top slots get more clicks whatever the ad. Feed position to the model in training, then fix it to slot 1 at serving, so candidates compare fairly. The output now means "probability if shown in slot 1". That is **not** the probability for slot 3, so the auction must multiply by a measured slot factor before it prices anything. Say this, or your calibration story has a hole.

### How do you ship a new model safely?

**The obvious approach** deploys whatever scored best offline. It breaks when the offline gain came from a leaked feature, or when a logging bug changed the data.

1. **Data gates** before training: block the run if click rate or a feature distribution jumps.
2. **Offline gates:** log loss, AUC and calibration on a later day no worse than the current model.
3. **Shadow** 1% of traffic: score, log, do not bid with it.
4. **Canary** 5%, then 50%, then all. Compare predicted with observed clicks and revenue per thousand impressions.
5. **Roll back** by flipping to the previous weights, still loaded in memory.

A model version is weights, feature list, transforms and calibration table together. A server refuses to load a version whose features it cannot build.

**What fails next** is a slow regression that passes the canary and shows a week later. Keep alerting on live calibration and log loss against the trailing week, not only during rollout.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Feature store slow or down | Slightly worse ads | 60 second local cache, then typical population values |
| One Redis primary fails | About 1 in 500 users on defaults for some seconds | The replica is promoted |
| Deep model or GPUs down | Slightly weaker ranking | Calibrated tree scores only |
| Stream job stalls | Session signals go stale | Ignore session fields older than 1 hour, restart from checkpoint |
| Event log unavailable | Nothing at serving time | Buffer briefly, then drop and record the gap, exclude it from training |
| Bad model released | Bids too high or too low | Flip to the previous version, refit calibration |
| Training job fails | Nothing at first | Keep serving yesterday's model and alert |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Two stages | Accuracy at a bearable cost | Two models to train and calibrate |
| Downsampling | Much cheaper training | A correction you must not forget |
| Sampled feature logs | Affordable storage and join state | Less data for rare ads |
| Daily base model | Stable and simple | Slow to react to trends |
| Deadline fallback | Always answers | Weaker scores under load |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "We optimise accuracy" | Always saying "no click" is 99% accurate, so use log loss and calibration |
| "A big neural network on every ad" | Cheap model on all, expensive model on few |
| "Compute features at request time" | Precompute, and read once per request |
| "Label it 0 if there is no click" | No click is a timer on the join, with a stated window |
| "Deploy the best offline model" | Shadow and canary, offline gains often vanish |
| Ignoring the sampling | Correct the probability after downsampling |

**How deep to go:** with one to two years of experience, a feature store, a model service and a feedback loop make a solid answer. Senior candidates are expected to bring up calibration, label delay and skew.

## 60-second recall

- **Request:** one user read, 200 ads, batched.
- **Models:** trees on all, deep model on 50, trees as fallback.
- **Calibrate:** undo downsampling, then isotonic, one table per model.
- **Labels:** join clicks to served features, write at 30 minutes.
- **Cold start:** priors plus a little exploration.
- **Release:** gates, shadow, canary, instant rollback.
- **Line to remember:** the probability is the price.

:::depth Senior | Learning faster than once a day | Freshness helps until it forgets.
A new campaign or news event changes click behaviour within hours. Retraining the full model hourly is expensive.

Train a small **delta** on the last hours and blend it, for example 0.7 base and 0.3 delta. Each hour, score the last hour of labelled data with and without the delta. If the blend's log loss is worse than the base alone, shrink the delta's weight towards zero automatically. Fit calibration on the blend, not on the parts.

Remember the label window. Data can only be trained on after its 30 minute timer has fired, so "hourly" means the model is between 30 minutes and two hours behind, not live.

A model that only learns from recent data forgets rare patterns, such as weekend or holiday behaviour. Keep the daily base as the anchor, and start each delta fresh from it instead of stacking deltas for weeks.

Ship the delta like any model, with its own version and rollback. It changes many times a day, so its gates must be automatic: log loss, calibration gap and the spread of scores compared with the previous hour.
:::

:::depth Senior | When features are missing | Decide the fallback before the outage.
| Failure | Fallback |
|---|---|
| Feature store slow | Values cached locally for 60 seconds |
| No cache entry | Typical population values |
| Session feature too old | Treat as missing |
| Deep model down | Tree scores only |

Defaults are not neutral. If training data never contained a missing user profile, a row full of medians is a user the model has never seen, and its probability can be far off. Train with whole feature groups randomly blanked, at roughly the rate you expect in production plus some margin.

Then monitor calibration on degraded answers separately. If they run high, you overbid exactly when your system is unhealthy. A simple and honest safety valve is to multiply degraded scores by a factor below 1 until the gap is measured, so the bidder spends less when it knows less.

Alert on the share of degraded answers. Nothing errors, so revenue leaks quietly.
:::

:::depth Senior | Position bias, more carefully | The model learns from what it chose to show.
Good ads get good slots, so position and quality are tangled in the logs. Feeding position as a feature only partly separates them, because the model rarely saw a weak ad in slot 1.

Shuffle positions for a tiny share of traffic. There, the difference in click rate between slots is caused by the slot alone. That gives you the slot factors the auction needs, and a way to check the model's "slot 1" output.

The other method is **inverse propensity weighting**: weight each click by 1 divided by the chance that its slot was looked at. A click in a slot seen 25% of the time counts four times. It removes the need for a position feature, but weights for rarely seen slots become large and noisy, so clip them.

Both methods cost some revenue on the shuffled traffic. It buys an estimate you can trust.

Check the slot factors again after any page redesign, because they describe the layout as much as the user.
:::

:::depth Staff | Ten times the traffic | Reuse work before you add machines.
500 million feature reads a second would need about 5,000 primaries. A Redis cluster is not comfortable at that size, and even 500 primaries with replicas is better run as several independent clusters split by user hash.

The same user often appears in many requests within seconds, because one page has several slots and a session loads several pages. Route calls by a hash of `user_id` to the same predictor host, and its local cache starts to hit. Measure the hit rate before you count on it.

Then cache final scores for an identical user, ad and context for a few seconds. Trim the hash to fields the model actually uses, and compress it, since 500M × 2 KB is 1 TB a second on the network.

Shrink the models last: fewer trees, quantised weights, a small model distilled from the deep one. Under overload, drop stage 2 first. Compare revenue lost with hardware saved for each step.
:::

:::depth Staff | The feedback loop | Ads you never show never improve.
The model only sees outcomes for ads it picked and won. A wrong low score can persist forever, since no new data arrives to correct it. Worse, next week's model trains on data shaped by this week's mistakes.

Keep a small random or exploratory slice and record that it was exploratory, with the probability of being chosen. It gives unbiased data for evaluation as well as for training, and it is the only fair way to compare a new model against the one that generated the logs.

Also guard the pipeline itself. A logging bug that drops clicks looks exactly like users losing interest, and the retrained model will bid lower everywhere. Block a training run when the click rate, row count or feature distributions jump compared with the same weekday, and require a person to release it.

Record the gap on a dashboard the business reads, not only the ML team.
:::
