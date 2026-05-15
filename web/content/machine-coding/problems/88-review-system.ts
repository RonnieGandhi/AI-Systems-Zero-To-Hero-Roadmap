export const title = "Review & Rating System";
export const summary = "Design a product review system supporting rating submission, verified-purchase tagging, spam filtering, weighted average computation, and helpful vote ranking.";
export const category = "Commerce";
export const difficulty = 2;
export const keyFocus = "Weighted Average, Spam Filter";
export const content = `# Review & Rating System

## Problem statement

Design a product review system supporting rating submission, verified-purchase tagging, spam filtering, weighted average computation, and helpful vote ranking.

## Core entities

- \`Review\` with userId, productId, rating (1–5), text, isVerifiedPurchase, \`ReviewStatus\`
- \`HelpfulVote\` (reviewer, reviewId, direction: UP/DOWN)
- \`SpamFilter\` checking duplicate text, velocity abuse, and bot signals
- \`RatingAggregator\` computing weighted average (verified purchases weighted higher)
- \`ReviewRanker\` sorting by helpful votes and recency

## Key design decisions

- Weighted average: \`(1.5 × sum_verified + sum_unverified) / (1.5 × count_verified + count_unverified)\`
- Spam filter: reject reviews with > 80% text overlap with existing reviews from same user
- Verified purchase badge: only shown if \`orderId\` confirmed delivered for this user+product

## Interview checklist

1. Accept review; run spam filter before persisting
2. Tag as verified if purchase history confirms delivery
3. Compute weighted aggregate rating; update product rating cache
4. Sort reviews by helpful votes for "Most Helpful" view
5. Discuss sentiment analysis as an additional spam/quality signal`;
