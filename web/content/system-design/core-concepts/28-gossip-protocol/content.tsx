import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Gossip Protocol";
export const summary = "'How do nodes in a cluster know about each other without a central registry?' Gossip protocol. designing at scale requires analyzing: (1) Do you understand d...";

const tableData_0 = [
  {
    "parameter": "**Fanout**",
    "symbol": "\\`k\\`",
    "effect": "How many peers gossiped to per round. Higher = faster convergence, more bandwidth. Typical: 3–5."
  },
  {
    "parameter": "**Gossip interval**",
    "symbol": "\\`T\\`",
    "effect": "Time between rounds. Lower = faster convergence, more bandwidth. Typical: 1–5 seconds."
  },
  {
    "parameter": "**Message size**",
    "symbol": "—",
    "effect": "State sent per round. Smaller = less bandwidth; larger = faster convergence (more info per message)."
  },
  {
    "parameter": "**Cluster size**",
    "symbol": "\\`N\\`",
    "effect": "Total nodes. Convergence time ∝ log_k(N). Background bandwidth ∝ N (per-node constant)."
  }
];

const tableData_1 = [
  {
    "protocol": "**Gossip**",
    "consistency": "Eventual (log N rounds)",
    "latency": "Seconds",
    "failure_model": "Node failures OK (decentralized)",
    "best_for": "Membership, metadata, config"
  },
  {
    "protocol": "**Raft / Paxos**",
    "consistency": "Strong (linearizable)",
    "latency": "Milliseconds",
    "failure_model": "Leader election; majority",
    "best_for": "Leader election, consensus, critical config"
  },
  {
    "protocol": "**Central Registry** (ZooKeeper)",
    "consistency": "Strong",
    "latency": "Milliseconds",
    "failure_model": "HA via ensemble",
    "best_for": "Service discovery, locks, config"
  },
  {
    "protocol": "**Broadcast / Fan-out**",
    "consistency": "Best-effort",
    "latency": "Instant",
    "failure_model": "Single sender failure = messages lost",
    "best_for": "Notifications, real-time events"
  },
  {
    "protocol": "**Heartbeat + Central Monitor**",
    "consistency": "Central",
    "latency": "Seconds",
    "failure_model": "Monitor is SPOF",
    "best_for": "Simple monitoring"
  }
];

const tableData_2 = [
  {
    "use_gossip": "Cluster membership (nodes come and go)",
    "use_raft": "Leader election (one writer)"
  },
  {
    "use_gossip": "Metadata (schema versions, config)",
    "use_raft": "Critical configuration (locking, allocation)"
  },
  {
    "use_gossip": "Approximate state (load, health)",
    "use_raft": "Exact state (KV store, counters)"
  },
  {
    "use_gossip": "Large clusters (1000+ nodes)",
    "use_raft": "Small consensus groups (3–7 nodes)"
  },
  {
    "use_gossip": "Eventual consistency OK",
    "use_raft": "Strong consistency required"
  }
];

const tableData_3 = [
  {
    "trap": "Using gossip for strong consistency",
    "why_it_kills_you": "Gossip is eventually consistent",
    "how_to_avoid": "\"Membership via gossip (eventual); locking/consensus via Raft (strong)\""
  },
  {
    "trap": "Ignoring bandwidth overhead",
    "why_it_kills_you": "Fanout × message_size × N = background traffic",
    "how_to_avoid": "\"Fanout=3, interval=2s, msg=2KB → 3 KB/s per node. Acceptable but monitored.\""
  },
  {
    "trap": "No seed nodes",
    "why_it_kills_you": "How do nodes discover the cluster initially?",
    "how_to_avoid": "\"Seed nodes (static list) bootstrap the gossip process; then dynamic discovery takes over\""
  },
  {
    "trap": "Gossip for everything",
    "why_it_kills_you": "Not all cluster state needs gossip",
    "how_to_avoid": "\"Gossip for membership; Raft for critical state; direct RPC for data transfer\""
  },
  {
    "trap": "Assuming instant convergence",
    "why_it_kills_you": "New config takes ~seconds, not milliseconds",
    "how_to_avoid": "\"Config propagation: eventual consistency with 1–5s convergence. Critical changes use Raft for immediacy.\""
  }
];

