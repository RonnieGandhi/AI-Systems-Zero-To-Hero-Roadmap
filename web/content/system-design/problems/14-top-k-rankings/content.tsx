import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Total items", calculation: "Given (assumption documented in value)", value: "5M" },
  { metric: "Events (purchases/downloads) / day", calculation: "Given (assumption documented in value)", value: "1B" },
  { metric: "Events / sec", calculation: "1B ÷ 86400", value: "~12K (peak 60K)" },
  { metric: "Event size", calculation: "Given (assumption documented in value)", value: "100 bytes" },
  { metric: "Top K lists to maintain", calculation: "1000 (categories × time periods)", value: "1000 (categories × time periods)" },
  { metric: "List storage", calculation: "1000 × 100 entries × 200B", value: "20 MB" },
  { metric: "Event storage / day", calculation: "1B × 100B", value: "100 GB" },
];

const flinkExact = `Flink Pipeline:
  Source(Kafka: ranking-events)
  → KeyBy(item_id)
  → Tumbling/Sliding Window(5 minutes)
  → Aggregate(count per item_id)
  → Top K (min-heap of size K)
  → Sink(Redis sorted set)`;

const cmsHeapCode = `// Maintain a min-heap of size K
// For each incoming event:
if heap.size < K:
    heap.add(item)
elif item.count > heap.peek().count:
    heap.poll()
    heap.add(item)`;

const timeWindows = `Rankings needed:
  - Hourly top K  → Sliding window, 1 hour, slide every 5 min
  - Daily top K   → Tumbling window, 24 hours
  - Weekly top K  → Tumbling window, 7 days
  - All-time top K → Cumulative counter (no window)`;

const expDecay = `score = Σ (event_value × e^(-λ × age_in_hours))
# λ = decay rate (e.g., 0.1 → half-life ≈ 7 hours)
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

const lambdaArch = `Speed Layer:  Flink (real-time, approximate) → Redis
Batch Layer:  Spark (exact, hourly) → Cassandra → Redis
Serving Layer: Redis (merged view)`;

const multiDim = `Dimensions:
  - Category (games, productivity, education, ...)
  - Geography (US, UK, India, ...)
  - Time period (hourly, daily, weekly, monthly, all-time)
  - Metric (downloads, revenue, ratings, active users)
  
