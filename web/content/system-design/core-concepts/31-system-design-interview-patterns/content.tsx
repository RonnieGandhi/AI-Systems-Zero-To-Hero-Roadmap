import type { ConceptContent } from "@/content/content-types";
import { ContentTable } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "System Design Interview Patterns";
export const summary = "Seven reusable architectural patterns that appear across most HLD interviews — real-time delivery, async workers, contention control, read/write scaling, blob uploads, and multi-step workflows — plus a practical time budget for a 45-minute session.";

const tablePatterns = [
  {
    pattern: "Real-Time Updates",
    mechanic: "WebSocket, SSE, or long-poll with pub/sub fan-out to connected clients.",
    role: "Push live state (chat, bids, dashboards) without polling every resource.",
    examples: "#07 Chat, #50 Presence, #90 Bidding, #35 Live Likes",
  },
  {
    pattern: "Long-Running Tasks",
    mechanic: "Enqueue work to a durable queue; stateless workers process asynchronously.",
    role: "Keep API latency low for transcoding, email, reports, and batch jobs.",
    examples: "#28 Job Scheduler, #62 Image Pipeline, #93 Email Service",
  },
  {
    pattern: "Contention Control",
    mechanic: "Distributed locks, compare-and-swap (CAS), or single-writer queues.",
    role: "Prevent double-booking, overselling inventory, or duplicate payments.",
    examples: "#23 Ticketing, #68 Flash Sale, #29 Distributed Lock, #24 Payment",
  },
  {
    pattern: "Scaling Reads",
    mechanic: "Read replicas, layered cache, and CDN edge delivery.",
    role: "Absorb read-heavy traffic without overloading primary databases.",
    examples: "#01 URL Shortener, #06 News Feed, #09 Instagram, #17 CDN",
  },
  {
    pattern: "Scaling Writes",
    mechanic: "Sharding, write batching, and pre-aggregation counters.",
    role: "Spread write load and reduce hot-row pressure on a single node.",
    examples: "#04 Unique ID, #35 Live Likes, #42 Like Count, #38 Analytics",
  },
  {
    pattern: "Large Blob Handling",
    mechanic: "Presigned multipart upload directly to object storage.",
    role: "Offload multi-GB files from application servers and API gateways.",
    examples: "#87 S3, #25 Dropbox, #15 Video Streaming, #26 Pastebin",
  },
  {
    pattern: "Multi-Step Processes",
    mechanic: "Saga compensations or workflow orchestrators (Temporal-style).",
    role: "Coordinate checkout, booking, and onboarding across multiple services.",
    examples: "#22 E-Commerce, #24 Payment, #96 Hotel Booking, #103 Temporal",
  },
  {
    pattern: "Applied AI Systems",
    mechanic: "LLM gateway, RAG retrieval, vector DB, sandboxed agents, multi-agent graphs.",
    role: "Ship AI products with latency, cost, and safety constraints — not just model calls.",
    examples: "#108 Chat, #109 Cursor, #111 RAG, #113 Vector DB, #114 Cloud Agent, #115 Multi-Agent",
  },
  {
    pattern: "Platform & Infra",
    mechanic: "Git hosting, CI/CD runners, K8s control plane, secrets/KMS, search clusters.",
    role: "Design the tools engineers use to ship and operate software at scale.",
    examples: "#107 GitHub, #118 CI/CD, #119 Kubernetes, #116 Secrets, #117 Elasticsearch",
  },
];

const tableReadingPath = [
  { week: "Week 1", focus: "Core concepts #01, #04, #05, #12, #31, #32", href: "/system-design/core-concepts" },
  { week: "Weeks 2–4", focus: "Arch 25 — 25 highest-frequency problems", href: "/system-design/sheets/arch25" },
  { week: "Weeks 5–8", focus: "Arch 50 — senior depth + infra patterns", href: "/system-design/sheets/arch50" },
  { week: "Weeks 9–12", focus: "Arch 75 — AI (#108–#115) + platform (#117–#119)", href: "/system-design/sheets/arch75" },
];

