import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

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



const commonApiErrors = buildApiErrorsForProblem("73-surge-pricing-system");
export const content: ProblemContent = {
  slug: "73-surge-pricing-system",
  title: "Design a Surge Pricing System like Uber or Lyft",
  order: 73,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Surge lookup per zone in &lt; 10 ms</li>
          <li><strong>Freshness</strong>: Current conditions reflected within 2 minutes</li>
          <li><strong>Scale</strong>: 500K active zones, 100K surge lookups/sec, 2M driver GPS/sec</li>
          <li><strong>Availability</strong>: 99.99%: in critical path for every ride request</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: <CapacityTable rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: <AsciiDiagram diagram={architectureAscii} />,
    },
    {
      type: "component-deep-dive",
      title: "Surge Calculation Algorithm",
      icon: "⇌",
      content: (
        <CodeBlock code={`For each zone (H3 cell, resolution 7 ~ 5.16 km^2), every 60 seconds:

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
      ),
    },
    {
      type: "component-deep-dive",
      title: "H3 Hexagons & Boundary Blending",
      icon: "⇌",
      content: (
        <CodeBlock code={`Grid squares: corner cells have different distances from center than edges.
H3 hexagons: all 6 neighbors equidistant. Better circle approximation.
  Resolution 7 (~5 km^2): surge zones
  Resolution 9 (~175m): precise driver matching

Boundary blending:
  rider_surge = 0.6 * zone_surge + 0.4 * avg(neighbor_surges)
  Prevents hard surge boundaries (crossing one street changes price dramatically).`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Predictive Surge (ML)",
      icon: "⇌",
      content: (
        <CodeBlock code={`Features: historical demand (same hour/day/week), weather, events (concert end time),
real-time trend (demand increasing?), time of day.

Model: XGBoost per-zone. Prediction horizon: 15-30 min.
Use case: "Zone X will have 3x surge in 15 min" -> show drivers incentive to head there.
Result: supply arrives BEFORE demand spike -> surge is lower -> better UX for everyone.`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Flink Window Semantics",
      icon: "⇌",
      content: (
        <CodeBlock code={`Tumbling window (5 min): counts reset every 5 min.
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
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: <CodeBlock code={surgeApis} />,
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <>
          <h4>Redis: Current Surge</h4>
          <CodeBlock code={redisSurge} />
          <h4>ClickHouse: Historical Surge</h4>
          <CodeBlock code={chSurge} />
        </>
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
              <li>Frame surge as a supply-demand feedback loop, not price gouging — explain how multiplier attracts drivers and dampens rider demand.</li>
              <li>Walk through H3 hex zones (resolution 7, ~5 km²) with neighbor blending to avoid cliff-edge pricing at zone boundaries.</li>
              <li>Explain the ratio: surge = f(demand/supply) with exponential smoothing (α ≈ 0.3) to prevent ping-pong oscillation.</li>
              <li>Cover real-time pipeline: ride requests + driver heartbeats → Flink windowed aggregation → Redis current multiplier per zone.</li>
              <li>Mention transparency: show multiplier before booking with a "wait and save" estimate when surge is decaying.</li>
              <li>Discuss ethical guardrails: auto-cap at 1.0× during detected emergencies, manual ops override, regulatory caps (NYC 2.5×).</li>
              <li>Common pitfall: updating surge instantly on every request — drivers chase a spike that vanishes before they arrive, causing supply whiplash.</li>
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
        <>
          <h4>Ethical Considerations</h4>
          <CodeBlock code={`Surge during emergencies (hurricane, attack):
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
          <h4>Zone Size Trade-off</h4>
          <CodeBlock code={`Large zones (10 km^2):
  ✓ More data points per zone -> more accurate demand/supply estimate
  ✗ Masks hyperlocal demand (airport vs nearby residential)

Small zones (0.5 km^2):
  ✓ Precise surge reflecting local conditions
  ✗ Fewer data points -> noisy, unreliable estimates
  ✗ "Surge boundary" problem: crossing one street changes price

Sweet spot: H3 resolution 7 (~5 km^2) with neighbor blending.
For airports/stadiums: use resolution 8 (~1 km^2) custom zones.`} />
          <h4>Driver Supply Response: Feedback Loop</h4>
          <CodeBlock code={`Surge creates a feedback loop:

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
        </>
      ),
    },
  ],
};
