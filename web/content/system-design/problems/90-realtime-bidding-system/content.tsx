import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Auctions / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10M" },
  { metric: "DSPs per auction", calculation: "Given", value: "5–20" },
  { metric: "Bid requests / sec (outbound)", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100M" },
  { metric: "Bid response time SLA", calculation: "Given", value: "< 50ms" },
  { metric: "Win notifications / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "5M" },
  { metric: "Impressions / day (peak illustrative)", calculation: "5M wins/sec peak × 3,600 × 8 active hours", value: "~144B" },
  { metric: "Auction log size / day", calculation: "864B auctions × ~1 KB", value: "~864 TB/day" },
];

const ftRows = [
  { technique: "DSP timeout (50ms)", application: "If DSP doesn't respond -> excluded from auction" },
  { technique: "No-bid fallback", application: "Serve house ad or empty slot" },
  { technique: "Kafka RF=3", application: "Auction logs, impressions survive broker failure" },
  { technique: "Redis Cluster", application: "User data + budget survives node failure" },
  { technique: "Edge redundancy", application: "Multiple edge servers per region; LB health checks" },
  { technique: "Budget reconciliation", application: "Daily reconcile catches any tracking drift" },
];



const kafkaEventDesign = `Topic: auction-logs
  Partitions: 512 (partition by auction_id)
  Retention: 7 days (~864 TB/day at 10M auctions/sec — tiered to S3 after 24h)
  Producers: Ad Request Handler after auction completes (< 50ms path)
  Payload: bid requests sent, DSP responses, winner, clearing price (2nd-price)
  Consumers: billing settlement, fraud detection, ML bid-shading retraining

Topic: impression-events
  Partitions: 256 (partition by user_id)
  Events: ad_served, viewable_impression (MRC standard)
  Consumers: frequency-cap updater (Redis), attribution pipeline

Topic: win-notifications
  Partitions: 128 (partition by dsp_id)
  Consumers: DSP billing adapters, budget decrement workers

Auction path: fan-out to DSPs (50ms timeout) → collect bids → return creative to publisher
  Logging to Kafka is async fire-and-forget; auction response never waits on broker ACK`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "90-realtime-bidding-system",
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
        { "question": "How do DSPs connect — HTTP OpenRTB or dedicated connections?", "why": "100M bid requests/sec outbound; connection pooling and pre-warming critical." },
        { "question": "Budget pacing — spend evenly across day or burst?", "why": "A $10K daily budget at 10M auctions/sec needs per-millisecond spend tracking." }
      ],
      "inScope": [
        "50ms server-side bid deadline (industry standard; page render adds client time)",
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
        "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How do you budget the 50ms server-side auction deadline end-to-end?", "answer": "Invariant: ad renders before user scrolls past. Hard 50ms server-side timeout (industry standard); ~50ms additional client render is out of band. Timeline: enrich user context (5ms) → parallel fan-out to DSPs (30ms) → collect bids + run auction (10ms) → return winner (5ms). DSPs that don't respond in 30ms get no-bid. Pre-warmed HTTP/2 connections to top DSPs. Alert on auction timeout rate > 5%. At 10M auctions/sec, 1ms added latency = lost impressions.", "level": "senior" },
      { "question": "How would you design bid request/response protocol (OpenRTB)?", "answer": "Invariant: standardized bid request every DSP understands. OpenRTB 2.6 JSON over HTTP POST. Bid request includes: impression, user segments, device, geo. Fan-out to 5-20 DSPs in parallel via async I/O. 100M bid requests/sec outbound. Response: bid price + creative URL + ad markup. Log every auction to Kafka for billing (864 TB/day). Pre-filter inventory by DSP targeting rules to reduce fan-out.", "level": "senior" },
      { "question": "How would you design budget pacing?", "answer": "Invariant: advertiser budget lasts the full day, not exhausted in first hour. Redis counter per campaign: spent_today / daily_budget. Pacing multiplier: if ahead of schedule, reduce bid probability; if behind, increase. Spend rate = daily_budget / 86400 per second. At 10M auctions/sec, check budget in < 1ms from local Redis cache. Alternative (no pacing) exhausts $10K budget in minutes.", "level": "senior" },
      { "question": "How would you design frequency capping?", "answer": "Invariant: user doesn't see same ad more than N times per day. Redis HyperLogLog or counter: freq:{user_id}:{campaign_id} with 24h TTL. Check before including campaign in bid request enrichment (5ms budget). Cap at 3 impressions/day typical. 10M auctions/sec × user lookup = needs local cache with 99% hit rate. Alternative (no cap) annoys users and wastes budget.", "level": "staff" },
      { "question": "How would you design auction types (first-price vs second-price)?", "answer": "Invariant: highest bidder wins and pays fair price. First-price: winner pays their bid (industry standard since 2019). Second-price: winner pays second-highest bid + $0.01 (simpler but DSPs bid strategically). Auction engine: sort bids desc, pick highest above floor price. 5M wins/sec. Clear price to SSP for billing. Log winner + price to Kafka.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10×?", "answer": "DSP connection pool exhaustion — 100M bid requests/sec becomes 1B; HTTP connection setup adds 20ms, blowing the 50ms deadline. Fix: persistent HTTP/2 connections (1 per DSP per region), connection pool pre-warming, circuit breaker per slow DSP. Alert on connection setup latency > 5ms.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1 — Direct deals", "description": "Fixed-price ad slots, no auction. Simple ad server serves pre-configured creatives.", "components": ["Ad server", "Creative CDN", "Basic impression tracking"], "trigger": "Publisher wants programmatic (auction-based) revenue" },
      { "phase": "Phase 2 — RTB exchange", "description": "OpenRTB fan-out to DSPs, 50ms auction, first-price. Budget pacing in Redis. 10M auctions/sec.", "components": ["Auction engine", "DSP connector pool", "Budget pacing (Redis)", "Kafka auction log"], "trigger": "Auction timeout rate > 5% or revenue per impression below direct deals" },
      { "phase": "Phase 3 — Programmatic at scale", "description": "Frequency capping, user segmentation, ML bid floor optimization. 864 TB/day log analytics.", "components": ["Frequency cap service", "User segment enrichment", "ML floor price optimizer", "ClickHouse auction analytics"], "trigger": "Log volume exceeds Kafka retention or DSP complains about invalid traffic" }
    ],
    "operational": {
      "slos": [
        { "metric": "Auction latency p99", "target": "< 50ms end-to-end", "rationale": "10M auctions/sec; page load blocks on ad slot fill" },
        { "metric": "Fill rate", "target": "> 90%", "rationale": "Unfilled ad slots = lost revenue for publisher" },
        { "metric": "DSP response rate", "target": "> 80% respond within 30ms", "rationale": "100M bid requests/sec; no-bid is acceptable but low response rate means bad targeting" },
        { "metric": "Auction log durability", "target": "100% logged to Kafka", "rationale": "864 TB/day; billing and fraud detection depend on complete logs" }
      ],
      "incidents": [
        { "scenario": "Slow DSP degrades auction latency for all", "detection": "Auction p99 > 50ms; one DSP consistently near 30ms timeout", "mitigation": "Circuit breaker per DSP; reduce timeout to 20ms for slow DSP; exclude from fan-out until recovery" },
        { "scenario": "Budget pacing bug causes overspend", "detection": "Campaign spend exceeds daily budget; advertiser complaint", "mitigation": "Hard budget cap in Redis (atomic decrement); pause campaign immediately; reconcile from auction logs" },
        { "scenario": "Kafka auction log consumer lag", "detection": "Consumer lag > 1 hour; billing pipeline delayed", "mitigation": "Scale Kafka consumers; increase partitions; sample logs for non-billing analytics temporarily" }
      ],
      "costDrivers": ["Kafka auction log storage (864 TB/day)", "DSP connection infrastructure (100M req/sec outbound)", "Redis cluster for budget/frequency (hot path)", "User segment enrichment compute"],
      "multiRegion": "Auction engine per region (latency to DSPs and users). Budget counters in regional Redis with cross-region sync for global campaigns. Auction logs regional Kafka, aggregated globally for billing."
    }
  } as any,
  title: "Design a Real-Time Bidding System (Ad Tech)",
  order: 90,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming the 50ms server-side auction deadline and OpenRTB fan-out scope. Ask about first-price vs second-price, budget enforcement, and frequency capping requirements.</p>
          <ul>
            <li>Real-time auction within 50ms server-side when user loads a webpage with ad slots (OpenRTB fan-out + auction)</li>
            <li>Send bid requests to multiple DSPs simultaneously</li>
            <li>Each DSP evaluates the user and returns a bid price + ad creative</li>
            <li>Select the highest bidder, render their ad, record the impression</li>
            <li>Support multiple ad formats: display, video, native, rich media</li>
            <li>Frequency capping: limit how many times a user sees the same ad</li>
            <li>Budget management: stop bidding when advertiser budget exhausted</li>
            <li>Win notification: notify winning DSP so they can track spend</li>
            <li>Click and conversion tracking with attribution</li>
            <li>Fraud detection: filter bot traffic, invalid clicks, ad stacking</li>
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
          <p>Your interviewer will care most about the 50ms p99 auction deadline and 10M+ auctions/sec throughput. Every millisecond is budgeted — Kafka logging and billing must stay off the response path.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: Server-side auction path in &lt; 50ms p99; total page-to-ad-render budget ~100ms including client render</li>
            <li><strong>Massive Throughput</strong>: 10M+ auctions/sec globally</li>
            <li><strong>High Availability</strong>: 99.99%</li>
            <li><strong>Consistency</strong>: Budget enforcement must prevent overspend (~5% tolerance)</li>
            <li><strong>Geographic Distribution</strong>: Edge servers in every major market</li>
            <li><strong>Auditability</strong>: Full trail for every auction</li>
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
          <p>Run this math before you size edge clusters. Auctions per second and DSP fan-out count tell you parallel HTTP/2 connection pools; hard 30ms DSP timeout drives no-bid rate planning.</p>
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
            <p className="text-sm text-muted">In the room: state the 50ms hard deadline first — budget Redis lookup, DSP fan-out, auction, and markup before the user scrolls past the slot.</p>
          </div>

          <p>
            Walk your interviewer through the synchronous auction path first. When a publisher page loads an ad slot, the SSP edge enriches the user context, fans out an OpenRTB bid request to 5–20 DSPs in parallel,
            runs a first-price auction within a hard 50ms deadline, and returns the winning creative — all before the user scrolls past the slot.
            Auction outcomes stream asynchronously to Kafka for billing and fraud; the response path never waits on log durability — I draw the 50ms deadline as a hard cutoff on the diagram.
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
          <p>Next we walk through each box on the diagram. I start with the auction engine because first-price vs second-price is the first fork your interviewer will ask about.</p>
          <section>
            <p>First-price is industry standard since 2019 — mention bid shading as the DSP-side challenge.</p>
            <h3>Auction Engine</h3>
            <p><strong>Second-Price</strong>: Bids $3.10, $2.50, $1.80 -&gt; Winner=$3.10 bidder pays $2.51 (2nd+$0.01). Incentive: bid true value.</p>
            <p><strong>First-Price</strong> (industry standard since 2019): Winner pays their bid. Challenge: bid shading.</p>
          </section>
          <section>
            <p>Walk through the millisecond budget line by line — DSP timeout at 30ms is the largest slice and drives no-bid behavior.</p>
            <h3>Latency Budget Breakdown</h3>
            <CodeBlock language="text" code={`Total server-side budget: 50ms p99 (hard DSP timeout)
  Ad request to SSP edge:       5ms
  User data lookup (Redis):     2ms
  Bid request to DSPs:          5ms (parallel HTTP/2, pre-warmed)
  DSP processing + response:   30ms (timeout — no-bid if exceeded)
  Auction logic + winner pick:  1ms
  Ad markup to publisher:       5ms
  Win notification + Kafka log: async (not on critical path)
  Client ad render:            ~50ms additional (browser)`} />
          </section>
          <section>
            <p>Budget enforcement at 10M auctions/sec needs a hot-path Redis slice with async reconciliation — overspend tolerance is a product decision.</p>
            <h3>Budget Enforcement at Scale</h3>
            <CodeBlock language="text" code={`Tier 1 (hot path, Redis):
  Each edge server gets a "budget slice" from central budget
  Check local slice only -> no cross-server coordination
  When slice exhausted -> request new slice from central

Tier 2 (near real-time, Flink):
  Aggregate all win notifications per campaign
  If spend approaches limit -> signal "stop bidding"
  Latency: ~5 seconds behind real-time

Tier 3 (daily reconciliation):
  ClickHouse aggregation -> reconcile against DSP reports

Overspend tolerance: ~2-5% (industry standard, contractually agreed)`} />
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
            <h3>OpenRTB Bid Request</h3>
            <CodeBlock language="json" code={`POST /bid (sent to each DSP, parallel)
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
            <CodeBlock language="json" code={`{
  "seatbid": [{ "bid": [{
    "id": "bid-456", "impid": "1", "price": 3.10,
    "adm": "<div>...ad creative HTML...</div>",
    "nurl": "https://dsp.example.com/win?price=\${AUCTION_PRICE}"
  }] }]
}`} />
          </section>
          <section>
            <h3>Internal APIs</h3>
            <CodeBlock language="text" code={`GET  /api/campaigns/{id}/budget    -> Current spend vs limit
POST /api/campaigns/{id}/pause     -> Pause bidding for campaign
GET  /api/analytics/spend?campaign=...&date=...  -> Spend analytics`} />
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
            <h3>Redis (Hot Path)</h3>
            <CodeBlock language="text" code={`# User profile
HSET user:{cookie_hash} segments "sports,tech" age_range "25-34"  TTL: 30d

# Frequency cap
INCR freq:{user_id}:{campaign_id}:{date}  TTL: 24h
  Check: GET < max_freq -> allow bid

# Budget tracking
HSET budget:{campaign_id} daily_spent 4523.50 daily_limit 5000.00
  If daily_spent >= daily_limit -> don't bid`} />
          </section>
          <section>
            <h3>ClickHouse (Analytics)</h3>
            <CodeBlock language="sql" code={`CREATE TABLE auction_logs (
    auction_id UUID, timestamp DateTime, publisher_id UInt64,
    ad_slot_size String, user_id String, country LowCardinality(String),
    device_type LowCardinality(String), num_bids UInt8,
    winning_dsp LowCardinality(String), winning_price Float64,
    second_price Float64, floor_price Float64, campaign_id UInt64,
    is_click UInt8, is_conversion UInt8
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
            <h3>DSP Failure</h3>
            <p>If DSP consistently times out {'->'} circuit breaker stops sending bid requests for 60s {'->'} retry probe.</p>
          </section>
          <section>
            <h3>Fraud Detection</h3>
            <p><strong>Real-time</strong> (&lt; 5ms): IP blocklist, bot UA detection, IVT score.</p>
            <p><strong>Near real-time</strong> (Flink): CTR anomalies, click timing (&lt; 100ms = bot), geo anomalies.</p>
            <p><strong>Batch</strong> (daily): Click farm patterns, publisher traffic quality scoring.</p>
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
            <h3>How a DSP Bidder Works (&lt; 50ms)</h3>
            <CodeBlock language="text" code={`1. Cookie sync: map SSP user ID -> DSP user profile (2ms)
2. Campaign matching: which campaigns target this user? (5ms)
3. Bid price prediction: ML model -> optimal bid (10ms)
4. Budget check: can this campaign afford to bid? (2ms)
5. Frequency check: has user seen this ad too many times? (2ms)
6. Select creative: pick best ad for user/context (2ms)
7. Return bid response (1ms)`} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>50ms hard deadline — budget every hop (8 min)</li>
                  <li>Fan-out to 5–20 DSPs in parallel (9 min)</li>
                  <li>No-bid is a valid response — do not wait forever (8 min)</li>
                </ul>
              </li>
              <li>State the hard constraint first: 50ms server-side auction p99 — every millisecond on the critical path must be budgeted (Redis lookup, fan-out, auction, markup).</li>
              <li>Walk through OpenRTB flow: SSP sends bid request → parallel fan-out to N DSPs (30ms timeout each) → collect responses → run first-price auction → return ad markup within 50ms server-side.</li>
              <li>Redis hot path: user segments, frequency caps, and budget checks in sub-ms — no database calls during the auction window.</li>
              <li>Budget slicing across edge servers: divide daily budget locally every 30s to avoid coordination races without per-bid network calls.</li>
              <li>Apply Circuit Breaker on consistently timing-out DSPs — skip them and reallocate the timeout budget to responsive bidders.</li>
              <li>Explain second-price vs first-price auction mechanics and why bid-shaping ML models matter under first-price (industry default since ~2019).</li>
              <li>Common pitfall: centralized budget check per bid at auction time — adds network latency and creates a coordination bottleneck at millions of auctions/sec.</li>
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
          <p>Ad auctions trade revenue maximization against latency — first-price vs second-price and bid-shading ML.</p>
          <section>
            <h3>Second-Price Auction — How the Winner Is Selected</h3>
            <CodeBlock language="text" code={`Bid request goes to 5 DSPs. Responses:
  DSP A: $3.20, DSP B: $2.80, DSP C: no-bid, DSP D: $4.10, DSP E: $1.50

Second-price auction:
  Winner: DSP D ($4.10)
  Price paid: MAX(second_highest, floor_price) + $0.01 = MAX($3.20, $1.00) + $0.01 = $3.21

  DSP D bid $4.10 but pays only $3.21
  -> DSPs are incentivized to bid their TRUE value (Vickrey auction)

  Note: Google Ad Exchange switched to first-price in 2019
    Most exchanges are now first-price -> DSPs use bid-shaping ML models`} />
          </section>
          <section>
            <h3>Budget Pacing — Don't Spend Everything by Noon</h3>
            <CodeBlock language="text" code={`Target hourly spend = daily_budget / 24

Pacing algorithm:
  pacing_factor = target_spend_so_far / actual_spend_so_far
  If pacing_factor > 1.2: underspending -> bid on MORE auctions
  If pacing_factor < 0.8: overspending -> bid on FEWER auctions

Implementation: probabilistic throttling
  participation_rate = min(1.0, pacing_factor)
  For each auction: random() < participation_rate -> bid

Why this matters: $100M annual spend with 5% pacing inefficiency = $5M wasted`} />
          </section>
          <section>
            <h3>Budget Race Condition — Budget Slicing</h3>
            <CodeBlock language="text" code={`Problem: Campaign budget = $5,000/day, 10 edge servers each bidding
  Without coordination: all 10 edges see $5,000 -> 10x overspend

Budget slicing:
  Divide budget across edge servers proportionally (every 30s)
  Each edge manages its own slice LOCALLY
  No network call for budget check -> 0ms latency
  No coordination between edges -> no race condition

Overspend risk: between reconciliation intervals (30s)
  Mitigation: conservative slicing (allocate 90%, keep 10% reserve)
  Actual overspend in practice: < 0.1%`} />
          </section>
        </div>
      ),
    },
  ],
};
