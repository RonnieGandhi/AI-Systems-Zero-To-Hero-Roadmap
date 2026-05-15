export const title = "Inventory Management (Advanced)";
export const summary = "Design an advanced inventory system supporting distributed stock across multiple warehouses, overbooking with configurable buffer, global vs local allocation, and real-time low-stock alerts.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Overbooking, Global State";
export const content = `# Inventory Management (Advanced)

## Problem statement

Design an advanced inventory system supporting distributed stock across multiple warehouses, overbooking with configurable buffer, global vs local allocation, and real-time low-stock alerts.

## Core entities

- \`Warehouse\` with location and \`Map<SKU, StockLevel>\` (available, reserved, damaged)
- \`GlobalInventoryView\` aggregating stock across all warehouses per SKU
- \`AllocationEngine\` deciding which warehouse(s) fulfill an order (proximity, stock level)
- \`OverbookingPolicy\` allowing N% buffer beyond physical stock (airline-style)
- \`StockAlert\` firing when available drops below threshold

## Key design decisions

- Global allocation: order may be split across warehouses if single location insufficient
- Overbooking buffer: allows \`stock × (1 + buffer%)\` reservations — excess fulfilled via expedited restock
- Atomic multi-warehouse reservation: reserve from warehouse A and B in a single logical transaction using a two-phase approach

## Interview checklist

1. Model per-warehouse stock with available/reserved split
2. Implement \`allocate(sku, qty)\` selecting optimal warehouse(s)
3. Apply overbooking buffer in reservation logic
4. Propagate low-stock alert when threshold crossed
5. Handle warehouse outage: fail-over allocation to nearest alternative`;
