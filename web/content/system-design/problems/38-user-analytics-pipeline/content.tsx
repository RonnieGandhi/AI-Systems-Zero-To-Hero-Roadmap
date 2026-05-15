import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Events / day", value: "100B" },
  { metric: "Events / sec", value: "~1.2M" },
  { metric: "Avg event size", value: "500 bytes" },
  { metric: "Ingestion throughput", value: "600 MB/s" },
  { metric: "Storage / day (raw)", value: "50 TB" },
  { metric: "Storage / 90 days", value: "4.5 PB" },
  { metric: "Unique users tracked", value: "1B" },
];

const collectPayload = `POST /collect
{
  "site_id": "site-123",
  "client_id": "anon-uuid",      // browser fingerprint / cookie
  "session_id": "sess-uuid",
  "events": [
    {"type": "pageview", "url": "/pricing", "ts": 1710320000, "referrer": "google.com"},
    {"type": "click", "element": "#signup-btn", "ts": 1710320005},
    {"type": "custom", "name": "video_play", "props": {"video_id": "v123"}, "ts": 1710320010}
  ]
}`;

const flinkRealTime = `Flink consumes from Kafka â†’ windowed aggregations:

1. Active Users (1-min tumbling window):
   Count distinct client_ids per site_id per minute
   Write to Redis: SETEX active_users:{site_id} 120 {count}

2. Events per second (10-sec sliding window):
   Count events per site_id â†’ Redis time-series

3. Top Pages (1-min window):
   Count pageviews per URL per site_id â†’ Redis sorted set
   ZADD top_pages:{site_id} {count} {url}`;

const sparkBatch = `Daily/hourly Spark jobs:
1. Read raw events from Kafka â†’ S3 (Parquet, partitioned by date + site_id)
2. Session reconstruction: group events by session_id, compute session duration
3. Funnel analysis: for each funnel definition, count users at each step
4. Pre-aggregate: pageviews by day Ã— country Ã— device â†’ materialized views in ClickHouse
5. Cohort analysis: retention by signup week`;

const clickhouseSchema = `CREATE TABLE events (
    event_date    Date,
    site_id       String,
    session_id    String,
    client_id     String,
    event_type    LowCardinality(String),
    url           String,
    referrer      String,
    country       LowCardinality(String),
    device_type   LowCardinality(String),
    browser       LowCardinality(String),
    custom_props  Map(String, String),
    timestamp     DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY (event_date, site_id)
ORDER BY (site_id, event_date, session_id, timestamp);`;

const collectApi = `POST /collect
Content-Type: application/json
{ "site_id": "...", "events": [...] }
â†’ 204 No Content (fire-and-forget, beacon API compatible)`;

const queryApi = `GET /api/v1/analytics/{site_id}/realtime
â†’ { "active_users": 1523, "events_per_sec": 342, "top_pages": [...] }

GET /api/v1/analytics/{site_id}/report?metric=pageviews&from=2026-03-01&to=2026-03-14&group_by=country
â†’ { "data": [{"country": "US", "pageviews": 1523000}, ...] }`;

const rawEvent = `{ "event_id": "uuid", "site_id": "s123", "session_id": "sess-abc",
  "client_id": "anon-xyz", "event_type": "pageview", "url": "/pricing",
  "referrer": "google.com", "country": "US", "device": "mobile",
  "browser": "Chrome", "timestamp": 1710320000000,
  "custom": {"plan": "pro", "source": "ad_campaign_123"} }`;

const redisRealTime = `active_users:{site_id}        â†’ integer (TTL 120s)
events_per_sec:{site_id}      â†’ time-series (last 60 data points)
top_pages:{site_id}           â†’ sorted set (top 100 URLs)`;

const ftTableRows = [
  { concern: "Event loss", solution: "Kafka RF=3; collector returns 204 only after Kafka ACK" },
  { concern: "Flink failure", solution: "Flink checkpointing to S3 every 60s; resume from checkpoint" },
  { concern: "ClickHouse failure", solution: "Replicated tables (ReplicatedMergeTree); multi-AZ" },
  { concern: "Client offline", solution: "SDK buffers events in localStorage; sends on reconnect" },
  { concern: "Bot traffic", solution: "Filter known bots; rate limit per IP; CAPTCHA for suspicious patterns" },
  { concern: "Data skew", solution: "Partition Kafka by site_id; ClickHouse partitioned by date + site" },
];

