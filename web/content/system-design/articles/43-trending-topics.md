The most mentioned topic on a social network is usually the same one as yesterday. Trending means *surprising*, so this is not a counting problem with a sort on top. You have to know what normal looks like for millions of topics, and notice within minutes when one of them stops being normal.

> **The answer in 30 seconds.** Turn posts into canonical topic IDs. Count them per region in five-minute windows that move every minute. Score each topic by how far it is above its usual level for this hour of this weekday, not by raw volume. Publish the top list to a cache once a minute. Filter manipulation before the list is ranked, and keep a human kill switch.

The counting is standard. The scoring, and everything that can fool it, is where the interview is.

## Functional requirements

1. Extract hashtags and named entities from posts and searches.
2. Rank the top 20 topics for each region.
3. Show each topic's volume and some context.
4. Let staff suppress a topic.

**Out of scope:** counting exactly to the last mention, and personal feeds. Personalisation, if asked, only re-orders the regional top 50.

**Ask before designing:** does trending mean biggest or fastest rising, how quickly must a surge appear, and are boards per country or personal?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Freshness | A surge shows within 1 to 5 minutes | Streaming windows, not hourly jobs |
| Read latency | A board under 50 ms at p99 | Precomputed lists |
| Ingest | 500,000 events a second, 200 regions | A partitioned log and stream processor |
| Availability | 99.99% for reading the board | Serve the last published list |
| Trust | Under 1% of shown trends are bot or stale-data mistakes | Filtering, age checks, human review |

## Capacity estimates

Assume about 10 million different topics an hour.

| Estimate | Working | So what |
|---|---|---|
| One window | 500K/s × 300 s = 150M events | Keep running totals, never re-read |
| Window state | 10M topics × 200 bytes (assumed) ≈ 2 GB | Split across workers, before author sketches and checkpoints |
| History | 100K topics an hour above a cut-off × 24 × 35 ≈ 84M rows | Never store the long tail |
| Output | 200 regions × 50 rows = 10,000 a minute | Trivial to serve |

**All the difficulty sits in the stream processor.** The read path is a cache lookup. Keep 50 rows per region so you have spares behind the 20 shown.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Event | Author, region, text, time posted | `event_id`, in Kafka |
| Topic | Canonical ID and its aliases | `topic_id` |
| Window count | Mentions and authors in one-minute buckets | `(region, topic_id, minute)` |
| Baseline | Usual count and when it was built | `(region, topic_id, weekday, hour)` |
| Board | Top 50 with volume, surge, first seen | `region`, in Redis |
| Suppression | Topics staff have blocked | `topic_id` |

Who owns what matters more than the columns:

```
Flink state (checkpointed)
  (region, topic_id) -> 5 minute buckets {mentions, author sketch, new-account count}

ClickHouse (the history)
  topic_hourly   ORDER BY (region, topic_id, hour_start)   mentions
  snapshots      ORDER BY (region, published_at, rank)     inputs and score

Redis (a view, safe to lose)
  board:{IN}            sorted set  topic_id -> score
  board:{IN}:window     end time of the window last published
  topic:{IN}:<topicId>  hash  label, volume, first_seen, category
  base:{IN}:<topicId>:<weekday>:<hour>   usual hourly count, built_at
```

Weekday and hour are in the region's local time, because "Monday morning" is a local habit.

## API design

```
GET /v1/trends?region=IN&limit=20
GET /v1/trends/{topicId}?region=IN
    -> volume, baseline, surge, first_seen
PUT /v1/admin/suppressions/{topicId}   staff only
```

The API checks the suppression list on every read, so a removal does not wait for the next publish. A regional board is the same for everyone, so a CDN or local cache can hold it for a few seconds. Keep that shorter than the time a suppression may take to apply.

## High-level design

### What does "trending" mean?

| | Rank by volume | Rank by surge over a baseline |
|---|---|---|
| Top of the list | Celebrities, big brands, permanent topics | Breaking news |
| Needs history | No | Yes, per topic, region and hour |
| Weak spot | Barely changes day to day | Tiny topics look explosive |
| Choose it for | "Most talked about this week" | "What is happening right now" |

