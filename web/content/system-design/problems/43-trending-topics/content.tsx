import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Events / sec (tweets + searches + posts)", value: "500K" },
  { metric: "Unique topics / hour", value: "10M" },
  { metric: "Trending topics displayed", value: "Top 20 per region" },
  { metric: "Regions", value: "200+ countries" },
  { metric: "Topic velocity window", value: "5-minute sliding window" },
  { metric: "Storage for trend history", value: "10 GB/day" },
];

const velocityFormula = `Why velocity, not raw count?

  "Taylor Swift" always has 500K mentions/hour â†’ NOT trending (normal)
  "#ObscureEvent" normally has 10/hour, today has 5000 â†’ TRENDING!

Formula:
  velocity = (V_current - V_baseline) / max(V_baseline, min_floor=10)
  
  Example:
    Topic A: V_current=200K, V_baseline=100K â†’ velocity = 1.0  (2Ã— normal)
    Topic B: V_current=5000,  V_baseline=10  â†’ velocity = 499  (500Ã— normal!)
    
  Topic B ranks higher despite lower absolute count.
  This surfaces genuinely surprising/newsworthy events.

Decay: After spike, V_baseline catches up â†’ velocity drops naturally
  Lifecycle: Emerging â†’ Peak â†’ Decaying â†’ Normal`;

const spamDetection = `Signals computed per topic in the Flink pipeline:

  1. Account age: >30% from accounts <7 days old â†’ score Ã—0.2
  2. Account diversity: >50% from <100 unique accounts â†’ suppress
  3. Content similarity (SimHash): >60% near-duplicate text â†’ suppress
  4. Velocity shape: organic = gradual ramp; bots = instant step function
  5. Geographic anomaly: claimed region doesn't match account timezones`;

const baselineMgmt = `Seasonality model: day-of-week Ã— hour-of-day

  Redis key: baseline:{topic}:{day_of_week}:{hour}
  Updated weekly by Spark batch job:
    avg(volume at this day+hour over past 4 weeks)
  
  Example: "#MondayMotivation"
    Monday 8am baseline: 50K (always spikes)
    Tuesday 8am baseline: 2K
    â†’ Monday 55K â†’ velocity=0.1 â†’ NOT trending (normal Monday)
    â†’ Tuesday 20K â†’ velocity=9.0 â†’ TRENDING (unusual for Tuesday!)

Cold-start (new topic, no history): min_floor=10 as baseline`;

const getTrendsApi = `GET /api/v1/trends?region=US&count=20
â†’ 200 OK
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

const redisModel = `trending:{region}                    â†’ Sorted Set (score=velocity, member=topic)
topic_ctx:{topic}                    â†’ Hash {volume, started_at, category, samples}
baseline:{topic}:{day_of_week}:{hour} â†’ Integer (rolling avg)`;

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
Spike at 10:04â†’10:06 â†’ each window sees only HALF

Fix: Sliding window (5 min wide, 1 min slide) â­
  At T=10:06: window [10:01, 10:06] captures both halves
  Cost: 5Ã— more state (5 overlapping windows). Worth it.`;

const hotKey = `Super Bowl â†’ US region has 10Ã— more events â†’ consumer partition lags

Fix: Sub-partition hot regions (US-east, US-west, US-central)
  Merge in a second Flink stage.
  Or: key by (region, topic_hash % 100) â†’ 100 sub-partitions`;

const staleTrend = `"#MondayMotivation" spikes every Monday morning (expected).
But if baseline hasn't been updated in 2 weeks (Spark job failed):
  â†’ Old baseline is too low â†’ appears as trending every Monday â†’ wrong!

Detection: Monitor baseline freshness
  If baseline is > 14 days old â†’ use conservative fallback:
    fallback_baseline = max(V_baseline, V_current Ã— 0.5)
    This prevents anything from appearing as more than 2Ã— "normal"

Fix: Alert on Spark baseline job failures; auto-retry with backoff`;

const checkpointReplay = `Flink checkpoints at T=10:00 (offset=1000)
Processes events 1001-1500
Crashes at T=10:03 before next checkpoint

Recovery: restart from offset 1000 â†’ events 1001-1500 replayed!
  â†’ Counts for topics in those events are DOUBLED

Solution: Flink's exactly-once guarantee with Kafka transactions
  Flink writes to Kafka output topic + commits checkpoint atomically
  If crash â†’ events re-consumed but duplicates detected via transaction
  
  For Redis output: idempotent ZADD (same score overwritten, not doubled)
  For counting: use Flink's managed state (restored from checkpoint, not Redis)`;

