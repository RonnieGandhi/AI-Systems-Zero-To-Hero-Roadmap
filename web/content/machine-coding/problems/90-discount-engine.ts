export const title = "Discount Engine";
export const summary = "Design a discount engine that applies multiple promotion types (percentage off, flat off, free shipping, BOGO) to an order, enforces stacking rules, and atomically tracks usage limits.";
export const category = "Commerce";
export const difficulty = 3;
export const keyFocus = "Stacking Policy, Atomic Usage";
export const content = `# Discount Engine

## Problem statement

Design a discount engine that applies multiple promotion types (percentage off, flat off, free shipping, BOGO) to an order, enforces stacking rules, and atomically tracks usage limits.

## Core entities

- \`Promotion\` with type, value, conditions (min spend, categories), \`StackingGroup\`, usage cap
- \`DiscountStrategy\` per promotion type — polymorphic \`calculate(OrderContext)\`
- \`StackingPolicy\` resolver: EXCLUSIVE (only one), ADDITIVE (all), BEST_DEAL (highest single)
- \`UsageGuard\` with \`Map<promotionId, AtomicInteger>\` for global and per-user limits
- \`DiscountResult\` with breakdown per promotion applied

## Key design decisions

- Compute each applicable promotion independently; then apply stacking policy to select final set
- Final price floored at zero after all discounts
- Atomic usage check-and-decrement: \`counter.get() > 0 && counter.decrementAndGet() >= 0\`

## Interview checklist

1. Evaluate each promotion's applicability against \`OrderContext\`
2. Apply stacking policy: collect eligible set → resolve to applied set
3. Compute total discount from applied set
4. Atomic usage decrement with rollback on payment failure
5. Idempotency: same order ID applying promotions must not double-decrement`;
