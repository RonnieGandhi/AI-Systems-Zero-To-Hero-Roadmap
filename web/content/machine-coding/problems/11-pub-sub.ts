export const title = "Pub-Sub System (Kafka-lite)";
export const summary = "Design an in-process pub-sub message broker supporting topics, multiple consumer groups, at-least-once delivery, and backpressure.";
export const category = "Infrastructure";
export const difficulty = 4;
export const keyFocus = "Observer, Thread-safe Queues";
export const content = `# Pub-Sub System (Kafka-lite)

## Problem statement

Design an in-process pub-sub message broker supporting topics, multiple consumer groups, at-least-once delivery, and backpressure.

## Core entities

- \`Topic\` with ordered \`MessageLog\`
- \`ConsumerGroup\` with per-partition offset tracking
- \`Producer\` publishing to topic partition
- \`Consumer\` polling from a group at its committed offset
- \`Broker\` managing topics and groups

## Key design decisions

- **Observer pattern** for push-based delivery; polling-based for explicit offset control
- Per-consumer-group offset map enables independent replay without message duplication across groups
- \`BlockingQueue\` per partition for thread-safe producer-consumer handoff

## Critical interview points

- Ordering: partition by key to guarantee order within a key, parallelize across partitions
- At-least-once: consumer commits offset only after successful processing
- Backpressure: bounded queue blocks producer when consumer is slow — configure max queue depth

## Interview checklist

1. Model Topic → Partition → MessageLog
2. Implement \`publish()\` and \`poll(group, partition)\`
3. Add offset commit and replay from offset
4. Use \`BlockingQueue\` for thread safety
5. Discuss at-least-once vs exactly-once guarantees`;
