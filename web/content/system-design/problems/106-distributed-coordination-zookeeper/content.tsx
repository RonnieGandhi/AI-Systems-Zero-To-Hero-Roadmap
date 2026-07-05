import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, znodeTreeAscii, zabAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const readWritePaths = `Write Path:
1. Client sends write to any node.
2. If node is a Follower, it forwards the write to the Leader.
3. Leader executes ZAB protocol (Propose -> Ack -> Commit).
4. Once committed, Leader applies it to memory and replies to the client.

Read Path:
1. Client sends read to the node it is connected to (Leader or Follower).
2. The node reads directly from its local in-memory Znode tree.
3. Fast reads, but may return slightly stale data if the Follower hasn't processed the latest Commit.
   (To guarantee reading latest data, client can issue a 'sync' command first).`;

const zabVsRaft = `ZAB (Zookeeper Atomic Broadcast) vs Raft:
- Both rely on leader election and quorum-based append-only logs.
- ZAB is specifically optimized for a primary-backup architecture delivering high-throughput state machine replication.
- Raft is more generalized for distributed consensus.
- In ZAB, the leader proposes a sequence of state changes (transactions). Followers acknowledge. Leader commits.`;

const zkApiExample = `// 1. Create a ZNode
// Flags: EPHEMERAL, SEQUENTIAL, or PERSISTENT
String path = zk.create("/services/payment/node_1", "10.0.0.5".getBytes(), Ids.OPEN_ACL_UNSAFE, CreateMode.EPHEMERAL);

// 2. Read Data & Set Watch
// The 'true' flag tells ZooKeeper to notify this client if the data changes
byte[] data = zk.getData("/config/db_url", true, stat);

// 3. Write Data
// Uses 'version' for CAS (Compare-And-Swap) optimistic concurrency
zk.setData("/config/db_url", "jdbc:postgresql://new-db".getBytes(), stat.getVersion());

// 4. Get Children & Set Watch
// Useful for Service Discovery or Distributed Locks
List<String> children = zk.getChildren("/locks/resource_1", true);`;

const znodeDataModel = `// A ZNode is not just a byte array; it holds critical metadata (Stat structure)
struct Stat {
    int64 czxid;      // Zxid of the transaction that created this znode
    int64 mzxid;      // Zxid of the transaction that last modified this znode
    int64 pzxid;      // Zxid of the transaction that last modified children
    int32 version;    // Incremented on every data change (used for CAS)
    int32 cversion;   // Incremented on every child change
    int32 aversion;   // Incremented on every ACL change
    int64 ephemeralOwner; // Session ID if ephemeral, 0 if persistent
    int32 dataLength; // Length of the byte array
    int32 numChildren;
};

// Internal representation in RAM
class DataNode {
    byte[] data;
    Long acl;
    StatPersisted stat;
    Set<String> children;
}`;

const capacityRows = [
  { metric: "Ensemble size", calculation: "Given (5-node quorum)", value: "5 nodes" },
  { metric: "Quorum for writes", calculation: "(5/2)+1", value: "3 nodes" },
  { metric: "Znodes in memory", calculation: "Given (coordination metadata)", value: "~1M znodes" },
  { metric: "Avg znode payload", calculation: "Given", value: "~256 bytes" },
  { metric: "In-memory dataset", calculation: "1M × 256 B + tree overhead", value: "~500 MB" },
  { metric: "Read requests/sec", calculation: "Given (10:1 read:write)", value: "100K reads/s" },
  { metric: "Write requests/sec", calculation: "Given", value: "10K writes/s" },
  { metric: "Active client sessions", calculation: "Given", value: "50K" },
  { metric: "Watch notifications/sec (peak)", calculation: "Given", value: "200K" },
];

const commonApiErrors = buildApiErrors([], []);

