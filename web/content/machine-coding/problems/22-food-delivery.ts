export const title = "Food Delivery (Zomato-lite)";
export const summary = "Design a food delivery platform supporting restaurant search, order placement, real-time driver assignment, and order lifecycle tracking.";
export const category = "Marketplace";
export const difficulty = 4;
export const keyFocus = "Strategy (Driver Assignment)";
export const content = `# Food Delivery (Zomato-lite)

## Problem statement

Design a food delivery platform supporting restaurant search, order placement, real-time driver assignment, and order lifecycle tracking.

## Core entities

- \`Restaurant\`, \`MenuItem\`, \`Order\` with \`OrderStatus\` (PLACED, CONFIRMED, PREPARING, PICKED_UP, DELIVERED)
- \`Driver\` with location, availability status
- \`DeliveryAssignmentStrategy\` (nearest-driver, least-loaded, batch-zone)
- \`OrderTrackingService\` with status push updates

## Key design decisions

- **Strategy pattern** for driver assignment — swap algorithm without touching \`OrderService\`
- Order status is a strict state machine — PREPARING → PLACED is invalid
- Driver location updated via heartbeat and stored in geo-indexed store

## Critical interview points

- Assignment race: two orders assigned to the same available driver simultaneously — atomic availability flip
- Surge hours: dynamic ETA estimation accounting for driver pool availability
- Order cancellation: policy differs by status (free before CONFIRMED, penalty after PICKED_UP)

## Interview checklist

1. Model Order status state machine
2. Implement driver assignment with strategy pattern
3. Handle concurrent assignment with atomic driver-status update
4. Add real-time status tracking with observer notifications
5. Discuss geo-spatial indexing for driver proximity search`;
