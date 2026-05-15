export const title = "ETA Calculator";
export const summary = "Design an ETA calculation service that computes estimated travel time using a road graph with live traffic weights, supports re-computation on route deviation, and handles multiple transport modes.";
export const category = "Geo";
export const difficulty = 4;
export const keyFocus = "Dijkstra with Live Weights";
export const content = `# ETA Calculator

## Problem statement

Design an ETA calculation service that computes estimated travel time using a road graph with live traffic weights, supports re-computation on route deviation, and handles multiple transport modes.

## Core entities

- \`RoadGraph\`: \`Map<NodeId, List<Edge>>\` where \`Edge\` has target, base travel time, \`live_multiplier\`
- \`TrafficLayer\` updating \`live_multiplier\` per edge based on real-time speed data
- \`ETAEngine\` running Dijkstra (or A*) on the weighted graph
- \`RouteMonitor\` detecting user deviation from planned route and triggering re-route
- \`TransportMode\` enum (CAR, BIKE, WALKING) with mode-specific edge filters and speed factors

## Key design decisions

- Edge weight: \`base_time × live_multiplier\` — live data makes weights dynamic
- A* heuristic: Haversine distance / max speed — guides search toward destination efficiently
- Re-route trigger: if user's GPS deviates > 50m from planned route for > 10 seconds

## Interview checklist

1. Build \`RoadGraph\` from node/edge data
2. Implement Dijkstra on dynamic weights; return shortest-time path
3. Update edge live_multiplier from traffic feed
4. Detect route deviation and trigger incremental re-route
5. Apply transport mode filter (e.g., bikes can't use highways)`;
