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



const kafkaEventDesign = `Topic: ranking-events
  Partitions: 64
  Partition key: item_id (keeps all events for one item ordered on one partition)
  Retention: 7 days (batch reconciliation replays from Cassandra)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer (enable.idempotence=true)
  Event: { event_id, event_type: "purchase"|"download", item_id, category, value, timestamp, metadata }

Consumer groups:
  1. flink-aggregator  — min-heap top-K per partition + Count-Min Sketch → flush to Redis every 60s
  2. event-archiver    — batch INSERT into Cassandra ranking_events (hourly partitions)
  3. fraud-detector    — velocity / per-IP caps before counting toward rankings

Sync path (Purchase/Download API): validate → publish ranking-events → return 202
Async path: Flink aggregation, Redis board update, Spark hourly reconciliation
DLQ: ranking-events-dlq after 3 retries; alert when Flink consumer lag > 5 min`;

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
    "arch25": "Start with event ingestion at 12K/sec (60K peak). Show min-heap per Kafka partition keeping exact top-K in O(log K) per event.",
    "arch50": "Add Count-Min Sketch for 5M items, Flink tumbling windows for daily/weekly boards, Redis ZSET cache for reads.",
    "arch75": "Staff: multi-dimensional boards (1000 category × period combos), Spark hourly reconciliation, and time-decay scoring for trending."
  },
  "preamble": {
    "prompt": "Design a top-K rankings system like the App Store or Amazon Bestsellers. Track 1B purchase/download events per day across 5M items and serve top-10/50/100 lists by category and time window within minutes.",
    "clarifyingQuestions": [
      {
        "question": "Must rankings be exact, or is approximate within 1% acceptable?",
        "why": "Exact needs per-item counters; approximate unlocks Count-Min Sketch and fits trending boards where #9 vs #10 doesn't matter."
      },
      {
        "question": "Which time windows — real-time, hourly, daily, weekly, all-time?",
        "why": "Each window is a separate aggregation pipeline. All-time needs different storage than a 1-hour tumbling window."
      },
      {
        "question": "Do we need historical rankings — what was #1 last Tuesday?",
        "why": "Requires Cassandra snapshots per window; adds storage but is common for App Store charts."
      },
      {
        "question": "How many independent ranking lists exist (categories × regions × metrics)?",
        "why": "1000 boards × 100 entries = 20 MB cached — manageable. 100K boards changes the merge strategy."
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
      "1B events/day (~12K/sec, 60K peak), 5M items, rankings stale up to 5 minutes",
      "1000 ranking lists (categories × time periods); top-K reads must be < 50ms",
      "Approximate counts within 1% are acceptable for trending; exact for final daily board"
    ]
  },
  "probes": [
    {
      "question": "How would you design Min-heap per partition?",
      "answer": "Each Kafka partition (keyed by item_id) maintains a min-heap of size K. On event: increment item count; if heap.size < K, push; elif count > heap.peek(), pop min and push. O(log K) per event — at K=100 that's cheap even at 60K events/sec. Periodically flush heap to Redis ZSET. Simpler than sorting all 5M items on every read.",
      "level": "senior"
    },
    {
      "question": "How would you design map-reduce merge?",
      "answer": "Each Flink partition produces local top-K heap. A merge stage combines P partial heaps: iterate all entries, maintain global min-heap of size K. Map phase: 64 partitions × top-100. Reduce: one global top-100 in O(P × K × log K). Run every 60 seconds for near-real-time; Spark batch hourly for exact reconciliation against raw events.",
      "level": "senior"
    },
    {
      "question": "How would you design approximate algorithms?",
      "answer": "Count-Min Sketch tracks all 5M items in ~MB of memory with 1% overcount. Pair with min-heap: on each event, CMS increment → check if estimate qualifies for heap update. Trade-off: items near the K boundary may swap ranks. Acceptable for trending; Spark batch corrects drift hourly. At 1B events/day, exact per-item counters in Redis would need 5M keys × 8B = 40 MB per window — feasible but CMS scales to 100M items.",
      "level": "senior"
    },
    {
      "question": "How would you design time-decay scoring?",
      "answer": "Raw download count favors perennial bestsellers. Score = current_window_count × decay_factor(age). Velocity = delta rate over last hour vs prior hour (z-score). Per-shard counters in Redis with sliding windows; merge globally every 60s. Bot filter: cap downloads per IP/hour before counting. Alert when velocity z-score exceeds 3 on an unknown item (potential manipulation).",
      "level": "staff"
    },
    {
      "question": "How would you design multi-level aggregation?",
      "answer": "Hierarchy: item → category → global. Each level maintains its own top-K heap. 1000 categories × 4 time periods × 3 metrics = 12K boards, each 100 entries × 200B = 20 MB in Redis. Category board updates from partition heaps; global board merges category top-10s (not all 5M items). Read path: single Redis ZREVRANGE — no computation at query time.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The Flink job processing 600K events/sec — single-operator heap updates become CPU-bound. Partition count was sized for 60K/sec; at 10× you need 10× Kafka partitions and Flink parallelism. Second bottleneck: Redis hot key on a viral item's counter. Shard counters by item_id hash prefix and merge in the flush step.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (Redis ZSET per category)",
      "description": "Ingest events synchronously, INCR per item in Redis ZSET, ZREVRANGE for top-K. Works for one category and daily window.",
      "components": [
        "Event API",
        "Redis ZSET per category",
        "Cron job to snapshot daily board"
      ],
      "trigger": "5M items × 4 windows exceeds Redis memory; INCR hot keys on viral app"
    },
    {
      "phase": "Phase 2 — Stream processing (Flink + heaps)",
      "description": "Kafka ingest at 12K/sec. Flink maintains min-heap per partition, flushes to Redis every 60s. Count-Min Sketch for approximate tracking across all items.",
      "components": [
        "Kafka (ranking-events, 64 partitions)",
        "Flink (heap per partition + CMS)",
        "Redis (cached top-K boards)",
        "Spark hourly reconciliation"
      ],
      "trigger": "Need sub-5-minute freshness across 1000 category boards"
    },
    {
      "phase": "Phase 3 — Multi-dimensional scale",
      "description": "Time-decay scoring, historical snapshots in Cassandra, bot detection on download velocity. Multi-region read replicas for global App Store charts.",
      "components": [
        "Cassandra (historical rankings)",
        "Velocity-based trending detection",
        "Multi-level aggregation (category → global)",
        "Bot filter (per-IP rate cap)"
      ],
      "trigger": "Historical query 'what was #1 last Tuesday?' required; manipulation detected on launch day"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Top-K read p99 latency",
        "target": "< 50ms",
        "rationale": "Pre-computed Redis ZREVRANGE; no sorting at query time"
      },
      {
        "metric": "Ranking freshness",
        "target": "< 5 minutes",
        "rationale": "Flink flushes heap to Redis every 60s; Spark reconciles hourly"
      },
      {
        "metric": "Event ingest throughput",
        "target": "60K events/sec peak",
        "rationale": "1B events/day with 5× peak factor; Kafka partition count sized accordingly"
      },
      {
        "metric": "CMS drift vs exact count",
        "target": "< 1% error at K boundary",
        "rationale": "Hourly Spark reconciliation corrects Count-Min Sketch overcount"
      }
    ],
    "incidents": [
      {
        "scenario": "Viral app launch inflates download counts",
        "detection": "Velocity z-score > 3 on single item; per-IP download rate exceeds 100/hour",
        "mitigation": "Bot filter caps per-IP; manual review queue for items jumping 1000+ ranks in one hour"
      },
      {
        "scenario": "Flink consumer lag exceeds 5 minutes",
        "detection": "Kafka consumer lag alert; Redis board timestamp stale",
        "mitigation": "Scale Flink task managers; increase partition count; serve previous board with staleness header"
      },
      {
        "scenario": "Count-Min Sketch rank swap at K boundary",
        "detection": "Spark reconciliation finds item ranked #99 in approximate but #105 in exact",
        "mitigation": "Hourly batch corrects Redis; acceptable for trending UI; exact board uses batch result"
      }
    ],
    "costDrivers": [
      "Kafka retention: 100 GB/day event storage at 1B × 100B",
      "Flink compute: scales with partition count and event rate",
      "Redis memory: 20 MB for 1000 boards — cheap; CMS adds ~10 MB",
      "Spark batch: hourly reconciliation job over 1B daily events"
    ],
    "multiRegion": "Rankings are eventually consistent globally. Compute in primary region; replicate Redis boards to read replicas. Historical snapshots in Cassandra with regional partitioning for data residency."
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
        <>
          <p>Start by asking your interviewer which metrics you rank by, which time windows matter, and whether approximate counts are acceptable. Historical snapshots and multi-dimensional boards are common follow-ups.</p>
          <ul>
          <li>Compute and display top K items (K = 10, 50, 100) ranked by a metric (sales, downloads, ratings, revenue)</li>
          <li>Support multiple ranking dimensions: overall, by category, by time period (daily, weekly, monthly, all-time)</li>
          <li>Near real-time updates: rankings reflect recent activity within minutes</li>
          <li>Support historical rankings: "What was #1 last Tuesday?"</li>
          <li>Handle large scale: millions of items, billions of events (purchases, downloads)</li>
          <li>Expose ranked lists via API for clients</li>
        </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about read latency on precomputed boards and event ingestion throughput. Frame this as a streaming problem early — you cannot store every item count in memory at billion-event scale.</p>
          <ul>
          <li><strong>Low Latency</strong>: Return top K list in &lt; 50 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Scalability</strong>: Process billions of ranking events per day</li>
          <li><strong>Accuracy</strong>: Precise top K for small K (top 100); approximate OK for larger K</li>
          <li><strong>Freshness</strong>: Rankings updated every 1-5 minutes</li>
          <li><strong>Read-Heavy</strong>: Millions of users viewing rankings, few writing events</li>
        </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
        <p>Run this math before you choose exact vs approximate counting. Events per second and unique item cardinality tell you whether a min-heap alone is enough or you need a Count-Min Sketch.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask whether rankings must be exact or approximate — that single answer changes your entire aggregation layer.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by write vs read path. Events enter through Kafka and get aggregated in Flink using min-heaps and optional Count-Min Sketches.
            We flush precomputed top-K boards to Redis sorted sets so reads never sort at query time. An hourly Spark job reconciles approximate counts against raw events and writes historical snapshots to Cassandra.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Next we walk through each box on the diagram. The aggregation layer is the pivot — cover ingestion, stream processing, and serving in that order.
          </p>
          <section>
            <p>Events enter the pipeline here — keep this path async so reads stay fast.</p>
            <h3>Event Ingestion (Purchase / Download Services)</h3>
            <ul>
              <li>Validate event (verified purchase, dedup by device_id per 24h for downloads)</li>
              <li>Publish to Kafka <code>ranking-events</code> with <code>item_id</code> as partition key</li>
              <li>Return 202 Accepted immediately — ranking update is async</li>
              <li><strong>Fraud filter</strong>: velocity cap per IP/account applied in Flink before heap update</li>
            </ul>
          </section>

          <section>
            <p>This is where aggregation happens — exact vs approximate is the key decision.</p>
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
            <p>Sliding vs tumbling windows change how &quot;trending now&quot; feels to users — pick one and defend it.</p>
            <h3>Time-Windowed Rankings</h3>
            <CodeBlock language="text" code={timeWindows} />
            <p><strong>Exponential Decay for "Trending"</strong>:</p>
            <p>Instead of fixed windows, use exponential time decay:</p>
            <CodeBlock language="python" code={expDecay} />
          </section>

          <section>
            <p>Pre-computed rankings live here so reads never sort at query time.</p>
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
            <p>The read API serves pre-computed boards — no computation on the hot path.</p>
            <h3>Ranking Service (Read API)</h3>
            <ul>
              <li>Stateless service serving pre-computed boards from Redis</li>
              <li><code>ZREVRANGE ranking:{'{'}category{'}'}:{'{'}period{'}'} 0 K-1</code> → top-K list in &lt; 5ms</li>
              <li><code>ZREVRANK</code> for single-item rank lookup across multiple boards</li>
              <li>Historical queries served from Cassandra snapshots (written by Spark batch)</li>
            </ul>
          </section>

          <section>
            <p>Hourly reconciliation corrects drift from the real-time layer.</p>
            <h3>Batch Pipeline (Spark): Reconciliation</h3>
            <ul>
              <li>Hourly/daily Spark job reads raw events from Cassandra/S3</li>
              <li>Computes exact rankings (no approximation)</li>
              <li>Reconciles with real-time rankings in Redis (corrects Count-Min Sketch drift)</li>
              <li>Writes historical rankings to Cassandra for "ranking at time T" queries</li>
            </ul>
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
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
          <p>Sketch the read endpoints first — top-K list fetch and single-item rank lookup are the two the interviewer will ask you to whiteboard.</p>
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
          <p>Your data model separates hot boards in Redis from cold history in Cassandra — live reads never touch the event log.</p>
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
          <p>Flink lag, Count-Min Sketch drift, and fraud-inflated counts need explicit handling.</p>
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
          <p>Multi-dimensional boards, time-decay scoring, and fraud detection are strong senior topics.</p>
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
            <h3>Related problems</h3>
            <p>
              Windowed aggregation patterns connect to <strong>#16 Distributed Stream Processing</strong> (Flink) and
              <strong> #43 Trending Topics</strong> (velocity scoring). CMS/sketch material is in concept <strong>#26 Bloom Filter</strong>.
            </p>
          </section>

          <section>
            <h3>Min-heap example at 60K events/sec</h3>
            <p>
              At 60K events/sec with K=100, maintain a min-heap of size 100 over Count-Min Sketch estimates.
              Each event: increment sketch (~200 ns), compare estimate against heap min (~50 ns) — total ~12M
              heap ops/sec spread across 16 Flink subtasks (~750K each). Periodic full heap rebuild every 10s
              from sketch snapshot catches items that entered the top-K late. Memory: 100 entries × 64 bytes = 6.4 KB
              per window per partition — trivial compared to storing all item counts.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and exact vs approximate scope (3 min)</li>
                <li>Count-Min Sketch plus min-heap aggregation (7 min)</li>
                <li>Kafka ingest and Flink windowing (7 min)</li>
                <li>Redis ZSET serving path (5 min)</li>
                <li>Hourly batch reconciliation sketch (3 min)</li>
              </ul>
            </li>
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
          <p>Your interviewer will push on exact vs approximate counting and window type. Walk through each trade-off and state what you&apos;d pick for an App Store-style chart.</p>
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
