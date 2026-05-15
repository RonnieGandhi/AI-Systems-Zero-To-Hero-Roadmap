export const title = "Coupon Management System";
export const summary = "Design a coupon management system supporting creation of percentage/flat/BOGO coupons, applicability rules (min order, category, user segment), stacking policies, and real-time redemption with usage caps.";
export const category = "Commerce";
export const difficulty = 3;
export const keyFocus = "Rule Engine, Stacking Logic";
export const content = `# Coupon Management System

## Problem statement

Design a coupon management system supporting creation of percentage/flat/BOGO coupons, applicability rules (min order, category, user segment), stacking policies, and real-time redemption with usage caps.

## Core entities

- \`Coupon\` with code, \`DiscountType\`, value, expiry, \`ApplicabilityRule\`, usage cap, per-user cap
- \`ApplicabilityRule\`: min-order amount, eligible categories, user segment (new/returning)
- \`RuleEngine\` evaluating a list of predicates against an \`OrderContext\`
- \`StackingPolicy\`: EXCLUSIVE | ADDITIVE | BEST_ONLY
- \`RedemptionService\` validating, applying, and recording usage atomically

## Key design decisions

- **Rule Engine**: each applicability check is a \`Predicate<OrderContext>\` composed with AND logic
- Stacking: collect all applicable coupons, apply policy to select subset, compute total discount
- Atomic usage decrement with per-coupon and per-user counters to prevent over-redemption

## Critical interview points

- Race condition: two checkouts using the last redemption simultaneously — atomic CAS on usage counter
- Idempotency: same checkout ID applying same coupon must not double-count
- Admin rollback: cancelled orders must increment usage counter back

## Interview checklist

1. Model \`Coupon\` with rule predicates
2. Evaluate applicability against \`OrderContext\`
3. Apply stacking policy across applicable coupons
4. Atomic decrement with floor check
5. Rollback redemption on order cancellation`;
