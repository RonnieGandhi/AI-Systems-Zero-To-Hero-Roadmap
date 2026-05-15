export const title = "Ride Pooling Logic";
export const summary = "Design the core matching and routing logic for a ride-pooling system — finding compatible rides, computing optimal multi-stop routes, and calculating per-rider fare splits.";
export const category = "Geo";
export const difficulty = 4;
export const keyFocus = "Route Overlap Algorithms";
export const content = `# Ride Pooling Logic

## Problem statement

Design the core matching and routing logic for a ride-pooling system — finding compatible rides, computing optimal multi-stop routes, and calculating per-rider fare splits.

## Core entities

- \`RideRequest\` with pickup, destination, \`maxDetourFactor\`, window
- \`PooledRoute\` with driver, ordered \`Stop\` list (each Stop: type PICKUP/DROPOFF, riderRef, location)
- \`CompatibilityChecker\` verifying detour tolerance for all existing riders when adding a new one
- \`StopInserter\` testing all valid insertion positions for new pickup+dropoff pair
- \`FareSplitter\` prorating by individual segment distance

## Key design decisions

- Compatibility: after tentative insertion, compute new total route distance per existing rider; if \`newDetour/originalDistance > maxDetourFactor\` for any rider → incompatible
- Optimal insertion: enumerate all \`C(existingStops+1, 2)\` positions for (pickup, dropoff); pick min additional distance
- Stop ordering constraint: a rider's dropoff must always appear after their pickup in the stop list

## Critical interview points

- Capacity: driver has K seats; active rider count at any stop must never exceed K
- Time windows: rider's pickup must occur within their requested window — time-aware insertion
- Fare split: base fare computed on direct solo distance; rider pays that adjusted by pool discount

## Interview checklist

1. Model \`PooledRoute\` as ordered stop list with capacity tracking
2. Implement pickup-before-dropoff constraint in insertion
3. Enumerate insertion positions; compute route delta per candidate
4. Check detour constraint for all existing riders per candidate
5. Compute fare split by segment distance contribution`;
