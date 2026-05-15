export const title = "Consistent Hashing";
export const summary = "| | |";
export const content = `# Consistent Hashing

| | |
|---|---|
| **Study time** | 25 min |
| **Interview weight** | Critical — asked explicitly or implicitly in cache, KV store, and partition routing questions |
| **Prerequisites** | Estimation (01), Sharding & Partitioning (09) |
| **Taught in** | KV Store, Distributed Cache, CDN, Load Balancer, Message Broker (Kafka), Chat, Rate Limiter, Blob Storage |

## Why Interviewers Ask This

Consistent hashing is the standard answer to: "What happens when you add or remove a node?" If you default to \`hash(key) % N\`, you'll remap nearly ALL keys on every node change. Interviewers use this to test whether you think about rebalancing blast radius — a fundamental distributed systems concern.

## The Core Idea (Explained in 2 Minutes)

**Problem**: You have N servers storing key-value pairs. You hash the key and do \`hash(key) % N\` to pick a server. When N changes (server added or removed), \`% N\` changes for nearly every key → massive data migration.

**Solution**: Place both servers AND keys on the same hash ring (0 to 2^64-1). Map a key to the NEXT server clockwise on the ring. When a server is added/removed, only keys between that server and its predecessor remap.

**Concrete example**:
\`\`\`
Hash ring: 0 ───────────────────── 2^64-1

Servers: S1 at hash 10, S2 at hash 60, S3 at hash 120
Keys:    K1 at 35  → S2 (next clockwise)
         K2 at 80  → S3
         K3 at 150 → S1 (wraps around)
         K4 at 15  → S2 (next clockwise after S1)

Remove S2 (hash 60):
  K1 (35)  remaps to S3  ← only this key moves
  K2 (80)  stays at S3
  K3 (150) stays at S1
  K4 (15)  stays at S2... wait, S2 is gone → remaps to S3

Only keys that mapped to S2 (or between predecessor and S2) remap.
\`\`\`
Only ~1/N of keys move on average when a node changes, vs nearly ALL with modulo.

## Virtual Nodes (vNodes): The Distribution Fix

Without virtual nodes, the basic algorithm has a critical flaw: hash distribution is lumpy. If servers map to unevenly spaced points on the ring, some servers get disproportionately more keys than others.

**Solution**: Instead of placing 1 point per server, place V virtual points per server (typically V = 100–150).

\`\`\`
Server S1 → vNode S1-1 at hash 10, S1-2 at hash 250, S1-3 at hash 500, ...
Server S2 → vNode S2-1 at hash 80, S2-2 at hash 320, S2-3 at hash 560, ...
\`\`\`

Each vNode is a "mini responsibility zone" on the ring. With V = 100, a single server gets 100 tiny, scattered zones. The distribution approaches uniform.

**Trade-offs**:
| V (virtual nodes) | Distribution | Memory per lookup table | Rebalance cost |
|---|---|---|---|
| Low (10) | Uneven; hotspots | Small | Faster |
| High (150) | Near-uniform | Larger | More entries to update |
| Optimal range | 100–200 | A few KB per entry | Acceptable |

## Consistent Hashing + Replication

To store data on R replicas:
- Map key to its primary node (first clockwise from key's hash).
- Store replicas on the next R-1 distinct physical nodes clockwise.
- When a node fails, the next clockwise nodes already have the data.

This pattern appears in Dynamo-style KV stores, Cassandra, and Riak.

## When to Use / When Not to Use

**Use consistent hashing when**:
- Node pool changes frequently (auto-scaling, spot instances, rolling deploys)
- You need minimum data movement on topology changes
- You're building a distributed cache, KV store, or partition router
- You want to minimize rebalance network cost

**Avoid consistent hashing when**:
- Cluster is tiny and static (3–5 nodes never change) — simple modulo is fine
- You need strict range-ordered scans (range partitioning works better)
- A centralized partition table (like HDFS NameNode) is simpler and acceptable
- Hot key skew is your bottleneck (consistent hashing does not solve hot keys)

## Consistent Hashing Does NOT Solve

- **Hot keys**: If key "celebrity_tweet_123" gets 1M QPS, consistent hashing routes it to one server regardless of the algorithm.
- **Heterogeneous hardware**: If one server has 4× the capacity, basic consistent hashing gives it the same share. Use weighted vNodes.
- **Data migration speed**: Even if only 10% of keys move, moving them at line rate can saturate the network. You need throttled migration.

## How to Explain This in an Interview

1. "The fundamental problem is...": \`hash(key) % N\` remaps nearly all keys when N changes.
2. Draw the ring: Place ~5 servers and ~10 keys on a ring to show the concept.
3. Mention vNodes: "In practice, each server has 100–200 virtual nodes for distribution balance."
4. Add replication: "We store replicas on the next R clockwise physical nodes."
5. Mention limitations: "Consistent hashing does not handle hot keys. A celebrity key still needs application-level hot-key mitigation."
6. Tie to the problem: "In this URL Shortener, we'd use consistent hashing to distribute shortened URLs across cache nodes so that adding cache nodes doesn't invalidate the entire cache."

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Stopping at \`hash(key) % N\` | This is the naive version — you've already failed | Lead with the % N problem, then present consistent hashing as the fix |
| Forgetting vNodes | Without vNodes, distribution is terrible and you'll get called out | Always say "with 100–200 virtual nodes per physical server" |
| Claiming it solves hot keys | It doesn't — hot key mitigation is a separate problem | Explicitly say "for hot keys, we need application-level solutions like local caching or shard splitting" |
| No migration throttling | Even 10% data movement at line rate = network saturation | Mention "rate-limited migration" |
| Not mentioning hash function | Which hash? CRC32, MD5, SHA-256? | Say "a fast non-cryptographic hash like xxHash or Murmur3 — distribution matters, not collision resistance" |

## Where This Appears Across the 103 Problems

- **KV Store** (Problem 10): Partition assignment and replication placement
- **Distributed Cache** (Problem 3): Cache node membership and hot-key-aware placement
- **CDN** (Problem 18): Origin shielding — which edge node talks to which origin server
- **Load Balancer** (Problem 31): Sticky sessions with minimal disruption on backend changes
- **Message Broker / Kafka** (Problem 5): Producer partition assignment (Kafka uses consistent hashing internally for partition-to-broker mapping)
- **Chat** (Problem 7): WebSocket session routing to maintain sticky connections
- **Blob Storage S3** (Problem 15 Batch 2): Metadata partition routing across storage nodes
- **Rate Limiter** (Problem 2): Sharding rate limit counters across Redis nodes

## 5-Minute Revision Card

- Problem: \`hash(key) % N\` remaps nearly everything when N changes
- Solution: Ring-based mapping — key maps to next clockwise server
- vNodes: 100–200 per physical server for near-uniform distribution
- Replication: Store on next R clockwise physical nodes
- Data movement: ~1/N of keys on average (vs ~all with modulo)
- DOES NOT solve: hot keys, heterogeneous hardware, migration speed
- Hash function: fast, non-cryptographic (xxHash/Murmur3)
- Always mention: "rate-limited phased migration" for rebalancing`;
