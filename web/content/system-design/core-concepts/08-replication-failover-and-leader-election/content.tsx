import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Replication, Failover, & Leader Election";
export const summary = "Replication adds read capacity and failover, but the choice between synchronous and asynchronous replication, plus how leader election works, determines how much data you might lose or how stale reads can get.";

const tableReplication = [
  {
    "type": "Synchronous",
    "behavior": "Primary blocks write acknowledgments until secondaries write to disk.",
    "pros": "Zero data loss window during primary crashes.",
    "cons": "Write latencies increase, and if a secondary node fails, all writes block."
  },
  {
    "type": "Asynchronous",
    "behavior": "Primary acknowledges write instantly, then syncs secondaries in the background.",
    "pros": "Ultra-low write latency and highly available.",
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
    "algo": "Paxos / Multi-Paxos",
    "heartbeat": "Proposers retry with higher ballot numbers on timeout.",
    "safety": "Quorum agreement on a single chosen value per slot."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Synchronous Data Safety** (guarantees secondaries store identical blocks before client return, ensuring zero lost updates)",
    "cost": "**Write Availability Risk** (if a secondary is slow or down, synchronous replication can block all writes)"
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
          <p className="text-sm mb-3">When you need the database to survive a node crash, replication and failover are the first tools you reach for. One leader accepts writes, replicas catch up behind it, and an election picks a new leader when heartbeats stop.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Replication clones database states to backup servers. Failover promotes a replica when the primary fails, coordinated by leader election protocols (Raft/Paxos).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Ensure high availability, survive hardware crashes, and scale read query throughput globally.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">We picture one leader accepting writes while replicas catch up, either synchronously or asynchronously, and failover promoting a replica when the leader disappears:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🚦 Replication Latency Bounds</p>
              <p className="text-xs mt-1">Balance consistency: pick Synchronous for financials, and choose Asynchronous for read-heavy social profiles.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🗳️ Majority Quorum (N/2 + 1)</p>
              <p className="text-xs mt-1">Leader election require consensus agreement from over 50% of the cluster nodes to prevent partitioned updates.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🔄 Heartbeat Monitors</p>
              <p className="text-xs mt-1">Deploy strict periodic heartbeat signals to monitor master health. Trigger failover sweeps when nodes drop heartbeats.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Candidates often say "read replicas" without naming synchronous versus asynchronous. State your RPO: synchronous replication means RPO is roughly 0 but higher write latency, while async is faster but readers may see stale data. If they ask about split-brain, mention quorum (N/2 + 1) and fencing.</p>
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
          <p className="text-sm mb-2">Replication is how we survive node death without losing the product. We frame the design around three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Designing active-passive database tiers, highly-available queues, or resilient coordination rings.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Single-point-of-failure downtimes, permanent data losses from disk crashes, and split-brain dual leaders conflicts.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Narrate the replication path as interview steps. <strong>Step 1 (write path):</strong> the client sends a mutation to the primary leader. <strong>Step 2 (replicate):</strong> the leader streams WAL entries to followers, where sync waits for the required replicas to acknowledge and async acknowledges immediately. <strong>Step 3 (read path):</strong> route analytics to replicas and state whether stale reads are acceptable. <strong>Step 4 (heartbeat loss):</strong> followers miss leader heartbeats and start an election. <strong>Step 5 (failover):</strong> a new leader is promoted, and a proxy or DNS cuts traffic over to the survivor.</p>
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
          <p className="text-sm mb-2">Synchronous versus asynchronous replication, and Raft versus Paxos, are the two tables we walk through on the whiteboard:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li>Sync replication blocks until replicas persist, while async acknowledges immediately, so your RPO and RTO follow from this choice:</li>
          </ul>
          <ContentTable headers={["Type Model", "Behavioral Mechanic", "Durability Benefit", "Latency Cost"]} rows={tableReplication} />

          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li>Production clusters use Raft or Paxos-family consensus for leader election. Both need a majority quorum to make progress:</li>
          </ul>
          <ContentTable headers={["Consensus Algorithm", "Liveness Heartbeat", "Safety Validation"]} rows={tableElectionAlgorithms} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">State your RPO out loud: synchronous replication means RPO is roughly 0 but higher write latency, while async is faster but readers may lag. If they ask about split-brain, mention quorum and fencing.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Read scaling and write durability trade off against each other, so we name both sides:</p>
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
          <p className="text-sm mb-2">Failover interviews pivot to RPO and RTO, split-brain, and flapping, so we bring these up first:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">⏱️ RPO &amp; RTO Framing</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>RPO (Recovery Point Objective):</strong> How much data you can lose in a failure. Synchronous replication gives an RPO of roughly 0, while async replication gives an RPO equal to whatever WAL had not yet reached a replica. That is usually small but unbounded when lag grows.</p>
            <p className="text-xs"><strong>RTO (Recovery Time Objective):</strong> How fast you must restore service. Leader election, DNS or proxy cutover, and replica catch-up together set the floor, so state why your replication mode matches the product SLA.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📉 Replica Lag &amp; Stale Reads</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Async replicas trail the primary by replication lag. Routing reads to lagging secondaries returns stale balances, inventory counts, or session state.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Monitor replication lag (for example <code>Seconds_Behind_Source</code> in MySQL 8.0.22 and later, or <code>pg_stat_replication</code> lag columns in PostgreSQL), route critical reads to the primary or a caught-up replica, or use read-your-writes routing after mutations.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ Split-Brain (Dual Masters)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> After a partition, the minority side may promote a new leader while the old leader still accepts writes, and both paths corrupt shared state.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Leaders must hold quorum (a majority, floor(N/2) + 1). Raft-style systems can enable a check-quorum rule so a leader that cannot reach a majority steps down, and fencing tokens stop a stale leader from corrupting shared state.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ Flapping Failover</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Aggressive heartbeat timeouts trigger elections on brief network blips, demoting a recovering primary and causing unnecessary churn.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use conservative failover thresholds, jittered election timeouts, and warmup before returning a node to the write path.</p>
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
          <p className="text-sm mb-2">These production patterns show replication and election in the wild:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Relational DB Failovers (PostgreSQL/MySQL)</strong>: High Availability setups utilize ZooKeeper or Consul to monitor database nodes, executing DNS updates to point traffic to the newly promoted replica.</li>
            <li><strong>Kafka partition Leadership (KRaft)</strong>: Uses integrated Raft quorum metadata to coordinate partition leader promotions inside broker clusters without an external ZooKeeper dependency. Replica sets for the data itself are still managed through Kafka's in-sync replica (ISR) mechanism, and the Raft quorum only holds cluster metadata.</li>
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
          <p className="text-sm mb-2">Think replication when HA SLAs or read scaling force multiple database nodes:</p>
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
          <p className="text-sm">Replication connects to durability, consistency trade-offs, and failure detection. The segments that a leader streams to its secondaries are exactly the records described in <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL and Data Durability</Link>. The decision of whether a read may lag or must be fresh is the write-latency-versus-read-staleness trade covered by <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link>. And the decentralized way a cluster notices that a node has crashed, which triggers the election in the first place, is the job of the <Link prefetch={false} href="/system-design/core-concepts/28-gossip-protocol" className="content-internal-link">Gossip Protocol</Link>.</p>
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
            <li>Nodes operate in one of three states: <strong>Leader</strong>, <strong>Follower</strong>, or <strong>Candidate</strong>.</li>
            <li>The Leader sends periodic <strong>heartbeats</strong> (empty <code>AppendEntries</code> RPCs) to followers to maintain authority.</li>
            <li>If a Follower stops receiving heartbeats for a randomized <strong>election timeout</strong> (the Raft paper suggests 150 to 300 ms, while etcd defaults to 1000 ms), it becomes a <strong>Candidate</strong>.</li>
            <li>The Candidate increments its <strong>term</strong> counter, votes for itself, and sends <code>RequestVote</code> RPCs to all other nodes.</li>
            <li>A node grants its vote if the candidate's term is at least its own, it has not already voted in that term, and the candidate's log is at least as up-to-date as its own.</li>
            <li>If the Candidate receives votes from a majority quorum (floor(N/2) + 1 nodes), it becomes <strong>Leader</strong> and immediately begins broadcasting heartbeats.</li>
          </ol>
          <p className="text-sm">The randomized election timeout window is critical to prevent split votes where multiple candidates divide the quorum equally.</p>
        </div>
      )
    }
  ]
};
