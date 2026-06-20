import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, znodeTreeAscii, zabAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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

const commonApiErrors = buildApiErrorsForProblem("106-zookeeper");

export const content: ProblemContent = {
  slug: "106-distributed-coordination-zookeeper",
  category: "infrastructure",
  difficulty: "hard",
  stars: 5,
  title: "Design a Distributed Coordination Service (ZooKeeper)",
  order: 106,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Hierarchical Namespace</strong>: Data is organized in a file-system-like tree of nodes (called <code>znodes</code>).</li>
          <li><strong>Znode Types</strong>: Support Persistent, Ephemeral (deleted when client session ends), and Sequential (auto-incrementing suffix) znodes.</li>
          <li><strong>Watch Mechanism</strong>: Clients can set watches on znodes to receive push notifications when the znode changes or its children change.</li>
          <li><strong>Core API</strong>: <code>create</code>, <code>delete</code>, <code>exists</code>, <code>getData</code>, <code>setData</code>, <code>getChildren</code>.</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>High Availability</strong>: The service must remain available as long as a majority (quorum) of servers are alive.</li>
          <li><strong>Strict Ordering</strong>: All updates are strictly ordered. A client never sees the system go "backwards" in time.</li>
          <li><strong>High Read Throughput</strong>: Typical workloads are 10:1 read-to-write ratio. Reads must be extremely fast and scalable.</li>
          <li><strong>Linearizable Writes</strong>: Writes must be serializable and strongly consistent.</li>
        </ul>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Architecture",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>
            ZooKeeper uses a replicated ensemble of servers (typically 3, 5, or 7). 
            One server is elected the Leader, and the rest are Followers.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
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
            <h3>3. Read & Write Paths</h3>
            <CodeBlock language="text" code={readWritePaths} />
            <p>
              <strong>Wait, aren't reads stale?</strong> Yes, ZooKeeper provides <em>Sequential Consistency</em>, not Strict Consistency. A read from a follower might return slightly stale data if it hasn't applied the latest commit. However, a client will never see time go backward. If a client absolutely needs the latest data, it can call <code>sync()</code> before reading, which forces the follower to catch up with the leader.
            </p>
          </section>

          <section>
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
        </div>
      ),
    },
    {
      type: "api-design",
      title: "Common Use Cases Implementation",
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
      title: "Data Model (ZNodes)",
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
      title: "Fault Tolerance & Split-Brain",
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
