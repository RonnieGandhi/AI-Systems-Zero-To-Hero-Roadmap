export const title = "Shopping Cart (Guest Merge)";
export const summary = "Design a shopping cart supporting both guest (session-based) and authenticated (account-based) modes, with cart merge on login and conflict resolution when items exist in both carts.";
export const category = "Commerce";
export const difficulty = 2;
export const keyFocus = "Guest vs Logged-in Merge";
export const content = `# Shopping Cart (Guest Merge)

## Problem statement

Design a shopping cart supporting both guest (session-based) and authenticated (account-based) modes, with cart merge on login and conflict resolution when items exist in both carts.

## Core entities

- \`GuestCart\` keyed by \`sessionId\` with \`List<CartItem>\`
- \`UserCart\` keyed by \`userId\` stored in persistent store
- \`CartMergeService\` combining guest and user carts on login
- \`MergePolicy\`: KEEP_GUEST | KEEP_USER | SUM_QUANTITIES | PREFER_HIGHER_QTY

## Key design decisions

- On login: fetch both carts; merge using configured \`MergePolicy\` per item
- Default policy: for same productId, use \`max(guestQty, userQty)\` — preserves highest intent
- After merge: persist merged cart as user cart; delete guest cart

## Interview checklist

1. Store guest cart under sessionId with TTL
2. Store user cart persistently under userId
3. On login, fetch both carts; apply merge policy per product
4. Persist merged cart; clean up session cart
5. Handle edge case: guest added item that is now out of stock — remove and notify`;
