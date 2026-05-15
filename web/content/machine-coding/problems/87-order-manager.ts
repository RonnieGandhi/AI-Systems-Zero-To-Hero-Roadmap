export const title = "Order Manager";
export const summary = "Design an order management system tracking orders through their lifecycle with state transitions, compensation on failure, and event emission for downstream services.";
export const category = "Commerce";
export const difficulty = 2;
export const keyFocus = "State Machine, Event-driven";
export const content = `# Order Manager

## Problem statement

Design an order management system tracking orders through their lifecycle with state transitions, compensation on failure, and event emission for downstream services.

## Core entities

- \`Order\` with orderId, items, \`OrderStatus\` (PLACED, CONFIRMED, PACKED, SHIPPED, DELIVERED, CANCELLED, REFUNDED)
- \`OrderStateMachine\` defining valid transitions
- \`OrderEventPublisher\` emitting domain events (OrderPlaced, OrderShipped, etc.)
- \`CompensationService\` reversing charges and restoring inventory on cancellation/failure
- \`OrderAuditLog\` recording every status transition with actor and timestamp

## Key design decisions

- Strict state machine: only valid transitions allowed; invalid ones throw \`InvalidTransitionException\`
- Event sourcing: audit log doubles as event stream for replaying order history
- Compensation is idempotent: cancelling an already-cancelled order is a no-op

## Interview checklist

1. Define valid state transitions in \`OrderStateMachine\`
2. Apply transition; emit corresponding domain event
3. Persist transition to audit log
4. On cancellation: trigger compensation (refund + inventory restore) as saga
5. Replay audit log to reconstruct order state for debugging`;
