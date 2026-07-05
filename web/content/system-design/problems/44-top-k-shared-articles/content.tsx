import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Share events / day", calculation: "Given", value: "1B" },
  { metric: "Share events / sec", calculation: "1B ÷ 86400", value: "~12K (peak 100K)" },
  { metric: "Unique articles shared / day", calculation: "Given", value: "10M" },
  { metric: "Top-K returned", calculation: "K", value: "100 typically" },
  { metric: "Share event size", calculation: "Given (assumption documented in value)", value: "100 bytes" },
  { metric: "Time windows", calculation: "Given (assumption documented in value)", value: "1h, 24h, 7d, 30d" },
];

const topKApi = `GET /api/v1/top-articles?window=24h&region=US&category=tech&limit=50
→ 200 OK
{
  "articles": [
    {"article_id": "art-123", "url": "https://...", "title": "...", 
     "share_count": 152340, "rank": 1}
  ],
  "window": "24h",
  "computed_at": "2026-03-14T10:05:00Z"
}`;

const clickhouseSchema = `CREATE TABLE share_events (
    article_id   String,
    user_id      String,
    platform     LowCardinality(String),
    region       LowCardinality(String),
    category     LowCardinality(String),
    shared_at    DateTime
) ENGINE = MergeTree()
PARTITION BY toYYYYMMDD(shared_at)
ORDER BY (region, category, shared_at);

CREATE MATERIALIZED VIEW share_counts_hourly
ENGINE = SummingMergeTree()
ORDER BY (article_id, region, category, hour)
AS SELECT
    article_id, region, category,
    toStartOfHour(shared_at) AS hour,
    count() AS share_count
FROM share_events
GROUP BY article_id, region, category, hour;`;



const kafkaEventDesign = `Topic: share-events
  Partitions: 64
  Partition key: article_id (keeps all shares for one article ordered)
  Retention: 7 days
  Replication factor: 3, min.insync.replicas: 2

Producer: Share API after validation
  Event: { event_id, article_id, user_id, platform, region, category, timestamp }

Consumer groups (Flink):
  1. window-counter — sliding windows: count_1h, count_24h, count_7d per (article, region)
  2. topk-aggregator — Space-Saving algorithm, top 1000 per window → Redis every 60s
  3. persistence-writer — batch INSERT to ClickHouse every 10s for ad-hoc queries

Read path: GET /top-k → ZREVRANGE topk:24h:{region} 0 99 WITHSCORES
DLQ: share-events-dlq; alert when consumer lag > 60s`;

