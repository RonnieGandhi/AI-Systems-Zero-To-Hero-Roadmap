export const title = "News Feed Ranker";
export const summary = "Design a news feed ranking system that selects and scores posts from a user's social graph, applies engagement-based ranking signals, and produces a personalized, paginated feed.";
export const category = "Social";
export const difficulty = 3;
export const keyFocus = "Scoring Algorithms";
export const content = `# News Feed Ranker

## Problem statement

Design a news feed ranking system that selects and scores posts from a user's social graph, applies engagement-based ranking signals, and produces a personalized, paginated feed.

## Core entities

- \`Post\` with author, content, timestamp, engagementStats (likes, shares, comments)
- \`FeedCandidate\` wrapping a \`Post\` with a computed \`rankScore\`
- \`SignalExtractor\` computing features: recency, edge weight (closeness to author), engagement rate
- \`RankingModel\` combining features into a score (weighted linear or ML-based)
- \`FeedService\` fetching candidates, scoring, sorting, and applying diversity filters

## Key design decisions

- Candidate generation: fetch posts from followed users in a time window (e.g., last 48h)
- Recency decay: \`score × e^(-λ × ageInHours)\` penalizes old posts
- Diversity: cap posts from any single author at M in the top-K results

## Critical interview points

- Scale: user follows 1000 people, each posting 5/day → 5000 candidates to rank per feed load
- Pre-computation: for inactive users, pre-rank feed offline and cache; update on new posts
- Feedback loop: re-rank after user interacts — push clicked content's author up in edge weight

## Interview checklist

1. Fetch candidate posts from followed-user activity within time window
2. Compute signals: recency decay, engagement rate, author-edge weight
3. Combine signals into rank score (configurable weights)
4. Apply author diversity cap, paginate results
5. Discuss online vs offline ranking and feature freshness trade-offs`;