export const content: ConceptContent = {
  slug: "28-gossip-protocol",
  title,
  summary,
  order: 28,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>"How do nodes in a cluster know about each other without a central registry?" Gossip protocol. designing at scale requires analyzing: (1) Do you understand decentralized state propagation? (2) Can you recognize when gossip is appropriate vs overkill? (3) Do you know its convergence properties? Gossip appears in Cassandra, Dynamo, Consul, and any system that needs decentralized membership management.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Gossip is a peer-to-peer communication protocol where nodes periodically exchange state with randomly selected peers. After enough rounds, all nodes converge to a consistent view of the cluster state.</p>
          <h3>The Core Mechanism</h3>
          <CodeBlock language="text" code={"Every T seconds:\n  1. Pick K random peers (fanout)\n  2. Send them your state (push) or request their state (pull) or both (push-pull)\n  3. Merge received state with your own"} />
          <h3>Convergence</h3>
          <p>In a cluster of N nodes, gossip converges in O(log N) rounds with high probability:</p>
          <CodeBlock language="text" code={"N=1000 nodes, fanout=3:\n  After round 1: ~3 nodes know\n  After round 2: ~9 nodes\n  After round 3: ~27 nodes\n  ...\n  After ~log₃(1000) ≈ 7 rounds: practically all nodes know"} />
          <h3>production Use Cases</h3>
          <h3>1. Cluster Membership (Cassandra, Dynamo)</h3>
          <CodeBlock language="text" code={"Cassandra uses gossip for:\n- Node discovery: new nodes announce themselves via gossip\n- Failure detection: each node independently detects failures via gossip + heartbeat\n- Seed nodes: bootstrap the gossip process (well-known contact points)\n- Metadata spread: schema changes, topology updates propagate via gossip\n\nProperties:\n- No single point of failure (no central registry)\n- Eventually consistent (not instant convergence)\n- Bandwidth: O(N × fanout) background messages"} />
          <h3>2. Service Discovery (Consul, Serf)</h3>
          <CodeBlock language="text" code={"Consul uses gossip (Serf) for:\n- Membership: which instances are alive/dead\n- Failure detection: distributed health monitoring\n- Event propagation: custom events broadcast to all nodes\n\nConsul then uses Raft (strong consistency) for KV store, separate from gossip layer.\nGossip = lightweight, eventually consistent membership. Raft = strong consistency for critical config."} />
          <h3>3. Config/Feature Propagation</h3>
          <CodeBlock language="text" code={"\"Roll out feature X to 10% of users.\"\nGossip spreads the config throughout the fleet without a central push service.\nEach node gossips its config version; eventual consistency is acceptable."} />
          <h3>4. Distributed Cache Membership (Redis Cluster)</h3>
          <CodeBlock language="text" code={"Redis Cluster uses gossip for:\n- Node discovery and failure detection\n- Hash slot assignment propagation\n- Cluster state convergence\n\nWhen a node joins or a slot moves, the information gossips to all nodes within seconds."} />
          <h3>Gossip Protocol Parameters</h3>
          <ContentTable headers={["Parameter","Symbol","Effect"]} rows={tableData_0} />
          <h3>Bandwidth Estimate</h3>
          <p>Per-node per-second bandwidth:</p>
          <CodeBlock language="text" code={"B = (k × message_size) / T\n\nExample: k=3, msg_size=1 KB, T=1s\nB = 3 KB/s per node"} />
          <p>For 1000 nodes: ~3 MB/s aggregate. Constant per node regardless of cluster size — gossip scales.</p>
          <h3>Failure Detection</h3>
          <p>Gossip-based failure detectors (e.g., Phi Accrual):</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Gossip vs Alternatives</h3>
          <ContentTable headers={["Protocol","Consistency","Latency","Failure Model","Best For"]} rows={tableData_1} />
          <h3>When to Use Gossip vs Raft</h3>
          <ContentTable headers={["Use Gossip","Use Raft"]} rows={tableData_2} />
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_3} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>Distributed Cache</strong> (Problem 3): Redis Cluster uses gossip for node discovery + slot assignment</li>
  <li><strong>KV Store</strong> (Problem 10): Cassandra uses gossip for membership + failure detection</li>
  <li><strong>Service Discovery</strong> (Problem 19 Batch 2): Consul uses Serf (gossip) for membership propagation</li>
  <li><strong>Distributed Consensus</strong> (Problem 30): Often paired with gossip — gossip for membership, Raft/Paxos for consensus</li>
  <li><strong>P2P File Transfer</strong> (Problem 30 Batch 2): DHT-based peer discovery is gossip-like</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Gossip: periodic random peer exchange {"\u2192"} eventual global convergence in O(log N) rounds</li>
  <li>Parameters: fanout (k, typically 3–5), interval (T, 1–5s), message size</li>
  <li>Bandwidth: per-node constant regardless of cluster size (k × msg_size / T)</li>
  <li>Use: membership, failure detection, metadata, config — any eventually consistent cluster state</li>
  <li>NOT for: strong consistency (use Raft/Paxos), large data transfer (use direct RPC)</li>
  <li>Failure detection: Phi Accrual (probability-based), gossip-based suspicion spread</li>
  <li>Seed nodes bootstrap; dynamic gossip maintains membership thereafter</li>
</ul>
        </div>
      ),
    },
  ],
};
