import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Events / sec (tweets + searches + posts)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "500K" },
  { metric: "Unique topics / hour", calculation: "Given", value: "10M" },
  { metric: "Trending topics displayed", calculation: "Given", value: "Top 20 per region" },
  { metric: "Regions", calculation: "Given", value: "200+ countries" },
  { metric: "Topic velocity window", calculation: "Given", value: "5-minute sliding window" },
  { metric: "Storage for trend history", calculation: "Given", value: "10 GB/day" },
];

const velocityFormula = `Why velocity, not raw count?

  "Taylor Swift" always has 500K mentions/hour → NOT trending (normal)
  "#ObscureEvent" normally has 10/hour, today has 5000 → TRENDING!

Formula:
  velocity = (V_current - V_baseline) / max(V_baseline, min_floor=10)
  
  Example:
    Topic A: V_current=200K, V_baseline=100K → velocity = 1.0  (2× normal)
    Topic B: V_current=5000,  V_baseline=10  → velocity = 499  (500× normal!)
    
  Topic B ranks higher despite lower absolute count.
  This surfaces genuinely surprising/newsworthy events.

Decay: After spike, V_baseline catches up → velocity drops naturally
  Lifecycle: Emerging → Peak → Decaying → Normal`;

const spamDetection = `Signals computed per topic in the Flink pipeline:

  1. Account age: >30% from accounts <7 days old → score ×0.2
  2. Account diversity: >50% from <100 unique accounts → suppress
  3. Content similarity (SimHash): >60% near-duplicate text → suppress
  4. Velocity shape: organic = gradual ramp; bots = instant step function
  5. Geographic anomaly: claimed region doesn't match account timezones`;

const baselineMgmt = `Seasonality model: day-of-week × hour-of-day

  Redis key: baseline:{topic}:{day_of_week}:{hour}
  Updated weekly by Spark batch job:
    avg(volume at this day+hour over past 4 weeks)
  
  Example: "#MondayMotivation"
    Monday 8am baseline: 50K (always spikes)
    Tuesday 8am baseline: 2K
    → Monday 55K → velocity=0.1 → NOT trending (normal Monday)
    → Tuesday 20K → velocity=9.0 → TRENDING (unusual for Tuesday!)

Cold-start (new topic, no history): min_floor=10 as baseline`;

const getTrendsApi = `GET /api/v1/trends?region=US&count=20
→ 200 OK
{
  "trends": [
    { "rank": 1, "topic": "#WorldCup2026", "volume": "2.3M",
      "velocity": 15.2, "category": "Sports",
      "started_at": "2026-03-14T08:00:00Z",
      "context": "Quarter-finals underway" },
    ...
  ],
  "as_of": "2026-03-14T10:05:00Z"
}`;

const redisModel = `trending:{region}                    → Sorted Set (score=velocity, member=topic)
topic_ctx:{topic}                    → Hash {volume, started_at, category, samples}
baseline:{topic}:{day_of_week}:{hour} → Integer (rolling avg)`;

const flinkState = `Per (topic, region):
  current_window_count:  int
  ring_buffer[12]:       int[] (last 12 five-min windows)
  last_emit_ts:          long
Checkpoint: S3, every 60s`;

const clickhouseSchema = `CREATE TABLE trend_snapshots (
    region      LowCardinality(String),
    topic       String,
    velocity    Float64,
    volume      UInt64,
    rank        UInt16,
    snapshot_at DateTime
) ENGINE = MergeTree()
PARTITION BY toYYYYMMDD(snapshot_at)
ORDER BY (region, snapshot_at, rank);`;

const ftTableRows = [
  { concern: "Flink failure", solution: "Checkpoint to S3 every 60s; resume from last checkpoint" },
  { concern: "Redis loss", solution: "Flink recomputes full top-K within 60 seconds" },
  { concern: "Kafka lag", solution: "Trends delayed proportionally; alert if lag > 2 min" },
  { concern: "Spam spike", solution: "Inline bot filter penalizes before scoring" },
  { concern: "Topic explosion", solution: "Only track topics with >100 mentions/hour; prune below" },
];

