import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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



const kafkaEventDesign = `Topic: top_k_shared_articles-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "top_k_shared_articles-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: top_k_shared_articles-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design Top K Most Shared Articles: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("44-top-k-shared-articles");
export const content: ProblemContent = {
  slug: "44-top-k-shared-articles",
  title: "Design Top K Most Shared Articles",
  order: 44,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Track shares</strong>: Record every time an article/URL is shared</li>
          <li><strong>Top-K ranking</strong>: Return the K most shared articles in a given time window (1h, 24h, 7d, all-time)</li>
          <li><strong>Real-time</strong>: Rankings update within 1-5 minutes of new shares</li>
          <li><strong>Category filtering</strong>: Top K per category (tech, sports, politics)</li>
          <li><strong>Regional</strong>: Top K per country/region</li>
          <li><strong>Trending detection</strong>: Highlight articles with fastest share velocity</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: 100K+ share events/sec</li>
          <li><strong>Low Latency</strong>: Top-K query responds in &lt; 50 ms</li>
          <li><strong>Approximate OK</strong>: Exact ranking not required; approximate within 5% is acceptable</li>
          <li><strong>Scalability</strong>: Handle billions of articles, millions of shares/day</li>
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
            <h3>Multi-Window Counting with Panes</h3>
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
            <h3>Interview Walkthrough</h3>
            <ul>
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
