export const title = "LinkedIn (Social Graph)";
export const summary = "Design a professional social network supporting connection requests, degree-of-separation queries, feed generation, and profile recommendations.";
export const category = "Social";
export const difficulty = 3;
export const keyFocus = "BFS/DFS, Relationship Nodes";
export const content = `# LinkedIn (Social Graph)

## Problem statement

Design a professional social network supporting connection requests, degree-of-separation queries, feed generation, and profile recommendations.

## Core entities

- \`User\` with profile, connections set, and pending requests
- \`ConnectionGraph\` as an adjacency list (\`Map<UserId, Set<UserId>>\`)
- \`ConnectionService\` managing request/accept/reject lifecycle
- \`DegreeOfSeparationService\` using BFS for shortest path
- \`FeedService\` aggregating posts from 1st-degree connections

## Key design decisions

- Adjacency list in memory for small graphs; partition by user hash at scale
- BFS with visited set for degree-of-separation — bidirectional BFS halves search space
- Feed fanout-on-read for most users; fanout-on-write for celebrity accounts (hybrid)

## Critical interview points

- Mutual connection: connection is undirected — add both directions atomically
- Privacy: degree-of-separation respects visibility settings
- Recommendation engine: 2nd-degree connections with highest common-connection count

## Interview checklist

1. Model User and ConnectionGraph as adjacency list
2. Implement connection request → accept flow
3. BFS for 1st, 2nd, 3rd degree queries
4. Generate feed from 1st-degree connection posts
5. Suggest connections via 2nd-degree BFS with mutual count ranking`;
