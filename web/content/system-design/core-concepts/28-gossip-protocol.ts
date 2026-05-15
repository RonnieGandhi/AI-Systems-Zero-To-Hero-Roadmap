export const title = "Gossip Protocol";
export const summary = "| | |";
export const content = `# Gossip Protocol

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Low-Medium — appears in membership, discovery, and cluster management |
| **Prerequisites** | Replication & Failover (08), CAP Theorem (07) |
| **Taught in** | Distributed Cache, KV Store, Distributed Consensus, Service Discovery, P2P File Transfer |

## Why Interviewers Ask This

"How do nodes in a cluster know about each other without a central registry?" Gossip protocol. Interviewers test: (1) Do you understand decentralized state propagation? (2) Can you recognize when gossip is appropriate vs overkill? (3) Do you know its convergence properties? Gossip appears in Cassandra, Dynamo, Consul, and any system that needs decentralized membership management.

## What It Is

Gossip is a peer-to-peer communication protocol where nodes periodically exchange state with randomly selected peers. After enough rounds, all nodes converge to a consistent view of the cluster state.

### The Core Mechanism

\`\`\`
Every T seconds:
  1. Pick K random peers (fanout)
  2. Send them your state (push) or request their state (pull) or both (push-pull)
  3. Merge received state with your own
\`\`\`

### Convergence

In a cluster of N nodes, gossip converges in O(log N) rounds with high probability:

\`\`\`
N=1000 nodes, fanout=3:
  After round 1: ~3 nodes know
  After round 2: ~9 nodes
  After round 3: ~27 nodes
  ...
  After ~log₃(1000) ≈ 7 rounds: practically all nodes know
\`\`\`

## Interview Use Cases

### 1. Cluster Membership (Cassandra, Dynamo)

\`\`\`
Cassandra uses gossip for:
- Node discovery: new nodes announce themselves via gossip
- Failure detection: each node independently detects failures via gossip + heartbeat
- Seed nodes: bootstrap the gossip process (well-known contact points)
- Metadata spread: schema changes, topology updates propagate via gossip

Properties:
- No single point of failure (no central registry)
- Eventually consistent (not instant convergence)
- Bandwidth: O(N × fanout) background messages
\`\`\`

### 2. Service Discovery (Consul, Serf)

\`\`\`
Consul uses gossip (Serf) for:
- Membership: which instances are alive/dead
- Failure detection: distributed health monitoring
- Event propagation: custom events broadcast to all nodes

Consul then uses Raft (strong consistency) for KV store, separate from gossip layer.
Gossip = lightweight, eventually consistent membership. Raft = strong consistency for critical config.
\`\`\`

### 3. Config/Feature Propagation

\`\`\`
"Roll out feature X to 10% of users."
Gossip spreads the config throughout the fleet without a central push service.
Each node gossips its config version; eventual consistency is acceptable.
\`\`\`

### 4. Distributed Cache Membership (Redis Cluster)

\`\`\`
Redis Cluster uses gossip for:
- Node discovery and failure detection
- Hash slot assignment propagation
- Cluster state convergence

When a node joins or a slot moves, the information gossips to all nodes within seconds.
\`\`\`

## Gossip Protocol Parameters

| Parameter | Symbol | Effect |
|---|---|---|
| **Fanout** | \`k\` | How many peers gossiped to per round. Higher = faster convergence, more bandwidth. Typical: 3–5. |
| **Gossip interval** | \`T\` | Time between rounds. Lower = faster convergence, more bandwidth. Typical: 1–5 seconds. |
| **Message size** | — | State sent per round. Smaller = less bandwidth; larger = faster convergence (more info per message). |
| **Cluster size** | \`N\` | Total nodes. Convergence time ∝ log_k(N). Background bandwidth ∝ N (per-node constant). |

### Bandwidth Estimate

Per-node per-second bandwidth:

\`\`\`
B = (k × message_size) / T

Example: k=3, msg_size=1 KB, T=1s
B = 3 KB/s per node
\`\`\`

For 1000 nodes: ~3 MB/s aggregate. Constant per node regardless of cluster size — gossip scales.

## Failure Detection

Gossip-based failure detectors (e.g., Phi Accrual):

\`\`\`
Node A gossips to Node B → no response
  → Node A marks Node B as "suspect"
  → Node A gossips "B is suspect" to others
  → Other nodes confirm B is unreachable → B marked "down"

Phi Accrual: instead of binary alive/dead, calculate suspicion level:
  φ = -log₁₀(probability that heartbeat is late)
  φ=1 → 10% chance of false positive (alive but mistaking)
  φ=3 → 0.1% chance
  → Configurable threshold
\`\`\`

## Gossip vs Alternatives

| Protocol | Consistency | Latency | Failure Model | Best For |
|---|---|---|---|---|
| **Gossip** | Eventual (log N rounds) | Seconds | Node failures OK (decentralized) | Membership, metadata, config |
| **Raft / Paxos** | Strong (linearizable) | Milliseconds | Leader election; majority | Leader election, consensus, critical config |
| **Central Registry** (ZooKeeper) | Strong | Milliseconds | HA via ensemble | Service discovery, locks, config |
| **Broadcast / Fan-out** | Best-effort | Instant | Single sender failure = messages lost | Notifications, real-time events |
| **Heartbeat + Central Monitor** | Central | Seconds | Monitor is SPOF | Simple monitoring |

### When to Use Gossip vs Raft

| Use Gossip | Use Raft |
|---|---|
| Cluster membership (nodes come and go) | Leader election (one writer) |
| Metadata (schema versions, config) | Critical configuration (locking, allocation) |
| Approximate state (load, health) | Exact state (KV store, counters) |
| Large clusters (1000+ nodes) | Small consensus groups (3–7 nodes) |
| Eventual consistency OK | Strong consistency required |

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Using gossip for strong consistency | Gossip is eventually consistent | "Membership via gossip (eventual); locking/consensus via Raft (strong)" |
| Ignoring bandwidth overhead | Fanout × message_size × N = background traffic | "Fanout=3, interval=2s, msg=2KB → 3 KB/s per node. Acceptable but monitored." |
| No seed nodes | How do nodes discover the cluster initially? | "Seed nodes (static list) bootstrap the gossip process; then dynamic discovery takes over" |
| Gossip for everything | Not all cluster state needs gossip | "Gossip for membership; Raft for critical state; direct RPC for data transfer" |
| Assuming instant convergence | New config takes ~seconds, not milliseconds | "Config propagation: eventual consistency with 1–5s convergence. Critical changes use Raft for immediacy." |

## Where This Appears Across the 103 Problems

- **Distributed Cache** (Problem 3): Redis Cluster uses gossip for node discovery + slot assignment
- **KV Store** (Problem 10): Cassandra uses gossip for membership + failure detection
- **Service Discovery** (Problem 19 Batch 2): Consul uses Serf (gossip) for membership propagation
- **Distributed Consensus** (Problem 30): Often paired with gossip — gossip for membership, Raft/Paxos for consensus
- **P2P File Transfer** (Problem 30 Batch 2): DHT-based peer discovery is gossip-like

## 5-Minute Revision Card

- Gossip: periodic random peer exchange → eventual global convergence in O(log N) rounds
- Parameters: fanout (k, typically 3–5), interval (T, 1–5s), message size
- Bandwidth: per-node constant regardless of cluster size (k × msg_size / T)
- Use: membership, failure detection, metadata, config — any eventually consistent cluster state
- NOT for: strong consistency (use Raft/Paxos), large data transfer (use direct RPC)
- Failure detection: Phi Accrual (probability-based), gossip-based suspicion spread
- Seed nodes bootstrap; dynamic gossip maintains membership thereafter`;
