import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Gossip Protocol";
export const summary = "Gossip Protocols manage decentralized peer-to-peer state propagation, enabling cluster nodes to coordinate memberships and monitor node health dynamically without single-point masters.";

const tableAccrualValues = [
  {
    "threshold": "phi = 1",
    "probability": "10% probability that the heartbeat is merely late (due to transient network lag).",
    "action": "Increase heartbeat monitoring frequency; prepare fallback routes."
  },
  {
    "threshold": "phi = 3",
    "probability": "0.1% probability of late heartbeat (highly likely the node is struggling).",
    "action": "Flag node status as 'SUSPECT' inside local routing directories."
  },
  {
    "threshold": "phi = 8",
    "probability": "0.00001% probability (almost certain the node has crashed or partitioned).",
    "action": "Eject node from active cluster list, trigger Cassandra replica repair loops."
  }
];

const tableUsage = [
  {
    "system": "Apache Cassandra Cluster",
    "application": "Decentralized Cluster Membership",
    "rationale": "Nodes continuously gossip endpoint IP schemas, token ring allocations, and node failure suspicions without a centralized coordinator."
  },
  {
    "system": "Consul Service Mesh",
    "application": "P2P Service Discovery & Health",
    "rationale": "Utilizes Serf (based on Swim protocol) to maintain high-speed cluster membership list sync and node failure detections."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Master-Free Decentralization** (no single master coordinator node means the cluster has zero SPOF entry points)",
    "cost": "**Eventual System Consistency** (broadcasting updates takes logarithmic time, so nodes see slightly out-of-sync lists briefly)"
  },
  {
    "benefit": "**Linear Scaling boundaries** (adding new servers increases gossip communication logs linearly, scaling easily to thousands of nodes)",
    "cost": "**Small Network Overhead** (continuous background gossip pings consume a minor constant fraction of network bandwidth)"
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
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">A decentralized peer-to-peer communication protocol where nodes periodically share membership and state details with randomly selected neighbors.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Managing cluster member directories, broadcasting system metadata, and detecting node hardware crashes without a single-point controller.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Cassandra cluster token ring sync, Consul service mesh discoverability, and distributed key-value store configurations.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🦠 Epidemic Dissemination</span>
              <p className="text-xs mt-1">Like a virus spreading in a crowd. If Node A learns about a new server, it gossips to B and C. They gossip to D and E, spreading the news to the whole cluster in logarithmic time.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">📊 Phi Accrual Suspicion</span>
              <p className="text-xs mt-1">Avoid binary alive/dead assumptions. Calculate a continuous probability score based on heartbeats history to separate network lag from real node crashes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🔄 Anti-Entropy Sync</span>
              <p className="text-xs mt-1">Reconcile divergent states. Nodes periodically select a random neighbor to compare full datasets, resolving inconsistencies via Merkle Trees.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <span className="text-xs font-bold text-accent-2 font-mono">Needed When:</span>
              <p className="text-xs mt-1">Designing massive, highly-available distributed databases (AP systems) that scale to hundreds of nodes without a single coordinator bottleneck.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Single-point-of-failure outages, network congestions from centralized master heartbeats, and cluster split-brain partition errors.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Cluster scaling boundaries, node failure detection speeds, network routing efficiencies, and system availability SLAs.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">Gossip loops broadcast state versions recursively to neighbors, while Phi Accrual engines convert late heartbeats into a suspicion score:</p>
          <AsciiDiagram diagram={diagram1} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Phi Accrual Suspicion Metrics</strong>: Tuning failure detection sensitivity:</li>
          </ul>
          <ContentTable headers={["Suspicion Level (phi)", "Heartbeat Lateness Probability", "System Action Policy"]} rows={tableAccrualValues} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      )
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ The False Positive Node Ejection Storm</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Under severe cross-datacenter network congestion, heartbeat delays spike. If the cluster uses a static heartbeat timeout, nodes mistake network lag for crashes, ejecting healthy nodes from the cluster. This triggers massive data re-replication loops that worsen network congestion, melting the cluster.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Banish static timeouts. Deploy **Phi Accrual Failure Detectors** which adapt dynamically to network history, preventing false ejections during transient spikes.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🐢 The Version Drift Reconcile Block</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> If two nodes edit the same config value concurrently, peer-to-peer gossip propagation can lead to conflicting versions circulating in the cluster indefinitely.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Pair gossip with **Vector Clocks** or **LWW (Last-Write-Wins) timestamps** to resolve conflicts and guarantee convergence.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Production Infrastructure", "Gossip Application Type", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Gossip Protocol When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing highly scalable, decentralized distributed databases (AP datastores) with no central coordination bottlenecks.</li>
              <li>You need to track live membership directories and node health metrics across thousands of servers.</li>
              <li>You are building distributed configuration systems where eventual consistency is acceptable.</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Replication & Leader Election</strong>: Contrasting decentralized gossip with consensus protocols (Raft).</li>
            <li><strong>Consistent Hashing</strong>: Distributing partition maps updated via gossip.</li>
            <li><strong>Merkle Tree</strong>: Used during anti-entropy syncs to pinpoint differing partition states.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Decentralized Consensus vs Gossip Dissemination</h3>
          <p className="text-sm">System designers often confuse **Consensus Protocols** (e.g., Raft, Paxos) with **Gossip Protocols** (e.g., SWIM). While both orchestrate cluster states, they target opposite priorities on the CAP spectrum:</p>
          
          <h4>1. Consensus Protocols (CP Focus)</h4>
          <p className="text-xs text-muted mb-2">Target strict consistency. A single elected leader coordinates all state updates. If a network partition occurs, writes are rejected to protect data safety, sacrificing availability.</p>
          <p className="text-xs font-semibold mb-2">**Workload**: Managing cluster metadata, distributed locks, database schemas (ZooKeeper, Etcd).</p>

          <h4>2. Gossip Protocols (AP Focus)</h4>
          <p className="text-xs text-muted mb-2">Prioritize high availability and fast propagation. There are no elected leaders; all nodes are peers. State updates are broadcast asynchronously, accepting temporary inconsistencies (eventual consistency) in exchange for partition resilience.</p>
          <p className="text-xs font-semibold">**Workload**: Node health tracking, token ring membership metadata (Cassandra, Consul Serf).</p>
        </div>
      )
    }
  ]
};
