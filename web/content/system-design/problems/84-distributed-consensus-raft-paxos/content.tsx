import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Cluster size", value: "3 (dev), 5 (prod), 7 (highly critical)" },
  { metric: "Writes / sec", value: "10Kâ€“100K" },
  { metric: "Read / sec", value: "100K+ (with read-only followers)" },
  { metric: "Log entry size", value: "~100â€“500 bytes" },
  { metric: "Log growth", value: "100K entries/sec Ã— 200 bytes = 20 MB/sec" },
  { metric: "Snapshot interval", value: "Every 10K entries or 100 MB" },
  { metric: "Leader election time", value: "150â€“300ms (Raft election timeout)" },
  { metric: "Heartbeat interval", value: "50â€“100ms" },
];

const comparisonRows = [
  { aspect: "Understandability", raft: "Designed to be simple", paxos: "Notoriously complex", zab: "Medium" },
  { aspect: "Leader", raft: "Strong leader", paxos: "Proposer (weak leader)", zab: "Leader" },
  { aspect: "Log", raft: "Contiguous, no gaps", paxos: "Can have gaps, fill later", zab: "Contiguous" },
  { aspect: "Membership change", raft: "Joint consensus", paxos: "Complex", zab: "Atomic broadcast" },
  { aspect: "Used by", raft: "etcd, CockroachDB, TiKV", paxos: "Cassandra (LWT), Spanner", zab: "ZooKeeper, Kafka (KRaft)" },
  { aspect: "Rounds for commit", raft: "1 (AppendEntries)", paxos: "2 (prepare + accept)", zab: "1 (proposal)" },
];