const sessionStitching = `Problem: Events arrive from the same user but we need to group them into sessions.
  Session = sequence of events with no gap > 30 minutes.

Challenges:
  - Events arrive out of order (mobile user on spotty connection)
  - User has multiple tabs/devices â†’ separate sessions or one?
  - Events delayed by 10 minutes (device was offline) â†’ same session?

Implementation (Flink session windows):
  Flink session window with 30-minute gap:
    Events for same client_id are grouped until 30-min silence
    Watermark: allow 5-minute late arrivals before closing window
  
  Race condition: Event arrives 6 minutes late (after watermark)
    â†’ Falls into a new session â†’ session count inflated
    
  Mitigation:
    - Accept ~1% session count inflation as a tradeoff
    - Or: Increase watermark to 30 minutes (but delays session metrics by 30 min)
    - Batch correction: Spark job re-stitches sessions hourly using complete data`;

const beaconApi = `Client SDK uses navigator.sendBeacon() for page unload events:
  window.addEventListener('beforeunload', () => {
    navigator.sendBeacon('/collect', JSON.stringify(events));
  });

Problems:
  1. Beacon has no response â†’ client doesn't know if it was received
  2. Ad blockers may block the /collect endpoint
  3. Browser may drop the beacon if it's too large (64 KB limit)
  4. Beacon is POST-only, fire-and-forget â†’ at-most-once delivery
  
Mitigations:
  1. Batch events regularly (every 5s) via XHR, not just on unload
  2. Use pixel tracking (GET /pixel.gif?events=...) as fallback for ad blockers
  3. Keep beacon payload small (< 10 KB, just the events since last batch)
  4. Accept ~2-5% event loss (industry standard for web analytics)
  5. Client-side localStorage queue: buffer events â†’ send on next page load if beacon failed`;

const hyperloglog = `"1,523 users currently on your site" â€” how to count accurately?

Problem: User has 3 browser tabs open â†’ 3 client_ids? 1 active user?
  If using random client_id per tab â†’ 3Ã— overcounting
  If using cookie-based client_id â†’ correct (1 user)
  If user clears cookies â†’ new client_id â†’ counted as new user
  
Redis HyperLogLog for approximate unique counting:
  PFADD active_users:{site_id}:{minute} {client_id}
  PFCOUNT active_users:{site_id}:{minute} â†’ ~1523 (0.81% error)
  
  Memory: 12 KB per HyperLogLog (regardless of cardinality!)
  50K sites Ã— 12 KB = 600 MB total for all sites â†’ trivial
  
  Trade-off: 0.81% error on unique count
    For 1,523 actual users â†’ reported as 1,511-1,535
    â†’ Perfectly acceptable for analytics dashboards`;

const lateArriving = `Dashboard shows: "Page views in the last hour"
  Query: SELECT COUNT(*) FROM events WHERE timestamp > now() - 1h

But events from 45 minutes ago are still arriving (mobile user was offline)
  â†’ The "last hour" count keeps changing as late events arrive
  
  Two approaches:
    1. Processing time: Count when event ARRIVES at server
       âœ“ Stable (count doesn't change retroactively)
       âœ— Inaccurate (event from 45 min ago counted as "now")
    
    2. Event time â­: Count by the timestamp in the event
       âœ“ Accurate (event is counted in the correct time window)
       âœ— Count for "last hour" keeps changing for ~5 minutes
       
  Industry standard: Event time with a 5-minute "settling window"
    "Numbers for the current hour are approximate. Final numbers available after 5 minutes."`;

const dbComparison = `Feature         ClickHouse â­      Druid           BigQuery        TimescaleDB
â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
Query speed     Sub-second on      Sub-second      Seconds         Seconds on
                billions           (pre-agg)       (serverless)    millions
Ingestion       1M+ rows/sec       1M+ rows/sec    Streaming       100K rows/sec
                                                  insert
Cost            Low                Moderate        High            Low
                (self-hosted)                      (pay-per-query)
Real-time       Near real-time     Real-time       Minutes delay   Real-time
SQL support     Full SQL           Limited         Full SQL        Full SQL
Operations      Moderate           Complex         Zero (managed)  Easy

Choose ClickHouse for self-hosted, high-volume analytics with full SQL.
Choose BigQuery for managed, pay-per-query with no ops.
Choose Druid for true real-time with sub-second queries on streaming data.`;

