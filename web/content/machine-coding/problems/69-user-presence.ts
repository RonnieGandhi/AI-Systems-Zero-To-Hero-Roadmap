export const title = "User Presence System";
export const summary = "Design a user presence system tracking online/away/offline status via heartbeats, broadcasting status changes to relevant subscribers, and handling network partitions gracefully.";
export const category = "Messaging";
export const difficulty = 3;
export const keyFocus = "Heartbeat, Map State";
export const content = `# User Presence System

## Problem statement

Design a user presence system tracking online/away/offline status via heartbeats, broadcasting status changes to relevant subscribers, and handling network partitions gracefully.

## Core entities

- \`UserPresence\` with userId, \`PresenceStatus\` (ONLINE, AWAY, OFFLINE), lastHeartbeat, deviceList
- \`HeartbeatReceiver\` updating \`lastHeartbeat\` timestamp per user
- \`PresenceStore\` (\`Map<userId, UserPresence>\`) in-memory with TTL eviction
- \`PresenceBroadcaster\` notifying subscribers (friends, rooms) of status changes
- \`SubscriptionManager\` tracking who cares about a given user's presence

## Key design decisions

- Heartbeat TTL: if no heartbeat in N seconds, status transitions to AWAY; after M seconds, OFFLINE
- Change detection: compare new inferred status to stored status; only broadcast on change
- Fan-out: user presence change → notify all subscribers — async to avoid blocking heartbeat path

## Interview checklist

1. Accept heartbeats; update \`lastHeartbeat\` in presence store
2. Background job evicts stale entries and infers AWAY/OFFLINE
3. Detect status change; publish to subscriber list
4. Subscribers register/unregister via pub-sub pattern
5. Discuss at-scale presence with Redis TTL keys per user`;
