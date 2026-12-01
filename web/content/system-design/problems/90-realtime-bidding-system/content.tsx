import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Auctions / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10M" },
  { metric: "DSPs per auction", calculation: "Given", value: "5 to 20" },
  { metric: "Bid requests / sec (outbound)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100M" },
  { metric: "Bid response time SLA", calculation: "Given", value: "< 50ms" },
  { metric: "Win notifications / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "5M" },
  { metric: "Impressions / day (peak illustrative)", calculation: "5M wins/sec peak x 3,600 x 8 active hours", value: "~144B" },
  { metric: "Auction log size / day", calculation: "864B auctions x ~1 KB", value: "~864 TB/day" },
];

const ftRows = [
  { technique: "DSP timeout (50ms)", application: "If a DSP does not respond within 50ms, it is excluded from the auction." },
  { technique: "No-bid fallback", application: "Serve a house ad or collapse to an empty slot." },
  { technique: "Kafka RF=3", application: "Auction logs and impression events survive broker failures through replication." },
  { technique: "Redis Cluster", application: "User profiles and budget counters remain available despite node failures." },
  { technique: "Edge redundancy", application: "Deploy multiple edge servers per region with load balancer health checks." },
  { technique: "Budget reconciliation", application: "Daily background reconciliation catches any tracking drift between edge slices and central totals." },
];

