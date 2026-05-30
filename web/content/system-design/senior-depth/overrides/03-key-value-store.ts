import type { SeniorDepth } from "../types";

/** Hand-crafted senior/staff depth for Distributed Key-Value Store */
export const seniorDepth: SeniorDepth = {
  slug: "03-key-value-store",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Storage engine choice (LSM vs B-tree) with write amplification math. Partitioning via consistent hashing, replication quorum (N/R/W), and CAP trade-off for your consistency model.",
    arch50:
      "Compaction strategies (leveled vs sized-tiered), read repair, hinted handoff, anti-entropy with Merkle trees, and failure detection (phi accrual).",
    arch75:
      "Staff: tunable consistency per request, conflict resolution (LWW vs vector clocks), and operating LSM under sustained write-heavy workloads without read p99 blowups.",
  },
  preamble: {
    prompt:
      "Design a distributed key-value store like Dynamo or Cassandra. Support put/get/delete by key, replication across nodes, and configurable durability. Target web-scale workloads with partition tolerance.",
    clarifyingQuestions: [
      {
        question: "What consistency does the client need — eventual or linearizable reads?",
        why: "Determines R/W quorum sizes and whether you need a leader or CRDT-style merge.",
      },
      {
        question: "Workload shape — read-heavy, write-heavy, or mixed? Value size?",
        why: "LSM favors writes; B-tree favors read-heavy small values. Value size drives compaction and network cost.",
      },
      {
        question: "Do we need compare-and-swap, transactions, or only single-key ops?",
        why: "Multi-key transactions require coordination (Percolator-style) vs simple KV is partition-local only.",
      },
      {
        question: "Tunable consistency per request or cluster-wide policy?",
        why: "Dynamo model: ONE, QUORUM, ALL — staff differentiator for mixed SLAs.",
      },
    ],
    inScope: [
      "Partitioning and replication",
      "Put/get/delete with quorum reads/writes",
      "Failure handling (node down, network partition)",
      "On-disk persistence and recovery",
      "Basic conflict resolution for concurrent writes",
    ],
    outOfScope: [
      "SQL queries, secondary indexes (unless brief mention)",
      "Full consensus layer like Raft for every key (optional compare to leader-based)",
      "Cross-datacenter active-active product semantics",
    ],
    assumptions: [
      "1 PB total data, 1M keys/sec write peak, 3M reads/sec",
      "N=3 replicas, replication factor configurable",
      "Values 1 KB average; keys are opaque strings",
    ],
  },
  probes: [
    {
      question: "LSM-tree vs B-tree — which storage engine and why?",
      answer:
        "LSM (LevelDB/RocksDB/Cassandra): writes go to memtable + WAL, flush to immutable SSTables — sequential writes, high ingest throughput. Cost: compaction CPU/IO (write amplification 10–50×), read may touch multiple SSTable levels. B-tree (InnoDB): in-place page updates — better read latency for point lookups, worse write random I/O. Choose LSM for write-heavy, append-heavy KV at scale; B-tree for read-heavy with moderate writes. Interview: show awareness of compaction backlog causing read amp spike.",
      level: "senior",
    },
    {
      question: "What is the WAL for, and what happens if you lose it?",
      answer:
        "Write-Ahead Log: append every mutation to durable log before acknowledging client — replay on crash to recover memtable state. Lose WAL = lose acknowledged writes not yet flushed to SSTable. Group commit batches fsync for throughput. Separate WAL per node vs distributed log (Kafka) for multi-DC — staff discusses trade-off between local recovery speed and cross-DC durability.",
      level: "senior",
    },
    {
      question: "Explain consistent hashing and virtual nodes.",
      answer:
        "Hash ring: key → position on ring, walk clockwise to find owner node. Adding/removing node moves only K/N keys (vs modulo which moves almost everything). Virtual nodes (vnodes): each physical node owns many ring positions — evens load when nodes differ in capacity, faster rebalancing when node joins. Replica placement: walk ring for N successors; rack-aware placement puts replicas on different failure domains.",
      level: "senior",
    },
    {
      question: "Quorum reads and writes — N=3, what R and W?",
      answer:
        "N replicas, W write acks, R read nodes. Strong consistency when R + W > N (e.g., R=2, W=2). W=1, R=1 gives eventual (fast, stale reads possible). QUORUM often means ceil(N/2)+1. Sloppy quorum + hinted handoff: write to W healthy nodes, buffer for down node when it returns. Read repair on read: if versions differ, write back latest. Staff: mention R=1 analytics paths vs R=QUORUM for billing.",
      level: "staff",
    },
    {
      question: "Vector clocks vs last-write-wins for conflicts?",
      answer:
        "Concurrent puts to same key from two clients without coordination: LWW by timestamp loses data (clock skew makes wrong winner). Vector clocks track causal history per replica — detect concurrent siblings, return both to client for application merge (Dynamo shopping cart). Production often uses LWW with server-side hybrid logical clocks to reduce surprises; vector clocks where business requires merge (rare at pure KV layer).",
      level: "staff",
    },
    {
      question: "Compaction falls behind — what do you see and do?",
      answer:
        "Symptoms: disk usage climbs, read latency p99 spikes (more SSTables to check), write stalls if L0 backpressure. Mitigations: throttle writes, increase compaction threads, switch leveled → tiered temporarily, drop TTL tables, add nodes to spread load. Prevent: size-tiered compaction for write-heavy, limit memtable size, monitor pending compaction bytes.",
      level: "staff",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Single-node RocksDB",
      description:
        "Embedded LSM, replication via nightly backup. Proves API and on-disk format.",
      components: ["RocksDB", "REST API", "Single host"],
      trigger: "Durability and availability require multi-node replication",
    },
    {
      phase: "Phase 2 — Dynamo-style ring (AP)",
      description:
        "Consistent hashing, gossip membership, quorum R/W, read repair, Merkle tree anti-entropy. Sloppy quorum + hinted handoff.",
      components: ["Consistent hash ring", "Gossip", "Quorum", "Merkle repair"],
      trigger: "Clients need stronger consistency or range queries",
    },
    {
      phase: "Phase 3 — Operational scale (multi-DC)",
      description:
        "Per-DC rings with cross-DC async replication. Separate compaction service. Tunable CL per request. Formal SLIs on compaction lag and repair backlog.",
      components: ["Multi-DC async rep", "CL=LOCAL_QUORUM", "Compaction isolation"],
      trigger: "Clock skew conflicts or compliance requires linearizable subset of keys",
    },
  ],
  operational: {
    slos: [
      { metric: "Put/Get availability", target: "99.99%", rationale: "Infrastructure tier — many services depend on it" },
      { metric: "Read p99 latency (QUORUM)", target: "< 10ms", rationale: "User-facing apps block on KV" },
      { metric: "Durability", target: "99.999999% annual", rationale: "WAL + RF=3 across racks" },
      { metric: "Compaction backlog", target: "< 24h to drain", rationale: "Prevents read amp death spiral" },
    ],
    incidents: [
      {
        scenario: "Node join causes mass partition migration",
        detection: "Streaming throughput saturates network; latency spike cluster-wide",
        mitigation: "Throttle stream rate; add node during low traffic; use incremental rebuild; verify vnode count pre-planned",
      },
      {
        scenario: "Network partition splits ring",
        detection: "Phi accrual marks half cluster down; conflicting write volumes",
        mitigation: "CAP choice: favor availability with sloppy quorum, run reconciliation post-heal; pause writes if policy is CP",
      },
      {
        scenario: "SSTable corruption on one replica",
        detection: "Read repair failures, checksum errors in logs",
        mitigation: "Rebuild replica from healthy peer streaming; verify Merkle subtree; mark node unhealthy until rebuild completes",
      },
    ],
    costDrivers: [
      "Disk: raw data × replication × (1 + write amplification from compaction)",
      "Cross-AZ replication bandwidth during repair and new node bootstrap",
      "Compaction compute — often 20–30% of cluster CPU at steady state",
    ],
    multiRegion:
      "Leaderless per region with async cross-region replication (last-writer metadata includes region). Reads LOCAL_QUORUM in home region; global strong consistency only for small metadata keys via separate consensus service — don't force Paxos on every KV op.",
  },
};
