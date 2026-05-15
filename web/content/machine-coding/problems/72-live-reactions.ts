export const title = "Live Reactions System";
export const summary = "Design a live reactions system for streaming events (concerts, sports) handling millions of concurrent emoji reactions per second, aggregating counts in real time, and broadcasting aggregated stats to all viewers.";
export const category = "Real-time";
export const difficulty = 4;
export const keyFocus = "Aggregator, High Write Load";
export const content = `# Live Reactions System

## Problem statement

Design a live reactions system for streaming events (concerts, sports) handling millions of concurrent emoji reactions per second, aggregating counts in real time, and broadcasting aggregated stats to all viewers.

## Core entities

- \`ReactionEvent\` (userId, streamId, emojiType, timestamp)
- \`ReactionBuffer\` per stream: in-memory counter map (\`Map<EmojiType, AtomicLong>\`)
- \`Aggregator\` flushing buffer every N milliseconds to broadcast service
- \`BroadcastService\` pushing aggregated counts to all stream viewers
- \`PersistenceWriter\` writing aggregated counts to time-series store for analytics

## Key design decisions

- Write buffering: don't persist every individual reaction; aggregate in-memory over short windows (100ms)
- Approximate counts acceptable: use sharded counters or probabilistic structures (HyperLogLog for uniques)
- Fan-out: broadcast aggregated snapshot every 500ms to all connected viewers

## Critical interview points

- Hot key: single stream has millions of writers — shard counter by machine, aggregate shards at flush
- Order irrelevance: reactions are commutative — any order produces same total

## Interview checklist

1. Accept reaction events into per-stream in-memory buffer
2. Aggregate counts every 100ms; broadcast snapshot
3. Sharded buffer to avoid single hot-key contention
4. Persist aggregated windows to time-series store
5. Discuss HyperLogLog for unique reactor counts`;
