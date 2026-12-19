import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2 } from "./ascii";

export const title = "CAP Theorem & Consistency Models";
export const summary = "During a network partition you trade consistency for availability (or the reverse). PACELC extends that tradeoff to latency versus consistency in normal operation.";

const tableCapOptions = [
  {
    "option": "CP (Consistency + Partition)",
    "partition_behavior": "Reject writes / returns error to block stale updates.",
    "use": "Financial ledgers, key coordination registries (Consul, ZooKeeper)."
  },
  {
    "option": "AP (Availability + Partition)",
    "partition_behavior": "Accept write updates on active node, then sync later asynchronously.",
    "use": "Social timeline updates, chat histories, shopping carts (Dynamo-style stores such as Cassandra and Riak)."
  }
];

const tableConsistencyModels = [
  {
    "model": "Linearizable (Strong)",
    "behavior": "All reads return the absolute latest committed write globally.",
    "overhead": "High (every operation needs cross-node coordination such as a consensus round or a quorum round trip)"
  },
  {
    "model": "Eventual Consistency",
    "behavior": "Reads can return stale data temporarily, and replicas eventually sync.",
    "overhead": "Minimal (zero blocking, asynchronous updates)"
  },
  {
    "model": "Causal Consistency",
    "behavior": "Operations that are causally related are seen in correct order.",
    "overhead": "Moderate (requires tracking dependencies, for example with vector clocks or dependency metadata)"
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
          <p className="text-sm mb-3">CAP comes up the moment you draw more than one database box. During a network partition you must choose consistency or availability, and PACELC reminds us that even without a partition, latency and consistency still trade off.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">During a network partition in a distributed system, you can guarantee Consistency (CP) OR Availability (AP), but not both.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Guide your trade-offs around database scaling, distributed locking, and partition resilience during network splits.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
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
          <p className="text-sm text-muted mb-2">Partitions are inevitable, so your design must state what happens to reads and writes when the network splits:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚡ PACELC Extension</p>
              <p className="text-xs mt-1">CAP only applies when there is a partition (P). Else (E), you must balance Latency (L) against Consistency (C).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🤝 Quorum overlap</p>
              <p className="text-xs mt-1">Tune consistency dynamically: if your read set must overlap your write set (R + W &gt; N), a read sees the latest acknowledged write. This is not full linearizability, since concurrent operations, sloppy quorums and failed writes can still surface surprises.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🕰️ Vector Clock Timestamps</p>
              <p className="text-xs mt-1">In eventual AP networks, use logical vector clocks to trace dependencies and resolve concurrent write conflicts.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Don't recite "pick two of three" and stop. Interviewers want to hear which operations are CP versus AP in your design. A shopping cart can be AP while the payment ledger stays CP. Mention PACELC if they push on normal-operation latency.</p>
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
          <p className="text-sm mb-2">CAP is not a trivia question, because it forces us to state what happens to reads and writes during a partition. We use three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Whiteboarding stateful multi-datacenter clusters, distributed locks, or high-throughput shopping databases.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Double-spend bank records, microservices sync deadlocks, and stale data propagation in critical payment paths.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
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
          <p className="text-sm">Walk quorum overlap as interview steps. <strong>Step 1 (normal path):</strong> the client writes to W nodes and reads from R nodes, and when R + W &gt; N, reads see the latest write. <strong>Step 2 (partition hits):</strong> the network splits replicas into minority and majority camps. <strong>Step 3 (CP choice):</strong> minority-side writes fail, so clients get errors but no stale commits. <strong>Step 4 (AP choice):</strong> both sides accept writes, and reconciliation happens after the heal. <strong>Step 5 (name per operation):</strong> the cart is AP and the payment ledger is CP, which gives mixed models in one system.</p>
          <AsciiDiagram diagram={diagram1} />

          <h3>CAP Under Network Partition</h3>
          <p className="text-sm">When the network splits, replicas cannot talk, so the system must choose whether minority-side writes fail (CP) or continue with later reconciliation (AP):</p>
          <AsciiDiagram diagram={diagram2} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">We place the design on the CAP and consistency spectrum, choosing the weakest level that satisfies the product invariant:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li>During a partition, CP systems reject minority writes, while AP systems accept and reconcile later:</li>
          </ul>
          <ContentTable headers={["Option Profile", "Partition Behavior", "Primary Use Case"]} rows={tableCapOptions} />
          
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li>Consistency models sit on a spectrum from linearizable to eventual, so name the weakest level that satisfies your invariant:</li>
          </ul>
          <ContentTable headers={["Consistency Model", "Behavioral Contract", "Performance Overhead"]} rows={tableConsistencyModels} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Do not recite "pick two of three" and stop. Say which operations are CP versus AP in your design, because that single move separates memorization from engineering judgment.</p>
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
          <p className="text-sm mb-2">Strong consistency and high availability pull apart during partitions. We state both sides:</p>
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
          <p className="text-sm mb-2">CAP misunderstandings are common interview traps, so we dispel them and name real failure modes:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📚 Common CAP Misinterpretations</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Myth:</strong> &quot;Pick CP or AP once for the whole system.&quot; <strong>Reality:</strong> CAP applies per operation during a partition, so a shopping cart can be AP while the payment ledger stays CP.</p>
            <p className="text-xs text-muted mb-2"><strong>Myth:</strong> &quot;NoSQL is always AP and SQL is always CP.&quot; <strong>Reality:</strong> PostgreSQL with synchronous replicas is CP, while Cassandra with QUORUM reads can be tuned toward stronger consistency.</p>
            <p className="text-xs"><strong>Myth:</strong> &quot;CAP means you abandon consistency or availability forever.&quot; <strong>Reality:</strong> The tradeoff binds only while the partition persists, and once the network heals, both can return.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ Split-Brain (Dual Leaders)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A partition can leave two halves each believing they are the leader, both accepting writes and diverging state.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Require quorum (majority) for leadership and writes so only the larger partition stays writable.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ Last-Write-Wins Clock Skew</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Resolving conflicts by wall-clock timestamp can drop newer writes when clocks drift between nodes.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use vector clocks, which detect concurrent writes so they can be merged instead of silently dropped, rather than raw system time. Lamport timestamps give a consistent order but cannot tell concurrent writes apart.</p>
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
          <p className="text-sm mb-2">Production systems mix CP and AP by domain, and we cite these patterns to show nuance. Real designs keep coordination stores CP while user-facing writes may accept eventual convergence:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Distributed Locking (CP)</strong>: Systems like ZooKeeper or Raft consensus engines reject updates if quorum fails, protecting critical single-owner locks.</li>
            <li><strong>Dynamic Shopping Carts (AP)</strong>: The Amazon Dynamo paper describes a cart that accepts writes on either side of a partition to prioritize sales, tracks versions with vector clocks, and merges conflicting carts at read time (so a deleted item can occasionally reappear).</li>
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
          <p className="text-sm mb-2">Reach for CAP framing when multi-region sync or consensus backbones enter the design:</p>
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
          <p className="text-sm">Consistency choices tie to durability, membership, and sharding. Before a write can be acknowledged by a quorum, each node has to persist it locally, which is the job of <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL and Data Durability</Link>. Deciding which nodes are even alive to form that quorum during a partition depends on the membership view spread by the <Link prefetch={false} href="/system-design/core-concepts/28-gossip-protocol" className="content-internal-link">Gossip Protocol</Link>. And the ring that places keys across the masterless nodes of an AP wide-column database is built on <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <p className="text-sm">In interviews, default to eventual consistency unless the problem involves money, inventory counts, or booking finite resources like seats and tickets. Many systems mix models, because product copy can lag while stock and payments cannot.</p>

          <h3>Sloppy Quorums vs Strict Quorums</h3>
          <p className="text-sm">To maximize availability, Dynamo-style systems (the Dynamo paper, Riak) use <strong>sloppy quorums</strong> combined with <strong>hinted handoff</strong>. Cassandra also has hinted handoff, but its normal consistency levels still count only the real replicas, so only consistency level ANY accepts a write that is held purely as a hint:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Under normal operations, writes map to strict replica nodes on the hash ring.</li>
            <li>If primary replica nodes are down during a partition, the write is accepted by a neighboring node on the ring.</li>
            <li>The neighboring node saves a <strong>hint</strong> (metadata block) in its local database storage.</li>
            <li>Once the network partition heals and the primary replica returns online, the neighbor hands off the updates asynchronously.</li>
          </ol>
          <p className="text-sm">This boosts system write availability under high partition degradation, at the cost of temporary read staleness.</p>

          <h3>PACELC: Beyond the Binary CAP Choice</h3>
          <p className="text-sm">CAP only describes behavior <strong>during a network partition</strong>. PACELC extends the lens to normal operation: if there is a <strong>P</strong>artition, choose <strong>A</strong> or <strong>C</strong>, and <strong>E</strong>lse (no partition), choose <strong>L</strong>atency or <strong>C</strong>onsistency. Cassandra and the original Dynamo design lean toward low latency even when the network is healthy (classified PA/EL), so reads may return slightly stale replicas to avoid waiting on more replicas or cross-region round trips. Systems such as Spanner choose consistency in both branches (PC/EC) and pay latency for it.</p>

          <h3>Consistency Levels on a Spectrum</h3>
          <p className="text-sm">Interviewers rarely want a single word answer. Place your design on this ladder and justify the trade-off:</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Strong / linearizable</strong>: Reads reflect the latest successful write globally. Needed for bank balances, inventory locks. Cost: higher latency, lower availability under partition.</li>
            <li><strong>Causal</strong>: If operation A happened before B, all readers see that order. Good for social comments and collaborative docs without paying for global linearizability on every read.</li>
            <li><strong>Read-your-writes</strong>: A user always sees their own updates immediately, while other users may lag. Session stickiness or routing reads to the write leader achieves this cheaply.</li>
            <li><strong>Eventual</strong>: Replicas converge after writes stop, which is acceptable for like counts, view counters, and CDN cache propagation when product tolerates seconds of skew.</li>
          </ul>
          <p className="text-sm">Strong signal: name the <strong>weakest consistency level that still satisfies the product invariant</strong>, not the strongest level you know how to spell.</p>
        </div>
      )
    }
  ]
};