const commonApiErrors = buildApiErrors(["search"], []);
export const content: ProblemContent = {
  slug: "44-top-k-shared-articles",
  category: "data-analytics",
  difficulty: "medium",
  companies: ["Twitter","Meta","LinkedIn","Reddit"],
  apiErrorDomains: ["search"],
  relatedConcepts: ["13-redis-patterns-for-interview-systems","20-stream-processing-basics","26-bloom-filter","12-caching-patterns-and-invalidation"],
  seniorDepth: {
  "slug": "44-top-k-shared-articles",
  "targetLevel": "senior",
  "preamble": {
    "prompt": "Design a system that tracks article shares and returns the top-K most shared articles per time window (1h, 24h, 7d), category, and region. Handle 1B share events/day with rankings updating within 1–5 minutes.",
    "clarifyingQuestions": [
      {
        "question": "Is exact share count required, or is approximate within 5% OK?",
        "why": "Unlocks Space-Saving and Lossy Counting instead of per-article counters for billions of URLs."
      },
      {
        "question": "How do we canonicalize URLs — treat http vs https, query params as same article?",
        "why": "Without normalization, one viral article splits across multiple counter keys."
      },
      {
        "question": "Do we need trending (velocity) or just raw share count?",
        "why": "Velocity needs sliding windows and z-score; raw count favors evergreen articles."
      },
      {
        "question": "What's the read QPS on top-K endpoints vs share write rate?",
        "why": "1B shares/day (~100K peak/sec) is write-heavy; top-K reads must be pre-computed, not sorted on demand."
      }
    ],
    "inScope": [
      "Lossy counting",
      "Time-window leaderboards",
      "Map-reduce aggregation",
      "Approximation algorithms",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Detailed frontend/UI pixel implementation",
      "Org structure, staffing, and hiring plan"
    ],
    "assumptions": [
      "1B share events/day (~12K avg, 100K peak), 10M unique articles shared daily",
      "Top-100 per window/category/region; approximate ranking within 5% is acceptable",
      "Rankings update within 1–5 minutes of new shares"
    ]
  },
  "probes": [
    {
      "question": "Why track only top-K candidates with Space-Saving instead of counting every URL?",
      "answer": "Space-Saving algorithm tracks top candidates in fixed memory. On share: if URL in tracked set, increment; elif set not full, add with count 1; else replace minimum-count entry (losing its count). Error bounded: true top-K items rarely evicted. At 10M unique articles/day, tracking 10K candidates uses ~1 MB vs 10M Redis keys. Pair with periodic exact recount for top-100 via ClickHouse.",
      "level": "senior"
    },
    {
      "question": "How do you maintain separate leaderboards for 1h, 24h, and 7d windows?",
      "answer": "Separate counter per window: share_count:{article_id}:{1h|24h|7d}. Flink tumbling windows aggregate Kafka share events. Redis ZSET per (region, category, window) — ZINCRBY on flush. Tie-break: composite score = share_count + (1 - timestamp/max) so earlier shares rank higher on ties. TTL keys expire with window. Read: ZREVRANGE top-100 in < 5ms.",
      "level": "senior"
    },
    {
      "question": "How does Flink map-reduce share events at 100K/sec peak?",
      "answer": "Map: Kafka partitions keyed by article_id hash; local counters per partition. Reduce: merge partition counters every 60s into global top-K heap per (region, category, window). ClickHouse materialized view (share_counts_hourly) provides exact counts for reconciliation. At 100K shares/sec peak, map parallelism = partition count; reduce is O(partitions × candidates).",
      "level": "senior"
    },
    {
      "question": "When is Count-Min Sketch + heap refinement better than Space-Saving alone?",
      "answer": "Count-Min Sketch for share frequency + min-heap refinement for top-100. CMS gives upper-bound estimate in O(1); heap keeps exact top candidates. Filter: only track articles with >10 shares in any pane (ignores long tail). Error at K boundary: article at rank 99 might show as 100 — acceptable per 5% SLA. Hourly ClickHouse batch corrects.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Single Redis key for a viral article — 1M shares in 10 minutes all INCR the same key. One Redis node melts. Fix: buffer counts in API server memory for 1 second, flush batch INCR; or shard counter across 8 sub-keys and SUM on read. Monitor per-key QPS; auto-promote when share velocity exceeds 10K/min on one article.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. Version share event schema in Kafka (add region field as optional). Consumers handle both formats. ClickHouse ADD COLUMN nullable, backfill from raw events. API v1/v2 parallel with feature flag. Rollback: flip flag within 5 minutes.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MVP (Redis counters + cron)",
      "description": "Share API writes to Redis INCR per article. Cron sorts top-100 every 5 minutes. Works until viral article creates hot key.",
      "components": [
        "Share API",
        "Redis per-article counters",
        "Cron top-K sort job"
      ],
      "trigger": "Viral article hits 1M shares in 10 min; single Redis key saturates"
    },
    {
      "phase": "Phase 2 — Stream pipeline (Kafka + Flink)",
      "description": "Async share ingest via Kafka. Flink tumbling windows with Space-Saving for candidate tracking. Redis ZSET boards flushed every 60s. ClickHouse for exact historical counts.",
      "components": [
        "Kafka (share-events)",
        "Flink (windowed aggregation)",
        "Redis ZSET leaderboards",
        "ClickHouse (share_events + MV)"
      ],
      "trigger": "Need 1–5 minute freshness across region × category × 4 windows"
    },
    {
      "phase": "Phase 3 — Global scale (100K shares/sec)",
      "description": "Hot-key sharding for viral articles, CMS + heap refinement, trending velocity detection. Multi-region read replicas for leaderboard API.",
      "components": [
        "Sharded Redis counters",
        "Count-Min Sketch + heap",
        "Velocity-based trending",
        "Regional leaderboard replicas"
      ],
      "trigger": "Breaking news event exceeds 100K shares/sec; approximate board good enough for UI"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Share ingest ACK p99",
        "target": "< 100ms",
        "rationale": "Validate → Kafka publish → return 201; no synchronous aggregation"
      },
      {
        "metric": "Top-K query p99 latency",
        "target": "< 50ms",
        "rationale": "Pre-computed Redis ZREVRANGE; matches NFR"
      },
      {
        "metric": "Ranking freshness",
        "target": "1–5 minutes",
        "rationale": "Flink flush interval + Redis board update"
      },
      {
        "metric": "Share ingest throughput",
        "target": "100K events/sec peak",
        "rationale": "1B/day with ~8× peak factor; Kafka partition count sized for this"
      }
    ],
    "incidents": [
      {
        "scenario": "Viral article hot-key on Redis counter",
        "detection": "Per-key INCR QPS > 50K on single article_id; Redis node CPU spike",
        "mitigation": "Enable in-process 1s batch buffer; shard counter into 8 sub-keys"
      },
      {
        "scenario": "Flink lag causes stale leaderboard",
        "detection": "Board last_updated timestamp > 5 min old; consumer lag alert",
        "mitigation": "Scale Flink workers; serve cached board with X-Stale-Ranking header"
      },
      {
        "scenario": "URL canonicalization bug splits counts",
        "detection": "Same headline appears twice in top-100 with different article_ids",
        "mitigation": "Fix normalizer; merge counts in ClickHouse batch; redeploy canonicalization layer"
      }
    ],
    "costDrivers": [
      "Kafka: 1B events/day × 100B = 100 GB/day retention",
      "ClickHouse storage for exact share history and materialized views",
      "Flink compute scales with 100K peak events/sec",
      "Redis memory modest (~MB per leaderboard board)"
    ],
    "multiRegion": "Ingest in regional Kafka clusters; merge global board in primary region every 60s. Regional top-K served from local Redis replica; global board has higher staleness tolerance."
  }
} as any,
  title: "Design Top K Most Shared Articles",
  order: 44,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Similar to #14 top-K rankings but for article shares. Confirm time windows, categories, and whether approximate top-K is acceptable.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: cross-reference #14 if you know it — same min-heap pattern, different event type.</p>
          </div>
          <ul>
          <li><strong>Track shares</strong>: Record every time an article/URL is shared</li>
          <li><strong>Top-K ranking</strong>: Return the K most shared articles in a given time window (1h, 24h, 7d, all-time)</li>
          <li><strong>Real-time</strong>: Rankings update within 1-5 minutes of new shares</li>
          <li><strong>Category filtering</strong>: Top K per category (tech, sports, politics)</li>
          <li><strong>Regional</strong>: Top K per country/region</li>
          <li><strong>Trending detection</strong>: Highlight articles with fastest share velocity</li>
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
          <p>Sub-50ms reads on pre-computed boards and freshness within minutes. Write-heavy share events need stream aggregation.</p>
          <ul>
          <li><strong>High Throughput</strong>: 100K+ share events/sec</li>
          <li><strong>Low Latency</strong>: Top-K query responds in &lt; 50 ms</li>
          <li><strong>Approximate OK</strong>: Exact ranking not required; approximate within 5% is acceptable</li>
          <li><strong>Scalability</strong>: Handle billions of articles, millions of shares/day</li>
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
          <p>Share events per day and number of independent boards drive Flink partition and Redis memory sizing. At billions of shares, exact per-URL counters won&apos;t fit in memory — justify Space-Saving or Count-Min Sketch before the interviewer asks.</p>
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
          <p>
            We ingest share events, aggregate top-K per category/window in stream processing, and serve boards from Redis sorted sets.
            Flink consumers maintain approximate per-article counts via Space-Saving and flush ranked boards into
            Redis sorted sets every 60 seconds; the Top-K API reads pre-computed ZREVRANGE results in under 5ms.
            ClickHouse sits off the hot path for exact historical reconciliation and ad-hoc analytics when the
            approximate board needs correction after a viral spike or URL-normalization fix.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: normalize URLs before counting — strip UTM params or the same article splits across ten keys.</p>
          </div>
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
          <p>Walk from share click to updated leaderboard. Min-heap per partition is the standard interview pattern.</p>
          <p>
            The core tension is write volume versus read latency: 100K share events/sec cannot trigger a global
            sort, yet the leaderboard API must return top-100 in under 50ms. The sections below walk through
            pane-based windowing, approximate counting, hot-key mitigation, and the Kafka pipeline that connects
            ingest to pre-computed Redis boards.
          </p>
          <section>
            <h3>Multi-Window Counting with Panes</h3>
            <p>
              Fixed tumbling windows create cliff effects at boundaries; pane-based counting divides time into
              5-minute buckets so 1h, 24h, and 7d counts are sums of recent panes. Only articles with meaningful
              velocity enter the candidate set — the long tail of one-off shares never allocates memory.
            </p>
            <CodeBlock language="text" code={`Pane-based approach ⭐:
  Divide time into 5-minute "panes"
  Each pane stores: count per article in that 5-min period
  
  1-hour count = sum of last 12 panes
  24-hour count = sum of last 288 panes
  7-day count = sum of last 2016 panes
  
  Optimization: Only track articles with > 10 shares in any pane
    → ~100K active articles × 2016 panes = 800 MB → manageable`} />
          </section>
          <section>
            <h3>Approximate Top-K: Space-Saving Algorithm</h3>
            <p>
              Tracking exact counts for 10M unique articles/day is O(N) memory; Space-Saving maintains a fixed
              candidate set of ~1,000 entries with bounded error at the rank boundary. Pair with hourly ClickHouse
              batch recounts for the published top-100 when the 5% approximation SLA matters for editorial display.
            </p>
            <CodeBlock language="text" code={`Maintain a fixed-size map of K=1000 entries: {article_id → count}

On each share event:
  If article already in map → increment count
  If article not in map AND map has < K entries → add with count=1
  If article not in map AND map is full:
    Find entry with MINIMUM count (= min_count)
    Replace it: article_id = new_article, count = min_count + 1

Guarantee: The true top-K is always contained in the result
Memory: O(K) = O(1000) regardless of how many articles exist`} />
          </section>
          <section>
            <h3>Viral Article: Single Key Hot Spot</h3>
            <p>
              A breaking-news URL can concentrate millions of increments on one partition key within minutes —
              the first thing that breaks at 10× traffic. Buffer at the API layer or shard counters across
              sub-keys so Flink and Redis never see unbounded single-key QPS.
            </p>
            <CodeBlock language="text" code={`One article goes viral → 1M shares in 10 minutes → all INCR operations 
hit ONE Flink key/partition → backpressure

Solutions:
  a. Pre-aggregate at service layer:
     Each API server buffers share counts in-memory for 1 second
     Flush batch count to Kafka: {article_id: "art-123", count: 342}
     
  b. Use sub-keys → partition by hash(article_id + random(0..7))
     Flink: aggregate across sub-keys in a second stage`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>
              Kafka decouples share ingest from three downstream consumers: window counters, top-K aggregators,
              and ClickHouse persistence. Partitioning by <code>article_id</code> keeps per-article ordering
              intact so Flink state stays consistent across consumer restarts.
            </p>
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
          <p>Show get-top-K and optional per-article rank endpoints.</p>
          <section>
            <CodeBlock language="http" code={topKApi} />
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
            <CodeBlock language="text" code={`Key:    topk:{window}:{region}:{category}
Type:   Sorted Set
Score:  share_count
Member: article_id
Ops:    ZREVRANGE for top-K, ZADD for updates

Key:    article_meta:{article_id}
Type:   Hash
Fields: url, title, image_url, publisher, category`} />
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
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Flink failure", solution: "Checkpoint to S3 every 60s; resume from checkpoint" },
            { concern: "Redis loss", solution: "Flink recomputes full top-K within 60 seconds from pane state" },
            { concern: "Late events", solution: "Flink watermark allows 5-min late arrivals" },
            { concern: "Article metadata missing", solution: "Async enrichment; display URL if title unavailable" },
            { concern: "Spam shares", solution: "Rate limit per user (max 100 shares/hour); bot detection" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>URL Deduplication for Articles</h3>
            <CodeBlock language="text" code={`URL normalization pipeline:
  1. Expand shortened URLs (follow redirects)
  2. Strip tracking params (utm_source, utm_medium, fbclid)
  3. Normalize: lowercase, remove trailing slash, remove www prefix
  4. Compute canonical_url_hash = SHA256(normalized_url)
  5. Use canonical_url_hash as the article_id for counting`} />
          </section>
          <section>
            <h3>Click-Bait and Spam Filtering</h3>
            <CodeBlock language="text" code={`Detection signals:
  1. Share source diversity: if >80% of shares from <50 unique users → spam
  2. Article domain reputation: known spam domains get score penalty
  3. Share velocity anomaly: organic articles grow gradually; spam jumps 0→100K
  4. User account age: if >50% of sharers have accounts <7 days old → bot

Action: Apply penalty multiplier (0.1×) or suppress entirely`} />
          </section>
          <section>
            <h3>Virality Detection</h3>
            <CodeBlock language="text" code={`Track share velocity per article (shares per minute, sliding window)
  Stage 1: "Emerging" — velocity > 50 shares/min
  Stage 2: "Viral"    — velocity > 500 shares/min
  Stage 3: "Mega-viral" — velocity > 5000 shares/min

On stage transition → publish Kafka event for:
  Editorial dashboard, push notification, CDN pre-warming`} />
          </section>

          <section>
            <h3>Related problems</h3>
            <p>
              <strong>#43 Trending Topics</strong> optimizes for <em>velocity</em> (z-score spikes on hashtags).
              This article ranks by <em>raw share count</em> over fixed windows — complementary, not interchangeable.
              Cross-link when an interviewer asks about trending vs most-shared leaderboards.
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Normalize URLs before counting: strip tracking params,… (5 min)</li>
                <li>a sliding time window (last 24h) with decay, not… (6 min)</li>
                <li>Apply Space-Saving or Count-Min Sketch for approximate… (5 min)</li>
                <li>Run spam detection on share velocity anomalies:… (5 min)</li>
                <li>Penalize articles where &gt;80% of shares come from… (4 min)</li>
              </ul>
            </li>
              <li>Normalize URLs before counting: strip tracking params, expand short links, lowercase — otherwise the same article splits across multiple IDs.</li>
              <li>Use a sliding time window (last 24h) with decay, not lifetime totals — stale evergreen articles must not dominate the leaderboard.</li>
              <li>Apply Space-Saving or Count-Min Sketch for approximate per-article counts — O(1) per share event instead of O(N log N) global sort.</li>
              <li>Run spam detection on share velocity anomalies: organic growth is gradual, bot campaigns jump from 0 to 100K shares in minutes.</li>
              <li>Penalize articles where &gt;80% of shares come from &lt;50 unique accounts or from accounts younger than 7 days.</li>
              <li>Publish virality stage transitions (Emerging → Viral → Mega-viral) via Kafka to trigger CDN pre-warming and editorial alerts.</li>
              <li>Quantify: 100K shares/sec × 200 bytes ≈ 20 MB/s ingest — partition Kafka by canonical URL hash for ordered per-article counting.</li>
              <li>Common pitfall: running an exact global sort on every share event — memory and CPU explode as the article catalog grows past 10M entries.</li>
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
          <p>Exact heap vs Count-Min Sketch, batch reconciliation, and multi-dimensional boards.</p>
          <section>
            <h3>Exact vs Approximate Top-K</h3>
            <ContentTable
              headers={["Approach", "Memory", "Accuracy", "Speed"]}
              rows={[
                { approach: "Exact (Full Count)", memory: "O(N) = 10M+ entries", accuracy: "Perfect", speed: "Expensive sort" },
                { approach: "Space-Saving ⭐", memory: "O(K) = 1000 entries", accuracy: "Approximate", speed: "O(1) per event" },
                { approach: "Hybrid (Count-Min + HashMap + Sort)", memory: "O(10K)", accuracy: "Exact top-100", speed: "Fast" },
              ]}
            />
          </section>
          <section>
            <h3>MapReduce vs Stream Processing</h3>
            <CodeBlock language="text" code={`Batch (Spark): scan all events → aggregate → rank. Latency: hours. Exact.
Stream (Flink) ⭐: continuous processing. Latency: seconds. Near real-time.

Best: Flink for real-time + hourly Spark job to reconcile exact counts`} />
          </section>
          <section>
            <h3>Fixed Tumbling Window vs Exponential Decay</h3>
            <CodeBlock language="text" code={`Fixed tumbling window: cliff effect — article drops off suddenly at T+1h
Exponential decay: score = shares × e^(-λ × age), no hard cliff

Recommended hybrid:
  Real-time: Redis INCR in 1-minute buckets for last 24 hours
  Batch: Spark/Flink hourly computes decay-weighted score
  Serve: Redis sorted set ZREVRANGE for top-K query`} />
          </section>
        </div>
      ),
    },
  ],
};
