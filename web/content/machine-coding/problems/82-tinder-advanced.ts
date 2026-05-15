export const title = "Tinder Advanced (Elo/Glicko)";
export const summary = "Design the advanced ranking and score update system for a dating app — computing attractiveness scores using Elo/Glicko, personalizing candidate ordering, and managing score decay for inactive users.";
export const category = "Social";
export const difficulty = 4;
export const keyFocus = "Elo/Glicko Scoring";
export const content = `# Tinder Advanced (Elo/Glicko)

## Problem statement

Design the advanced ranking and score update system for a dating app — computing attractiveness scores using Elo/Glicko, personalizing candidate ordering, and managing score decay for inactive users.

## Core entities

- \`UserScore\` with userId, eloRating, glickoRating, ratingDeviation (RD), volatility, lastActiveAt
- \`SwipeOutcome\` (swiper, swipee, result: LIKE/PASS/MATCH)
- \`EloUpdater\` adjusting ratings using \`K × (outcome - expected)\` formula
- \`GlickoUpdater\` computing rating and RD updates using Glicko-2 period aggregation
- \`ScoreDecay\` increasing RD for inactive users to widen uncertainty

## Key design decisions

- Elo: \`expected = 1 / (1 + 10^((Ra-Rb)/400))\`; K-factor higher for new users
- Glicko-2: accounts for rating reliability (RD) and volatility — more accurate than pure Elo
- Score decay: increase RD by time-based formula for users inactive > 7 days

## Interview checklist

1. Implement Elo expected score and post-swipe update
2. Implement Glicko-2 period update (batch swipes per rating period)
3. Candidate ordering: blend Elo score with compatibility signals
4. Apply RD decay for inactive users to widen confidence interval
5. Discuss cold-start: new user with no swipes gets median score and high RD`;
