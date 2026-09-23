export const diagramOverview = `
                    Kafka Cluster — Topic "user-events"
       ┌───────────────┐       ┌───────────────┐
       │  Producer A   │       │  Producer B   │
       └───────┬───────┘       └───────┬───────┘
               │                       │
               └───────────┬───────────┘
                           │  hash(partition key) → partition
                           ▼
 ┌─────────────────────────────────────────────────────────────┐
 │ Broker Cluster (Topic split into ordered partitions)        │
 │  ┌───────────────────────────────────────────────────────┐│
 │  │ Partition 0: [0]──►[1]──►[2]──►[3]...   Leader: Broker 1││
 │  ├───────────────────────────────────────────────────────┤│
 │  │ Partition 1: [0]──►[1]──►[2]...         Leader: Broker 2││
 │  ├───────────────────────────────────────────────────────┤│
 │  │ Partition 2: [0]──►[1]...               Leader: Broker 3││
 │  └───────────────────────────────────────────────────────┘│
 │  (Each partition: 1 leader + ISR followers replicate log)   │
 └─────────────────────────┬───────────────────────────────────┘
                           │  consumers poll & commit offsets
             ┌─────────────┴─────────────┐
             ▼                           ▼
 ┌───────────────────────────┐ ┌───────────────────────────┐
 │ Consumer Group "orders"   │ │ Consumer Group "analytics"│
 │  C1 → P0    C2 → P1       │ │  C1 → P0, P1, P2        │
 │  C3 → P2                  │ │  (independent read cursor)│
 └───────────────────────────┘ └───────────────────────────┘`;

export const diagram1 = `
Topic: "user-events"
├── Partition 0: [msg0, msg1, msg2, msg3, msg4, msg5, ...]
│                  ↑ offset 0                ↑ offset 5 (committed)
├── Partition 1: [msg0, msg1, msg2, ...]
└── Partition 2: [msg0, msg1, msg2, msg3, ...]
    Ordering guaranteed only within each partition — not across the topic`;

export const diagram2 = `
Topic "clicks" (10 partitions) — hot-key skew:
  Partition 0: 1M msg/sec  (key "US" → ~50% of traffic)  ◄── HOT
  Partition 1:  10K msg/sec (key "IN")
  Partition 2:   5K msg/sec (key "JP")
  ...
  Partition 9:   1K msg/sec (key "FI")`;

export const diagram3 = `
Partition 0 replication (acks=all waits for ISR):
  Leader   (Broker 1)  ◄── producer writes + consumer reads
  Follower (Broker 2)  ──► ISR (caught up)
  Follower (Broker 3)  ──► ISR (caught up)
  Follower (Broker 4)  ──► out of ISR (lagging — excluded from acks=all quorum)`;

export const diagram4 = `
Topic "orders" (6 partitions) — max parallelism = partition count:
  Consumer Group "order-processors":
    Consumer 1 ──► Partitions 0, 1
    Consumer 2 ──► Partitions 2, 3
    Consumer 3 ──► Partitions 4, 5
  Add Consumer 4 → idle (no unassigned partition left)`;

export const diagram5 = `
Log compaction (key-value / CDC topics — latest state per key):
  Before:
    Key user-123 → name: "Alice"     (offset 0)
    Key user-124 → name: "Bob"       (offset 1)
    Key user-123 → name: "Alice S."  (offset 2)

  After compaction:
    Key user-123 → name: "Alice S."  (latest kept)
    Key user-124 → name: "Bob"       (latest kept)`;

export const diagram6 = `
Consumer group rebalance (consumer joins or crashes):
  Steady state:          Rebalance in progress:       Resumed:
  C1→P0  C2→P1  C3→P2    ALL partitions REVOKED       C1→P0,P1  C2→P2
  (processing)           (stop-the-world pause)       (new assignment)`;
