Every payment waits while you decide whether it is fraud, and you have under a tenth of a second. Block too little and you lose money, block too much and you lose customers, and the truth often arrives weeks later.

> **The answer in 30 seconds.** Score each payment synchronously from features already sitting in memory. Run deterministic rules and then ML models, returning allow, review or block. Compute slow things such as fraud rings offline, and give the payment service its own fallback for when you are down.

## Functional requirements

1. Score each payment and return `ALLOW`, `REVIEW` or `BLOCK` with reasons.
2. Let analysts work a queue of review cases.
3. Let operators ship an emergency rule within minutes, without a deploy.
4. Feed analyst decisions and chargebacks back into model training, with safe rollout.

**Out of scope:** the payment gateway itself, dispute handling with card networks and regulatory filings.

**Ask before designing:** only payments, or logins and signups too? What must happen to a payment when you cannot answer? How many cases can the review team read in a day?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Latency | Decision under 100 ms p99 | No database or graph queries on the payment path |
| Scale | 50,000 payments per second at peak | A stateless scorer and a partitioned feature store |
| Recall | Over 95% of fraud caught | ML on top of rules |
| Precision | Under 5% of blocked payments are actually legitimate | Measured thresholds and a review band |
| Availability | Payments never hang on the scorer | A timeout and a fallback owned by the caller |

Treat the two accuracy numbers as targets to negotiate. Always say what they are a percentage **of**.

## Capacity estimates

Take 20,000 payments per second on average, a 50,000 peak and a 0.5% fraud rate.

| Estimate | Working | So what |
|---|---|---|
| Daily volume | 20K × 86,400 = about 1.73 billion | About 8.6 million fraudulent attempts a day |
| Feature store load | 50K × (6 key reads + 1 velocity write) = 350K per second | Sharded Redis, batched into one round trip |
| Velocity memory | 1.73B entries in 24 h × about 100 bytes = 170 GB | Trim windows aggressively |
| Model compute | 50K × 15 ms of CPU = 750 busy cores | Run models inside the scorer and avoid a network hop |
| Review queue | 50K cases a day / 100 per analyst = 500 analysts | Review is about 0.003% of traffic |

Say this one aloud: **the review threshold is set by how many cases people can read**, not by the model.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Decision | Score, outcome, rule hits, model and rule versions | `transaction_id` |
| Velocity window | Recent transaction ids with timestamps | Redis sorted set per user |
| Feature record | Devices, usual location, averages, merchant and IP risk, ring risk | Redis by user, merchant or IP |
| Rule | Condition, action, version, on or off | Rule id, in PostgreSQL |
| Case | Payment, evidence, analyst verdict | Queue by priority, in PostgreSQL |

```
Redis (derived, can be rebuilt)
  vel:{userId}          ZSET   member = txnId:amount, score = time
  user:{userId}         HASH   avg_30d, account_age, last_geo, devices
  merchant:{id}, ip:{addr}     risk features
  ring:{userId}         risk value, present only for flagged members
  decision:{txnId}      the answer already given, kept 24 h

PostgreSQL (truth for what people decide)
  rules   (rule_id, version, condition, action, expires_at, enabled)
  cases   (transaction_id UNIQUE, priority, state, claimed_until, verdict)
  labels  (transaction_id, source, is_fraud, labelled_at)

Kafka -> columnar storage
  decision log with the exact feature values used
```

The last line matters most later. A model must be trained on the values it would have seen at the time, so log the feature vector with the decision.

Kafka carries every decision to the offline side. A publish can be lost in a crash, so the payment service, which holds the durable copy, re-sends any `REVIEW` payment that has no case. The unique `transaction_id` on `cases` makes the re-send harmless.

## API design

```
POST /v1/risk/score
     {transactionId, userId, amountMinor, currency, merchantId, deviceId, ip}
     -> {decision: ALLOW|REVIEW|BLOCK, score, reasons[], modelVersion}

PUT  /v1/risk/rules/{id}                 versioned, audited, takes effect in seconds
POST /v1/risk/cases/{id}/verdict         {fraud | legitimate}
```

