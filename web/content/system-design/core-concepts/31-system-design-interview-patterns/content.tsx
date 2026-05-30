import type { ConceptContent } from "@/content/content-types";
import { ContentTable } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "System Design Interview Patterns";
export const summary = "Seven reusable architectural patterns that appear across most HLD interviews — real-time delivery, async workers, contention control, read/write scaling, blob uploads, and multi-step workflows — plus a practical time budget for a 45-minute session.";

const tablePatterns = [
  {
    pattern: "Real-Time Updates",
    mechanic: "WebSocket, SSE, or long-poll with pub/sub fan-out to connected clients.",
    role: "Push live state (chat, bids, dashboards) without polling every resource.",
  },
  {
    pattern: "Long-Running Tasks",
    mechanic: "Enqueue work to a durable queue; stateless workers process asynchronously.",
    role: "Keep API latency low for transcoding, email, reports, and batch jobs.",
  },
  {
    pattern: "Contention Control",
    mechanic: "Distributed locks, compare-and-swap (CAS), or single-writer queues.",
    role: "Prevent double-booking, overselling inventory, or duplicate payments.",
  },
  {
    pattern: "Scaling Reads",
    mechanic: "Read replicas, layered cache, and CDN edge delivery.",
    role: "Absorb read-heavy traffic without overloading primary databases.",
  },
  {
    pattern: "Scaling Writes",
    mechanic: "Sharding, write batching, and pre-aggregation counters.",
    role: "Spread write load and reduce hot-row pressure on a single node.",
  },
  {
    pattern: "Large Blob Handling",
    mechanic: "Presigned multipart upload directly to object storage.",
    role: "Offload multi-GB files from application servers and API gateways.",
  },
  {
    pattern: "Multi-Step Processes",
    mechanic: "Saga compensations or workflow orchestrators (Temporal-style).",
    role: "Coordinate checkout, booking, and onboarding across multiple services.",
  },
];

const tableTiming = [
  { phase: "Requirements & scope", duration: "~5 min", focus: "Functional vs non-functional, scale assumptions, in/out of scope" },
  { phase: "Entities & relationships", duration: "~2 min", focus: "Core nouns, ownership boundaries, read vs write paths" },
  { phase: "API surface", duration: "~5 min", focus: "Key endpoints, idempotency keys, pagination, error contracts" },
  { phase: "High-level design", duration: "~15 min", focus: "Boxes-and-arrows diagram, data flow, bottleneck callouts" },
  { phase: "Deep dives", duration: "~10 min", focus: "Interviewer-chosen topics: sharding, fan-out, failure modes" },
  { phase: "Buffer / trade-offs", duration: "~8 min", focus: "Explicit trade-offs, evolution path, monitoring hooks" },
];

const tableTradeoffs = [
  {
    benefit: "**Pattern reuse** — once you recognize the shape (feed, chat, checkout), you spend less time inventing from scratch",
    cost: "**Over-application** — forcing WebSockets or sharding when a simple REST + cache design suffices loses credibility",
  },
  {
    benefit: "**Structured pacing** — a time budget prevents drowning in API details before drawing architecture",
    cost: "**Rigid scripts** — interviewers may jump to deep dives early; adapt while keeping scope explicit",
  },
];

