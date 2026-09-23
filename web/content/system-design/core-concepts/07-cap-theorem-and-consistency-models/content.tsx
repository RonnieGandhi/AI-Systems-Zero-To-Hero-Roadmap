import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2 } from "./ascii";

export const title = "CAP Theorem & Consistency Models";
export const summary = "During a network partition you trade consistency for availability (or the reverse); PACELC extends that tradeoff to latency vs consistency in normal operation.";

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
          <p className="text-sm mb-3">CAP comes up the moment you draw more than one database box. During a network partition you must choose consistency or availability — and PACELC reminds us that even without a partition, latency and consistency still trade off.</p>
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
          <p className="text-sm text-muted mb-2">Partitions are inevitable — your design must state what happens to reads and writes when the network splits:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚡ PACELC Extension</p>
              <p className="text-xs mt-1">CAP only applies when there is a partition (P). Else (E), you must balance Latency (L) against Consistency (C).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🤝 Quorum overlap</p>
              <p className="text-xs mt-1">Tune consistency dynamically: if your read node pool overlaps your write pool (R + W &gt; N), you read the latest value.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🕰️ Vector Clock Timestamps</p>
              <p className="text-xs mt-1">In eventual AP networks, use logical vector clocks to trace dependencies and resolve concurrent write conflicts.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Don't recite "pick two of three" and stop. Interviewers want to hear which operations are CP vs AP in your design — a shopping cart can be AP while the payment ledger stays CP. Mention PACELC if they push on normal-operation latency.</p>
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
          <p className="text-sm mb-2">CAP is not a trivia question — it forces us to state what happens to reads and writes during a partition. We use three lenses:</p>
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
          <p className="text-sm">Walk quorum overlap as interview steps. <strong>Step 1 — Normal path:</strong> client writes to W nodes, reads from R nodes; when R + W &gt; N, reads see the latest write. <strong>Step 2 — Partition hits:</strong> network splits replicas into minority and majority camps. <strong>Step 3 — CP choice:</strong> minority-side writes fail; clients get errors but no stale commits. <strong>Step 4 — AP choice:</strong> both sides accept writes; reconciliation happens after heal. <strong>Step 5 — Name per operation:</strong> cart is AP, payment ledger is CP — mixed models in one system.</p>
          <AsciiDiagram diagram={diagram1} />

          <h3>CAP Under Network Partition</h3>
          <p className="text-sm">When the network splits, replicas cannot talk — the system must choose whether minority-side writes fail (CP) or continue with later reconciliation (AP):</p>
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
          <p className="text-sm mb-2">We place the design on the CAP and consistency spectrum — weakest level that satisfies the product invariant:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li>During a partition, CP systems reject minority writes; AP systems accept and reconcile later:</li>
          </ul>
          <ContentTable headers={["Option Profile", "Partition Behavior", "Primary Use Case"]} rows={tableCapOptions} />
          
          <ul className="list-disc pl-4 space-y-1 text-sm mt-3">
            <li>Consistency models sit on a spectrum from linearizable to eventual — name the weakest level that satisfies your invariant:</li>
          </ul>
          <ContentTable headers={["Consistency Model", "Behavioral Contract", "Performance Overhead"]} rows={tableConsistencyModels} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Do not recite "pick two of three" and stop. Say which operations are CP vs AP in your design — that single move separates memorization from engineering judgment.</p>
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
          <p className="text-sm mb-2">CAP misunderstandings are common interview traps — we dispel them and name real failure modes:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📚 Common CAP Misinterpretations</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Myth:</strong> &quot;Pick CP or AP once for the whole system.&quot; <strong>Reality:</strong> CAP applies per operation during a partition — a shopping cart can be AP while the payment ledger stays CP.</p>
            <p className="text-xs text-muted mb-2"><strong>Myth:</strong> &quot;NoSQL is always AP; SQL is always CP.&quot; <strong>Reality:</strong> PostgreSQL with synchronous replicas is CP; Cassandra with QUORUM reads can be tuned toward stronger consistency.</p>
            <p className="text-xs"><strong>Myth:</strong> &quot;CAP means you abandon consistency or availability forever.&quot; <strong>Reality:</strong> The tradeoff binds only while the partition persists — once the network heals, both can return.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🌩️ Split-Brain (Dual Leaders)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A partition can leave two halves each believing they are the leader, both accepting writes and diverging state.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Require quorum (majority) for leadership and writes so only the larger partition stays writable.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ Last-Write-Wins Clock Skew</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Resolving conflicts by wall-clock timestamp can drop newer writes when clocks drift between nodes.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use vector clocks or Lamport timestamps to preserve causal order instead of raw system time.</p>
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
          <p className="text-sm mb-2">Production systems mix CP and AP by domain — we cite these patterns to show nuance:</p>
          <p className="text-sm">Real designs mix consistency models by domain — coordination stores stay CP while user-facing writes may accept eventual convergence:</p>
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
          <p className="text-sm mb-2">Consistency choices tie to WAL durability, gossip membership, and hash-ring sharding:</p>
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
          <p className="text-sm">In interviews, default to eventual consistency unless the problem involves money, inventory counts, or booking finite resources (seats, tickets). Many systems mix models: product copy can lag; stock and payments cannot.</p>

          <h3>Sloppy Quorums vs Strict Quorums</h3>
          <p className="text-sm">To maximize availability, AP wide-column databases (Cassandra, DynamoDB) deploy **Sloppy Quorums** combined with **Hinted Handoffs**:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Under normal operations, writes map to strict replica nodes on the hash ring.</li>
            <li>If primary replica nodes are down during a partition, the write is accepted by a neighboring node on the ring.</li>
            <li>The neighboring node saves a **hint** (metadata block) in its local database storage.</li>
            <li>Once the network partition heals and the primary replica returns online, the neighbor hands off the updates asynchronously.</li>
          </ol>
          <p className="text-sm">This boosts system write availability under high partition degradation, at the cost of temporary read staleness.</p>

          <h3>PACELC: Beyond the Binary CAP Choice</h3>
          <p className="text-sm">CAP only describes behavior <strong>during a network partition</strong>. PACELC extends the lens to normal operation: if there is a <strong>P</strong>artition, choose <strong>A</strong> or <strong>C</strong>; <strong>E</strong>lse (no partition), choose <strong>L</strong>atency or <strong>C</strong>onsistency. DynamoDB and Cassandra bias toward low latency even when the network is healthy — reads may return slightly stale replicas to avoid cross-region round trips.</p>

          <h3>Consistency Levels on a Spectrum</h3>
          <p className="text-sm">Interviewers rarely want a single word answer. Place your design on this ladder and justify the trade-off:</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Strong / linearizable</strong>: Reads reflect the latest successful write globally. Needed for bank balances, inventory locks. Cost: higher latency, lower availability under partition.</li>
            <li><strong>Causal</strong>: If operation A happened before B, all readers see that order. Good for social comments and collaborative docs without paying for global linearizability on every read.</li>
            <li><strong>Read-your-writes</strong>: A user always sees their own updates immediately; other users may lag. Session stickiness or routing reads to the write leader achieves this cheaply.</li>
            <li><strong>Eventual</strong>: Replicas converge after writes stop; acceptable for like counts, view counters, and CDN cache propagation when product tolerates seconds of skew.</li>
          </ul>
          <p className="text-sm">Strong signal: name the <strong>weakest consistency level that still satisfies the product invariant</strong> — not the strongest level you know how to spell.</p>
        </div>
      )
    }
  ]
};
