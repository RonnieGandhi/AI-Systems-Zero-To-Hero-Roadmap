export const title = "Follower / Following System";
export const summary = "Design a follower/following system supporting asymmetric relationships (follow without approval), mutual follow detection, follower/following counts, and efficient feed candidate lookup.";
export const category = "Social";
export const difficulty = 2;
export const keyFocus = "Asymmetric Relation Modeling";
export const content = `# Follower / Following System

## Problem statement

Design a follower/following system supporting asymmetric relationships (follow without approval), mutual follow detection, follower/following counts, and efficient feed candidate lookup.

## Core entities

- \`FollowRelation\` (followerId, followeeId, createdAt)
- \`FollowStore\` with \`Map<userId, Set<userId>>\` for followers and followees per user
- \`FollowService\` with follow, unfollow, isFollowing, getMutuals operations
- \`CountCache\` maintaining follower/following counts with atomic increment/decrement

## Key design decisions

- Asymmetric: A follows B does not imply B follows A — store two separate adjacency sets
- Mutual follow: \`isFollowing(A, B) && isFollowing(B, A)\` — enables direct messaging unlock
- Count cache: maintain counts separately to avoid \`Set.size()\` on large follower sets

## Interview checklist

1. \`follow(followerId, followeeId)\`: insert into both adjacency sets atomically
2. \`unfollow()\`: remove from both sets
3. \`getMutuals(userId)\`: intersection of followees and followers
4. Maintain follower/following count cache with atomic updates
5. Discuss celebrity problem: 100M followers — fan-out on read for timelines`;
