export const title = "Ad-Serving Engine";
export const summary = "Design a real-time ad serving engine supporting advertiser bid management, second-price auction for slot allocation, targeting filters (geo, device, audience), and impression/click tracking.";
export const category = "Ads";
export const difficulty = 4;
export const keyFocus = "Bid Selection, Auction Logic";
export const content = `# Ad-Serving Engine

## Problem statement

Design a real-time ad serving engine supporting advertiser bid management, second-price auction for slot allocation, targeting filters (geo, device, audience), and impression/click tracking.

## Core entities

- \`AdCampaign\` with budget, targeting criteria, bid per click/impression, \`CampaignStatus\`
- \`AdCreative\` linked to campaign with content and \`CreativeType\`
- \`AdRequest\` with user context (geo, device, audience segments)
- \`TargetingEngine\` filtering eligible ads from the campaign pool
- \`AuctionEngine\` running second-price auction on eligible bid set
- \`BudgetManager\` deducting spend atomically per impression/click

## Key design decisions

- **Second-price auction**: winner pays second-highest bid + \$0.01 — incentivizes honest bidding
- Targeting filters as composable predicates evaluated per ad request
- Budget pacing: divide daily budget into hourly buckets to prevent early exhaustion

## Critical interview points

- Concurrency: multiple ad requests firing simultaneously — atomic budget decrement with floor check
- Frequency capping: same user should not see same ad more than N times/day — per-user per-campaign counter
- Fraud: invalid clicks inflate costs — click validation pipeline (bot detection, duplicate IP)

## Interview checklist

1. Filter eligible ads using targeting predicate composition
2. Run second-price auction on eligible set
3. Record impression, deduct budget atomically
4. Enforce frequency cap per user per campaign
5. Discuss real-time bidding (RTB) and OpenRTB protocol integration`;
