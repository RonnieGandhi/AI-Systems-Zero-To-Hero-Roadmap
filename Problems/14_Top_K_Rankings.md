# 14. Design Top K Rankings System (App Store / Amazon Bestsellers)

---

## 1. Functional Requirements (FR)

- Compute and display top K items (K = 10, 50, 100) ranked by a metric (sales, downloads, ratings, revenue)
- Support multiple ranking dimensions: overall, by category, by time period (daily, weekly, monthly, all-time)
- Near real-time updates: rankings reflect recent activity within minutes
- Support historical rankings: "What was #1 last Tuesday?"
- Handle large scale: millions of items, billions of events (purchases, downloads)
- Expose ranked lists via API for clients

---

## 2. Non-Functional Requirements (NFRs)

- **Low Latency**: Return top K list in < 50 ms
- **High Availability**: 99.99%
- **Scalability**: Process billions of ranking events per day
- **Accuracy**: Precise top K for small K (top 100); approximate OK for larger K
- **Freshness**: Rankings updated every 1-5 minutes
- **Read-Heavy**: Millions of users viewing rankings, few writing events

---

## 3. Capacity Estimations

| Metric | Value |
|---|---|
| Total items | 5M |
| Events (purchases/downloads) / day | 1B |
| Events / sec | ~12K (peak 60K) |
| Event size | 100 bytes |
| Top K lists to maintain | 1000 (categories × time periods) |
| List storage | 1000 × 100 entries × 200B = 20 MB |
| Event storage / day | 1B × 100B = 100 GB |

---

## 4. High-Level Design (HLD)

```
┌──────────────┐     ┌──────────────┐
│  Purchase    │     │  Download    │
│  Service     │     │  Service     │
└──────┬───────┘     └──────┬───────┘
       │                     │
       └─────────┬───────────┘
                 │
          ┌──────▼───────┐
          │    Kafka      │  ← ranking-events topic
          │               │
          └──────┬────────┘
                 │
       ┌─────────┤
       │         │
┌──────▼──────┐  │
│ Apache Flink│  │  ← Real-time aggregation
│ (Stream     │  │
│ Processing) │  │
└──────┬──────┘  │
       │         │
┌──────▼──────┐  │
│   Redis     │  │  ← Sorted Sets for top K
│  (Ranking   │  │
│   Cache)    │  │
└──────┬──────┘  │
       │         │
┌──────▼──────┐  │  ┌──────────────┐
│  Ranking    │  │  │  Batch       │
│  Service    │  │  │  Pipeline    │  ← Hourly Spark job for recalibration
│  (API)      │  │  │  (Spark)     │
└─────────────┘  │  └──────┬───────┘
                 │         │
                 │  ┌──────▼──────┐
                 └──▶  Cassandra  │  ← Historical rankings + raw events
                    │  / ClickHouse│
                    └─────────────┘
```

### Component Deep Dive

#### Stream Processing (Apache Flink) — The Core Engine

**Approach 1: Exact Count (for small-medium scale)**
```
Flink Pipeline:
  Source(Kafka: ranking-events)
  → KeyBy(item_id)
  → Tumbling/Sliding Window(5 minutes)
  → Aggregate(count per item_id)
  → Top K (min-heap of size K)
  → Sink(Redis sorted set)
```

**Approach 2: Approximate Count (for massive scale) — Count-Min Sketch + Heap**

When you have millions of unique items, maintaining exact counts for all is expensive.

**Count-Min Sketch**:
- Probabilistic data structure: d hash functions × w counters (matrix)
- On event for item X: hash with each of d functions, increment d counters
- To query count of X: take minimum of d counter values
- **Space**: O(w × d) — typically 2 MB for < 0.1% error rate
- **Error**: Always overcounts (never undercounts); error bounded by ε = e/w

**Min-Heap for Top K**:
```java
// Maintain a min-heap of size K
// For each incoming event:
if heap.size < K:
    heap.add(item)
elif item.count > heap.peek().count:
    heap.poll()
    heap.add(item)
```

**Combined approach**:
1. Count-Min Sketch tracks approximate counts for ALL items (memory efficient)
2. Min-Heap of size K maintains the current top K items
3. When a new event arrives:
   - Increment item count in Count-Min Sketch
   - Check if item's new count qualifies it for top K heap
   - If yes → add/update in heap
4. Periodically flush heap to Redis

#### Time-Windowed Rankings

