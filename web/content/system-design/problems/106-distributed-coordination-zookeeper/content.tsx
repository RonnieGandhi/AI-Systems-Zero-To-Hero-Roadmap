import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, znodeTreeAscii, zabAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";

const zkApiExample = `// 1. Authenticate, then create an Ephemeral ZNode
// CREATOR_ALL_ACL grants permissions to the authenticated creator
zk.addAuthInfo("digest", "app_user:app_password".getBytes());
String path = zk.create("/services/payment/node_1", "10.0.0.5".getBytes(), Ids.CREATOR_ALL_ACL, CreateMode.EPHEMERAL);

// 2. Read Data & Set Watch
// The 'true' flag registers a one time data watch for this client
byte[] data = zk.getData("/config/db_url", true, stat);

// 3. Write Data
// Uses the observed version for compare and set semantics
zk.setData("/config/db_url", "jdbc:postgresql://new-db".getBytes(), stat.getVersion());

// 4. Get Children & Set a classic one time Watch
// Useful for Service Discovery or Distributed Locks
List<String> children = zk.getChildren("/locks/resource_1", true);

// 5. Persistent recursive Watch (ZooKeeper 3.6+)
// Remains installed across events and includes descendant changes
zk.addWatch("/config", watcher, AddWatchMode.PERSISTENT_RECURSIVE);

// 6. Atomic multi operation
// Multiple mutations succeed or fail as one transaction
zk.multi(Op.setData("/config/a", "v2".getBytes(), -1), Op.delete("/config/b", -1));`;

