export const title = "Auction System";
export const summary = "Design an auction platform handling high-frequency bidding for limited-time auctions, with reserve prices, proxy bidding, last-minute extension, and concurrent bid safety.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Observer, High-freq Bidding";
export const content = `# Auction System

## Problem statement

Design an auction platform handling high-frequency bidding for limited-time auctions, with reserve prices, proxy bidding, last-minute extension, and concurrent bid safety.

## Core entities

- \`Auction\` with item, reserve price, start/end time, and current highest bid
- \`Bid\` with bidder, amount, timestamp
- \`ProxyBid\` with maximum amount (system auto-bids on behalf of user)
- \`AuctionTimer\` with anti-sniping extension (bid in last N minutes extends deadline)
- \`BidProcessor\` validating and atomically recording bids

## Key design decisions

- **Observer**: bid processors notify subscribers (dashboard, notification, analytics) after each accepted bid
- Proxy bidding: when new bid arrives, system auto-outbids proxy holder up to their max — only reveals minimum needed amount
- Atomic CAS on \`currentHighestBid\` prevents concurrent bid race condition

## Critical interview points

- Thundering herd at auction close: many bidders submit simultaneously — serialize via per-auction lock or single-threaded bid processor
- Shill bidding detection: same user bidding against themselves — IP/account correlation
- Reserve not met: auction closes without reserve reached — no sale, notify all bidders

## Interview checklist

1. Model \`Auction\` with current-bid CAS update
2. Implement proxy bidding: auto-increment on incoming bid up to proxy max
3. Anti-sniping: extend deadline if bid placed within last N minutes
4. Notify observers (push dashboard, email) after bid acceptance
5. Handle auction close: reserve check, winner notification, payment initiation`;