```
Rankings needed:
  - Hourly top K  → Sliding window, 1 hour, slide every 5 min
  - Daily top K   → Tumbling window, 24 hours
  - Weekly top K  → Tumbling window, 7 days
  - All-time top K → Cumulative counter (no window)
```

**Exponential Decay for "Trending"**:
Instead of fixed windows, use exponential time decay:
```python
score = Σ (event_value × e^(-λ × age_in_hours))
# λ = decay rate (e.g., 0.1 → half-life ≈ 7 hours)
# Recent events contribute more than old events
```

#### Redis (Ranking Cache)

- **Sorted Set** per ranking list:
  ```
  Key:    ranking:{category}:{period}
  Type:   Sorted Set
  Members: item_id
  Scores:  count / score
  ```
- `ZREVRANGE ranking:games:daily 0 9` → Top 10 games today
- `ZREVRANK ranking:overall:weekly item123` → What's item123's rank this week?
- Update atomically: `ZADD ranking:games:daily item123 15432`

#### Batch Pipeline (Spark) — Reconciliation
- Hourly/daily Spark job reads raw events from Cassandra/S3
- Computes exact rankings (no approximation)
- Reconciles with real-time rankings in Redis (corrects Count-Min Sketch drift)
- Writes historical rankings to Cassandra for "ranking at time T" queries

---

## 5. APIs

### Get Top K
```http
GET /api/v1/rankings?category=games&period=daily&limit=50
Response: 200 OK
{
  "category": "games",
  "period": "daily",
  "as_of": "2026-03-13T10:00:00Z",
  "rankings": [
    {"rank": 1, "item_id": "app123", "name": "Puzzle Master", "score": 152000, "change": "+2"},
    {"rank": 2, "item_id": "app456", "name": "Word Rush", "score": 148500, "change": "-1"},
    ...
  ]
}
```

### Get Item Rank
```http
GET /api/v1/rankings/item/{item_id}?category=games&period=weekly
Response: 200 OK
{
  "item_id": "app123",
  "ranks": {
    "overall": 15,
    "category_games": 3,
    "daily": 1,
    "weekly": 5
  }
}
```

### Get Historical Rankings
```http
GET /api/v1/rankings/history?category=games&date=2026-03-01&limit=10
```

---

## 6. Data Model

### Kafka Topic: `ranking-events`

```json
{
  "event_id": "uuid",
  "event_type": "purchase",
  "item_id": "app123",
  "category": "games",
  "timestamp": "2026-03-13T10:00:00Z",
  "value": 1,
  "metadata": {"country": "US", "price": 2.99}
}
```

### Redis — Ranked Lists

```
Key:    ranking:overall:daily
Type:   Sorted Set
Members: item_id
Scores:  event_count (or revenue, or weighted score)

Key:    ranking:games:weekly
Type:   Sorted Set
...
```

### Cassandra — Historical Rankings

```sql
CREATE TABLE historical_rankings (
    category    TEXT,
    period      TEXT,          -- 'daily', 'weekly'
    snapshot_date DATE,
    rank        INT,
    item_id     TEXT,
    score       BIGINT,
    PRIMARY KEY ((category, period), snapshot_date, rank)
) WITH CLUSTERING ORDER BY (snapshot_date DESC, rank ASC);
```

### Cassandra — Raw Events (for batch reconciliation)

```sql
CREATE TABLE ranking_events (
    event_date  DATE,
    event_hour  INT,
    event_id    UUID,
    item_id     TEXT,
    event_type  TEXT,
    category    TEXT,
    value       INT,
    timestamp   TIMESTAMP,
    PRIMARY KEY ((event_date, event_hour), event_id)
);
```

---

## 7. Fault Tolerance

| Concern | Solution |
|---|---|
| **Flink failure** | Checkpointing to S3 every 30s; restart from last checkpoint |
| **Redis data loss** | Batch pipeline can reconstruct rankings from raw events |
| **Count-Min Sketch drift** | Hourly reconciliation via Spark batch job |
| **Event loss** | Kafka with RF=3 ensures no events lost |
| **Stale rankings** | Serve from Redis (stale by at most window size); acceptable |

### Specific: Handling "Rank Manipulation"
- Fake purchases/downloads to boost rankings
- **Defenses**:
  - Only count verified purchases (not free downloads with refunds)
  - Device fingerprinting to detect bot farms
  - Velocity checks: sudden spike in downloads → flag for review
  - Exclude events from known fraud accounts

---

## 8. Additional Considerations

### Lambda Architecture (Real-time + Batch)
```
Speed Layer:  Flink (real-time, approximate) → Redis
Batch Layer:  Spark (exact, hourly) → Cassandra → Redis
Serving Layer: Redis (merged view)
```

