import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Cluster size", calculation: "Given (assumption documented in value)", value: "3 (dev), 5 (prod), 7 (highly critical)" },
  { metric: "Writes / sec", calculation: "From Writes / day ÷ 86400 (+ peak factor in value)", value: "10K–100K" },
  { metric: "Read / sec", calculation: "From Read / day ÷ 86400 (+ peak factor in value)", value: "100K+ (with read-only followers)" },
  { metric: "Log entry size", calculation: "Given", value: "~100–500 bytes" },
  { metric: "Log growth", calculation: "100K entries/sec × 200 bytes", value: "20 MB/sec" },
  { metric: "Snapshot interval", calculation: "Given (assumption documented in value)", value: "Every 10K entries or 100 MB" },
  { metric: "Leader election time", calculation: "Given (assumption documented in value)", value: "150–300ms (Raft election timeout)" },
  { metric: "Heartbeat interval", calculation: "Given (assumption documented in value)", value: "50–100ms" },
];

const comparisonRows = [
  { aspect: "Understandability", raft: "Designed to be simple", paxos: "Notoriously complex", zab: "Medium" },
  { aspect: "Leader", raft: "Strong leader", paxos: "Proposer (weak leader)", zab: "Leader" },
  { aspect: "Log", raft: "Contiguous, no gaps", paxos: "Can have gaps, fill later", zab: "Contiguous" },
  { aspect: "Membership change", raft: "Joint consensus", paxos: "Complex", zab: "Atomic broadcast" },
  { aspect: "Used by", raft: "etcd, CockroachDB, TiKV, Kafka (KRaft)", paxos: "Cassandra (LWT), Spanner", zab: "ZooKeeper, HBase" },
  { aspect: "Rounds for commit", raft: "1 (AppendEntries)", paxos: "2 (prepare + accept)", zab: "1 (proposal)" },
];



