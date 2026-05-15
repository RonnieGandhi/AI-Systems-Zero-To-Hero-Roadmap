import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Total items", value: "5M" },
  { metric: "Events (purchases/downloads) / day", value: "1B" },
  { metric: "Events / sec", value: "~12K (peak 60K)" },
  { metric: "Event size", value: "100 bytes" },
  { metric: "Top K lists to maintain", value: "1000 (categories Ã— time periods)" },
  { metric: "List storage", value: "1000 Ã— 100 entries Ã— 200B = 20 MB" },
  { metric: "Event storage / day", value: "1B Ã— 100B = 100 GB" },
];

const flinkExact = `Flink Pipeline:
  Source(Kafka: ranking-events)
  â†’ KeyBy(item_id)
  â†’ Tumbling/Sliding Window(5 minutes)
  â†’ Aggregate(count per item_id)
  â†’ Top K (min-heap of size K)
  â†’ Sink(Redis sorted set)`;

const cmsHeapCode = `// Maintain a min-heap of size K
// For each incoming event:
if heap.size < K:
    heap.add(item)
elif item.count > heap.peek().count:
    heap.poll()
    heap.add(item)`;

const timeWindows = `Rankings needed:
  - Hourly top K  â†’ Sliding window, 1 hour, slide every 5 min
  - Daily top K   â†’ Tumbling window, 24 hours
  - Weekly top K  â†’ Tumbling window, 7 days
  - All-time top K â†’ Cumulative counter (no window)`;

const expDecay = `score = Î£ (event_value Ã— e^(-Î» Ã— age_in_hours))
# Î» = decay rate (e.g., 0.1 â†’ half-life â‰ˆ 7 hours)
# Recent events contribute more than old events`;

const redisSortedSet = `Key:    ranking:{category}:{period}
Type:   Sorted Set
Members: item_id
Scores:  count / score`;

const getTopKApi = `GET /api/v1/rankings?category=games&period=daily&limit=50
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
}`;

const getItemRankApi = `GET /api/v1/rankings/item/{item_id}?category=games&period=weekly
Response: 200 OK
{
  "item_id": "app123",
  "ranks": {
    "overall": 15,
    "category_games": 3,
    "daily": 1,
    "weekly": 5
  }
}`;

const kafkaEvent = `{
  "event_id": "uuid",
  "event_type": "purchase",
  "item_id": "app123",
  "category": "games",
  "timestamp": "2026-03-13T10:00:00Z",
  "value": 1,
  "metadata": {"country": "US", "price": 2.99}
}`;

const historicalRankingsTable = `CREATE TABLE historical_rankings (
    category    TEXT,
    period      TEXT,          -- 'daily', 'weekly'
    snapshot_date DATE,
    rank        INT,
    item_id     TEXT,
    score       BIGINT,
    PRIMARY KEY ((category, period), snapshot_date, rank)
) WITH CLUSTERING ORDER BY (snapshot_date DESC, rank ASC);`;

const rankingEventsTable = `CREATE TABLE ranking_events (
    event_date  DATE,
    event_hour  INT,
    event_id    UUID,
    item_id     TEXT,
    event_type  TEXT,
    category    TEXT,
    value       INT,
    timestamp   TIMESTAMP,
    PRIMARY KEY ((event_date, event_hour), event_id)
);`;

const ftTableRows = [
  { concern: "Flink failure", solution: "Checkpointing to S3 every 30s; restart from last checkpoint" },
  { concern: "Redis data loss", solution: "Batch pipeline can reconstruct rankings from raw events" },
  { concern: "Count-Min Sketch drift", solution: "Hourly reconciliation via Spark batch job" },
  { concern: "Event loss", solution: "Kafka with RF=3 ensures no events lost" },
  { concern: "Stale rankings", solution: "Serve from Redis (stale by at most window size); acceptable" },
];

const lambdaArch = `Speed Layer:  Flink (real-time, approximate) â†’ Redis
Batch Layer:  Spark (exact, hourly) â†’ Cassandra â†’ Redis
Serving Layer: Redis (merged view)`;