### Multi-Dimensional Rankings
```
Dimensions:
  - Category (games, productivity, education, ...)
  - Geography (US, UK, India, ...)
  - Time period (hourly, daily, weekly, monthly, all-time)
  - Metric (downloads, revenue, ratings, active users)
  
Total ranking lists = categories × geographies × periods × metrics
e.g., 50 × 20 × 5 × 4 = 20,000 ranking lists
Each maintained as a Redis Sorted Set
```

### Heavy Hitters Problem
The Top-K problem is related to the "Heavy Hitters" problem in streaming algorithms:
- **Misra-Gries Algorithm**: Maintains at most K-1 candidates using O(K) space
- **Space-Saving Algorithm**: Keeps top K counters, replaces the minimum when a new item arrives
- **Lossy Counting**: Maintains approximate counts with guaranteed error bound

For system design interviews, **Count-Min Sketch + Min-Heap** is the most common and practical answer.

---

## 9. Deep Dive: Engineering Trade-offs

### Exact vs Approximate Counting — When Approximate Is Good Enough

```
Exact counting (for small-medium scale):
  Each item has a counter in a hash map
  Space: O(N) where N = unique items
  At 10M unique items × 8 bytes = 80 MB (acceptable)
  At 1B unique items × 8 bytes = 8 GB → too large for in-memory aggregation
  
  Use when: N < 10M unique items per window → exact count is feasible
  Use case: App Store top 100 apps (only ~5M apps total)

Approximate counting (Count-Min Sketch for massive scale):
  Space: O(w × d) — fixed regardless of N
  Typical: w=10K, d=5 → 50K counters × 8 bytes = 400 KB
  Error rate: ε = e/w = 2.71/10K = 0.027% overcount
  
  Use when: N > 10M unique items → exact is memory-prohibitive
  Use case: Twitter trending hashtags (billions of unique tweets)

Key insight: Top-K is MORE tolerant of approximation than exact counting.
  If true rank: Item A=1000, Item B=999, Item C=998
  Count-Min may show: A=1001, B=1000, C=999 (1% overcount uniformly)
  → Relative ordering PRESERVED → Top K still correct!
  
  Only fails if two items have very close counts (e.g., A=1000, B=999):
    Count-Min might swap their ranks → acceptable for "trending" systems
    Not acceptable for exact ranking competitions or financial systems
```

### Flink Tumbling vs Sliding vs Session Windows

```
For rankings, three window types matter:

Tumbling Windows (non-overlapping):
  [0-5min] [5-10min] [10-15min] ...
  ✓ Simple, efficient (each event processed once)
  ✗ "Top 5 in last hour" jumps at window boundaries
    At minute 59: window covers 55-60min → only 5 minutes of data in the "1 hour" ranking!
    At minute 60: window resets → sudden ranking changes
  Use for: Hourly batch snapshots (Top K this hour = events in [T-60min, T])

Sliding Windows (overlapping):
  Window size=5min, slide=1min
  [0-5] [1-6] [2-7] [3-8] ...
  ✓ Smooth, continuous updates
  ✗ Each event processed window_size/slide_interval times (5× overhead)
  ✗ Memory-intensive: keep state for all active windows
  Use for: "Trending now" that updates every minute (the right choice for rankings)

Session Windows (activity-based):
  Group events with < 30 min gap into a session
  ✓ Natural user behavior grouping
  ✗ Unpredictable size, complex for Top K
  Use for: User session analytics, not rankings

Recommendation for rankings:
  Real-time display: Sliding window (5min window, 1min slide) → always shows "last 5 minutes"
  Hourly rankings: Tumbling window → clear, non-overlapping periods
  Trending detection: Sliding window with exponential decay
```

### Reconciling Real-Time vs Batch Rankings

```
Lambda Architecture for Top-K:

Speed Layer (Flink, ~5s latency):
  Advantages: Real-time, reflects last 5 minutes of activity
  Disadvantages: 
    - Count-Min Sketch has bounded error (may miss items near the K boundary)
    - Flink state is in-memory → lost on restart (need recovery from checkpoint)
    - Late events (clock skew > watermark) dropped → undercount

Batch Layer (Spark, hourly):
  Advantages: Exact counts, processes ALL events including late arrivals
  Disadvantages: Up to 1 hour stale

Serving Layer (Redis):
  Merges speed layer output with last batch output
  "Corrected ranking" = take batch as ground truth, apply speed layer deltas

Why not batch-only?
  Users expect near-real-time rankings ("trending now" should reflect last few minutes)
  Hourly updates feel stale for viral events

Why not speed-only?
  Flink can miss late events and has drift; batch provides correction
  Without batch reconciliation, rankings drift over days

Practical hybrid:
  Redis always serves from speed layer (< 5s latency)
  Every hour, batch job overwrites Redis with exact values
  Maximum inaccuracy: < 1% for a few hours, corrected hourly
```