const trendSuppression = `Breaking news: mass shooting â†’ topic trends instantly
Problem: Surfacing this as "trending" feels exploitative

Content sensitivity pipeline:
  1. Keyword blocklist: certain terms auto-suppressed from trending
  2. Sentiment analysis: if topic sentiment is overwhelmingly negative
     AND contains sensitive keywords â†’ flag for review
  3. Human review: on-call Trust & Safety team can manually suppress trends
  4. Editorial override: trending list can be manually curated during crises
  
Twitter's approach: "Trending with context"
  Instead of just "#shooting" â†’ show "Mass shooting at X: law enforcement responding"
  Adds responsible context rather than raw hashtag`;

const exactVsApprox = `Exact HashMap: O(N) memory, N=10M unique topics â†’ 2 GB per worker
Count-Min Sketch: Fixed 200 KB, approximate (overestimates only)

Hybrid "Sketch + Promote" â­:
  1. CMS for ALL topics (200 KB)
  2. If CMS estimate > threshold â†’ promote to exact HashMap
  3. Only ~10K promoted topics tracked exactly
  4. Top-K from exact counters â†’ accurate ranking
  Memory: 2.2 MB total vs 2 GB â†’ 1000Ã— reduction`;

const flinkVsSpark = `Feature              Flink â­          Spark Streaming     Kafka Streams
â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
  Final_rank = w1 Ã— velocity + w2 Ã— relevance
  
  Example: User follows #Tech and #AI
    #WorldCup trending (velocity=15, relevance=0.1) â†’ final=1.6
    #GPT5Release trending (velocity=5, relevance=0.9) â†’ final=2.3
    â†’ User sees #GPT5Release higher (personalized!)

  Pre-computed: user interest embeddings updated daily via Spark
  Real-time: re-rank top 50 regional trends using user embedding (< 10ms)`;

const categoryClassification = `Categorize trending topics automatically: Sports, Politics, Entertainment, Tech, etc.

Approach:
  1. Named Entity Recognition (NER): "Taylor Swift" â†’ entity type = PERSON
  2. Topic model: LDA / BERTopic on sample tweets mentioning the topic
  3. Knowledge graph lookup: "Taylor Swift" â†’ Wikidata â†’ category = musician
  4. Hashtag taxonomy: #WorldCup â†’ manually curated mapping â†’ Sports
  
  Fallback: If no category detected â†’ "Trending" (uncategorized)
  
  Used for: filtering ("show only Sports trends"), display context`;

const multiLangMerge = `Same event trending in multiple languages:
  "#CopaDelMundo" (Spanish), "#WorldCup" (English), "#ãƒ¯ãƒ¼ãƒ«ãƒ‰ã‚«ãƒƒãƒ—" (Japanese)

Should these merge into ONE trend or stay separate?

Approach: Entity-based merging
  1. NER extracts entities: all three map to entity "FIFA World Cup 2026"
  2. Merge counts across language variants
  3. Display: use the user's language variant but aggregate volume

Without merging: Same event appears 3 times in trending â†’ redundant
With merging: One entry showing "2.3M tweets" (across all languages) â†’ cleaner

Implementation: entity_id as the trend key, not the raw hashtag text
  Flink: group by entity_id (resolved via a pre-built entity dictionary)`;

export const content: ProblemContent = {
  slug: "43-trending-topics",
  title: "Design a Trending Topics System",
  order: 43,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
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
      icon: "â—ˆ",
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
            <h3>Velocity Over Volume â€” The Core Algorithm</h3>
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
            <h3>Get Trending Topics</h3>
            <CodeBlock language="http" code={getTrendsApi} />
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
      icon: "â›¨",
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
            <h4>Stale Trend â€” Topic That Should Have Decayed But Didn't</h4>
            <CodeBlock language="text" code={staleTrend} />
            <h4>Flink Checkpoint Recovery â€” Events Replayed Twice</h4>
            <CodeBlock language="text" code={checkpointReplay} />
            <h4>Trend Suppression â€” Sensitive Content</h4>
            <CodeBlock language="text" code={trendSuppression} />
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