**My advice:** rank by surge and show volume beside it. Then add a minimum support rule, such as "at least 500 distinct accounts", so that a topic going from 2 mentions to 40 never reaches the board.

```
surge = (current - baseline) / max(baseline, 10)
```

A topic that always gets 100,000 mentions and now has 200,000 scores 1.0. A topic that usually gets 10 and now has 5,000 scores 499. The second one is the news. The floor of 10 stops division by nearly nothing.

Both numbers must cover the same length of time. If your history is hourly and your window is five minutes, divide the hourly baseline by 12. Forgetting this is the most common slip.

### Draw this

```board
group blue Scoring path: extract flink
group purple Learning what is normal: batch baseline history

posts [0,0] white: Posts and searches
kafka [1,0] purple: Kafka raw log | spread by event_id
extract [2,0] blue: Extract and filter | text becomes a topic_id | flags bot signals
api [3,0] white: Trends API | checks suppressions
baseline [1,1] yellow: Baseline cache | usual count by weekday | and hour
flink [2,1] green: Flink windows | 5 min, moving each minute | scores the surge
board [3,1] yellow: Redis board | top 50 per region | swapped by rename
batch [0,2] blue: Weekly batch job | rebuilds baselines
history [1,2] yellow: History store | hourly counts, 5 weeks

posts -> kafka
kafka -> extract
extract -> flink: topic
baseline -> flink
flink -> board: swap
api -> board: read
flink ..> history: hourly counts
history ..> batch
batch ..> baseline: weekly
```

Build it in this order:

1. **Batch job:** count hashtags every hour and write the top 20. Correct, and an hour late.
2. **Streaming:** windows that update every minute.
3. **Baselines:** a history store and a job that works out what normal is.
4. **Defences:** spam filtering, suppression, and handling of hot topics.

### One surge, end to end

1. An earthquake hits. Posts with different spellings and hashtags land in Kafka.
2. Extraction maps them to one `topic_id` and attaches the region and account age.
3. Flink adds each to the current one-minute bucket for that region and topic.
4. When the minute closes, it sums the last five buckets: 6,000 mentions from 4,800 accounts.
5. Support passes, so it fetches the baseline. This place usually gets far fewer than 10 in five minutes, so the floor applies and the surge is about 599.
6. The topic enters the region's top 50, and the new board replaces the old one.
7. The API serves it, after checking the suppression list. About two to three minutes have passed.

## Deep dives

### How do you turn text into one topic?

**The obvious approach** is to count the raw words and merge totals later. `#WorldCup`, "World Cup" and "Mundial" then become three weak trends instead of one strong one. Merging later is messy, because distinct account numbers cannot be added: the same person may have used all three.

**Instead**, resolve the ID before you count:

1. Extract hashtags and named entities.
2. Normalise case, accents and Unicode forms, and split joined words.
3. Look up an alias table that maps each form to one `topic_id`. Load it into every extractor, so this is a memory lookup at 500,000 events a second.
4. An unknown form becomes its own topic, keyed by its normalised text.

A slower model or a human links new forms to existing entities and publishes the alias table with a version.

Count a topic **once per post**, however many times the post repeats the tag.

**What fails next:** a brand new event has no entry, so its spellings stay split for the first few minutes. When aliases are added, merge the live buckets forward and add the author sketches. A HyperLogLog merges correctly, a plain "unique authors" number does not.

> Text normalisation is covered in [Inverted Index](/system-design/core-concepts/40-search-and-inverted-index-fundamentals).

### How do you count over a moving window?

**The obvious approach** is a fixed five minute window. A burst that straddles 10:05 puts half in each side, and neither half crosses the threshold.

**Instead**, keep one-minute buckets per region and topic, and let the window be the sum of the last five. Each event is added once, and a spike that straddles a boundary is still seen whole.

```
on event:  bucket[minute(event.postedAt)].add(event)
on watermark passing minute m:
    window = sum(bucket[m-4 .. m])
    if distinct_authors(window) >= 500:
        score(window, baseline)
    drop bucket[m-4]
```

Use **event time**, the time the user posted, not the time you processed it. A consumer that falls behind and catches up would otherwise create a spike that never happened.

