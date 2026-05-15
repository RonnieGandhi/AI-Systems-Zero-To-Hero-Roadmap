export const title = "Distributed ID Generator";
export const summary = "Design a distributed unique ID generation service producing 64-bit k-sortable IDs at high throughput across multiple nodes without coordination.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Snowflake Implementation";
export const content = `# Distributed ID Generator

## Problem statement

Design a distributed unique ID generation service producing 64-bit k-sortable IDs at high throughput across multiple nodes without coordination.

## Core entities

- \`SnowflakeId\`: 1 sign bit + 41 timestamp bits + 10 machine-id bits + 12 sequence bits
- \`IdGenerator\` with machine ID, last timestamp, and sequence counter
- \`ClockProvider\` abstraction for testability and clock skew handling
- \`MachineIdRegistry\` assigning machine IDs from ZooKeeper or config

## Key design decisions

- Timestamp epoch is custom (not Unix epoch) to maximize ID lifespan to ~69 years
- Sequence resets per millisecond — if sequence overflows, spin-wait until next millisecond
- Machine ID assigned at startup — collision if two nodes get same ID

## Critical interview points

- Clock skew: if system clock goes backward, throw exception or wait until last-known timestamp catches up
- Monotonicity: IDs from same generator are monotonically increasing; cross-generator ordering is time-approximate
- Sequence overflow: max 4096 IDs/ms per node — for higher throughput, reduce machine bits and increase sequence bits

## Interview checklist

1. Define 64-bit layout: timestamp / machine-id / sequence
2. Implement \`generateId()\` with sequence increment and millisecond boundary logic
3. Handle clock-backward scenario
4. Explain tradeoff between machine-id bits and sequence bits
5. Compare with UUID v4 (random, not sortable) and database auto-increment (bottleneck)`;
