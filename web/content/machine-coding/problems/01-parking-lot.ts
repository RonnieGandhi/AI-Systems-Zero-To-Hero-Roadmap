export const title = "Parking Lot";
export const summary = "Design a multi-floor parking lot that supports entry/exit gates, spot allocation by vehicle type, ticket generation, fee calculation, and pluggable payment processing.";
export const category = "Utility";
export const difficulty = 2;
export const keyFocus = "Inheritance, Enums, Factory";
export const content = `# Parking Lot

## Problem statement

Design a multi-floor parking lot that supports entry/exit gates, spot allocation by vehicle type, ticket generation, fee calculation, and pluggable payment processing.

## Core entities

- \`ParkingLot\` → \`ParkingFloor\` → \`ParkingSpot\` (TwoWheeler, FourWheeler, LargeVehicle)
- \`Vehicle\` (Motorcycle, Car, Truck) carrying a \`VehicleType\` enum
- \`Ticket\` with entry/exit timestamps and fee
- \`PricingStrategy\` (hourly, per-minute) injected via \`CostCalculator\`
- \`Payment\` (Cash, UPI, CreditCard) resolved by \`PaymentFactory\`
- \`ParkingSpotManager\` — Singleton orchestrator

## Key design decisions

- **Factory** creates the correct spot subtype from enum without client knowledge
- **Strategy** makes pricing swappable without touching entry/exit gate logic
- **Singleton** on \`ParkingSpotManager\` avoids distributed state across gates

## Critical interview points

- Concurrent entry: two vehicles competing for the last same-type spot — use optimistic locking per spot or per-floor mutex
- Avoid O(n) scans: maintain per-type available-count and available-spot queue
- Atomic ticket counter to prevent duplicate ticket numbers across threads

## Interview checklist

1. Clarify vehicle types, multi-floor support, and payment modes
2. Model Ticket → Spot → Vehicle relationship
3. Walk through full entry flow and exit billing flow
4. Swap pricing strategy to show extensibility
5. Discuss thread-safety and scale to 100+ concurrent entries`;
