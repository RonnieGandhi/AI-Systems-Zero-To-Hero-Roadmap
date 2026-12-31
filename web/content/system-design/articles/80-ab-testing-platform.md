Showing half your users a new button is easy. Keeping each person on the same side, counting them honestly, and stopping your own team from declaring victory too early is the real design.

> **The answer in 30 seconds.** Hash the user id with a salt to pick a variant inside the SDK, so assignment needs no network call. Log an exposure when the user actually sees the change, aggregate events through a stream into an analytics store, and compute results with statistics that survive early peeking. Watch for harm and broken traffic splits automatically.

## Functional requirements

1. Create experiments with variants, traffic share, target audience and metrics.
2. Give each user a stable variant.
3. Collect exposure and conversion events and report lift with confidence intervals.
4. Stop a harmful experiment automatically or by hand.
5. Run many experiments without them contaminating each other.

**Out of scope:** feature flag governance, which overlaps but is its own design, and recommendation or bandit algorithms.

**Ask before designing:** is assignment on servers, in browsers or both, how fresh must results be, and do users affect each other, as in a marketplace or a social feed?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Assignment latency | Under 5 ms p99 | Evaluate locally from cached config |
| Stickiness | Same user and config, same variant, always | A deterministic hash, no random draw |
| Availability | 99.99% for assignment | It works when the platform is down |
| Freshness | Events visible within 5 minutes | Streaming aggregation |
| Safety | A bad variant stopped within about 20 minutes | Automated guardrails |
| Trust | No result shown as final before it is valid | Sample size rules and traffic split checks |

## Capacity estimates

Take 500 million users, 1,000 running experiments, 500,000 assignment decisions per second and 50 billion events a day of about 100 bytes each.

| Estimate | Working | So what |
|---|---|---|
| Event rate | 50B / 86,400 = about 580K per second | A partitioned log, never a database write per event |
| Raw volume | 50B × 100 bytes = 5 TB a day | Archive in object storage, 450 TB for 90 days |
| Log retention | 5 TB × 7 days × 3 copies = 105 TB | Seven days of replay is a real cost |
| Query store | About 500M daily rollup rows, 30 GB a day | Query per-user summaries, not raw events |

Say this aloud: **assignment scales for free because it is a hash, so the hard system is the event pipeline**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Layer | A salt and 10,000 buckets | Layer id |
| Experiment | Layer, bucket range, variants and weights, metrics, state | Experiment id |
| Config version | Snapshot of all running experiments | Version number |
| Event | Event id, user, experiment, variant, type, value, time | `event_id` for dedup |
| Daily rollup | Per user, per experiment: exposures, conversions, revenue | `(experiment, day, user)` |

```sql
-- PostgreSQL: the truth for configuration
layers      (layer text PRIMARY KEY, salt text)
experiments (id uuid PRIMARY KEY, layer text, bucket_start int, bucket_end int,
             primary_metric text, guardrails jsonb, state text,
             planned_per_arm int, started_at timestamptz)
variants    (experiment_id uuid, name text, weight int, config jsonb)

-- ClickHouse: the truth for analysis, one row per user per day
CREATE TABLE user_rollups (
  experiment_id UUID, variant String, user_id String, day Date,
  exposures UInt32, conversions UInt32,
  revenue_minor UInt64,            -- integer minor units, never a float
  version UInt64                   -- highest wins
) ENGINE = ReplacingMergeTree(version)
ORDER BY (experiment_id, variant, user_id, day);
```

Saving an experiment must reject a bucket range that overlaps another in the same layer. Do it in one transaction that locks the layer row, or two people can claim the same buckets at once. In PostgreSQL an exclusion constraint on `(layer, int4range)` for live experiments, with the `btree_gist` extension, does the same job.

## API design

```
POST /v1/experiments                     layer, variants, traffic, metrics
POST /v1/experiments/{id}/pause          manual kill switch
GET  /v1/config?since={version}          snapshot for SDKs
GET  /v1/assignments?userId=             for clients that cannot run the SDK
POST /v1/events                          batch of {eventId, userId, experimentId,
                                                   variant, configVersion, type}
GET  /v1/experiments/{id}/results        lift, interval, validity, warnings
```

The results response must say whether the numbers are **valid to act on**: planned sample reached, traffic split healthy, minimum runtime passed. Do not return "ship it" just because a p-value is small.

