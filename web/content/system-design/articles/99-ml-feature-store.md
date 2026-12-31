A model is trained on last month's data and served on this second's. If "purchases in 30 days" is computed one way for training and another way in production, or training peeks at the future, the model looks brilliant offline and disappoints live. A feature store exists to stop that.

> **The answer in 30 seconds.** Define each feature once in a registry. Run that definition in batch and streaming jobs that write timestamped history to cheap storage and latest values to a key-value store. Serving reads the latest values with a per-feature expiry. Training joins each label to the values that were known at that moment, using the same expiry.

## Functional requirements

1. Register and discover features with types, owners and versions.
2. Compute them from warehouse tables and event streams.
3. Return many features for an entity at serving time.
4. Build training datasets as of the time of each label.
5. Monitor freshness and changes in value distributions.

**Out of scope:** model training and model serving themselves. Both consume this system, as in [ad click prediction](/system-design/problems/98-ad-click-prediction).

**Ask before designing:** does anything predict in real time, how fresh must the freshest feature be, and do several teams share features?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Online latency | p99 under 5 ms for a full vector | An in-memory store |
| Online throughput | 1 million retrievals per second | Partitioning and client caches |
| Freshness | Streaming features under 1 minute, batch under 24 hours | Two kinds of pipeline |
| Correctness | No future data in training | Timestamped history |
| Consistency | Same definition and expiry offline and online | One source of transformation logic |
| Availability | Models still answer if the store is down | Defaults for every feature |

## Capacity estimates

Take 1 billion entities of which 100 million are active, 200 features of about 50 bytes each, and 100,000 events per second.

| Estimate | Working | So what |
|---|---|---|
| All entities online | 1B × 200 × 50 B = 10 TB | Too expensive in memory |
| Active entities | 100M × 200 × 50 B = 1 TB, about 2 TB provisioned | Keep only these online |
| Online nodes | 2 TB ÷ 25 GB each = 80 primaries, about 12,500 reads a second each | Memory sizes this cluster, not requests |
| Full-vector traffic | 1M × 10 KB = 10 GB per second | Fetch only the features a model needs |
| Offline history | (2 TB batch + 0.3 TB streaming a day) × 45 days = about 100 TB | Columnar files in object storage |

Say this aloud: **online holds the latest value for active entities, offline holds every value with its time**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Feature definition | Entity, type, source, transform, TTL, default, owner | `(name, version)` in PostgreSQL |
| Online value | Latest value and its event time | Hash per entity, one field per feature |
| History row | Entity, value and three timestamps | Feature and date partition |
| Training set | A frozen result of one join | Dataset version |
| Stream offset | How far a job has read | Topic partition |

```
PostgreSQL (registry)
  features  (name, version, entity, type, source, transform_ref,
             ttl, default_value, owner)      PRIMARY KEY (name, version)
  consumers (model_version, name, version)   who reads what

Redis (online, a copy)
  user:{123}   purchases_30d.v1 -> "event_time|45.20"   expires event_time + ttl
               clicks_5m.v1     -> "event_time|7"       expires event_time + ttl

Object storage (history, the record)
  feature=purchases_30d/v=1/date=.../part.parquet
      entity_id, event_time, available_at, created_at, value
```

The offline history is the record. The online store is a rebuildable copy of its newest slice. `event_time` is when the fact was true, `available_at` is when serving could first see it, and `created_at` is when the row was written.

## API design

```
POST /v1/features        {name, entity, type, source, transform_ref, ttl, default}
GET  /v1/features?entity=user&owner=                        # discover
GET  /v1/features/online?entity=user&ids=123,456
                         &features=purchases_30d.v1,clicks_5m.v1
     -> {values, age_seconds, used_default}
POST /v1/training-sets   {labels: [(entity_id, time)], features[]}   -> 202 job
```

Callers name feature **versions**, so a definition can never change under a model. Return the age of every value and whether it is a default. Silent defaults are how a broken pipeline goes unnoticed.

## High-level design

### One store or two?

| | One database for both | Offline store plus online store |
|---|---|---|
| Point lookup | Slow or costly | Single-digit milliseconds |
| Scanning months of history | Fights with serving | Cheap columnar reads |
| Consistency | Automatic | Must be designed |
| Choose it for | Batch scoring only | Real-time models |

**My advice:** two stores, fed by the same definitions. If every prediction runs in a nightly batch, you need no online store and possibly no feature store. Saying so shows judgement.

