export const title = "Game Leaderboard (Min-Heap/Skip List)";
export const summary = "Design a game leaderboard with O(log n) rank updates, efficient top-K queries, nearby-rank window queries, and tie-breaking by timestamp.";
export const category = "Games";
export const difficulty = 3;
export const keyFocus = "Min-Heap / Skip List Logic";
export const content = `# Game Leaderboard (Min-Heap/Skip List)

## Problem statement

Design a game leaderboard with O(log n) rank updates, efficient top-K queries, nearby-rank window queries, and tie-breaking by timestamp.

## Core entities

- \`PlayerScore\` with playerId, score, updatedAt (for tie-breaking)
- \`SkipList\` or \`TreeMap<ScoreKey, PlayerId>\` where \`ScoreKey = (score DESC, timestamp ASC)\`
- \`RankCache\` mapping playerId → current rank (invalidated on update)
- \`LeaderboardService\`: \`updateScore\`, \`getRank\`, \`getTopK\`, \`getWindow(playerId, n)\`

## Key design decisions

- \`TreeMap\` with composite key \`(-score, timestamp)\` gives natural descending score, ascending timestamp tie-break
- \`getRank(playerId)\`: \`tailMap(playerKey).size() + 1\` — O(n) with \`TreeMap\`; O(log n) with skip list order-statistic structure
- Window query: navigate skip list to player's node; take N prev and N next

## Interview checklist

1. Build sorted structure with composite score key
2. Implement O(log n) \`updateScore()\`: remove old, insert new
3. \`getTopK()\` from head of sorted structure
4. \`getRank()\` using order-statistic (or O(n) fallback)
5. \`getWindow(playerId, n)\` returning 2n+1 entries centered on player`;