const znodeDataModel = `// A ZNode is not just a byte array, as it also holds critical metadata (Stat structure)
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
  { metric: "Ensemble size", calculation: "Given (5 node quorum)", value: "5 nodes" },
  { metric: "Quorum for writes", calculation: "(5/2)+1", value: "3 nodes" },
  { metric: "Znodes in memory", calculation: "Given (coordination metadata)", value: "~1M znodes" },
  { metric: "Avg znode payload", calculation: "Given", value: "~256 bytes" },
  { metric: "In memory dataset", calculation: "1M x 256 B + tree overhead", value: "~500 MB" },
  { metric: "Read requests/sec", calculation: "Given (10:1 read:write)", value: "100K reads/s" },
  { metric: "Write requests/sec", calculation: "Given", value: "10K writes/s" },
  { metric: "Active client sessions", calculation: "Given", value: "50K" },
  { metric: "Watch notifications/sec (peak)", calculation: "Given", value: "200K" },
];


export const content: ProblemContent = {
  slug: "106-distributed-coordination-zookeeper",
  quickCard: {
    kind: "hld",
    archetype: "A CP coordination store holding a small znode tree in RAM, where one Leader orders every write through ZAB quorum and reads fan out to Followers and Observers.",
    decisions: [
      { choice: "Single Leader orders writes through ZAB", why: "Each write gets a zxid and commits once a majority accepts it, so every replica shares one total order." },
      { choice: "Local reads on Followers and Observers", why: "Reads are sequentially consistent and may lag, so a client calls `sync()` before reading when it needs the latest commit." },
      { choice: "Ephemeral sequential znodes for locks", why: "Each waiter watches only its immediate predecessor, so a release wakes one client instead of a herd." },
      { choice: "Transaction log plus fuzzy snapshots", why: "The tree lives in RAM, so boot loads the latest snapshot and replays the log from that point." },
    ],
    numbers: [
      { label: "ensemble size, tolerates 2 failures", value: "5 nodes" },
      { label: "in memory dataset for 1M znodes", value: "~500 MB" },
      { label: "read requests per second", value: "100K reads/s" },
      { label: "write latency SLO", value: "p99 < 10ms" },
    ],
    failures: [
      { what: "GC pause on the Leader", fix: "Followers miss heartbeats and force an election. Tune G1GC or ZGC, bound transaction load, and size tick and session timeouts above normal pauses." },
      { what: "Healthy sessions expire during a JVM or network pause", fix: "Ephemeral nodes vanish. Keep session timeouts above GC and jitter, monitor expirations, and treat a disconnect as not yet a failure." },
      { what: "Watch storm on one hot znode", fix: "Keep watches narrow, avoid thousands of clients on one znode, and add jitter or backoff to clients reacting to the same event." },
    ],
    followUps: [
      "A 5 node ensemble splits into groups of 2 and 3. Which side can write, and what can the minority still serve?",
      "Why does adding voting servers not raise write throughput, and what do you add instead?",
      "When would you pick etcd or Kubernetes over ZooKeeper for a new system?",
    ],
  },
  stars: 5,
  category: "infrastructure",
  difficulty: "hard",
  companies: ["Google", "Yahoo", "Twitter", "Meta"],
  seniorDepth: {
    "slug": "106-distributed-coordination-zookeeper",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "In memory znode tree. Writes route through the Leader with ZAB quorum consensus. Reads execute from Followers or Observers with sequential consistency.",
      "arch50": "Focus on the hierarchical namespace (ZNodes), ephemeral nodes, and watches.",
      "arch75": "Staff angles: ZAB atomic broadcast, totally ordered transactions, session expiry, and split brain prevention."
    },
    "preamble": {
      "prompt": "Design a distributed coordination service (ZooKeeper style) for 1M znodes, 100K reads/sec, 10K writes/sec, and 50K long lived client sessions, acting as the CP backbone for legacy Kafka deployments, Hadoop, and service discovery.",
      "clarifyingQuestions": [
        {
          "question": "Is this optimized for reads or writes?",
          "why": "Coordination services are typically read heavy (10:1 or 100:1 read to write ratio)."
        },
        {
          "question": "What are the core primitives we must support?",
          "why": "Leader election, configuration management, and distributed locks dictate the need for Ephemeral nodes and Watches."
        },
        {
          "question": "What should happen to writes during a network partition?",
          "why": "The minority side must not make quorum backed writes progress if the system is preserving one authoritative history."
        },
        {
          "question": "What consistency should clients observe on follower reads?",
          "why": "Follower reads can be older than the leader state, so the design should distinguish sequentially consistent reads from a read that must be synchronized first."
        }
      ],
      "inScope": [
        "Hierarchical data model (ZNodes)",
        "Watches and event notification",
        "Consensus and Leader Election (ZAB protocol)",
        "Client session management and Ephemeral node lifecycle",
        "ACLs, versioned writes, and atomic multi operations"
      ],
      "outOfScope": [
        "Storing large files (blob storage)",
        "High-throughput data streaming (Kafka use case)"
      ],
      "assumptions": [
        "Data size is small (fits entirely in RAM)",
        "Strong ordering and quorum backed durability are required for all writes",
        "Clients will maintain long lived TCP connections"
      ]
    },
    "probes": [
      {
        "question": "How does ZooKeeper ensure that a write is strongly consistent across the cluster?",
        "answer": "All writes are forwarded to a single Leader. The Leader assigns a monotonically increasing transaction ID (zxid) and proposes the write to the followers using the ZAB (ZooKeeper Atomic Broadcast) protocol. Once a quorum of servers has durably accepted the proposal, the Leader commits it and the committed transaction is applied across the ensemble.",
        "level": "senior"
      },
      {
        "question": "If a client creates an Ephemeral Node to acquire a lock, how does the system know when to delete it if the client crashes?",
        "answer": "Clients maintain a session with the server via heartbeats. If the server does not receive a heartbeat within the negotiated session timeout, it expires the session and automatically deletes all Ephemeral Nodes owned by that session. This prevents deadlocks if a lock holder crashes.",
        "level": "staff"
      },
      {
        "question": "How do classic watches work, and when would you use persistent watches?",
        "answer": "Classic watches are one time triggers. A client sets a watch with operations such as getData, exists, or getChildren, and ZooKeeper sends one event when the watched condition changes. The client then reads the current state and normally installs a new watch. Modern ZooKeeper also supports persistent and persistent recursive watches that remain installed across events.",
        "level": "senior"
      },
      {
        "question": "When would you choose etcd or Kubernetes over ZooKeeper today?",
        "answer": "For greenfield service discovery and configuration, etcd and Kubernetes cover many use cases that historically used ZooKeeper, with simpler operations, gRPC APIs, and native Kubernetes integration. Keep ZooKeeper when maintaining legacy Kafka clusters on versions that still support and use ZooKeeper mode, Hadoop, HBase, or applications that depend on sequential znodes and classic watch semantics. Kafka 4.0 and later use KRaft and do not support ZooKeeper mode. etcd uses linearizable reads by default, while ZooKeeper follower reads are sequentially consistent and can be refreshed with sync() before a subsequent read. Both systems preserve quorum backed write safety during partitions.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Single Node In Memory Store",
        "description": "A simple tree structure in memory with a TCP server handling connections and ephemeral node tracking.",
        "components": [
          "Tree Data Structure",
          "Session Manager",
          "TCP Server"
        ],
        "trigger": "Single point of failure. A single node cannot survive its own crash."
      },
      {
        "phase": "Phase 2: High Availability, Replication & Persistence",
        "description": "Introduce a cluster of nodes with Leader Election, ZAB replication, quorum writes, a transaction log, and fuzzy snapshots for crash recovery.",
        "components": [
          "ZAB Protocol",
          "Quorum Peer",
          "Write-Ahead Log (WAL)",
          "Fuzzy Snapshots"
        ],
        "trigger": "Need for fault tolerance and recovery without losing committed state."
      },
      {
        "phase": "Phase 3: Watches & Observer Nodes",
        "description": "Add Watch mechanisms for push based notifications, and Observer nodes that do not participate in voting to scale reads without enlarging the write quorum.",
        "components": [
          "Watch Manager",
          "Observer Nodes"
        ],
        "trigger": "Polling overloads the network. Read volume requires scaling beyond the voting quorum."
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Read Latency",
          "target": "p99 < 2ms",
          "rationale": "Reads are normally served from the local in memory tree, subject to network and JVM scheduling overhead."
        },
        {
          "metric": "Write Latency",
          "target": "p99 < 10ms",
          "rationale": "Requires leader coordination, quorum acknowledgement, and durable transaction log I/O."
        },
        {
          "metric": "Availability",
          "target": "99.99%",
          "rationale": "Core infrastructure dependency. ZooKeeper backed control plane operations in legacy Kafka and Hadoop deployments can stall or fail if ZooKeeper loses quorum or becomes unavailable, even though individual components may continue serving already known local state."
        }
      ],
      "incidents": [
        {
          "scenario": "GC Pause on the Leader",
          "detection": "Followers time out waiting for leader heartbeats, potentially causing the leader to lose quorum and triggering a leader election.",
          "mitigation": "Tune JVM GC (use G1GC or ZGC), bound transaction load, and size tick and session timeouts with enough margin for normal pauses without making failure detection excessively slow."
        },
        {
          "scenario": "Session Expiry During JVM or Network Pause",
          "detection": "Healthy clients miss enough heartbeats to approach or exceed the negotiated session timeout, causing Ephemeral nodes and registrations to disappear unexpectedly.",
          "mitigation": "Keep tick and session timeouts comfortably above normal GC and network jitter, monitor session expirations, and avoid treating a transient disconnect as an immediate client failure."
        },
        {
          "scenario": "Watch Storm (Thundering Herd)",
          "detection": "A popular ZNode changes, and the server spends excessive CPU sending notifications to thousands of clients that then issue follow up reads or writes.",
          "mitigation": "Keep watches narrow, avoid thousands of clients watching the same hot znode, and add jitter or backoff to clients reacting to the same event. Use persistent watches carefully because they remain installed."
        },
        {
          "scenario": "Disk I/O Contention",
          "detection": "Write latency spikes because WAL fsyncs are waiting on disk.",
          "mitigation": "ZooKeeper's WAL must be on a dedicated, high-IOPS SSD. Do not share the disk with swap or other heavy logging processes."
        }
      ],
      "costDrivers": [
        "Memory (entire dataset must fit in RAM)",
        "High performance SSDs for the write ahead log",
        "Network bandwidth for cross node replication and watch events"
      ],
      "multiRegion": "Prefer 3 or 5 voting servers spread across availability zones within one low latency region. Stretching the quorum across distant regions adds WAN round trip time to commits because a synchronous majority must acknowledge each write. Observers can extend read capacity without enlarging the voting quorum."
    }
  },
  title: "Design a Distributed Coordination Service (ZooKeeper)",
  order: 106,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer which coordination primitives are in scope, such as leader election, distributed locks, or configuration management, and whether the entire znode tree must fit in RAM on every ensemble member. Confirm ensemble size before discussing quorum math because fault tolerance and quorum size depend on it.</p>
          <ul>
            <li><strong>Hierarchical Namespace</strong>: Data is organized in a file system like tree of nodes (called <code>znodes</code>).</li>
            <li><strong>Znode Creation Modes</strong>: Combine Persistent or Ephemeral lifetime with optional Sequential naming. Ephemeral znodes are removed when the owning client session expires.</li>
            <li><strong>Watch Mechanism</strong>: Support classic one time watches plus persistent and persistent recursive watches in modern ZooKeeper releases. Watch events are asynchronous notifications, so clients read current state after receiving an event.</li>
            <li><strong>Core API</strong>: <code>create</code>, <code>delete</code>, <code>exists</code>, <code>getData</code>, <code>setData</code>, <code>getChildren</code>, <code>sync</code>, and atomic multi operation support.</li>
            <li><strong>Sessions and ACLs</strong>: Maintain heartbeats and session timeouts for Ephemeral node ownership, and support ACLs for node access control.</li>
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
          <p>Your interviewer will stress test write scalability through a single Leader and whether reads from Followers can be slightly stale. They will also probe split brain prevention during a network partition, where a minority partition becomes unavailable rather than serving divergent data.</p>
          <ul>
            <li><strong>High Availability</strong>: The service remains writable while a quorum is available. A minority partition cannot make quorum backed writes progress.</li>
            <li><strong>Strict Ordering</strong>: Committed updates share one authoritative zxid order, and a client does not observe a previously seen state being rolled back.</li>
            <li><strong>High Read Throughput</strong>: Typical workloads are 10:1 read to write ratio. Reads should scale across Followers and Observers without increasing write quorum size.</li>
            <li><strong>Strongly Ordered Writes</strong>: Updates are totally ordered and committed only after a quorum accepts them.</li>
            <li><strong>Session Liveness</strong>: Heartbeats and session timeouts detect failed clients reliably without expiring healthy sessions during normal JVM pauses and transient network delay.</li>
            <li><strong>Bounded Payloads</strong>: Znode payloads stay small so the full in memory tree and replication traffic remain predictable.</li>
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
          <p>The entire znode tree must fit in RAM on every ensemble member, so size the in memory dataset before assuming arbitrary payloads can be stored in znodes.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            The entire znode tree must fit in RAM on every ensemble member (~500 MB for 1M small znodes, before JVM, session, watch, ACL, and replication buffers). Provision substantial headroom above the raw tree estimate.
            The 10K writes/s figure is a workload target rather than a hard ZooKeeper limit. Actual write throughput is constrained by single Leader serialization, quorum network latency, transaction log I/O, and transaction size. Higher churn should be handled by splitting independent coordination domains across ensembles or by choosing a system with the required write profile.
            Observer nodes scale reads without enlarging the write quorum. Add them when replica capacity or read locality becomes the bottleneck rather than using a fixed 100:1 threshold.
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
            ZooKeeper is the CP coordination backbone for systems that need small, strongly consistent metadata such as
            leader election, distributed locks, and service discovery, rather than bulk data storage. Every ensemble member
            holds the full znode tree in RAM. Writes funnel through a single Leader via ZAB quorum while reads
            scale horizontally across Followers and Observer nodes, with follower reads providing sequential consistency.
          </p>
          <p>
            At 100K reads/sec and 10K writes/sec, the architecture trades write scalability for strict ordering.
            Adding read replicas or Observers increases read capacity, while increasing the voting ensemble can increase quorum communication overhead. Watches push change notifications over long lived TCP sessions so clients do not need to poll for lock release or configuration updates.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Frame ZooKeeper as CP coordination for small in memory metadata, not a database or a message queue. Ask what happens if a client stores a 10 MB blob in a znode, because the entire tree must fit in RAM on every node.</p>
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
          <section>
            <h3>1. The Data Model (Znode Tree)</h3>
            <p>
              ZooKeeper primitives, including persistent, ephemeral, and sequential znodes alongside classic one time watches and persistent watches, map
              directly to distributed systems patterns. The sections below connect the in memory tree model to ZAB
              atomic broadcast, read and write consistency guarantees, watch driven notifications, and the transaction log recovery
              path that survives cluster wide power loss.
            </p>
            <p>
              The hierarchical znode tree forms ZooKeeper&apos;s data model, where persistent and ephemeral lifetimes plus sequential naming map directly to configuration storage, failure detection, and fair lock ordering.
            </p>
            <p>
              Unlike a standard key value store, ZooKeeper organizes keys in a tree structure similar to a file system.
              The entire tree is kept in <strong>memory</strong> on every server, which makes reads fast but also means memory usage grows with the full replicated tree.
            </p>
            <AsciiDiagram diagram={znodeTreeAscii} />
            <ul>
              <li><strong>Persistent Znodes</strong>: Remain in the tree until explicitly deleted. Used for static configuration.</li>
              <li><strong>Ephemeral Znodes</strong>: Bound to the client&apos;s session. If the client crashes and its session expires after missed heartbeats, ZooKeeper automatically deletes the znode. This is critical for failure detection and service discovery.</li>
              <li><strong>Sequential Naming</strong>: ZooKeeper automatically appends a monotonically increasing 10 digit counter within the parent namespace (for example, <code>node-00000001</code>). Combined with Ephemeral nodes and predecessor watches, this provides the ordering primitive used for fair locks and coordination queues.</li>
            </ul>
          </section>

          <section>
            <h3>2. ZAB Protocol (ZooKeeper Atomic Broadcast) ⭐</h3>
            <p>
              ZAB is ZooKeeper&apos;s leader based atomic broadcast protocol for replicating an ordered transaction history across the ensemble. It combines leader establishment, recovery, and broadcast. See our guide on <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, and Leader Election</Link>.
            </p>
            <AsciiDiagram diagram={zabAscii} />
            <p>
              During leader recovery, the new leader establishes the current epoch and reconciles follower histories before new proposals are accepted. Normal transaction broadcasting resumes only after recovery completes, which prevents an old leader from advancing a conflicting history.
            </p>
            <p>
              Because the Leader coordinates all writes, write throughput does not scale linearly with more voting members. Increasing the voting ensemble can increase quorum communication and acknowledgement overhead, while adding Observer nodes expands read capacity without changing the write quorum.
            </p>
          </section>

          <section>
            <h3>3. Read & Write Paths</h3>
            <p>
              Write and read paths provide distinct consistency guarantees. Updates are totally ordered and committed through the Leader, while reads from Followers may be slightly stale unless the client synchronizes the target server first. Explore the trade-offs further in <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>.
            </p>
            <h4>Write Path</h4>
            <FlowList items={[
              { title: "Send the write", children: "The client sends a write to any node." },
              { title: "Forward to the Leader", children: "If the node is a Follower, it forwards the write to the Leader." },
              { title: "Replicate with ZAB", children: "The Leader executes the ZAB protocol through proposal, acknowledgement, and commit." },
              { title: "Apply and reply", children: "Once committed, the Leader applies the write to memory and replies to the client." },
            ]} />
            <h4>Read Path</h4>
            <FlowList items={[
              { title: "Read the connected node", children: "The client sends a read to its connected Leader, Follower, or Observer." },
              { title: "Read local memory", children: "The node reads directly from its local in memory Znode tree." },
              { title: "Account for replication lag", children: <>Reads are fast, but a Follower may return slightly stale data until it processes the latest commit. If the client needs the latest committed state before a read, it can issue <code>sync()</code> to synchronize that server first.</> },
            ]} />
            <p>
              <strong>Wait, aren&apos;t reads stale?</strong> Yes. ZooKeeper provides <em>Sequential Consistency</em> rather than simultaneous identical views for all clients. A follower or Observer can return older state than the Leader, but a client does not observe an update it has already seen being rolled back. When the client needs the latest committed state before a read, it can call <code>sync()</code> and then read from that server.
            </p>
          </section>

          <section>
            <h3>4. Watches & Push Notifications</h3>
            <p>
              Classic watches eliminate polling through push notifications and are one time triggers. Clients normally re register after an event fires. Modern ZooKeeper also supports persistent and persistent recursive watches. Lock implementations should watch only their immediate predecessor to avoid thundering herd storms.
            </p>
            <p>
              Polling for changes (for example, polling for a lock release every 100ms) would overwhelm the cluster. ZooKeeper provides <strong>Watches</strong> for event driven updates.
            </p>
            <ul>
              <li>When a client calls <code>getData(&quot;/config&quot;, true)</code>, the server records the client&apos;s session as interested in <code>/config</code>.</li>
              <li>If another client updates <code>/config</code>, the server pushes a watch event to the client over its persistent TCP connection. The event is a notification, so the client reads the current znode state rather than relying on the event payload as the source of truth.</li>
              <li><strong>Herd Effect Prevention</strong>: Watches are one time triggers. After firing, the client must set a new watch. Furthermore, in distributed locks, clients should only watch the specific znode immediately preceding their own in the sequence, rather than having all clients watch the lock holder.</li>
            </ul>
          </section>

          <section>
            <h3>5. Persistence & Snapshots</h3>
            <p>
              Because the tree lives in RAM, the transaction log combined with fuzzy snapshots enables ZooKeeper to recover committed state after cluster wide power loss. The durability model is also covered in <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging and Data Durability</Link> and <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>.
            </p>
            <p>
              Since the tree is in RAM, a cluster wide power loss would erase the in memory state. ZooKeeper recovers it with two disk backed mechanisms:
            </p>
            <ul>
              <li><strong>Transaction Log</strong>: ZooKeeper writes the transaction representing an update to its transaction log before treating the successful update as durable.</li>
              <li><strong>Fuzzy Snapshots</strong>: Periodically, the in memory tree is serialized and dumped to disk. It is &quot;fuzzy&quot; because writes continue while the dump happens, meaning the snapshot is not point in time perfect.</li>
              <li><strong>Recovery</strong>: On boot, a server loads the latest fuzzy snapshot and replays the transaction log from the snapshot point to reconstruct the exact state. This lets the server recover the in memory tree without requiring a perfect point in time snapshot.</li>
            </ul>
          </section>
          <section>
            <h3>6. Sessions, Ephemeral Nodes, and Distributed Locks</h3>
            <p>
              ZooKeeper&apos;s most important coordination pattern combines client sessions with ephemeral sequential znodes. The lock holder must keep its session alive for the lifetime of the lock. A lock contender creates an ephemeral sequential node under a lock path, checks the lowest sequence number, and acquires the lock if it owns that node. Otherwise, it watches only the immediately preceding contender. When that predecessor disappears because its session expires or the holder releases the lock, the next contender wakes and retries. This avoids a thundering herd because each waiter watches one predecessor instead of the lock holder.
            </p>
            <p>
              The same session mechanism supports service discovery. A healthy service instance owns an Ephemeral znode. If its process fails and its session expires, the registration disappears automatically and consumers can observe membership changes without polling.
            </p>
          </section>
          <section>
            <h3>7. etcd, Kubernetes, and the Displacement Context</h3>
            <p>
              Greenfield systems often choose etcd and Kubernetes over ZooKeeper. Acknowledge this displacement while explaining why legacy ZooKeeper dependent stacks continue to use ZAB semantics.
            </p>
            <p>
              Modern greenfield systems often use <strong>etcd</strong> for strongly consistent cluster metadata and Kubernetes control plane state. Kubernetes exposes <strong>EndpointSlice</strong> objects for service endpoint discovery, so applications typically do not need a separate ZooKeeper coordination cluster.
              ZooKeeper remains relevant for legacy <Link prefetch={false} href="/system-design/core-concepts/18-kafka-architecture-and-guarantees" className="content-internal-link">Kafka broker metadata</Link> deployments that still use ZooKeeper mode, Hadoop YARN, and HBase. Kafka 4.0 and later use KRaft and no longer support ZooKeeper mode. Applications built around ZooKeeper can depend on ZAB ordering, ephemeral sequential znodes, and classic watch semantics. High-availability database stacks such as <Link prefetch={false} href="/system-design/problems/105-relational-database-postgresql" className="content-internal-link">PostgreSQL clusters managed by Patroni</Link> can similarly use DCS backends such as etcd or ZooKeeper for leader election.
            </p>
            <p>
              Interview framing: ZooKeeper provides CP coordination for small in memory metadata rather than acting as a database or a message queue.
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
          <p>ZooKeeper provides a simple, file system like API. These primitives are combined to build distributed mechanisms such as locks, leader election, service discovery, and configuration management.</p>
          <CodeBlock language="java" code={zkApiExample} />
          <ul>
            <li><strong>Watches</strong>: Classic watches are one time triggers. Persistent watches can remain installed across multiple changes.</li>
            <li><strong>Versions</strong>: A client can pass the last known version for compare and set semantics. If another client modified the znode concurrently, the conditional write fails.</li>
            <li><strong>Synchronization</strong>: <code>sync()</code> establishes a synchronization barrier so a subsequent read on that server reflects the committed operations that precede the sync request.</li>
            <li><strong>ACLs</strong>: Each znode can define permissions for identities that need to read, write, create children, or administer the node.</li>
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
          <CodeBlock language="cpp" code={znodeDataModel} />
          <ul>
            <li><strong>Ephemeral Nodes</strong>: Tied to the client session. If the client crashes and its session expires after missed heartbeats, ZooKeeper automatically deletes the node. Crucial for Service Discovery.</li>
            <li><strong>Sequential Naming</strong>: ZooKeeper appends a monotonically increasing 10 digit sequence suffix within the same parent namespace. Distributed lock contenders use that ordering and watch only their immediate predecessor.</li>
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
            ZooKeeper requires a strict majority quorum to elect a leader and commit writes.
            For an ensemble of <code>N</code> nodes, the quorum size is <code>floor(N/2) + 1</code>.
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
            <strong>Split-Brain Prevention</strong>: In a network partition of a 5 node cluster splitting into groups of 2 and 3, only the group of 3 can form or maintain the quorum required to elect a leader and commit writes. The group of 2 cannot make quorum backed writes progress, so it cannot create a divergent authoritative history. A server on the minority side may still serve local reads depending on its mode, but those reads can be stale.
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
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip deep architectural variants unless targeting staff level.</p>
                <ul className="minute-cut-list">
                  <li>In memory znode tree data model and RAM footprint (8 min)</li>
                  <li>Write path routing through the leader with ZAB quorum consensus (9 min)</li>
                  <li>Read path execution from followers and sequential consistency semantics (8 min)</li>
                </ul>
              </li>
              <li>Frame the system as CP coordination for small metadata (such as configuration, locks, and leader election) rather than a general database or queue.</li>
              <li>Explain znode types: persistent for static configuration, ephemeral for session bound failure detection, and sequential for fair lock ordering. For detailed locking implementations, consult <Link prefetch={false} href="/system-design/problems/29-distributed-lock-manager" className="content-internal-link">Distributed Lock Manager</Link>.</li>
              <li>Write path: all writes route to the Leader and require quorum backed commit. Reads execute against Followers or Observers with sequential consistency, and sync() can be used before a read that needs fresher state.</li>
              <li>Classic watches are one time triggers, so the client normally re registers after notification. Persistent watches are available when a longer lived subscription is needed. Lock implementations should watch only the immediate predecessor node to avoid herd storms.</li>
              <li>A 5 node ensemble tolerates 2 node failures, and any minority partition halts writes to prevent split brain inconsistencies.</li>
              <li>Acknowledge etcd and Kubernetes displacement for modern greenfield stacks while noting that ZooKeeper still backs legacy Kafka and Hadoop clusters.</li>
              <li>Common pitfall: storing large payloads in znodes when the entire tree must fit in RAM on every ensemble member.</li>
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
            <h3>In Memory Data vs. Data Size</h3>
            <p>
              Because the entire Znode tree must fit in RAM, ZooKeeper is not a general-purpose database. It is designed to store megabytes, not gigabytes, of data (for example, configuration strings and host IP addresses). A single znode should generally stay around 1 MB or less as an operational guideline, with substantially smaller payloads preferred for coordination metadata. Attempting to store large binaries in ZooKeeper will cause severe garbage collection pauses and network saturation during snapshot synchronization.
            </p>
          </section>
          <section>
            <h3>Read Scalability vs. Write Bottlenecks</h3>
            <p>
              ZooKeeper scales reads effectively by adding Follower nodes or Observers (nodes that serve reads but do not participate in voting quorums). However, writes encounter a bottleneck because every write must be serialized through the single Leader and acknowledged by a quorum. More voting members can increase coordination overhead, while Observers do not change the write quorum.
            </p>
          </section>
          <section>
            <h3>ZAB vs. Raft vs. Paxos</h3>
            <p>
              <strong>Paxos</strong>: A family of consensus protocols that establishes the core quorum based safety model, but is often harder to implement and explain than Raft. <br />
              <strong>Raft (etcd)</strong>: Designed for understandability. Membership changes go through the log one server at a time (etcd uses single step changes, while joint consensus is the paper&apos;s other option). Strongly consistent reads by default. <br />
              <strong>ZAB (ZooKeeper)</strong>: A leader based atomic broadcast protocol tailored to ZooKeeper&apos;s primary backup state machine replication model. It orders transactions through the leader and uses a recovery phase to reconcile follower histories before new proposals resume after leadership changes.
            </p>
          </section>
          <section>
            <h3>CP vs AP (CAP Theorem)</h3>
            <p>
              ZooKeeper is commonly classified as a <strong>CP</strong> coordination system because quorum backed writes preserve one authoritative history during partitions. If a server loses contact with the quorum, that side cannot become the authoritative leader or commit quorum backed writes. Read behavior depends on the server mode and can expose older local state. The key trade off is loss of quorum backed write availability on the minority side in exchange for preventing split brain writes.
            </p>
          </section>
        </div>
      ),
    },
  ],
};
