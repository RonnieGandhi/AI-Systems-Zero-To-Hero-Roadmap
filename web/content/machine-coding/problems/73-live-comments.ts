export const title = "Live Comments System";
export const summary = "Design a live comment system for streaming events that handles high-volume comment ingestion, orders comments by timestamp, applies moderation filtering, and delivers paginated comment streams to viewers.";
export const category = "Real-time";
export const difficulty = 3;
export const keyFocus = "Buffer Management, Ordering";
export const content = `# Live Comments System

## Problem statement

Design a live comment system for streaming events that handles high-volume comment ingestion, orders comments by timestamp, applies moderation filtering, and delivers paginated comment streams to viewers.

## Core entities

- \`Comment\` with id, streamId, authorId, text, timestamp, \`ModerationStatus\`
- \`CommentBuffer\` per stream: time-ordered deque of recent comments
- \`ModerationFilter\` (keyword blacklist + ML score threshold) marking comments PENDING/APPROVED/REJECTED
- \`CommentBroadcaster\` pushing approved comments to connected viewers
- \`CommentStore\` persisting approved comments for replay on join

## Key design decisions

- Pre-moderation fast path: low-risk comments approved immediately; suspicious queued for review
- Buffer window: maintain last K approved comments in memory for new joiner catch-up
- Ordering: server-assigned sequence number per stream; clients display in sequence order

## Interview checklist

1. Accept comment; run moderation filter synchronously for low-risk
2. Add approved comments to buffer and broadcast to viewers
3. New viewer joins: send buffer catch-up snapshot then live stream
4. Persist approved comments for VOD replay
5. Discuss backpressure when comment rate exceeds moderation capacity`;
