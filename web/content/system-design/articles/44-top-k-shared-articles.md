"Show the 100 most shared articles this week" sounds like one `GROUP BY` and a sort. It gets interesting when the same article arrives under fifty different URLs, four time windows must stay current, and combining small top lists into a big one gives the wrong answer.

> **The answer in 30 seconds.** Clean each URL into one article ID before counting. Count shares per article in five-minute panes, and add panes together to make the 1 hour, 24 hour, 7 day and 30 day windows. Recompute the top lists every minute and serve them from Redis. Keep every raw share in an analytics store to audit the numbers.

The two places people go wrong are identity and merging.

## Functional requirements

1. Accept share events.
2. Treat different URLs for one article as one article.
3. Return the top 100 for 1 hour, 24 hours, 7 days and 30 days.
4. Split the lists by region and category.

**Out of scope:** personalised lists and fetching article content.

**Ask before designing:** how fresh must a board be, are small errors near the bottom of the list acceptable, and which windows and splits do you need?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Freshness | Boards update within 1 to 5 minutes | Stream processing |
| Read latency | Under 50 ms at p99 | Precomputed lists in memory |
| Accuracy | Counts within about 5%. Places 99 and 100 may swap | Bounded candidates, then a recount |
| Throughput | 100,000 shares a second at peak | A partitioned log |
| Availability | 99.99% for sharing and reading | Buffer in the log, serve the last board |
| Auditability | Every raw share can be recounted | A separate analytics store |

## Capacity estimates

Take 1 billion shares a day. Some 10 million articles are shared, but most barely move. Assume 100,000 active article-and-region counters of 4 bytes each.

| Estimate | Working | So what |
|---|---|---|
| Average rate | 1B ÷ 86,400 s ≈ 11,600 a second | No counter row in a database |
| 30 day window | 8,640 panes of 5 minutes × 400 KB ≈ 3.5 GB | The longest window sets state size |
| Compacted | 288 fine panes + 696 hourly ones ≈ 400 MB | Compaction pays for the window |
| Raw shares | 1B × 100 bytes = 100 GB a day | A columnar store, not a row database |
| Boards | 4 windows × 21 regions × 51 categories = 4,284 | About 43 MB, easy for Redis |

The state figures count raw values only, so expect several times more in practice. **The longest window sets your state size, and compaction is how you pay for it.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Share | Article ID, user, region, category, server time | `event_id`. The raw store is the truth |
| URL alias | Which article a short or raw URL means | Hash of the cleaned URL |
| Pane count | Shares in 5 minutes, later 1 hour | `(article, region, category, pane)` |
| Board | Top 100 article IDs and counts | `(window, region, category)` |
| Article card | Title, publisher, link | Article ID |

```
Kafka shares          key = article_id
  {event_id, article_id, user_id, region, category, shared_at}

Stream state, per article
  pane[region, category, start]    count
  total[region, category, window]  running sum of its panes
  seen[event_id]                   kept for the retry window

ClickHouse share_events   ORDER BY (article_id, region, category, shared_at)
URL alias                 url_hash -> article_id
Redis  top:{24h:IN:tech}  sorted set, article_id -> count
       card:<article_id>  title, publisher, link
```

## API design

```
POST /v1/shares   Idempotency-Key, {url, platform}  -> 202
GET  /v1/top?window=24h&region=IN&category=tech&limit=100
```

Return 202 only after Kafka has confirmed the event. Otherwise "accepted" means nothing. Take the user from the session and the time from the server, and rate limit each account, say 100 shares an hour.

## High-level design

### How are the lists produced?

| | Query on read | Hourly batch job | Stream processor with panes |
|---|---|---|---|
| Read cost | Sorts millions of rows per request | One lookup | One lookup |
| Freshness | Live | Up to an hour old | About a minute |
| Complexity | Very low | Low | Higher |
| Choose it for | An internal report | A weekly digest | A public "top now" page |

**My advice:** the stream processor, because readers expect a breaking story within a few minutes. Keep the batch job too. It is the cheapest way to prove the stream is right.

This is a cousin of [trending topics](/system-design/problems/43-trending-topics), but it ranks by plain count in a window, not by surprise.

### Draw this

```board
group blue Live path: api kafka flink redis
group green Audit path: raw audit

api [0,0] white: Share API | cleans the URL | derives event_id
kafka [1,0] purple: Kafka | keyed by article ID
flink [2,0] green: Flink panes | 5 min, later hourly | nominate, then recount
redis [3,0] yellow: Redis boards | swapped by rename
resolver [0,1] blue: Short link resolver | runs in background | strict fetch limits
raw [1,1] yellow: Raw share store | every share, kept | the audit truth
audit [2,1] red: Hourly audit job | recounts top lists | corrects drift over 5%
reader [3,1] white: Top K API | one sorted set read

api -> kafka
kafka -> flink
flink -> redis: swap
api ..> resolver: short URL
resolver ..> kafka: alias
kafka ..> raw
raw -> audit
audit !> flink: fix
reader -> redis: read
```

Build it in this order:

