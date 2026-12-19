import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Back-of-the-Envelope Estimation";
export const summary = "Interviewers do not expect exact numbers. They want quick math that ties user scale to QPS, storage, and bandwidth so your design choices rest on real constraints.";

const tableHardwareLimits = [
  {
    "metric": "RAM Random Access",
    "value": "~100 ns",
    "use": "In-memory cache lookups, where L1/L2 cache hits land around 1 to 10 ns"
  },
  {
    "metric": "SSD Sequential Read",
    "value": "~500 MB/s (SATA SSD)",
    "use": "Disk I/O budget for log replay, SSTable scans, cold storage reads. NVMe drives reach several GB/s"
  },
  {
    "metric": "Same-Datacenter RTT",
    "value": "~0.5 to 1 ms",
    "use": "Microservice hop budget, where 10 chained RPCs add roughly 5 to 10 ms of overhead"
  },
  {
    "metric": "Cross-Region RTT",
    "value": "~50 to 150 ms",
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
    "use": "Small-scale sanity check: 1M / 86,400 is about 12, so a single node handles this easily"
  },
  {
    "metric": "1 Billion Requests/Day",
    "value": "~11,574 QPS avg",
    "use": "Forces load balancing and horizontal scaling, with peak (5x) around 58K QPS"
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
  },
  {
    "benefit": "**Early Bottleneck Detection** (QPS and bandwidth math surfaces CDN, cache, or shard needs before you over-build)",
    "cost": "**False Precision** (rounding errors compound, so state assumptions explicitly and sanity-check against hardware anchors)"
  },
  {
    "benefit": "**Interview Signal** (numbers justify why you added Redis or rejected a single-server design)",
    "cost": "**Scope Creep** (deep-diving storage math on a 45-minute problem can crowd out API and consistency discussion)"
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
          <p className="text-sm mb-3">Before you draw boxes on the whiteboard, spend two minutes on napkin math. Interviewers want to see that your cache, CDN, and shard decisions rest on real constraints rather than guesswork.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Quick arithmetic you run on the whiteboard to approximate QPS, storage, memory, and bandwidth from a few assumptions (DAU, actions per user, payload size).</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Ground your design choices for caches, CDNs, and shards in numbers that prove the architecture can handle the stated scale.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Sizing cache clusters, planning database capacity, and estimating whether origin bandwidth can serve traffic without a CDN.</p>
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
          <p className="text-sm text-muted mb-2">We keep three anchors in our back pocket. They cover most interview math without reaching for a calculator:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⏱️ The 86,400 Anchor</p>
              <p className="text-xs mt-1">There are 86,400 seconds in a day. Divide daily volume by that to get average QPS, then multiply by 3 to 10x for peak load and state both numbers.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🗄️ Storage Durability (3x)</p>
              <p className="text-xs mt-1">Raw data size is not your storage bill. Multiply by a 3x replication factor (or whatever RF your design uses) before comparing against disk limits.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📈 Headroom Safety Buffer</p>
              <p className="text-xs mt-1">Add 30 to 50% headroom on top of peak estimates so a traffic spike does not immediately exhaust capacity.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Candidates often skip math entirely or spend ten minutes on precision. State your assumptions out loud, round aggressively, and move on once the order of magnitude is clear. The interviewer will redirect you if they want more detail.</p>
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
          <p className="text-sm mb-2">When the interviewer drops a scale number such as 100M DAU or 1B messages per day, this is where we prove the design is not hand-waving. We frame the discussion around three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">When the interviewer asks how many DB instances or how large the Redis cluster should be.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Designs that look plausible on a diagram but cannot survive real traffic, plus over-provisioned hardware and surprise scaling failures.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Decisions backed by numbers, balanced infrastructure spend, and clear justification when you add a cache, CDN, or shard.</p>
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
          <p className="text-sm">Walk the diagram left to right as interview steps you narrate out loud. <strong>Step 1 (gather inputs):</strong> state DAU, actions per user per day, and average payload size. <strong>Step 2 (average QPS):</strong> divide daily volume by 86,400 and round aggressively. <strong>Step 3 (peak QPS):</strong> multiply by your peak factor of 3 to 10x and say both the average and the peak. <strong>Step 4 (size the app tier):</strong> divide peak QPS by roughly 1,000 QPS per server. <strong>Step 5 (storage and bandwidth):</strong> multiply daily write volume by bytes per record (and by the replication factor) for storage, and multiply peak QPS by bytes per response for egress bandwidth, then convert Gbps to GB/s before comparing to disk or NIC limits. <strong>Step 6 (add headroom):</strong> layer 30 to 50% buffer on top and call out the first component that breaks.</p>
          <AsciiDiagram diagram={diagram1} />

          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">If your storage estimate is 500 GB but you propose 50 Redis nodes, pause and sanity-check. Interviewers respect candidates who catch their own order-of-magnitude errors and revise out loud.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">These anchor numbers are our whiteboard cheat sheet. We keep a few memorized so we never stall mid-interview:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>The Core Numerical Anchors</strong>: Round numbers to keep whiteboard math fast:</li>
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
          <p className="text-sm mb-2">Napkin math buys credibility, but it has a cost. We name the trade-off openly so the interviewer knows we are not cargo-culting formulas:</p>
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
          <p className="text-sm mb-2">Interviewers love failure-mode probes on estimation. We volunteer these before they have to dig:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">👾 Bit vs Byte Confusion</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Network bandwidth is measured in bits per second (Gbps) while storage is in bytes (GB). Mixing the two gives an 8x error and under-provisions links.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Convert egress to bytes (divide by 8) before comparing against storage I/O or server throughput limits.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🛑 Designing for Average Load Only</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Sizing for average QPS ignores peak hours. Product launches, morning feed checks, or game releases can run 3 to 10x above average and take the system down.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Always compute peak QPS with a multiplier and size queues and autoscaling to absorb that burst.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧩 Sharding Before Doing the Math</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A large DAU number tempts candidates to propose dozens of shards immediately. A 10M-user app with 5 writes per user per day is only about 580 average write QPS, which a single PostgreSQL primary with read replicas often handles.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Compute QPS and storage first. Shard only when a single node&apos;s write throughput, disk I/O, or RAM ceiling is provably exceeded, not because the user count sounds big.</p>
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
          <p className="text-sm mb-2">These are the whiteboard moments where a two-minute calculation changes the architecture, not just the slide deck:</p>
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
          <p className="text-sm mb-2">You will know it is time to pull out the envelope when the prompt sounds like one of these:</p>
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
          <p className="text-sm">Estimation touches almost every other building block, so whenever we add a cache, CDN, or shard we link the decision back to the numbers that justified it. The read QPS and working-set size you calculate feed directly into sizing the layers covered in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>. When storage cost dominates the estimate, the tier choices in <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types: Block, File, and Object</Link> decide where that data physically lives. And once the math shows a single node cannot absorb the write throughput or hold the dataset, <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link> is how you split it horizontally.</p>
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
          <p className="text-sm"><strong>Design conclusion:</strong> ~20 GB/s egress cannot be served from database nodes directly. You need a geographically distributed CDN edge and precomputed Redis timelines to shield internal services.</p>
        </div>
      )
    }
  ]
};