Do you need a Count-Min Sketch? It is a small fixed grid of counters that estimates any topic's count and can only overestimate. Use it as a doorman: every topic goes through the sketch, and those above a threshold get exact counters and an author sketch. At 2 GB of exact counts across a cluster you may not need it at all. Say that, then explain it anyway.

> The windowing mechanics are in [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation) and [Flink](/system-design/technologies/flink-for-event-time-state).

### How do you survive one huge topic and still get a top 50?

**The obvious approach** keys the stream by `(region, topic_id)`. When one final or election is a tenth of all traffic, that is 50,000 events a second into one task, which falls behind while others idle. It holds back the whole job.

**Instead**, count a hot topic in two stages. Salt only topics that are measurably hot. Stage one is keyed by `(region, topic_id, hash(event_id) % 100)` and emits one partial per minute. Stage two is keyed by `(region, topic_id)` and receives at most 100 small messages a minute for the hot topic.

```board
title: Counting, then ranking
src [0,0] purple: Events | keyed with a salt
part [1,0] blue: Partial count | per minute
total [2,0] green: Topic total | adds counts | merges sketches
top [3,0] white: Region top 50 | merges local tops

src -> part
part -> total
total -> top
```

Ranking is a second problem, because a region's topics are spread over many tasks. Each task keeps its own best 50 for each region, and one merge step combines those lists. This is exact for the scores, since each topic is totalled in exactly one task. A topic in the true top 50 must also be in its task's top 50.

**What fails next:** the merge step is now one task per region. It receives only 50 rows per upstream task each minute, so it stays small.

### Where do baselines come from?

**The obvious approach** compares this window with the previous one. Every morning then looks like breaking news, as people wake up and post.

**Instead**, store hourly counts for about five weeks. A weekly batch job takes the same weekday and hour over the last four weeks, so the Monday rush of `#MondayMotivation` counts as normal. At 50,000 mentions in a usual Monday 08:00 hour, 55,000 scores 0.1. The same topic with 20,000 on a Tuesday, against a usual 2,000, scores 9.

Use the median rather than the mean, so one odd week cannot drag it. A missing week counts as zero, and a topic with no history gets the floor of 10. That is why minimum support matters.

**What fails next:** the job stops silently and everyone keeps reading old baselines. Store `built_at` with each value and check the **age of the data**, not whether the key exists. Warn at 8 days, just past one missed run. At 14, use `max(baseline, current × 0.5)`. A topic then cannot score above 1.0 just because its history is stale. The board gets dull rather than wrong, and you break ties by volume.

> The history table is a [Time-Series Data](/system-design/core-concepts/33-time-series-and-metrics-storage).

### How do you stop people faking a trend?

Anyone who can post can try. **The obvious approach**, ranking on mention count with a rate limit per account, loses to a thousand accounts that each post politely.

**Instead**, apply several cheap signals to candidate topics:

| Signal | How it is measured | Effect |
|---|---|---|
| Few real voices | Distinct authors from a HyperLogLog | Below minimum support, not shown |
| Repeat posting | Mentions ÷ distinct authors is very high | Score reduced |
| New accounts | Over 30% are under a week old | Score multiplied by 0.2 |
| Copied text | SimHash fingerprints nearly match on most posts | Held for review |
| Step shape | From nothing to peak within one minute | Flag, never block on this alone |

SimHash gives near-identical posts similar bits. Comparing every pair at 500,000 a second is impossible, so run it only on candidates and compare within buckets that share leading bits.

**The trap:** deleting suspicious events. Lower the *score* and keep the raw events, so a wrong call can be reviewed. A real earthquake also has a step shape. For harmful or sensitive topics, use the suppression list.

