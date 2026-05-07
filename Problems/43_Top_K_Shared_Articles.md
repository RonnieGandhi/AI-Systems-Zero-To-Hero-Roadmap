# 43. Design Top K Most Shared Articles

---

## 1. Functional Requirements (FR)

- **Track shares**: Record every time an article/URL is shared (social media, messaging, email)
- **Top-K ranking**: Return the K most shared articles in a given time window (1h, 24h, 7d, all-time)
- **Real-time**: Rankings update within 1-5 minutes of new shares
- **Category filtering**: Top K per category (tech, sports, politics)
- **Regional**: Top K per country/region
- **Trending detection**: Highlight articles with fastest share velocity (not just highest absolute count)

---

## 2. Non-Functional Requirements (NFRs)

- **High Throughput**: 100K+ share events/sec
- **Low Latency**: Top-K query responds in < 50 ms
- **Approximate OK**: Exact ranking not required; approximate within 5% is acceptable
- **Scalability**: Handle billions of articles, millions of shares/day
- **Availability**: 99.99%

---

## 3. Capacity Estimations

| Metric | Value |
|---|---|
| Share events / day | 1B |
| Share events / sec | ~12K (peak 100K) |
| Unique articles shared / day | 10M |
| Top-K returned | K = 100 typically |
| Share event size | 100 bytes |
| Time windows | 1h, 24h, 7d, 30d |

---

## 4. High-Level Design (HLD)

```
┌──────────────────────────────────────────────────────────────────────┐
│                        Share Event Sources                           │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐    │
│  │ Social   │  │ Messaging│  │ Email    │  │ Copy-Link        │    │
│  │ Share    │  │ Share    │  │ Share    │  │ (in-app)         │    │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────────┬─────────┘    │
└───────┼──────────────┼──────────────┼─────────────────┼─────────────┘
        │              │              │                  │
        ▼              ▼              ▼                  ▼
┌──────────────────────────────────────────────────────────────────────┐
│                    Kafka (share-events topic)                        │
│  Key: article_id    Value: {user_id, platform, region, timestamp}   │
└───────────────────────────┬──────────────────────────────────────────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
     ┌────────▼────────┐ ┌──▼──────────┐ ┌▼──────────────┐
     │  Window Counter │ │  Top-K      │ │ Persistence   │
     │  (Flink)        │ │  Aggregator │ │ Writer        │
     │                 │ │  (Flink)    │ │               │
     │  Maintains:     │ │             │ │ Batch write   │
     │  per (article,  │ │ Uses Space- │ │ to ClickHouse │
     │   region,       │ │ Saving algo │ │ every 10s     │
     │   category):    │ │ to maintain │ │               │
     │                 │ │ top 1000    │ │               │
     │  count_1h       │ │ per window  │ │               │
     │  count_24h      │ │ per region  │ │               │
     │  count_7d       │ │             │ │               │
     │                 │ │ Outputs to  │ │               │
     │  Using sliding  │ │ Redis every │ │               │
     │  windows with   │ │ 60 seconds  │ │               │
     │  panes          │ │             │ │               │
     └────────┬────────┘ └──────┬──────┘ └───────┬───────┘
              │                 │                 │
              └────────┬────────┘                 │
                       │                          │
              ┌────────▼────────┐        ┌───────▼───────┐
              │     Redis       │        │  ClickHouse   │
              │                 │        │               │
              │ Sorted Sets:    │        │ Share events  │
              │ topk:1h:US      │        │ for ad-hoc    │
              │ topk:24h:global │        │ queries and   │
              │ topk:7d:sports  │        │ backfill      │
              │                 │        │               │
              │ Score = count   │        │               │
              │ Member = article│        │               │
              └────────┬────────┘        └───────────────┘
                       │
              ┌────────▼────────┐
              │   Top-K API     │
              │                 │
              │ ZREVRANGE       │
              │  topk:24h:US   │
              │  0 99           │
              │  WITHSCORES     │
              └─────────────────┘
```

### Component Deep Dive

#### Multi-Window Counting with Panes

```
Problem: Maintaining exact counts for 1h, 24h, 7d windows simultaneously

Naive: Store every individual event → COUNT on each query → too slow

Pane-based approach ⭐:
  Divide time into 5-minute "panes"
  Each pane stores: count per article in that 5-min period
  
  1-hour count = sum of last 12 panes
  24-hour count = sum of last 288 panes
  7-day count = sum of last 2016 panes
  
  Every 5 minutes:
    - New pane created, oldest pane (outside window) dropped
    - Recompute top-K by summing relevant panes
  
  Memory: 10M articles × 4 bytes × 2016 panes = 80 GB → too much!
  
  Optimization: Only track articles with > 10 shares in any pane
    → ~100K active articles × 2016 panes = 800 MB → manageable
    Articles with < 10 shares can't be in top-K anyway
```

