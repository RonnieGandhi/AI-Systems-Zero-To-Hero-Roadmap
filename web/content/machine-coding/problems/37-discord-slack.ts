export const title = "Discord / Slack (Messaging)";
export const summary = "Design a team messaging platform supporting workspaces, channels, direct messages, real-time message delivery, read receipts, and online presence.";
export const category = "Messaging";
export const difficulty = 4;
export const keyFocus = "Session Management, Pub-Sub";
export const content = `# Discord / Slack (Messaging)

## Problem statement

Design a team messaging platform supporting workspaces, channels, direct messages, real-time message delivery, read receipts, and online presence.

## Core entities

- \`Workspace\` → \`Channel\` (PUBLIC/PRIVATE/DM) → \`Message\`
- \`User\` with active \`Session\` (device + connection handle)
- \`SessionManager\` tracking online users per workspace
- \`MessageBroker\` (pub-sub) routing messages to channel subscribers
- \`ReadReceipt\` tracking last-read message per user per channel
- \`PresenceService\` with heartbeat-based online/away/offline status

## Key design decisions

- **Pub-Sub**: each channel is a topic; connected sessions are subscribers
- Fan-out on write: new message published → all channel subscribers receive push; offline users fetch on reconnect
- Read receipts stored as \`Map<UserId, MessageId>\` per channel — updated lazily on client ack

## Critical interview points

- Message ordering: assign sequence number per channel for global ordering within channel
- Large channels: broadcasting to 10K+ members requires async fan-out queue, not synchronous loop
- Encryption: DM channels should use end-to-end encryption keys per conversation

## Interview checklist

1. Model \`Channel\` subscription with \`SessionManager\` lookup
2. Implement \`sendMessage()\` → publish to channel topic → fan-out to subscribers
3. Handle offline delivery: store undelivered messages, push on reconnect
4. Update read receipt on client scroll/ack
5. Discuss horizontal scaling: shard channels to different broker nodes`;