const windowBoundary = `Tumbling window: [10:00, 10:05), [10:05, 10:10)
Spike at 10:04→10:06 → each window sees only HALF

Fix: Sliding window (5 min wide, 1 min slide) ⭐
  At T=10:06: window [10:01, 10:06] captures both halves
  Cost: 5× more state (5 overlapping windows). Worth it.`;

const hotKey = `Super Bowl → US region has 10× more events → consumer partition lags

Fix: Sub-partition hot regions (US-east, US-west, US-central)
  Merge in a second Flink stage.
  Or: key by (region, topic_hash % 100) → 100 sub-partitions`;

const staleTrend = `"#MondayMotivation" spikes every Monday morning (expected).
But if baseline hasn't been updated in 2 weeks (Spark job failed):
  → Old baseline is too low → appears as trending every Monday → wrong!

Detection: Monitor baseline freshness
  If baseline is > 14 days old → use conservative fallback:
    fallback_baseline = max(V_baseline, V_current × 0.5)
    This prevents anything from appearing as more than 2× "normal"

Fix: Alert on Spark baseline job failures; auto-retry with backoff`;

const checkpointReplay = `Flink checkpoints at T=10:00 (offset=1000)
Processes events 1001-1500
Crashes at T=10:03 before next checkpoint

Recovery: restart from offset 1000 → events 1001-1500 replayed!
  → Counts for topics in those events are DOUBLED

Solution: Flink's exactly-once guarantee with Kafka transactions
  Flink writes to Kafka output topic + commits checkpoint atomically
  If crash → events re-consumed but duplicates detected via transaction
  
  For Redis output: idempotent ZADD (same score overwritten, not doubled)
  For counting: use Flink's managed state (restored from checkpoint, not Redis)`;

const trendSuppression = `Breaking news: mass shooting → topic trends instantly
Problem: Surfacing this as "trending" feels exploitative

Content sensitivity pipeline:
  1. Keyword blocklist: certain terms auto-suppressed from trending
  2. Sentiment analysis: if topic sentiment is overwhelmingly negative
     AND contains sensitive keywords → flag for review
  3. Human review: on-call Trust & Safety team can manually suppress trends
  4. Editorial override: trending list can be manually curated during crises
  
Twitter's approach: "Trending with context"
  Instead of just "#shooting" → show "Mass shooting at X: law enforcement responding"
  Adds responsible context rather than raw hashtag`;

const exactVsApprox = `Exact HashMap: O(N) memory, N=10M unique topics → 2 GB per worker
Count-Min Sketch: Fixed 200 KB, approximate (overestimates only)

Hybrid "Sketch + Promote" ⭐:
  1. CMS for ALL topics (200 KB)
  2. If CMS estimate > threshold → promote to exact HashMap
  3. Only ~10K promoted topics tracked exactly
  4. Top-K from exact counters → accurate ranking
  Memory: 2.2 MB total vs 2 GB → 1000× reduction`;

const flinkVsSpark = `Feature              Flink ⭐          Spark Streaming     Kafka Streams
────────────────────────────────────────────────────────────────
Latency              True streaming    Micro-batch (seconds)  True streaming (ms)
                     (ms)
Windowing            Rich (sliding,    Basic                  Basic
                     session)
State                RocksDB,          Spark state            RocksDB
                     checkpointed
Best for             Complex event     Batch+stream hybrid    Simple pipelines
                     processing

Choose Flink: needs sliding windows, low latency, complex per-key state.`;

const personalizedTrends = `Standard trends: Top 20 for a region (same for everyone in US)
Personalized trends: Mix in topics relevant to the user's interests

Implementation:
  User interests = topics they follow + topics they engage with
  For each trending topic:
    relevance = cosine_similarity(topic_embedding, user_interest_embedding)
  Final_rank = w1 × velocity + w2 × relevance
  
  Example: User follows #Tech and #AI
    #WorldCup trending (velocity=15, relevance=0.1) → final=1.6
    #GPT5Release trending (velocity=5, relevance=0.9) → final=2.3
    → User sees #GPT5Release higher (personalized!)

  Pre-computed: user interest embeddings updated daily via Spark
  Real-time: re-rank top 50 regional trends using user embedding (< 10ms)`;