export const content: ProblemContent = {
  slug: "106-distributed-coordination-zookeeper",
      stars: 5,
  category: "infrastructure",
  difficulty: "hard",
  companies: ["Google","Yahoo","Twitter","Meta"],
  seniorDepth: {
  "slug": "106-distributed-coordination-zookeeper",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch25": "In-memory znode tree. Writes → Leader → ZAB quorum. Reads from any follower (sequential consistency).",
    "arch50": "Focus on the hierarchical namespace (ZNodes), ephemeral nodes, and watches.",
    "arch75": "Staff angles: ZAB consensus protocol, strictly ordered updates, and handling split-brain scenarios."
  },
  "preamble": {
    "prompt": "Design a distributed coordination service (ZooKeeper-style) for 1M znodes, 100K reads/sec, 10K writes/sec, and 50K long-lived client sessions — the CP backbone for Kafka, Hadoop, and legacy service discovery.",
    "clarifyingQuestions": [
      {
        "question": "Is this optimized for reads or writes?",
        "why": "Coordination services are typically read-heavy (10:1 or 100:1 read-to-write ratio)."
      },
      {
        "question": "What are the core primitives we must support?",
        "why": "Leader election, configuration management, and distributed locks dictate the need for Ephemeral nodes and Watches."
      },
      {
        "question": "Does it need to survive network partitions?",
        "why": "Yes, CP systems must prioritize consistency over availability during partitions."
      }
    ],
    "inScope": [
      "Hierarchical data model (ZNodes)",
      "Watches and event notification",
      "Consensus and Leader Election (ZAB protocol)",
      "Client session management"
    ],
    "outOfScope": [
      "Storing large files (blob storage)",
      "High-throughput data streaming (Kafka use case)"
    ],
    "assumptions": [
      "Data size is small (fits entirely in RAM)",
      "Strong consistency is required for all writes",
      "Clients will maintain long-lived TCP connections"
    ]
  },
  "probes": [
    {
      "question": "How does ZooKeeper ensure that a write is strongly consistent across the cluster?",
      "answer": "All writes are forwarded to a single Leader. The Leader assigns a monotonically increasing transaction ID (zxid) and proposes the write to the followers using the ZAB (ZooKeeper Atomic Broadcast) protocol. Once a quorum (majority) of followers acknowledge the proposal, the Leader commits it and notifies the followers.",
      "level": "senior"
    },
    {
      "question": "If a client creates an Ephemeral Node to acquire a lock, how does the system know when to delete it if the client crashes?",
      "answer": "Clients maintain a session with the server via heartbeats. If the server does not receive a heartbeat within the negotiated session timeout, it expires the session and automatically deletes all Ephemeral Nodes owned by that session. This prevents deadlocks if a lock holder crashes.",
      "level": "staff"
    },
    {
      "question": "How do 'Watches' work, and why are they one-time triggers?",
      "answer": "A client can set a Watch on a ZNode. If the ZNode changes, the server sends a single event to the client. It's a one-time trigger to prevent overwhelming the server and network with a flood of events if a node changes rapidly. The client must explicitly set a new watch if it wants future updates.",
      "level": "senior"
    },
    {
      "question": "When would you choose etcd/Kubernetes over ZooKeeper today?",
      "answer": "Greenfield service discovery and config: Kubernetes EndpointSlice + etcd (Raft) replaced many ZK use cases — simpler ops, gRPC APIs, native K8s integration. Keep ZooKeeper when coordinating legacy stacks (Kafka < 3.3, Hadoop) or when you need sequential znodes + one-time watches as first-class primitives. etcd: strongly consistent reads by default; ZK: sequential consistency on followers unless sync(). Both are CP — unavailable during minority partition.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: Single Node In-Memory Store",
      "description": "A simple tree structure in memory with a TCP server handling connections and ephemeral node tracking.",
      "components": [
        "Tree Data Structure",
        "Session Manager",
        "TCP Server"
      ],
      "trigger": "Single point of failure; cannot survive node crashes."
    },
    {
      "phase": "Phase 2: High Availability & Replication",
      "description": "Introduce a cluster of nodes with Leader Election and a consensus protocol to replicate writes.",
      "components": [
        "ZAB Protocol",
        "Quorum Peer",
        "Write-Ahead Log (WAL)"
      ],
      "trigger": "Need for high read throughput and fault tolerance."
    },
    {
      "phase": "Phase 3: Watchers & Observer Nodes",
      "description": "Add Watch mechanisms for push-based notifications, and Observer nodes that don't participate in voting to scale reads globally.",
      "components": [
        "Watch Manager",
        "Observer Nodes",
        "Fuzzy Snapshots"
      ],
      "trigger": "Polling overloads the network; read volume requires scaling beyond the voting quorum."
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Read Latency",
        "target": "99% < 2ms",
        "rationale": "Reads are served from RAM by any replica."
      },
      {
        "metric": "Write Latency",
        "target": "99% < 10ms",
        "rationale": "Requires network round-trip for quorum consensus and disk fsync."
      },
      {
        "metric": "Availability",
        "target": "99.99%",
        "rationale": "Core infrastructure dependency; if ZK goes down, Kafka/Hadoop go down."
      }
    ],
    "incidents": [
      {
        "scenario": "GC Pause on the Leader",
        "detection": "Followers timeout waiting for heartbeats; false leader election is triggered.",
        "mitigation": "Tune JVM GC (use G1GC or ZGC). Ensure session timeouts are generous enough to survive typical GC pauses."
      },
      {
        "scenario": "Watch Storm (Thundering Herd)",
        "detection": "A popular ZNode changes, and the server spends all its CPU sending notifications to thousands of clients, who then immediately reconnect.",
        "mitigation": "Clients should jitter their reconnections. In modern designs, use tree-based or delegated watchers to distribute the load."
      },
      {
        "scenario": "Disk I/O Contention",
        "detection": "Write latency spikes because WAL fsyncs are waiting on disk.",
        "mitigation": "ZooKeeper's WAL must be on a dedicated, high-IOPS SSD. Do not share the disk with swap or other heavy logging processes."
      }
    ],
    "costDrivers": [
      "Memory (entire dataset must fit in RAM)",
      "High-performance SSDs for the Write-Ahead Log",
      "Network bandwidth for cross-node replication and watch events"
    ],
    "multiRegion": "Usually deployed in 3 or 5 nodes within a single region or closely peered regions. Cross-global-region deployments suffer from high write latency because ZAB requires a synchronous majority quorum."
  }
} as any,
  title: "Design a Distributed Coordination Service (ZooKeeper)",
  order: 106,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which coordination primitives are in scope — leader election, distributed locks, or configuration management — and whether the entire znode tree must fit in RAM on every ensemble member. Confirm ensemble size (3 vs 5 nodes) before discussing quorum math.</p>
          <ul>
          <li><strong>Hierarchical Namespace</strong>: Data is organized in a file-system-like tree of nodes (called <code>znodes</code>).</li>
          <li><strong>Znode Types</strong>: Support Persistent, Ephemeral (deleted when client session ends), and Sequential (auto-incrementing suffix) znodes.</li>
          <li><strong>Watch Mechanism</strong>: Clients can set watches on znodes to receive push notifications when the znode changes or its children change.</li>
          <li><strong>Core API</strong>: <code>create</code>, <code>delete</code>, <code>exists</code>, <code>getData</code>, <code>setData</code>, <code>getChildren</code>.</li>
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
          <p>Your interviewer will stress-test write scalability through a single Leader and whether reads from Followers can be slightly stale. They will also probe split-brain prevention during network partition — minority partition goes unavailable rather than serving divergent data.</p>
          <ul>
          <li><strong>High Availability</strong>: The service must remain available as long as a majority (quorum) of servers are alive.</li>
          <li><strong>Strict Ordering</strong>: All updates are strictly ordered. A client never sees the system go "backwards" in time.</li>
          <li><strong>High Read Throughput</strong>: Typical workloads are 10:1 read-to-write ratio. Reads must be extremely fast and scalable.</li>
          <li><strong>Linearizable Writes</strong>: Writes must be serializable and strongly consistent.</li>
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
          <p>The entire znode tree must fit in RAM on every ensemble member — size in-memory dataset before assuming you can store arbitrary payloads in znodes.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            The entire znode tree must fit in RAM on every ensemble member (~500 MB for 1M small znodes).
            Write throughput is capped by single-Leader serialization + quorum fsync (~10K writes/s is healthy; beyond that, consider sharding coordination domains or moving high-churn data to etcd/Consul).
            Observer nodes scale reads without enlarging write quorum — add Observers when read:write exceeds 100:1.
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
          <p>
            ZooKeeper is the CP coordination backbone for systems that need small, strongly consistent metadata —
            leader election, distributed locks, service discovery — not bulk data storage. Every ensemble member
            holds the full znode tree in RAM; writes funnel through a single Leader via ZAB quorum while reads
            scale horizontally across Followers and Observer nodes.
          </p>
          <p>
            At 100K reads/sec and 10K writes/sec, the architecture trades write scalability for strict ordering:
            adding nodes increases read capacity but slightly slows writes because quorum size grows. Watches push
            change notifications over long-lived TCP sessions so clients never poll for lock release or config updates.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Frame ZooKeeper as CP coordination for small in-memory metadata — not a database, not a message queue. Ask what happens if a client stores a 10 MB blob in a znode; the entire tree must fit in RAM on every node.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            ZooKeeper&apos;s primitives — persistent, ephemeral, and sequential znodes plus one-time watches — map
            directly to distributed systems patterns. The sections below connect the in-memory tree model to ZAB
            consensus, read/write consistency guarantees, watch-driven notification, and the WAL/snapshot recovery
            path that survives cluster-wide power loss.
          </p>
          <section>
            <p>The hierarchical znode tree is ZooKeeper&apos;s data model — persistent, ephemeral, and sequential node types map directly to config, failure detection, and fair lock ordering.</p>
            <h3>1. The Data Model (Znode Tree)</h3>
            <p>
              Unlike a standard key-value store, ZooKeeper organizes keys in a tree structure mimicking a file system. 
              The entire tree is kept in <strong>memory</strong> on every server to guarantee extremely fast reads.
            </p>
            <AsciiDiagram diagram={znodeTreeAscii} />
            <ul>
              <li><strong>Persistent Znodes</strong>: Remain in the tree until explicitly deleted. Used for static configuration.</li>
              <li><strong>Ephemeral Znodes</strong>: Bound to the client's session. If the client disconnects or crashes (and misses heartbeat deadlines), the znode is automatically deleted. Critical for failure detection and service discovery.</li>
              <li><strong>Sequential Znodes</strong>: ZooKeeper automatically appends a monotonically increasing 10-digit counter to the name (e.g., <code>node-00000001</code>). Critical for implementing distributed queues and fair locks.</li>
            </ul>
          </section>

          <section>
            <p>ZAB is ZooKeeper&apos;s consensus protocol — all writes funnel through a single Leader and require quorum acknowledgment before commit.</p>
            <h3>2. ZAB Protocol (ZooKeeper Atomic Broadcast) ⭐</h3>
            <p>
              ZAB is ZooKeeper's consensus protocol, ensuring all nodes in the ensemble agree on the exact sequence of state changes. It operates in two main phases: Broadcast and Recovery.
            </p>
            <CodeBlock language="text" code={zabAscii} />
            <p>
              Because the Leader coordinates all writes, write throughput does not scale linearly as you add more nodes. In fact, adding nodes slightly <em>decreases</em> write throughput because a larger quorum is required for consensus, increasing network round-trip overhead.
            </p>
          </section>

          <section>
            <p>Write and read paths have different consistency guarantees — writes are linearizable through the Leader; reads from Followers may be slightly stale unless the client calls sync() first.</p>
            <h3>3. Read & Write Paths</h3>
            <CodeBlock language="text" code={readWritePaths} />
            <p>
              <strong>Wait, aren't reads stale?</strong> Yes, ZooKeeper provides <em>Sequential Consistency</em>, not Strict Consistency. A read from a follower might return slightly stale data if it hasn't applied the latest commit. However, a client will never see time go backward. If a client absolutely needs the latest data, it can call <code>sync()</code> before reading, which forces the follower to catch up with the leader.
            </p>
          </section>

          <section>
            <p>Watches eliminate polling but are one-time triggers — clients must re-register, and lock implementations should watch only the immediate predecessor to avoid herd effects.</p>
            <h3>4. Watches & Push Notifications</h3>
            <p>
              Polling for changes (e.g., polling for a lock release every 100ms) would overwhelm the cluster. ZooKeeper provides <strong>Watches</strong> for event-driven updates.
            </p>
            <ul>
              <li>When a client calls <code>getData("/config", true)</code>, the server records the client's session as interested in <code>/config</code>.</li>
              <li>If another client updates <code>/config</code>, the server pushes a watch event to the client over its persistent TCP connection.</li>
              <li><strong>Herd Effect Prevention</strong>: Watches are one-time triggers. After firing, the client must set a new watch. Furthermore, in distributed locks, clients should only watch the specific znode immediately preceding their own in the sequence, rather than all clients watching the lock holder.</li>
            </ul>
          </section>

          <section>
            <p>Because the tree lives in RAM, WAL plus fuzzy snapshots are how ZooKeeper survives cluster-wide power loss without losing committed writes.</p>
            <h3>5. Persistence & Snapshots</h3>
            <p>
              Since the tree is in RAM, a cluster-wide power loss would erase everything. ZooKeeper prevents this using dual disk persistence:
            </p>
            <ul>
              <li><strong>Transaction Log</strong>: Every write proposal is sequentially appended to a write-ahead log on disk. It must be flushed (fsync) before acknowledging the leader.</li>
              <li><strong>Fuzzy Snapshots</strong>: Periodically, the in-memory tree is serialized and dumped to disk. It's "fuzzy" because writes continue while the dump happens, meaning the snapshot isn't point-in-time perfect.</li>
              <li><strong>Recovery</strong>: On boot, a server loads the latest fuzzy snapshot, then replays the transaction log from the snapshot's start point to restore the exact state. Idempotency guarantees this is safe.</li>
            </ul>
          </section>
          <section>
            <p>Greenfield systems often choose etcd and Kubernetes over ZooKeeper — acknowledge that displacement while explaining why legacy Kafka and Hadoop stacks still depend on ZAB semantics.</p>
            <h3>6. etcd, Kubernetes, and the Displacement Context</h3>
            <p>
              Modern greenfield systems often skip ZooKeeper: <strong>etcd</strong> (Raft, gRPC watch API) backs Kubernetes; the apiserver exposes <strong>EndpointSlice</strong> objects so pods discover services without a separate coordination cluster.
              ZooKeeper remains critical for legacy Kafka broker metadata (pre-KRaft), Hadoop YARN, and HBase — teams operating those stacks still need ZAB, ephemeral sequential nodes, and one-time watch semantics.
              Interview framing: ZK = CP coordination for small in-memory metadata; not a database, not a message queue.
            </p>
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
          <p>ZooKeeper provides a simple, filesystem-like API. These primitives are combined by engineers to build complex distributed mechanisms (locks, leader election).</p>
          <CodeBlock language="java" code={zkApiExample} />
          <ul>
            <li><strong>Watches</strong>: One-time triggers sent by the server to the client when a znode changes, eliminating the need for client polling.</li>
            <li><strong>Versions</strong>: Every write requires the client to pass the last known version. If another client modified it concurrently, the write fails (Optimistic Concurrency Control).</li>
          </ul>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The entire data tree is stored in RAM for extreme read performance. Each node in the tree is called a <strong>ZNode</strong>.</p>
          <CodeBlock language="c" code={znodeDataModel} />
          <ul>
            <li><strong>Ephemeral Nodes</strong>: Tied to the active TCP session of the client that created them. If the client crashes or loses network, the ZooKeeper server automatically deletes the node. Crucial for Service Discovery.</li>
            <li><strong>Sequential Nodes</strong>: ZooKeeper appends a monotonically increasing counter to the path (e.g., <code>/lock-0001</code>). Crucial for Distributed Locks.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            ZooKeeper requires a strict majority (Quorum) to elect a leader and commit writes. 
            For an ensemble of <code>N</code> nodes, the quorum size is <code>(N/2) + 1</code>.
          </p>
          <ContentTable
            headers={["Ensemble Size", "Quorum Size", "Fault Tolerance (Nodes can fail)"]}
            rows={[
              { "Ensemble Size": "3", "Quorum Size": "2", "Fault Tolerance (Nodes can fail)": "1" },
              { "Ensemble Size": "5", "Quorum Size": "3", "Fault Tolerance (Nodes can fail)": "2" },
              { "Ensemble Size": "7", "Quorum Size": "4", "Fault Tolerance (Nodes can fail)": "3" },
            ]}
          />
          <p>
            <strong>Split-Brain Prevention</strong>: In a network partition of a 5-node cluster splitting into groups of 2 and 3, only the group of 3 (the majority) can elect a leader and process writes. The group of 2 will stop serving writes, preventing data divergence. This guarantees strict consistency over availability (CP system).
          </p>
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
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>In-memory znode tree (8 min)</li>
                <li>Writes</li>
                <li>Leader</li>
                <li>ZAB quorum (9 min)</li>
                <li>Reads from any follower (sequential consistency) (8 min)</li>
              </ul>
            </li>
              <li>Frame as CP coordination for small metadata (config, locks, leader election) — not a database or queue.</li>
              <li>Explain znode types: persistent (config), ephemeral (session-bound failure detection), sequential (fair lock ordering).</li>
              <li>Write path: all writes → Leader → ZAB quorum → commit; reads from any follower (may be slightly stale).</li>
              <li>Watches are one-time — client must re-register; use sequential watch on predecessor for locks to avoid herd.</li>
              <li>5-node ensemble tolerates 2 failures; minority partition goes unavailable (split-brain prevention).</li>
              <li>Acknowledge etcd/K8s displacement for greenfield; ZK still backs Kafka/Hadoop legacy stacks.</li>
              <li>Common pitfall: storing large payloads in znodes — entire tree must fit in RAM on every node.</li>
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
            <h3>In-Memory Data vs. Data Size</h3>
            <p>
              Because the entire Znode tree must fit in RAM, ZooKeeper is NOT a general-purpose database. It is designed to store megabytes, not gigabytes, of data (e.g., config strings, host IP addresses). A single znode should generally not exceed 1 MB. Attempting to store large binaries in ZooKeeper will cause severe GC pauses and network saturation during snapshot synchronization.
            </p>
          </section>
          <section>
            <h3>Read Scalability vs. Write Bottlenecks</h3>
            <p>
              ZooKeeper scales reads beautifully—just add more Follower nodes or Observers (nodes that serve reads but don't vote in quorums). However, writes hit a hard bottleneck because every write must be serialized through the single Leader and acknowledged by a quorum.
            </p>
          </section>
          <section>
            <h3>ZAB vs. Raft vs. Paxos</h3>
            <p>
              <strong>Paxos</strong>: The theoretical foundation of consensus, but notoriously difficult to implement in real systems. <br/>
              <strong>Raft (etcd)</strong>: Designed for understandability. Joint consensus for membership changes. Strongly consistent reads by default. <br/>
              <strong>ZAB (ZooKeeper)</strong>: Designed specifically for primary-backup state machine replication. It implements FIFO client ordering and prioritizes high-throughput transaction broadcasting. ZAB's recovery phase ensures that any committed transaction will eventually be delivered to all nodes, even across leader elections.
            </p>
          </section>
          <section>
            <h3>CP vs AP (CAP Theorem)</h3>
            <p>
              ZooKeeper is strongly a <strong>CP</strong> system (Consistent and Partition Tolerant). In the event of a network partition where a majority quorum cannot be established, ZooKeeper will stop serving read and write requests entirely (sacrificing Availability) rather than serving split-brain/divergent data.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