The scorer saves each decision under its `transactionId` with a set-if-absent write, so a repeat returns the same answer. Two concurrent copies may both compute, but only one answer is stored and both return it. The payment service stores the durable copy with the payment. It gives the call a 100 ms deadline and has a plan for silence.

## High-level design

### Do you score before or after approving the payment?

| | Score before (synchronous) | Score after (asynchronous) |
|---|---|---|
| Can stop the money | Yes | No, only claw it back |
| Latency | Adds tens of milliseconds | Adds nothing |
| Feature depth | Only what is precomputed | Anything, including live graph queries |
| Choose it for | Cards, transfers, withdrawals | Account takeover hunting, ring discovery |

**My advice:** score before, and push everything expensive into background jobs that write small answers for the fast path to read. That gives you both columns.

### Draw this

```board
group green Payment path, under 100 ms: pay scorer rules model
group purple Learning path: train cases

pay [0,0] white: Payment service | 100 ms deadline | owns the fallback
scorer [1,0] green: Scoring service | fetch features | combine, decide
rules [2,0] blue: Rule engine | hard blocks | force review
model [3,0] blue: Models in process | boosted trees | anomaly detector

batch [0,1] blue: Nightly batch | averages, fraud rings
redis [1,1] yellow: Feature store | velocity, devices | ring risk
stream [2,1] blue: Stream job | fresh device, merchant
kafka [3,1] purple: Decision log

train [2,2] blue: Weekly training | shadow, then canary
cases [3,2] white: Analyst cases | verdicts become labels

pay -> scorer: score
scorer -> rules
rules -> model
scorer -> redis: read + count
batch ..> redis: load
stream ..> redis
scorer ..> kafka: decision
kafka ..> stream
kafka ..> cases: review
cases ..> train
```

Build it up on a real whiteboard in this order:

1. **Rules only:** a scorer reads velocity from Redis and applies conditions.
2. **Patterns change:** add models that read the same features.
3. **Features get expensive:** precompute them with stream and batch jobs.
4. **Learn:** log decisions, collect verdicts and retrain.
5. **Fail:** say what the payment service does when the scorer does not answer.

### One payment, end to end

1. The payment service calls `score` with the transaction id and a 100 ms deadline.
2. The scorer checks for a stored decision. A retry returns it at once.
3. In one pipelined round trip it adds this payment to the velocity window and reads the user, merchant, IP and ring features.
4. It derives the rest: amount against the 30 day average, distance from the last location over time elapsed, new device or not.
5. Rules run. A hard block ends here.
6. Otherwise the models run, the scores combine, and the thresholds pick an outcome.
7. It stores the decision, returns it, and publishes it with the feature values.
8. A `REVIEW` creates a case. The payment is authorised but not captured until an analyst decides.

## Deep dives

### How do you fit it into 100 ms?

**The obvious approach** queries the transaction database for history: payments in the last hour, average over 30 days, devices seen. Each is an aggregation over rows, and at 50,000 payments a second you would need hundreds of thousands of such queries a second on the database that takes the payments.

**Instead**, precompute every feature and read it by key.

| Stage | Budget |
|---|---|
| Fetch features in one pipelined round trip | 30 ms |
| Rules | 10 ms |
| Models | 20 ms |
| Network, serialization and tail | 40 ms |

About 200 model inputs come from roughly six keys, plus simple maths. The keys sit on different Redis shards, so send the reads in parallel and wait for the slowest one. That slowest read sets your p99, not the average.

Give each fetch its own timeout and record what was missing. A missing feature is not a zero. "No payments in the last hour" looks innocent, while "velocity unknown" should push the decision towards review.

**What fails next** is a hot key. Every payment at one giant merchant reads the same merchant record. Merchant risk changes slowly, so cache it inside each scorer for about 60 seconds.

