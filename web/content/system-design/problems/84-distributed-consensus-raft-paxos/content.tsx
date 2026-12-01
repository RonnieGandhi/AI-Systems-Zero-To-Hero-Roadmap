import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Cluster size", calculation: "Given (assumption documented in value)", value: "3 (dev), 5 (prod), 7 (highly critical)" },
  { metric: "Writes / sec", calculation: "From Writes / day ÷ 86400 (+ peak factor in value)", value: "10K to 100K" },
  { metric: "Read / sec", calculation: "From Read / day ÷ 86400 (+ peak factor in value)", value: "100K+ (with read-only followers)" },
  { metric: "Log entry size", calculation: "Given", value: "~100 to 500 bytes" },
  { metric: "Log growth", calculation: "100K entries/sec x 200 bytes", value: "20 MB/sec" },
  { metric: "Snapshot interval", calculation: "Given (assumption documented in value)", value: "Every 10K entries or 100 MB" },
  { metric: "Leader election time", calculation: "Given (assumption documented in value)", value: "150 to 300ms (Raft election timeout)" },
  { metric: "Heartbeat interval", calculation: "Given (assumption documented in value)", value: "50 to 100ms" },
];

const comparisonRows = [
  { aspect: "Understandability", raft: "Designed to be simple", paxos: "Notoriously complex", zab: "Medium" },
  { aspect: "Leader", raft: "Strong leader", paxos: "Proposer (weak leader)", zab: "Leader" },
  { aspect: "Log", raft: "Contiguous, no gaps", paxos: "Can have gaps, fill later", zab: "Contiguous" },
  { aspect: "Membership change", raft: "Joint consensus", paxos: "Complex", zab: "Atomic broadcast" },
  { aspect: "Used by", raft: "etcd, CockroachDB, TiKV, Kafka (KRaft)", paxos: "Cassandra (LWT), Spanner", zab: "ZooKeeper, HBase" },
  { aspect: "Rounds for commit", raft: "1 (AppendEntries)", paxos: "2 (prepare + accept)", zab: "1 (proposal)" },
];



