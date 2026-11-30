import type { ReactNode } from "react";
import type { ConceptContent } from "@/content/content-types";
import { ContentTable } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "System Design Interview Patterns";
export const summary = "Seven reusable architectural patterns that appear across most HLD interviews, covering real-time delivery, async workers, contention control, read and write scaling, blob uploads, and multi-step workflows, plus a practical time budget for a 45-minute session.";

const prob = (slug: string, label: string) => (
  <Link key={slug} prefetch={false} href={`/system-design/problems/${slug}`} className="content-internal-link">{label}</Link>
);

const concept = (slug: string, label: string) => (
  <Link key={slug} prefetch={false} href={`/system-design/core-concepts/${slug}`} className="content-internal-link">{label}</Link>
);

const join = (nodes: ReactNode[]) => (
  <>{nodes.map((n, i) => (<span key={i}>{i > 0 ? ", " : ""}{n}</span>))}</>
);

const tablePatterns = [
  {
    pattern: "Real-Time Updates",
    mechanic: "WebSocket, SSE, or long-poll with pub/sub fan-out to connected clients.",
    role: "Push live state (chat, bids, dashboards) without polling every resource.",
    examples: join([prob("07-real-time-chat", "Real-Time Chat"), prob("50-user-presence-system", "User Presence"), prob("90-realtime-bidding-system", "Real-Time Bidding"), prob("35-live-likes-reactions", "Live Likes")]),
  },
  {
    pattern: "Long-Running Tasks",
    mechanic: "Enqueue work to a durable queue so stateless workers process asynchronously.",
    role: "Keep API latency low for transcoding, email, reports, and batch jobs.",
    examples: join([prob("28-distributed-job-scheduler", "Job Scheduler"), prob("62-image-processing-pipeline", "Image Pipeline"), prob("93-email-service-gmail", "Email Service")]),
  },
  {
    pattern: "Contention Control",
    mechanic: "Distributed locks, compare-and-swap (CAS), or single-writer queues.",
    role: "Prevent double-booking, overselling inventory, or duplicate payments.",
    examples: join([prob("23-ticketing-system", "Ticketing"), prob("68-flash-sale-system", "Flash Sale"), prob("29-distributed-lock-manager", "Distributed Lock"), prob("24-payment-gateway", "Payment")]),
  },
  {
    pattern: "Scaling Reads",
    mechanic: "Read replicas, layered cache, and CDN edge delivery.",
    role: "Absorb read-heavy traffic without overloading primary databases.",
    examples: join([prob("01-url-shortener", "URL Shortener"), prob("06-news-feed-system", "News Feed"), prob("09-instagram", "Instagram"), prob("17-cdn", "CDN")]),
  },
  {
    pattern: "Scaling Writes",
    mechanic: "Sharding, write batching, and pre-aggregation counters.",
    role: "Spread write load and reduce hot-row pressure on a single node.",
    examples: join([prob("04-unique-id-generator", "Unique ID"), prob("35-live-likes-reactions", "Live Likes"), prob("42-like-count-high-profile", "Like Count"), prob("38-user-analytics-pipeline", "Analytics")]),
  },
  {
    pattern: "Large Blob Handling",
    mechanic: "Presigned multipart upload directly to object storage.",
    role: "Offload multi-GB files from application servers and API gateways.",
    examples: join([prob("87-blob-storage-s3", "Blob Storage (S3)"), prob("25-dropbox-google-drive", "Dropbox"), prob("15-video-streaming-platform", "Video Streaming"), prob("26-pastebin", "Pastebin")]),
  },
  {
    pattern: "Multi-Step Processes",
    mechanic: "Saga compensations or workflow orchestrators (Temporal-style).",
    role: "Coordinate checkout, booking, and onboarding across multiple services.",
    examples: join([prob("22-ecommerce-platform", "E-Commerce"), prob("24-payment-gateway", "Payment"), prob("96-hotel-booking-system", "Hotel Booking"), prob("103-workflow-orchestration-temporal", "Temporal")]),
  },
  {
    pattern: "Applied AI Systems",
    mechanic: "LLM gateway, RAG retrieval, vector DB, sandboxed agents, multi-agent graphs.",
    role: "Ship AI products with latency, cost, and safety constraints, not just model calls.",
    examples: join([prob("108-llm-chat-application-chatgpt", "LLM Chat"), prob("109-ai-coding-assistant-cursor", "Cursor"), prob("111-document-qa-platform-rag", "RAG"), prob("113-vector-database-semantic-search", "Vector DB"), prob("114-autonomous-cloud-coding-agent", "Cloud Agent"), prob("115-multi-agent-orchestration-platform", "Multi-Agent")]),
  },
  {
    pattern: "Platform & Infra",
    mechanic: "Git hosting, CI/CD runners, K8s control plane, secrets/KMS, search clusters.",
    role: "Design the tools engineers use to ship and operate software at scale.",
    examples: join([prob("107-code-hosting-platform-github", "GitHub"), prob("118-cicd-platform-gitlab-github-actions", "CI/CD"), prob("119-kubernetes-control-plane", "Kubernetes"), prob("116-secrets-manager-kms", "Secrets"), prob("117-elasticsearch-search-cluster", "Elasticsearch")]),
  },
];

