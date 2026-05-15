export const title = "E-commerce Cart & Checkout";
export const summary = "Design a shopping cart and checkout system supporting item management, promo code application, tax calculation by jurisdiction, shipping cost estimation, and order placement.";
export const category = "Commerce";
export const difficulty = 3;
export const keyFocus = "Promotion Engine, Tax Logic";
export const content = `# E-commerce Cart & Checkout

## Problem statement

Design a shopping cart and checkout system supporting item management, promo code application, tax calculation by jurisdiction, shipping cost estimation, and order placement.

## Core entities

- \`Cart\` with \`List<CartItem>\` (productId, qty, snapshotPrice)
- \`PromoEngine\` applying promotions (coupon codes, auto-applied percentage off, BOGO)
- \`TaxCalculator\` computing tax by buyer jurisdiction and product tax category
- \`ShippingEstimator\` returning shipping options based on weight, dimensions, destination
- \`OrderService\` converting cart to order atomically

## Key design decisions

- Snapshot pricing on add-to-cart; cart displays snapshot price even if live price changes
- Promo stacking: promotions applied in priority order; final price floored at 0
- Tax: product is tagged with tax category (physical, digital, food); jurisdiction rules map category → rate

## Critical interview points

- Guest vs auth cart: anonymous cart uses session cookie; on login, merge with saved cart (dedup by product)
- Inventory race: product may sell out between add-to-cart and checkout — soft check on add, hard check at order placement
- Price change warning: if live price > snapshot by X%, warn user at checkout before confirming

## Interview checklist

1. Implement \`addItem()\` with snapshot pricing
2. Apply promo codes via \`PromoEngine\` in priority order
3. Compute tax per item using jurisdiction + category rules
4. Inventory hard check at order placement
5. Guest cart merge on login`;