const funnelAnalysis = `Funnel: Landing Page â†’ Sign Up â†’ Add Payment â†’ First Purchase

Raw events for user "client-xyz":
  T=0:   pageview /landing
  T=30:  pageview /signup  
  T=60:  custom event "signup_complete"
  T=120: pageview /add-payment
  T=180: custom event "payment_added"
  T=300: custom event "purchase_complete"

This user completed the entire funnel âœ“.

Implementation (Spark batch job):

  Step 1: Group events by client_id, sort by timestamp
  Step 2: For each user, check if funnel steps occurred IN ORDER:
    - Did they visit /landing? YES
    - After that, did they trigger signup_complete? YES
    - After that, payment_added? YES
    - After that, purchase_complete? YES
  Step 3: Count users at each step
  
  Result:
    Step 1 (Landing):   100,000 users (100%)
    Step 2 (Sign Up):    25,000 users (25%)
    Step 3 (Payment):    10,000 users (10%)
    Step 4 (Purchase):    5,000 users (5%)
    
  Drop-off insights:
    75% drop off at signup â†’ simplify signup form
    60% drop off at payment â†’ add more payment options

  ClickHouse implementation:
    SELECT 
      countIf(step >= 1) AS landing,
      countIf(step >= 2) AS signup,
      countIf(step >= 3) AS payment,
      countIf(step >= 4) AS purchase
    FROM (
      SELECT client_id, 
        windowFunnel(86400)(timestamp, 
          url = '/landing',
          event = 'signup_complete',
          event = 'payment_added',
          event = 'purchase_complete'
        ) AS step
      FROM events
      WHERE timestamp > now() - INTERVAL 7 DAY
      GROUP BY client_id
    );
    
  windowFunnel() is a ClickHouse-native function for this exact use case.`;

const privacy = `GDPR / CCPA requirements:
  1. Consent: Must get explicit consent before tracking (EU users)
  2. Right to deletion: User requests deletion â†’ purge ALL their events
  3. Data minimization: Don't collect more than necessary
  4. PII scrubbing: IP addresses, emails must be anonymized or not stored

Cookie-less tracking (post-iOS 14, post-3rd-party-cookie deprecation):
  
  Old way: Set a 3rd-party cookie â†’ tracks user across sites â†’ privacy violation
  
  New approaches:
    1. First-party cookie: Set cookie on YOUR domain â†’ tracks user within your site only
       âœ“ Still works, privacy-respecting
       âœ— Lost when user clears cookies or switches browsers
    
    2. Fingerprinting: Combine browser properties (screen size, timezone, 
       fonts, WebGL renderer) â†’ pseudo-unique identifier
       âœ— Ethically questionable, browsers are blocking this
    
    3. Server-side tracking â­: 
       Collect events server-side (not in browser)
       User logs in â†’ server tracks events with user_id
       No cookies needed, no ad blockers, full control
       âœ— Only works for logged-in users
    
    4. Aggregate-only analytics (Plausible/Fathom approach):
       No user-level tracking at all
       Count page views, not users
       âœ“ No consent needed (no personal data collected)
       âœ— No funnels, no retention analysis, no user journeys

Deletion pipeline (Right to Erasure):
  User requests deletion â†’ publish to Kafka topic "deletion-requests"
  â†’ Batch job: DELETE FROM events WHERE client_id = ?
  â†’ Delete from ClickHouse, S3 Parquet files, Redis caches
  â†’ Challenge: Deleting from immutable Parquet files = rewrite entire partition
  â†’ Solution: Mark as deleted (soft delete), physical deletion in weekly compaction job`;

