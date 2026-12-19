import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "H3 resolution 7 cells worldwide", calculation: "2 + 120 x 7^7 cells, each about 5.16 km2", value: "~98.8M" },
  { metric: "Active zones (with activity)", calculation: "Given, a small fraction of the cells that exist", value: "~500K" },
  { metric: "Recalculation frequency", calculation: "Given, the window slides every 60 s", value: "Every 60 s" },
  { metric: "Driver location updates / sec", calculation: "Given, at one ping per driver every 4 s this implies 2M x 4 s = 8M drivers online", value: "2M" },
  { metric: "Ingest bandwidth", calculation: "2M events/s x ~100 bytes", value: "~200 MB/s" },
  { metric: "Ride requests / sec", calculation: "Given as a peak stress target, not a measurement", value: "100K" },
  { metric: "Surge lookups / sec", calculation: "One quote per ride request at peak, and each lookup reads the zone key and the city cap key, so 200K Redis reads/s", value: "100K" },
  { metric: "Redis writes / sec", calculation: "500K zone keys refreshed every 60 s = 500K ÷ 60", value: "~8.3K" },
  { metric: "Redis quote writes / sec", calculation: "One quote:{quote_id} key per quote at the 100K peak", value: "~100K" },
  { metric: "Redis memory, zone keys", calculation: "500K zone hashes x ~200 bytes, before overhead", value: "~100 MB" },
  { metric: "Redis memory, locked quotes", calculation: "100K quotes/s x 120 s TTL = 12M live keys, x ~150 bytes, before overhead", value: "~1.8 GB" },
  { metric: "ClickHouse history / day", calculation: "500K rows/min x 1,440 min = 720M rows, x ~30 bytes", value: "~22 GB raw" },
  { metric: "Kafka retention for driver-locations", calculation: "200 MB/s x 6 h (21,600 s) at a sustained peak, before replication", value: "~4.3 TB" },
];

const surgeApis = `GET /api/v1/surge?lat=37.7749&lng=-122.4194
Response: 200 OK
{
  "zone_id": "872830926cfffff",
  "surge_multiplier": 2.3,
  "quote_id": "q-8f3a",
  "quote_expires_at": "2026-03-14T11:02:00Z",
  "estimated_fare": { "base": 15.00, "surged": 34.50 },
  "message": "Prices are 2.3x due to high demand",
  "updated_at": "2026-03-14T11:00:00Z"
}

GET /api/v1/surge/heatmap?ne_lat=37.82&ne_lng=-122.35&sw_lat=37.70&sw_lng=-122.52
Response: 200 OK
{ "zones": [{ "zone_id": "...", "surge": 2.3, "center": [37.78, -122.41] }, ...] }`;

const redisSurge = `# Current multiplier per zone
surge:{zone_id}:
  type: hash
  example: { multiplier: 2.3, demand: 45, supply: 20, city: "sf", updated_at: ts }
  ttl: 120 seconds # an expired key means the pipeline is stale, so the API returns 1.0x

# Emergency/admin cap, read on every lookup
surge_cap:{city}:
  type: float
  example: 1.0
  ttl: none # manually removed
  read_behavior: "return min(multiplier, cap)"

# Price the rider was shown stays valid for 2 minutes
quote:{quote_id}:
  type: hash
  fields: [zone_id, multiplier, rider_id]
  ttl: 120 seconds`;

const chSurge = `CREATE TABLE surge_history (
    zone_id String, raw_multiplier Float32, multiplier Float32, demand UInt32, supply UInt32,
    timestamp DateTime, date Date MATERIALIZED toDate(timestamp)
) ENGINE = MergeTree() PARTITION BY toYYYYMM(timestamp)
  ORDER BY (zone_id, timestamp);`;

const ftRows = [
  { concern: "Flink pipeline stalls or surge service down", solution: "Redis keys expire after the 120 s TTL and the API returns 1.0x, so it underprices rather than blocking rides" },
  { concern: "Redis unreachable from the Surge API", solution: "The API gives up after a short timeout (under the 10 ms lookup budget) and returns 1.0x with a normal quote" },
  { concern: "Driver location lag", solution: "Alert at 30 s of consumer lag, scale Flink, keep last known driver positions with a decaying weight and widen the zone search radius" },
  { concern: "Emergency events", solution: "Ops run SET surge_cap:{city} 1.0 and the API applies it on the next lookup, so no pipeline run is needed" },
  { concern: "Oscillation", solution: "Exponential smoothing plus ramp limits (up 0.5x and down 0.3x per minute) keep zones from flipping between 3x and 1x" },
  { concern: "Hot downtown cell backs up one Flink task", solution: "Salt the hot cell by driver id or request id, then merge the partial counts in a second stage" },
];

