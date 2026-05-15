export const title = "Price Comparison Engine";
export const summary = "Design a price comparison engine that ingests product prices from multiple retailers, normalizes product entities across sources, detects the same product, and serves the best-price query.";
export const category = "Commerce";
export const difficulty = 2;
export const keyFocus = "Normalization, Entity Matching";
export const content = `# Price Comparison Engine

## Problem statement

Design a price comparison engine that ingests product prices from multiple retailers, normalizes product entities across sources, detects the same product, and serves the best-price query.

## Core entities

- \`RetailerProduct\` with retailerId, rawTitle, price, currency, url
- \`NormalizedProduct\` with canonical productId, cleaned title, brand, model
- \`EntityMatcher\` mapping \`RetailerProduct\` to \`NormalizedProduct\` by title similarity and barcode
- \`PriceIndex\` per \`productId\` → \`List<RetailerPrice>\`
- \`BestPriceService\` returning sorted retailer prices for a product

## Key design decisions

- Normalization: strip retailer-specific suffixes, standardize units, extract brand/model
- Entity matching: exact barcode match first; fuzzy title similarity (Levenshtein) as fallback
- Price staleness: each \`RetailerPrice\` has a \`lastUpdated\` timestamp; stale prices flagged

## Interview checklist

1. Normalize raw title to canonical form
2. Match to existing product by barcode then fuzzy title
3. Create new canonical product if no match found
4. Index price per canonical product; mark stale after N hours
5. Serve sorted price list; filter out stale entries`;
