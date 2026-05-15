export const title = "Cab Sharing (Uber-lite)";
export const summary = "Design a ride-hailing platform supporting ride requests, driver matching by proximity, dynamic pricing, and real-time trip tracking.";
export const category = "Geo";
export const difficulty = 4;
export const keyFocus = "Strategy, Proximity Search";
export const content = `# Cab Sharing (Uber-lite)

## Problem statement

Design a ride-hailing platform supporting ride requests, driver matching by proximity, dynamic pricing, and real-time trip tracking.

## Core entities

- \`Rider\`, \`Driver\` with \`DriverStatus\` (AVAILABLE, ON_TRIP, OFFLINE) and \`Location\`
- \`RideRequest\` with pickup, destination, rider
- \`MatchingService\` finding available drivers within radius
- \`PricingStrategy\` (flat, surge, time-of-day)
- \`Trip\` with status, route, and fare

## Key design decisions

- **Strategy** for pricing: surge pricing activates automatically based on supply/demand ratio
- Driver location stored in geospatial index (conceptually: quadtree or H3 cells)
- Atomic driver status flip: AVAILABLE → ON_TRIP using CAS to prevent double-assignment

## Critical interview points

- Multi-driver response: first driver to accept gets the trip — others receive cancellation
- GPS jitter: smooth location updates with a moving average before proximity queries
- Cancellation penalty: trip state machine must record who cancelled and at what stage

## Interview checklist

1. Model Driver with location and status
2. Implement proximity search (radius query concept)
3. Atomic driver assignment with status CAS
4. Integrate pricing strategy with surge detection
5. Walk through cancellation flow and penalty calculation`;
