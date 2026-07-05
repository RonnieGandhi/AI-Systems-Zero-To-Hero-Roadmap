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



const kafkaEventDesign = `Topic: raw-events
  Partitions: 64
  Partition key: region (keeps regional velocity windows co-located)
  Retention: 24 hours
  Replication factor: 3, min.insync.replicas: 2

Producer: Event sources (tweets, searches, posts, news webhooks)
  Event: { event_id, source, text, region, user_id, timestamp }

Consumer groups (Flink pipeline):
  1. topic-extractor — NER, hashtags, keyword normalization
  2. spam-filter — bot score, SimHash dedup, velocity anomaly
  3. trend-detector — sliding 5-min window, velocity vs baseline → Redis ZSET

Output: Top 50 trends per region every 60s → trending:{region} sorted set
DLQ: raw-events-dlq; alert when Flink checkpoint lag > 120s`;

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
    "arch25": "Start with velocity formula (not raw count). Draw Kafka → Flink → Redis ZSET pipeline. Quantify 500K events/sec and 10M unique topics/hour.",
    "arch50": "Add sliding vs tumbling windows, Count-Min Sketch for memory, spam/bot filtering inline, and baseline seasonality.",
    "arch75": "Staff: hot partition during Super Bowl, checkpoint replay dedup, sensitive topic suppression, and multi-language entity merging."
  },
  "preamble": {
    "prompt": "Design a trending topics system like Twitter's Trends. Detect hashtags and keywords with abnormal growth, rank by velocity, update every 1-5 minutes, and show top 20 per region.",
    "clarifyingQuestions": [
      {
        "question": "Velocity vs raw count — which drives ranking?",
        "why": "Taylor Swift always has 500K mentions/hour but is not trending. Velocity surfaces surprising spikes, not just popular topics."
      },
      {
        "question": "What event volume and unique topic cardinality?",
        "why": "500K events/sec with 10M unique topics/hour means you cannot store exact counts for every topic in memory."
      },
      {
        "question": "How do you handle bot/spam amplification?",
        "why": "A coordinated bot army can fake a trend. Inline filtering must run before scoring, not as a post-hoc cleanup."
      },
      {
        "question": "Regional trends or global only?",
        "why": "200+ regions means partitioned Flink state and per-region Redis ZSETs. Super Bowl creates hot partitions in US."
      }
    ],
    "inScope": [
      "Sliding window counting",
      "Exponential decay / velocity scoring",
      "Count-Min Sketch for approximate counts",
      "Heavy hitters algorithm",
      "Spam/bot filtering",
      "Regional top-K serving from Redis"
    ],
    "outOfScope": [
      "Full content moderation pipeline",
      "Personalized feed ranking (only trend re-ranking)",
      "Real-time full-text search on tweets"
    ],
    "assumptions": [
      "500K events/sec ingest, 10M unique topics/hour, top 20 per region",
      "5-minute sliding window with 1-minute slide interval",
      "Trend list updates every 1-5 minutes; sub-second freshness not required"
    ]
  },
  "probes": [
    {
      "question": "Why velocity instead of raw mention count?",
      "answer": "Raw count favors permanently popular topics (#TaylorSwift at 500K/hr always ranks high). Velocity = (V_current - V_baseline) / max(V_baseline, 10). A topic going from 10 to 5000 mentions scores 499× while a 2× spike on a popular topic scores 1.0. Baselines are updated weekly by Spark using day-of-week × hour-of-day seasonality. Cold-start topics use min_floor=10.",
      "level": "senior"
    },
    {
      "question": "Tumbling vs sliding window — why does it matter?",
      "answer": "Tumbling windows [10:00, 10:05) split a spike at 10:04-10:06 across two windows, each seeing only half. Sliding window (5 min wide, 1 min slide) at T=10:06 captures [10:01, 10:06] fully. Cost: 5× more Flink state (overlapping windows). For trending, the accuracy gain is worth it. Store state as a 12-slot ring buffer of 5-min counts per (topic, region).",
      "level": "senior"
    },
    {
      "question": "How does Count-Min Sketch reduce memory at 10M topics/hour?",
      "answer": "Exact HashMap for 10M topics = 2 GB per Flink worker. Count-Min Sketch uses fixed 200 KB with approximate counts (overestimates only). Hybrid 'sketch + promote': CMS tracks all topics; when estimate exceeds threshold, promote to exact HashMap. Only ~10K topics promoted → 2.2 MB total vs 2 GB, a 1000× reduction. Top-K ranking runs on the promoted exact counters only.",
      "level": "senior"
    },
    {
      "question": "How do you filter bot-coordinated trend manipulation?",
      "answer": "Five signals computed inline in Flink: (1) >30% accounts < 7 days old → score ×0.2, (2) >50% from <100 unique accounts → suppress, (3) SimHash content similarity >60% → suppress, (4) step-function velocity (instant spike vs organic ramp), (5) geographic mismatch between claimed region and account timezones. Bots create instant step functions; organic trends ramp gradually.",
      "level": "staff"
    },
    {
      "question": "What breaks during a Super Bowl-scale regional spike?",
      "answer": "US region gets 10× normal events → one Flink partition lags while others idle. Fixes: sub-partition hot regions (US-east, US-west, US-central) and merge in a second stage, or key by (region, topic_hash % 100) for 100 sub-partitions. Redis hot key trending:US also saturates — shard by region prefix. Monitor per-partition consumer lag; alert if any partition exceeds 2 min behind.",
      "level": "staff"
    },
    {
      "question": "How do you handle sensitive topics trending during crises?",
      "answer": "Keyword blocklist auto-suppresses certain terms. Sentiment analysis flags overwhelmingly negative + sensitive keywords for human review. Editorial override lets Trust & Safety manually suppress or add context ('Trending with context' showing a news summary instead of raw hashtag). Better to show nothing than to amplify tragedy exploitatively.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Batch Spark job (hourly)",
      "description": "Hourly Spark job counts mentions per hashtag, compares to 7-day average, writes top 20 to Redis. Simple but 60-min staleness misses fast-breaking news.",
      "components": [
        "Kafka event archive",
        "Spark batch job",
        "Redis ZSET per region"
      ],
      "trigger": "Users report trends appearing 30+ minutes after events break; hourly batch too slow"
    },
    {
      "phase": "Phase 2 — Flink streaming with velocity scoring",
      "description": "Flink sliding windows compute velocity per (topic, region). Spam filter inline. Results written to Redis ZSET every 60s. Spark updates baselines weekly. ClickHouse stores trend snapshots for analytics.",
      "components": [
        "Flink (sliding windows)",
        "Redis trending ZSETs",
        "Spark baseline job",
        "Count-Min Sketch"
      ],
      "trigger": "10M unique topics/hour exhausts Flink state memory; need approximate counting"
    },
    {
      "phase": "Phase 3 — Global scale with entity merging",
      "description": "CMS + promote hybrid for memory. Multi-language entity merging (#WorldCup + #CopaDelMundo → one trend). Personalized re-ranking by user interest embeddings. Sensitive topic suppression pipeline.",
      "components": [
        "Entity resolution dictionary",
        "Personalized re-ranker",
        "Trust & Safety pipeline",
        "Sub-partitioned Flink"
      ],
      "trigger": "Same event appears 3× in different languages; filter bubble in personalized trends"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Trend list freshness",
        "target": "< 5 minutes from event spike",
        "rationale": "Users expect near-real-time trends during breaking news"
      },
      {
        "metric": "GET /trends p99 latency",
        "target": "< 50ms",
        "rationale": "Served from Redis ZSET — must be fast for homepage load"
      },
      {
        "metric": "Flink consumer lag",
        "target": "< 2 minutes",
        "rationale": "Lag beyond 2 min means trends miss fast-breaking events"
      },
      {
        "metric": "False positive trend rate",
        "target": "< 1% of displayed trends",
        "rationale": "Bot-inflated or stale-baseline trends erode user trust"
      }
    ],
    "incidents": [
      {
        "scenario": "Spark baseline job fails — stale baselines inflate velocity",
        "detection": "Baseline freshness > 14 days; #MondayMotivation trends every Monday incorrectly",
        "mitigation": "Fallback: conservative baseline = max(V_baseline, V_current × 0.5); auto-retry Spark job; alert on baseline age"
      },
      {
        "scenario": "Flink checkpoint replay doubles counts",
        "detection": "Topic volumes 2× expected after Flink restart; Redis ZSET scores jump",
        "mitigation": "Enable exactly-once with Kafka transactions; use idempotent ZADD (same score overwrites); restore from Flink managed state, not Redis"
      },
      {
        "scenario": "Bot army inflates fake trend",
        "detection": "New topic velocity > 100× with <100 unique accounts; spam score triggers",
        "mitigation": "Auto-suppress via inline filter; flag for Trust & Safety review; rate-limit account creation signals"
      }
    ],
    "costDrivers": [
      "Flink compute: 500K events/sec × state per (topic, region) key",
      "Redis: 200 regions × top-20 ZSETs = modest; hot keys during major events need sharding",
      "ClickHouse trend history: 10 GB/day for analytics and baseline computation",
      "Kafka retention: 7-day event buffer for replay and Flink recovery"
    ],
    "multiRegion": "Trends are regional by definition. Per-region Flink jobs and Redis clusters. No cross-region consistency needed for trend lists. Entity dictionary (for multi-language merge) replicated globally via S3."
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
        <>
          <p>Clarify trending definition: velocity vs volume, time window, and geography. You&apos;ll want hashtag extraction, sliding-window counts, and a ranked trending list API.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: ask how they define &apos;trending&apos; — #1 by volume in the last hour is different from spike detection.</p>
          </div>
          <ul>
          <li><strong>Detect trends</strong>: Identify topics/hashtags/keywords with abnormal surge in volume</li>
          <li><strong>Real-time</strong>: Trends update every 1-5 minutes</li>
          <li><strong>Ranking</strong>: Show Top 10/20/50 trending topics, ranked by velocity of growth</li>
          <li><strong>Regional trends</strong>: Country/city-specific trend boards (personalized per-user ranking is a staff extension — see below)</li>
          <li><strong>Context</strong>: Show why it's trending ("50K tweets about #WorldCup")</li>
          <li><strong>Trend lifecycle</strong>: Detect start, peak, and decay of trends</li>
          <li><strong>Filter abuse</strong>: Prevent spam/manipulation from gaming trends</li>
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
          <p>Freshness within minutes and resilience to spam hashtag inflation. Approximate counts are usually fine for trending.</p>
          <ul>
          <li><strong>Low Latency</strong>: Trend detection within 1-5 minutes of surge start</li>
          <li><strong>High Throughput</strong>: Process 500K+ events/sec (tweets, posts, searches)</li>
          <li><strong>Scalability</strong>: Handle billions of events/day across 100+ countries</li>
          <li><strong>Accuracy</strong>: Distinguish genuine trends from spam/bot campaigns</li>
          <li><strong>Availability</strong>: 99.99%</li>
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
          <p>Tweet/event rate and unique hashtag cardinality drive stream processing partition count.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <>
          <p>
            We ingest posts, extract hashtags in a stream processor, maintain sliding-window counts, and serve top-N from a fast store.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Start with event ingestion and hashtag parsing, then windowing strategy — tumbling vs sliding is a common probe.</p>
          <p>
            Velocity scoring, approximate counting, and bot filtering all run in the Flink pipeline before results
            reach Redis. The sections below walk through each algorithm and the failure modes that appear at scale.
          </p>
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
          <p>Show trending list and optional per-hashtag velocity endpoints.</p>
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
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Define trending as velocity (spike detection), not raw volume in the last hour (5 min)</li>
                <li>Draw Kafka → Flink sliding window → Redis ZSET pipeline for near-real-time boards (6 min)</li>
                <li>Quantify 500K events/sec and 10M unique hashtags/hour — sketches beat exact counters (5 min)</li>
                <li>Add bot/spam filters: per-IP velocity caps before a hashtag enters the trending set (5 min)</li>
                <li>Staff only: geographic segmentation and personalized trending vs global board (4 min)</li>
              </ul>
            </li>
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
          <p>Sliding vs tumbling windows, exact vs Count-Min Sketch, and global vs regional trending.</p>
          <section>
            <h3>Exact Counting vs Count-Min Sketch</h3>
            <CodeBlock language="text" code={exactVsApprox} />
          </section>

          <section>
            <h3>Flink vs Spark Streaming vs Kafka Streams</h3>
            <CodeBlock language="text" code={flinkVsSpark} />
          </section>

          <section>
            <h3>Personalized Trends (Staff Extension)</h3>
            <p>
              Per-user trend reordering risks filter bubbles and duplicates regional boards. Treat personalization as an
              optional re-rank on top of the global velocity list — not a separate counting pipeline. Mention only if
              time remains after covering CMS, spam signals, and Flink replay.
            </p>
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