const multiDim = `Dimensions:
  - Category (games, productivity, education, ...)
  - Geography (US, UK, India, ...)
  - Time period (hourly, daily, weekly, monthly, all-time)
  - Metric (downloads, revenue, ratings, active users)
  
Total ranking lists = categories Ã— geographies Ã— periods Ã— metrics
e.g., 50 Ã— 20 Ã— 5 Ã— 4 = 20,000 ranking lists
Each maintained as a Redis Sorted Set`;

const exactVsApprox = `Exact counting (for small-medium scale):
  Each item has a counter in a hash map
  Space: O(N) where N = unique items
  At 10M unique items Ã— 8 bytes = 80 MB (acceptable)
  At 1B unique items Ã— 8 bytes = 8 GB â†’ too large for in-memory aggregation
  
  Use when: N < 10M unique items per window â†’ exact count is feasible
  Use case: App Store top 100 apps (only ~5M apps total)

Approximate counting (Count-Min Sketch for massive scale):
  Space: O(w Ã— d) â€” fixed regardless of N
  Typical: w=10K, d=5 â†’ 50K counters Ã— 8 bytes = 400 KB
  Error rate: Îµ = e/w = 2.71/10K = 0.027% overcount
  
  Use when: N > 10M unique items â†’ exact is memory-prohibitive
  Use case: Twitter trending hashtags (billions of unique tweets)

Key insight: Top-K is MORE tolerant of approximation than exact counting.
  If true rank: Item A=1000, Item B=999, Item C=998
  Count-Min may show: A=1001, B=1000, C=999 (1% overcount uniformly)
  â†’ Relative ordering PRESERVED â†’ Top K still correct!
  
  Only fails if two items have very close counts (e.g., A=1000, B=999):
    Count-Min might swap their ranks â†’ acceptable for "trending" systems
    Not acceptable for exact ranking competitions or financial systems`;

const windowTypes = `For rankings, three window types matter:

Tumbling Windows (non-overlapping):
  [0-5min] [5-10min] [10-15min] ...
  âœ“ Simple, efficient (each event processed once)
  âœ— "Top 5 in last hour" jumps at window boundaries
    At minute 59: window covers 55-60min â†’ only 5 minutes of data in the "1 hour" ranking!
    At minute 60: window resets â†’ sudden ranking changes
  Use for: Hourly batch snapshots (Top K this hour = events in [T-60min, T])

Sliding Windows (overlapping):
  Window size=5min, slide=1min
  [0-5] [1-6] [2-7] [3-8] ...
  âœ“ Smooth, continuous updates
  âœ— Each event processed window_size/slide_interval times (5Ã— overhead)
  âœ— Memory-intensive: keep state for all active windows
  Use for: "Trending now" that updates every minute (the right choice for rankings)

Session Windows (activity-based):
  Group events with < 30 min gap into a session
  âœ“ Natural user behavior grouping
  âœ— Unpredictable size, complex for Top K
  Use for: User session analytics, not rankings

Recommendation for rankings:
  Real-time display: Sliding window (5min window, 1min slide) â†’ always shows "last 5 minutes"
  Hourly rankings: Tumbling window â†’ clear, non-overlapping periods
  Trending detection: Sliding window with exponential decay`;

const lambdaReconciliation = `Lambda Architecture for Top-K:

Speed Layer (Flink, ~5s latency):
  Advantages: Real-time, reflects last 5 minutes of activity
  Disadvantages: 
    - Count-Min Sketch has bounded error (may miss items near the K boundary)
    - Flink state is in-memory â†’ lost on restart (need recovery from checkpoint)
    - Late events (clock skew > watermark) dropped â†’ undercount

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
  Maximum inaccuracy: < 1% for a few hours, corrected hourly`;

