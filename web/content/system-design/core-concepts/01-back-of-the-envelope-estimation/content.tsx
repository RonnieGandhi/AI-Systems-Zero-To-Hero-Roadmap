import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Back-of-the-Envelope Estimation";
export const summary = "Evaluators do not expect exact numbers; they want proof that you can connect dynamic system scale to physical hardware constraints quickly.";

const tableHardwareLimits = [
  {
    "metric": "RAM Random Access",
    "value": "~100 ns",
    "use": "In-memory cache lookups; L1/L2 cache hits are ~1–10 ns"
  },
  {
    "metric": "SSD Sequential Read",
    "value": "~500 MB/s",
    "use": "Disk I/O budget for log replay, SSTable scans, cold storage reads"
  },
  {
    "metric": "Same-Datacenter RTT",
    "value": "~0.5–1 ms",
    "use": "Microservice hop budget; 10 chained RPCs ≈ 5–10 ms overhead"
  },
  {
    "metric": "Cross-Region RTT",
    "value": "~50–150 ms",
    "use": "Justifies async replication, regional read replicas, and CDN edge caching"
  },
  {
    "metric": "Single App Server Throughput",
    "value": "~1,000 QPS (typical)",
    "use": "1M QPS ÷ 1K QPS/server ≈ 1,000 servers before caching and batching"
  },
  {
    "metric": "Seconds in a Day",
    "value": "86,400",
    "use": "Convert daily volume to average QPS (always state peak multiplier separately)"
  },
  {
    "metric": "1 Million Requests/Day",
    "value": "~12 QPS avg",
    "use": "Small-scale sanity check: 1M / 86,400 ≈ 12; a single node handles this easily"
  },
  {
    "metric": "1 Billion Requests/Day",
    "value": "~11,574 QPS avg",
    "use": "Forces load balancer + horizontal scaling; peak (5x) ≈ 58K QPS"
  }
];

const tableAnchors = [
  {
    "metric": "Seconds in a Day",
    "value": "86,400",
    "use": "Direct QPS conversions"
  },
  {
    "metric": "1 MB (Mega)",
    "value": "1 Million Bytes",
    "use": "Media asset payloads"
  },
  {
    "metric": "1 GB (Giga)",
    "value": "1 Billion Bytes",
    "use": "Bulk database storage volumes"
  },
  {
    "metric": "Standard Replication",
    "value": "3x (Default)",
    "use": "Storage overhead calculation"
  }
];

const tableUsage = [
  {
    "problem": "Twitter Timeline Egress",
    "usage": "Proving that a 20 GB/s egress bandwidth cannot come from one server, forcing CDN + edge planning"
  },
  {
    "problem": "YouTube Video Upload",
    "usage": "Calculating raw daily ingress bandwidth to justify a chunked, asynchronous transcoding queue"
  },
  {
    "problem": "Distributed Cache Sizing",
    "usage": "Determining RAM size required to cache the top 20% hot-read keys (Pareto Principle)"
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Quantitative Grounding** (proves your whiteboard architecture is feasible and sizing matches real physical limits)",
    "cost": "**Estimation Delays** (spending too long on simple arithmetic distracts from the core high-level design details)"
  }
];

