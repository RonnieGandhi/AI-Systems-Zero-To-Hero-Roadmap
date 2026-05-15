export const title = "Surge Pricing Engine";
export const summary = "Design a surge pricing engine for a ride-hailing or delivery platform that computes real-time price multipliers per geo-zone based on supply/demand ratio, with caps and gradual ramp-down.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Dynamic Multiplier, Zone-based";
export const content = `# Surge Pricing Engine

## Problem statement

Design a surge pricing engine for a ride-hailing or delivery platform that computes real-time price multipliers per geo-zone based on supply/demand ratio, with caps and gradual ramp-down.

## Core entities

- \`GeoZone\` tiling the city (H3 cell or grid)
- \`SupplyDemandSnapshot\` per zone: activeDrivers, pendingRequests, timestamp
- \`SurgeCalculator\` computing \`multiplier = f(demand/supply)\` with configurable curve
- \`SurgeCache\` storing current multiplier per zone with TTL (refreshed every 30s)
- \`PriceEstimator\` applying zone multiplier to base fare

## Key design decisions

- Multiplier curve: \`1.0 + k × max(0, (demand/supply) - 1.0)\` clamped to \`[1.0, maxMultiplier]\`
- Zone resolution: user pickup falls into a zone cell; that zone's multiplier applies
- Ramp-down: when supply/demand normalizes, multiplier decremented gradually (not instant drop)

## Critical interview points

- Transparency: show user the surge multiplier before confirming booking
- Driver incentive: higher multiplier in a zone attracts drivers — negative feedback loop reduces surge
- Multi-zone trip: use pickup zone's multiplier, not destination

## Interview checklist

1. Compute supply/demand ratio per zone from active driver and request counts
2. Apply surge curve with cap
3. Cache multiplier per zone with 30s refresh
4. Serve multiplier to price estimator at booking time
5. Discuss zone granularity trade-off: fine-grained accuracy vs computation cost`;