const kafkaEventDesign = `topics:
  driver-locations:
    partitions: 128
    partition_key: res 7 zone id # so a zone's supply events share a Flink task
    retention: 6h # enough to replay after a Flink restore
  ride-requests:
    partition_key: res 7 zone id # same key, so demand and supply meet in one task

consumer: Flink surge-pipeline (single consumer group)
pipeline:
  - "5-min sliding window, 1-min slide"
  - "Count requests and distinct available drivers per H3 zone"
  - "Piecewise surge function, then smoothing, then neighbor blending"
  - "HSET surge:{zone} in Redis (TTL 120s)"

execution_paths:
  sync: "GET /surge?lat=&lng= -> H3 lookup -> Redis GET, under 10ms"
  async: "GPS and ride requests never block surge reads"
  alert: "surge > 5x for > 30 min or supply = 0 in zone"`;

export const content: ProblemContent = {
  slug: "73-surge-pricing-system",
  quickCard: {
    kind: "hld",
    archetype: "A streaming aggregation that precomputes one multiplier per H3 zone, so every fare quote is a single Redis key read and never a calculation.",
    decisions: [
      { choice: "H3 resolution 7 hexagons with neighbor blending", why: "All 6 neighbors are equidistant, and `0.6 * zone + 0.4 * avg(neighbors)` stops one street crossing from jumping 1.0x to 3.0x." },
      { choice: "Flink sliding window, 5 minutes wide, 1 minute slide", why: "A tumbling window resets counters at the boundary, so surge would drop suddenly at 5:00." },
      { choice: "Exponential smoothing with 0.7 old and 0.3 new", why: "Without it surge flips 3x, 1x, 3x as riders cancel and return." },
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
      { what: "Surge spikes during a natural disaster", fix: "Ops run `SET surge_cap:{city} 1.0`. The API takes the lower of zone value and cap on every lookup, so it applies at once." },
      { what: "GPS stream lag undercounts supply", fix: "Alert on Flink lag over 30s, scale Flink, use last-known positions with staleness decay and widen the search radius." },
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
    slug: "73-surge-pricing-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Frame surge as a feedback loop. H3 resolution 7 zones, a Flink job that turns driver pings and ride requests into a per-zone ratio, and a Redis hash with a 120 s TTL that every quote reads. Default to 1.0x on failure.",
      arch50: "Add the numbers and the formula. 2M driver pings per second are reduced to about 500K zone keys refreshed every 60 s over a 5 minute sliding window, a piecewise ratio function capped at 8x, and smoothing with 0.7 old and 0.3 new.",
      arch75: "Go to staff depth with neighbor blending and its cost, a quote lock so the rider pays the price shown, the city cap applied at read time, hot-cell salting for 10x, defenses against drivers gaming supply, and predictive surge as an incentive signal.",
    },
    preamble: {
      prompt:
        "Design the surge pricing system for a ride-hailing app. Every fare quote needs a multiplier for the rider's zone, derived from live supply (available drivers) and demand (ride requests). The system receives about 2M driver location updates per second and serves about 100K quotes per second.",
      clarifyingQuestions: [
        {
          question: "How fine should the zones be, a whole city or hexagonal cells?",
          why: "A city-wide multiplier hides the airport that is short of cars while the suburbs are empty. H3 resolution 7 cells of about 5.16 km2 are local enough for that and large enough to hold a stable sample, which is why about 500K of the roughly 98.8M cells are active at once.",
        },
        {
          question: "How fresh must the multiplier be, and how often does it change?",
          why: "Recomputing every 60 s over a 5 minute window bounds the age of a multiplier at about 2 minutes. Faster updates would chase noise and make drivers drive toward spikes that vanish before they arrive.",
        },
        {
          question: "What should happen to a quote when the surge system is down or stale?",
          why: "Blocking quotes blocks every ride, which costs more than the lost margin. So an expired or unreachable multiplier returns 1.0x, and the design accepts underpricing as the safe failure.",
        },
        {
          question: "Is the price the rider saw guaranteed, and who can cap surge?",
          why: "Showing 2.3x and charging 2.8x destroys trust, so a quote stays valid for 2 minutes. A per-city cap that ops can set to 1.0x applies at read time for emergencies, and regulation in some cities limits surge during declared emergencies.",
        },
      ],
      inScope: [
        "Per-zone supply and demand aggregation from the driver and rider event streams",
        "The multiplier function, smoothing, ramp limits and neighbor blending",
        "The Redis serving path for fare quotes and the driver heatmap",
        "City caps, emergency overrides and the fail-open default",
        "Quote locking so riders pay the price shown",
        "Predictive surge as an extension that feeds driver incentives",
      ],
      outOfScope: [
        "Payment processing and driver payouts",
        "Dispatch, matching and ETA computation",
        "How the base fare is calculated before the multiplier",
        "Training infrastructure for the demand forecast model",
      ],
      assumptions: [
        "2M driver pings per second at one ping per driver every 4 s, which means about 8M drivers online",
        "About 500K active H3 resolution 7 zones, and the 100K ride requests per second and 100K quotes per second are peak stress targets",
        "Quote lookup p99 under 10 ms, and a multiplier no older than 120 s",
        "Only the pipeline recomputes multipliers, and the Surge API stays a stateless reader of Redis",
      ],
    },
    probes: [
      {
        question: "How do you turn 2M driver pings per second into a supply and demand figure per zone?",
        answer:
          "Driver pings and ride requests go to Kafka keyed by the resolution 7 zone id, so one Flink task sees both sides of a zone. A 5 minute sliding window that slides every minute gives demand as the ride requests opened in the zone and supply as the number of distinct drivers whose latest ping says available. Distinct matters. A driver pings every 4 s, so counting pings would inflate supply by about 75x (300 s ÷ 4 s) and surge would never fire. A 10 second watermark tolerates late pings and anything later is dropped. The cost is that supply is a count of drivers seen in the window, so a driver who just accepted a ride still counts until their last available ping ages out.",
        level: "senior",
      },
      {
        question: "What is the multiplier function and why not a straight line?",
        answer:
          "The ratio is requests divided by max(distinct drivers, 1), and zones with fewer than 5 requests in the window stay at 1.0x because small counts are noise. The function is piecewise linear and continuous. Up to ratio 1.0 the multiplier is 1.0. From 1.0 to 1.5 it rises at slope 0.5 to reach 1.25. From 1.5 to 3.0 it rises at slope 1.0 to reach 2.75. Above 3.0 it rises at slope 1.5 and is capped at 8.0, which is reached at ratio 6.5. So a ratio of 2.0 gives 1.75 and a ratio of 4.0 gives 4.25. The gentle slope near balance matters because a ratio of 1.2 on small counts should not charge riders a premium, while the steep top segment is what pulls drivers in during a real shortage. The slopes are tuned per market.",
        level: "senior",
      },
      {
        question: "Why H3 hexagons at resolution 7, and what does neighbor blending cost?",
        answer:
          "A resolution 7 cell is about 5.16 km2 with an edge near 1.41 km, large enough for a stable sample and small enough to separate an airport from nearby streets. Every hexagon has 6 equidistant neighbors (the 12 pentagon cells have 5), while square grid cells have corner neighbors that are farther away than edge neighbors, so a smoothing or ring search treats directions unequally. Without blending, crossing one street can change the price from 1.0x to 3.0x. Blending uses rider_surge = 0.6 x zone + 0.4 x average of the 6 neighbors. The cost is leakage. If an airport zone sits at 4.0x and everything around it at 1.0x, the airport quotes 0.6 x 4.0 + 0.4 x 1.0 = 2.8x and the zone next to it quotes 0.6 x 1.0 + 0.4 x 1.5 = 1.2x. For airports and stadiums I would use their own finer custom zones rather than weaken the blend.",
        level: "senior",
      },
      {
        question: "Why smoothing on top of the window, and what does a rider actually see?",
        answer:
          "Without damping, a spike to 3x makes riders cancel, demand drops, surge falls to 1x, riders return and the cycle repeats every few minutes. The pipeline applies smoothed = 0.7 x previous + 0.3 x new, then limits the change to +0.5x per minute going up and -0.3x per minute going down. If the raw target jumps from 1.0x to 3.0x, the quoted multiplier goes 1.5, 1.95, 2.27 and 2.49 over four minutes, so about three quarters of the way there. The trade-off is that real shortages are priced late and drivers are pulled in a little later. The previous value lives in Flink keyed state, which is checkpointed, so a restart does not reset every zone to 1.0x. Raw and smoothed values both go to ClickHouse so the factors can be tuned against cancellations.",
        level: "senior",
      },
      {
        question: "What happens to quotes when the pipeline or Redis fails, and how does ops stop surge in an emergency?",
        answer:
          "The pipeline refreshes each zone key every 60 s with a 120 s TTL, so two missed refreshes make the key disappear and the Surge API returns 1.0x. If Redis itself is unreachable the API times out well inside its 10 ms budget and also returns 1.0x. Both failures underprice instead of blocking rides. For emergencies the cap is not applied inside the pipeline, because that would take up to a minute to propagate. Ops write surge_cap:{city} = 1.0 and the API reads it with the zone key on every lookup and returns the lower value, so the change is effective on the next quote. The cap has no TTL, so it stays until someone removes it. The cost is one more Redis read per quote, which doubles 100K lookups per second to 200K reads per second.",
        level: "senior",
      },
      {
        question: "A rider sees 2.3x, then taps confirm 90 seconds later when the zone is at 2.8x. What do they pay?",
        answer:
          "They pay 2.3x. The quote response carries a quote_id and a 2 minute expiry, and the multiplier shown is stored under quote:{quote_id} in Redis with a 120 s TTL. The booking request presents the quote_id and the system charges the stored multiplier. After the quote expires the app requests a fresh quote and shows the new price before confirming. The failure mode to name is a rider who refreshes until the price drops, which is accepted because each refresh is still a real current price. The cost is that during a fast rise the platform absorbs up to 2 minutes of underpricing, but the alternative of silently repricing at confirm time breaks the rule that the multiplier is shown before booking.",
        level: "senior",
      },
      {
        question: "Why does a sliding window cost more than a tumbling one, and how do you keep it affordable?",
        answer:
          "A tumbling 5 minute window would reset at the boundary and drop surge suddenly at 5:00, so we use a 5 minute window sliding every minute. In Flink every event belongs to 5 overlapping windows, so 2M pings per second become about 10M window updates per second. The fix is to aggregate each event into a 1 minute pane once and let each sliding result combine the last 5 panes, which keeps the work near 2M updates per second plus a cheap merge once a minute. For supply the pane must keep the set of driver ids, not a count, because distinct drivers do not add across panes. Flink checkpoints state every minute, and after a restart it replays up to a minute from Kafka. That is safe because the Redis write is an idempotent HSET that overwrites the zone, so replays cannot double count.",
        level: "staff",
      },
      {
        question: "What breaks first at 10x traffic, and how do you fix hot cells?",
        answer:
          "At 20M pings per second the first failure is skew. A downtown cell at rush hour gets far more than the 1/128 share per Kafka partition, so one partition and one Flink task fall behind while the rest idle. Consumer lag past 30 s makes supply look low and surge jumps. The fix is salting the hot cells. Supply is split by a hash of the driver id and demand by a hash of the request id, each salt is aggregated in a first stage, and a second stage sums the partials. Salting by driver id is what makes it correct, because a given driver always lands on the same salt and so the distinct counts simply add. A second step is pre-aggregating pings per driver at the Location Service so a stationary driver sends fewer events. I would not stretch the recompute interval for busy zones because that is where freshness matters most.",
        level: "staff",
      },
      {
        question: "Drivers can see the heatmap. How do you stop them from logging off together to cause a surge?",
        answer:
          "Supply is a number that drivers control, so a coordinated logoff makes the ratio spike without any change in demand. The defenses are layered. Smoothing and the +0.5x per minute ramp limit already cap how fast a manipulated zone can climb. On top of that I would watch for correlated exits, for example more than 30% of a zone's drivers going offline within 2 minutes while demand is flat, and hold that zone's multiplier at its previous value until it settles. That threshold is a starting assumption to tune against history in ClickHouse. The trade-off is a false hold during a real event such as a concert ending, so the hold applies only to rises driven by falling supply and never to rises driven by rising demand. Per-driver and per-device anomaly signals feed the same decision offline.",
        level: "staff",
      },
      {
        question: "How would you add predictive surge without losing the reactive loop?",
        answer:
          "A per-zone XGBoost model forecasts demand 15 to 30 minutes ahead from the same hour on past days and weeks, weather, event end times and the current trend. Its output feeds driver incentives and the heatmap, so supply is nudged toward the zone before the spike. It does not set the quoted price directly. The quoted multiplier stays a function of the live ratio, which keeps prices explainable and keeps the system working when the forecast service is down, since the incentive layer then simply stops. If the forecast is right, drivers arrive early, the live ratio never gets extreme and the rider pays a lower multiplier. If it is wrong, drivers wasted some time and the incentive budget is the loss, which is bounded and easy to cap.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: City-wide surge",
        description:
          "One multiplier per city from a coarse requests-to-drivers counter, stored in Redis and read by the ride pricing API. This proves the integration with the quote flow and the fail-open default before any streaming job exists.",
        components: ["Demand and supply counters", "Redis surge store", "Ride pricing API", "City cap"],
        trigger: "Drivers and riders complain that surge does not match local conditions, for example an airport short of cars while the city average looks fine.",
      },
      {
        phase: "Phase 2: H3 zones with a Flink pipeline",
        description:
          "Stream driver pings and ride requests through Kafka into a Flink job that aggregates 500K active zones over a 5 minute window sliding every minute. Add the piecewise function with an 8x cap, smoothing and ramp limits, neighbor blending, the quote lock and the ClickHouse history.",
        components: ["Kafka driver-locations", "Flink aggregator", "H3 indexing", "Quote lock", "ClickHouse surge history", "Driver heatmap API"],
        trigger: "Oscillation complaints, or airport demand bleeding into nearby residential zones that need finer treatment.",
      },
      {
        phase: "Phase 3: Predictive surge, hot-cell salting and controls",
        description:
          "Forecast demand 15 to 30 minutes ahead to drive driver incentives, salt hot cells for 10x traffic, add correlated-logoff detection and a per-market tuning dashboard on top of the ClickHouse history.",
        components: ["Demand forecast model", "Driver incentive push", "Hot-cell salting", "Logoff anomaly hold", "Multi-city tuning dashboard"],
        trigger: "Reactive surge arrives too late, with riders already waiting more than 15 minutes, or Flink consumer lag appears in dense cells.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Surge lookup latency p99",
          target: "< 10 ms",
          rationale: "The lookup sits on every fare quote, and it is two Redis reads at 100K quotes per second, so the budget leaves room for the network hop and the H3 conversion.",
        },
        {
          metric: "Multiplier age",
          target: "< 120 s",
          rationale: "The window slides every 60 s and the Redis TTL is 120 s, so a key that is two refreshes old expires and the API returns 1.0x instead of stale data.",
        },
        {
          metric: "Quote path availability",
          target: "99.99%",
          rationale: "Every ride request quotes a price, and fail-open to 1.0x means a surge outage degrades pricing without blocking rides.",
        },
        {
          metric: "Oscillation rate",
          target: "< 5% of zones rise and fall by more than 0.5x within 5 minutes",
          rationale: "This is the tuning signal for smoothing and the ramp limits, because strong oscillation drives cancellations.",
        },
        {
          metric: "Flink consumer lag",
          target: "< 30 s",
          rationale: "Lag undercounts supply and inflates surge, so crossing 30 s pages the on-call.",
        },
      ],
      incidents: [
        {
          scenario: "A stale 5x multiplier is served after demand dropped",
          detection: "A zone's updated_at is older than 60 s while the key still exists, and riders complain about prices.",
          mitigation: "The 120 s TTL expires the key and the API falls back to 1.0x. Fix the Flink lag, then reset the city cap by hand if it was raised.",
        },
        {
          scenario: "Surge spikes during a natural disaster",
          detection: "Ops alert or social media backlash, or the automatic rule fires when demand is over 10x normal and a news feed reports an emergency.",
          mitigation: "SET surge_cap:{city} 1.0. The API takes the lower of the zone value and the cap on the next lookup, so all zones in the city drop at once. Keep the cap until ops lift it.",
        },
        {
          scenario: "GPS stream lag undercounts supply",
          detection: "Flink consumer lag above 30 s, and surge stuck high while drivers sit idle nearby.",
          mitigation: "Scale Flink, salt the hot cells, use last-known positions with staleness decay and widen the zone search radius temporarily.",
        },
        {
          scenario: "A Redis shard fails",
          detection: "Lookup errors and timeouts for the zones on that shard, with p99 climbing toward 10 ms.",
          mitigation: "The API returns 1.0x for those zones. Fail over to the replica and let the next pipeline tick repopulate keys, which takes at most 60 s.",
        },
      ],
      costDrivers: [
        "Flink compute and checkpoint state for 2M pings per second, which is about 200 MB/s of ingest.",
        "Kafka retention for driver-locations, about 4.3 TB at a sustained peak with 6 hours of retention.",
        "Redis throughput for 200K reads and 100K quote writes per second, while memory is about 100 MB for 500K zone keys plus about 1.8 GB for 12M locked quotes.",
        "ClickHouse history at about 22 GB per day raw, which is the lever for how long tuning data is kept.",
      ],
      multiRegion:
        "Each city or market runs its own independent surge pipeline with no cross-region coupling, because supply and demand in one city never affect another. Redis runs as one cluster per region and the Surge API reads only its local cluster. The ClickHouse history from every market is aggregated into a global dashboard for tuning. The driver heatmap is served from a regional Redis replica and accepts a few seconds of lag.",
    },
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
          <p>Start by confirming the zone granularity and how often the multiplier recalculates, then ask about surge caps, the driver heatmap and whether predictive ML is in scope.</p>
          <ul>
            <li><strong>Dynamic pricing</strong>: Adjust ride prices based on real-time supply (available drivers) and demand (ride requests)</li>
            <li><strong>Geospatial granularity</strong>: A separate surge multiplier per geographic zone (H3 hexagons)</li>
            <li><strong>Real-time computation</strong>: Recalculate every 60 seconds over a 5 minute window</li>
            <li><strong>Surge display</strong>: Show the multiplier before booking confirmation and honor it for 2 minutes</li>
            <li><strong>Surge caps</strong>: A maximum of 8x, plus a per-city emergency cap that ops can set to 1.0x</li>
            <li><strong>Driver incentives</strong>: Show a heatmap of high-surge zones to attract supply</li>
            <li><strong>Predictive surge</strong>: Forecast upcoming demand spikes with ML to position supply early</li>
            <li><strong>Smooth transitions</strong>: Gradual ramp up and down to avoid oscillation</li>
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
          <p>Your interviewer will care most about sub-10 ms surge lookups on every fare quote. Mention smoothing early, because without it surge oscillates and riders game the system.</p>
          <ul>
            <li><strong>Low latency</strong>: Surge lookup in &lt; 10 ms at p99</li>
            <li><strong>Freshness</strong>: A multiplier no older than 120 seconds, which is the Redis TTL</li>
            <li><strong>Scale</strong>: 500K active zones, 100K surge lookups per second and 2M driver GPS updates per second</li>
            <li><strong>Availability</strong>: 99.99%, because every ride request needs a quote, and the system fails open to 1.0x</li>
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
          <p>Run this math before you pick the H3 resolution. The ping rate drives Flink and Kafka sizing, while the lookup rate drives Redis throughput. Memory is a minor constraint here.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            The two inputs that look alike but behave differently are the 2M pings per second and the 100K lookups per second. One ping per driver every 4 s means about 8M drivers online. The pings dominate the cost, since Flink must absorb about 200 MB/s. The lookups read only 500K zone keys that total about 100 MB. The locked quotes are the larger store, because 100K quotes per second each living 120 s means about 12M keys and roughly 1.8 GB before overhead. Even so, Redis is limited by request rate (about 200K reads and 100K quote writes per second) rather than memory. The ride request and lookup rates are peak stress targets and not measurements of any real company.
          </p>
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
            Walk your interviewer through the split between compute and read. The Location Service and Ride Request Service tag each event with its H3 resolution 7 zone and publish it to Kafka. A Flink job keeps a 5 minute window sliding every minute, computes a multiplier per zone, smooths and blends it, and writes one Redis hash per zone with a 120 second TTL. A fare quote is then a lookup of that key and the city cap, never a calculation. The streaming lane is asynchronous and the lookup path is synchronous. For related tracking and dispatch infrastructure, see <Link prefetch={false} href="/system-design/problems/58-realtime-vehicle-tracking" className="content-internal-link">Real-Time Vehicle Tracking System</Link> and <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">Ride-Hailing Service (Uber)</Link>. The streaming principles are in <Link prefetch={false} href="/system-design/core-concepts/20-stream-processing-basics" className="content-internal-link">Stream Processing Basics</Link>.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <p>
            The smoothed multiplier and the previous value both live in Flink keyed state, so Flink never reads Redis. Redis only serves quotes and the heatmap. The Surge API applies the city cap at read time, which is why an emergency override takes effect on the next quote without waiting for a pipeline tick.
          </p>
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
          <p>The pipeline turns the supply and demand counts of a zone into a ratio, maps the ratio to a multiplier with a continuous piecewise function, and then damps the result.</p>
          <p>For each zone (H3 cell, resolution 7, about 5.16 km²), every 60 seconds, demand is the ride requests opened in the zone in the last 5 minutes. Supply is the DISTINCT drivers whose latest ping in the window says available: count drivers, not pings, because a driver pings every 4 s, so 75 pings per window.</p>
          <FormulaList items={[
            { label: "Small counts are noise", formula: String.raw`\mathrm{if\ demand} < 5:\quad \mathrm{surge} = 1.0` },
            { label: "Supply-demand ratio", formula: String.raw`\mathrm{ratio} = \mathrm{demand} / \max(\mathrm{supply}, 1)` },
          ]} />
          <p>The raw multiplier is a piecewise function of the ratio, continuous at every joint:</p>
          <FormulaList items={[
            { label: "ratio ≤ 1.0", formula: String.raw`1.0` },
            { label: "ratio 1.0-1.5", formula: String.raw`1.0 + (\mathrm{ratio} - 1.0) \times 0.5`, note: "1.25 at 1.5" },
            { label: "ratio 1.5-3.0", formula: String.raw`1.25 + (\mathrm{ratio} - 1.5) \times 1.0`, note: "2.75 at 3.0" },
            { label: "ratio > 3.0", formula: String.raw`\min(2.75 + (\mathrm{ratio} - 3.0) \times 1.5,\ 8.0)`, note: "8.0 at ratio 6.5" },
          ]} />
          <p>Smoothing prevents oscillation, then the change is limited to +0.5x per minute up and -0.3x per minute down:</p>
          <Formula>{String.raw`\mathrm{smoothed} = 0.7 \times \mathrm{previous} + 0.3 \times \mathrm{raw}`}</Formula>
          <p>Without smoothing, at T=0 high demand raises surge to 3x, riders cancel, demand drops, and surge falls to 1x. At T=1 riders see 1x, rush back, surge reaches 3x, and the cycle repeats.</p>
          <p>With smoothing, if raw jumps from 1.0 to 3.0, the quoted value goes 1.5, 1.95, 2.27, 2.49 over four minutes. Stable UX.</p>
          <p>
            The supply count is the subtle part. It counts distinct driver ids, so the Flink window keeps a set of ids per zone. Because distinct counts do not add across partial windows, the pipeline must merge sets and not numbers whenever it combines panes or salted partitions.
          </p>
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
          <p>H3 hexagons suit geospatial pricing because every neighbor of a cell is the same distance away. Blending with the neighbors keeps one street crossing from moving the price from 1.0x to 3.0x. See <Link prefetch={false} href="/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2" className="content-internal-link">Geospatial Indexing: Geohash, Quadtree, S2 and H3</Link> for the resolution table.</p>
          <p>Grid squares have corner neighbors that are farther away than edge neighbors. H3 hexagons have all 6 neighbors equidistant, while the 12 pentagon cells have 5.</p>
          <ul>
            <li><strong>Resolution 7</strong> (about 5.2 km², about 1.41 km edge): surge zones.</li>
            <li><strong>Resolution 9</strong> (about 0.1 km², about 200 m edge): precise driver matching.</li>
          </ul>
          <p>Boundary blending uses neighbors from H3 <code>gridDisk(1)</code>, with missing neighbors counting as 1.0:</p>
          <Formula>{String.raw`\mathrm{rider\_surge} = 0.6 \times \mathrm{zone\_surge} + 0.4 \times \mathrm{avg}(\mathrm{neighbor\_surges})`}</Formula>
          <p>For example, with an airport zone at 4.0x and all neighbors at 1.0x:</p>
          <FormulaList items={[
            { label: "Airport quotes", formula: String.raw`0.6 \times 4.0 + 0.4 \times 1.0 = 2.8\mathrm{x}` },
            { label: "Next-door zone", formula: String.raw`0.6 \times 1.0 + 0.4 \times ((4.0 + 5 \times 1.0) / 6) = 1.2\mathrm{x}` },
          ]} />
          <p>
            Blending runs as a last Flink step per city and per minute. All 500K zone values fit in a few megabytes of memory, so one task per city can hold the full tick. The cost of blending is visible in the example above. It lowers the surge at the real hotspot and raises it next door, so airports and stadiums get their own finer custom zones instead.
          </p>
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
          <p>Predictive surge is a staff-level extension. It positions driver incentives ahead of demand spikes so that the live multiplier stays manageable for riders.</p>
          <p>Features are historical demand (same hour/day/week), weather, events (concert end time), real-time trend (demand increasing?), and time of day.</p>
          <p>The model is XGBoost per zone with a prediction horizon of 15-30 min. For the use case &quot;Zone X will have 3x surge in 15 min&quot;, show drivers an incentive to head there.</p>
          <p>Supply arrives BEFORE the demand spike, so the live ratio stays lower and UX is better.</p>
          <p>
            The forecast feeds incentives and the heatmap and never sets the quoted price directly. The multiplier stays a function of the live ratio, so prices stay explainable and the system keeps working when the forecast service is down.
          </p>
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
          <p>The window type decides what a rider sees at the boundary. Counters that reset at a fixed minute mark cause sudden price drops.</p>
          <p>A tumbling window (5 min) resets counts every 5 min. At minute 4:59 surge is high. At minute 5:00 the counter resets to 0 and surge drops to 1x. Sudden drops at window boundaries create bad UX.</p>
          <p>A sliding window (5 min window, 1 min slide) covers the LAST 5 minutes at any given second. Every 1 minute Flink re-evaluates with updated counts, with no sudden resets and smooth, continuous surge updates.</p>
          <p>The cost is that every event belongs to 5 overlapping windows, so 2M pings/s would become about 10M window updates/s. Aggregate into 1-minute panes once and combine the last 5 panes at each slide. Supply panes keep sets of driver ids.</p>
          <p>Implementation in Flink, with requests and driver pings unioned into one keyed stream:</p>
          <CodeBlock language="java" code={`DataStream<ZoneEvent> events = rideRequests.union(driverPings);
events
  .keyBy(event -> event.zoneId)
  .window(SlidingEventTimeWindows.of(
      Time.minutes(5), Time.minutes(1)))
  .aggregate(new DemandSupplyAggregator())
  .map(new SurgeCalculator())
  .addSink(new RedisSink());`} />
          <p>The watermark strategy allows 10-second out-of-orderness for late GPS events. Events arriving &gt; 10 seconds late are dropped, which is acceptable for surge accuracy.</p>
          <p>For recovery, checkpoint every minute. A restart replays up to a minute from Kafka. The Redis write is an idempotent HSET, so a replay overwrites and never double counts.</p>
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
          <p>Two lightweight endpoints cover fare quoting and the driver heatmap. The quote response carries a quote_id and expiry so the booking charges the multiplier the rider was shown.</p>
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
            <p>The serving store holds one small hash per active zone, the per-city cap and the locked quotes.</p>
            <CodeBlock language="yaml" code={redisSurge} />
            <h4>ClickHouse: Historical Surge</h4>
            <p>The warehouse keeps raw and smoothed multipliers per zone and minute for tuning and for training the forecast model.</p>
            <CodeBlock language="sql" code={chSurge} />
            <h4>Event Bus Design (Kafka)</h4>
            <p>Both input topics use the same zone key so demand and supply for a zone land in the same Flink task.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
                  <li>H3 hex zones (~5.2 km²) with neighbor blending (6 min)</li>
                  <li>Surge = f(demand/supply) with exponential smoothing (5 min)</li>
                  <li>Pipeline: requests and heartbeats go to Flink, which writes the Redis multiplier (5 min)</li>
                  <li>Show multiplier before booking with wait-and-save (4 min)</li>
                </ul>
              </li>
              <li>Frame surge as a supply-demand feedback loop rather than price gouging, explaining how the multiplier attracts drivers and dampens rider demand.</li>
              <li>Walk through H3 hex zones (resolution 7, about 5.2 km²) with neighbor blending to avoid cliff-edge pricing at zone boundaries.</li>
              <li>Explain the ratio: surge = f(demand/supply) with exponential smoothing (0.3 weight on the new value) to prevent ping-pong oscillation.</li>
              <li>Cover the real-time pipeline: ride requests and driver heartbeats feed Flink windowed aggregation, which then produces the current multiplier per zone in Redis.</li>
              <li>Mention transparency: show the multiplier before booking, honor it for 2 minutes, and offer a &quot;wait and save&quot; estimate when surge is decaying.</li>
              <li>Discuss ethical guardrails: auto-cap at 1.0x during detected emergencies, manual ops override, and per-city caps because some places restrict surge during declared emergencies.</li>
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
            <p>Surge pricing balances revenue optimization with rider trust, so it needs caps, smoothing and emergency exemptions during crises.</p>
            <p>During emergencies such as a hurricane or attack, auto-detection checks demand &gt; 10x normal AND a news API reporting an emergency, then caps surge at 1.0x. As a manual override, ops can cap any city instantly because the API applies the cap at read time. Some cities restrict surge during declared emergencies, so the cap is per city.</p>
            <p>For transparency, show surge BEFORE booking so the rider chooses to accept or wait. Lock the shown multiplier for 2 minutes through the <code>quote_id</code>. Offer a &quot;wait and save&quot; option such as &quot;Surge likely to decrease in ~10 minutes&quot;, and show the fare estimate with surge prominently, with no surprise at the end.</p>
            <p>Surge is necessary because it incentivizes drivers to high-demand areas (supply response) and reduces demand as riders who can wait do wait. Without surge, high-demand periods have ZERO drivers, which is worse for everyone.</p>
          </section>
          <section>
            <h3>Geospatial Resolution: Zone Size Trade-offs</h3>
            <p>The H3 resolution balances how local the price is against how stable the sample is.</p>
            <ContentTable
              headers={["Zone size", "Advantages", "Trade-offs"]}
              rows={[
                { size: "Large zones (resolution 6, about 36 km²)", advantages: "More data points per zone -> more accurate demand/supply estimate", tradeoffs: "Masks hyperlocal demand (airport vs nearby residential)" },
                { size: "Small zones (resolution 8, about 0.74 km²)", advantages: "Precise surge reflecting local conditions", tradeoffs: "Fewer data points produce noisy, unreliable estimates. The surge boundary problem means crossing one street changes price" },
              ]}
            />
            <p>The sweet spot is H3 resolution 7 (about 5.2 km²) with neighbor blending. For airports and stadiums, use resolution 8 (about 0.74 km²) custom zones.</p>
          </section>
          <section>
            <h3>Driver Supply Response and Dynamic Feedback Loops</h3>
            <p>Surge pricing acts as an automated economic feedback loop where price signals stimulate supply rebalancing.</p>
            <p>Surge creates a feedback loop: high demand raises surge, drivers see the high-surge zone on the heatmap and drive there, supply increases, and surge decreases.</p>
            <p>Measure &quot;supply elasticity to surge&quot;: how many extra drivers appear per 1x increase in surge? Measure it per market from the ClickHouse history and tune the incentive budget from it.</p>
            <p>For driver incentive push notifications, when zone surge &gt; 2.0x AND duration &gt; 3 minutes, push to drivers within 10 km: &quot;High demand in Downtown! Earn 2.3x fares. Estimated $45 for next ride.&quot; Only push if the driver is online, not in a ride, and hasn&apos;t been pushed in the last 15 min, preventing notification fatigue.</p>
            <p>As drivers arrive, supply increases and smoothed surge decreases. Decay must be gradual (smoothing 0.7 old, down-ramp 0.3x per minute). If decay is too fast, drivers arrive, surge drops, drivers leave, and surge rises again: the ping-pong effect.</p>
            <p>As a gaming guard, if more than 30% of a zone&apos;s drivers go offline within 2 minutes while demand is flat, hold the zone&apos;s previous multiplier. The threshold is an assumption to tune.</p>
          </section>
        </div>
      ),
    },
  ],
};
