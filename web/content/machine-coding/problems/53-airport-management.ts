export const title = "Airport Management System";
export const summary = "Design an airport management system supporting flight scheduling, gate assignment, baggage belt allocation, and ground crew dispatch with conflict detection.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Resource Allocation (Gates)";
export const content = `# Airport Management System

## Problem statement

Design an airport management system supporting flight scheduling, gate assignment, baggage belt allocation, and ground crew dispatch with conflict detection.

## Core entities

- \`Flight\` with scheduled arrival/departure, aircraft type, status
- \`Gate\` with terminal, compatible aircraft types, and \`GateSchedule\`
- \`BaggageBelt\` with capacity and assigned flights
- \`GateAssignmentService\` allocating gates to flights with conflict detection
- \`GroundCrewDispatcher\` assigning crew to arriving/departing flights

## Key design decisions

- Gate assignment: treat as an interval scheduling problem — gate is free between [prev departure + turnaround, next arrival)
- Conflict detection: two flights share a gate if their occupation intervals overlap
- Aircraft compatibility: gate must support the aircraft type (wingspan, jet bridge size)

## Critical interview points

- Delay cascade: incoming flight delay shifts gate occupation, potentially conflicting with next assigned flight
- Priority: international flights may have priority gate access over domestic
- Real-time updates: ATC sends flight status events; gate assignments must be reactive to delays/cancellations

## Interview checklist

1. Model \`GateSchedule\` as a list of non-overlapping \`Occupation\` intervals
2. Implement gate search: find a compatible gate with no schedule conflict for a given window
3. Handle delay: shift occupation window, detect conflicts, trigger reassignment
4. Dispatch ground crew based on flight type and turnaround time
5. Discuss event-driven architecture for real-time flight status propagation`;
