export const title = "Elevator System";
export const summary = "Design an elevator control system for a building with N floors and M elevators, handling concurrent floor requests and minimizing wait time.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "State, Strategy (Dispatching)";
export const content = `# Elevator System

## Problem statement

Design an elevator control system for a building with N floors and M elevators, handling concurrent floor requests and minimizing wait time.

## Core entities

- \`Elevator\` with current floor, direction, and \`ElevatorState\` (IDLE, MOVING_UP, MOVING_DOWN)
- \`Request\` (external hall call with floor + direction, internal cabin call with floor)
- \`ElevatorController\` dispatching requests to elevators
- \`DispatchStrategy\` (SCAN/LOOK, nearest-idle, optimized)

## Key design decisions

- **State pattern** on \`Elevator\`: idle/moving transitions guard invalid commands
- **Strategy pattern** on \`ElevatorController\`: swap SCAN for nearest-idle without touching elevator logic
- Request queues per elevator (min-heap sorted by floor for SCAN)

## Critical interview points

- Concurrent requests: use a thread-safe queue and synchronized state transitions
- Starvation: SCAN can starve top-floor requests — introduce floor-request age limit
- Emergency stop and door-open events as special state transitions

## Interview checklist

1. Clarify number of elevators, floors, and dispatch strategy required
2. Model \`ElevatorState\` transitions
3. Implement \`addRequest\` and \`step()\` for one simulation tick
4. Show strategy swap (SCAN → nearest-idle)
5. Discuss concurrency: simultaneous external and internal calls`;
