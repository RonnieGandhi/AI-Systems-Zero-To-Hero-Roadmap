export const title = "Notification Service";
export const summary = "Design a multi-channel notification service supporting push, SMS, and email delivery with priority queues, rate limiting, and delivery tracking.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Factory, Multi-channel Dispatch";
export const content = `# Notification Service

## Problem statement

Design a multi-channel notification service supporting push, SMS, and email delivery with priority queues, rate limiting, and delivery tracking.

## Core entities

- \`Notification\` with type, channel, recipient, priority, content
- \`NotificationChannel\` interface: \`PushChannel\`, \`SMSChannel\`, \`EmailChannel\`
- \`NotificationFactory\` resolving channel by \`ChannelType\`
- \`NotificationQueue\` with priority lanes (URGENT, HIGH, NORMAL)
- \`DeliveryTracker\` recording send status and retries

## Key design decisions

- **Factory** resolves channel implementation from notification type
- Per-channel worker pool processes its queue independently to isolate failures
- Exponential backoff retry on channel failure with dead-letter queue after max retries

## Critical interview points

- Deduplication: idempotency key per notification prevents duplicate sends on retry
- Rate limiting per user: N notifications per hour per channel to prevent spam
- Ordered delivery: within same priority, preserve FIFO per recipient

## Interview checklist

1. Model Notification and ChannelType enum
2. Implement channel factory and each channel stub
3. Add priority queue with worker threads per channel
4. Implement retry with exponential backoff
5. Add idempotency check using notification ID store`;
