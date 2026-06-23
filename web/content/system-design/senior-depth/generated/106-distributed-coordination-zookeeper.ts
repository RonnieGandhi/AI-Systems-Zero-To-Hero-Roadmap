import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "106-distributed-coordination-zookeeper",
  targetLevel: "staff",
  sheetGuidance: {
      "arch50": "Focus on the hierarchical namespace (ZNodes), ephemeral nodes, and watches.",
      "arch75": "Staff angles: ZAB consensus protocol, strictly ordered updates, and handling split-brain scenarios."
  },
  preamble: {
    prompt: "Design a Distributed Coordination Service (like Apache ZooKeeper).",
    clarifyingQuestions: [
      { question: "Is this optimized for reads or writes?", why: "Coordination services are typically read-heavy (10:1 or 100:1 read-to-write ratio)." },
      { question: "What are the core primitives we must support?", why: "Leader election, configuration management, and distributed locks dictate the need for Ephemeral nodes and Watches." },
      { question: "Does it need to survive network partitions?", why: "Yes, CP systems must prioritize consistency over availability during partitions." },
    ],
    inScope: [
      "Hierarchical data model (ZNodes)",
      "Watches and event notification",
      "Consensus and Leader Election (ZAB protocol)",
      "Client session management",
    ],
    outOfScope: [
      "Storing large files (blob storage)",
      "High-throughput data streaming (Kafka use case)",
    ],
    assumptions: [
      "Data size is small (fits entirely in RAM)",
      "Strong consistency is required for all writes",
      "Clients will maintain long-lived TCP connections",
    ],
  },
  probes: [
    {
      question: "How does ZooKeeper ensure that a write is strongly consistent across the cluster?",
      answer: "All writes are forwarded to a single Leader. The Leader assigns a monotonically increasing transaction ID (zxid) and proposes the write to the followers using the ZAB (ZooKeeper Atomic Broadcast) protocol. Once a quorum (majority) of followers acknowledge the proposal, the Leader commits it and notifies the followers.",
      level: "senior",
    },
    {
      question: "If a client creates an Ephemeral Node to acquire a lock, how does the system know when to delete it if the client crashes?",
      answer: "Clients maintain a session with the server via heartbeats. If the server does not receive a heartbeat within the negotiated session timeout, it expires the session and automatically deletes all Ephemeral Nodes owned by that session. This prevents deadlocks if a lock holder crashes.",
      level: "staff",
    },
    {
      question: "How do 'Watches' work, and why are they one-time triggers?",
      answer: "A client can set a Watch on a ZNode. If the ZNode changes, the server sends a single event to the client. It's a one-time trigger to prevent overwhelming the server and network with a flood of events if a node changes rapidly. The client must explicitly set a new watch if it wants future updates.",
      level: "senior",
    },
    {
      question: "What happens during a network partition where the Leader is cut off from the majority?",
      answer: "The Leader will lose its quorum. It will step down and stop serving writes. The majority partition will hold an election to elect a new Leader. Because ZooKeeper is a CP system, the minority partition becomes unavailable to prevent split-brain inconsistencies.",
      level: "staff",
    }
  ],
  evolution: [
    {
      phase: "Phase 1: Single Node In-Memory Store",
      description: "A simple tree structure in memory with a TCP server handling connections and ephemeral node tracking.",
      components: ["Tree Data Structure", "Session Manager", "TCP Server"],
      trigger: "Single point of failure; cannot survive node crashes.",
    },
    {
      phase: "Phase 2: High Availability & Replication",
      description: "Introduce a cluster of nodes with Leader Election and a consensus protocol to replicate writes.",
      components: ["ZAB Protocol", "Quorum Peer", "Write-Ahead Log (WAL)"],
      trigger: "Need for high read throughput and fault tolerance.",
    },
    {
      phase: "Phase 3: Watchers & Observer Nodes",
      description: "Add Watch mechanisms for push-based notifications, and Observer nodes that don't participate in voting to scale reads globally.",
      components: ["Watch Manager", "Observer Nodes", "Fuzzy Snapshots"],
      trigger: "Polling overloads the network; read volume requires scaling beyond the voting quorum.",
    },
  ],
  operational: {
    slos: [
      { metric: "Read Latency", target: "99% < 2ms", rationale: "Reads are served from RAM by any replica." },
      { metric: "Write Latency", target: "99% < 10ms", rationale: "Requires network round-trip for quorum consensus and disk fsync." },
      { metric: "Availability", target: "99.99%", rationale: "Core infrastructure dependency; if ZK goes down, Kafka/Hadoop go down." },
    ],
    incidents: [
      {
        scenario: "GC Pause on the Leader",
        detection: "Followers timeout waiting for heartbeats; false leader election is triggered.",
        mitigation: "Tune JVM GC (use G1GC or ZGC). Ensure session timeouts are generous enough to survive typical GC pauses.",
      },
      {
        scenario: "Watch Storm (Thundering Herd)",
        detection: "A popular ZNode changes, and the server spends all its CPU sending notifications to thousands of clients, who then immediately reconnect.",
        mitigation: "Clients should jitter their reconnections. In modern designs, use tree-based or delegated watchers to distribute the load.",
      },
      {
        scenario: "Disk I/O Contention",
        detection: "Write latency spikes because WAL fsyncs are waiting on disk.",
        mitigation: "ZooKeeper's WAL must be on a dedicated, high-IOPS SSD. Do not share the disk with swap or other heavy logging processes.",
      },
    ],
    costDrivers: [
      "Memory (entire dataset must fit in RAM)",
      "High-performance SSDs for the Write-Ahead Log",
      "Network bandwidth for cross-node replication and watch events",
    ],
    multiRegion: "Usually deployed in 3 or 5 nodes within a single region or closely peered regions. Cross-global-region deployments suffer from high write latency because ZAB requires a synchronous majority quorum.",
  },
};