> Why Redis holds copies and not truth: [Redis](/system-design/technologies/redis-as-derived-state).

### How do you catch 20 payments in one second?

**The obvious approach** lets a stream job consume payment events and update counters. It runs seconds behind. A card tester who fires 20 payments in one second gets all 20 scored against a count of zero.

**Instead**, the scorer writes and reads velocity itself, in one atomic Redis script:

```
key = vel:{userId}
ZREMRANGEBYSCORE key 0 (now - 24h)        -- trim
ZADD key NX now "txnId:amount"            -- NX: a retry keeps its first time
last_hour = ZCOUNT key (now - 1h) +inf    -- includes this payment
day       = ZRANGEBYSCORE key -inf +inf   -- sum amounts, capped in length
EXPIRE key 24h
return last_hour, day
```

The member is built from the transaction id, so a retry changes nothing. The script runs without interleaving, so of 20 concurrent payments the first sees 1 and the last sees 20. Running the steps as separate calls lets concurrent requests read counts that miss each other.

Attackers rotate user accounts, so keep the same windows per card fingerprint, device and IP. Each is another write, adding up to 50,000 operations a second to the estimate above, and each catches a different evasion.

**What fails next** is the store itself. A Redis failover can lose recent entries, and a lost shard looks exactly like a clean customer. Have the scorer notice a recent failover or an error and be stricter for one window length, instead of trusting an empty set.

### Rules or machine learning?

**The obvious approach** is to pick one. Rules alone miss combinations nobody wrote down. A model alone cannot enforce "never accept from a sanctioned country", and retraining takes days when an attack is happening now.

**Instead**, use both with different jobs.

| | Rules | Models |
|---|---|---|
| Good at | Known attacks and legal limits | Odd combinations nobody wrote down |
| Change speed | Minutes | Days to weeks |
| Explains itself | Fully | Partly |

Hard rules run first and can block at once, such as travel faster than 1,000 km/h between two payments. Otherwise combine three signals:

```
score = 0.5 × supervised_model      boosted trees, trained on labels
      + 0.3 × anomaly_detector      autoencoder trained on legitimate only
      + 0.2 × ring_risk             precomputed, 0 for most users

score < 0.3  allow        0.3 to 0.7  review        score > 0.7  block
```

A rule may make the answer stricter, never looser. An allowlist for trusted recurring payments is a separate, audited path, not a rule that overrides a block.

**The trap:** adding those numbers only means something if each is **calibrated** to the same 0 to 1 scale. An autoencoder outputs a reconstruction error, not a probability, so map it to one on held-out data. Notice also that a user outside any ring can score at most 0.8, so a block needs both models close to certain. If that is too weak, replace the fixed weights with a small model trained on the three outputs. Version weights, calibration and thresholds together.

### How do you ship a rule tonight without blocking everyone?

**The obvious approach** is to edit a condition and turn it on. One wrong operator, `amount < 500` for `amount > 500`, and you decline most of your traffic within seconds.

**Instead**, a rule goes through gates that take minutes, not days:

```diagram
draft --> dry run --> log only --> enforce, with a block cap --> expires
                                        |
                                        +--> cap exceeded: switch off, page
```

1. **Dry run:** replay it against recent logged feature vectors and report how many it would have blocked, and how many of those are known to be good.
2. **Observe:** publish it in log-only mode on live traffic.
3. **Enforce with a cap:** if it blocks more than, say, 2% of payments, it switches itself off and pages someone.
4. **Expire:** every emergency rule carries an end date, so tonight's patch does not live for three years.

Scorers hold rules compiled in memory and swap in a new version atomically when notified, polling as a backup. Each decision records the rule version, so you can list exactly who a bad rule hurt and reach out to them.

**What fails next** is a scorer that missed the update. Have each one report its loaded version, and alert when the fleet disagrees for more than a minute.

### How do you find fraud rings?