#### Approximate Top-K — Space-Saving Algorithm

```
Maintain a fixed-size map of K=1000 entries: {article_id → count}

On each share event:
  If article already in map → increment count
  If article not in map AND map has < K entries → add with count=1
  If article not in map AND map is full:
    Find entry with MINIMUM count (e.g., article-xyz with count=50)
    Replace it: article_id = new_article, count = 50 + 1
    (We "inherit" the evicted entry's count as an overestimate)

Guarantee: The true top-K is always contained in the result
Error bound: overestimate ≤ total_events / K
  With 1B events and K=1000: max overestimate = 1M
  For the top article with 10M shares → error < 10% → acceptable

Memory: O(K) = O(1000) regardless of how many articles exist
```

---

## 5. APIs

```http
GET /api/v1/top-articles?window=24h&region=US&category=tech&limit=50
→ 200 OK
{
  "articles": [
    {"article_id": "art-123", "url": "https://...", "title": "...", 
     "share_count": 152340, "rank": 1},
    ...
  ],
  "window": "24h",
  "computed_at": "2026-03-14T10:05:00Z"
}
```

---

## 6. Data Model

### Redis
```
Key:    topk:{window}:{region}:{category}
Type:   Sorted Set
Score:  share_count
Member: article_id
Ops:    ZREVRANGE for top-K, ZADD for updates
TTL:    Refreshed every 60s by Flink

Key:    article_meta:{article_id}
Type:   Hash
Fields: url, title, image_url, publisher, category
```

### ClickHouse
```sql
CREATE TABLE share_events (
    article_id   String,
    user_id      String,
    platform     LowCardinality(String),
    region       LowCardinality(String),
    category     LowCardinality(String),
    shared_at    DateTime
) ENGINE = MergeTree()
PARTITION BY toYYYYMMDD(shared_at)
ORDER BY (region, category, shared_at);

-- Materialized view for pre-aggregation
CREATE MATERIALIZED VIEW share_counts_hourly
ENGINE = SummingMergeTree()
ORDER BY (article_id, region, category, hour)
AS SELECT
    article_id, region, category,
    toStartOfHour(shared_at) AS hour,
    count() AS share_count
FROM share_events
GROUP BY article_id, region, category, hour;
```

---

## 7. Fault Tolerance

| Concern | Solution |
|---|---|
| **Flink failure** | Checkpoint to S3 every 60s; resume from checkpoint |
| **Redis loss** | Flink recomputes full top-K within 60 seconds from pane state |
| **Late events** | Flink watermark allows 5-min late arrivals; beyond that → counted in next window |
| **Article metadata missing** | Async enrichment; display URL if title unavailable |
| **Spam shares** | Rate limit per user (max 100 shares/hour); bot detection |

### Race Conditions and Scale Challenges

#### 1. Viral Article — Single Key Hot Spot

```
One article goes viral → 1M shares in 10 minutes → all INCR operations 
hit ONE Flink key/partition → backpressure on that partition

Solutions:
  a. Pre-aggregate at service layer:
     Each API server buffers share counts in-memory for 1 second
     Flush batch count to Kafka: {article_id: "art-123", count: 342}
     Flink receives pre-aggregated batches → 1000× fewer events per article
     
  b. Kafka partition by article_id hash:
     Hot article goes to ONE partition → consumer for that partition overloaded
     Fix: Use sub-keys → partition by hash(article_id + random(0..7))
     Flink: aggregate across sub-keys in a second stage
```

#### 2. Late-Arriving Shares — Window Accuracy

```
Share event from mobile user arrives 10 minutes late.
5-minute pane has already closed → event counted in wrong pane.

Impact: Article temporarily ranked slightly lower than it should be.

Flink watermark: allow 5 minutes of lateness.
Events beyond 5 min late → side output → counted in NEXT pane.
Batch reconciliation (Spark, hourly): re-counts from ClickHouse → fixes any drift.

Acceptable: For "top shared articles" display, ±5% accuracy is fine.
Users see "1.5K shares" not "1,523 shares" → rounding hides errors.
```

