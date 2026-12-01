import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Geographic zones (H3 res 7)", calculation: "Given", value: "~10M globally" },
  { metric: "Active zones (with activity)", calculation: "Given", value: "~500K" },
  { metric: "Recalculation frequency", calculation: "Given (assumption documented in value)", value: "Every 60 seconds" },
  { metric: "Ride requests / sec", calculation: "From Ride requests / day ÷ 86400 (+ peak factor in value)", value: "100K" },
  { metric: "Driver location updates / sec", calculation: "From Driver location updates / day ÷ 86400 (+ peak factor in value)", value: "2M" },
  { metric: "Surge lookups / sec", calculation: "From Surge lookups / day ÷ 86400 (+ peak factor in value)", value: "100K" },
];

const surgeApis = `GET /api/v1/surge?lat=37.7749&lng=-122.4194
Response: 200 OK
{
  "zone_id": "872830926cfffff",
  "surge_multiplier": 2.3,
  "estimated_fare": { "base": 15.00, "surged": 34.50 },
  "message": "Prices are 2.3x due to high demand",
  "updated_at": "2026-03-14T11:00:00Z"
}

GET /api/v1/surge/heatmap?ne_lat=37.82&ne_lng=-122.35&sw_lat=37.70&sw_lng=-122.52
Response: 200 OK
{ "zones": [{ "zone_id": "...", "surge": 2.3, "center": [37.78, -122.41] }, ...] }`;

const redisSurge = `surge:{zone_id}  --> Hash { multiplier: 2.3, demand: 45, supply: 20, updated_at: ts }
TTL: 120 seconds (stale if not refreshed)

surge_cap:{city}  --> FLOAT (admin override, e.g., 1.0 during emergency)
No TTL (manually removed)`;

const chSurge = `CREATE TABLE surge_history (
    zone_id String, multiplier Float32, demand UInt32, supply UInt32,
    timestamp DateTime, date Date MATERIALIZED toDate(timestamp)
) ENGINE = MergeTree() PARTITION BY toYYYYMM(timestamp)
  ORDER BY (zone_id, timestamp);`;

const ftRows = [
  { concern: "Surge service down", solution: "Default to 1.0x: underprice rather than block rides" },
  { concern: "Stale surge data", solution: "TTL 120s; if expired, use historical pattern or 1.0x" },
  { concern: "Location data lag", solution: "Use last known positions; degrade gracefully" },
  { concern: "Emergency events", solution: "Admin override: SET surge_cap:{city} 1.0: instant" },
  { concern: "Oscillation", solution: "Exponential smoothing prevents wild swings" },
];

const commonApiErrors = buildApiErrors(["payment"], []);

const kafkaEventDesign = `Topic: driver-locations
  Partitions: 128
  Partition key: h3_zone_prefix (co-locate zone demand/supply computation)
  Retention: 24h

Topic: ride-requests
  Partition key: h3_zone_prefix

Consumer: Flink surge-pipeline (single consumer group)
  - 5-min sliding window, 1-min slide
  - Count requests + available drivers per H3 zone
  - Piecewise surge function + exponential smoothing + neighbor blending
  - HSET surge:{zone} in Redis (TTL 120s)

Sync path: GET /surge?lat=&lng= → H3 lookup → Redis GET < 10ms
Async path: GPS and ride requests never block surge reads
Alert: surge > 5x for > 30 min or supply = 0 in zone`;