1. **One database:** a shares table and a counted query.
2. **Too slow:** precompute counts per article per time slice.
3. **Too many writes:** put Kafka in front and count in a stream processor.
4. **Trust:** store raw events separately and reconcile.

### One share, end to end

1. A reader shares a link full of tracking parameters.
2. The share API cleans it, looks up the article ID, derives `event_id` and publishes to Kafka. Then it returns 202.
3. The worker that owns this article checks `event_id` and adds one to the open pane.
4. The same worker adds one to its running totals for all four windows.
5. Within a minute it sends its best candidates, and a merge step builds each board.
6. The new board is renamed over the old one in Redis.
7. A separate consumer has already written the raw share to ClickHouse, where the hourly audit can find it.

## Deep dives

### Is it the same article?

**The obvious approach** counts by the URL string. These are one article to a reader and three keys to a computer:

```
https://News.com/story?utm_source=x
https://news.com/story?fbclid=abc
https://sho.rt/9kQ
```

One story then appears twice in the top 100 at half the rank it deserves, or not at all.

**Instead**, lowercase the scheme and host, drop default ports, and remove **known** tracking parameters such as `utm_*` and `fbclid`. Then hash the result, or use the publisher's own article ID when it gives one.

Do not strip every query parameter. On many sites `?id=42` *is* the article. Do not assume `www.` and the bare domain match either.

Short links need a network call, so resolve them in the background and keep the share path fast. Count under a temporary ID until you know the target. That fetcher visits URLs chosen by strangers: limit redirects and time, and block private network addresses.

**What fails next:** the alias arrives after shares were counted. State is partitioned by article, so the two counts may sit on different workers. Publish an alias event to the temporary ID's key. That worker sends its pane counts to the real ID as additions and then forgets the temporary one. Give the transfer its own ID so a replay cannot add it twice, and keep a forwarding note so late shares for the old ID follow.

> Short links are a problem of their own: the [URL shortener](/system-design/problems/01-url-shortener).

### How do you keep four windows current?

**The obvious approach** is a counter per article per window. A counter only goes up, so yesterday's shares never leave "last 24 hours". Re-adding every pane each minute is correct but reads up to 8,640 panes for each active article.

**Instead**, keep panes and a running total per window. Each share adds to the open pane and the totals. When a pane slides out of a window, subtract it from that window's total.

```board
title: Panes to windows
share [0,0] white: Share
fine [1,0] blue: 5 minute panes | last 24 hours
total [2,0] green: Running totals | 1h 24h 7d 30d
board [3,0] yellow: Boards
hour [1,1] purple: Hourly panes | day 2 to day 30

share -> fine
fine -> total: add
fine -> hour: compact
hour -> total: expire
total -> board
```

After 24 hours, twelve five-minute panes become one hourly pane. The 7 and 30 day windows then lose their oldest data an hour at a time, which nobody can see in a 30 day list.

Publish the open pane's running count too. Waiting for panes to close would add up to five minutes of delay.

**The trap:** an article with no new shares still needs its old panes subtracted. Set an event-time timer for each expiry, or a quiet article stays on the board for ever.

> Panes, watermarks and keyed state are covered in [Stream Aggregation](/system-design/playbooks/event-time-and-aggregation).

### Why can you not merge top lists from each pane?

**The obvious approach** takes a top 10 for every five-minute pane and combines them for the day. An article that was eleventh in every pane appears in none of those lists, yet it may be the most shared article of the day.

The fix is to know which merge is safe:

| Merge | Safe? | Why |
|---|---|---|
| Top lists from different **articles** (partitions) | Yes | Each article's whole count lives in one place |
| Top lists from different **time slices** | No | One article's count is split across the lists |

So key the stream by article. Each worker sums its own articles, takes its local top 100 per board, and a final step merges those lists. With exact counts, that result is exact: anything in the global top 100 is also in its worker's top 100.

A worker cannot keep exact state for every article ever shared. It keeps a bounded candidate list, using an algorithm called Space-Saving, or a minimum-shares threshold. Use these only to **nominate**. Publish scores summed from pane counts.

**What fails next:** a candidate that was not tracked from its first share has incomplete panes. Fill the gap from the raw store, or accept it and let the hourly audit correct it. Say which, because this is where approximate becomes visible.

### What if one article goes viral?

A million shares in ten minutes is about 1,700 a second. One worker handles that, so do nothing clever yet. Cheapest fix first: after deduplication, let the worker add up shares for a few hundred milliseconds and update its state once.

Past roughly 5,000 a second on one article, split it across eight workers by `hash(event_id) % 8`. The same retried event still reaches the same worker, so deduplication keeps working.

**The trap:** that breaks the rule above, since one article now lives in eight places. Each worker emits partial pane counts, and a second stage keyed by article adds them *before* ranking.

**What fails next:** you learn an article is hot only after its worker is behind. Have the gateways count per article over a few seconds and switch the salt on early. Keep it on for a cool-down, and keep adding partials and the old single count together for any pane that saw both, or the switch loses shares.