export const content: ProblemContent = {
  slug: "84-distributed-consensus-raft-paxos",
  title: "Design a Distributed Consensus System (Raft / Paxos)",
  order: 84,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li>Implement a replicated state machine across N nodes (typically 3, 5, or 7)</li>
          <li><strong>Leader election</strong>: automatically elect a leader; re-elect on failure</li>
          <li><strong>Log replication</strong>: leader replicates log entries to followers in order</li>
          <li><strong>Linearizable reads and writes</strong>: clients see the most recent committed value</li>
          <li><strong>Membership changes</strong>: add/remove nodes without downtime (joint consensus)</li>
          <li><strong>Snapshot support</strong>: compact log by snapshotting state machine</li>
          <li><strong>Client request forwarding</strong>: followers redirect to leader</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Safety</strong>: Never return incorrect results, even during partitions (no split-brain)</li>
          <li><strong>Liveness</strong>: System makes progress as long as majority of nodes are alive (N/2 + 1)</li>
          <li><strong>Latency</strong>: Write committed in 1 round-trip (leader â†’ majority followers)</li>
          <li><strong>Durability</strong>: Committed entries never lost (persisted to stable storage before ACK)</li>
          <li><strong>Availability</strong>: Tolerate (N-1)/2 node failures (e.g., 2 of 5)</li>
          <li><strong>Deterministic</strong>: Same log â†’ same state machine state on all nodes</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />

          <section>
            <h3>Raft Leader Election</h3>
            <CodeBlock language="text" code={`Normal operation:
  - Leader sends heartbeats (empty AppendEntries) every 100ms
  - Followers reset election timer on heartbeat receipt

Leader failure:
  1. Follower's election timer expires (random: 150-300ms)
  2. Follower increments term, transitions to CANDIDATE
  3. Votes for self, sends RequestVote to all peers
  4. Includes: candidate's term, last log index, last log term
  5. Other nodes vote YES if: candidate's term >= voter's term, voter hasn't voted,
     candidate's log is at least as up-to-date
  6. If candidate gets majority â†’ becomes LEADER
  7. If another leader discovered (higher term) â†’ revert to FOLLOWER`} />
          </section>

          <section>
            <h3>Log Replication</h3>
            <CodeBlock language="text" code={`1. Client sends write request to leader
2. Leader appends entry to local log: {term, index, command}
3. Leader sends AppendEntries RPC to all followers
4. Follower checks log consistency at prev_log_index + prev_log_term
5. If mismatch â†’ follower rejects; leader backtracks until logs match
6. When majority reply success â†’ leader commits entry, applies to state machine
7. Commit index propagated to followers in next heartbeat`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs (RPC)",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Inter-Node RPCs (Raft Protocol)</h3>
            <CodeBlock language="protobuf" code={`service RaftNode {
  rpc AppendEntries(AppendEntriesRequest) returns (AppendEntriesResponse);
  rpc RequestVote(RequestVoteRequest) returns (RequestVoteResponse);
  rpc InstallSnapshot(InstallSnapshotRequest) returns (InstallSnapshotResponse);
}

message AppendEntriesRequest {
  uint64 term = 1; string leader_id = 2;
  uint64 prev_log_index = 3; uint64 prev_log_term = 4;
  repeated LogEntry entries = 5; uint64 leader_commit = 6;
}

message LogEntry {
  uint64 term = 1; uint64 index = 2;
  bytes command = 3; EntryType type = 4;
}`} />
          </section>

          <section>
            <h3>Client API</h3>
            <CodeBlock language="text" code={`PUT    /api/kv/{key}           â†’ Write key-value (linearizable)
GET    /api/kv/{key}           â†’ Read key-value (linearizable or stale)
DELETE /api/kv/{key}           â†’ Delete key
GET    /api/cluster/status     â†’ Cluster health, leader info
POST   /api/cluster/add_node   â†’ Add node (membership change)
POST   /api/cluster/remove_node â†’ Remove node`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Models",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>WAL (Write-Ahead Log) â€” On-Disk Format</h3>
            <CodeBlock language="text" code={`File: wal-segment-00042.log
Each entry (binary, protobuf-encoded):
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚ Length(4B)â”‚ CRC32(4B)â”‚ Term(8B) â”‚ Index(8B)    â”‚ Data(var)â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜

- CRC32 for corruption detection
- fsync after every append (safety) or batch fsync (performance)
- Segment rotation: new file every 64 MB`} />
          </section>

          <section>
            <h3>Persisted State</h3>
            <CodeBlock language="json" code={`{
  "current_term": 42,
  "voted_for": "node-1",
  "log": [...],
  "snapshot": {
    "last_included_index": 10000,
    "last_included_term": 38,
    "state_machine_data": <binary>
  }
}`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance & Deep Dives",
      icon: "â›¨",
      content: (
        <div className="stack-md">
          <section>
            <h3>Split Brain Prevention</h3>
            <CodeBlock language="text" code={`Scenario: Network partition splits 5-node cluster into [A, B, C] and [D, E]

Partition [A, B, C] (3 nodes = majority):
  - Continues operating normally
  - All writes succeed

Partition [D, E] (2 nodes = minority):
  - Cannot elect leader (need 3 votes, only have 2)
  - No writes accepted

When partition heals:
  - D and E discover higher term from majority
  - Revert to followers, sync log from new leader

KEY GUARANTEE: At most ONE leader at any time
  - Because you need majority to win election
  - Two majorities always overlap by at least one node`} />
          </section>

          <section>
            <h3>Read Scalability</h3>
            <CodeBlock language="text" code={`1. Follower Reads (stale, simplest): Read from any follower
2. Read Index (linearizable, no disk I/O): Leader records commit index â†’ confirms leadership
3. Lease-Based Reads (linearizable, lowest latency): Leader uses time-limited lease
4. Follower Reads with Read Index: Follower asks leader for commit index, waits to catch up`} />
          </section>

          <section>
            <h3>Membership Changes (Joint Consensus)</h3>
            <CodeBlock language="text" code={`Raft solution: Joint Consensus (two-phase)
  Phase 1: Leader logs C_old,new configuration entry
    - Both old AND new configs must agree (majority of old AND majority of new)
  Phase 2: Leader logs C_new configuration entry
    - Now only new config rules apply

Single-server changes (used in practice by etcd, CockroachDB):
  Only add or remove ONE node at a time (3â†’4â†’5 or 5â†’4â†’3)`} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Performance Optimizations</h3>
            <CodeBlock language="text" code={`1. Batching: Buffer multiple client requests, replicate as one AppendEntries
2. Pipeline: Send AppendEntries for index N+1 before N is acknowledged
3. Parallel AppendEntries: Send to all followers simultaneously
4. Pre-vote: Before starting election, candidate asks "would you vote for me?"
5. Read optimization: Lease-based reads (no log append needed for reads)`} />
          </section>

          <section>
            <h3>Where Raft/Paxos Is Used</h3>
            <ul>
              <li>etcd (Kubernetes config store): <strong>Raft</strong></li>
              <li>ZooKeeper (Kafka, HBase): <strong>ZAB â‰ˆ Paxos</strong></li>
              <li>CockroachDB, TiKV: <strong>Multi-Raft</strong></li>
              <li>Google Spanner: <strong>Multi-Paxos</strong></li>
              <li>Kafka (KRaft mode): <strong>Raft</strong></li>
              <li>Consul: <strong>Raft</strong></li>
              <li>MongoDB replication: <strong>Raft-like</strong></li>
            </ul>
          </section>

          <section>
            <h3>Multi-Raft</h3>
            <CodeBlock language="text" code={`Single Raft group: all data on 3-5 nodes â†’ limited by single node's disk/CPU

Multi-Raft (CockroachDB, TiKV):
  - Data split into ranges/regions (e.g., key range [a-f] â†’ one Raft group)
  - Each range has its own Raft group (3-5 replicas)
  - Hundreds of Raft groups per node
  
Benefits: Parallel writes across ranges, better load distribution
Challenge: Cross-range transactions need 2PC on top of Raft`} />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Raft vs Paxos vs ZAB Comparison</h3>
            <ContentTable
              headers={["Aspect", "Raft", "Multi-Paxos", "ZAB (ZooKeeper)"]}
              rows={comparisonRows}
            />
          </section>

          <section>
            <h3>Leader Election Trade-offs</h3>
            <CodeBlock language="text" code={`Election timeout tuning:
  Too short (e.g., 50ms):
    âœ“ Fast re-election â†’ high availability
    âœ— Network hiccup causes false elections
  
  Too long (e.g., 5 seconds):
    âœ“ Stable leadership, no false elections
    âœ— Leader fails â†’ 5s unavailability for writes

  Typical sweet spot: 150-300ms election timeout, 50-100ms heartbeat

The "unavailability window" on leader failure:
  Worst case: ~500ms total write unavailability
  Accepted trade-off vs. allowing multiple leaders â†’ data corruption`} />
          </section>

          <section>
            <h3>When Consensus is NOT Needed</h3>
            <CodeBlock language="text" code={`Use cases that DO need consensus:
  - Distributed lock, Leader election, Distributed counter
  - Configuration store, Distributed transactions

Use cases that DON'T need consensus:
  - Read-heavy data: simple primary+replica replication
  - Best-effort counters: Redis INCR, no consensus
  - Event logs (Kafka): partition leader with ISR
  - Caches: Redis cluster with async replication

Rule: use consensus for metadata/coordination; use primary replication for data.`} />
          </section>

          <section>
            <h3>Linearizability vs Sequential vs Eventual</h3>
            <CodeBlock language="text" code={`Linearizability (Raft): Every op appears instantaneously between invocation and response.
  Cost: all reads through leader (or verify with majority)

Sequential consistency: Ops appear in a sequence consistent with program order.
  Does not map to real time.

Eventual consistency: All nodes converge eventually. No timing guarantees.

For Raft: Linearizable reads via leader.
  Optimization: Lease-based reads (time-limited lease â†’ local reads without consensus).
  Risk: Clock skew â†’ stale reads. Use monotonic clocks + conservative lease timing.`} />
          </section>
        </div>
      ),
    },
  ],
};