**The obvious approach** scores one payment at a time, and each account looks normal. Fifty accounts sharing one device is visible only from above. Walking that graph during a payment is far outside a 100 ms budget.

**Instead**, a nightly job builds a graph of accounts, cards, devices, addresses and IPs, say 500 million nodes and 2 billion edges. It runs community detection (Louvain, as a library or custom job) and flags a community with at least 5 accounts and more than 10% confirmed fraud. It writes `ring:{userId}` only for members of flagged communities, a few million keys instead of hundreds of millions. The payment path does one lookup, and a missing key means zero.

**The trap is hubs.** A mobile carrier's shared IP or an office network links thousands of honest people and merges them into one giant community. Drop or down-weight nodes with very many neighbours.

The price is delay: a new ring can operate for up to a day. Close part of that gap with a velocity window per device, which sees a shared device within seconds.

> The batch and stream split: [Stream Processing](/system-design/core-concepts/20-stream-processing-basics).

### What breaks, and what happens next?

The thing that is down cannot decide, so the **payment service** holds the policy for a total outage:

| Payment | While the scorer is unreachable |
|---|---|
| Under 50 dollars, account older than 90 days | Allow, re-score later |
| Over 500 dollars | Decline |
| Everything between | Authorise, hold capture, review |

Smaller failures degrade less:

| Failure | What happens | Recovery |
|---|---|---|
| Models error or slow down | Rules only, behind a circuit breaker | Probe and close the breaker |
| Stream job lags | Its features are marked stale, scores go up | Scale it, then clear the flag |
| Redis shard lost | Affected users go to stricter handling | Rebuild from the decision log |
| Kafka down | Cases and features lag | Payment service re-sends reviews |
| Nightly batch misses | Yesterday's averages and rings are used | Alert, rerun |

A [circuit breaker](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads) stops a slow model from eating the whole budget on every call.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Synchronous scoring | Stops money before it leaves | A tight budget and a new failure in checkout |
| Precomputed features | Fast, predictable reads | Some staleness |
| Offline ring detection | Graph insight at lookup cost | New rings go unseen for up to a day |
| Models inside the scorer | No network hop | Scorer and model scale and deploy together |
| Fallback by amount | Bounded loss without stopping sales | Some fraud passes during outages |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "We call an ML model" | Say where each feature comes from and how old it may be |
| "The stream job updates velocity" | The scorer writes it in the same step as the read, so a burst sees itself |
| "If it is down, fail open" | Split by amount and account age, and say who enforces it |
| "We retrain on yesterday's data" | Chargebacks arrive weeks later, so recent data is not labelled yet |
| "Accuracy is 99.5%" | Approving everything scores that too, so quote recall and precision |

**How deep to go:** with one to two years of experience, a clear split between the fast path and the background jobs, plus a fallback, is a strong answer. Senior candidates are expected to raise label delay, stale features and model rollout without prompting.

## 60-second recall

- **Shape:** fetch features, rules, models, then allow, review or block.
- **Budget:** 30, 10, 20, with 40 ms spare.
- **Velocity:** add and count atomically, keyed by transaction id.
- **Slow work:** averages and rings are precomputed.
- **Numbers:** 50K per second, 350K Redis operations, 750 cores, 50K cases a day.
- **Down:** the caller decides by amount.
- **Line to remember:** unknown is not the same as safe.

:::depth Senior | Labels are late and biased | The payments you block never tell you whether you were right.
A chargeback can take weeks or months. Treating a recent payment as legitimate because nobody has complained teaches the model that new fraud is fine. Train only on windows old enough to have matured, and fill the newest weeks with analyst verdicts.

Blocked payments are worse: they never complete, so no chargeback can arrive. The model learns mostly from what the old model let through. Approve a small random sample that would have been blocked, with a low amount cap, and use it to measure false positives.