export const content: ConceptContent = {
  slug: "31-system-design-interview-patterns",
  title,
  summary,
  order: 31,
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
              <p className="text-sm mt-1">A catalog of recurring solution shapes and a delivery rhythm for 45-minute system design interviews.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Recognize which pattern applies, name it confidently, and allocate time so the interviewer sees requirements, architecture, and depth — not just one area.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Product systems (feeds, chat, commerce), infra-adjacent designs (queues, storage), and any problem where the same building blocks reappear with different nouns.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">Most interview problems reduce to one or two of these axes:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📡 Push vs Pull</p>
              <p className="text-xs mt-1">Does the client need live updates? If yes, plan fan-out and connection management. If no, cache + pagination on pull is enough.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚡ Sync vs Async</p>
              <p className="text-xs mt-1">Can the user wait? Short requests stay on the API path. Anything over ~200 ms of CPU or I/O belongs on a queue with status polling or webhooks.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">📈 Read vs Write Hot</p>
              <p className="text-xs mt-1">Identify the hot dimension first. Read-heavy → replicas and CDN. Write-heavy → shard keys, batch writes, or aggregate counters.</p>
            </div>
          </div>
        </div>
      ),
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
              <p className="text-xs mt-1">You have 45 minutes and must show structured thinking — not a laundry list of technologies.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Spending 20 minutes on APIs with no diagram, or jumping to Kafka before clarifying scale and consistency needs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Signal density — interviewers score pattern recognition, trade-off articulation, and communication under time pressure.</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">A typical interview design layers sync APIs, async workers, read scaling, and orchestration. Not every box appears in every problem — omit what the requirements do not need:</p>
          <AsciiDiagram diagram={diagram1} />
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Seven recurring patterns</strong> — map the problem statement to one or two before choosing databases:</li>
          </ul>
          <ContentTable headers={["Pattern", "Core Mechanic", "Primary Role"]} rows={tablePatterns} />
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔌 WebSocket Connection Storms</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A celebrity goes live and millions of clients open WebSocket connections to a single region. Connection memory and fan-out CPU saturate before application logic runs.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Regional connection gateways, connection limits per user, SSE for one-way feeds where bidirectional channels are unnecessary, and shard fan-out by topic or room ID.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔒 Lock Contention Under Flash Traffic</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A flash sale uses a global distributed lock on inventory rows. Lock wait queues grow; P99 latency spikes and checkout times out.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Pre-decrement counters in Redis with CAS, partition inventory by SKU shard, or serialize purchases per SKU via a single-partition queue instead of coarse global locks.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📦 Multipart Upload Orphans</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Clients start multipart uploads but never complete them. Incomplete parts accumulate storage cost and clutter lifecycle policies.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Short-lived presigned URLs, lifecycle rules to abort incomplete uploads after 24 hours, and server-side finalize webhooks that validate checksum before marking the object visible.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <ContentTable
            headers={["Interview Phase", "Time Budget", "What to Cover"]}
            rows={tableTiming}
          />
          <p className="text-sm text-muted mt-2">Treat the table as a default — senior interviewers often allocate more time to deep dives if your HLD is crisp. Always leave ~2 minutes to summarize trade-offs and next evolution steps.</p>
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Reach for these patterns when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>Real-time:</strong> &quot;Users see updates within seconds&quot; → WebSocket/SSE + pub/sub fan-out.</li>
              <li><strong>Async work:</strong> &quot;Video processing takes minutes&quot; → queue + workers + job status API.</li>
              <li><strong>Contention:</strong> &quot;Only one seat left&quot; or &quot;exactly once charge&quot; → CAS, idempotency keys, or saga.</li>
              <li><strong>Read scale:</strong> &quot;Millions of reads, few writes&quot; → cache-aside + read replicas + CDN.</li>
              <li><strong>Write scale:</strong> &quot;Billions of events per day&quot; → shard by user/time, batch inserts, counter aggregation.</li>
              <li><strong>Large files:</strong> &quot;Upload 5 GB video&quot; → presigned multipart to object storage.</li>
              <li><strong>Multi-step:</strong> &quot;Reserve, pay, ship — any step can fail&quot; → saga or workflow engine.</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Network Protocols (HTTP, gRPC, WebSocket, DNS)</strong> — choosing the right transport for sync vs push workloads.</li>
            <li><strong>Message Queues Fundamentals</strong> — backbone for async workers and decoupled fan-out.</li>
            <li><strong>Distributed Transactions: 2PC vs Saga</strong> — consistency model for multi-step checkout and booking flows.</li>
            <li><strong>Caching Patterns &amp; Invalidation</strong> — first lever for read scaling before adding replicas.</li>
            <li><strong>CDN &amp; Edge Delivery</strong> — static and media read path at global scale.</li>
            <li><strong>API Contract &amp; Integration Design</strong> — error contracts, webhooks, and async job APIs at the gateway boundary.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Pattern Composition: A Live Auction Example</h3>
          <p className="text-sm">Real interviews rarely isolate a single pattern. An ad auction or flash sale typically composes four at once:</p>
          <ol className="list-decimal pl-4 text-xs space-y-2">
            <li><strong>Real-time bids</strong> arrive over WebSocket; a regional gateway publishes to a partitioned Kafka topic keyed by auction ID.</li>
            <li><strong>Contention</strong> on the winning bid uses CAS in Redis — only increment if the new bid exceeds the current high by the minimum tick.</li>
            <li><strong>Read scaling</strong> serves auction catalog pages from CDN + edge cache; bid history reads come from read replicas lagging ~100 ms behind the leader.</li>
            <li><strong>Settlement</strong> after auction close triggers a saga: lock funds → record winner → notify loser wallets with compensating releases on failure.</li>
          </ol>
          <p className="text-sm">Walking through this composition in ~3 minutes demonstrates pattern fluency without drawing every box — a strong signal at senior level.</p>

          <h3>Geographic Proximity Routing</h3>
          <p className="text-sm">Location-aware products — ride matching, food delivery, nearby friends, edge CDN selection — share a pattern distinct from generic read scaling:</p>
          <ol className="list-decimal pl-4 text-xs space-y-2">
            <li><strong>Index by geography</strong>: Store entities in geohash, S2, or H3 cells so &quot;nearby drivers&quot; becomes a bounded cell lookup, not a full table scan.</li>
            <li><strong>Regional partitioning</strong>: Route users to the datacenter closest to their coordinates; cross-region queries only when the search radius spans boundaries.</li>
            <li><strong>Freshness vs accuracy</strong>: Driver GPS updates every 3–5 seconds via WebSocket; matchmaking reads a slightly stale position cache — strong consistency on exact lat/lng is unnecessary, but results must refresh within one tick.</li>
            <li><strong>Fallback hierarchy</strong>: Expand search radius or adjacent geohash cells when supply is thin — product logic layered on top of spatial indexing.</li>
          </ol>
          <p className="text-sm">Name this pattern when problems mention Uber, Yelp, Tinder radius, or &quot;find nearest X&quot; — it combines real-time updates, spatial data structures, and regional sharding without over-sharding on day one.</p>
        </div>
      )
    },
  ],
};