const countInflation = `Problem: Bad actors inflate download/purchase counts to boost rankings.

Detection approaches:

1. Velocity anomaly detection:
   Normal: app X gets 10K downloads/day (avg last 30d)
   Suspicious: 500K downloads in 1 hour (50Ã— spike)
   Action: flag for review, apply "fraud discount" to counting

2. Device/account deduplication:
   Same device re-downloading â†’ count only once per device per 24h
   Redis: SETEX dedup:{device_id}:{item_id} 86400 "1"
   Only count if key didn't exist before (SETNX)

3. Velocity cap per source:
   Max 1000 downloads per IP per hour
   Max 10 downloads per account per day (legitimate users rarely need more)
   Redis: INCR downloads:{ip}:{hour} with TTL

4. Post-hoc adjustment:
   ML fraud score per event â†’ filtered out before ranking computation
   High-velocity events from new accounts discounted by 70%
   
   Effect: fraud inflates raw count, but fraud-adjusted count stays accurate
   Implementation: Flink computes fraud_score per event â†’ weighted INCR
     actual_count += (1 - fraud_score) Ã— 1`;

export const content: ProblemContent = {
  slug: "14-top-k-rankings",
  category: "data-analytics",
  difficulty: "hard",
  stars: 4,
  title: "Design Top K Rankings System (App Store / Amazon Bestsellers)",
  order: 14,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li>Compute and display top K items (K = 10, 50, 100) ranked by a metric (sales, downloads, ratings, revenue)</li>
          <li>Support multiple ranking dimensions: overall, by category, by time period (daily, weekly, monthly, all-time)</li>
          <li>Near real-time updates: rankings reflect recent activity within minutes</li>
          <li>Support historical rankings: "What was #1 last Tuesday?"</li>
          <li>Handle large scale: millions of items, billions of events (purchases, downloads)</li>
          <li>Expose ranked lists via API for clients</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Return top K list in &lt; 50 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: Process billions of ranking events per day</li>
          <li><strong>Accuracy</strong>: Precise top K for small K (top 100); approximate OK for larger K</li>
          <li><strong>Freshness</strong>: Rankings updated every 1-5 minutes</li>
          <li><strong>Read-Heavy</strong>: Millions of users viewing rankings, few writing events</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Stream Processing (Apache Flink) â€” The Core Engine</h3>
            <p><strong>Approach 1: Exact Count (for small-medium scale)</strong></p>
            <CodeBlock language="text" code={flinkExact} />
            <p><strong>Approach 2: Approximate Count (for massive scale) â€” Count-Min Sketch + Heap</strong></p>
            <p>When you have millions of unique items, maintaining exact counts for all is expensive.</p>
            <p><strong>Count-Min Sketch</strong>:</p>
            <ul>
              <li>Probabilistic data structure: d hash functions Ã— w counters (matrix)</li>
              <li>On event for item X: hash with each of d functions, increment d counters</li>
              <li>To query count of X: take minimum of d counter values</li>
              <li><strong>Space</strong>: O(w Ã— d) â€” typically 2 MB for &lt; 0.1% error rate</li>
              <li><strong>Error</strong>: Always overcounts (never undercounts); error bounded by Îµ = e/w</li>
            </ul>
            <p><strong>Min-Heap for Top K</strong>:</p>
            <CodeBlock language="java" code={cmsHeapCode} />
            <p><strong>Combined approach</strong>:</p>
            <ol>
              <li>Count-Min Sketch tracks approximate counts for ALL items (memory efficient)</li>
              <li>Min-Heap of size K maintains the current top K items</li>
              <li>When a new event arrives:
                <ul>
                  <li>Increment item count in Count-Min Sketch</li>
                  <li>Check if item's new count qualifies it for top K heap</li>
                  <li>If yes â†’ add/update in heap</li>
                </ul>
              </li>
              <li>Periodically flush heap to Redis</li>
            </ol>
          </section>

          <section>
            <h3>Time-Windowed Rankings</h3>
            <CodeBlock language="text" code={timeWindows} />
            <p><strong>Exponential Decay for "Trending"</strong>:</p>
            <p>Instead of fixed windows, use exponential time decay:</p>
            <CodeBlock language="python" code={expDecay} />
          </section>

          <section>
            <h3>Redis (Ranking Cache)</h3>
            <ul>
              <li><strong>Sorted Set</strong> per ranking list:</li>
            </ul>
            <CodeBlock language="text" code={redisSortedSet} />
            <ul>
              <li><code>ZREVRANGE ranking:games:daily 0 9</code> â†’ Top 10 games today</li>
              <li><code>ZREVRANK ranking:overall:weekly item123</code> â†’ What's item123's rank this week?</li>
              <li>Update atomically: <code>ZADD ranking:games:daily item123 15432</code></li>
            </ul>
          </section>

          <section>
            <h3>Batch Pipeline (Spark) â€” Reconciliation</h3>
            <ul>
              <li>Hourly/daily Spark job reads raw events from Cassandra/S3</li>
              <li>Computes exact rankings (no approximation)</li>
              <li>Reconciles with real-time rankings in Redis (corrects Count-Min Sketch drift)</li>
              <li>Writes historical rankings to Cassandra for "ranking at time T" queries</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Get Top K</h3>
            <CodeBlock language="http" code={getTopKApi} />
          </section>
          <section>
            <h3>Get Item Rank</h3>
            <CodeBlock language="http" code={getItemRankApi} />
          </section>
          <section>
            <h3>Get Historical Rankings</h3>
            <CodeBlock language="http" code={`GET /api/v1/rankings/history?category=games&date=2026-03-01&limit=10`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>Kafka Topic: <code>ranking-events</code></h3>
            <CodeBlock language="json" code={kafkaEvent} />
          </section>
          <section>
            <h3>Redis â€” Ranked Lists</h3>
            <CodeBlock language="text" code={`Key:    ranking:overall:daily
Type:   Sorted Set
Members: item_id
Scores:  event_count (or revenue, or weighted score)

Key:    ranking:games:weekly
Type:   Sorted Set
...`} />
          </section>
          <section>
            <h3>Cassandra â€” Historical Rankings</h3>
            <CodeBlock language="sql" code={historicalRankingsTable} />
          </section>
          <section>
            <h3>Cassandra â€” Raw Events (for batch reconciliation)</h3>
            <CodeBlock language="sql" code={rankingEventsTable} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={ftTableRows}
          />
          <section>
            <h3>Specific: Handling "Rank Manipulation"</h3>
            <ul>
              <li>Fake purchases/downloads to boost rankings</li>
              <li><strong>Defenses</strong>:
                <ul>
                  <li>Only count verified purchases (not free downloads with refunds)</li>
                  <li>Device fingerprinting to detect bot farms</li>
                  <li>Velocity checks: sudden spike in downloads â†’ flag for review</li>
                  <li>Exclude events from known fraud accounts</li>
                </ul>
              </li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Lambda Architecture (Real-time + Batch)</h3>
            <CodeBlock language="text" code={lambdaArch} />
          </section>
          <section>
            <h3>Multi-Dimensional Rankings</h3>
            <CodeBlock language="text" code={multiDim} />
          </section>
          <section>
            <h3>Heavy Hitters Problem</h3>
            <p>The Top-K problem is related to the "Heavy Hitters" problem in streaming algorithms:</p>
            <ul>
              <li><strong>Misra-Gries Algorithm</strong>: Maintains at most K-1 candidates using O(K) space</li>
              <li><strong>Space-Saving Algorithm</strong>: Keeps top K counters, replaces the minimum when a new item arrives</li>
              <li><strong>Lossy Counting</strong>: Maintains approximate counts with guaranteed error bound</li>
            </ul>
            <p>For system design interviews, <strong>Count-Min Sketch + Min-Heap</strong> is the most common and practical answer.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Exact vs Approximate Counting â€” When Approximate Is Good Enough</h3>
            <CodeBlock language="text" code={exactVsApprox} />
          </section>

          <section>
            <h3>Flink Tumbling vs Sliding vs Session Windows</h3>
            <CodeBlock language="text" code={windowTypes} />
          </section>

          <section>
            <h3>Reconciling Real-Time vs Batch Rankings</h3>
            <CodeBlock language="text" code={lambdaReconciliation} />
          </section>

          <section>
            <h3>The "Count Inflation" Problem in Ranking Systems</h3>
            <CodeBlock language="text" code={countInflation} />
          </section>
        </div>
      ),
    },
  ],
};
