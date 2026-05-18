import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "CAP Theorem & Consistency Models";
export const summary = "During a network partition, you must trade off immediate data consistency (CP) for write availability (AP); it is a physical law of distributed networks.";

const tableCapOptions = [
  {
    "option": "CP (Consistency + Partition)",
    "partition_behavior": "Reject writes / returns error to block stale updates.",
    "use": "Financial ledgers, key coordination registries (Consul, ZooKeeper)."
  },
  {
    "option": "AP (Availability + Partition)",
    "partition_behavior": "Accept write updates on active node; sync later asynchronously.",
    "use": "Social timeline updates, chat histories, shopping carts (DynamoDB)."
  }
];

const tableConsistencyModels = [
  {
    "model": "Linearizable (Strong)",
    "behavior": "All reads return the absolute latest committed write globally.",
    "overhead": "Extremely high (requires strict synchronization locks across nodes)"
  },
  {
    "model": "Eventual Consistency",
    "behavior": "Reads can return stale data temporarily; replicas eventually sync.",
    "overhead": "Minimal (zero blocking, asynchronous updates)"
  },
  {
    "model": "Causal Consistency",
    "behavior": "Operations that are causally related are seen in correct order.",
    "overhead": "Moderate (requires logical vector clocks tracking dependencies)"
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Linearizable Consistency** (guarantees a single global state, entirely eliminating race conditions or out-of-order logs)",
    "cost": "**High Latency / Downtime** (during network partition splits, CP systems reject writes or block queries, stalling users)"
  },
  {
    "benefit": "**High Availability (AP)** (system accepts writes on any isolated node partition, ensuring zero downtime for customers)",
    "cost": "**Stale Reads & Write Conflicts** (clients can read stale states, and conflicting writes require complex reconciliation)"
  }
];

export const content: ConceptContent = {
  slug: "07-cap-theorem-and-consistency-models",
  title,
  summary,
  order: 7,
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
              <p className="text-sm mt-1">The CAP Theorem states that in a distributed system, during a network partition, you can guarantee Consistency (CP) OR Availability (AP), but not both.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Guiding trade-offs around database scaling, distributed locking, and partition resilience during network splits.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Designing microservices state stores, selecting distributed datastores, and defining consistency SLAs.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">⚡ PACELC Extension</span>
              <p className="text-xs mt-1">CAP only applies when there is a partition (P). Else (E), you must balance Latency (L) against Consistency (C).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🤝 Quorum overlap</span>
              <p className="text-xs mt-1">Tune consistency dynamically: if your read node pool overlaps your write pool (R + W &gt; N), you read the latest value.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🕰️ Vector Clock Timestamps</span>
              <p className="text-xs mt-1">In eventual AP networks, use logical vector clocks to trace dependencies and resolve concurrent write conflicts.</p>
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
              <p className="text-xs mt-1">Whiteboarding stateful multi-datacenter clusters, distributed locks, or high-throughput shopping databases.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Double-spend bank records, microservices sync deadlocks, and stale data propagation in critical payment paths.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Partition fault survivability, predictable read latencies, write performance throughput, and data convergence safety.</p>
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
          <p className="text-sm">In a distributed cluster, quorum configuration ensures overlap between active write and read node sets, enforcing strong consistency:</p>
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
            <li><strong>CAP Partition Behavioral Decisions</strong>: Reacting to network split events:</li>
          </ul>
          <ContentTable headers={["Option Profile", "Partition Behavior", "Primary Use Case"]} rows={tableCapOptions} />
          
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Consistency Models Classifications</strong>: Defining read safety levels:</li>
          </ul>
          <ContentTable headers={["Consistency Model", "Behavioral Contract", "Performance Overhead"]} rows={tableConsistencyModels} />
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
            <span className="text-sm font-bold text-accent">🌩️ The Split-Brain Disaster</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A network partition splits a cluster into two equal halves. If both halves continue accepting writes, they drift into conflicting states, corrupting the database.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce strict **Quorum Consensus** (updates require over N/2 nodes agreement) so only the majority partition remains active, while the minority shuts down writes.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ Write Conflict Melt (Last-Write-Wins Pitfall)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> In AP databases resolving conflicts using Last-Write-Wins (LWW) based on system wall clocks, network clock drift causes newer updates to be overwritten by older ones.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Deploy logical clocks (**Vector Clocks / Lamport Timestamps**) to trace causal relationships instead of raw system times.</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Distributed Locking (CP)</strong>: Systems like ZooKeeper or Raft consensus engines reject updates if quorum fails, protecting critical single-owner locks.</li>
            <li><strong>Dynamic Shopping Carts (AP)</strong>: Retail carts (e.g. Amazon Dynamo) accept all offline additions to prioritize sales, resolving item counts later at checkout via CRDT merging.</li>
          </ul>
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think CAP & Consistency When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing multi-region database sync topologies.</li>
              <li>You must choose between strongly-consistent consensus backbones (Raft/ZooKeeper) and highly-available Cassandra clusters.</li>
              <li>You are architecting system configurations where data conflicts (like concurrent seat reservations) are catastrophic.</li>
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
            <li><strong>Write-Ahead Logging (WAL) & Data Durability</strong>: Ensuring local node persistence before replica consensus.</li>
            <li><strong>Gossip Membership Protocol</strong>: Managing membership inside eventual AP rings.</li>
            <li><strong>Consistent Hashing</strong>: Ring sharding inside AP wide-column databases.</li>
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
          <h3>Sloppy Quorums vs Strict Quorums</h3>
          <p className="text-sm">To maximize availability, AP wide-column databases (Cassandra, DynamoDB) deploy **Sloppy Quorums** combined with **Hinted Handoffs**:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Under normal operations, writes map to strict replica nodes on the hash ring.</li>
            <li>If primary replica nodes are down during a partition, the write is accepted by a neighboring node on the ring.</li>
            <li>The neighboring node saves a **hint** (metadata block) in its local database storage.</li>
            <li>Once the network partition heals and the primary replica returns online, the neighbor hands off the updates asynchronously.</li>
          </ol>
          <p className="text-sm">This boosts system write availability under high partition degradation, at the cost of temporary read staleness.</p>
        </div>
      )
    }
  ]
};