The collector answers only after the log has accepted the batch. An SDK that gets no answer sends the same events, with the same ids, again.

## High-level design

### Where is the variant decided?

| | Inside the app's SDK | By an assignment service |
|---|---|---|
| Latency | Microseconds | A network round trip |
| If the platform is down | Keeps working from cached config | Needs a fallback |
| Config changes | Arrive within the refresh interval | Immediate |
| Choose it for | Servers and apps you control | Thin clients, or targeting rules that must stay private |

**My advice:** hash in the SDK and offer the service as a fallback for thin clients. Both run the same function on the same config, so they agree.

### Draw this

```board
group green Assignment: config relay app
group purple Event pipeline: log stream

config [0,0] yellow: Config database | layers, experiments | versioned
relay [1,0] white: Config relay | snapshot pushed | or polled
app [2,0] green: App with SDK | hash, then variant | cached config
collector [3,0] white: Event collector | batches | acks once logged

guard [0,1] red: Guardrail monitor | harm and split checks | pauses experiment
stream [2,1] blue: Stream job | dedup, first exposure | daily totals
log [3,1] purple: Event log | keyed by user id

stats [0,2] blue: Stats job | hourly lift | and intervals
olap [2,2] yellow: Analytics store | per-user rollups
archive [3,2] yellow: Raw archive | replay and audit

config -> relay
relay -> app
app -> collector
collector -> log
log -> stream
log ..> archive
stream -> olap
stream ..> guard
olap -> stats
guard !> config: pause
```

Build it up on a real whiteboard in this order:

1. **Assignment:** hash, bucket range, variant.
2. **Measure:** exposure and conversion events into an aggregate.
3. **Judge:** statistics over per-user totals.
4. **Protect:** guardrails, split checks and a kill switch.

### One experiment, end to end

1. A team creates a checkout button test in the `checkout` layer at 20%, with conversion as the primary metric and crash rate as a guardrail.
2. The config is compiled into version 4812 and relayed to every SDK.
3. A user opens checkout. The SDK hashes, finds the user inside buckets 0 to 1999, and picks green.
4. When the button renders, the SDK logs an exposure. A purchase later logs a conversion.
5. The collector appends both to the log. The stream job dedupes them and updates that user's row.
6. Hourly, the stats job compares the arms. Until the planned size is reached, the page says so.

## Deep dives

### How does a user always get the same variant?

**The obvious approach** draws a random number on first visit and stores it. That is a read on every page load and a write for every new user, a store that must answer 500,000 times a second, and a flicker when two devices draw at once.

**Instead**, compute it:

```
bucket = murmur3(layer_salt + ":" + user_id) % 10000
if bucket not in [exp.start, exp.end): not in this experiment

v = murmur3(experiment_id + ":" + user_id) % 10000
walk the variants, adding weight × 100, and take the first that exceeds v
```

```diagram
checkout layer, 10,000 buckets
0              500               2000              4000                 10000
[ button at 5% | room to ramp    | page layout     | free                   ]
[ button after ramp to 20%       | page layout     | free                   ]
```

An experiment at 5% owns buckets 0 to 499. Ramping to 20% extends the range to 0 to 1999. Everyone already inside stays inside, and the second hash keeps them on the same side. Using one hash for both would be a trap: the users in buckets 0 to 499 would all fall on the control side of a 50/50 split.

**What fails next** is config skew. For up to a refresh interval, two servers can hold different versions, so a user may see the old answer on one and the new answer on another. A ramp only adds users, so this is mild. A pause or a weight change is not, which is why each event carries its `configVersion` and analysis can exclude the changeover.

Changing the salt or the variant weights on a running experiment moves people between sides and ruins the data. Also pick the unit on purpose. A logged-out device and a logged-in user hash differently, so a user can switch sides at login unless you keep hashing the device id for that experiment.

### How do two teams test the same page at once?

**The obvious approach** lets every experiment draw from all users. Team A tests a button colour and team B tests the page layout. Some combinations are broken, such as a green button on a green layout, and neither team knows the other exists.

**Instead**, group experiments into **layers**. Experiments that could clash share a layer and get separate bucket ranges, so no user sees both:

| Layer | Salt | Experiments |
|---|---|---|
| Checkout page | `checkout` | Button colour 0 to 1999, layout 2000 to 3999 |
| Ranking | `ranking` | New model 0 to 4999 |