const kafkaEventDesign = `Kafka KRaft Controller Log (Raft in Production: NOT a generic event bus)

Kafka metadata quorum (KRaft mode, since Kafka 3.3):
  - 3-5 controller nodes run Raft consensus on metadata log
  - Leader replicates: topic configs, partition assignments, broker registrations
  - Commit rule: metadata entry committed when majority of controllers acknowledge
  - Replaces ZooKeeper (which used ZAB ≈ Paxos)

Partition leader election (per topic partition):
  - Each partition has one leader broker + ISR (in-sync replicas)
  - Leader replicates log entries to followers via Fetch requests
  - Unclean leader election disabled for durability (min.insync.replicas=2)

Compared to application-level Raft (etcd, Consul):
  - KRaft: optimized for high-throughput append-only logs (millions msg/sec)
  - etcd Raft: optimized for small KV config stores (thousands ops/sec)
  - Both: single leader per term, majority quorum, linearizable writes

This problem designs consensus primitives; Kafka is an example consumer of Raft, not a user-facing event bus here`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "84-distributed-consensus-raft-paxos",
  quickCard: {
    kind: "hld",
    archetype: "A replicated state machine over 2f+1 nodes where one leader per term orders a log and a majority quorum makes every commit safe.",
    decisions: [
      { choice: "Raft over Multi-Paxos as the default", why: "A strong leader and a gap-free log are easier to implement correctly, and etcd, CockroachDB and TiKV all run it." },
      { choice: "Randomized election timeout of 150 to 300ms", why: "Too short causes false elections on a network hiccup, and too long stretches write unavailability after a leader failure." },
      { choice: "Commit once a majority acknowledges AppendEntries", why: "One round trip commits, and any two majorities share a node, so two leaders cannot both win the same term." },
      { choice: "Consistency check on `prev_log_index` and `prev_log_term`", why: "Followers reject mismatches and the leader backtracks, which overwrites uncommitted entries left on a healed minority." },
      { choice: "Joint consensus for membership changes", why: "During `C_old,new` a decision needs a majority of both configs, so two independent majorities never exist mid-change." },
    ],
    numbers: [
      { label: "production cluster size", value: "5 (prod)" },
      { label: "election timeout", value: "150 to 300ms" },
      { label: "heartbeat interval", value: "50 to 100ms" },
      { label: "leader failover SLO", value: "< 30s" },
    ],
    failures: [
      { what: "Partition splits 5 nodes into 3 and 2", fix: "The 2-node side cannot reach 3 votes so it accepts no writes. On heal it sees the higher term and resyncs from the new leader." },
      { what: "Election storm of continuous re-elections", fix: "Check inter-node latency and clock skew, raise the election timeout and enable pre-vote so disrupted followers stop forcing elections." },
      { what: "Stale reads from a lease-based leader after clock skew", fix: "Use monotonic clocks with conservative lease timing, or use Read Index so the leader confirms leadership before answering." },
    ],
    followUps: [
      "How would you add a sixth node to a running 5-node cluster without risking two leaders?",
      "How do you serve linearizable reads without appending every read to the log?",
      "One Raft group caps out at a single node's disk and CPU. How do you scale writes further?",
    ],
  },
  category: "infrastructure",
  difficulty: "hard",
  companies: ["Google", "CoreOS", "HashiCorp", "Microsoft"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models", "08-replication-failover-and-leader-election", "28-gossip-protocol", "23-wal-and-data-durability"],
  seniorDepth: {
    "slug": "84-distributed-consensus-raft-paxos",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Theoretical backbone: staff interviewers expect you to explain leader election, log replication, and safety without hand-waving. Know Raft's Figure 2 rules.",
      "arch50": "Compare Raft vs Multi-Paxos vs Zab (ZooKeeper). When to build vs use etcd/consul.",
      "arch75": "Membership changes (joint consensus), split-brain prevention, and operational failure scenarios."
    },
    "preamble": {
      "prompt": "Design a distributed consensus system (like Raft or Paxos) that allows a cluster of nodes to agree on a sequence of values despite failures.",
      "clarifyingQuestions": [
        {
          "question": "How many nodes can fail (f)?",
          "why": "Quorum = 2f+1. 5 nodes tolerate 2 failures. Drives cluster sizing."
        },
        {
          "question": "Are we building consensus or using it (e.g., for a KV store)?",
          "why": "Building Raft is the interview; using etcd is the production answer."
        },
        {
          "question": "What values are we agreeing on: config changes, client writes, or both?",
          "why": "Membership changes require joint consensus, the hardest part of Raft."
        },
        {
          "question": "Synchronous or asynchronous network model?",
          "why": "Raft assumes eventually-delivered messages; safety holds regardless of timing."
        }
      ],
      "inScope": [
        "Leader election",
        "Log replication",
        "Safety (election safety, log matching, leader completeness)",
        "Fault tolerance (crash failures, not Byzantine)"
      ],
      "outOfScope": [
        "Byzantine fault tolerance (PBFT)",
        "Full production KV store on top (mention as application layer)",
        "Performance optimization (batching, pipeline), mention briefly"
      ],
      "assumptions": [
        "Crash-stop failures only (not malicious nodes)",
        "5-node cluster (tolerates 2 failures)",
        "Persistent storage on each node (WAL)"
      ]
    },
    "probes": [
      {
        "question": "Explain how Raft prevents split brain.",
        "answer": "Election safety: at most one leader per term. A node votes for at most one candidate per term. Leader completeness: if a log entry is committed in term T, it appears in all higher-term leader logs. Quorum overlap (2f+1): any two quorums share at least one node, so conflicting leaders can't both get majority votes in the same term. Old leaders step down when they see higher term.",
        "level": "staff"
      },
      {
        "question": "What happens during a network partition?",
        "answer": "Minority partition: can't reach quorum → no commits, no new leader. Clients get errors (better than stale writes). Majority partition: elects new leader, continues serving. When partition heals: follower with stale log discovers higher term, steps down, replicates missing entries from new leader. Conflicting uncommitted entries on minority are overwritten (log matching property).",
        "level": "staff"
      },
      {
        "question": "Raft vs Multi-Paxos: when would you choose each?",
        "answer": "Raft: easier to understand and implement correctly; strong leader simplifies reasoning; used in etcd, CockroachDB, TiKV. Multi-Paxos: no strong leader required (less efficient but more flexible); harder to implement; used in Chubby. For interviews: default to Raft unless asked about leaderless consensus. Production: use etcd; do not build consensus from scratch.",
        "level": "staff"
      },
      {
        "question": "How do you add/remove nodes safely?",
        "answer": "Joint consensus (Raft §6): transition through joint configuration C_old,new where quorum requires majority of BOTH old and new configs. Prevents two independent majorities during transition. Two-phase: add new node to joint config → wait for catch-up → remove old node from joint config. Never change membership by more than 1 node at a time in production.",
        "level": "staff"
      },
      {
        "question": "Leader election takes too long: how do you tune it?",
        "answer": "Randomized election timeout (150-300ms typical). If too short: spurious elections under load. If too long: failover latency. Pre-vote (etcd enhancement): candidate checks if it can win before starting election to prevent disrupted followers from triggering unnecessary elections. Heartbeat interval = election timeout / 10.",
        "level": "senior"
      },
      {
        "question": "When would you NOT build your own consensus layer?",
        "answer": "Almost always. etcd/Consul/ZooKeeper solve this with years of battle-testing. Build only if: (1) you need custom performance characteristics at hyperscale, (2) you're a database company (CockroachDB, TiKV), or (3) academic/research context. For application teams: use managed coordination service.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single leader + followers (basic Raft)",
        "description": "5 nodes, leader handles all client writes, followers replicate. In-memory state machine for demo.",
        "components": [
          "Leader election",
          "AppendEntries RPC",
          "Commit index tracking",
          "Persistent log (WAL)"
        ],
        "trigger": "Need linearizable reads or membership changes"
      },
      {
        "phase": "Phase 2: Production hardening",
        "description": "Snapshotting for log compaction, pre-vote, lease-based reads, batching AppendEntries.",
        "components": [
          "Snapshot + InstallSnapshot RPC",
          "Pre-vote",
          "Read index / lease reads",
          "Metrics + alerting"
        ],
        "trigger": "Log grows beyond disk; election storms under load"
      },
      {
        "phase": "Phase 3: Application layer (KV store / config service)",
        "description": "State machine applies committed log entries. Watch API for config changes. Multi-DC with witness nodes.",
        "components": [
          "KV state machine",
          "Watch/notify API",
          "Witness nodes (non-voting)",
          "Automated failover runbooks"
        ],
        "trigger": "Config service SLO requires sub-second failover globally"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Write availability (quorum reachable)",
          "target": "99.99%",
          "rationale": "Cluster unavailable if majority down"
        },
        {
          "metric": "Leader failover time",
          "target": "< 30s",
          "rationale": "Election timeout + log catch-up"
        },
        {
          "metric": "Log replication lag",
          "target": "< 100ms p99",
          "rationale": "Follower behind leader, which affects read consistency"
        }
      ],
      "incidents": [
        {
          "scenario": "Split brain suspected (two leaders reporting)",
          "detection": "Conflicting term numbers in metrics; divergent commit indices",
          "mitigation": "Stop writes immediately; identify true leader (highest term + log completeness); force step-down on stale leader; never manually assign leader without understanding term"
        },
        {
          "scenario": "Follower log corruption after disk failure",
          "detection": "Checksum mismatch on WAL replay; node fails to join cluster",
          "mitigation": "Remove node from cluster → wipe data → rejoin as new follower → leader replicates full log or sends snapshot"
        },
        {
          "scenario": "Election storm (continuous re-elections)",
          "detection": "Leader changes > 5/min; elevated client errors",
          "mitigation": "Check network latency between nodes; increase election timeout; enable pre-vote; verify clock skew isn't causing false timeouts"
        }
      ],
      "costDrivers": [
        "5+ nodes minimum for production (3 for dev only)",
        "SSD IOPS for WAL append (every write = fsync)",
        "Cross-AZ latency affects replication lag and write latency"
      ],
      "multiRegion": "Single-region quorum first. Multi-region: either (1) witness nodes in secondary region (non-voting, reduce cross-region writes) or (2) accept higher write latency for cross-region quorum. CockroachDB uses per-region leases for geo-partitioning."
    }
  },
  title: "Design a Distributed Consensus System (Raft / Paxos)",
  order: 84,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by confirming cluster size and whether you should explain Raft or Paxos. Ask about leader election, log replication, membership changes, and snapshot compaction scope.</p>
          <ul>
            <li>Implement a replicated state machine across N nodes (typically 3, 5, or 7)</li>
            <li><strong>Leader election</strong>: automatically elect a leader; re-elect on failure</li>
            <li><strong>Log replication</strong>: leader replicates log entries to followers in order</li>
            <li><strong>Linearizable reads and writes</strong>: clients see the most recent committed value</li>
            <li><strong>Membership changes</strong>: add/remove nodes without downtime (joint consensus)</li>
            <li><strong>Snapshot support</strong>: compact log by snapshotting state machine</li>
            <li><strong>Client request forwarding</strong>: followers redirect to leader</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about safety vs liveness, tying directly to <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem &amp; Consistency Models</Link>. Safety is non-negotiable: no split-brain commits. Liveness requires a majority quorum; articulate both before drawing nodes.</p>
          <ul>
            <li><strong>Safety</strong>: Never return incorrect results, even during partitions (no split-brain)</li>
            <li><strong>Liveness</strong>: System makes progress as long as majority of nodes are alive (N/2 + 1)</li>
            <li><strong>Latency</strong>: Write committed in 1 round-trip (leader → majority followers)</li>
            <li><strong>Durability</strong>: Committed entries never lost (persisted to stable storage before ACK)</li>
            <li><strong>Availability</strong>: Tolerate (N-1)/2 node failures (e.g., 2 of 5)</li>
            <li><strong>Deterministic</strong>: Same log → same state machine state on all nodes</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Run this math before you pick cluster size. Write throughput and log entry size tell you replication bandwidth; snapshot frequency bounds log replay time on cold starts.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: default to Raft in the interview; leader election plus log replication is easier to whiteboard than Paxos phases.</p>
          </div>

          <p>
            Walk your interviewer through leader election and log replication as the two core loops, foundational to <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover &amp; Leader Election</Link>. Consensus algorithms elect a single leader per term, replicate a totally ordered log to a majority of nodes,
            and apply committed entries to a state machine. Raft is the interview default (easier to explain than Paxos),
            but staff probes expect you to articulate safety (no split-brain commits) and liveness (leader election on failure). I draw one leader, N followers, and the majority commit quorum explicitly.
          </p>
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
          <p>I start with the Raft state machine because follower → candidate → leader transitions are what your interviewer will whiteboard first.</p>
          <section>
            <h3>Raft State Machine (Follower → Candidate → Leader)</h3>
            <p>Walk through the three states and the safety invariant: committed entries must appear in all future leader logs.</p>
            <CodeBlock language="text" code={`FOLLOWER: Accept AppendEntries from leader; reset election timer on heartbeat.
CANDIDATE: On election timeout → increment term, vote for self, RequestVote RPC.
LEADER: Send heartbeats; replicate client writes via AppendEntries; commit when majority ack.

Safety invariant: if entry committed in term T, it appears in logs of all future leaders.`} />
          </section>
          <section>
            <h3>Log Matching &amp; Consistency Check</h3>
            <CodeBlock language="text" code={`AppendEntries carries prev_log_index + prev_log_term.
Follower rejects if its log doesn't match at that index, forcing the leader to decrement until logs align.
This overwrites conflicting uncommitted entries on minority partitions after heal.`} />
          </section>
          <section>
            <h3>Snapshotting &amp; Log Compaction</h3>
            <p>Snapshotting prevents unbounded log growth on disk and accelerates restart recovery, linking to <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL) and Data Durability</Link>.</p>
            <CodeBlock language="text" code={`Without snapshots: log grows unbounded → replay on restart takes minutes.
InstallSnapshot RPC: leader sends compressed state machine snapshot + last included index/term.
Follower discards log prefix before snapshot index. Trade-off: snapshot frequency vs replay time.`} />
          </section>
          <section>
            <h3>Kafka KRaft (Raft in Production)</h3>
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

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Goal: totally ordered log across unreliable nodes (8 min)</li>
                  <li>Raft leader election and log replication loops (9 min)</li>
                  <li>Know AppendEntries prev_log_index alignment rules (8 min)</li>
                </ul>
              </li>
              <li>State the goal first: agree on a totally ordered log across unreliable nodes with one leader, a majority quorum, and linearizable writes.</li>
              <li>Walk through Raft leader election: heartbeat timeout → increment term → RequestVote → majority wins; at most one leader per term.</li>
              <li>Explain log replication via AppendEntries with <code>prev_log_index</code> + <code>prev_log_term</code>: follower rejects mismatches, leader backtracks until logs align.</li>
              <li>Split-brain prevention: minority partition (2 of 5 nodes) cannot elect a leader, because majority overlap guarantees safety.</li>
              <li>Cover snapshots for log compaction and joint consensus for membership changes: never change quorum size in a single step.</li>
              <li>Mention real deployments: etcd (Kubernetes), Consul, CockroachDB Multi-Raft; interviewers want concrete examples, not just theory, often integrated into <Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery</Link>.</li>
              <li>Common pitfall: starting with Paxos notation; Raft&apos;s explicit leader model is easier to explain and what most production systems actually implement.</li>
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
            <p>Consensus trades write throughput against fault tolerance, introducing odd-sized clusters and a leader bottleneck.</p>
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