const categoryClassification = `Categorize trending topics automatically: Sports, Politics, Entertainment, Tech, etc.

Approach:
  1. Named Entity Recognition (NER): "Taylor Swift" → entity type = PERSON
  2. Topic model: LDA / BERTopic on sample tweets mentioning the topic
  3. Knowledge graph lookup: "Taylor Swift" → Wikidata → category = musician
  4. Hashtag taxonomy: #WorldCup → manually curated mapping → Sports
  
  Fallback: If no category detected → "Trending" (uncategorized)
  
  Used for: filtering ("show only Sports trends"), display context`;

const multiLangMerge = `Same event trending in multiple languages:
  "#CopaDelMundo" (Spanish), "#WorldCup" (English), "#ワールドカップ" (Japanese)

Should these merge into ONE trend or stay separate?

Approach: Entity-based merging
  1. NER extracts entities: all three map to entity "FIFA World Cup 2026"
  2. Merge counts across language variants
  3. Display: use the user's language variant but aggregate volume

Without merging: Same event appears 3 times in trending → redundant
With merging: One entry showing "2.3M tweets" (across all languages) → cleaner

Implementation: entity_id as the trend key, not the raw hashtag text
  Flink: group by entity_id (resolved via a pre-built entity dictionary)`;



const kafkaEventDesign = `Topic: trending_topics-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "trending_topics-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: trending_topics-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Trending Topics System: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "43-trending-topics",
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Twitter","ByteDance","Meta","Google"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["20-stream-processing-basics","13-redis-patterns-for-interview-systems","01-back-of-the-envelope-estimation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "43-trending-topics",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch50": "Show domain depth beyond the baseline: async pipelines, consistency semantics, and operational SLOs.",
    "arch75": "Staff angles: partition behavior, cost drivers, and MVP → production evolution with clear triggers."
  },
  "preamble": {
    "prompt": "Design Trending Topics System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Sliding window counting, Exponential decay, Count-Min Sketch?",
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
      "Sliding window counting",
      "Exponential decay",
      "Count-Min Sketch",
      "Heavy hitters algorithm",
      "Spam/bot filtering",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for trending topics in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Sliding window counting?",
      "answer": "Sliding window counting: use event-time windows keyed by user/session ID. Tumbling = fixed non-overlapping buckets (e.g. 1 min); sliding = overlapping with slide interval for moving averages; session = gap-based (e.g. 30s inactivity closes window). Store aggregates in RocksDB keyed state; emit on watermark crossing window end. Allow 1–5 min lateness via allowedLateness + side output for corrections.",
      "level": "senior"
    },
    {
      "question": "How would you design exponential decay?",
      "answer": "exponential decay: When designing exponential decay in trending topics, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare exponential decay to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design Count-Min Sketch?",
      "answer": "Count-Min Sketch: Count-Min Sketch or Space-Saving for approximate counts. Distributed merge in reducer. Time-decay for sliding window.",
      "level": "senior"
    },
    {
      "question": "How would you design heavy hitters algorithm?",
      "answer": "heavy hitters algorithm: Count-Min Sketch or Space-Saving for approximate counts. Distributed merge in reducer. Time-decay for sliding window.",
      "level": "staff"
    },
    {
      "question": "How would you design spam/bot filtering?",
      "answer": "spam/bot filtering: OT transforms concurrent ops against each other — needs central server ordering. CRDTs merge without coordination — better for offline, higher metadata cost. Cursor sync via presence channel + version vector per doc. Operational log for undo/redo. WebSocket for sub-100ms feel.",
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
      "description": "Monolith or minimal services proving core trending topics flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Trending Topics System",
  order: 43,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Detect trends</strong>: Identify topics/hashtags/keywords with abnormal surge in volume</li>
          <li><strong>Real-time</strong>: Trends update every 1-5 minutes</li>
          <li><strong>Ranking</strong>: Show Top 10/20/50 trending topics, ranked by velocity of growth</li>
          <li><strong>Personalization</strong>: Regional/country-specific trends, optionally personalized</li>
          <li><strong>Context</strong>: Show why it's trending ("50K tweets about #WorldCup")</li>
          <li><strong>Trend lifecycle</strong>: Detect start, peak, and decay of trends</li>
          <li><strong>Filter abuse</strong>: Prevent spam/manipulation from gaming trends</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Trend detection within 1-5 minutes of surge start</li>
          <li><strong>High Throughput</strong>: Process 500K+ events/sec (tweets, posts, searches)</li>
          <li><strong>Scalability</strong>: Handle billions of events/day across 100+ countries</li>
          <li><strong>Accuracy</strong>: Distinguish genuine trends from spam/bot campaigns</li>
          <li><strong>Availability</strong>: 99.99%</li>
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
            <h3>Velocity Over Volume: The Core Algorithm</h3>
            <CodeBlock language="text" code={velocityFormula} />
          </section>

          <section>
            <h3>Spam & Manipulation Detection</h3>
            <CodeBlock language="text" code={spamDetection} />
          </section>

          <section>
            <h3>Baseline Management</h3>
            <CodeBlock language="text" code={baselineMgmt} />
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
            <h3>Get Trending Topics</h3>
            <CodeBlock language="http" code={getTrendsApi} />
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
            <h3>Redis</h3>
            <CodeBlock language="text" code={redisModel} />
          </section>
          <section>
            <h3>Flink State</h3>
            <CodeBlock language="text" code={flinkState} />
          </section>
          <section>
            <h3>ClickHouse</h3>
            <CodeBlock language="sql" code={clickhouseSchema} />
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
            <h3>Race Conditions</h3>
            <h4>Window Boundary Splitting</h4>
            <CodeBlock language="text" code={windowBoundary} />
            <h4>Hot Key Problem</h4>
            <CodeBlock language="text" code={hotKey} />
            <h4>Stale Trend: Topic That Should Have Decayed But Didn't</h4>
            <CodeBlock language="text" code={staleTrend} />
            <h4>Flink Checkpoint Recovery: Events Replayed Twice</h4>
            <CodeBlock language="text" code={checkpointReplay} />
            <h4>Trend Suppression: Sensitive Content</h4>
            <CodeBlock language="text" code={trendSuppression} />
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
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Lead with velocity-over-volume: a topic trending means recent surge relative to its baseline, not highest absolute tweet count.</li>
              <li>Ingest events (tweets, searches, posts) into Kafka partitioned by topic hash for ordered per-topic counting.</li>
              <li>Compute scores in Flink with tumbling windows and watermarks — allow 2–5 minutes of late events before sealing a window.</li>
              <li>Use Count-Min Sketch for approximate per-topic counts at 500K events/sec — exact HashMap counting exhausts memory.</li>
              <li>Apply spam filters: bot account age, coordinated posting patterns, and velocity anomalies that spike faster than organic growth.</li>
              <li>Segment trends by geography and category — a global hashtag and a local news event need separate leaderboards.</li>
              <li>Handle hot keys by sharding high-volume topics across sub-partitions and merging counts in a downstream aggregator.</li>
              <li>Common pitfall: ranking by lifetime total volume — evergreen topics like #Music always win and genuine breaking news never surfaces.</li>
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
            <h3>Exact Counting vs Count-Min Sketch</h3>
            <CodeBlock language="text" code={exactVsApprox} />
          </section>

          <section>
            <h3>Flink vs Spark Streaming vs Kafka Streams</h3>
            <CodeBlock language="text" code={flinkVsSpark} />
          </section>

          <section>
            <h3>Personalized Trends</h3>
            <CodeBlock language="text" code={personalizedTrends} />
          </section>

          <section>
            <h3>Trend Category Auto-Classification</h3>
            <CodeBlock language="text" code={categoryClassification} />
          </section>

          <section>
            <h3>Multi-Language Trend Merging</h3>
            <CodeBlock language="text" code={multiLangMerge} />
          </section>
        </div>
      ),
    },
  ],
};
