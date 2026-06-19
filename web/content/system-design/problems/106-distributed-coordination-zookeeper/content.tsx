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

const useCaseCode = `// 1. Distributed Lock Implementation
// Client creates an ephemeral sequential znode:
String myNode = zk.create("/locks/resource_1/lock-", data, EPHEMERAL_SEQUENTIAL);
// myNode = "/locks/resource_1/lock-0000000003"
List<String> children = zk.getChildren("/locks/resource_1", false);
// If myNode has the lowest sequence number, I have the lock!
// Otherwise, I watch the node exactly before mine:
zk.exists("/locks/resource_1/lock-0000000002", watcher);

// 2. Service Discovery
// Provider creates ephemeral node on startup:
zk.create("/services/payment/node_a", "10.0.0.5:8080", EPHEMERAL);
// Consumer watches "/services/payment". If node_a crashes, its ephemeral node vanishes.
// The watcher triggers, notifying the consumer to update its routing table.`;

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
              Unlike a standard key-value store, ZooKeeper organizes keys in a tree. 
              The entire tree is kept in <strong>memory</strong> on every server to guarantee extremely fast reads.
            </p>
            <AsciiDiagram diagram={znodeTreeAscii} />
            <ul>
              <li><strong>Persistent</strong>: Remains until explicitly deleted.</li>
              <li><strong>Ephemeral</strong>: Exists only as long as the client maintains a heartbeat (session). Critical for failure detection and service discovery.</li>
              <li><strong>Sequential</strong>: Appends a monotonically increasing counter to the name (e.g., <code>node-00000001</code>). Critical for distributed queues and locks.</li>
            </ul>
          </section>

          <section>
            <h3>2. ZAB Protocol (Consensus) ⭐</h3>
            <p>
              ZooKeeper uses the ZooKeeper Atomic Broadcast (ZAB) protocol to ensure all nodes agree on the sequence of state changes.
            </p>
            <CodeBlock language="text" code={zabAscii} />
            <p>
              Because the Leader coordinates all writes, write throughput does not scale linearly as you add more nodes. In fact, adding nodes slightly decreases write throughput because a larger quorum is required for consensus.
            </p>
          </section>

          <section>
            <h3>3. Read & Write Paths</h3>
            <CodeBlock language="text" code={readWritePaths} />
          </section>

          <section>
            <h3>4. Watches & Push Notifications</h3>
            <p>
              Polling is inefficient. ZooKeeper allows clients to set a <strong>Watch</strong> on a znode.
            </p>
            <ul>
              <li>When a client calls <code>getData("/config", true)</code>, the server records the client's session as interested in <code>/config</code>.</li>
              <li>If another client updates <code>/config</code>, the server sends a watch event to the client over its persistent TCP connection.</li>
              <li>Watches are one-time triggers. After firing, the client must set a new watch if it wants future updates.</li>
            </ul>
          </section>

          <section>
            <h3>5. Persistence & Snapshots</h3>
            <p>
              Since the tree is in RAM, a crash would lose all data. To prevent this:
            </p>
            <ul>
              <li><strong>Transaction Log</strong>: Every write is appended to a log file on disk before it is committed.</li>
              <li><strong>Snapshots</strong>: Periodically, the in-memory tree is serialized and saved to disk as a snapshot.</li>
              <li><strong>Recovery</strong>: On boot, a server loads the latest snapshot into memory and replays the transaction log from the snapshot point to restore its state.</li>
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
          <p>ZooKeeper is a "Coordination Kernel" — it provides primitives that engineers use to build complex distributed mechanisms.</p>
          <CodeBlock language="java" code={useCaseCode} />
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
            <strong>Split-Brain Prevention</strong>: In a network partition of a 5-node cluster splitting into groups of 2 and 3, only the group of 3 (the majority) can elect a leader and process writes. The group of 2 will stop serving writes, preventing data divergence.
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
              Because the entire Znode tree must fit in RAM, ZooKeeper is NOT a general-purpose database. It is designed to store megabytes, not gigabytes, of data (e.g., config strings, host IP addresses). A single znode should generally not exceed 1 MB.
            </p>
          </section>
          <section>
            <h3>ZAB vs Raft</h3>
            <CodeBlock language="text" code={zabVsRaft} />
          </section>
        </div>
      ),
    },
  ],
};