const kafkaEventDesign = `Topic: auction-logs
  Partitions: 512 (partition by auction_id)
  Retention: 7 days (~864 TB/day at 10M auctions/sec, tiered to S3 after 24h)
  Producers: Ad Request Handler after auction completes (< 50ms path)
  Payload: bid requests sent, DSP responses, winner, clearing price (second-price or first-price)
  Consumers: billing settlement, fraud detection, ML bid-shading retraining

Topic: impression-events
  Partitions: 256 (partition by user_id)
  Events: ad_served, viewable_impression (MRC standard)
  Consumers: frequency-cap updater (Redis), attribution pipeline

Topic: win-notifications
  Partitions: 128 (partition by dsp_id)
  Consumers: DSP billing adapters, budget decrement workers

Auction path: fan-out to DSPs (50ms timeout) -> collect bids -> return creative to publisher
  Logging to Kafka is asynchronous fire-and-forget, so the auction response never waits on broker acknowledgment.`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "90-realtime-bidding-system",
  quickCard: {
    kind: "hld",
    archetype: "A 50ms hard-deadline ad auction that fans out to 5 to 20 DSPs in parallel, so every hop is budgeted and budget checks stay local to each edge.",
    decisions: [
      { choice: "30ms DSP timeout where no-bid is a valid answer", why: "DSP processing is the largest slice of the 50ms budget, so late bidders are dropped instead of awaited." },
      { choice: "Pre-warmed HTTP/2 connection pools per DSP", why: "A fresh TLS handshake adds about 20ms, which alone would blow the deadline at 100M outbound requests per second." },
      { choice: "Budget slices held in local Redis on each edge", why: "No cross-server call or lock per bid. Flink broadcasts stop signals about 5 seconds behind and ClickHouse reconciles daily." },
      { choice: "Probabilistic throttling for pacing", why: "Bid only when `random()` is under the participation rate, so spend spreads across the day instead of draining by noon." },
      { choice: "Fire-and-forget Kafka logging off the auction path", why: "The response never waits on broker acknowledgment, yet logs still feed billing, fraud and bid-shading retraining." },
    ],
    numbers: [
      { label: "auctions per second", value: "10M" },
      { label: "outbound bid requests per second", value: "100M" },
      { label: "server-side auction p99", value: "< 50ms" },
      { label: "auction log volume per day", value: "~864 TB/day" },
    ],
    failures: [
      { what: "One slow DSP pushes auction p99 past 50ms", fix: "Per-DSP circuit breaker opens for 60 seconds, slow DSPs get a 20ms timeout and are excluded until they recover." },
      { what: "Pacing bug overspends a campaign", fix: "Hard cap in Redis with atomic decrements, pause the campaign at once, then reconcile from the auction logs." },
      { what: "Kafka auction log consumer lag passes one hour", fix: "Scale consumers, add partitions, and sample logs for non-billing analytics so billing catches up first." },
    ],
    followUps: [
      "Why is a central budget check per bid a bottleneck, and how bounded is the overspend with slicing?",
      "Traffic grows 10x and DSP connection setup climbs. What breaks first and what do you change?",
      "Where does frequency capping run so it never stalls the 50ms path?",
    ],
  },
  category: "data-analytics",
  difficulty: "hard",
  companies: ["Google", "TradeDesk", "Meta", "Yahoo"],
  relatedConcepts: ["31-system-design-interview-patterns", "13-redis-patterns-for-interview-systems", "01-back-of-the-envelope-estimation", "03-network-protocols-http-grpc-websocket-dns"],
  seniorDepth: {
    "slug": "90-realtime-bidding-system",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "50ms hard deadline. Fan-out to 5-20 DSPs in parallel. No-bid is valid response.",
      "arch50": "10M auctions/sec, 100M bid requests outbound. OpenRTB protocol. Budget in Redis.",
      "arch75": "First-price auction, frequency capping, budget pacing, 864 TB/day auction logs."
    },
    "preamble": {
      "prompt": "Design a real-time bidding (RTB) ad exchange processing 10M auctions/sec with a 50ms bid deadline, fanning out to 5-20 DSPs per auction and logging 864 TB/day of auction data.",
      "clarifyingQuestions": [
        { "question": "Hard 50ms deadline or best-effort with timeout?", "why": "Page load blocks on ad slot; every ms of latency costs revenue. 50ms is industry standard." },
        { "question": "First-price or second-price auction?", "why": "Industry shifted to first-price (pay your bid); second-price simpler but gameable." },
        { "question": "How do DSPs connect: HTTP OpenRTB or dedicated connections?", "why": "With 100M outbound bid requests per second, connection pooling and pre-warming are critical." },
        { "question": "Budget pacing: spend evenly across the day or allow bursts?", "why": "A $10,000 daily budget at 10M auctions/sec requires per-millisecond spend tracking." }
      ],
      "inScope": [
        "50ms server-side bid deadline (industry standard, while client-side page rendering adds additional time)",
        "Bid request/response protocol (OpenRTB)",
        "Budget pacing",
        "Frequency capping",
        "Auction types (first-price vs second-price)",
        "Capacity estimation with shown math"
      ],
      "outOfScope": [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      "assumptions": [
        "Clarify scale (DAU, QPS, data volume) for realtime bidding system in the first 5 minutes",
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How do you budget the 50ms server-side auction deadline end-to-end?", "answer": "The core invariant is that the ad must render before the user scrolls past the slot. We enforce a hard 50ms server-side timeout, while approximately 50ms of additional client render occurs out of band. Timeline budget: enrich user context within 5ms, execute parallel fan-out to DSPs within 30ms, collect bids and run the auction within 10ms, and return the winning creative within 5ms. DSPs that do not respond within 30ms are marked as no-bid. We maintain pre-warmed HTTP/2 connections to top DSPs and trigger alerts when the auction timeout rate exceeds 5%, because at 10M auctions/sec, even 1ms of added latency directly drops impression fill rate.", "level": "senior" },
      { "question": "How would you design bid request/response protocol (OpenRTB)?", "answer": "The system follows the OpenRTB 2.6 JSON specification over HTTP POST so that any DSP can ingest requests without custom adapters. The bid request bundles the impression slot details, enriched user segments, device identifiers, and geographical signals. The edge server fans out asynchronously to 5 to 20 DSPs in parallel, handling up to 100M outbound bid requests per second. The DSP response includes the bid price, creative URL, and ad markup. Every completed auction is logged to Kafka for billing and fraud auditing (864 TB/day), while pre-filtering inventory by DSP targeting criteria prevents unnecessary outbound fan-out.", "level": "senior" },
      { "question": "How would you design budget pacing?", "answer": "The invariant is that advertiser budgets must distribute smoothly across the full day rather than draining in the first hour. A Redis counter tracks spent_today against daily_budget for each campaign. A dynamic pacing multiplier adjusts bid probability: if the campaign is spending ahead of target, the exchange probabilistically throttles bid submissions; if behind schedule, it permits more bids. The target spend rate equals daily_budget divided by 86,400 seconds. At 10M auctions/sec, budget checks execute in under 1ms from local Redis caches, preventing runaway budget exhaustion.", "level": "senior" },
      { "question": "How would you design frequency capping?", "answer": "To prevent ad fatigue and wasted budget, users must not see the same campaign more than N times in a given day. We store counters under keys formatted as freq:{user_id}:{campaign_id} with a 24-hour TTL in Redis. During the 5ms user enrichment window, the exchange checks this counter before including the campaign in eligible bid requests. A typical threshold caps impressions at 3 per day. Serving 10M auctions/sec requires an in-memory cluster with a 99% hit rate to evaluate caps without stalling the auction.", "level": "staff" },
      { "question": "How would you design auction types (first-price vs second-price)?", "answer": "The auction engine sorts eligible bids in descending order and selects the highest price above the publisher floor. In a first-price auction, which has been the industry standard since 2019, the winner pays their exact submitted bid, requiring DSPs to deploy bid-shading algorithms. In a second-price auction, the winner pays the second-highest bid plus $0.01, incentivizing truthful bidding. Clearing prices are returned to the SSP for settlement at 5M wins/sec, and all winning bid records stream to Kafka for billing.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "DSP connection pool exhaustion. As 100M outbound bid requests per second scale to 1B, establishing fresh HTTP connections adds 20ms of TLS handshake latency, instantly violating the 50ms deadline. The remediation requires persistent HTTP/2 connection pools with 1 connection per DSP per region, active connection pre-warming, and circuit breakers on consistently slow DSPs, with alerts configured on connection setup latency above 5ms.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Direct Deals", "description": "Fixed-price ad slots, no auction. Simple ad server serves pre-configured creatives.", "components": ["Ad server", "Creative CDN", "Basic impression tracking"], "trigger": "Publisher wants programmatic (auction-based) revenue" },
      { "phase": "Phase 2: RTB Exchange", "description": "OpenRTB fan-out to DSPs, 50ms auction, first-price. Budget pacing in Redis. 10M auctions/sec.", "components": ["Auction engine", "DSP connector pool", "Budget pacing (Redis)", "Kafka auction log"], "trigger": "Auction timeout rate > 5% or revenue per impression below direct deals" },
      { "phase": "Phase 3: Programmatic at Scale", "description": "Frequency capping, user segmentation, ML bid floor optimization. 864 TB/day log analytics.", "components": ["Frequency cap service", "User segment enrichment", "ML floor price optimizer", "ClickHouse auction analytics"], "trigger": "Log volume exceeds Kafka retention or DSP complains about invalid traffic" }
    ],
    "operational": {
      "slos": [
        { "metric": "Auction latency p99", "target": "< 50ms end-to-end", "rationale": "At 10M auctions per second, page loads block on ad slot fill." },
        { "metric": "Fill rate", "target": "> 90%", "rationale": "Unfilled ad slots represent lost revenue for publishers." },
        { "metric": "DSP response rate", "target": "> 80% respond within 30ms", "rationale": "With 100M bid requests per second, no-bid is acceptable, but low response rates indicate misconfigured targeting." },
        { "metric": "Auction log durability", "target": "100% logged to Kafka", "rationale": "At 864 TB per day, billing and fraud detection depend on complete audit logs." }
      ],
      "incidents": [
        { "scenario": "Slow DSP degrades auction latency for all", "detection": "Auction p99 exceeds 50ms when one DSP consistently nears the 30ms timeout.", "mitigation": "Apply a circuit breaker per DSP, reduce timeout to 20ms for slow DSPs, and exclude them from fan-out until recovery." },
        { "scenario": "Budget pacing bug causes overspend", "detection": "Campaign spend exceeds daily budget, triggering advertiser complaints.", "mitigation": "Enforce a hard budget cap in Redis with atomic decrements, pause the campaign immediately, and reconcile from auction logs." },
        { "scenario": "Kafka auction log consumer lag", "detection": "Consumer lag exceeds one hour and delays the billing pipeline.", "mitigation": "Scale Kafka consumers, increase partitions, and temporarily sample logs for non-billing analytics." }
      ],
      "costDrivers": ["Kafka auction log storage (864 TB/day)", "DSP connection infrastructure (100M req/sec outbound)", "Redis cluster for budget/frequency (hot path)", "User segment enrichment compute"],
      "multiRegion": "Auction engine per region (latency to DSPs and users). Budget counters in regional Redis with cross-region sync for global campaigns. Auction logs regional Kafka, aggregated globally for billing."
    }
  },
  title: "Design a Real-Time Bidding System (Ad Tech)",
  order: 90,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming the 50ms server-side auction deadline and OpenRTB fan-out scope. Inquire about first-price vs second-price auction mechanics, budget enforcement, and frequency capping requirements.</p>
          <ul>
            <li>Real-time auction within 50ms server-side when a user loads a webpage containing ad slots using OpenRTB fan-out and auction resolution</li>
            <li>Send bid requests to multiple Demand-Side Platforms (DSPs) simultaneously</li>
            <li>Each DSP evaluates the user context and returns a bid price alongside an ad creative</li>
            <li>Select the winning bidder, render the ad creative, and record the impression event</li>
            <li>Support multiple ad formats including display banners, outstream video, native placements, and rich media</li>
            <li>Frequency capping to restrict how many times an individual user sees the same advertisement</li>
            <li>Budget management to halt bidding immediately when an advertiser budget is exhausted</li>
            <li>Win notifications to alert the winning DSP for spend accounting</li>
            <li>Click and conversion tracking with attribution modeling</li>
            <li>Fraud detection to filter bot traffic, invalid clicks, and ad stacking schemes</li>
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
          <p>Interviewers focus primarily on the 50ms p99 auction deadline and sustaining 10M+ auctions/sec throughput. Every millisecond on the critical path is strictly budgeted, so Kafka logging and billing reconciliation must remain decoupled from the synchronous response path.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: Server-side auction path completes in &lt; 50ms p99, while the total page-to-ad-render budget is approximately 100ms including client rendering</li>
            <li><strong>Massive Throughput</strong>: 10M+ auctions per second globally, translating to 100M+ outbound bid requests per second</li>
            <li><strong>High Availability</strong>: 99.99% uptime because any edge downtime directly discards publisher monetization</li>
            <li><strong>Consistency</strong>: Budget enforcement must prevent overspending, targeting within a 2% to 5% contractual tolerance window</li>
            <li><strong>Geographic Distribution</strong>: Edge clusters deployed in every major metropolitan market near DSP data centers</li>
            <li><strong>Auditability</strong>: Complete append-only audit trail for every submitted bid, auction outcome, and impression event</li>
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
          <p>Calculate capacity constraints before sizing edge clusters. Auctions per second and DSP fan-out counts determine the sizing of persistent HTTP/2 connection pools, while the strict 30ms DSP timeout drives no-bid fallback rates.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the interview room, establish the 50ms hard deadline first by budgeting Redis lookup, DSP fan-out, auction resolution, and creative markup delivery before the user scrolls past the ad unit.</p>
          </div>

          <p>
            The architecture divides cleanly into a synchronous low-latency auction path and an asynchronous logging and billing pipeline. When a publisher page triggers an ad slot, the Supply-Side Platform (SSP) edge enriches user context from a local <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis cache cluster</Link>, fans out an OpenRTB bid request to 5 to 20 DSPs in parallel over pre-warmed HTTP/2 connections, executes a first-price auction within a hard 50ms deadline, and returns the winning creative markup.
            Completed auction outcomes stream asynchronously to a <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Kafka event log</Link> for billing and fraud analysis, ensuring the user response path never blocks on storage durability.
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
          <p>This section explores each major component on the auction path, starting with the auction engine mechanics, proceeding to the strict latency budget breakdown, and examining how distributed edge nodes pace advertiser budgets.</p>
          <section>
            <h3>Auction Engine Mechanics</h3>
            <p>First-price auctions are the industry standard since 2019, making bid shading the primary operational challenge for DSP algorithms.</p>
            <p><strong>Second-Price Auction</strong>: Given bids of $3.10, $2.50, and $1.80, the highest bidder at $3.10 wins and pays $2.51 (the second-highest bid plus one cent). This pricing rule encourages bidders to submit their true valuation without fear of overpaying.</p>
            <p><strong>First-Price Auction</strong>: The highest bidder wins and pays their exact bid price ($3.10). DSPs rely on real-time machine learning models to shade their bids down to the minimum price likely to clear the auction, balancing win probability against margin.</p>
          </section>
          <section>
            <h3>Latency Budget Breakdown</h3>
            <p>Examine the millisecond budget line by line. The DSP processing timeout at 30ms represents the largest single slice of time and directly dictates the no-bid fallback rate.</p>
            <CodeBlock language="text" code={`Total server-side budget: 50ms p99 (hard DSP timeout)
  Ad request to SSP edge:       5ms
  User data lookup (Redis):     2ms
  Bid request to DSPs:          5ms (parallel HTTP/2, pre-warmed)
  DSP processing + response:   30ms (timeout: no-bid if exceeded)
  Auction logic + winner pick:  1ms
  Ad markup to publisher:       5ms
  Win notification + Kafka log: async (not on critical path)
  Client ad render:            ~50ms additional (browser)`} />
          </section>
          <section>
            <h3>Budget Enforcement at Scale</h3>
            <p>Enforcing advertiser budgets across 10M auctions per second requires a tiered architecture with local edge slicing and asynchronous global reconciliation, balancing latency against an agreed overspend tolerance.</p>
            <CodeBlock language="text" code={`Tier 1 (hot path, Redis):
  Each edge server receives an allocated "budget slice" from the central campaign pool.
  Check local slice only, avoiding cross-server network coordination.
  When slice is exhausted, request a fresh slice from central store.

Tier 2 (near real-time, Flink):
  Aggregate all win notifications per campaign across Kafka partitions.
  If spend approaches limit, broadcast a "stop bidding" signal to edge caches.
  Processing latency: ~5 seconds behind real-time.

Tier 3 (daily reconciliation):
  ClickHouse aggregation reconciles edge logs against DSP billing reports.

Overspend tolerance: ~2% to 5% (industry standard, contractually agreed)`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>High-throughput event streaming decouples the time-critical auction response loop from offline billing, conversion attribution, and model retraining pipelines.</p>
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
            <h3>OpenRTB Bid Request</h3>
            <p>The SSP edge dispatches this standardized payload in parallel to all eligible DSPs matching the inventory targeting criteria.</p>
            <CodeBlock language="json" code={`POST /bid
{
  "id": "auction-uuid-123",
  "imp": [{
    "id": "1", "banner": {"w": 300, "h": 250}, "bidfloor": 0.50
  }],
  "site": { "domain": "example.com" },
  "user": { "id": "user-cookie-hash", "geo": {"country": "US"} },
  "device": { "ua": "Mozilla/5.0...", "ip": "203.0.113.42" },
  "tmax": 50
}`} />
          </section>
          <section>
            <h3>Bid Response</h3>
            <p>The DSP returns its seat bid, indicating the price offered, creative markup, and win notice tracking URL.</p>
            <CodeBlock language="json" code={`{
  "seatbid": [{ "bid": [{
    "id": "bid-456", "impid": "1", "price": 3.10,
    "adm": "<div>...ad creative HTML...</div>",
    "nurl": "https://dsp.example.com/win?price=\${AUCTION_PRICE}"
  }] }]
}`} />
          </section>
          <section>
            <h3>Internal Operational Endpoints</h3>
            <p>Internal services query campaign budget status, trigger manual or automated campaign pauses, and fetch real-time spend analytics.</p>
            <CodeBlock language="http" code={`GET  /api/campaigns/{id}/budget
POST /api/campaigns/{id}/pause
GET  /api/analytics/spend?campaign={id}&date={date}`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="json" code={commonApiErrors} />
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
            <h3>Redis Key-Value Schema (Hot Path)</h3>
            <p>Hot-path lookups for user profile segments, frequency capping counters, and regional budget slice tracking reside entirely in an in-memory <Link prefetch={false} href="/system-design/problems/27-distributed-cache" className="content-internal-link">Redis cluster</Link> to ensure sub-millisecond access.</p>
            <CodeBlock language="redis" code={`# User profile
HSET user:{cookie_hash} segments "sports,tech" age_range "25-34"
EXPIRE user:{cookie_hash} 2592000

# Frequency cap
INCR freq:{user_id}:{campaign_id}:{date}
EXPIRE freq:{user_id}:{campaign_id}:{date} 86400
# Check: IF counter < max_freq THEN allow bid ELSE suppress

# Budget tracking
HSET budget:{campaign_id} daily_spent 4523.50 daily_limit 5000.00
# Check: IF daily_spent >= daily_limit THEN suppress bid`} />
          </section>
          <section>
            <h3>ClickHouse Analytics Schema</h3>
            <p>ClickHouse ingests auction outcomes from Kafka, supporting column-oriented analytical rollups for spend pacing, fill rate monitoring, and attribution.</p>
            <CodeBlock language="sql" code={`CREATE TABLE auction_logs (
    auction_id UUID,
    timestamp DateTime,
    publisher_id UInt64,
    ad_slot_size String,
    user_id String,
    country LowCardinality(String),
    device_type LowCardinality(String),
    num_bids UInt8,
    winning_dsp LowCardinality(String),
    winning_price Float64,
    second_price Float64,
    floor_price Float64,
    campaign_id UInt64,
    is_click UInt8,
    is_conversion UInt8
) ENGINE = MergeTree()
PARTITION BY toYYYYMMDD(timestamp)
ORDER BY (publisher_id, timestamp);`} />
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
          <ContentTable headers={["Technique", "Application"]} rows={ftRows} />
          <section>
            <h3>DSP Failure Handling</h3>
            <p>If a DSP consistently times out or returns HTTP 5xx responses, an edge circuit breaker opens and stops dispatching bid requests for 60 seconds before sending test probe traffic.</p>
          </section>
          <section>
            <h3>Fraud Detection Pipeline</h3>
            <p>Fraud mitigation operates across three distinct time horizons to safeguard advertiser budgets without violating latency constraints:</p>
            <p><strong>Real-time (&lt; 5ms)</strong>: Synchronous IP blocklists, known bot user-agent signatures, and invalid traffic (IVT) heuristic scores filter fraudulent bid opportunities before fan-out.</p>
            <p><strong>Near real-time (Flink)</strong>: Stream processing detects click-through rate anomalies, sub-100ms click timing patterns indicating automated bots, and rapid geographic jumps.</p>
            <p><strong>Batch (daily)</strong>: Offline analytical pipelines discover distributed click farms and compute publisher traffic quality scores to adjust inventory floor prices.</p>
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
            <h3>How a DSP Bidder Operates (&lt; 50ms)</h3>
            <p>When the DSP bidder receives an OpenRTB request from the exchange, it executes the following sequential evaluation pipeline before returning its bid:</p>
            <CodeBlock language="text" code={`1. Cookie sync: map SSP user ID to DSP internal user profile (2ms)
2. Campaign matching: evaluate which active campaigns target this user and placement (5ms)
3. Bid price prediction: run ML inference models to calculate click probability and optimal bid (10ms)
4. Budget check: verify campaign has sufficient remaining spend allowance (2ms)
5. Frequency check: confirm user has not exceeded the campaign impression threshold (2ms)
6. Select creative: pick the highest-performing creative asset for the user and slot format (2ms)
7. Return bid response: serialize JSON payload and return over persistent connection (1ms)`} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the core 50ms latency breakdown, parallel fan-out mechanics, and budget slicing.</p>
                <ul className="minute-cut-list">
                  <li>50ms hard deadline: allocate strict latency budgets across each hop (8 min)</li>
                  <li>Fan-out to 5 to 20 DSPs in parallel over pre-warmed HTTP/2 connections (9 min)</li>
                  <li>No-bid is a valid response: enforce hard timeouts rather than waiting indefinitely (8 min)</li>
                </ul>
              </li>
              <li>State the hard constraint first: 50ms server-side auction p99, where every millisecond on the critical path must be budgeted across Redis lookup, fan-out, auction resolution, and markup generation.</li>
              <li>Walk through the OpenRTB flow: the SSP receives an ad request, fans out in parallel to eligible DSPs with a 30ms timeout each, collects responses, runs a first-price auction, and returns the ad markup within 50ms on the server.</li>
              <li>Detail the Redis hot path: user segments, frequency caps, and budget checks execute in sub-millisecond latencies with zero database calls during the auction window.</li>
              <li>Explain budget slicing across edge servers: divide daily budgets locally every 30 seconds to avoid coordination races without requiring per-bid network calls.</li>
              <li>Apply circuit breakers on consistently timing-out DSPs by skipping them and reallocating the timeout budget to responsive bidders.</li>
              <li>Contrast second-price against first-price auction mechanics and explain why bid-shading machine learning models are critical under first-price rules.</li>
              <li>Highlight the common pitfall of centralized budget checks per bid at auction time, which introduces network latency and creates a severe coordination bottleneck at millions of auctions per second.</li>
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
          <p>Ad exchanges continuously balance publisher revenue maximization against tight client latency budgets, as detailed in the following trade-offs.</p>
          <section>
            <h3>Second-Price Auction: How the Winner Is Selected</h3>
            <p>Second-price (Vickrey) auctions encourage truthful bidding, whereas modern first-price auctions demand sophisticated bid-shading algorithms from DSPs.</p>
            <CodeBlock language="text" code={`Bid request goes to 5 DSPs. Responses:
  DSP A: $3.20, DSP B: $2.80, DSP C: no-bid, DSP D: $4.10, DSP E: $1.50

Second-price auction:
  Winner: DSP D ($4.10)
  Price paid: MAX(second_highest, floor_price) + $0.01 = MAX($3.20, $1.00) + $0.01 = $3.21

  DSP D bid $4.10 but pays only $3.21
  Result: DSPs are incentivized to bid their true valuation (Vickrey auction)

Industry transition:
  Major exchanges switched to first-price in 2019
  Under first-price, winner pays their exact bid ($4.10), prompting DSPs to employ bid-shading ML models.`} />
          </section>
          <section>
            <h3>Budget Pacing: Preventing Exhaustion Before Noon</h3>
            <p>Without active pacing, high-converting morning traffic consumes the entire campaign allowance, leaving evening inventory unmonetized.</p>
            <CodeBlock language="text" code={`Target hourly spend = daily_budget / 24

Pacing algorithm:
  pacing_factor = target_spend_so_far / actual_spend_so_far
  If pacing_factor > 1.2: underspending -> participate in MORE auctions
  If pacing_factor < 0.8: overspending -> participate in FEWER auctions

Implementation: probabilistic throttling
  participation_rate = min(1.0, pacing_factor)
  For each eligible auction: IF random() < participation_rate THEN bid ELSE pass

Business impact: on a $100M annual spend, a 5% pacing inefficiency wastes $5M in sub-optimal ad placements.`} />
          </section>
          <section>
            <h3>Budget Race Condition: Budget Slicing Across Edge Clusters</h3>
            <p>Centralized locks cannot sustain 10M queries per second. Slicing budgets regionally eliminates cross-edge coordination during auctions.</p>
            <CodeBlock language="text" code={`Problem: Campaign budget = $5,000/day across 10 regional edge servers
  Without coordination: all 10 edges see $5,000 allowance, risking 10x overspend

Budget slicing solution:
  Divide budget across edge servers proportionally every 30 seconds.
  Each edge manages its own slice locally in in-memory Redis.
  No network round-trip for budget checks yields sub-millisecond execution.
  No inter-edge locks eliminates distributed lock contention.

Overspend risk: bounded by the 30-second reconciliation window.
  Mitigation: conservative slicing (allocate 90% of allowance, keep 10% central reserve).
  Observed overspend in production remains below 0.1%.`} />
          </section>
        </div>
      ),
    },
  ],
};

