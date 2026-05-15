export const title = "CAP Theorem and Consistency Models";
export const summary = "| | |";
export const content = `# CAP Theorem and Consistency Models

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | Critical — this is the mental model behind nearly every distributed system trade-off |
| **Prerequisites** | SQL vs NoSQL (06), Replication & Failover (08) |
| **Taught in** | KV Store, Distributed Cache, Chat, News Feed, Payment, Stock Exchange, Consensus, Blob Storage, every problem involving distributed state |

## Why Interviewers Ask This

CAP is the most frequently misunderstood concept in system design. Junior candidates quote "choose two." Senior candidates understand it's about partition behavior specifically. Staff candidates can map any feature to where it sits on the consistency spectrum and explain what end users experience during a partition. The question is never just about CAP — it's about your ability to reason about failure.

## What CAP Actually Means

CAP states: **during a network partition**, a distributed system must choose between consistency and availability. You cannot guarantee both simultaneously when the network is split.

**The critical nuance**: CAP is about partition behavior only. During normal operation (no partition), you CAN have both C and A.

| Property | Definition | Counter-example |
|---|---|---|
| **Consistency (C)** | Every read sees the latest write (linearizability). All nodes agree on the same value at the same logical time. | Reading a balance of \$100 when the latest write was \$150 (stale read) |
| **Availability (A)** | Every request to a non-failing node receives a non-error response (not necessarily the latest data). | The system returns "503 Service Unavailable" because it can't reach the primary |
| **Partition Tolerance (P)** | The system continues operating despite arbitrary message loss between nodes. | Two datacenters lose connectivity but users in each expect service |

**Why P is mandatory in practice**: Networks fail. Between datacenters, between racks, between processes. You cannot "choose not to have partitions." Therefore, practical design is about CP vs AP — what do you sacrifice during a partition?

### During a Partition: CP vs AP

**CP (Consistent + Partition-tolerant)**:
- Sacrifice availability during partition
- Block writes until quorum is re-established
- Users may see errors or timeouts
- Example: HBase, ZooKeeper, etcd, MongoDB (strong consistency config)

**AP (Available + Partition-tolerant)**:
- Sacrifice linearizability during partition
- Accept writes on both sides; reconcile later
- Users always get a response (potentially stale)
- Example: Cassandra (eventual), DynamoDB (eventual), Riak

## Consistency Models Spectrum (Beyond Binary CAP)

CAP is binary during partition. But consistency in practice is a spectrum of guarantees:

| Model | Guarantee | When to Use | Example System |
|---|---|---|---|
| **Strict Serializability** | Transactions appear to execute in a total order, consistent with real-time ordering | Financial ledgers, stock exchanges | Spanner, CockroachDB (serializable mode) |
| **Linearizability** | Every read sees the latest write; operations appear instantaneous | Distributed locks, leader election, inventory decrement | etcd, ZooKeeper, DynamoDB (strong consistency mode) |
| **Sequential Consistency** | Operations appear in program order, but no real-time guarantee | Less common; weaker than linearizability | Some older shared-memory systems |
| **Causal Consistency** | Happens-before relationships preserved; concurrent operations can be seen in any order | Social media comments, collaborative editing | MongoDB (causal consistency sessions), DynamoDB |
| **Read-Your-Writes** | User always sees their own recent writes (even if others don't) | User profile updates, shopping cart | MongoDB (primary read preference), DynamoDB (consistent read) |
| **Monotonic Reads** | User never sees data go backwards in time (time only moves forward from their perspective) | Feeds, notifications | Most eventually consistent systems |
| **Eventual Consistency** | If no new writes, eventually all replicas converge to the same value | View counts, like counts, analytics | Cassandra, DynamoDB (default), Riak |

## Practical Guide: Choosing Consistency per Feature

Not every feature in your system needs strong consistency. The skill is assigning different consistency levels to different operations:

| System | Strong Consistency | Eventual Consistency |
|---|---|---|
| **Payment** | Balance deduction, order creation | Transaction history display, receipt email |
| **Chat** | Message write (the sender sees their own message) | Message delivery to other participants (acceptable at 200ms delay) |
| **Ride Hailing** | Driver accepts trip (exactly-one assignment) | ETA display, driver location updates |
| **Social Feed** | Post creation (author sees it immediately) | Follower news feeds (eventual is fine) |
| **Ecommerce** | Inventory reservation, order placement | Product review count, "people also bought" |

## How to Discuss CAP in an Interview

1. **Don't say "we'll choose AP/CP."** That's too binary and shows shallow understanding.
2. **Say**: "During normal operation, we maintain both consistency and availability. During a partition, this specific subsystem will [choose CP/AP] because [user-visible impact]."
3. **Give the user-facing consequence**: "If the regions lose connectivity, users in one region won't see messages from the other region until the partition heals. However, each region remains fully operational for its local users. This is an acceptable degradation for a chat system."
4. **Discuss the reconciliation strategy**: "After the partition heals, we use last-write-wins with vector clocks for conflicting updates, or a CRDT-based approach for collaborative editing."

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| "You choose two out of three" | CAP is about partition behavior; not a constant trade-off | Explain: "During normal operation we have C+A. During partition we sacrifice one." |
| Treating eventual consistency as random | It's not random — it's convergent with bounded staleness | Mention: "Eventual consistency with a staleness bound of X seconds" |
| Ignoring client-visible behavior | "We'll use AP" — but what does the user see? | Describe: "User A clicks post; User B sees it within 2 seconds. During partition, User B might not see it." |
| Not discussing quorum | CAP is meaningless without read/write quorum values | Mention: "W = 3, R = 2 gives us strong consistency (R+W > N). W = 1 gives better availability but eventually consistent reads." |
| Assuming one model for everything | Same system needs different consistency for different operations | Per-feature consistency assignment |

## Consistency in Practice: Quorum-Based Systems

In Dynamo-style eventually consistent stores, consistency is tunable:

\`\`\`
N = total replicas
W = write quorum (must acknowledge write)
R = read quorum (must respond to read)

If R + W > N → strong consistency (overlapping quorums guarantee latest value)
If R + W ≤ N → eventual consistency (quorums may not overlap)
\`\`\`

**Practical quorums**:
- R=1, W=N → fast reads, slow writes (optimized for read-heavy)
- R=N, W=1 → fast writes, slow reads (optimized for write-heavy)
- R=2, W=2 (N=3) → balanced, strong consistency

## Where This Appears Across the 103 Problems

- **KV Store** (Problem 10): Tunable consistency via quorum reads/writes — the canonical CAP design problem
- **Payment Gateway** (Problem 16): Strong consistency for ledger (CP), eventual for analytics (AP)
- **Chat** (Problem 7): Message ordering (causal consistency), presence (eventual)
- **News Feed** (Problem 6): Posts (read-your-writes), timeline rebuild (eventual)
- **Distributed Consensus** (Problem 30): Linearizability required — this is the CP extreme
- **Google Docs** (Problem 26): CRDTs provide eventual consistency with no conflicts
- **Blob Storage S3** (Problem 15 Batch 2): Strong read-after-write for new objects (a well-known design milestone)
- **Uber** (Problem 14): Trip assignment (strong consistency), driver location (eventual)

## 5-Minute Revision Card

- CAP applies DURING partition — not a constant trade-off all the time
- P is not optional in distributed systems (networks fail)
- Practical choice: CP (block until consistent) or AP (accept writes, reconcile later)
- Consistency is a SPECTRUM: linearizable → causal → read-your-writes → eventual
- Different features need different consistency levels in the same system
- Tunable: \`R + W > N\` = strong; \`R + W ≤ N\` = eventual
- Always describe what the USER sees during partition`;
