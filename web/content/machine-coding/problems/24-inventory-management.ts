export const title = "Inventory Management";
export const summary = "Design an inventory management system for an e-commerce platform handling stock levels, reservations, concurrent purchases, and restocking with low-stock alerts.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Concurrent Decrements, TTL";
export const content = `# Inventory Management

## Problem statement

Design an inventory management system for an e-commerce platform handling stock levels, reservations, concurrent purchases, and restocking with low-stock alerts.

## Core entities

- \`Product\` with available quantity and reserved quantity
- \`Reservation\` with TTL (held for checkout window)
- \`InventoryService\` with reserve, confirm, release operations
- \`StockAlert\` observer notifying on threshold breach
- \`RestockEvent\` triggering availability notifications to waitlisted buyers

## Key design decisions

- Two-phase inventory: RESERVE (soft hold) → CONFIRM (sold) or RELEASE (timeout/cancel)
- Per-product lock or atomic CAS on \`availableQty\` to prevent overselling
- TTL expiry: background job or lazy expiry on next request

## Critical interview points

- Overselling race: \`read-then-decrement\` must be atomic — use \`UPDATE ... WHERE qty > 0\`
- Flash sale: thousands of concurrent decrements — consider Redis atomic DECR with floor check
- Consistency vs availability: in-memory vs DB-backed depending on durability requirement

## Interview checklist

1. Model available vs reserved quantity
2. Implement \`reserve()\` with atomic decrement
3. Add TTL expiry and background release
4. Trigger low-stock alert via observer
5. Discuss Redis DECR vs DB row-lock trade-offs at scale`;