> Keeping raw facts and derived scores apart is [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### What breaks, and what happens next?

Publishing is where a restart shows. Write each region's list into a fresh sorted set, then rename it over the old one in the same script that records the window's end time. If the stored end time is already newer, do nothing. In a Redis cluster, the `{IN}` tag keeps those keys in one slot. Updating the old set in place would leave yesterday's topics behind.

| Failure | What the user sees | How you recover |
|---|---|---|
| Flink task dies | The board stops moving briefly | Restore state and Kafka offsets from the last checkpoint and replay |
| Replay republishes old windows | Nothing | The window end time check rejects them |
| Extractors fall behind | Trends appear late | Scale consumers, shed searches before posts |
| One Kafka partition goes quiet | Boards freeze | Mark idle sources, alert on watermark delay |
| Baseline job fails | A duller board | Age alarm, then the capped fallback |
| Redis lost | Empty board | Serve a CDN or local copy until the next publish |
| Bot wave passes filters | A fake trend | Staff suppress it, effective on the next read |

Flink's checkpoints make its own counts come out right after a restart. They say nothing about Redis, which is why the write must be safe to repeat.

> The board is a view you can always rebuild. See [Redis](/system-design/technologies/redis-as-derived-state).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Surge over a baseline | Real news rises to the top | Weeks of history per topic and region |
| One-minute buckets | Spikes are never cut in half | Five buckets per topic instead of one |
| Sketch before exact counters | Bounded memory for rare topics | Estimates that can overcount |
| Splitting hot topics | No overloaded worker | A second merge stage and more delay |
| Personalise only the top 50 | Boards stay cheap and cacheable | Users see much the same list |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Count hashtags and sort" | Rank by surge over a baseline, with minimum support |
| "Count-Min Sketch" as the design | It only saves memory. It knows nothing about normal or spam |
| "Query the database for the top 20" | Precompute every minute and serve from cache |
| "Use a tumbling window" | A spike across the boundary is cut in half. Slide it |
| "Flink gives exactly-once" | For its own state. Make outside writes safe to repeat |

**How deep to go:** with one to two years of experience, velocity over a baseline, windowed stream counting and a cached board make a strong answer. Senior candidates bring up hot topics, stale baselines and manipulation.

## 60-second recall

- **Trending** is surprise, not size.
- **Score:** `(current - baseline) / max(baseline, 10)`, same time span on both sides.
- **Windows:** five one-minute buckets on event time.
- **Hot topic:** partial counts with a salt, then merge, then local tops, then one top 50.
- **Baseline:** same weekday and hour, four weeks, with an age alarm.
- **Abuse:** distinct accounts, account age, copied text, kill switch.
- **Numbers:** 500K events a second, 150M per window, 10,000 output rows a minute.

:::depth Senior | Why a sketch can invent a trend | Its error is absolute, and surge divides by tiny numbers.
A Count-Min Sketch overestimates by at most about `e ÷ width` of all the events it has seen, with high probability. With 5 rows of 10,000 four-byte counters, about 200 KB, that is 0.027% of the stream. In a region with 10 million events in a window, the excess can reach about 2,700.

For a topic with 100,000 mentions that is noise. For a topic with a true count of 50 and a baseline of 10, it can manufacture a surge of hundreds. So never publish a surge from the sketch alone. Promote generously, count candidates exactly, and size width from the error you can accept on your *smallest* interesting topic. Keep one sketch per time bucket, because a plain sketch cannot forget old events.
:::

:::depth Senior | Late events and the stalled partition | One quiet Kafka partition can freeze every window.
A window closes when the watermark, Flink's estimate of how far event time has progressed, passes its end. The watermark follows the slowest input. A partition that receives nothing can hold it back, and boards stop updating while everything looks healthy.

Mark idle sources as idle so they are skipped, and alert on watermark delay. Choose how late an event may be, say a minute or two. Later ones go to a side output and a counter rather than silently changing a published ranking.
:::

:::depth Senior | A trend that never dies | A weekly baseline does not learn about this afternoon.
The baseline describes previous weeks, so a story that stays loud keeps a huge surge for days and blocks newer ones.

Two fixes work. Multiply the score by a decay based on time since the topic first trended. Or blend the weekly baseline with the average of the last few hours, so sustained volume gradually becomes normal. The first is easier to explain and tune. Either way, keep `first_seen` so the board can label a topic as emerging, peaking or fading.

Smoothing helps too. Blending this minute's score with the last one stops a topic jumping in and out of position 20 on noise.
:::

:::depth Staff | Judging whether the board is good | No formula tells you that a ranking was right.
You can only measure the mistake target by sampling boards for human review. Heuristic thresholds cannot prove it.

Keep every published snapshot with the inputs that produced it: counts, baseline version, penalties. Then you can replay a day with new thresholds and compare boards before changing production. Without that, every tuning change is a guess tested on users.
:::