export const content: ConceptContent = {
  slug: "01-back-of-the-envelope-estimation",
  title,
  summary,
  order: 1,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Systematic heuristic calculations to approximate system requirements (QPS, database size, memory volumes, network bandwidth).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Grounding high-level design choices (such as adding caches, CDNs, or shards) in concrete scale constraints.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Sizing cache storage fleets, database capacity planning, and network links sizing.</p>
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
              <p className="text-xs font-bold mt-1">⏱️ The 86,400 Anchor</p>
              <p className="text-xs mt-1">Burn 86,400 seconds/day into memory. 100M requests per day = ~1,157 average QPS. Always state your average and peak load (usually 3x-10x avg).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🗄️ Storage Durability (3x)</p>
              <p className="text-xs mt-1">Never estimate bare storage. Always multiply raw data volume by a 3x replication factor to account for durability replication overhead.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📈 Headroom Safety Buffer</p>
              <p className="text-xs mt-1">Always add a 30-50% headroom buffer to sizing estimates to safely withstand unexpected scaling spikes in production.</p>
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
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Evaluators ask: 'How many database instances do we need?' or 'How large should the Redis cluster be?'</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Whiteboard designs detached from physical reality, over-provisioning hardware budgets, and sudden scaling failures.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Engineering precision, balanced infrastructure budget allocations, and quantitative architecture justifications.</p>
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
          <p className="text-sm">Estimation flows from high-level user assumptions (DAU) down to microsecond QPS metrics and yearly durable storage requirements:</p>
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
            <li><strong>The Core Numerical Anchors</strong>: Approximate approximations to maintain high calculations velocity:</li>
          </ul>
          <ContentTable headers={["Metric", "Approximation Value", "System Design Use Case"]} rows={tableAnchors} />
          <ul className="list-disc pl-4 space-y-1 text-sm mt-4">
            <li><strong>Modern Hardware Limits (Interview Cheat Sheet)</strong>: Round numbers that anchor latency and capacity math on the whiteboard:</li>
          </ul>
          <ContentTable headers={["Metric", "Approximation Value", "System Design Use Case"]} rows={tableHardwareLimits} />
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
            <span className="text-sm font-bold text-accent">👾 Naive 8x Bit/Byte Confusion Pitfall</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Confusing network bandwidth bits (Gbps) with file storage bytes (GB) results in an instant 8x calculation error, causing massive network link under-provisioning.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Always convert network egress to bytes (divided by 8) to compare with storage I/O limits directly.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🛑 The Average-Load Delusion</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Designing systems solely to handle average QPS guarantees a total system crash during peak hours (e.g. game release or morning feeds check).</p>
            <p className="text-xs"><strong>Mitigation:</strong> Always calculate Peak QPS using a multiplier (3x to 10x avg QPS) and design your queues to absorb this jitter.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧩 Premature Sharding from Estimation Panic</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Candidates see a large DAU number and immediately propose 64 database shards before doing the math. A 10M-user social app with 5 writes/user/day is only ~580 avg write QPS — a single PostgreSQL primary with read replicas handles this comfortably.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Always compute QPS and storage first. Shard only when a single node&apos;s write throughput, disk I/O, or RAM ceiling is provably exceeded — not because the user count sounds big.</p>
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
          <ContentTable headers={["Whiteboard Problem", "Estimation Driving Decision"]} rows={tableUsage} />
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
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Estimation When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>The evaluator starts the interview with a scale metric (e.g., 'Design YouTube at 100M active daily users').</li>
              <li>You must justify routing static media files away from primary databases to edge CDNs.</li>
              <li>You need to decide whether a database table can fit completely inside a single Redis cache node's RAM.</li>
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
            <li><strong>Caching Patterns & Invalidation</strong>: Sizing cache layers dynamically.</li>
            <li><strong>Storage Types: Block, File, Object</strong>: Storage cost optimizations.</li>
            <li><strong>Sharding & Database Partitioning</strong>: Dynamic shard splits allocations.</li>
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
          <h3>Worked Example: Twitter Timeline Bandwidth (30s Speed Run)</h3>
          <p className="text-sm">Assumptions: 300M DAU, each user loads timeline 30x/day, returning 20 tweets per query. Average tweet JSON size = 2 KB.</p>
          <CodeBlock language="text" code={"Daily Reads = 300M * 30 = 9 Billion Reads/day\nAverage Read QPS = 9B / 86,400 = ~104,166 QPS\nPeak QPS (5x multiplier) = ~520,833 QPS\nEgress Bandwidth = 520,833 QPS * 20 tweets * 2 KB = 20.8 GB/s (or ~166 Gbps)"} />
          <p className="text-sm">**Design Conclusion**: A 20.8 GB/s network egress cannot possibly be served by standard primary database nodes directly. It forces the immediate introduction of a **geographically distributed CDN Edge** and precomputed Redis timelines to shield internal services.</p>
        </div>
      )
    }
  ]
};
