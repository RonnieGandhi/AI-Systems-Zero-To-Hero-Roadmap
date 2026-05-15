export const title = "Replication, Failover, and Leader Election";
export const summary = "| | |";
export const content = `# Replication, Failover, and Leader Election

| | |
|---|---|
| **Study time** | 20 min |
| **Interview weight** | High — every production-grade design must address failure |
| **Prerequisites** | CAP Theorem (07), Sharding & Partitioning (09) |
| **Taught in** | KV Store, Distributed Cache, Chat, Kafka, Consensus, Search Engine, CDN, Payment, Blob Storage |

## Why Interviewers Ask This

A candidate who designs only for the happy path has an incomplete architecture. "What happens when the database primary dies?" is a universal follow-up. Interviewers test: do you understand replication lag, failover safety, leader election, and the split-brain problem? These aren't edge cases — they're the defining challenges of distributed systems.

## Replication: Why and How

### Why Replicate?
1. **Durability**: If one node's disk fails, data survives on replicas
2. **Availability**: If one node goes down, reads can be served from others
3. **Read scaling**: Distribute read load across replicas
4. **Locality**: Place copies near users in different regions

### Replication Modes Comparison

| Mode | Write Latency | Data Loss Risk | Use When |
|---|---|---|---|
| **Synchronous** | High (wait for replica ack) | Near zero | Financial systems, critical metadata, leader election logs |
| **Asynchronous** | Low (ack immediately) | Yes — uncommitted writes on primary loss | Social feeds, analytics, cached data |
| **Semi-synchronous** | Medium (wait for at least 1 replica) | Low (if at least 1 replica received it) | Balanced workloads; MySQL semi-sync replication |

### The Replication Lag Problem

With asynchronous replication, replicas are always slightly behind. This creates:

1. **Stale reads**: User writes data, immediately reads from replica → doesn't see their own write
   - **Fix**: Read-your-writes — route user to primary for X seconds after their write
2. **Causal inconsistency**: User sees comment "B" but not comment "A" that "B" replies to
   - **Fix**: Monotonic reads — always read from same replica for a session
3. **Replication lag for analytics**: Reports show slightly outdated numbers
   - **Fix**: Accept staleness; or use synchronous replication for critical metrics

### Replication Topologies

| Topology | Description | Pros | Cons |
|---|---|---|---|
| **Single leader** | One primary, N replicas; all writes go to primary | Simple conflict resolution, strong consistency on primary | Write bottleneck, failover complexity |
| **Multi-leader** | Multiple primaries accept writes; bidirectional replication | Better write latency across regions, no single point of failure | Conflict resolution, write conflicts require application logic |
| **Leaderless** | Any node can accept reads/writes; quorum-based consistency | Highest availability, no failover needed | Quorum coordination, eventual consistency, harder to reason about |

## Failover: What Happens When the Leader Dies

### The Failover Sequence

1. **Detect failure**: Heartbeat times out; health checks fail; gossip protocol declares node suspect
2. **Elect new leader**: Consensus protocol (Raft/Paxos) or coordination service (ZooKeeper/etcd) selects
3. **Promote replica**: Apply pending replication logs; ensure it's caught up
4. **Redirect traffic**: Update load balancer, DNS, or client-side routing
5. **Prevent split-brain**: Old primary, if it comes back, must be fenced (fencing token, STONITH)

### Failover Modes

| Mode | How | Downtime | When to Use |
|---|---|---|---|
| **Manual** | Operator triggers promotion | Minutes | Small teams, infrequent failures |
| **Automatic** | System detects + promotes | Seconds | Large clusters, strict SLOs |
| **Graceful** | Planned rotation (upgrades, maintenance) | Zero (connection draining) | Deployments, maintenance windows |

### The Split-Brain Problem

Split-brain occurs when the old primary is still alive but disconnected (network partition). Both the old and new primary accept writes → data divergence.

**Prevention techniques**:
1. **Fencing tokens**: Every write includes a monotonically increasing token. The storage layer rejects writes with stale tokens.
2. **STONITH** (Shoot The Other Node In The Head): The cluster physically powers off the old primary before promoting a new one.
3. **Quorum-based**: A leader must have majority votes to accept writes. The old leader, isolated, has a minority.
4. **Lease-based**: Leader holds a time-limited lease. If lease expires, it voluntarily steps down.

## Leader Election

### Requirements
1. **Safety**: At most ONE leader at any time (no split-brain)
2. **Liveness**: Eventually a leader is elected (system makes progress)
3. **Fault tolerance**: Election works despite node failures

### Common Implementations

| System | Mechanism | Notes |
|---|---|---|
| **Raft** | Leader election with randomized timeouts + RequestVote RPC | The canonical consensus-based approach |
| **Paxos** | Multi-Paxos with distinguished proposer | The theoretical foundation; Raft simplified this |
| **ZooKeeper** | Ephemeral sequential znodes; lowest sequence number wins | Used by Kafka, HBase, Hadoop for leader election |
| **etcd** | Raft-based; lease mechanism | Kubernetes control plane |
| **Redis Sentinel** | Sentinel nodes monitor master; quorum-based failover decision | Specific to Redis replication |

### Leader Election Pitfalls

1. **Clock skew**: If leader uses wall-clock time for leases, clock drift can cause overlapping leaders. Use monotonic logical clocks.
2. **Network asymmetry**: One-way network failure → leader can talk to some nodes but not others → partial split-brain
3. **Election storms**: All nodes try to become leader simultaneously → use randomized backoff
4. **Zombie leader**: Old leader awakens after network repair → must be fenced

## How to Discuss Replication in an Interview

1. **State your replication factor**: "We replicate data 3× for durability (RPO) and availability (RTO)."
2. **Declare your consistency trade-off**: "Write path is synchronous to 2 replicas (semi-sync); read path serves from any replica with causal consistency."
3. **Describe failover behavior**: "If the primary fails, the Raft-based coordinator promotes a synced-up replica within 1–3 seconds. During failover, writes are queued and replayed."
4. **Mention split-brain prevention**: "We use fencing tokens to prevent the old primary from accepting writes after failover."
5. **Discuss client impact**: "Clients experience a brief write unavailability (1–3s) during failover, but reads continue from replicas."

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| No replication lag discussion | Ignoring the biggest operational challenge of async replication | Mention read-your-writes and monotonic read guarantees |
| No failover plan | "The database is highly available" — but how? | Describe detection + promotion + traffic redirection + split-brain prevention |
| Ignoring RPO/RTO | No quantitative reliability targets | State: "RPO < 1 second, RTO < 30 seconds" |
| Split-brain ignorance | Two leaders → data corruption | Mention fencing tokens or STONITH |
| "Use ZooKeeper" without details | ZooKeeper is a tool, not a design | Explain the leader election mechanism you're implementing on top of it |

## Where This Appears Across the 103 Problems

- **KV Store** (Problem 10): WAL, replication, leader election, quorum reads/writes
- **Kafka** (Problem 5): ISR replication, partition leader election, log replication
- **Chat** (Problem 7): Message replication across regions, failover for WebSocket servers
- **Search Engine** (Problem 11): Index replication, primary shard failover
- **Distributed Cache** (Problem 3): Replica placement, cache node failure, data loss window
- **CDN** (Problem 18): Edge PoP replication, origin failover
- **Distributed Consensus** (Problem 30): This IS about replication, failover, and leader election — the deep theory
- **Payment** (Problem 16): Synchronous replication for ledger durability
- **Blob Storage S3** (Problem 15 Batch 2): Replication across AZs, erasure coding as alternative

## 5-Minute Revision Card

- Replication: sync (no loss, slow) vs async (fast, loss window) vs semi-sync (balanced)
- Single leader: simple, write bottleneck, failover needed
- Multi-leader: regional writes, conflicts, application-level resolution
- Leaderless: highest availability, quorum-based, eventual consistency
- Failover sequence: detect → elect → promote → redirect → fence
- Split-brain prevention: fencing tokens, STONITH, quorum, leases
- RPO = how much data you lose; RTO = how long to recover
- Always mention: "We handle split-brain via [fencing tokens / quorum]"`;
