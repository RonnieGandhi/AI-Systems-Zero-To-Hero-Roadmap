import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Cluster size", calculation: "Given: 2f+1 nodes tolerate f failures, so 3, 5 and 7 nodes tolerate 1, 2 and 3", value: "3 (dev), 5 (prod), 7 (highly critical)" },
  { metric: "Writes / sec", calculation: "Assumed range for one Raft group: 10K to 100K writes/sec x 86,400 s = 864M to 8.64B writes/day", value: "10K to 100K" },
  { metric: "Read / sec", calculation: "Assumed target: reads are served by followers (stale or Read Index) so they do not load the leader", value: "100K+ (with read-only followers)" },
  { metric: "Log entry size", calculation: "Given", value: "~100 to 500 bytes" },
  { metric: "Log growth", calculation: "100K entries/sec x 200 bytes", value: "20 MB/sec" },
  { metric: "Snapshot interval", calculation: "Given: whichever limit is hit first. 10K entries of 200 bytes is only 2 MB, so the entry count fires first unless entries exceed about 10 KB (100 MB ÷ 10K)", value: "Every 10K entries or 100 MB" },
  { metric: "Election timeout (failure detection)", calculation: "Given: randomized per follower so that timers rarely expire together", value: "150 to 300ms (Raft election timeout)" },
  { metric: "Heartbeat interval", calculation: "Given: about a third of the election timeout (50ms against 150ms, 100ms against 300ms), so about three heartbeats fit in one timeout window", value: "50 to 100ms" },
  { metric: "Failover, detection and election (protocol)", calculation: "Timer expiry (up to 300ms) + one RequestVote round trip, so about 300ms when the vote does not split. A split vote adds another randomized wait of 150 to 300ms. The Raft paper measured a 513ms worst case over 1000 trials in its five server test cluster with a narrower 150 to 200ms range, so about 500ms is the tuned lab figure. Production systems use longer timeouts (etcd defaults to a 1000ms election timeout with 100ms heartbeats, and randomizes the wait between one and two timeouts), which puts detection alone at about 1 to 2 seconds. The planning figure is therefore a range and not a hard bound", value: "~0.5 to 2s (0.5s tuned like the Raft paper, 1 to 2s at etcd defaults)" },
  { metric: "Failover, client-visible recovery (SLO)", calculation: "Adds client timeouts on the dead leader, leader rediscovery, retry backoff and any extra elections, so it is deliberately far looser than the protocol figure", value: "< 30s" },
];

const comparisonRows = [
  { aspect: "Understandability", raft: "Designed to be simple", paxos: "Notoriously complex", zab: "Medium" },
  { aspect: "Leader", raft: "Strong leader, required for every write", paxos: "Distinguished proposer, an optimization and not required for safety", zab: "Leader" },
  { aspect: "Log", raft: "Contiguous, no gaps", paxos: "Can have gaps, fill later", zab: "Contiguous" },
  { aspect: "Membership change", raft: "Joint consensus", paxos: "Complex", zab: "Reconfiguration committed through atomic broadcast" },
  { aspect: "Used by", raft: "etcd, CockroachDB, TiKV, Kafka (KRaft)", paxos: "Spanner (Multi-Paxos), Chubby, Cassandra LWT (single-decree Paxos)", zab: "ZooKeeper" },
  { aspect: "Rounds for commit", raft: "1 (AppendEntries)", paxos: "2 (prepare + accept), or 1 once a stable leader has prepared", zab: "1 (proposal)" },
];

const failoverRows = [
  {
    scenario: "Election window",
    measures: "Randomized follower timer, counted from the last heartbeat it received",
    figure: "150 to 300ms",
  },
  {
    scenario: "Detection and election (protocol)",
    measures: "Leader failure until the new leader accepts writes on a healthy network. The timer expires (up to 300ms), one RequestVote round trip wins a majority, and an occasional split vote adds another randomized wait. The lower end follows the Raft paper (513ms worst case over 1000 trials with a 150 to 200ms timeout range) and the upper end follows production defaults such as etcd (1000ms election timeout, randomized between one and two timeouts)",
    figure: "~0.5 to 2s planning range",
  },
  {
    scenario: "Client-visible recovery (SLO)",
    measures: "Leader failure until a client write succeeds again. It adds client timeouts on the dead leader, leader rediscovery, retry backoff and any further elections or apply backlog on the new leader",
    figure: "< 30s",
  },
  {
    scenario: "Mistuned timeout (example)",
    measures: "An election timeout of 5 seconds, so detection alone takes 5 seconds before any vote starts",
    figure: "5s of write unavailability",
  },
];

const kafkaEventDesign = `Kafka KRaft Controller Log (Raft in Production: NOT a generic event bus)

Kafka metadata quorum (KRaft mode, since Kafka 3.3):
  - 3 to 5 controller nodes run Raft consensus on the metadata log
  - Leader replicates: topic configs, partition assignments, broker registrations
  - Commit rule: a metadata entry is committed when a majority of controllers acknowledge it
  - Replaces ZooKeeper, which used ZAB (a leader based atomic broadcast protocol related to Paxos but not Paxos itself)

Partition leader election (per topic partition):
  - Each partition has one leader broker plus its ISR (in-sync replicas)
  - Leader replicates log entries to followers via Fetch requests
  - Unclean leader election is disabled by default (unclean.leader.election.enable=false), so only an ISR member can lead
  - With acks=all and min.insync.replicas=2, a write is acknowledged only after at least 2 replicas have it

Compared to application-level Raft (etcd, Consul):
  - KRaft: Raft over a small cluster metadata log, while the data plane replicates partition logs through ISR (not Raft) at millions msg/sec
  - etcd Raft: optimized for small KV config stores (thousands ops/sec)
  - Both Raft deployments: single leader per term, majority quorum, linearizable writes

This problem designs consensus primitives. Kafka is an example consumer of Raft, not a user-facing event bus here`;

