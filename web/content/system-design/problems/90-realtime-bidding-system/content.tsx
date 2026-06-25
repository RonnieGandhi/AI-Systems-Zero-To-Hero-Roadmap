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
  { metric: "Impressions / day", calculation: "5M wins/sec × 86400", value: "432B" },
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



const kafkaEventDesign = `Topic: realtime_bidding_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "realtime_bidding_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: realtime_bidding_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Real-Time Bidding System (Ad Tech): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "90-realtime-bidding-system",
  category: "data-analytics",
  difficulty: "hard",
  companies: ["Google","TradeDesk","Meta","Yahoo"],
  relatedConcepts: ["31-system-design-interview-patterns","13-redis-patterns-for-interview-systems","01-back-of-the-envelope-estimation","03-network-protocols-http-grpc-websocket-dns"],
  seniorDepth: {
  "slug": "90-realtime-bidding-system",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design Real-Time Bidding System (Ad Tech).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: 100ms bid deadline, Bid request/response protocol (OpenRTB), Budget pacing?",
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
      "100ms bid deadline",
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
    {
      "question": "How would you design 100ms bid deadline?",
      "answer": "100ms bid deadline: When designing 100ms bid deadline in realtime bidding system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare 100ms bid deadline to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design bid request/response protocol (OpenRTB)?",
      "answer": "bid request/response protocol (OpenRTB): bid fan-out <100ms; second-price auction. Pre-filter inventory; cache bidder rules. Log every bid for billing audit.",
      "level": "senior"
    },
    {
      "question": "How would you design budget pacing?",
      "answer": "budget pacing: When designing budget pacing in realtime bidding system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare budget pacing to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design frequency capping?",
      "answer": "frequency capping: When designing frequency capping in realtime bidding system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare frequency capping to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design auction types (first-price vs second-price)?",
      "answer": "auction types (first-price vs second-price): When designing auction types (first-price vs second-price) in realtime bidding system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare auction types (first-price vs second-price) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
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
      "description": "Monolith or minimal services proving core realtime bidding system flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Real-Time Bidding System (Ad Tech)",
  order: 90,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li>Real-time auction in &lt; 100ms when user loads a webpage with ad slots</li>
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: End-to-end auction in &lt; 100ms</li>
          <li><strong>Massive Throughput</strong>: 10M+ auctions/sec globally</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Consistency</strong>: Budget enforcement must prevent overspend (~5% tolerance)</li>
          <li><strong>Geographic Distribution</strong>: Edge servers in every major market</li>
          <li><strong>Auditability</strong>: Full trail for every auction</li>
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
            <h3>Auction Engine</h3>
            <p><strong>Second-Price</strong>: Bids $3.10, $2.50, $1.80 -&gt; Winner=$3.10 bidder pays $2.51 (2nd+$0.01). Incentive: bid true value.</p>
            <p><strong>First-Price</strong> (industry standard since 2019): Winner pays their bid. Challenge: bid shading.</p>
          </section>
          <section>
            <h3>Latency Budget Breakdown</h3>
            <CodeBlock language="text" code={`Total budget: 100ms (page load to ad rendered)
  Ad request to SSP edge:     5ms
  User data lookup (Redis):   2ms
  Bid request to DSPs:        5ms (parallel HTTP/2)
  DSP processing + response: 30ms (DSP timeout: 50ms)
  Auction logic:              1ms
  Win notification (async):   0ms
  Ad markup to publisher:     5ms
  Ad render in browser:       ~50ms (client-side)
  Server-side total: ~48ms -> within 100ms budget`} />
          </section>
          <section>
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
              <li>State the hard constraint first: 100ms total auction deadline with ~50ms for the DSP bidder — every millisecond must be budgeted and pre-computed.</li>
              <li>Walk through OpenRTB flow: SSP sends bid request → parallel fan-out to N DSPs → collect responses → run auction → return ad in &lt; 100ms total.</li>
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