const tableReadArticle = [
  { pass: "First pass (~20 min)", sections: "Interview Setup → Architecture Diagram → Capacity → Deep-Dive Probes → Walkthrough" },
  { pass: "Mock interview prep", sections: "Re-read probes aloud; draw HLD from memory; compare to article diagram" },
  { pass: "Staff depth", sections: "Design Evolution, Operational Reality, cross-links to core concepts" },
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
          <p className="text-sm mb-3">Meta-concept: system design interviews follow a repeatable structure. We clarify requirements, estimate scale, sketch high-level boxes, then deep-dive where the interviewer points.</p>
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
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Spend the first 5 minutes on scope and non-goals — not architecture. Drive the conversation: &quot;I&apos;ll start with requirements, then back-of-envelope, then HLD.&quot; Ask which deep-dive they prefer. Silence while drawing is fine; narrate your reasoning.</p>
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
          <p className="text-sm mb-2">Pattern recognition saves interview time — we map the prompt to a shape before picking technologies. Three lenses:</p>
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
          <p className="text-sm">Walk the composite diagram as interview narration. <strong>Step 1 — Sync API:</strong> client-facing REST/gRPC for interactive requests. <strong>Step 2 — Async workers:</strong> queue for long-running jobs. <strong>Step 3 — Read scale:</strong> cache + replicas + CDN on the hot path. <strong>Step 4 — Write scale:</strong> shard or pre-aggregate when math demands. <strong>Step 5 — Real-time:</strong> WebSocket/SSE + pub/sub if live updates required. Omit boxes the requirements do not need.</p>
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
          <p className="text-sm mb-2">Seven recurring patterns (plus AI and platform) — we map the problem statement before naming databases:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Seven recurring patterns</strong> — map the problem statement to one or two before choosing databases (plus Applied AI for modern stacks):</li>
          </ul>
          <ContentTable headers={["Pattern", "Core Mechanic", "Primary Role", "Example Problems"]} rows={tablePatterns} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Spend the first five minutes on scope and non-goals. Say "I'll start with requirements, then back-of-envelope, then HLD" — that pacing signal matters as much as the diagram.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Pattern reuse accelerates design but over-application loses credibility — we compare:</p>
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
          <p className="text-sm mb-2">WebSocket storms, lock contention, SSE mismatch, multipart orphans — we lead with these:</p>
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
            <span className="text-sm font-bold text-accent">📡 SSE vs WebSocket Mis-Match</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A one-way stock ticker uses bidirectional WebSockets, wasting connection memory and complicating load balancer sticky-session config when SSE would suffice.</p>
            <p className="text-xs"><strong>Mitigation:</strong> SSE for server→client only feeds; reserve WebSockets for chat and collaborative editing where the client must push frequently.</p>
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
      title: "8. How to Read Our Articles (~20 min)",
      icon: "📖",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Use our article reading passes to build pattern fluency before mock interviews:</p>
          <ContentTable headers={["Pass", "What to read"]} rows={tableReadArticle} />
          <p className="text-sm text-muted mt-2">
            Full curated path:{" "}
            <Link prefetch={false} href="/prep-plan" className="text-[var(--primary)] font-medium">
              Prep Plan
            </Link>{" "}
            hub. Overlapping problems (e.g. #06 vs #08) — read the essential article first; variants add product-specific constraints only.
          </p>
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Curated Learning Path",
      icon: "🗓️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Follow the curated learning path when preparing systematically — concepts before problems:</p>
          <ContentTable headers={["Phase", "Focus"]} rows={tableReadingPath.map(({ week, focus }) => ({ week, focus }))} />
          <ul className="text-sm space-y-1 mt-3">
            <li><Link prefetch={false} href="/system-design/core-concepts" className="text-[var(--primary)] font-medium">Core concepts</Link></li>
            <li><Link prefetch={false} href="/system-design/sheets/arch25" className="text-[var(--primary)] font-medium">Arch 25 sheet</Link></li>
            <li><Link prefetch={false} href="/system-design/sheets/arch50" className="text-[var(--primary)] font-medium">Arch 50 sheet</Link></li>
            <li><Link prefetch={false} href="/system-design/sheets/arch75" className="text-[var(--primary)] font-medium">Arch 75 sheet</Link></li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-10",
      title: "10. Common HLD Usage (Interview Timing)",
      icon: "💼",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">The timing table below is our default 45-minute pacing — adapt when the interviewer steers early:</p>
          <ContentTable
            headers={["Interview Phase", "Time Budget", "What to Cover"]}
            rows={tableTiming}
          />
          <p className="text-sm text-muted mt-2">Treat the table as a default — senior interviewers often allocate more time to deep dives if your HLD is crisp. Always leave ~2 minutes to summarize trade-offs and next evolution steps.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Decision Signals",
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
              <li><strong>Applied AI:</strong> &quot;Multi-agent research + codegen pipeline&quot; → state graph (#115), LLM gateway (#108), optional RAG (#111).</li>
            </ul>
          </div>
        </div>
      ),
    },
    {
      type: "section-12",
      title: "12. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>#03 Network Protocols</strong> — transport choice for sync vs push workloads.</li>
            <li><strong>#11 Distributed Transactions</strong> — saga pattern for multi-step flows.</li>
            <li><strong>#12 Caching Patterns</strong> — first lever for read scaling.</li>
            <li><strong>#16 CDN &amp; Edge Delivery</strong> — static and media read path.</li>
            <li><strong>#30 Microservices Patterns</strong> — strangler/outbox during modernization interviews.</li>
            <li><strong>#32 API Contract &amp; Integration Design</strong> — gateway boundary contracts.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "section-13",
      title: "13. Deep Dive (Optional)",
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