Experiments in different layers have different salts, so their users overlap independently. Each arm of the ranking test contains about the same mix of button colours, and the effects do not bias each other unless they truly interact.

**What fails next** is capacity: one layer holds 100%, so two 50% tests fill it. When a range is reused, its users carry habits from the old test, so wait. Change the layer salt only when nothing else in that layer is running, because it moves everyone.

### How do you count events correctly?

**The obvious approach** increments a counter per variant for each event. The SDK retries until the collector accepts, so duplicates are normal, and each replay of the log adds everything again.

**Instead**, the stream job, keyed by user:

1. Drops repeats by `event_id`, remembering ids for about an hour. Keeping them for a week would mean 350 billion ids. A later repeat does not change a per-user yes or no, but it can inflate revenue, so rebuild money metrics with a full batch dedup.
2. Keeps the **first exposure** per user and experiment, and counts only conversions after it.
3. Writes the user's running total for the day with a version number, so a replay replaces the row instead of adding to it.

Only exposed users are analysed, with the same rule in every arm. Counting everyone assigned dilutes the effect with people who never saw it.

**What fails next** is reading too early. `ReplacingMergeTree` removes old versions only when it merges, so queries must use `FINAL` or pick the highest version per key. A full rebuild from the archive writes into a new table and swaps it in.