For example, allow 1 in 1,000 would-be blocks under 20 dollars. If 100,000 payments a day fall in that bucket, you release 100, and even if every one is fraud the daily cost is under 2,000 dollars. Risk owners must sign off on spending it.

Build training rows from the features **as they were at decision time**. Recomputing them later leaks the future into the past: an account's chargeback count would include the chargeback you are trying to predict.
:::

:::depth Senior | Shipping a model without blocking everyone | Compare in silence first, then give it a little traffic.
- **Shadow:** score live payments with the new model and record the result, but act on the old one. This nearly doubles inference, so budget another 750 cores or shadow a sample.
- **Canary:** 1%, then 10%, 50% and 100% of users, split by user id so one person sees one model.
- **Rollback:** automatic if the block rate passes twice the recent baseline. Keep both models loaded, so reverting is a flag flip.

Block rate is an early alarm, not proof of quality. A real fraud wave also doubles it, so someone checks before dismissing either explanation. Real precision only shows once labels mature, weeks after the model reached full traffic.

Roll back the model together with its feature definitions, thresholds and calibration. An old model fed new features is a new, untested model.

Keep one challenger in flight at a time. Two overlapping canaries make it unclear which one moved the numbers. Record the model version on every decision, so that weeks later, when labels arrive, you can compare the two models on the traffic each one actually served.
:::

:::depth Senior | Knowing that features are stale | A quiet user and a broken pipeline look the same from one timestamp.
If a user's features were last updated three days ago, they may simply not have paid for three days. That says nothing about the pipeline.

Instead, have each stream job publish a watermark: "all events up to this time are applied". The scorer compares it with the current time. If it is more than about 30 seconds behind, everyone's stream features are suspect.

Grade the response. A stale minor feature can take a population average. Stale counters add to the score. If the features the model leans on most are stale, skip the model and send risky payments to review, because it would be guessing.

The same applies to batch output. Record which run loaded it, and alert when a nightly run is missing. A half-finished load is worse than an old one, so write a run under new keys and switch a version pointer only when it completes. See [event time and aggregation](/system-design/playbooks/event-time-and-aggregation).
:::

:::depth Senior | What the fallback really costs | Fail open and fail closed both have a price you can estimate.
Take an assumed hour of 1 million payments with the scorer down.

| Band | Count and average | Volume | Assumed fraud rate |
|---|---|---|---|
| Small, trusted | 700K at $25 | $17.5M | 0.05% |
| Middle | 280K at $150 | $42M | 1.5% |
| Over $500 | 20K at $800 | $16M | 2.5% |

Failing closed refuses all 75.5 million dollars. Failing open lets through about 1.04 million dollars of fraud: 9K from the small band, 630K from the middle and 400K from the large.

The hybrid policy declines only the top band, 21% of volume, and cuts exposure to about 0.64 million. Most of that sits in the middle band, where capture is held, so review can still stop it.

The catch is the queue. 280K held payments is more than five days of analyst capacity, so re-score them automatically when the scorer returns and send people only the few that still look bad.
:::

:::depth Staff | What breaks at ten times the traffic | The review queue gives out before the machines do.
Redis and scorers scale by adding shards and instances. Inference grows from 750 cores to 7,500, so batch a few dozen payments per model call or move the autoencoder to GPUs. Velocity memory grows towards 1.7 TB, so cap history per key.

The harder limits are elsewhere.

- **Hot keys:** one big merchant's features are read by every one of its payments. Cache them inside the scorer.
- **Analysts:** ten times the traffic at the same review rate is 500,000 cases a day. Raise the bar for review, rank cases by money at risk and group cases from one ring so one verdict closes many.
- **Claiming cases:** hand them out with `SELECT ... FOR UPDATE SKIP LOCKED` and a claim expiry, so two analysts never open the same one and an abandoned case returns.
- **Adversaries:** attackers probe thresholds. Keep reasons vague to the customer and detailed for analysts.

Overload must not become silent approval. Shed analytics first, then fall back to rules.
:::