export const content: ProblemContent = {
  slug: "38-user-analytics-pipeline",
  title: "Design a User Analytics Pipeline (like Google Analytics)",
  order: 38,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Event tracking</strong>: Capture page views, clicks, scrolls, custom events from web/mobile</li>
          <li><strong>Real-time dashboard</strong>: Show active users, events/sec, top pages in real-time</li>
          <li><strong>Historical analytics</strong>: Queries like "page views last 7 days, grouped by country"</li>
          <li><strong>Funnels</strong>: Track conversion funnels (e.g., landing â†’ signup â†’ purchase)</li>
          <li><strong>Cohort analysis</strong>: Retention by signup week, behavior by user segment</li>
          <li><strong>Custom dimensions</strong>: Track arbitrary key-value metadata per event</li>
          <li><strong>Session tracking</strong>: Group events into sessions (30-min inactivity timeout)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>High Throughput</strong>: 1M+ events/sec from millions of websites/apps</li>
          <li><strong>Low Latency Ingestion</strong>: Events ingested in &lt; 5 seconds</li>
          <li><strong>Query Performance</strong>: Dashboard queries in &lt; 2 seconds</li>
          <li><strong>Scalability</strong>: Handle 100B+ events/day</li>
          <li><strong>Data Retention</strong>: Raw events for 90 days, aggregated data for 2 years</li>
          <li><strong>Fault Tolerant</strong>: No event loss; at-least-once delivery</li>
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
            <h3>Event Collector (Edge Ingestion)</h3>
            <p><strong>Client SDK</strong> sends batched events:</p>
            <CodeBlock language="json" code={collectPayload} />
            <p><strong>Collector enrichment</strong>:</p>
            <ul>
              <li>GeoIP lookup (MaxMind DB â€” in-memory): IP â†’ country, city, region</li>
              <li>User-Agent parsing: browser, OS, device type</li>
              <li>Session stitching: group events with same session_id</li>
              <li>Bot filtering: reject known bot user agents</li>
            </ul>
            <p><strong>Scaling</strong>: Collectors are stateless â†’ auto-scale horizontally behind a global LB. Deploy at edge (multi-region) for low latency ingestion.</p>
          </section>

          <section>
            <h3>Real-Time Pipeline (Apache Flink)</h3>
            <CodeBlock language="text" code={flinkRealTime} />
          </section>

          <section>
            <h3>Batch Pipeline (Apache Spark)</h3>
            <CodeBlock language="text" code={sparkBatch} />
          </section>

          <section>
            <h3>ClickHouse â€” OLAP Query Engine</h3>
            <p><strong>Why ClickHouse</strong>: Columnar storage, vectorized execution, 10-100Ã— faster than PostgreSQL for analytical queries. Handles billions of rows with sub-second query times.</p>
            <CodeBlock language="sql" code={clickhouseSchema} />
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
            <h3>Collect Events</h3>
            <CodeBlock language="http" code={collectApi} />
          </section>
          <section>
            <h3>Query Dashboard</h3>
            <CodeBlock language="http" code={queryApi} />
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
            <h3>Raw Event (Kafka â†’ S3 Parquet)</h3>
            <CodeBlock language="json" code={rawEvent} />
          </section>
          <section>
            <h3>Redis (Real-Time)</h3>
            <CodeBlock language="text" code={redisRealTime} />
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
            <h3>Race Conditions and Scale Challenges</h3>
            <h4>1. Session Stitching â€” When Does a Session End?</h4>
            <CodeBlock language="text" code={sessionStitching} />
            <h4>2. Beacon API â€” Fire-and-Forget Reliability</h4>
            <CodeBlock language="text" code={beaconApi} />
            <h4>3. Active Users Double-Counting</h4>
            <CodeBlock language="text" code={hyperloglog} />
            <h4>4. Late-Arriving Events â€” Time Window Accuracy</h4>
            <CodeBlock language="text" code={lateArriving} />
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
            <h3>ClickHouse vs Druid vs BigQuery vs TimescaleDB</h3>
            <CodeBlock language="text" code={dbComparison} />
          </section>

          <section>
            <h3>Funnel Analysis â€” Implementation Deep Dive</h3>
            <CodeBlock language="text" code={funnelAnalysis} />
          </section>

          <section>
            <h3>Privacy, GDPR, and Cookie-Less Tracking</h3>
            <CodeBlock language="text" code={privacy} />
          </section>
        </div>
      ),
    },
  ],
};