Total ranking lists = categories × geographies × periods × metrics
e.g., 50 × 20 × 5 × 4 = 20,000 ranking lists
Each maintained as a Redis Sorted Set`;

const exactVsApprox = `Exact counting (for small-medium scale):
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
    Not acceptable for exact ranking competitions or financial systems`;

const windowTypes = `For rankings, three window types matter:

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
  Trending detection: Sliding window with exponential decay`;

const lambdaReconciliation = `Lambda Architecture for Top-K:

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
  Maximum inaccuracy: < 1% for a few hours, corrected hourly`;

const countInflation = `Problem: Bad actors inflate download/purchase counts to boost rankings.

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
     actual_count += (1 - fraud_score) × 1`;



const kafkaEventDesign = `Topic: top_k_rankings-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "top_k_rankings-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: top_k_rankings-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design Top K Rankings System (App Store / Amazon Bestsellers): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "14-top-k-rankings",
      stars: 4,
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Apple","Amazon","Google","Netflix","Twitter"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["13-redis-patterns-for-interview-systems","20-stream-processing-basics","01-back-of-the-envelope-estimation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "14-top-k-rankings",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Design Top K Rankings System (App Store / Amazon Bestsellers).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Min-heap per partition, Map-reduce merge, Approximate algorithms?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
    ],
    "inScope": [
      "Min-heap per partition",
      "Map-reduce merge",
      "Approximate algorithms",
      "Time-decay scoring",
      "Multi-level aggregation",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "Index staleness of minutes is acceptable unless real-time is stated",
      "Clarify query QPS vs index update rate early",
      "Managed search/stream stack (Elasticsearch, Kafka) is fine to propose"
    ]
  },
  "probes": [
    {
      "question": "How would you design Min-heap per partition?",
      "answer": "Min-heap per partition: When designing min-heap per partition in top k rankings, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare min-heap per partition to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design map-reduce merge?",
      "answer": "map-reduce merge: When designing map-reduce merge in top k rankings, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare map-reduce merge to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design approximate algorithms?",
      "answer": "approximate algorithms: When designing approximate algorithms in top k rankings, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare approximate algorithms to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design time-decay scoring?",
      "answer": "time-decay scoring: compare current window count to historical baseline (z-score or EWMA). Velocity = delta rate, not absolute count (prevents perennial topics dominating). Decay older windows exponentially. Per-shard counters in Redis; merge globally every N seconds. Bot filter before ranking.",
      "level": "staff"
    },
    {
      "question": "How would you design multi-level aggregation?",
      "answer": "multi-level aggregation: When designing multi-level aggregation in top k rankings, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare multi-level aggregation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core top k rankings flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
  }
} as any,
  title: "Design Top K Rankings System (App Store / Amazon Bestsellers)",
  order: 14,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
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
      icon: "◈",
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
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Stream Processing (Apache Flink): The Core Engine</h3>
            <p><strong>Approach 1: Exact Count (for small-medium scale)</strong></p>
            <CodeBlock language="text" code={flinkExact} />
            <p><strong>Approach 2: Approximate Count (for massive scale): Count-Min Sketch + Heap</strong></p>
            <p>When you have millions of unique items, maintaining exact counts for all is expensive.</p>
            <p><strong>Count-Min Sketch</strong>:</p>
            <ul>
              <li>Probabilistic data structure: d hash functions × w counters (matrix)</li>
              <li>On event for item X: hash with each of d functions, increment d counters</li>
              <li>To query count of X: take minimum of d counter values</li>
              <li><strong>Space</strong>: O(w × d): typically 2 MB for &lt; 0.1% error rate</li>
              <li><strong>Error</strong>: Always overcounts (never undercounts); error bounded by ε = e/w</li>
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
                  <li>If yes → add/update in heap</li>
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
              <li><code>ZREVRANGE ranking:games:daily 0 9</code> → Top 10 games today</li>
              <li><code>ZREVRANK ranking:overall:weekly item123</code> → What's item123's rank this week?</li>
              <li>Update atomically: <code>ZADD ranking:games:daily 15432 item123</code></li>
            </ul>
          </section>

          <section>
            <h3>Batch Pipeline (Spark): Reconciliation</h3>
            <ul>
              <li>Hourly/daily Spark job reads raw events from Cassandra/S3</li>
              <li>Computes exact rankings (no approximation)</li>
              <li>Reconciles with real-time rankings in Redis (corrects Count-Min Sketch drift)</li>
              <li>Writes historical rankings to Cassandra for "ranking at time T" queries</li>
            </ul>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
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
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>Kafka Topic: <code>ranking-events</code></h3>
            <CodeBlock language="json" code={kafkaEvent} />
          </section>
          <section>
            <h3>Redis: Ranked Lists</h3>
            <CodeBlock language="text" code={`Key:    ranking:overall:daily
Type:   Sorted Set
Members: item_id
Scores:  event_count (or revenue, or weighted score)

Key:    ranking:games:weekly
Type:   Sorted Set
...`} />
          </section>
          <section>
            <h3>Cassandra: Historical Rankings</h3>
            <CodeBlock language="sql" code={historicalRankingsTable} />
          </section>
          <section>
            <h3>Cassandra: Raw Events (for batch reconciliation)</h3>
            <CodeBlock language="sql" code={rankingEventsTable} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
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
                  <li>Velocity checks: sudden spike in downloads → flag for review</li>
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
      icon: "◎",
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

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame as a streaming problem: you cannot store all item counts — bounded memory requires approximate algorithms.</li>
              <li>Present Count-Min Sketch for frequency estimation in O(1) space per update, then maintain a min-heap of size K for the current top items.</li>
              <li>Compare exact solutions (hash map + heap) vs approximate — exact works for small cardinality, sketch scales to billions of events.</li>
              <li>Discuss update path: events arrive on Kafka {'\u2192'} stream processor increments sketch {'\u2192'} periodic heap refresh for leaderboard API.</li>
              <li>Specify error tolerance: Count-Min Sketch overcounts but never undercounts — acceptable for trending lists, not for billing.</li>
              <li>Use Back-of-the-Envelope Estimation: 1M events/sec × 8 bytes × hash functions = sketch memory budget in megabytes, not terabytes.</li>
              <li>Common pitfall: sorting the entire dataset periodically in batch — at billion-event scale the sort job cannot finish before the next window closes.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Exact vs Approximate Counting: When Approximate Is Good Enough</h3>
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