#### 3. Click-Bait and Spam Article Filtering

```
Problem: Bot network shares the same scam article 500K times → ranks #1

Detection signals:
  1. Share source diversity: if >80% of shares from <50 unique users → spam
  2. Article domain reputation: known spam domains get score penalty
  3. Share velocity anomaly: organic articles grow gradually;
     spam jumps 0→100K in 2 minutes (step function)
  4. User account age: if >50% of sharers have accounts <7 days old → bot

Action: Apply penalty multiplier (0.1×) or suppress entirely from rankings
Flagged articles go to human review queue.
```

---

## 8. Additional: URL Deduplication for Articles

```
Same article shared from different URLs:
  https://example.com/article/123
  https://example.com/article/123?utm_source=twitter
  https://t.co/abc123 (shortened URL)
  https://www.example.com/article/123/ (trailing slash, www prefix)

All should count as shares of the SAME article.

URL normalization pipeline:
  1. Expand shortened URLs (follow redirects: t.co → example.com/...)
  2. Strip tracking params (utm_source, utm_medium, fbclid, etc.)
  3. Normalize: lowercase, remove trailing slash, remove www prefix
  4. Compute canonical_url_hash = SHA256(normalized_url)
  5. Use canonical_url_hash as the article_id for counting

Cache: resolved shortened URLs in Redis (TTL: 24h) to avoid repeated HTTP follows
```

### Exact vs Approximate Top-K

```
Exact: Maintain count for ALL articles → sort → take top K
  Memory: O(N) where N = unique articles (10M+)
  Sort: O(N log N) every update cycle
  ✓ Perfectly accurate
  ✗ Expensive at scale

Approximate (Space-Saving) ⭐:
  Memory: O(K) where K = 1000
  Update: O(1) per event
  ✓ Bounded memory, fast
  ✗ Overestimates counts for lower-ranked items
  ✗ Rarely: true top-K item evicted if it goes cold then hot again

Hybrid:
  Tier 1: Count-Min Sketch filters topics with > threshold mentions
  Tier 2: Exact HashMap for promoted topics (~10K active)
  Tier 3: Sort top 10K → take top 100
  → Exact for top-100, approximate for detection
```

### MapReduce vs Stream Processing for Top-K

```
Batch (Spark MapReduce):
  Every hour: scan all events in last 24h → aggregate → rank
  Latency: minutes to hours
  ✓ Exact results, handles late data perfectly
  ✗ Stale (up to 1 hour old)

Stream (Flink) ⭐:
  Continuous processing: each event immediately updates counters
  Latency: seconds
  ✓ Near real-time trending
  ✗ Late events may be missed or counted in wrong window
  ✗ State management complexity

Best: Flink for real-time (good enough accuracy) + hourly Spark job to reconcile exact counts
  Flink results shown to users; Spark results used for analytics and ground truth.
```

### Article Metadata Enrichment — Making Rankings Useful

```
Top-K ranking shows article IDs — users need to see title, thumbnail, publisher.

Enrichment pipeline:
  1. On first share of a new URL → fetch metadata asynchronously:
     a. HTTP GET the URL → parse HTML
     b. Extract Open Graph tags: og:title, og:image, og:description, og:site_name
     c. If no OG tags → fallback to <title> tag + first image
     d. Store in Redis: article_meta:{canonical_hash} = {title, image, publisher, url}
     e. Persist to MySQL for durability
  
  2. TTL: article metadata cached for 24 hours (titles rarely change)
  
  3. Edge case: URL returns 404 or paywall
     → Store placeholder: {title: "Article from example.com", image: default_thumbnail}
     → Retry metadata fetch every 6 hours

  4. Top-K API response includes enriched metadata:
     { rank: 1, url: "...", title: "AI Breakthrough...", 
       image: "...", publisher: "NYTimes", share_count: 152340 }
```

### Virality Detection — Alerting on Emerging Viral Content

```
Use case: News editors want to know when an article starts going viral

Detection algorithm:
  Track share velocity per article (shares per minute, sliding window)
  
  Virality stages:
    Stage 1: "Emerging" — velocity > 50 shares/min (normal is < 5)
    Stage 2: "Viral"    — velocity > 500 shares/min
    Stage 3: "Mega-viral" — velocity > 5000 shares/min
  
  On stage transition → publish Kafka event:
    { article_id, stage: "viral", velocity: 523, total_shares: 15234 }
  
  Consumers:
    - Editorial dashboard: highlight emerging stories for journalists
    - Push notification: alert publishers when their article goes viral  
    - CDN pre-warming: push article to edge caches before traffic surge
    - Trending integration: boost article in trending section

Why separate from Top-K?
  Top-K answers "what's most shared overall" (total volume)
  Virality answers "what's GROWING fastest right now" (velocity)
  An old article with 10M total shares is NOT viral (stable)
  A new article with 5K shares but gaining 500/min IS viral
```

