export const diagram1 = `Topic: "user-events"
├── Partition 0: [msg0, msg1, msg2, msg3, msg4, msg5, ...]
│                  ↑ offset 0                ↑ offset 4 (consumer position)
├── Partition 1: [msg0, msg1, msg2, ...]
└── Partition 2: [msg0, msg1, msg2, msg3, ...]`;

export const diagram2 = `Topic "clicks" (10 partitions):
  Partition 0: 1M msg/sec (key: "US" → 50% of traffic)  ← HOT
  Partition 1: 10K msg/sec ("IN")
  Partition 3: 5K msg/sec ("JP")
  ...
  Partition 9: 1K msg/sec ("FI")`;

export const diagram3 = `Partition 0:
  Leader (Broker 1)  ← All writes + reads
  Follower (Broker 2) ← ISR
  Follower (Broker 3) ← ISR`;

export const diagram4 = `Topic "orders" (6 partitions):
  Consumer Group "order-processors":
    Consumer 1 → Partitions 0, 1
    Consumer 2 → Partitions 2, 3
    Consumer 3 → Partitions 4, 5

Max concurrency = partition count (more consumers than partitions → some consumers idle)`;

export const diagram5 = `Before compaction:
  Key: user-123 → name: "Alice"  (offset 0)
  Key: user-124 → name: "Bob"    (offset 1)
  Key: user-123 → name: "Alice S." (offset 2)

After compaction:
  Key: user-123 → name: "Alice S." (latest)
  Key: user-124 → name: "Bob" (latest)`;