> The pattern of one record and several derived copies is in [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### Draw this

```board
group green Training path: offline training
group blue Serving path: online server

registry [1,0] white: Feature registry | versioned definitions | TTL, default, owner
sources [0,1] white: Sources | warehouse and events
batch [1,1] blue: Batch job (Spark) | long windows
offline [2,1] yellow: Offline store | Parquet history | every value with its times
training [3,1] white: Training | as-of join
stream [1,2] blue: Stream job (Flink) | minute windows
online [2,2] green: Online store | Redis, active entities | value and time per field
server [3,2] white: Model server | SDK with 30 s cache
monitor [2,3] red: Monitor | age, nulls, drift

registry -> batch: define
sources -> batch
sources -> stream
batch -> offline
stream -> offline
stream -> online
offline -> online: load
offline -> training
online -> server
monitor -> online
```

1. **Registry:** one definition, one owner.
2. **Batch path:** compute, keep history, load latest online.
3. **Streaming path:** only for features that must be fresh.
4. **Reads:** as-of join for training, key lookup for serving.
5. **Watch:** age, nulls and drift.

### One feature, end to end

1. A team registers `clicks_5m` version 1: entity user, 1 minute updates, TTL 15 minutes, default 0.
2. The stream job reads click events keyed by user and recomputes the count.
3. Each new value goes to two places: a history row, and the user's hash in Redis.
4. The model server asks for this user's features and gets the value, its age, or the default.
5. A week later, training sends `(user 123, label time)` pairs.
6. The join returns the value serving could have seen at that time, or the default. The result is frozen as a dataset version.

## Deep dives

### How do you avoid using the future?

**The obvious approach** joins each label to the current feature table. A label from three weeks ago now carries "purchases in 30 days" that includes purchases made **after** the prediction. Offline scores soar and live results do not.

**Instead**, for each label at time `T`, take the latest value that existed at `T`:

```sql
SELECT l.entity_id, l.label, f.value
FROM labels l
LEFT JOIN LATERAL (
  SELECT value FROM feature_history f
  WHERE f.entity_id = l.entity_id
    AND f.event_time   >  l.time - INTERVAL '36 hours'   -- the feature's TTL
    AND f.event_time   <= l.time
    AND f.available_at <= l.time                          -- serving could see it
    AND f.created_at   <= :dataset_cutoff                 -- reproducible reruns
  ORDER BY f.event_time DESC, f.available_at DESC LIMIT 1
) f ON true;
```

Each condition stops a different leak. A value describing 10:00 but computed at 14:00 must not explain a prediction made at 11:00, so event time alone is not enough. The TTL line returns nothing for a value that serving would already have expired. Nothing found means the registry default, exactly as online.

**What fails next** is cost. A range join over streaming features pairs each label with thousands of candidate rows per entity. At scale, union labels and history, partition by entity, sort by `available_at`, and walk once while remembering the newest visible value. That is one sort instead of a multiplication.

### How do you keep training and serving the same?

**The obvious approach** is a SQL query for training and a hand-written function in the serving app. They agree on day one. Then one counts cancelled orders and the other does not, or one fills missing values with 0 and the other with null. Nothing errors, and the model is quietly wrong.

**Instead:**

- Both jobs run **one definition** from the registry. Types, defaults, window boundaries and time zones are part of it.
- The write path enforces the declared type, so a string never lands where training saw numbers.
- Serving **logs what it actually returned** for a sample of requests.

The log is the only direct test. A daily job reruns the as-of join for the logged `(entity, time)` pairs and reports the mismatch rate per feature:

```
for each logged (entity, time, feature, served_value):
    offline_value = as_of(entity, time, feature)
    mismatch[feature] += differs(served_value, offline_value)
alert when mismatch[feature] / samples > 1%
```

At 1 million retrievals a second, a 0.1% sample is 1,000 vectors a second, plenty to find a bug.

**What fails next:** shared code still differs in inputs. Batch sees late events that the stream missed. Measure that gap, decide what is acceptable, and for features where it is not, train from the logged values.

Drift is the slower version of the same problem. Both paths agree, yet today's values no longer look like the training ones. Compare null rate, default rate and the distribution of each feature against the training set, every day.

> Trap for new features: nothing was logged for them yet, so they need a backfill (see the depth block below).

### What happens when a pipeline stops?

**The obvious approach** sets one TTL on the entity's hash. Any write renews it, so a fresh click count keeps a dead 30-day average alive for weeks.

**Instead**, expiry belongs to each field, counted from the value's **event time**, the same rule the join uses:

| Feature | TTL | After expiry |
|---|---|---|
| Daily batch | 36 hours from the data cutoff | Default |
| 5-minute window | 15 minutes | Default |

Redis 7.4 has per-field expiry. Older versions need the SDK to check the stored timestamp on read. The writer does the comparison and the expiry in one script, because a plain `HSET` clears a field's TTL:

```
-- field value is "event_ms|value", expire_at_ms = event_ms + ttl_ms
old = HGET key feature
if old and event_ms(old) > new_event_ms then return 0    -- replayed or late
HSET      key feature new_event_ms|value
HPEXPIREAT key expire_at_ms FIELDS 1 feature
```

Because the expiry is absolute, replaying yesterday's events after an outage cannot make old values look fresh. When the last field expires, Redis drops the hash, so idle users leave memory on their own.

**What fails next:** the 36 hours must cover the 24 hour period, the job's own run time and your repair. A job that finishes 4 hours after the cutoff leaves about 8 hours to fix the next failure. Alert when age passes the freshness target, not when values start to vanish.

> See [Redis](/system-design/technologies/redis-as-derived-state).

### How do you serve a million reads in 5 ms?

**The obvious approach** stores one key per feature. A 200 feature vector is then 200 lookups, and at 1 million requests that is 200 million operations a second.

**Instead**, keep one hash per entity, so one `HMGET` returns all the features a model asks for. Batch several entities in one request and pipeline across shards. Fetch only the model's features, not all 200.

```diagram
request───►SDK cache, 30 s───►hit, return
                │
                ▼ miss
Redis HMGET, 3 ms timeout───►ok, check TTL, fill defaults
                │
                ▼ timeout or error
stale cache for critical features, else defaults, and flag the answer
```

The 30 second cache absorbs popular entities, which is acceptable only for features that change slowly. Let each feature declare whether it may be cached.

**What fails next** is the nightly load. Writing 100 million hashes of 10 KB is about 1 TB. Spread it over an hour, roughly 28,000 writes a second across 80 primaries, and throttle if serving latency rises. There is no global switch, so for that hour some users have new values and others yesterday's. A rerun is safe because older event times are rejected.

> Keyed, replayable ingestion is explained in [Kafka Internals](/system-design/core-concepts/18-kafka-architecture-and-guarantees).

### How do you change a feature without breaking models?

**The obvious approach** edits the transform in place. Every model trained on the old meaning now receives the new one, with the same name and the same type, so no check fires.

**Instead**, publish `v2` beside `v1`:

1. Register `v2` and start computing it.
2. Backfill its history.
3. Retrain, and compare the new model offline and in a canary.
4. Move models one at a time. Each model version pins its feature versions.
5. Delete `v1` when the `consumers` table shows no reader.

Rollback is switching back to the old model, which still reads `v1`. The cost is double storage for a while, far cheaper than a model silently receiving new meaning.

**What fails next:** a backfill competes with the daily jobs. Run it at low priority, one date partition at a time.

> Compare [Schema Evolution](/system-design/core-concepts/36-data-serialization-and-schema-evolution).

### What breaks, and what happens next?

| Failure | What the model sees | How you recover |
|---|---|---|
| Redis primary fails | A brief gap for part of the users | Replica is promoted, defaults cover the gap |
| Whole online store down | Cached values, then medians, flagged | Reload latest values from history |
| Daily batch fails | Older values, then defaults | Rerun inside the TTL window |
| Stream job stalls | Window features age out in 15 minutes | Restart from checkpoint, replay is safe |
| Bad transform shipped | Wrong values that look valid | Pin models to the previous version, recompute |
| Source schema changes | Nulls climb | Null-rate alert blocks the load |

Serving stale values past their TTL during a total outage is a deliberate exception to training behaviour. Allow it for a few critical features, for minutes, and say so in the response.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Two stores | Each access pattern is fast and cheap | A synchronisation problem |
| Streaming features | Freshness in seconds | A stream job to operate |
| Only active entities online | A much smaller bill | Defaults or a slow path for the rest |
| Long TTL | Survives a failed job | Serves older values |
| Versioned features | Safe changes | Duplicate computation |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "It is just a Redis cache" | It guarantees training and serving see the same definition |
| "Join labels to the latest features" | Join as of the label time, with the same TTL |
| "Stream everything" | Stream only what loses value when a day old |
| "If data is missing, send zero" | A declared default, the same offline and online, and reported |
| "Update the feature logic" | Publish a new version and migrate |

**How deep to go:** with one to two years of experience, two stores, batch and streaming pipelines and a registry make a strong answer. Senior candidates are expected to explain point-in-time joins and skew.

## 60-second recall

- **Registry:** define once, version, owner, TTL, default.
- **Offline:** history with event, available and created times.
- **Online:** latest values for active entities, one hash each.
- **Training:** as-of join, never latest.
- **Failure:** per-feature expiry, then defaults.
- **Change:** new version beside the old.
- **Line to remember:** only use what was known then.

:::depth Senior | Which online store? | Redis first, move when memory hurts.
| Store | Suits |
|---|---|
| Redis | Hot set that fits in memory, lowest latency |
| DynamoDB | Managed, uneven traffic, a few milliseconds |
| Aerospike | Very large sets with the index in memory and values on SSD |

DynamoDB without its cache answers in single-digit milliseconds, so its slowest requests can already pass a 5 ms budget.

A common shape is Redis for active entities and an SSD store for the long tail. Fall through on a miss with a tight timeout, and count how often you do. If most requests miss, you have drawn the "active" line in the wrong place.

Model the cost per million reads and per terabyte before choosing, since that usually decides it. Ten terabytes with replicas in memory is a very different bill from the same data on flash.

Whatever you pick, hide it behind the SDK, so a move does not touch model code.
:::

:::depth Senior | Backfilling a brand-new feature | Logged values cannot help, because none exist.
Recompute history from raw events, keeping each row's original event time. You did not have the feature then, so `available_at` must be estimated: event time plus the delay the live pipeline would have had. `created_at` is today, and the rows are marked as backfilled.

If `available_at` were set to today, every old label would find nothing. If set to the event time, training assumes impossible freshness, and the model learns to rely on a signal it will never get so early.

The raw events must also be what was known then. If the source table overwrites rows, for example an order status, a backfill reads today's status and leaks the future through the input. Use an append-only change log.

History here is kept 45 days. With a 36 hour TTL, the oldest label you can build correctly is about 43.5 days old, and less for window features that need earlier events. Keep frozen training sets if a model needs longer.
:::

:::depth Senior | Streaming windows and late events | "Clicks in the last 5 minutes" is harder than it looks.
Window by event time, not arrival time, and wait a bounded time for stragglers using a watermark. Events later than that are dropped from the live value but still reach the raw history.

A sliding window also has to fall when nothing happens. Standard windows emit nothing when they are empty, so a user who stops clicking keeps the last count. Keep per-minute buckets in state and set a timer: each minute, drop the oldest bucket and emit the new total, down to and including zero.

Write those zeros to history too, or training and serving disagree about quiet users. The 15 minute TTL is only the backstop for a dead job.

Recovery from a checkpoint replays some events. The job's internal state stays correct, and the event time check stops an old output overwriting a newer one. See [Flink for event time](/system-design/technologies/flink-for-event-time-state).

Choose the watermark delay from measured event lateness, since a longer one is more complete and less fresh.

For very long windows, such as 30 days, leave the work to batch and add only today's events in the stream, or the state grows with no benefit.
:::

:::depth Senior | Features only known at request time | Compute them, do not store them.
Distance from the user to the restaurant, or the cart value right now, cannot be precomputed. Run small functions in the serving path on request fields plus stored features.

Keep them under a tight latency budget, define them in the same registry and log their outputs, so training can reproduce them. Otherwise this becomes the back door through which skew returns.

The rule of thumb: if the inputs exist only in the request, compute on demand. If they can be computed before the request arrives, store them.

Watch the cost. An on-demand feature that calls another service adds that service's tail latency and its outages to every prediction. Give each call a timeout and a registry default, exactly like a stored feature, and record when the default was used.
:::

:::depth Staff | Ownership is the real problem | Thousands of features, few owners.
Without rules, teams copy features with small differences and nobody dares delete any. At 10,000 definitions, the registry is only useful if people can find and trust what is in it.

Require an owner, a freshness target and a list of consuming models. Show the storage and compute cost per feature, and archive those with no readers. Monitor drift with something like the population stability index, and send the alert to the owner, not to the platform team.

Check access on sensitive features, and support deleting one person's data from the online store, the history and frozen training sets according to policy. Immutable files make this awkward, so plan for table formats that can rewrite, or per-person encryption keys.

A feature platform succeeds when teams reuse it, not when it has the most features.

Record lineage from source table to feature to model. When a column changes upstream, you can then name the models at risk before they break.
:::