### The "Count Inflation" Problem in Ranking Systems

```
Problem: Bad actors inflate download/purchase counts to boost rankings.

Detection approaches:

1. Velocity anomaly detection:
   Normal: app X gets 10K downloads/day (avg last 30d)
   Suspicious: 500K downloads in 1 hour (50× spike)
   Action: flag for review, apply "fraud discount" to counting

2. Device/account deduplication:
   Same device re-downloading → count only once per device per 24h
   Redis: SETEX dedup:{device_id}:{item_id} 86400 "1"
   Only count if key didn't exist before (SETNX)

3. Velocity cap per source:
   Max 1000 downloads per IP per hour
   Max 10 downloads per account per day (legitimate users rarely need more)
   Redis: INCR downloads:{ip}:{hour} with TTL

4. Post-hoc adjustment:
   ML fraud score per event → filtered out before ranking computation
   High-velocity events from new accounts discounted by 70%
   
   Effect: fraud inflates raw count, but fraud-adjusted count stays accurate
   Implementation: Flink computes fraud_score per event → weighted INCR
     actual_count += (1 - fraud_score) × 1
```

---

## 10. Interview Guide

### ❌ Where Candidates Fail

- **Exact count on raw events**: Proposing `SELECT item_id, COUNT(*) FROM events GROUP BY item_id ORDER BY COUNT(*) DESC LIMIT 10` on a live events table. At 1B events, this is a full table scan every time. Expected: streaming pre-aggregation + approximate algorithms.
- **Global sort for top-K**: Sorting all items globally to find top-10. If you have 10M items, sorting 10M records to find 10 is wasteful. Expected: min-heap of size K — O(N log K) instead of O(N log N).
- **No windowing discussion**: Not addressing the time dimension. "Top K of all time" vs "Top K in the last hour" are different problems. Time-windowed rankings require sliding window counters or Flink window operators.
- **Not knowing Count-Min Sketch**: Interviewers at data-heavy companies (Twitter, Meta) expect approximate counting algorithms. Not knowing Count-Min Sketch (or HyperLogLog for cardinality) is a gap.

### 🔥 Interviewers Will Push On

1. **"How do you compute top K across 100 partitioned Flink workers?"** → Each worker maintains its own local top-K heap. Every minute, workers flush their local top-K to a coordinator. The coordinator merges N local top-K lists using a min-heap: total complexity O(N × K log K) instead of O(N × total_items).
2. **"What's the error bound of Count-Min Sketch for top-K?"** → With width=w and depth=d: error bound is ε = e/w with probability 1 - e^(-d). For w=1000, d=5: error ≤ 0.27% of the total event count with 99.3% probability. Good enough for rankings where approximate ordering is acceptable.
3. **"How do you handle a sudden new trending item that wasn't in yesterday's top-K?"** → Real-time layer: maintain a separate high-frequency window (last 5 minutes) that can surface new items quickly even if their all-time count is low. Recency boost: velocity (count in last hour / count last week) as a ranking signal. Items growing fast surface before they have high absolute counts.
4. **"How do you prevent a bot from artificially inflating a song's play count to reach top charts?"** → Multi-signal verification: count only plays from verified accounts, require a minimum listening duration (>30 seconds for Spotify), rate limit plays from the same IP/device, apply ML fraud score per play event. Real count stored separately from displayed count — allow human review before publishing to public charts.

### 🏢 Real-World References

- **Spotify Charts**: Computes top songs/artists per country in near-real-time. Uses Apache Flink for streaming aggregation + BigQuery for historical analysis. [Spotify Engineering blog](https://engineering.atspotify.com/) covers their streaming data infrastructure.
- **Twitter Trends**: Uses a modified Wilcoxon rank-sum test to detect statistical significance of a topic's recent acceleration over its baseline. [Twitter's trending topics algorithm paper](https://github.com/twitter/the-algorithm) (open-sourced 2023).
- **YouTube view counts**: Famously the early YouTube view counter froze at 301 to prevent gaming (video needed human review before going higher). Modern YouTube uses probabilistic counting with fraud filtering applied before publishing the count.

