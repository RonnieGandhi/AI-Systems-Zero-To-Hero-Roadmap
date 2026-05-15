export const title = "Like Count System (Sharded)";
export const summary = "Design a like/reaction count system for high-profile posts that handles extreme write throughput via sharded counters, eventual consistency, and periodic rollup.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Atomic Longs, Sharding";
export const content = `# Like Count System (Sharded)

## Problem statement

Design a like/reaction count system for high-profile posts that handles extreme write throughput via sharded counters, eventual consistency, and periodic rollup.

## Core entities

- \`LikeEvent\` (userId, postId, action: LIKE/UNLIKE)
- \`ShardedCounter\` per postId: \`N\` shards each with an \`AtomicLong\`
- \`CountRollup\` background job summing shards and writing to \`PostStats\`
- \`DeduplicateStore\` preventing the same user liking a post twice (Bloom filter or set)
- \`ReadService\` returning current count (shard sum or cached rollup)

## Key design decisions

- Write to \`hash(userId) % N\` shard — distributes write load N-fold
- Read: sum all N shards for exact count; or return cached rollup with tolerable staleness
- Deduplication: user cannot like twice — check membership before incrementing

## Interview checklist

1. Write like event to shard \`hash(userId) % N\`
2. Deduplication check before incrementing
3. Read: sum shards or return cached rollup
4. Background rollup job persisting aggregate and resetting shards
5. Discuss Redis INCR as production shard implementation`;