> To see why the key matters, read [Sharding](/system-design/core-concepts/09-sharding-and-partitioning).

### How do you keep the numbers honest?

**Retries.** Derive `event_id` from the user and the `Idempotency-Key`. The stream processor remembers IDs for the retry window. An hour of them at the average rate is about 42 million, roughly 2 GB.

**Audit.** An hourly job counts distinct events from the raw store, mapping old aliases to their article first:

```
SELECT article_id, region, category, uniqExact(event_id)
  FROM share_events
 WHERE shared_at >= :hour AND shared_at < :hour + INTERVAL 1 HOUR
 GROUP BY article_id, region, category
```

Send corrections back to the stream processor as **absolute** values for a closed hour, so running the job twice changes nothing. Patching Redis alone would be overwritten within a minute. Do not audit from a `SummingMergeTree` view: it adds up whatever was inserted, including a redelivered batch.

**Spam.** If 80% of an article's shares come from under 50 accounts, remove it from the board but keep the events.

> Why Redis holds only a copy: [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Flink worker dies | Boards stop moving for a minute or two | Restore panes, totals and seen IDs from the checkpoint, replay Kafka |
| Redis lost | Empty boards briefly | The next publish rebuilds them |
| Kafka unavailable | Shares fail | Return an error, and the client retries with the same key |
| Short link target unreachable | Counted on its own | Retry with backoff, merge when resolved |
| Metadata missing | A bare link on the board | Show the URL, enrich in the background |
| Shares arrive very late | A slightly low count | Side output, raw store, hourly correction |

Publish each board to a temporary key and `RENAME` it over the live one, so articles that left the window disappear. In a Redis cluster, give both keys the same hash tag. Updating the live set in place leaves readers a half-written list and lets old articles linger.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Panes compacted after a day | Modest memory for long windows | Old parts of a window move an hour at a time |
| Bounded candidate lists | Memory does not grow with the catalogue | A borderline article can be missed |
| Key by article | Partition lists merge exactly | A viral article needs splitting |
| Resolve short links later | A fast 202 | Counts stay split until the alias lands |
| A separate raw store | Audit, replay and spam review | A second system to run |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Count by URL" | Normalise into an article ID first |
| "One counter per window" | A counter never forgets. Sum panes and let old ones drop off |
| "Merge the top 10 of each hour" | Sum counts first, then rank |
| "Count-Min Sketch gives the top K" | It estimates one key's count. You still need a candidate list |
| "Kafka is idempotent, so no duplicates" | That covers producer retries, not a client sending twice |

**How deep to go:** with one to two years of experience, canonical URLs, windowed counting and a cached top list are a strong answer. Senior candidates explain why time-slice top lists cannot be merged and how the numbers are audited.

## 60-second recall

- **Identity first:** one article, one ID, before any counting.
- **Panes:** 5 minutes, compacted to hourly after a day.
- **Windows:** running totals, add new panes and subtract expired ones.
- **Merging:** safe across articles, unsafe across time.
- **Candidates nominate, pane counts publish.**
- **Serve:** rebuild every minute, swap by rename.
- **Numbers:** 11.6K a second on average, 100K peak, 3.5 GB down to 400 MB.

:::depth Senior | Space-Saving and how wrong it can be | A fixed table that never underestimates what it tracks.
Keep, say, 1,000 counters. A tracked article is incremented. A new one takes a free slot, or evicts the smallest and takes over its count plus one.

So an estimate can be too high, never too low, by at most `events ÷ counters`. In a pane of 3.5 million shares that is 3,500. Any article with more shares than that is guaranteed to be in the table.

A min-heap makes eviction cheap. The bound is per summary, so measure accuracy on small boards such as one region and one niche category, where the 100th article may have only a few hundred shares.
:::

:::depth Senior | Late shares and when a pane is final | Fresh boards include panes that are still open.
If you only publish closed panes, a long lateness allowance delays every board by that much. A five-minute allowance plus a one-minute publish would break a five-minute freshness target.

Instead, include the open pane's running count in each publish. The watermark then decides only when a pane becomes final. Stamp shares on the server so client clocks cannot move them between panes. Anything later than the allowance goes to a side output, reaches the raw store anyway, and is picked up by the hourly correction.
:::

:::depth Senior | Trending from the same panes | Weight recent panes more, with no second pipeline.
Score each candidate as the sum of `pane_count × exp(-λ × pane_age)` over the last day. A large λ favours the last few minutes. A small one behaves like a plain 24 hour total.

Publish it as a separate board. Choose λ from a half-life the product understands, such as "a share counts half after two hours", which is `λ = ln 2 ÷ half-life`.
:::

:::depth Staff | The threshold that hides articles | Saving memory by ignoring small counts is not free.
A tempting shortcut is to track an article only after 10 shares in a pane. An article just below it collects at most 9 × 8,640, about 78,000 shares over 30 days, without ever being tracked.

That cannot affect a global board whose 100th place has hundreds of thousands. It can badly affect a small board. Scale the threshold to each board's volume, and let the hourly exact totals nominate anything the stream missed.
:::