const kafkaEventDesign = `Topic: distributed_consensus_raft_paxos-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "distributed_consensus_raft_paxos-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: distributed_consensus_raft_paxos-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Distributed Consensus System (Raft / Paxos): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrorsForProblem("84-distributed-consensus-raft-paxos");
export const content: ProblemContent = {
  slug: "84-distributed-consensus-raft-paxos",
  title: "Design a Distributed Consensus System (Raft / Paxos)",
  order: 84,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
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
      icon: "◈",
      content: (
        <ul>
          <li><strong>Safety</strong>: Never return incorrect results, even during partitions (no split-brain)</li>
          <li><strong>Liveness</strong>: System makes progress as long as majority of nodes are alive (N/2 + 1)</li>
          <li><strong>Latency</strong>: Write committed in 1 round-trip (leader → majority followers)</li>
          <li><strong>Durability</strong>: Committed entries never lost (persisted to stable storage before ACK)</li>
          <li><strong>Availability</strong>: Tolerate (N-1)/2 node failures (e.g., 2 of 5)</li>
          <li><strong>Deterministic</strong>: Same log → same state machine state on all nodes</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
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
  6. If candidate gets majority → becomes LEADER
  7. If another leader discovered (higher term) → revert to FOLLOWER`} />
          </section>

          <section>
            <h3>Log Replication</h3>
            <CodeBlock language="text" code={`1. Client sends write request to leader
2. Leader appends entry to local log: {term, index, command}
3. Leader sends AppendEntries RPC to all followers
4. Follower checks log consistency at prev_log_index + prev_log_term
5. If mismatch → follower rejects; leader backtracks until logs match
6. When majority reply success → leader commits entry, applies to state machine
7. Commit index propagated to followers in next heartbeat`} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>Raft State Machine (Follower → Candidate → Leader)</h3>
            <CodeBlock language="text" code={`FOLLOWER: Accept AppendEntries from leader; reset election timer on heartbeat.
CANDIDATE: On election timeout → increment term, vote for self, RequestVote RPC.
LEADER: Send heartbeats; replicate client writes via AppendEntries; commit when majority ack.

Safety invariant: if entry committed in term T, it appears in logs of all future leaders.`} />
          </section>
          <section>
            <h3>Log Matching &amp; Consistency Check</h3>
            <CodeBlock language="text" code={`AppendEntries carries prev_log_index + prev_log_term.
Follower rejects if its log doesn't match at that index — forces leader to decrement until logs align.
This overwrites conflicting uncommitted entries on minority partitions after heal.`} />
          </section>
          <section>
            <h3>Snapshotting &amp; Log Compaction</h3>
            <CodeBlock language="text" code={`Without snapshots: log grows unbounded → replay on restart takes minutes.
InstallSnapshot RPC: leader sends compressed state machine snapshot + last included index/term.
Follower discards log prefix before snapshot index. Trade-off: snapshot frequency vs replay time.`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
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
            <CodeBlock language="text" code={`PUT    /api/kv/{key}           → Write key-value (linearizable)
GET    /api/kv/{key}           → Read key-value (linearizable or stale)
DELETE /api/kv/{key}           → Delete key
GET    /api/cluster/status     → Cluster health, leader info
POST   /api/cluster/add_node   → Add node (membership change)
POST   /api/cluster/remove_node → Remove node`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>WAL (Write-Ahead Log): On-Disk Format</h3>
            <CodeBlock language="text" code={`File: wal-segment-00042.log
Each entry (binary, protobuf-encoded):
┌──────────┬──────────┬──────────┬──────────────┬──────────┐
│ Length(4B)│ CRC32(4B)│ Term(8B) │ Index(8B)    │ Data(var)│
└──────────┴──────────┴──────────┴──────────────┴──────────┘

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
      title: "Fault Tolerance",
      icon: "⛨",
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
2. Read Index (linearizable, no disk I/O): Leader records commit index → confirms leadership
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
  Only add or remove ONE node at a time (3→4→5 or 5→4→3)`} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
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
              <li>ZooKeeper (Kafka, HBase): <strong>ZAB ≈ Paxos</strong></li>
              <li>CockroachDB, TiKV: <strong>Multi-Raft</strong></li>
              <li>Google Spanner: <strong>Multi-Paxos</strong></li>
              <li>Kafka (KRaft mode): <strong>Raft</strong></li>
              <li>Consul: <strong>Raft</strong></li>
              <li>MongoDB replication: <strong>Raft-like</strong></li>
            </ul>
          </section>

          <section>
            <h3>Multi-Raft</h3>
            <CodeBlock language="text" code={`Single Raft group: all data on 3-5 nodes → limited by single node's disk/CPU

Multi-Raft (CockroachDB, TiKV):
  - Data split into ranges/regions (e.g., key range [a-f] → one Raft group)
  - Each range has its own Raft group (3-5 replicas)
  - Hundreds of Raft groups per node
  
Benefits: Parallel writes across ranges, better load distribution
Challenge: Cross-range transactions need 2PC on top of Raft`} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>State the goal first: agree on a totally ordered log across unreliable nodes — one leader, majority quorum, linearizable writes.</li>
              <li>Walk through Raft leader election: heartbeat timeout → increment term → RequestVote → majority wins; at most one leader per term.</li>
              <li>Explain log replication via AppendEntries with <code>prev_log_index</code> + <code>prev_log_term</code> — follower rejects mismatches, leader backtracks until logs align.</li>
              <li>Split-brain prevention: minority partition (2 of 5 nodes) cannot elect a leader — majority overlap guarantees safety.</li>
              <li>Cover snapshots for log compaction and joint consensus for membership changes — never change quorum size in a single step.</li>
              <li>Mention real deployments: etcd (Kubernetes), Consul, CockroachDB Multi-Raft — interviewers want concrete examples, not just theory.</li>
              <li>Common pitfall: starting with Paxos notation — Raft&apos;s explicit leader model is easier to explain and what most production systems actually implement.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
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
    ✓ Fast re-election → high availability
    ✗ Network hiccup causes false elections
  
  Too long (e.g., 5 seconds):
    ✓ Stable leadership, no false elections
    ✗ Leader fails → 5s unavailability for writes

  Typical sweet spot: 150-300ms election timeout, 50-100ms heartbeat

The "unavailability window" on leader failure:
  Worst case: ~500ms total write unavailability
  Accepted trade-off vs. allowing multiple leaders → data corruption`} />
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
  Optimization: Lease-based reads (time-limited lease → local reads without consensus).
  Risk: Clock skew → stale reads. Use monotonic clocks + conservative lease timing.`} />
          </section>
        </div>
      ),
    },
  ],
};
