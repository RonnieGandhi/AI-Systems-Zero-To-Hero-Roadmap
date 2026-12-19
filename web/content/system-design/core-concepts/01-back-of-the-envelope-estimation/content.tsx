import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, FormulaList } from "@/content/components";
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
    "cost": "**False Precision** (rounding errors compound, so state assumptions explicitly and sanity-check vs hardware anchors)"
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
          <p className="mb-3">Before you draw boxes on the whiteboard, spend two minutes on napkin math. Interviewers want to see that your cache, CDN, and shard decisions rest on real constraints rather than guesswork.</p>
          <div className="-col gap-3">
            <div>
              <p className="font-bold concept-subsection">What:</p>
              <p className="concept-subsection">Quick arithmetic you run on the whiteboard to approximate QPS, storage, memory, and bandwidth from a few assumptions (DAU, actions per user, payload size).</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Purpose:</p>
              <p className="concept-subsection">Ground your design choices for caches, CDNs, and shards in numbers that prove the architecture can handle the stated scale.</p>
            </div>
            <div>
              <p className="font-bold concept-subsection">Common uses:</p>
              <p className="concept-subsection">Sizing cache clusters, planning database capacity, and estimating whether origin bandwidth can serve traffic without a CDN.</p>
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
          <p className="mb-2">We keep three anchors in our back pocket. They cover most interview math without reaching for a calculator:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">⏱️ The 86,400 Anchor</p>
              <p className="concept-subsection">There are 86,400 seconds in a day. Divide daily volume by that to get average QPS, then multiply by 3 to 10x for peak load and state both numbers.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">🗄️ Storage Durability (3x)</p>
              <p className="concept-subsection">Raw data size is not your storage bill. Multiply by a 3x replication factor (or whatever RF your design uses) before comparing against disk limits.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">📈 Headroom Safety Buffer</p>
              <p className="concept-subsection">Add 30 to 50% headroom on top of peak estimates so a traffic spike does not immediately exhaust capacity.</p>
            </div>
          </div>
          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">State the assumptions, use approximate values, and stop when the order of magnitude is clear. Add precision only when it changes the design.</p>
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
          <p className="mb-2">When the interviewer drops a scale number such as 100M DAU or 1B messages per day, this is where we prove the design is not hand-waving. We frame the discussion around three lenses:</p>
          <div >
            <div >
              <p className="font-bold concept-subsection">Use when:</p>
              <p className="concept-subsection">When the interviewer asks how many DB instances or how large the Redis cluster should be.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Avoids:</p>
              <p className="concept-subsection">Designs that look plausible on a diagram but cannot survive real traffic, plus over-provisioned hardware and surprise scaling failures.</p>
            </div>
            <div >
              <p className="font-bold concept-subsection">Optimizes for:</p>
              <p className="concept-subsection">Decisions backed by numbers, balanced infrastructure spend, and clear justification when you add a cache, CDN, or shard.</p>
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
          <p>Work through the diagram from left to right, carrying each estimate into the next sizing decision.</p>
          <FlowList
            items={[
              { title: "Gather inputs.", children: "State DAU, actions per user per day, and average payload size." },
              { title: "Calculate average QPS.", children: "Divide daily volume by 86,400 and round aggressively." },
              { title: "Calculate peak QPS.", children: "Multiply by your peak factor of 3 to 10x and say both the average and the peak." },
              { title: "Size the app tier.", children: "Divide peak QPS by roughly 1,000 QPS per server." },
              { title: "Estimate storage and bandwidth.", children: "Multiply daily write volume by bytes per record (and by the replication factor) for storage, and multiply peak QPS by bytes per response for egress bandwidth, then convert Gbps to GB/s before comparing to disk or NIC limits." },
              { title: "Add headroom.", children: "Layer 30 to 50% buffer on top and call out the first component that breaks." },
            ]}
          />
          <AsciiDiagram diagram={diagram1} />

          <div className="concept-subsection">
            <p className="font-bold">Practical guidance</p>
            <p className="concept-subsection">Check the estimate against the proposed hardware. A 500 GB working set should not lead to an unjustified 50-node Redis cluster.</p>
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
          <p className="mb-2">These reference numbers are useful for quick estimates:</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>The Core Numerical Anchors</strong>: Round numbers to keep whiteboard math fast:</li>
          </ul>
          <ContentTable headers={["Metric", "Approximation Value", "System Design Use Case"]} rows={tableAnchors} />
          <ul className="list-disc pl-4 space-y-1 concept-subsection">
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
          <p className="mb-2">Napkin math buys credibility, but it has a cost. We name the trade-off openly so the interviewer knows we are not cargo-culting formulas:</p>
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
          <p className="mb-2">Common estimation mistakes include the following:</p>
          <div >
            <span className="font-bold text-accent">👾 Bit vs Byte Confusion</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> Network bandwidth is measured in bits per second (Gbps) while storage is in bytes (GB). Mixing the two gives an 8x error and under-provisions links.</p>
            <p ><strong>Mitigation:</strong> Convert egress to bytes (divide by 8) before comparing against storage I/O or server throughput limits.</p>
          </div>

          <div >
            <span className="font-bold text-accent">🛑 Designing for Average Load Only</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> Sizing for average QPS ignores peak hours. Product launches, morning feed checks, or game releases can run 3 to 10x above average and take the system down.</p>
            <p ><strong>Mitigation:</strong> Always compute peak QPS with a multiplier and size queues and autoscaling to absorb that burst.</p>
          </div>

          <div >
            <span className="font-bold text-accent">🧩 Sharding Before Doing the Math</span>
            <p className="concept-subsection mb-2"><strong>Problem:</strong> A large DAU number tempts candidates to propose dozens of shards immediately. A 10M-user app with 5 writes per user per day is only about 580 average write QPS, which a single PostgreSQL primary with read replicas often handles.</p>
            <p ><strong>Mitigation:</strong> Compute QPS and storage first. Shard only when a single node&apos;s write throughput, disk I/O, or RAM ceiling is provably exceeded, not because the user count sounds big.</p>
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
          <p className="mb-2">These are the design decisions where a two-minute calculation changes the architecture, not just the slide deck:</p>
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
          <p className="mb-2">Use estimation when the prompt sounds like one of these:</p>
          <div >
            <span className="font-bold text-accent-2 block mb-2">🎯 Think Estimation When:</span>
            <ul className="list-disc pl-4 space-y-1">
              <li>The evaluator starts the interview with a scale metric (e.g., &ldquo;Design YouTube at 100M active daily users&rdquo;).</li>
              <li>You must justify routing static media files away from primary databases to edge CDNs.</li>
              <li>You need to decide whether a database table can fit completely inside a single Redis cache node&apos;s RAM.</li>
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
          <p >Estimation touches almost every other building block, so whenever we add a cache, CDN, or shard we link the decision back to the numbers that justified it. The read QPS and working-set size you calculate feed directly into sizing the layers covered in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>. When storage cost dominates the estimate, the tier choices in <Link prefetch={false} href="/system-design/core-concepts/21-storage-types-block-file-object" className="content-internal-link">Storage Types: Block, File, and Object</Link> decide where that data physically lives. And once the math shows a single node cannot absorb the write throughput or hold the dataset, <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link> is how you split it horizontally.</p>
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
          <p >Assumptions: 300M DAU, each user loads timeline 30x/day, returning 20 tweets per query. Average tweet JSON size = 2 KB.</p>
          <FormulaList
            items={[
              { label: "Daily Reads", formula: String.raw`300\mathrm{M} \times 30 = 9\ \text{Billion Reads/day}` },
              { label: "Average Read QPS", formula: String.raw`9\mathrm{B} / 86{,}400 \approx 104{,}166\ \mathrm{QPS}` },
              { label: "Peak QPS (5x multiplier)", formula: String.raw`\approx 520{,}833\ \mathrm{QPS}` },
              { label: "Egress Bandwidth", formula: String.raw`520{,}833\ \mathrm{QPS} \times 20\ \text{tweets} \times 2\ \mathrm{KB} = 20.8\ \mathrm{GB/s}\ (\text{or } \approx 166\ \mathrm{Gbps})` },
            ]}
          />
          <p ><strong>Design conclusion:</strong> ~20 GB/s egress cannot be served from database nodes directly. You need a geographically distributed CDN edge and precomputed Redis timelines to shield internal services.</p>
        </div>
      )
    }
  ]
};