const commonApiErrors = buildApiErrors(
  [],
  [
    "307 Temporary Redirect: this node is a follower, retry the same request against the leader address in the Location header",
    "503 Service Unavailable: no leader is elected or a quorum is unreachable, retry with backoff until an election completes",
  ],
);

export const content: ProblemContent = {
  slug: "84-distributed-consensus-raft-paxos",
  quickCard: {
    kind: "hld",
    archetype: "A replicated state machine over 2f+1 nodes where one leader per term orders a log and a majority quorum makes every commit safe.",
    decisions: [
      { choice: "Raft over Multi-Paxos as the default", why: "A strong leader and a gap-free log are easier to get right, and etcd, CockroachDB and TiKV run it." },
      { choice: "Randomized election timeout of 150 to 300ms", why: "Too short causes false elections and too long stretches unavailability. Plan for 0.5 to 2s failover (Raft paper: 513ms worst case)." },
      { choice: "Commit once a majority acknowledges AppendEntries", why: "One round trip commits, and any two majorities share a node, so two leaders cannot both win the same term." },
      { choice: "Consistency check on `prev_log_index` and `prev_log_term`", why: "Followers reject mismatches and the leader backtracks, which overwrites uncommitted entries left on a healed minority." },
      { choice: "Joint consensus for membership changes", why: "During `C_old,new` a decision needs a majority of both configs, so two independent majorities never exist mid-change." },
    ],
    numbers: [
      { label: "production cluster size", value: "5 (prod)" },
      { label: "election timeout", value: "150 to 300ms" },
      { label: "heartbeat interval", value: "50 to 100ms" },
      { label: "client-visible failover SLO", value: "< 30s" },
    ],
    failures: [
      { what: "Partition splits 5 nodes into 3 and 2", fix: "The 2-node side cannot reach 3 votes so it accepts no writes. On heal it sees the higher term and resyncs from the leader." },
      { what: "Election storm of continuous re-elections", fix: "Check slow fsyncs and GC pauses, raise the election timeout and enable pre-vote." },
      { what: "Stale reads from a lease-based leader after clock drift", fix: "Use monotonic clocks with conservative leases, or Read Index so the leader confirms leadership first." },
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
    slug: "84-distributed-consensus-raft-paxos",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Explain leader election, log replication and the safety argument without hand-waving: one leader per term, a majority quorum on every commit, and the log matching check on prev_log_index and prev_log_term. Be ready to draw the 5-node cluster with a commit index and one uncommitted entry.",
      arch50:
        "Compare Raft, Multi-Paxos and ZAB on leader model, log gaps and rounds per commit, and say when to use etcd or Consul rather than building consensus yourself. Cover linearizable reads (Read Index versus lease reads), snapshots with InstallSnapshot, and election timeout tuning with pre-vote.",
      arch75:
        "Go deep on membership changes with joint consensus, split brain and partition behavior, and scaling past one Raft group with Multi-Raft. Be ready for failure cases such as election storms, stale lease reads after clock drift, corrupted follower logs, and why protocol failover (about 0.5 to 2s) differs from the client-visible failover SLO (30s).",
    },
    preamble: {
      prompt:
        "Design a replicated state machine in which a cluster of nodes agrees on one ordered log of commands despite crashes and network partitions. Use Raft as the default algorithm and explain where Multi-Paxos differs. Clients write to and read from a linearizable key-value or config store built on top of the log.",
      clarifyingQuestions: [
        {
          question: "How many simultaneous node failures must the cluster survive?",
          why: "A cluster of 2f+1 nodes survives f failures, so tolerating 2 failures means 5 nodes and a quorum of 3. This sets the cluster size, the commit quorum and the write latency, because every commit waits for the third acknowledgement.",
        },
        {
          question: "Must every read be linearizable, or can some reads be stale?",
          why: "Linearizable reads need a Read Index round with a majority or a leader lease, while stale follower reads scale reads across every node for free. This decides whether 100K+ reads per second is reachable and whether we depend on clock behavior.",
        },
        {
          question: "Is membership fixed, or must nodes be added and replaced without downtime?",
          why: "Dynamic membership needs joint consensus or one server at a time changes, plus a catch-up phase for new nodes, which is the hardest part of Raft to get right. A fixed cluster lets us skip it.",
        },
        {
          question: "Does the cluster live in one low-latency region or span regions?",
          why: "Cross-region round trips force larger election timeouts and make every commit wait a long majority round trip. That pushes the design towards a single-region quorum with non-voting replicas elsewhere, or per-region Raft groups.",
        },
      ],
      inScope: [
        "Leader election with randomized timeouts and pre-vote",
        "Log replication with the prev_log_index and prev_log_term consistency check",
        "Safety properties: election safety, log matching and leader completeness",
        "Linearizable reads, snapshots and membership changes through joint consensus",
      ],
      outOfScope: [
        "Byzantine fault tolerance (PBFT), because nodes only crash and are never malicious",
        "A full production key-value store on top of the log, which is the application layer",
        "Cross-range transactions (two-phase commit over Multi-Raft groups) beyond a short mention",
        "Detailed batching and pipelining tuning beyond the optimization summary",
      ],
      assumptions: [
        "5-node production cluster that tolerates 2 failures with a quorum of 3 (3 nodes for dev, 7 for highly critical systems)",
        "Crash-stop failures only, with a persistent WAL on every node and an fsync before each acknowledgement",
        "10K to 100K writes per second with 100 to 500 byte entries, so at a typical 200 bytes the log grows by up to 20 MB per second (up to 50 MB per second if every entry were 500 bytes)",
        "Heartbeats every 50 to 100ms and a randomized election timeout of 150 to 300ms inside one low-latency region",
        "Snapshots every 10K entries or 100 MB, whichever limit is hit first",
        "Protocol failover planned as a range of about 0.5 to 2s (about 0.5s with 150 to 300ms timeouts as in the Raft paper, 1 to 2s at etcd defaults), with a 30s SLO for full client-visible recovery",
      ],
    },
    probes: [
      {
        question: "How does Raft prevent split brain?",
        answer:
          "A node grants at most one vote per term and a candidate needs a majority of the cluster, so at most one leader can win any given term. Any two majorities of a 5-node cluster share at least one node, which is why a 2-node minority can never collect the 3 votes it needs. An old leader steps down as soon as it sees a higher term, and leader completeness means every later leader already holds each entry committed in an earlier term, because voters refuse candidates whose logs are less up to date.",
        level: "staff",
      },
      {
        question: "What happens to writes during a network partition and after it heals?",
        answer:
          "In a 3 and 2 split of a 5-node cluster, the 3-node side keeps committing writes, electing a new leader if the old one was on the other side. The 2-node side cannot gather 3 votes, so clients there get errors instead of stale commits, and an old leader stranded there can append entries but never commit them. When the partition heals, the minority nodes see the higher term and revert to followers, and the consistency check on prev_log_index and prev_log_term overwrites their uncommitted entries, which is the log matching property at work.",
        level: "senior",
      },
      {
        question: "Raft or Multi-Paxos: when would you choose each?",
        answer:
          "Default to Raft because a strong leader and a gap-free log are easier to implement and reason about, which is why etcd, CockroachDB and TiKV use it. Multi-Paxos allows gaps that are filled later and needs 2 rounds (prepare and accept) until a stable leader has prepared, so it is more flexible but notoriously harder to get right, and Spanner is a well-known user. ZAB in ZooKeeper also uses a leader and a contiguous log, but it is built for atomic broadcast. Pick a Paxos variant only when an existing system already runs it or you need its flexibility.",
        level: "senior",
      },
      {
        question: "How do you add or remove nodes safely?",
        answer:
          "Joint consensus moves through two configurations. The leader logs C_old,new and each server uses it as soon as it is appended, so every decision needs a majority of the old configuration and a majority of the new one, which means two independent majorities never exist. Once C_old,new commits, the leader logs C_new, and when that commits only the new configuration rules apply. The simpler alternative, which etcd uses, changes one voting member at a time (3 to 4 to 5 or 5 to 4 to 3), because any old majority and new majority overlap, and the new node catches up as a non-voting learner before it receives a vote. A leader must also commit an entry from its own term, such as the no-op, before it starts a single-server change, because the original description in the Raft dissertation had a safety bug that this rule fixes. CockroachDB uses joint consensus so that a replica swap is one atomic step.",
        level: "staff",
      },
      {
        question: "Leader failover is slow or elections are too frequent. How do you tune them?",
        answer:
          "Use a randomized election timeout of 150 to 300ms so followers rarely time out together and split the vote. Too short causes false elections on a network hiccup and too long stretches write unavailability after a real failure. Keep heartbeats at 50 to 100ms, about a third of the timeout so one lost heartbeat is harmless. The conservative rule of thumb heartbeat = election timeout / 10 would mean 15 to 30ms against the same timeout, which tolerates more loss but roughly triples heartbeat traffic, so choose it only on a lossy or jittery network. Enable pre-vote so a node that was partitioned cannot raise the term and force a healthy leader to step down when it rejoins.",
        level: "senior",
      },
      {
        question: "How do you serve linearizable reads without appending every read to the log?",
        answer:
          "With Read Index the leader (which must first have committed an entry from its own term, which is another reason for the no-op) records its current commit index, confirms it is still leader through a heartbeat round with a majority, waits until its state machine has applied through that index, and then answers locally, so there is no log append or disk write. A lease-based read skips the heartbeat round and answers while the leader's time-limited lease is valid, which is faster but can return stale data after a clock skew or a long pause, so it needs monotonic clocks and conservative lease timing. A follower can offer linearizable reads too by asking the leader for its commit index and waiting to catch up, which spreads read load towards the 100K+ reads per second target.",
        level: "staff",
      },
      {
        question: "Why is protocol failover planned at 0.5 to 2s while the failover SLO is under 30s?",
        answer:
          "They measure different things. Detection and election covers the follower timer expiring (up to 300ms), one RequestVote round trip, and an occasional split vote. The Raft paper measured about 513ms worst case over 1000 trials with randomized 150 to 200ms timeouts, while production systems use longer timeouts (etcd defaults to a 1000ms election timeout, randomized between one and two timeouts), so the planning figure is a range of about 0.5 to 2s on a healthy network. Client-visible recovery also includes clients timing out on the dead leader, rediscovering the new one through the client library or service discovery, retrying with backoff, and the new leader applying any committed backlog, so it needs a far looser budget of 30s. The first number is a protocol property to tune with timeouts, and the second is an end-to-end SLO to protect with client retry policy.",
        level: "staff",
      },
      {
        question: "What breaks first at 10x the write load?",
        answer:
          "The leader, because it fsyncs every entry to its WAL and sends each entry to all 4 followers. At the 100K entries per second ceiling with 200 byte entries that is 20 MB per second of log and about 80 MB per second of leader egress, so at 10x (1M entries per second) the leader would need 200 MB per second of disk writes and 800 MB per second of network. Batching and pipelining AppendEntries amortize fsyncs and round trips, but the lasting fix is Multi-Raft, which splits the key space into ranges that each run their own group with leaders spread across nodes, at the cost of two-phase commit for cross-range transactions.",
        level: "senior",
      },
      {
        question: "When would you not build your own consensus layer?",
        answer:
          "Almost always, because etcd, Consul and ZooKeeper have years of battle testing on edge cases such as membership changes, disk faults and clock behavior. Build your own only when you need custom performance at hyperscale, when you are a database company like CockroachDB or TiKV, or in an academic setting. Application teams should use a managed coordination service for metadata and coordination, and keep bulk data on primary replication or ISR replication.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single Raft group with basic election and replication",
        description:
          "Five nodes run one Raft group. The leader handles all client writes and replicates them with AppendEntries, followers apply committed entries to an in-memory state machine, and every node fsyncs a WAL before acknowledging. Reads go through the leader.",
        components: ["Leader election with randomized timeout", "AppendEntries RPC and commit index tracking", "Persistent WAL with CRC32 and fsync", "Leader-only reads"],
        trigger: "The log outgrows the disk or restart replay takes minutes, or clients need linearizable follower reads and membership changes without downtime.",
      },
      {
        phase: "Phase 2: Production hardening",
        description:
          "Add snapshots with InstallSnapshot for log compaction (every 10K entries or 100 MB), pre-vote against election storms, Read Index and lease reads for linearizable reads without log appends, batched and pipelined AppendEntries, and membership changes with a catch-up phase for new nodes.",
        components: ["Snapshot and InstallSnapshot RPC", "Pre-vote", "Read Index and lease reads", "Joint consensus or one-server-at-a-time changes", "Metrics and alerting on leader changes"],
        trigger: "The leader saturates its WAL fsync rate or network (about 80 MB per second of egress at 100K entries per second), or the key space no longer fits one node.",
      },
      {
        phase: "Phase 3: Application layer and Multi-Raft scale-out",
        description:
          "A key-value or config state machine applies committed entries and exposes a watch API. The key space splits into ranges that each run their own Raft group, and non-voting learner replicas serve a secondary region.",
        components: ["KV state machine", "Watch and notify API", "Multi-Raft ranges", "Non-voting learner replicas", "Automated failover runbooks"],
        trigger: "Cross-range transactions require two-phase commit on top of Raft, or the config service SLO requires sub-second failover in every region.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Write availability (quorum reachable)",
          target: "99.99%",
          rationale: "Writes need a majority, so the cluster is unavailable whenever 3 of 5 nodes are down or partitioned away.",
        },
        {
          metric: "Leader detection and election after failure (protocol)",
          target: "~0.5 to 2s planning range",
          rationale: "With a 150 to 300ms randomized election timeout the figure is about 0.5s (the Raft paper measured 513ms worst case), and at etcd defaults (1000ms timeout) it is about 1 to 2s, plus one RequestVote round trip and an occasional split vote, assuming a healthy network.",
        },
        {
          metric: "Client-visible failover recovery",
          target: "< 30s",
          rationale: "Adds client timeouts, leader rediscovery, retry backoff, extra elections and the new leader applying its committed backlog, so it is much looser than the protocol figure.",
        },
        {
          metric: "Leader changes",
          target: "< 5 per minute",
          rationale: "More changes than this signal an election storm from network latency, slow disk fsyncs or an overloaded leader, which hurts write availability even though safety holds.",
        },
        {
          metric: "Log replication lag",
          target: "< 100ms p99",
          rationale: "A follower behind the leader serves staler follower reads and takes longer to answer Read Index requests.",
        },
      ],
      incidents: [
        {
          scenario: "Split brain suspected (two nodes report themselves as leader)",
          detection: "Conflicting term numbers in metrics and divergent commit indices. A stale leader cannot commit, so this is usually an old leader in a minority partition that has not yet seen the higher term.",
          mitigation:
            "Pause client writes, identify the true leader as the one with the highest term and a complete log, and force the stale leader to step down. Never assign a leader by hand without checking terms.",
        },
        {
          scenario: "Follower log corruption after a disk failure",
          detection: "CRC32 checksum mismatch on WAL replay, or the node fails to rejoin the cluster.",
          mitigation:
            "Remove the node from the cluster, wipe its data, and rejoin it as a new follower, after which the leader replicates the full log or sends a snapshot.",
        },
        {
          scenario: "Election storm (continuous re-elections)",
          detection: "More than 5 leader changes per minute together with elevated client errors.",
          mitigation:
            "Check network latency between nodes, look for slow fsyncs, CPU starvation or GC pauses that delay heartbeats, raise the election timeout, and enable pre-vote. Election timers measure local elapsed time, so a clock offset between nodes does not cause false timeouts.",
        },
        {
          scenario: "Stale reads from a lease-based leader after clock drift or a long pause",
          detection: "Read audits return values older than the last committed write, and clock drift or long pause alerts fire on the leader.",
          mitigation:
            "Switch affected reads to Read Index so the leader confirms leadership with a majority before answering, and restore monotonic clocks with a conservative lease duration.",
        },
      ],
      costDrivers: [
        "A minimum of 5 nodes for production (3 for dev only, 7 for highly critical systems), because every voter adds replication fan-out and a vote to wait on.",
        "SSD IOPS for WAL appends, because every write is an fsync before acknowledgement unless writes are batched.",
        "Cross-AZ latency and transfer, because the leader sends every entry to 4 followers, which is about 80 MB per second of egress at 100K entries per second, and the latency adds directly to write latency and replication lag.",
      ],
      multiRegion:
        "Start with a single-region quorum. For multiple regions, either place non-voting learner replicas in the secondary region so cross-region writes stay off the commit path (a voting witness that stores only the log is a different tool, used to break ties between two data centers), or accept higher write latency for a cross-region quorum, in which case the election timeout must also exceed the cross-region round trip. CockroachDB pins range leases per region for geo-partitioning.",
    },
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
            <li><strong>Leader election</strong>: automatically elect a leader and re-elect on failure</li>
            <li><strong>Log replication</strong>: the leader replicates log entries to followers in order</li>
            <li><strong>Linearizable reads and writes</strong>: clients see the most recent committed value</li>
            <li><strong>Membership changes</strong>: add or remove nodes without downtime (joint consensus)</li>
            <li><strong>Snapshot support</strong>: compact the log by snapshotting the state machine</li>
            <li><strong>Client request forwarding</strong>: followers redirect clients to the leader</li>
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
          <p>Your interviewer will care most about safety versus liveness, which ties directly to <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem &amp; Consistency Models</Link>. Safety is non-negotiable because a split-brain commit corrupts data, while liveness requires a majority quorum, so articulate both before drawing nodes.</p>
          <ul>
            <li><strong>Safety</strong>: Never return incorrect results, even during partitions (no split-brain)</li>
            <li><strong>Liveness</strong>: The system makes progress as long as a majority of nodes are alive (N/2 + 1)</li>
            <li><strong>Latency</strong>: A write commits in 1 round-trip from the leader to a majority of followers</li>
            <li><strong>Durability</strong>: Committed entries are never lost (persisted to stable storage before the ACK)</li>
            <li><strong>Availability</strong>: Tolerate (N-1)/2 node failures (e.g., 2 of 5)</li>
            <li><strong>Deterministic</strong>: The same log produces the same state machine state on all nodes</li>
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
          <p>Run this math before you pick cluster size. Write throughput and log entry size tell you replication bandwidth, and snapshot frequency bounds log replay time on cold starts.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Log growth of 20 MB/sec is about 1.7 TB per day if the log were never compacted (20 MB x 86,400 s), which is why snapshots exist. In a 5-node cluster the leader sends each entry to 4 followers, so replication egress at the 100K entries/sec ceiling is about 80 MB/sec (4 x 20 MB/sec), and that leader bottleneck is what Multi-Raft later relieves. The snapshot thresholds pace differently across the write range. At the 10K writes/sec floor a snapshot lands about once per second, and at the 100K writes/sec ceiling the 10K entry limit would trigger one every 100ms, so a deployment at the ceiling would raise the entry threshold and let the 100 MB bound pace snapshots at one every 5 seconds (100 MB ÷ 20 MB/sec).
          </p>
          <p>
            Two failover figures appear in the table because they answer different questions. About 0.5 to 2s is the planning range for detection and election at the protocol level on a healthy network, with about 0.5s at the tuned 150 to 300ms timeouts of the Raft paper and 1 to 2s at production defaults such as etcd. The 30s SLO is the budget for full client-visible recovery, which also includes client timeouts, leader rediscovery and retries.
          </p>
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
            <p className="text-sm text-muted">In the room: default to Raft in the interview, because leader election plus log replication is easier to whiteboard than Paxos phases.</p>
          </div>

          <p>
            Walk your interviewer through leader election and log replication as the two core loops, which are foundational to <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover &amp; Leader Election</Link>. Consensus algorithms elect a single leader per term, replicate a totally ordered log to a majority of nodes,
            and apply committed entries to a state machine. Raft is the interview default because it is easier to explain than Paxos,
            but staff probes expect you to articulate safety (no split-brain commits) and liveness (leader election on failure). I draw one leader, N followers, and the majority commit quorum explicitly.
          </p>
          <AsciiDiagram diagram={architectureAscii} />

          <section>
            <h3>Raft Leader Election</h3>
            <p>Followers watch for heartbeats, and the first one whose randomized timer expires becomes a candidate and asks for votes. The timing numbers below are the ones the diagram shows.</p>
            <CodeBlock language="text" code={`Normal operation:
  - Leader sends heartbeats (empty AppendEntries) every 50 to 100ms
  - Followers reset their election timer on each heartbeat
  - Election timeout is randomized per follower in 150 to 300ms,
    so about three heartbeats fit inside one timeout window when the heartbeat is scaled
    to the timeout (50ms against 150ms, 100ms against 300ms)
  - etcd defaults for comparison: 100ms heartbeat, 1000ms election timeout

Leader failure:
  1. Follower's election timer expires (random: 150 to 300ms)
  2. Follower increments term, transitions to CANDIDATE
  3. Votes for self, sends RequestVote to all peers
  4. Includes: candidate's term, last log index, last log term
  5. Other nodes vote YES if: candidate's term >= voter's term, voter hasn't voted in that term,
     candidate's log is at least as up-to-date (higher last log term wins,
     and on equal last log terms the longer log wins)
  6. If candidate gets majority, it becomes LEADER
  7. If another leader is discovered (AppendEntries from a term at least as high as the candidate's)
     or any message carries a higher term, it reverts to FOLLOWER
  8. If neither happens before the timer expires again (a split vote),
     it increments the term and retries with a new random timeout`} />
            <p>
              Two failover figures come out of this loop. Detection and election at the protocol level is planned as a range of about 0.5 to 2s on a healthy network, made of the timer expiry (up to 300ms at the tuned setting, 1 to 2s at etcd defaults), one RequestVote round trip, and an occasional split vote. Full client-visible recovery is held to the 30s SLO because clients must also time out on the dead leader, rediscover the new one and retry, and the new leader may still need to apply committed entries before it answers reads.
            </p>
          </section>

          <section>
            <h3>Log Replication</h3>
            <p>Every write goes through the leader, which orders it in the log, replicates it, and commits it once a majority has stored it.</p>
            <CodeBlock language="text" code={`1. Client sends write request to leader
2. Leader appends entry to local log: {term, index, command}
3. Leader sends AppendEntries RPC to all followers
4. Follower checks log consistency at prev_log_index and prev_log_term
5. If the check fails, the follower rejects and the leader backtracks until logs match
6. When a majority reply success, the leader commits the entry and applies it to the state machine
7. Commit index propagated to followers in next heartbeat`} />
            <p>
              A leader only advances the commit index by counting replicas of an entry from its own term. Entries from earlier terms become committed indirectly once a current-term entry on top of them commits, which is why a new leader typically appends a no-op entry as soon as it is elected.
            </p>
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
            <h3>Raft State Machine: Follower, Candidate, Leader</h3>
            <p>These three states are what your interviewer will whiteboard first, together with the safety invariant that committed entries must appear in all future leader logs.</p>
            <CodeBlock language="text" code={`FOLLOWER: Accept AppendEntries from leader, reset election timer on heartbeat.
CANDIDATE: On election timeout, increment term, vote for self and send RequestVote RPCs.
LEADER: Send heartbeats, replicate client writes via AppendEntries, commit when a majority acks.

Safety invariant: if entry committed in term T, it appears in logs of all future leaders.`} />
          </section>
          <section>
            <h3>Log Matching &amp; Consistency Check</h3>
            <p>The consistency check is what keeps every follower&apos;s log a prefix-compatible copy of the leader&apos;s log.</p>
            <CodeBlock language="text" code={`AppendEntries carries prev_log_index and prev_log_term.
Follower rejects if its log doesn't match at that index, forcing the leader to decrement until logs align.
This overwrites conflicting uncommitted entries on minority partitions after heal.

Log matching property: if two logs contain an entry with the same index and term,
the logs are identical in all entries up to that index.`} />
          </section>
          <section>
            <h3>Snapshotting &amp; Log Compaction</h3>
            <p>Snapshotting prevents unbounded log growth on disk and accelerates restart recovery, which links to <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL) and Data Durability</Link>.</p>
            <CodeBlock language="text" code={`Without snapshots the log grows unbounded, so replay on restart takes minutes.
InstallSnapshot RPC: leader sends compressed state machine snapshot + last included index/term.
Follower discards log prefix before snapshot index. Trade-off: snapshot frequency vs replay time.
The leader also uses it when a follower is so far behind that the entries it needs were already compacted.`} />
          </section>
          <section>
            <h3>Kafka KRaft (Raft in Production)</h3>
            <p>Kafka&apos;s KRaft mode shows Raft running in production, but only for cluster metadata, which is why it is a consumer of consensus here and not the system being designed.</p>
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
            <p>Nodes talk to each other over three RPCs. Heartbeats are AppendEntries calls with an empty entry list, and every response carries the responder&apos;s term so a stale leader or candidate learns about a higher term immediately.</p>
            <CodeBlock language="typescript" code={`// Inter-node Raft RPCs (gRPC service RaftNode)
// Terms, indexes and commit positions are uint64 on the wire, shown here as number
interface RaftNode {
  // Leader to follower: replicate entries, or send an empty list as a heartbeat
  AppendEntries(req: AppendEntriesRequest): AppendEntriesResponse;
  // Candidate to peers: ask for a vote in a new term
  RequestVote(req: RequestVoteRequest): RequestVoteResponse;
  // Leader to a far-behind follower: send a snapshot instead of compacted entries
  InstallSnapshot(req: InstallSnapshotRequest): InstallSnapshotResponse;
}

interface AppendEntriesRequest {
  term: number;
  leader_id: string;
  prev_log_index: number;  // index of the entry just before the new ones
  prev_log_term: number;   // term of that entry, used by the consistency check
  entries: LogEntry[];     // empty for a heartbeat
  leader_commit: number;   // leader's commit index
}

interface AppendEntriesResponse {
  term: number;            // responder's current term
  success: boolean;        // false when the consistency check fails
}

interface RequestVoteRequest {
  term: number;
  candidate_id: string;
  last_log_index: number;
  last_log_term: number;
}

interface RequestVoteResponse {
  term: number;
  vote_granted: boolean;
}

interface InstallSnapshotRequest {
  term: number;
  leader_id: string;
  last_included_index: number;
  last_included_term: number;
  data: bytes;             // compressed state machine snapshot
}

interface InstallSnapshotResponse {
  term: number;
}

interface LogEntry {
  term: number;
  index: number;
  command: bytes;
  type: EntryType;         // client command, membership configuration or leader no-op
}

type EntryType = "COMMAND" | "CONFIG" | "NOOP";`} />
          </section>

          <section>
            <h3>Client API</h3>
            <p>Clients can contact any node. A follower either redirects the request to the leader or forwards it, and a read states whether it needs linearizable or stale semantics.</p>
            <CodeBlock language="text" code={`PUT    /api/kv/{key}              Write key-value (linearizable)
GET    /api/kv/{key}              Read key-value (linearizable or stale)
DELETE /api/kv/{key}              Delete key
GET    /api/cluster/status        Cluster health, leader info
POST   /api/cluster/add_node      Add node (membership change)
POST   /api/cluster/remove_node   Remove node`} />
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
            <p>Each node appends entries to segment files and fsyncs before acknowledging, so a committed entry survives a crash on a majority of nodes.</p>
            <CodeBlock language="text" code={`File: wal-segment-00042.log
Each entry (fixed binary framing, with the command bytes, for example protobuf, in the data field):
┌────────────┬───────────┬──────────┬──────────┬───────────┐
│ Length(4B) │ CRC32(4B) │ Term(8B) │ Index(8B)│ Data(var) │
└────────────┴───────────┴──────────┴──────────┴───────────┘

- CRC32 for corruption detection
- fsync after every append (safety) or batch fsync (performance)
- Segment rotation: new file every 64 MB`} />
          </section>

          <section>
            <h3>Persisted State</h3>
            <p>Raft must persist the current term, the vote and the log before it answers any RPC. A node that forgot its vote after a restart could vote twice in the same term and break election safety.</p>
            <CodeBlock language="json" code={`{
  "current_term": 42,
  "voted_for": "node-1",
  "log": [...],
  "snapshot": {
    "last_included_index": 10000,
    "last_included_term": 38,
    "state_machine_data": "<binary>"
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
            <p>A partition can strand an old leader on the minority side, but it can never commit there, and the majority side elects a new leader in a higher term.</p>
            <CodeBlock language="text" code={`Scenario: Network partition splits 5-node cluster into [A, B, C] and [D, E]

Partition [A, B, C] (3 nodes = majority):
  - Continues operating normally (electing a new leader if the old one was in [D, E])
  - All writes succeed

Partition [D, E] (2 nodes = minority):
  - Cannot elect leader (need 3 votes, only have 2)
  - No writes accepted
  - An old leader here keeps its role only until it sees the higher term,
    and it can never commit because it cannot reach a majority

When partition heals:
  - D and E discover higher term from majority
  - Revert to followers, sync log from new leader

KEY GUARANTEE: At most ONE leader per term, and only a leader backed by a majority can commit
  - Because you need majority to win election
  - Two majorities always overlap by at least one node`} />
          </section>

          <section>
            <h3>Read Scalability</h3>
            <p>Reads trade freshness against latency. The linearizable options avoid appending reads to the log, while follower reads scale best but may be stale.</p>
            <CodeBlock language="text" code={`1. Follower Reads (stale, simplest): Read from any follower
2. Read Index (linearizable, no log append or disk I/O): the leader records its commit index,
   confirms it is still leader with a heartbeat round to a majority, waits until it has applied
   through that index, and then answers
3. Lease-Based Reads (linearizable, lowest latency): the leader answers locally
   while its time-limited lease is valid
4. Follower Reads with Read Index: the follower asks the leader for its commit index,
   waits to catch up, and then answers locally`} />
          </section>

          <section>
            <h3>Membership Changes (Joint Consensus)</h3>
            <p>Changing the voter set in one step could let the old and new configurations each elect a leader, so Raft inserts a joint configuration between them.</p>
            <CodeBlock language="text" code={`Raft solution: Joint Consensus (two-phase)
  Phase 1: Leader logs C_old,new configuration entry
    - A server uses a configuration as soon as it is appended to its log
    - Both old AND new configs must agree (majority of old AND majority of new)
  Phase 2: Once C_old,new is committed, leader logs C_new configuration entry
    - Once C_new is committed, only new config rules apply

Single-server changes (the simpler variant, used by etcd):
  Only add or remove ONE node at a time (3 to 4 to 5 or 5 to 4 to 3)
  Any majority of the old config overlaps any majority of the new one
  The leader must first commit an entry from its own term (the no-op) before starting a change
  A new node joins as a non-voting learner and gets a vote only after it has caught up

CockroachDB uses joint consensus so that a replica swap (add one, remove one) is a single atomic change`} />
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
            <p>A single leader is the throughput limit, so most optimizations amortize its disk and network work or avoid log appends entirely.</p>
            <CodeBlock language="text" code={`1. Batching: Buffer multiple client requests, replicate as one AppendEntries
2. Pipeline: Send AppendEntries for index N+1 before N is acknowledged
3. Parallel AppendEntries: Send to all followers simultaneously
4. Pre-vote: Before starting an election, the candidate asks "would you vote for me?"
   without incrementing its term, so a rejoining node cannot disrupt a healthy leader
5. Read optimization: Lease-based reads (no log append needed for reads)`} />
          </section>

          <section>
            <h3>Where Raft/Paxos Is Used</h3>
            <ul>
              <li>etcd (the config store behind the <Link prefetch={false} href="/system-design/problems/119-kubernetes-control-plane" className="content-internal-link">Kubernetes Control Plane</Link>): <strong>Raft</strong></li>
              <li>ZooKeeper (Kafka, HBase, see <Link prefetch={false} href="/system-design/problems/106-distributed-coordination-zookeeper" className="content-internal-link">Distributed Coordination Service (ZooKeeper)</Link>): <strong>ZAB, a leader based atomic broadcast protocol related to Paxos but not Paxos itself</strong></li>
              <li>CockroachDB, TiKV: <strong>Multi-Raft</strong></li>
              <li>Google Spanner: <strong>Multi-Paxos</strong></li>
              <li>Kafka (KRaft mode, see <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka Architecture &amp; Guarantees</Link>): <strong>Raft</strong></li>
              <li>Consul: <strong>Raft</strong></li>
              <li>MongoDB replication: <strong>Raft-like</strong></li>
            </ul>
          </section>

          <section>
            <h3>Multi-Raft</h3>
            <p>One Raft group is limited to what a single leader can handle, so large systems run many groups side by side, which relates to <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding &amp; Partitioning</Link>.</p>
            <CodeBlock language="text" code={`Single Raft group: all data on 3 to 5 nodes, limited by a single node's disk/CPU

Multi-Raft (CockroachDB, TiKV):
  - Data split into ranges/regions (e.g., key range [a-f] maps to one Raft group)
  - Each range has its own Raft group (3 to 5 replicas)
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
              <li>Walk through Raft leader election: when the heartbeat timeout expires, a follower increments its term and sends RequestVote, and a majority of votes wins, with at most one leader per term.</li>
              <li>Explain log replication via AppendEntries with <code>prev_log_index</code> and <code>prev_log_term</code>, where the follower rejects mismatches and the leader backtracks until logs align.</li>
              <li>Split-brain prevention: a minority partition (2 of 5 nodes) cannot elect a leader, because majority overlap guarantees safety.</li>
              <li>Cover snapshots for log compaction and joint consensus for membership changes, and never jump from the old configuration to a very different new one without a joint phase or a one server at a time change.</li>
              <li>Mention real deployments such as etcd (Kubernetes), Consul and CockroachDB Multi-Raft, because interviewers want concrete examples and not just theory, which often ties into <Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery</Link>.</li>
              <li>Common pitfall: starting with Paxos notation. Raft&apos;s explicit leader model is easier to explain and is what most production systems actually implement.</li>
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
            <p>Consensus trades write throughput against fault tolerance, introducing odd-sized clusters and a leader bottleneck. An even-sized cluster adds a node without adding fault tolerance, since 4 nodes still tolerate only 1 failure (a quorum of 3), the same as 3 nodes.</p>
            <ContentTable
              headers={["Aspect", "Raft", "Multi-Paxos", "ZAB (ZooKeeper)"]}
              rows={comparisonRows}
            />
            <p>The quickest way to answer where Multi-Paxos differs is to place Raft&apos;s two loops on the two Paxos phases. Single-decree Paxos, as described in Paxos Made Simple, agrees on one value, and Multi-Paxos runs one such instance per log slot.</p>
            <CodeBlock language="text" code={`Single-decree Paxos (one value, majority of acceptors):
  Phase 1a prepare(n):    a proposer picks a unique, increasing proposal number n and asks a majority of acceptors
  Phase 1b promise(n):    an acceptor that has not promised a higher number promises to ignore proposals below n
                          and returns the highest numbered proposal (n', v') it has already accepted, if any
  Phase 2a accept(n, v):  after promises from a majority, the proposer sends v = the value of the highest numbered
                          accepted proposal reported in the promises, or its own value if none was reported
  Phase 2b accepted:      an acceptor accepts unless it has since promised a number above n
  Chosen:                 a value is chosen once a majority of acceptors have accepted the same proposal

Multi-Paxos (a log of values):
  One instance per log slot, and a stable leader runs phase 1 once for all future slots,
  so each later command needs only phase 2, which is one round trip, the same cost as a Raft AppendEntries
  A new leader repeats phase 1, re-proposes any value already accepted for a slot, and fills holes with no-ops

Rough mapping to Raft:
  Raft term       ~ Paxos proposal number
  RequestVote     ~ prepare and promise, plus the rule that the winner's log must be at least as up to date
  AppendEntries   ~ accept and accepted, for a contiguous log
  Raft never lets a node with a stale log win, so its log has no holes, while Multi-Paxos allows holes and repairs them later`} />
          </section>

          <section>
            <h3>Leader Election Trade-offs</h3>
            <p>The election timeout is the main tuning knob, and it pulls availability and stability in opposite directions.</p>
            <CodeBlock language="text" code={`Election timeout tuning:
  Too short (e.g., 50ms):
    ✓ Fast re-election, so high availability
    ✗ Network hiccup causes false elections

  Too long (e.g., 5 seconds):
    ✓ Stable leadership, no false elections
    ✗ When the leader fails, writes are unavailable for 5s

  Typical sweet spot: 150 to 300ms election timeout, 50 to 100ms heartbeat`} />
          </section>

          <section>
            <h3>Failover Time: Protocol Versus Client-Visible</h3>
            <p>The design quotes two failover figures, and they describe two different scenarios rather than a contradiction. The first is a property of the protocol on a healthy network, and the second is an end-to-end budget for what clients experience.</p>
            <ContentTable
              headers={["Scenario", "What it measures", "Figure"]}
              rows={failoverRows}
            />
            <p>
              The roughly 0.5 to 2s unavailability window is an accepted trade-off against allowing multiple leaders, which would risk data corruption. It is a typical worst case and not a hard bound, because Raft guarantees safety always but liveness only probabilistically, and repeated split votes would stretch it. The Raft paper measured a median downtime of 287ms with just 5ms of timeout randomness and a worst case of 513ms over 1000 trials with 50ms of randomness, which is the evidence behind the lower end of about half a second. Production systems choose longer timeouts for stability, so the upper end of 2s follows etcd defaults. The 30s SLO leaves room for that tail and for client behavior.
            </p>
          </section>

          <section>
            <h3>When Consensus is NOT Needed</h3>
            <p>Consensus is the right tool for metadata and coordination, as in the <Link prefetch={false} href="/system-design/problems/29-distributed-lock-manager" className="content-internal-link">Distributed Lock Manager</Link> and <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> designs, and the wrong tool for bulk data.</p>
            <CodeBlock language="text" code={`Use cases that DO need consensus:
  - Distributed lock, Leader election, Distributed counter
  - Configuration store, Distributed transactions

Use cases that DON'T need consensus:
  - Read-heavy data: simple primary+replica replication
  - Best-effort counters: Redis INCR, no consensus
  - Event logs (Kafka): partition leader with ISR
  - Caches: Redis cluster with async replication

Rule: use consensus for metadata and coordination, and use primary replication for data.`} />
          </section>

          <section>
            <h3>Linearizability vs Sequential vs Eventual</h3>
            <p>The consistency level you promise decides how reads are served, and Raft gives you the strongest one at a price.</p>
            <CodeBlock language="text" code={`Linearizability (Raft): Every op appears instantaneously between invocation and response.
  Cost: all reads through leader (or verify with majority)

Sequential consistency: Ops appear in a sequence consistent with program order.
  Does not map to real time.

Eventual consistency: All nodes converge eventually. No timing guarantees.

For Raft: Linearizable reads via leader.
  Optimization: Lease-based reads (a time-limited lease allows local reads without consensus).
  Risk: Clock drift or a long pause can cause stale reads. Use monotonic clocks + conservative lease timing.`} />
          </section>
        </div>
      ),
    },
  ],
};
