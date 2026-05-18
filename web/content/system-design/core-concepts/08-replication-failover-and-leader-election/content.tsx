import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Replication, Failover, & Leader Election";
export const summary = "Replication scales distributed read capacities and protects against host crashes, but introduces consistency lags and complex failover coordination challenges.";

const tableReplication = [
  {
    "type": "Synchronous",
    "behavior": "Primary blocks write acknowledgments until secondaries write to disk.",
    "pros": "Zero data loss window during primary crashes.",
    "cons": "Write latencies increase; if a secondary node fails, all writes block."
  },
  {
    "type": "Asynchronous",
    "behavior": "Primary acknowledges write instantly; syncs secondaries in background.",
    "pros": "Ultra-low write latency; highly available.",
    "cons": "Data loss window if primary crashes before secondaries sync."
  },
  {
    "type": "Semi-Synchronous",
    "behavior": "Primary blocks until at least one secondary acknowledges the write.",
    "pros": "Protects against single node failures without blocking on all secondaries.",
    "cons": "Moderate latency penalty."
  }
];

const tableElectionAlgorithms = [
  {
    "algo": "Raft Consensus",
    "heartbeat": "Strict leader heartbeats prevent follower election timeouts.",
    "safety": "Followers only vote for candidates with logs at least as up-to-date as theirs."
  },
  {
    "algo": "Bully Algorithm",
    "heartbeat": "Active queries trigger ping sweeps to discover neighbor online statuses.",
    "safety": "Active node with the highest configured numeric ID bullies others to claim leadership."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Synchronous Data Safety** (guarantees secondaries store identical blocks before client return, ensuring zero lost updates)",
    "cost": "**Write Availability Melt** (if secondary networks degrade or experience packet losses, the entire write path blocks)"
  },
  {
    "benefit": "**Asynchronous Write Performance** (acknowledges client writes instantly, keeping request loops fast and available)",
    "cost": "**Replication Lag & Stale Reads** (secondaries lag behind master, resulting in temporary read staleness across regions)"
  }
];

export const content: ConceptContent = {
  slug: "08-replication-failover-and-leader-election",
  title,
  summary,
  order: 8,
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
              <p className="text-sm mt-1">Replication clones database states to backup servers. Failover promotes a replica when primary fails, coordinated by leader election protocols (Raft/Paxos).</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Ensuring high availability, surviving hardware crashes, and scaling read query throughput globally.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Primary-replica database clusters, stateful messaging pools, and decentralized consensus networks.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">🚦 Replication Latency Bounds</span>
              <p className="text-xs mt-1">Balance consistency: pick Synchronous for financials; choose Asynchronous for read-heavy social profiles.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🗳️ Majority Quorum (N/2 + 1)</span>
              <p className="text-xs mt-1">Leader election require consensus agreement from over 50% of the cluster nodes to prevent partitioned updates.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🔄 Heartbeat Monitors</span>
              <p className="text-xs mt-1">Deploy strict periodic heartbeat signals to monitor master health. Trigger failover sweeps when nodes drop heartbeats.</p>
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
              <p className="text-xs mt-1">Designing active-passive database tiers, highly-available queues, or resilient coordination rings.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Single-point-of-failure downtimes, permanent data losses from disk crashes, and split-brain dual leaders conflicts.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
              <p className="text-xs mt-1">Continuous uptime SLAs, disaster recovery speeds, read throughput capacity, and state consensus stability.</p>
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
          <p className="text-sm">In primary-replica designs, client writes route to the leader node, which replicates changes to secondary followers synchronously or asynchronously:</p>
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
            <li><strong>Replication Topology Classifications</strong>: Structuring client writes sync:</li>
          </ul>
          <ContentTable headers={["Type Model", "Behavioral Mechanic", "Durability Benefit", "Latency Cost"]} rows={tableReplication} />
          
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li><strong>Election Consensus Algorithms</strong>: Coordinating master promotions:</li>
          </ul>
          <ContentTable headers={["Consensus Algorithm", "Liveness Heartbeat", "Safety Validation"]} rows={tableElectionAlgorithms} />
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
            <span className="text-sm font-bold text-accent">🌩️ Split-Brain Dual Master Calamity</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> During a network partition split, if the follower partition promotes a new leader while the old leader remains online on the other side, both nodes continue accepting writes, corrupting the states.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Enforce **Quorum Consensus**. Leaders must periodically confirm they can contact over N/2 nodes. If network splits leave a leader in a minority pool, it must step down to a follower state.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ The Failover Storm (Thundering Herd on Reboots)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> If a primary node experiences a brief network hiccup, and the failover timeouts are configured too low, the cluster triggers a high-cost leader election cycle. Just as the primary recovers, it is hit with demotion tasks, triggering secondary failures.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Adjust heartbeat failover limits with conservative filters, and introduce progressive recovery warmups before promoting nodes back.</p>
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
            <li><strong>Relational DB Failovers (PostgreSQL/MySQL)</strong>: High Availability setups utilize ZooKeeper or Consul to monitor database nodes, executing DNS updates to point traffic to the newly promoted replica.</li>
            <li><strong>Kafka partition Leadership (KRaft)</strong>: Uses integrated Raft quorum metadata to coordinate partition leader promotions inside broker clusters without ZooKeeper external dependencies.</li>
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Replication & Election When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing systems with extreme 99.999% high availability targets (SLA).</li>
              <li>You must scale relational database read volumes globally (using Asynchronous secondary replicas).</li>
              <li>You are architecting custom distributed state coordinators where single-active master states must be guaranteed.</li>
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
            <li><strong>Write-Ahead Logging (WAL) & Data Durability</strong>: Streaming WAL segments to secondary replicas.</li>
            <li><strong>CAP Theorem & Consistency Models</strong>: Trading write latencies against read staleness.</li>
            <li><strong>Gossip Membership Protocol</strong>: Discovering crashed node statuses decentralized.</li>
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
          <h3>Consensus Leader Election Mechanics (Raft Protocol)</h3>
          <p className="text-sm">In a Raft-based consensus cluster (e.g. etcd, Consul), leader election operates inside a strict logical state machine:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Nodes operate in one of three states: **Leader**, **Follower**, or **Candidate**.</li>
            <li>The Leader sends periodic **Heartbeats** (AppendEntries commands with zero data) to followers to maintain authority.</li>
            <li>If a Follower stops receiving heartbeats for a randomized **Election Timeout** (typically 150ms-300ms), it transitions to a **Candidate** state.</li>
            <li>The Candidate increments the logical **Term** counter, votes for itself, and sends `RequestVote` RPC calls to all other nodes.</li>
            <li>Other nodes grant their vote if the candidate's logical Term is higher and its logged transactions index is at least as up-to-date as theirs.</li>
            <li>If the Candidate receives votes from a majority quorum (N/2 + 1 nodes), it transitions to **Leader** and immediately begins broadcasting heartbeats.</li>
          </ol>
          <p className="text-sm">The randomized election timeout window is critical to prevent split votes where multiple candidates divide the quorum equally.</p>
        </div>
      )
    }
  ]
};