export const content: ProblemContent = {
  slug: "73-surge-pricing-system",
  quickCard: {
    kind: "hld",
    archetype: "A streaming aggregation that precomputes one multiplier per H3 zone, so every fare quote is a single Redis key read and never a calculation.",
    decisions: [
      { choice: "H3 resolution 7 hexagons with neighbor blending", why: "All 6 neighbors are equidistant, and `0.6 * zone + 0.4 * avg(neighbors)` stops one street crossing from jumping 1.0x to 3.0x." },
      { choice: "Flink sliding window, 5 minutes wide, 1 minute slide", why: "A tumbling window resets counters at the boundary, so surge would drop suddenly at 5:00." },
      { choice: "Exponential smoothing with 0.7 old and 0.3 new", why: "Without it surge flips 3x, 1x, 3x as riders cancel and return, and drivers chase spikes that vanish." },
      { choice: "Multiplier in a Redis hash with a 120 second TTL", why: "Quotes read one key, and an expired entry falls back to 1.0x instead of serving a stale 5x." },
      { choice: "Fail open to 1.0x when the surge service is down", why: "Blocking rides costs more than lost margin, so underprice and keep rides flowing." },
    ],
    numbers: [
      { label: "driver GPS updates per second", value: "2M" },
      { label: "surge lookups per second", value: "100K" },
      { label: "active zones", value: "500K" },
      { label: "surge lookup latency target", value: "< 10 ms" },
    ],
    failures: [
      { what: "Stale 5x multiplier after demand dropped", fix: "The 120s TTL forces expiry back to 1.0x. Fix the Flink lag, then reset the city cap by hand." },
      { what: "Surge spikes during a natural disaster", fix: "Ops run `SET surge_cap:{city} 1.0`, which caps every zone at once and has no TTL until someone lifts it." },
      { what: "GPS stream lag undercounts supply", fix: "Alert on Flink consumer lag over 30s, scale Flink, use last-known positions with staleness decay and widen the zone search radius." },
    ],
    followUps: [
      "Downtown cells get most GPS events at rush hour. How do you stop one Flink partition backing up?",
      "Airport demand bleeds into nearby residential zones. How do you price them separately?",
      "How would you add predictive surge so supply arrives before the spike?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "hard",
  companies: ["Uber", "Lyft", "Bolt", "Grab"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["20-stream-processing-basics", "13-redis-patterns-for-interview-systems", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "73-surge-pricing-system",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "H3 hex zones, supply/demand counts from GPS stream, multiplier in Redis with 120s TTL. Default 1.0x on failure.",
      "arch50": "Flink aggregates 2M driver location updates/sec into per-zone counts. Recalculate every 60s. Cap at 8x.",
      "arch75": "Exponential smoothing, emergency city-wide cap, driver heatmap for supply rebalancing."
    },
    "preamble": {
      "prompt": "Design a surge pricing system like Uber that adjusts ride fares in real time based on supply (available drivers) and demand (ride requests) per geographic zone.",
      "clarifyingQuestions": [
        {
          "question": "What geographic granularity is appropriate, city-wide or hexagonal cells?",
          "why": "H3 resolution 7 gives ~10M zones globally; 500K active. City-wide misses local hotspots."
        },
        {
          "question": "How often should surge recalculate?",
          "why": "Every 60s balances freshness vs oscillation. 2M GPS updates/sec need streaming aggregation."
        },
        {
          "question": "What happens when surge service is down?",
          "why": "Default 1.0x (underprice) keeps rides flowing; blocking rides is worse than lost margin."
        },
        {
          "question": "Maximum surge cap and emergency override?",
          "why": "8x cap prevents backlash; admin SET surge_cap:{city} 1.0 during disasters."
        }
      ],
      "inScope": [
        "Real-time supply/demand tracking",
        "Dynamic multiplier calculation",
        "Zone-level pricing (H3)",
        "Price smoothing",
        "Passenger and driver communication"
      ],
      "outOfScope": [
        "Payment processing and driver payouts",
        "Route optimization and ETA",
        "Driver background checks"
      ],
      "assumptions": [
        "500K active zones, 100K surge lookups/sec, 2M driver GPS updates/sec",
        "Surge lookup p99 < 10ms; freshness within 2 minutes",
        "99.99% availability because surge evaluation is on every ride request path"
      ]
    },
    "probes": [
      {
        "question": "How would you design real-time supply/demand ratio?",
        "answer": "Flink consumes driver location stream (2M/sec): map lat/lng to H3 cell, maintain per-zone counts of idle drivers (status=available) and open ride requests. Supply = drivers in zone; demand = unfulfilled requests in last 5 min. Ratio = demand/supply. Update Redis surge:{zone_id} hash every 60s. GPS ping every 2 to 4 seconds per driver. At 10x traffic, partition Flink by H3 prefix to avoid single-task bottleneck.",
        "level": "senior"
      },
      {
        "question": "How would you design the dynamic multiplier?",
        "answer": "Base formula: multiplier = 1 + α x max(0, (demand/supply) - 1), capped at 8.0. α tuned per market (typically 0.5 to 1.0). Storing in Redis with a 120-second TTL ensures stale reads fall back to 1.0x. Admin override surge_cap:{city} forces max. Simpler fixed schedule (Friday night 2x) misses actual supply gaps and over-surges quiet Fridays.",
        "level": "senior"
      },
      {
        "question": "How would you design zone-level pricing?",
        "answer": "H3 resolution 7 hex cells (~5.2 km²). Lookup converts lat/lng to an H3 index, then does a Redis GET surge:{zone_id}. 100K lookups/sec served from Redis cluster (< 1ms). Heatmap API returns surrounding cells for driver app. Zone boundaries prevent airport surge from bleeding into residential areas. Alternative (geohash squares) has boundary artifacts at cell edges.",
        "level": "senior"
      },
      {
        "question": "How would you design price smoothing?",
        "answer": "Raw multiplier oscillates when supply fluctuates by 1 driver. Apply exponential smoothing: new_mult = 0.7 x old_mult + 0.3 x raw_mult. Ramp up max 0.5x per minute, ramp down max 0.3x per minute. Prevents a passenger seeing 3.0x, then 1.0x, then 2.5x within 3 minutes. Log raw vs smoothed to ClickHouse for tuning.",
        "level": "staff"
      },
      {
        "question": "How would you design passenger communication?",
        "answer": "Show multiplier and estimated fare before booking confirmation (required by policy). Message: 'Prices are 2.3x due to high demand.' Optional: notify when surge drops below threshold if user waited. Driver app shows heatmap of high-surge zones to attract supply. A/B test message wording, as transparent notification reduces cancellation compared to unexpected surprise at trip end.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "Flink aggregation hot zones: downtown cells at rush hour receive disproportionate GPS updates. Single partition backs up. Fix: salt hot H3 cells across sub-partitions; pre-aggregate at driver level before zone rollup; increase recalculation interval for low-activity zones only.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: City-wide surge",
        "description": "Single multiplier per city from coarse demand/supply API. Redis cache. Proves pricing integration with ride request flow.",
        "components": [
          "Demand/supply counters",
          "Redis surge store",
          "Ride pricing API"
        ],
        "trigger": "Drivers complain surge doesn't match local conditions"
      },
      {
        "phase": "Phase 2: H3 zone-level with Flink",
        "description": "Streaming GPS aggregation into 500K active zones. 60s recalculation. Smoothing and 8x cap.",
        "components": [
          "Flink location aggregator",
          "H3 indexing",
          "ClickHouse surge history",
          "Driver heatmap API"
        ],
        "trigger": "Surge oscillation complaints or airport bleed-over"
      },
      {
        "phase": "Phase 3: Predictive surge and ML",
        "description": "Forecast demand from event calendar, weather, historical patterns. Pre-position driver incentives before spike. Emergency admin controls.",
        "components": [
          "ML demand forecast",
          "Proactive driver push",
          "Admin surge_cap overrides",
          "Multi-city tuning dashboard"
        ],
        "trigger": "Reactive surge arrives too late when riders are already waiting over 15 minutes"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Surge lookup p99",
          "target": "< 10ms",
          "rationale": "100K lookups/sec on ride request critical path"
        },
        {
          "metric": "Freshness",
          "target": "< 2 minutes",
          "rationale": "60s recalculation + 120s Redis TTL bound"
        },
        {
          "metric": "Availability",
          "target": "99.99%",
          "rationale": "Fail-open to 1.0x; never block rides on surge outage"
        },
        {
          "metric": "Oscillation rate",
          "target": "< 5% of zones change > 1.0x per minute",
          "rationale": "Smoothing tuning metric; high oscillation drives cancellations"
        }
      ],
      "incidents": [
        {
          "scenario": "Surge service returns stale 5x multiplier after demand dropped",
          "detection": "TTL expired but Redis key not refreshed; rider complaints",
          "mitigation": "TTL 120s forces expiry to 1.0x; fix Flink lag; manual city cap reset"
        },
        {
          "scenario": "Emergency: surge spike during natural disaster",
          "detection": "Ops alert; social media backlash",
          "mitigation": "SET surge_cap:{city} 1.0 across all zones; disable surge until manual lift"
        },
        {
          "scenario": "GPS stream lag causes under-supply count",
          "detection": "Flink consumer lag > 30s; surge stuck high while drivers idle nearby",
          "mitigation": "Scale Flink; use last-known positions with staleness decay; expand zone search radius temporarily"
        }
      ],
      "costDrivers": [
        "Flink compute for 2M GPS events/sec",
        "Redis memory for 500K active zone keys",
        "ClickHouse storage for surge history analytics"
      ],
      "multiRegion": "Each city or market runs an independent surge calculation without cross-region coupling. Redis cluster per region. Global dashboard aggregates ClickHouse for tuning. Driver heatmap served from regional Redis replica."
    }
  },
  title: "Design a Surge Pricing System like Uber or Lyft",
  order: 73,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming geospatial granularity and recalculation frequency with your interviewer. Ask about surge caps, driver heatmaps, and whether predictive ML is in scope.</p>
          <ul>
            <li><strong>Dynamic pricing</strong>: Adjust ride prices based on real-time supply (drivers) / demand (ride requests)</li>
            <li><strong>Geospatial granularity</strong>: Different surge multipliers per geographic zone (H3 hexagons)</li>
            <li><strong>Real-time computation</strong>: Recalculate surge every 60 seconds</li>
            <li><strong>Surge display</strong>: Show multiplier before booking confirmation</li>
            <li><strong>Surge caps</strong>: Maximum 8x; emergency caps (1x during disasters)</li>
            <li><strong>Driver incentives</strong>: Show high-surge zone heatmap to attract supply</li>
            <li><strong>Predictive surge</strong>: Forecast upcoming demand spikes using ML</li>
            <li><strong>Smooth transitions</strong>: Gradual ramp up/down to avoid oscillation</li>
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
          <p>Your interviewer will care most about sub-10 ms surge lookups on every fare quote. Mention smoothing early because without it, surge oscillates and riders game the system.</p>
          <ul>
            <li><strong>Low Latency</strong>: Surge lookup per zone in &lt; 10 ms</li>
            <li><strong>Freshness</strong>: Current conditions reflected within 2 minutes</li>
            <li><strong>Scale</strong>: 500K active zones, 100K surge lookups/sec, 2M driver GPS/sec</li>
            <li><strong>Availability</strong>: 99.99%: in critical path for every ride request</li>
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
          <p>Run this math before you pick H3 resolution. Active zones and GPS events per second tell you Flink compute; surge lookup QPS drives Redis memory for zone keys.</p>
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
            <p className="text-sm text-muted">In the room: frame surge as a supply and demand feedback loop rather than price gouging, where the multiplier attracts drivers while dampening rider demand.</p>
          </div>

          <p>
            Walk your interviewer through the compute vs read split. Surge multipliers are recomputed every 60 seconds per H3 zone from live demand and supply ratios. Flink sliding windows smooth the signal, while Redis caches the current multiplier so fare quotes read a single key at checkout. This architecture separates the asynchronous streaming compute lane from the synchronous lookup path. For related tracking and dispatching infrastructure, see <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Real-Time Vehicle Tracking</Link> and <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">Ride Hailing System (Uber)</Link>, alongside the core streaming principles in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Surge Calculation Algorithm",
      icon: "⇌",
      content: (
        <section>
          <h3>Surge Pricing Formula and Smoothing Functions</h3>
          <p>Starting with the piecewise surge formula, map the demand to supply ratio to an explicit multiplier with exponential smoothing.</p>
          <CodeBlock language="text" code={`For each zone (H3 cell, resolution 7 ~ 5.16 km^2), every 60 seconds:

  demand = count(ride_requests in zone, last 5 minutes) / 5  (per-minute rate)
  supply = count(available_drivers in zone, last 5 minutes) / 5
  
  ratio = demand / max(supply, 1)
  
  surge = piecewise_function(ratio):
    ratio <= 1.0:  1.0 (no surge)
    ratio 1.0-1.5: 1.0 + (ratio - 1.0) * 0.5
    ratio 1.5-3.0: 1.25 + (ratio - 1.5) * 1.0
    ratio > 3.0:   min(ratio, 8.0)

  Smoothing (prevent oscillation):
    smoothed = 0.7 * previous_surge + 0.3 * calculated_surge
    
    Without smoothing:
      T=0: high demand -> surge 3x -> riders cancel -> demand drops -> surge 1x
      T=1: riders see 1x -> rush back -> surge 3x -> cycle repeats
    With smoothing: gradual change over 3-5 minutes. Stable UX.`} />
        </section>
      ),
    },
    {
      type: "component-deep-dive",
      title: "H3 Hexagons & Boundary Blending",
      icon: "⇌",
      content: (
        <section>
          <h3>Geospatial Indexing: Uber H3 Hexagonal Grid</h3>
          <p>H3 hexagons outperform square grids for geospatial pricing due to uniform neighbor adjacency. Boundary blending ensures crossing a single street boundary does not abruptly jump pricing from 1.0x to 3.0x.</p>
          <CodeBlock language="text" code={`Grid squares: corner cells have different distances from center than edges.
H3 hexagons: all 6 neighbors equidistant. Better circle approximation.
  Resolution 7 (~5 km^2): surge zones
  Resolution 9 (~0.1 km2, about 200 m edge): precise driver matching

Boundary blending:
  rider_surge = 0.6 * zone_surge + 0.4 * avg(neighbor_surges)
  Prevents hard surge boundaries (crossing one street changes price dramatically).`} />
        </section>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Predictive Surge (ML)",
      icon: "⇌",
      content: (
        <section>
          <h3>Predictive Demand Modeling and Supply Incentives</h3>
          <p>Predictive surge is a staff-level extension that positions supply incentives ahead of demand spikes so multipliers stay manageable for riders.</p>
          <CodeBlock language="text" code={`Features: historical demand (same hour/day/week), weather, events (concert end time),
real-time trend (demand increasing?), time of day.

Model: XGBoost per-zone. Prediction horizon: 15-30 min.
Use case: "Zone X will have 3x surge in 15 min" -> show drivers incentive to head there.
Result: supply arrives BEFORE demand spike -> surge is lower -> better UX for everyone.`} />
        </section>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Flink Window Semantics",
      icon: "⇌",
      content: (
        <section>
          <h3>Window Semantics: Sliding vs Tumbling Windows</h3>
          <p>Tumbling vs sliding windows directly affect surge user experience, as counters resetting at fixed minute boundaries cause sudden price drops.</p>
          <CodeBlock language="text" code={`Tumbling window (5 min): counts reset every 5 min.
  At minute 4:59 -> high surge. At minute 5:00 -> counter resets to 0 -> surge drops to 1x.
  Sudden drops at window boundaries = bad UX.

Sliding window (5 min window, 1 min slide):
  At any given second, the window covers the LAST 5 minutes.
  Every 1 minute, Flink re-evaluates with updated counts.
  No sudden resets. Smooth, continuous surge updates.

Implementation in Flink:
  DataStream<RideRequest> requests = ...
  requests
    .keyBy(event -> event.zoneId)
    .window(SlidingEventTimeWindows.of(
        Time.minutes(5), Time.minutes(1)))
    .aggregate(new DemandSupplyAggregator())
    .map(new SurgeCalculator())
    .addSink(new RedisSink());

Watermark strategy:
  Allow 10-second out-of-orderness for late GPS events.
  Events arriving > 10 seconds late are dropped (acceptable for surge accuracy).`} />
        </section>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <section>
          <h3>Surge Multiplier and Zone Heatmap APIs</h3>
          <p>Surge evaluation exposes lightweight endpoints for real-time fare quoting and geospatial heatmaps consumed by driver client applications.</p>
          <CodeBlock language="http" code={surgeApis} />
        </section>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>Storage Schemas: Cache, Warehouse, and Message Queue</h3>
            <h4>Redis: Current Surge</h4>
            <CodeBlock language="text" code={redisSurge} />
            <h4>ClickHouse: Historical Surge</h4>
            <CodeBlock language="sql" code={chSurge} />
            <h4>Event Bus Design (Kafka)</h4>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />,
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
                  <li>Surge as supply-demand feedback loop, not gouging (5 min)</li>
                  <li>H3 hex zones (~5 km²) with neighbor blending (6 min)</li>
                  <li>Surge = f(demand/supply) with exponential smoothing (5 min)</li>
                  <li>Pipeline: requests and heartbeats go to Flink, which writes the Redis multiplier (5 min)</li>
                  <li>Show multiplier before booking with wait-and-save (4 min)</li>
                </ul>
              </li>
              <li>Frame surge as a supply-demand feedback loop rather than price gouging, explaining how the multiplier attracts drivers and dampens rider demand.</li>
              <li>Walk through H3 hex zones (resolution 7, ~5 km²) with neighbor blending to avoid cliff-edge pricing at zone boundaries.</li>
              <li>Explain the ratio: surge = f(demand/supply) with exponential smoothing (α ≈ 0.3) to prevent ping-pong oscillation.</li>
              <li>Cover the real-time pipeline: ride requests and driver heartbeats feed Flink windowed aggregation, which then produces the current multiplier per zone in Redis.</li>
              <li>Mention transparency: show multiplier before booking with a "wait and save" estimate when surge is decaying.</li>
              <li>Discuss ethical guardrails: auto-cap at 1.0x during detected emergencies, manual ops override, regulatory caps (NYC 2.5x).</li>
              <li>Common pitfall: updating surge instantly on every request, because drivers chase a spike that vanishes before they arrive, causing supply whiplash.</li>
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
            <h3>Ethical Guardrails and Emergency Controls</h3>
            <p>Surge pricing balances revenue optimization with rider trust, requiring strict caps, smoothing, and emergency exemptions during crises.</p>
            <CodeBlock language="text" code={`Surge during emergencies (hurricane, attack):
  Auto-detect: demand > 10x normal AND news API reports emergency -> cap at 1.0x
  Manual override: ops can cap any city instantly
  Regulatory: some cities mandate caps (NYC: 2.5x during emergencies)

Transparency:
  Show surge BEFORE booking (rider chooses to accept or wait)
  "Wait and save" option: "Surge likely to decrease in ~10 minutes"
  Fare estimate with surge shown prominently (no surprise at end)

Why surge is necessary:
  1. Incentivizes drivers to high-demand areas (supply response)
  2. Reduces demand (riders who can wait, do wait)
  3. Without surge: high-demand periods have ZERO drivers -> worse for everyone`} />
          </section>
          <section>
            <h3>Geospatial Resolution: Zone Size Trade-offs</h3>
            <p>Choosing the appropriate H3 resolution balances spatial granularity against sample size statistical stability.</p>
            <CodeBlock language="text" code={`Large zones (10 km^2):
  ✓ More data points per zone -> more accurate demand/supply estimate
  ✗ Masks hyperlocal demand (airport vs nearby residential)

Small zones (0.5 km^2):
  ✓ Precise surge reflecting local conditions
  ✗ Fewer data points -> noisy, unreliable estimates
  ✗ "Surge boundary" problem: crossing one street changes price

Sweet spot: H3 resolution 7 (~5 km^2) with neighbor blending.
For airports/stadiums: use resolution 8 (~1 km^2) custom zones.`} />
          </section>
          <section>
            <h3>Driver Supply Response and Dynamic Feedback Loops</h3>
            <p>Surge pricing acts as an automated economic feedback loop where price signals stimulate supply rebalancing.</p>
            <CodeBlock language="text" code={`Surge creates a feedback loop:

  High demand -> surge rises -> drivers see high-surge zone on heatmap
  -> drivers drive to that zone -> supply increases -> surge decreases

Measurement: "supply elasticity to surge"
  How many extra drivers appear per 1x increase in surge?
  Typical: 1.5x surge attracts 30% more drivers within 10 minutes
  3.0x surge attracts 100% more drivers within 15 minutes

Driver incentive push notification:
  When zone surge > 2.0x AND duration > 3 minutes:
    Push to drivers within 10 km:
    "High demand in Downtown! Earn 2.3x fares. Estimated $45 for next ride."
    
  Only push if driver is online, not in a ride, and hasn't been pushed in last 15 min
  (prevent notification fatigue)

Surge decay on supply arrival:
  As drivers arrive -> supply increases -> smoothed surge decreases
  Important: decay must be gradual (smoothing factor 0.7)
  If decay is too fast: drivers arrive, surge drops, drivers leave, surge rises again
  (ping-pong effect)`} />
          </section>
        </div>
      ),
    },
  ],
};