const tableReadingPath = [
  { week: "Week 1", focus: "Foundational core concepts: identifiers, consistent hashing, caching, and these interview patterns", href: "/system-design/core-concepts" },
  { week: "Weeks 2 to 4", focus: "Arch 25, the 25 highest-frequency problems", href: "/system-design/sheets/arch25" },
  { week: "Weeks 5 to 8", focus: "Arch 50, adding senior depth and infra patterns", href: "/system-design/sheets/arch50" },
  { week: "Weeks 9 to 12", focus: "Arch 75, adding the AI and platform problem sets", href: "/system-design/sheets/arch75" },
];

const tableReadArticle = [
  { pass: "First pass (~20 min)", sections: "Interview Setup, then Architecture Diagram, Capacity, Deep-Dive Probes, and the Walkthrough" },
  { pass: "Mock interview prep", sections: "Re-read the probes aloud, draw the HLD from memory, then compare it to the article diagram" },
  { pass: "Staff depth", sections: "Design Evolution, Operational Reality, and cross-links to core concepts" },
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
    benefit: "**Pattern reuse** (once you recognize the shape such as feed, chat, or checkout, you spend less time inventing from scratch)",
    cost: "**Over-application** (forcing WebSockets or sharding when a simple REST and cache design suffices loses credibility)",
  },
  {
    benefit: "**Structured pacing** (a time budget prevents drowning in API details before drawing architecture)",
    cost: "**Rigid scripts** (interviewers may jump to deep dives early, so adapt while keeping scope explicit)",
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
              <p className="text-sm mt-1">Recognize which pattern applies, name it confidently, and allocate time so the interviewer sees requirements, architecture, and depth rather than just one area.</p>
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
              <p className="text-xs mt-1">Identify the hot dimension first. Read-heavy workloads call for replicas and a CDN, while write-heavy workloads call for shard keys, batch writes, or aggregate counters.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Spend the first 5 minutes on scope and non-goals rather than architecture. Drive the conversation by saying &quot;I&apos;ll start with requirements, then back-of-envelope, then HLD.&quot; Ask which deep-dive they prefer. Silence while drawing is fine, so narrate your reasoning as you go.</p>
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
          <p className="text-sm mb-2">Pattern recognition saves interview time, since we map the prompt to a shape before picking technologies. Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">You have 45 minutes and must show structured thinking rather than a laundry list of technologies.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Spending 20 minutes on APIs with no diagram, or jumping to Kafka before clarifying scale and consistency needs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Signal density, because interviewers score pattern recognition, trade-off articulation, and communication under time pressure.</p>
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
          <p className="text-sm">Walk the composite diagram as interview narration. <strong>Step 1 (sync API):</strong> a client-facing REST or gRPC layer for interactive requests. <strong>Step 2 (async workers):</strong> a queue for long-running jobs. <strong>Step 3 (read scale):</strong> cache, replicas, and CDN on the hot path. <strong>Step 4 (write scale):</strong> shard or pre-aggregate when the math demands it. <strong>Step 5 (real-time):</strong> WebSocket or SSE with pub/sub if live updates are required. Omit the boxes the requirements do not need.</p>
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
          <p className="text-sm mb-2">Seven recurring patterns, plus Applied AI and Platform for modern stacks, let us map the problem statement to one or two shapes before choosing databases:</p>
          <ContentTable headers={["Pattern", "Core Mechanic", "Primary Role", "Example Problems"]} rows={tablePatterns} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Spend the first five minutes on scope and non-goals. Say "I'll start with requirements, then back-of-envelope, then HLD", because that pacing signal matters as much as the diagram.</p>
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
          <p className="text-sm mb-2">Pattern reuse accelerates design but over-application loses credibility, so we compare both:</p>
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
          <p className="text-sm mb-2">WebSocket storms, lock contention, SSE mismatch, and multipart orphans are the usual pitfalls, so we lead with them:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔌 WebSocket Connection Storms</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A celebrity goes live and millions of clients open WebSocket connections to a single region. Connection memory and fan-out CPU saturate before application logic runs.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Regional connection gateways, connection limits per user, SSE for one-way feeds where bidirectional channels are unnecessary, and shard fan-out by topic or room ID.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔒 Lock Contention Under Flash Traffic</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A flash sale uses a global distributed lock on inventory rows. Lock wait queues grow, so P99 latency spikes and checkout times out.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Pre-decrement counters in Redis with CAS, partition inventory by SKU shard, or serialize purchases per SKU via a single-partition queue instead of coarse global locks.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📡 SSE vs WebSocket Mis-Match</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A one-way stock ticker uses bidirectional WebSockets, wasting connection memory and complicating load balancer sticky-session config when SSE would suffice.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use SSE for server-to-client only feeds, and reserve WebSockets for chat and collaborative editing where the client must push frequently.</p>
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
            hub. When two problems overlap, such as {prob("06-news-feed-system", "News Feed")} and {prob("08-twitter-timeline", "Twitter Timeline")}, read the essential article first, since the variants add product-specific constraints only.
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
          <p className="text-sm mb-2">Follow the curated learning path when preparing systematically, taking concepts before problems:</p>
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
          <p className="text-sm mb-2">The timing table below is our default 45-minute pacing, which you should adapt when the interviewer steers early:</p>
          <ContentTable
            headers={["Interview Phase", "Time Budget", "What to Cover"]}
            rows={tableTiming}
          />
          <p className="text-sm text-muted mt-2">Treat the table as a default, since senior interviewers often allocate more time to deep dives if your HLD is crisp. Always leave ~2 minutes to summarize trade-offs and next evolution steps.</p>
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
              <li><strong>Real-time:</strong> When the prompt says &quot;users see updates within seconds,&quot; reach for WebSocket or SSE with pub/sub fan-out.</li>
              <li><strong>Async work:</strong> When &quot;video processing takes minutes,&quot; reach for a queue, workers, and a job status API.</li>
              <li><strong>Contention:</strong> When &quot;only one seat left&quot; or &quot;exactly once charge,&quot; reach for CAS, idempotency keys, or a saga.</li>
              <li><strong>Read scale:</strong> When &quot;millions of reads, few writes,&quot; reach for cache-aside, read replicas, and a CDN.</li>
              <li><strong>Write scale:</strong> When &quot;billions of events per day,&quot; reach for sharding by user or time, batch inserts, and counter aggregation.</li>
              <li><strong>Large files:</strong> When &quot;upload a 5 GB video,&quot; reach for presigned multipart uploads to object storage.</li>
              <li><strong>Multi-step:</strong> When &quot;reserve, pay, and ship, where any step can fail,&quot; reach for a saga or workflow engine.</li>
              <li><strong>Applied AI:</strong> When &quot;multi-agent research and codegen pipeline,&quot; reach for a state graph as in {prob("115-multi-agent-orchestration-platform", "Multi-Agent Orchestration")}, an LLM gateway as in {prob("108-llm-chat-application-chatgpt", "LLM Chat")}, and optional RAG as in {prob("111-document-qa-platform-rag", "Document Q&A (RAG)")}.</li>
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
          <p className="text-sm">These patterns lean on several core concepts. Transport choice for sync against push workloads is covered in {concept("03-network-protocols-http-grpc-websocket-dns", "Network Protocols")}, and the saga pattern for multi-step flows is detailed in {concept("11-distributed-transactions-2pc-vs-saga", "Distributed Transactions: 2PC vs Saga")}. The first lever for read scaling is {concept("12-caching-patterns-and-invalidation", "Caching Patterns and Invalidation")}, backed by the static and media read path in {concept("16-cdn-and-edge-delivery", "CDN and Edge Delivery")}. The strangler and outbox moves for modernization interviews live in {concept("30-microservices-patterns-strangler-saga-outbox", "Microservices Patterns")}, and the gateway boundary contracts come from {concept("32-api-contract-and-integration-design", "API Contract and Integration Design")}.</p>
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
            <li><strong>Real-time bids</strong> arrive over WebSocket, and a regional gateway publishes to a partitioned Kafka topic keyed by auction ID.</li>
            <li><strong>Contention</strong> on the winning bid uses CAS in Redis, which only increments if the new bid exceeds the current high by the minimum tick.</li>
            <li><strong>Read scaling</strong> serves auction catalog pages from the CDN and edge cache, while bid history reads come from read replicas lagging ~100 ms behind the leader.</li>
            <li><strong>Settlement</strong> after auction close triggers a saga that locks funds, records the winner, and notifies loser wallets, with compensating releases on failure.</li>
          </ol>
          <p className="text-sm">Walking through this composition in ~3 minutes demonstrates pattern fluency without drawing every box, which is a strong signal at senior level.</p>

          <h3>Geographic Proximity Routing</h3>
          <p className="text-sm">Location-aware products such as ride matching, food delivery, nearby friends, and edge CDN selection share a pattern distinct from generic read scaling:</p>
          <ol className="list-decimal pl-4 text-xs space-y-2">
            <li><strong>Index by geography</strong>: Store entities in geohash, S2, or H3 cells so &quot;nearby drivers&quot; becomes a bounded cell lookup rather than a full table scan.</li>
            <li><strong>Regional partitioning</strong>: Route users to the datacenter closest to their coordinates, and run cross-region queries only when the search radius spans boundaries.</li>
            <li><strong>Freshness against accuracy</strong>: Driver GPS updates every 3 to 5 seconds via WebSocket, and matchmaking reads a slightly stale position cache. Strong consistency on exact lat/lng is unnecessary, but results must refresh within one tick.</li>
            <li><strong>Fallback hierarchy</strong>: Expand the search radius or adjacent geohash cells when supply is thin, which is product logic layered on top of spatial indexing.</li>
          </ol>
          <p className="text-sm">Name this pattern when problems mention Uber, Yelp, Tinder radius, or &quot;find nearest X,&quot; since it combines real-time updates, spatial data structures, and regional sharding without over-sharding on day one.</p>
        </div>
      )
    },
  ],
};
