import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "84-distributed-consensus-raft-paxos",
  targetLevel: "staff",
  sheetGuidance: {
    arch25:
      "Theoretical backbone — staff interviewers expect you to explain leader election, log replication, and safety without hand-waving. Know Raft's Figure 2 rules.",
    arch50: "Compare Raft vs Multi-Paxos vs Zab (ZooKeeper). When to build vs use etcd/consul.",
    arch75: "Membership changes (joint consensus), split-brain prevention, and operational failure scenarios.",
  },
  preamble: {
    prompt:
      "Design a distributed consensus system (like Raft or Paxos) that allows a cluster of nodes to agree on a sequence of values despite failures.",
    clarifyingQuestions: [
      {
        question: "How many nodes can fail (f)?",
        why: "Quorum = 2f+1. 5 nodes tolerate 2 failures. Drives cluster sizing.",
      },
      {
        question: "Are we building consensus or using it (e.g., for a KV store)?",
        why: "Building Raft is the interview; using etcd is the production answer.",
      },
      {
        question: "What values are we agreeing on — config changes, client writes, or both?",
        why: "Membership changes require joint consensus — hardest part of Raft.",
      },
      {
        question: "Synchronous or asynchronous network model?",
        why: "Raft assumes eventually-delivered messages; safety holds regardless of timing.",
      },
    ],
    inScope: [
      "Leader election",
      "Log replication",
      "Safety (election safety, log matching, leader completeness)",
      "Fault tolerance (crash failures, not Byzantine)",
    ],
    outOfScope: [
      "Byzantine fault tolerance (PBFT)",
      "Full production KV store on top (mention as application layer)",
      "Performance optimization (batching, pipeline) — mention briefly",
    ],
    assumptions: [
      "Crash-stop failures only (not malicious nodes)",
      "5-node cluster (tolerates 2 failures)",
      "Persistent storage on each node (WAL)",
    ],
  },
  probes: [
    {
      question: "Explain how Raft prevents split brain.",
      answer:
        "Election safety: at most one leader per term. A node votes for at most one candidate per term. Leader completeness: if a log entry is committed in term T, it appears in all higher-term leader logs. Quorum overlap (2f+1): any two quorums share at least one node, so conflicting leaders can't both get majority votes in the same term. Old leaders step down when they see higher term.",
      level: "staff",
    },
    {
      question: "What happens during a network partition?",
      answer:
        "Minority partition: can't reach quorum → no commits, no new leader. Clients get errors (better than stale writes). Majority partition: elects new leader, continues serving. When partition heals: follower with stale log discovers higher term, steps down, replicates missing entries from new leader. Conflicting uncommitted entries on minority are overwritten (log matching property).",
      level: "staff",
    },
    {
      question: "Raft vs Multi-Paxos — when would you choose each?",
      answer:
        "Raft: easier to understand and implement correctly; strong leader simplifies reasoning; used in etcd, CockroachDB, TiKV. Multi-Paxos: no strong leader required (less efficient but more flexible); harder to implement; used in Chubby. For interviews: default to Raft unless asked about leaderless consensus. Production: use etcd — don't build consensus from scratch.",
      level: "staff",
    },
    {
      question: "How do you add/remove nodes safely?",
      answer:
        "Joint consensus (Raft §6): transition through joint configuration C_old,new where quorum requires majority of BOTH old and new configs. Prevents two independent majorities during transition. Two-phase: add new node to joint config → wait for catch-up → remove old node from joint config. Never change membership by more than 1 node at a time in production.",
      level: "staff",
    },
    {
      question: "Leader election takes too long — how do you tune it?",
      answer:
        "Randomized election timeout (150-300ms typical). If too short: spurious elections under load. If too long: failover latency. Pre-vote (etcd enhancement): candidate checks if it can win before starting election — prevents disrupted follower from triggering unnecessary elections. Heartbeat interval = election timeout / 10.",
      level: "senior",
    },
    {
      question: "When would you NOT build your own consensus layer?",
      answer:
        "Almost always. etcd/Consul/ZooKeeper solve this with years of battle-testing. Build only if: (1) you need custom performance characteristics at hyperscale, (2) you're a database company (CockroachDB, TiKV), or (3) academic/research context. For application teams: use managed coordination service.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Single leader + followers (basic Raft)",
      description: "5 nodes, leader handles all client writes, followers replicate. In-memory state machine for demo.",
      components: ["Leader election", "AppendEntries RPC", "Commit index tracking", "Persistent log (WAL)"],
      trigger: "Need linearizable reads or membership changes",
    },
    {
      phase: "Phase 2 — Production hardening",
      description: "Snapshotting for log compaction, pre-vote, lease-based reads, batching AppendEntries.",
      components: ["Snapshot + InstallSnapshot RPC", "Pre-vote", "Read index / lease reads", "Metrics + alerting"],
      trigger: "Log grows beyond disk; election storms under load",
    },
    {
      phase: "Phase 3 — Application layer (KV store / config service)",
      description: "State machine applies committed log entries. Watch API for config changes. Multi-DC with witness nodes.",
      components: ["KV state machine", "Watch/notify API", "Witness nodes (non-voting)", "Automated failover runbooks"],
      trigger: "Config service SLO requires sub-second failover globally",
    },
  ],
  operational: {
    slos: [
      { metric: "Write availability (quorum reachable)", target: "99.99%", rationale: "Cluster unavailable if majority down" },
      { metric: "Leader failover time", target: "< 30s", rationale: "Election timeout + log catch-up" },
      { metric: "Log replication lag", target: "< 100ms p99", rationale: "Follower behind leader — affects read consistency" },
    ],
    incidents: [
      {
        scenario: "Split brain suspected (two leaders reporting)",
        detection: "Conflicting term numbers in metrics; divergent commit indices",
        mitigation: "Stop writes immediately; identify true leader (highest term + log completeness); force step-down on stale leader; never manually assign leader without understanding term",
      },
      {
        scenario: "Follower log corruption after disk failure",
        detection: "Checksum mismatch on WAL replay; node fails to join cluster",
        mitigation: "Remove node from cluster → wipe data → rejoin as new follower → leader replicates full log or sends snapshot",
      },
      {
        scenario: "Election storm (continuous re-elections)",
        detection: "Leader changes > 5/min; elevated client errors",
        mitigation: "Check network latency between nodes; increase election timeout; enable pre-vote; verify clock skew isn't causing false timeouts",
      },
    ],
    costDrivers: [
      "5+ nodes minimum for production (3 for dev only)",
      "SSD IOPS for WAL append (every write = fsync)",
      "Cross-AZ latency affects replication lag and write latency",
    ],
    multiRegion:
      "Single-region quorum first. Multi-region: either (1) witness nodes in secondary region (non-voting, reduce cross-region writes) or (2) accept higher write latency for cross-region quorum. CockroachDB uses per-region leases for geo-partitioning.",
  },
};