### Share Attribution Chain — Who Started the Viral Spread?

```
Article shared 1M times. Who was the "patient zero" that started it?

Attribution chain:
  Share 1: Alice shares on Twitter → 100 followers see it
  Share 2: Bob (Alice's follower) reshares → 5000 followers see it
  Share 3: Carol (Bob's follower) reshares → 100K followers see it → goes viral

  Tree structure:
    Alice (original)
      └── Bob (reshare from Alice)
           ├── Carol (reshare from Bob)  ← this is where it went viral!
           └── Dave (reshare from Bob)

  Tracking: Each share event includes referrer_user_id (who they got it from)
  Storage: ClickHouse table with parent_share_id column
  
  Analytics: "This article went viral because Carol (500K followers) shared it"
  Value: Publishers pay for this insight → monetization opportunity
```

---

## 9. Deep Dive: Engineering Trade-offs

### 9.1 Exact Count vs Approximate Count at Scale

```
Counting shares exactly at extreme scale (billions of events/day):

Exact Count with Redis INCR:
  INCR shares:article:12345
  - O(1), atomic, sub-millisecond
  - Works well up to ~1M unique articles
  - Memory: each key ~70 bytes → 1M articles = ~70MB (fine)
  - Problem: 10M+ trending candidates → Redis memory pressure
  - Problem: hot articles get millions of INCR calls → hot key problem
    Solution: local counter aggregation + periodic flush to Redis (batching)

Approximate Count with Count-Min Sketch:
  - Probabilistic structure: fixed memory regardless of cardinality
  - 4 hash functions × 1000 counters = ~32KB per sketch
  - Answers "estimate count of key X" with configurable error bound
  - Error: ε = 2/width (e.g., width=1000 → ε = 0.2%)
  - No false negatives; may overcount (never undercount)
  
  Trade-off table:
    Approach           Memory      Accuracy    Latency     Supports delete?
    ──────────────────────────────────────────────────────────────────────
    Redis INCR         O(keys)     Exact       1ms         Yes (DECR)
    Count-Min Sketch   O(1) fixed  ~0.1-1%     Sub-ms      No
    HyperLogLog        12KB        ~0.81%      Sub-ms      No (cardinality only)

When approximate is acceptable:
  - Trending articles (rank order matters more than exact count)
  - Display share count on article ("1.2M shares" vs "1,203,847")
  - A/B test metrics where statistical significance is already inexact

When exact count is required:
  - Billing (charged per share event)
  - Legal/compliance audit trails
  - Exact leaderboard with tie-breaking
```

### 9.2 Time Window Trade-offs: Trending Now vs Trending Today

```
"Trending" requires a time dimension — which window you choose changes behavior dramatically.

Fixed tumbling window (e.g., top articles in last 1 hour):
  Problem: cliff effect — article shared 59 minutes ago drops off suddenly at T+1h
  Metric: shares in window [T-3600, T]
  Implementation: Redis sorted set, expire events using ZREMRANGEBYSCORE

Sliding window (e.g., rolling last 1 hour):
  Smoother — no cliff. More computationally expensive.
  Implementation options:
    Option A: Store each share event with timestamp → ZRANGEBYSCORE to count in window
      Cost: O(events in window) per query; memory grows linearly with event volume
    Option B: Minute-bucket counters → sum last 60 buckets
      shares:article:12345:bucket:minute:1234   → 47
      shares:article:12345:bucket:minute:1235   → 93
      Query: SUM of last 60 minute buckets → approximate sliding window
      Cost: O(60) per query, O(articles × 60) memory

Exponential decay scoring (Twitter/Reddit approach):
  score = shares × e^(-λ × age_in_hours)
  λ = ln(2) / half_life_hours
  
  With half_life = 4 hours: article from 4 hours ago worth half a fresh article
  
  Advantages:
    - No hard cliff (gradual relevance decay)
    - Single score per article (not a time window)
    - Naturally handles viral bursts: high score when fresh, fades automatically
  
  Implementation: periodic batch job (every 5 min) recomputes decay scores
    → update Redis sorted set
    → avoids per-event score recalculation

Recommended hybrid:
  Real-time: Redis INCR in 1-minute buckets for last 24 hours
  Batch: Spark/Flink hourly job computes decay-weighted score for display
  Serve: Redis sorted set ZREVRANGE for top-K query
```