> See [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation) and [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### When is a result real?

**The obvious approach** watches the dashboard and ships when p drops below 0.05. With 10 looks, a test with no real effect has about a 19% chance of "winning".

**Instead**, decide the sample size first:

```
n per arm = 2 × (1.96 + 0.84)² × p(1 - p) / difference²
5.0% to 5.5%, 80% power, p = 0.0525:  2 × 7.84 × 0.0497 / 0.005²  = about 31,000
```

Run at least two full weeks to cover weekly cycles and novelty. For early looks, show a **sequential** p-value (such as mSPRT) that stays valid under repeated checking, or hide significance until the planned size. Testing many metrics or variants needs a correction too.

The unit of analysis is the unit you randomised. Reduce to one value per user, then take the variance across users:

```sql
SELECT variant, count() AS n, avg(converted), varSamp(converted)
FROM (SELECT variant, user_id, max(conversions > 0) AS converted
      FROM user_rollups FINAL WHERE experiment_id = :e
      GROUP BY variant, user_id)
GROUP BY variant
```

**The trap:** treating each click as independent makes intervals far too narrow, because one heavy user supplies hundreds of correlated clicks.

### How do you know the split itself is healthy?

**The obvious approach** trusts the hash. The hash is fine, but everything after it can lose users unevenly. A 50/50 test with 502,000 and 498,000 users looks fine. It is not: a chi-squared test gives a p-value near 0.00006.

This is **sample ratio mismatch**, usually a crash before logging, bot filtering or a slow redirect that affects one side. Alert at a strict threshold such as p below 0.001, and hide the results until someone finds the cause. Check assignment counts and exposure counts separately. If only exposures are skewed, the treatment is changing who gets counted.

For harm, require sustained evidence, such as three 5-minute windows each worse by more than 3 standard errors. That takes 15 minutes, plus pipeline lag. Then publish a config that pauses the experiment.

Limit the damage before the monitor even acts. Ramp in steps, such as 1%, 5%, 20% and then 50%, and hold each step long enough for the guardrails to have data. A crash that hits 1% of users is a bug report. The same crash at 50% is an incident. The early steps only look for harm, so do not read the primary metric from them as a result.

**What fails next** is a stalled pipeline, which looks like "no harm detected". Alert on consumer lag, and treat missing guardrail data as a reason to stop ramping.

> Stream mechanics: [Stream Processing](/system-design/core-concepts/20-stream-processing-basics).

### What breaks, and what happens next?

| Failure | What users see | How you recover |
|---|---|---|
| Config service down | Nothing | SDKs keep the last snapshot |
| SDK starts with no snapshot | The control experience | Do not log an exposure, fetch in the background |
| A bad config is published | Wrong variants | Validate before publishing, roll back to the previous version |
| Collector down | Nothing | SDKs buffer and resend with the same ids |
| Stream job behind | Stale dashboard | Catch up from seven days of log |
| Analytics store lost | No results | Rebuild from the archive |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Local hashing | Speed and independence | Changes wait for the config refresh |
| Layers | No interference between chosen tests | Less traffic per experiment |
| Per-user rollups | Cheap queries with correct variance | New metrics may need a replay |
| Sequential statistics | Safe early looks | Wider intervals for the same data |
| Strict guardrail thresholds | Few false pauses | Harm runs a little longer |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Assign randomly and store it" | Hash, so there is nothing to store or look up |
| "p is under 0.05, ship it" | Check sample size, split health and how often you looked |
| "Analyse all assigned users" | Analyse exposed users, the same way in every arm |
| "Events arrive exactly once" | They repeat, so dedupe by event id |
| "Two tests on one page are fine" | Say whether they share a layer and why |

**How deep to go:** with one to two years of experience, deterministic assignment and a sensible event pipeline make a good answer. Senior candidates are expected to raise peeking, sample ratio mismatch and layers.

## 60-second recall

- **Assign:** layer hash picks the experiment, second hash picks the side.
- **Config:** versioned, cached in the SDK, refreshed every 60 seconds.
- **Events:** id, dedup, first exposure, per-user totals.
- **Stats:** plan the size, use sequential tests, variance across users.
- **Safety:** split check, guardrails, kill switch.
- **Numbers:** 500K assignments and 580K events per second, 5 TB a day.
- **Line to remember:** a result you cannot trust is worse than no result.

:::depth Senior | When one user's variant affects another | User-level randomisation assumes people do not influence each other.
In a social feature, a treated user's posts change what control users see. In a marketplace, treated buyers take stock that control buyers wanted. The measured lift is then wrong, often in the flattering direction.

- **Cluster:** randomise groups of friends together.
- **Geography:** whole cities get one variant.
- **Switchback:** the whole market alternates over time, useful for pricing and dispatch.

You have far fewer independent units, so tests need longer to reach the same confidence. Twenty cities are twenty observations, however many users live in them. Analyse at the cluster or time-block level, never per user.

For a switchback, pick blocks long enough for one variant's effects to fade, such as rides still in progress when the block changes, and drop a short period at each boundary. Randomise the order of blocks so that Friday evening does not always get the same variant. Say which of these you would use and why, because none of them is free.
:::

:::depth Senior | Getting results sooner with less traffic | Use what you knew about each user before the test.
Much of the variation in spend or activity is just who the user is. CUPED subtracts the part predicted by the same user's behaviour **before** the experiment:

```
adjusted = y - θ × (x - mean of x)        θ = cov(x, y) / var(x)
```

Here `y` is the metric during the test and `x` the same metric before it. Variance falls by a factor of 1 minus the squared correlation. With a correlation of 0.7, about half the variance goes, so you need roughly half the users.

It does nothing for new users with no history. The pre-period must end before exposure, or you subtract part of the effect itself.

State the interval method too. The hypothesis test for two proportions can pool them, while the confidence interval for their difference should use each arm's own variance. The same care applies to ratio metrics such as clicks per page view, where the unit randomised is the user but the denominator is not, so use the delta method or a bootstrap over users.
:::

:::depth Senior | A conversion that arrives late | Define the window before the experiment starts.
A purchase may come days after the exposure. Count conversions within a fixed window after each user's first exposure, such as seven days, and include only users who have had the full window.

Otherwise, users exposed yesterday look worse than users exposed last week. During a ramp, where the treatment has more recent users, it loses unfairly.

For example, with a 7 day window on day 10 of a test, analyse users first exposed on days 1 to 3, and show the rest as still maturing.

Events delayed on a phone should be placed by the time they happened, within a lateness limit such as a day. Past that limit they go to a correction batch built from the raw archive. Also keep the server's receive time, because phone clocks are sometimes wrong by years. Publish the window with the result, since "conversion within 7 days" and "conversion ever" are different metrics.
:::

:::depth Staff | What gives way at ten times the load | Assignment barely notices. Analysis is where it hurts.
At 5 million events a second the stream job falls behind first. Add partitions and workers, combine repeated exposures at the collector, and sample non-critical metrics for very large tests.

Never sample billing-grade or guardrail events without adjusting the maths, and never sample arms differently. If you sample, sample by user id, so a kept user keeps all their events.

The config snapshot grows too. Send each SDK only the experiments for its app, and send changes since its version.

The human problem grows as well. With thousands of experiments, some guardrail will fire by chance every day, so tier experiments by risk and make false pauses visible. A long-running **holdout** group that receives nothing new shows the combined effect of many shipped changes, which is often smaller than the sum of the individual wins.
:::