### 9.3 Deduplication of Share Events: Browser Retries and Bot Traffic

```
Problem: A single user clicking "share" may generate multiple events:
  - Double-click → 2 frontend events
  - Browser retry on slow network → duplicate POST
  - Crawler/bot → fake share events inflate counts

Client-side deduplication:
  - Frontend generates share_event_id = UUID on first click
  - Disable share button after click (debounce 2s)
  - Retry with SAME share_event_id (idempotency key)
  - Server: INSERT INTO share_events (id) ON CONFLICT DO NOTHING
  - Dedup window: 24 hours (Redis SET share:uuid EX 86400)

Bot detection signals:
  1. Rate limiting: > 50 shares/min from same IP → reject
  2. User agent: known bot user agents → reject
  3. Behavioral: no prior page view event → suspicious
  4. Account age: newly created account + high share volume → flag
  5. Velocity: same article shared by same user 10x in 1 min → dedup

Server-side dedup for at-least-once pipelines:
  Kafka consumer may re-process events on restart.
  share_events table with UNIQUE(user_id, article_id, share_window)
    where share_window = floor(timestamp / 300) * 300 (5-min dedup bucket)
  Same user sharing same article twice in 5 minutes = counted as 1

Impact of not deduplicating:
  - Trending list polluted by bots → real viral content buried
  - Artificially inflated share counts → publisher trust issues
  - Recommendation system poisoned by fake signals
  Rule of thumb: expect 5-15% of raw share events to be duplicates or bot traffic
```

---

## 10. Interview Guide

### ❌ Where Candidates Fail

- **Not addressing ranking freshness latency**: Saying "compute top-K daily." Missing: trending articles become stale within hours. Real systems recompute every 5-10 minutes.
- **Ignoring spam and bot shares**: Treating all shares equally. Missing: bot networks inflate certain articles artificially. Need traffic quality scoring.
- **Missing time-window complexity**: Saying "top K all-time." Missing: computing top-K for multiple windows (1h, 24h, 7d) requires storing partial aggregates or recomputation overhead.
- **No discussion of feed ordering vs ranking**: Top-K ranking and feed (what each user sees) are different. Top-K is global; feed is personalized. Conflating them.

### 🔥 Interviewers Will Push On

1. **"Compute top-100 articles for both '24-hour' and '7-day' windows. New article published at T=0. When does it appear in top-100?"** → At T+5min, recompute rankings → article shows in 24h ranking if it has enough shares. At T+1day, it appears in 7d ranking. Different recompute schedules for different windows: 1h → every 1 min, 24h → every 5 min, 7d → every 30 min.
2. **"A bot network artificially inflates share count for a political article. How do you detect and suppress it?"** → Scoring: shares from new accounts < shares from established accounts. Shares from same IP range < diverse IPs. Shares clustered in time < spread over time. Multi-signal model: share_quality_score = min(account_age_score, IP_diversity_score, temporal_spread_score). Only count shares with quality_score > threshold.
3. **"Design top-K that updates in real-time (< 1 second) instead of batched."** → Use Flink/Spark with 10-second windows instead of 5-minute batches. Every 10s, update the top-K ranking in Redis. Trade-off: higher computational cost, more frequent updates. For most use cases, 5-minute batching is sufficient.
4. **"How do you handle the 'rich get richer' problem? Top articles dominate ranking, new articles never surface."** → Decay factor: discount old shares (exponential decay in time). Recent shares weighted higher than old shares. Fresh articles get a time-based boost (articles < 1 hour old get 2× weight). Diversity algorithms (ensure some space for new content).

### 🏢 Real-World References

- **Twitter Trends**: Computed every 5 minutes. Includes spam detection + location-based ranking. Promoted trends vs organic.
- **Hacker News**: Ranking = score(upvotes, age, comments) with exponential time decay. Community-curated (not algorithmic).
- **Reddit**: Subreddit-specific trending. Time-decay ranking: upvotes / (age_in_hours ^ 1.8).
- **Google Trends**: Global + regional trending topics. Significant spike detection (vs historical baseline).
- **BuzzFeed/Viral**: Tracks shares across 20+ social platforms. Quality scores per platform (Twitter organic > bots).
