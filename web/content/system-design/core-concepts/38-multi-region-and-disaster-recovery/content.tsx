import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2, diagram3 } from "./ascii";

export const title = "Multi-Region Architecture and Disaster Recovery";
export const summary = "Multi-region design starts from two numbers, RPO (how much data you can lose) and RTO (how long you can be down), and picks one of four recovery tiers from backup and restore up to active-active. The hard parts are replication lag, split brain, traffic failover, data residency, and proving that failover really works.";

const tableTiers = [
  { tier: "Backup and restore", secondRegion: "Only copies of the data (backups and snapshots) plus infrastructure as code to rebuild everything on demand", rpo: "Hours (the backup interval)", rto: "Hours", cost: "$" },
  { tier: "Pilot light", secondRegion: "The data store is replicated and running, while app servers are off or at minimum size and scale up on failover", rpo: "Minutes (replication lag)", rto: "About 30 min", cost: "$$" },
  { tier: "Warm standby", secondRegion: "A fully functional but scaled-down copy of the stack runs all the time and can serve traffic at reduced capacity at once, so it only has to scale up", rpo: "Seconds (replication lag)", rto: "About 15 min or less", cost: "$$$" },
  { tier: "Multi-site active-active", secondRegion: "Every region serves live traffic and accepts writes", rpo: "Near 0", rto: "Near 0", cost: "$$$$" },
];

const tableReplication = [
  { mode: "Asynchronous", rpo: "Equal to replication lag at the moment of failure, from seconds to minutes", writeCost: "Local commit only, so no added latency", remoteDown: "Writes continue and lag grows, so the RPO silently gets worse" },
  { mode: "Synchronous to one remote region", rpo: "About 0", writeCost: "One inter-region round trip on every write (about 70 ms between the US East coast and Western Europe)", remoteDown: "Writes block, or you degrade to async and the RPO promise is broken" },
  { mode: "Quorum across three regions", rpo: "About 0 while a majority is alive", writeCost: "Commit waits for the faster of the two other regions", remoteDown: "Losing any one region still leaves 2 of 3, so writes continue (after a short leader election if the leader's region was the one lost)" },
];

const tableRouting = [
  { mechanism: "GeoDNS or latency-based DNS", how: "Health checks mark a region unhealthy and the DNS answer stops including it", delay: "The record TTL plus resolvers and clients that cache beyond it, so treat TTL as a lower bound", watch: "A low TTL raises query volume, and the DNS provider must not live in the failing region" },
  { mechanism: "Anycast", how: "Every site advertises the same IP over BGP, and a sick site withdraws its route", delay: "BGP convergence, often tens of seconds and sometimes minutes (the CDN problem budgets 30 to 60 seconds)", watch: "Route changes can reset in-flight TCP connections, and routing follows network distance, not capacity" },
  { mechanism: "Global load balancer or client-side failover", how: "A layer 7 proxy or the client SDK retries the next region on error", delay: "Seconds, because there is no DNS cache in the path", watch: "It is one more tier to keep alive, and blind retries can overload the surviving region" },
];

const tableTradeoffs = [
  { benefit: "**Survives a regional outage** (a whole region, its control plane, or a bad config push no longer takes the product down)", cost: "**Money** (a second region's capacity plus replication bandwidth, which can roughly double the bill for every tier you cover)" },
  { benefit: "**Lower latency for global users** (reads and, with active-active, writes are served from a nearby region)", cost: "**Operational complexity** (more deploy targets, config drift, cross-region debugging, and on-call that must understand failover)" },
  { benefit: "**Residency and blast radius control** (regions and cells keep data local and keep failures small)", cost: "**A consistency tax** (sync replication is slow, async can lose data, and active-active needs conflict rules)" },
];

const tableConflicts = [
  { strategy: "Per-key home region", how: "Each user, tenant, or hotel has one home region that takes every write for that key, and other regions hold read replicas", cost: "Remote users pay a cross-region hop to write, and losing a home region needs fenced failover for its keys", fits: "Hotel inventory per geography, ledgers, per-tenant SaaS data" },
  { strategy: "Last-write-wins", how: "The version with the highest timestamp wins when replicas merge", cost: "Concurrent writes are silently dropped, and clock skew can pick the wrong winner (hybrid logical clocks reduce this but do not remove it)", fits: "Caches, presence, profile fields where overwrite is acceptable" },
  { strategy: "Version vectors", how: "Each replica counts its own updates, so the system can tell newer from concurrent and keeps both as siblings", cost: "The app or user must merge siblings, and metadata grows with the number of writers", fits: "Shopping carts, collaborative documents, Dynamo-style stores" },
  { strategy: "CRDTs", how: "Data types whose merge is commutative, associative, and idempotent in the state-based form (counters, sets, registers), so replicas converge without coordination", cost: "Limited data types, tombstones that keep growing, and no way to enforce an invariant such as balance never below zero without coordination", fits: "Like counts, presence sets, collaborative text" },
];

const tableUsage = [
  { system: <Link prefetch={false} href="/system-design/problems/97-backup-disaster-recovery" className="content-internal-link">Backup and Disaster Recovery</Link>, pattern: "RPO and RTO per service tier, async cross-region replication, fenced promotion, quarterly drills", rationale: "Payments take RPO 0 through synchronous replication while analytics take RPO 1 hour from hourly backups, because cost scales with the tier." },
  { system: <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link>, pattern: "Active-passive with one write region", rationale: "Payment state must never split across regions because a dual write could charge twice at the PSP, so the secondary region serves read-only dashboards." },
  { system: <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming Platform</Link>, pattern: "Active-active playback, single-primary metadata, async cross-region replication of uploads", rationale: "Playback is geo-routed to nearby edges, while the far fewer metadata writes go to one primary so no conflict rules are needed." },
  { system: <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link>, pattern: "A leaderless cluster per region with LOCAL_QUORUM and async cross-region replication", rationale: "Reads and writes stay local, last-write-wins or vector clocks resolve cross-region conflicts, and global consensus is kept for critical metadata only." },
  { system: <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link>, pattern: "One authoritative region per bucket and async cross-region replication", rationale: "Strong read-after-write holds inside the authoritative namespace, and replication to another region is disaster recovery, not instant consistency." },
  { system: <Link prefetch={false} href="/system-design/problems/96-hotel-booking-system" className="content-internal-link">Hotel Booking System</Link>, pattern: "Inventory authoritative in each hotel's home region", rationale: "A guest in another region sends the booking to the hotel's region at the cost of one cross-region round trip, instead of replicating contended writes." },
  { system: <Link prefetch={false} href="/system-design/problems/25-dropbox-google-drive" className="content-internal-link">Dropbox / Google Drive</Link>, pattern: "One primary region plus a standby replica region, and active-active only when latency, availability, or residency demand it", rationale: "Active-active adds conflict reconciliation, so the design defers it until EU residency or global latency justifies the cost." },
  { system: <Link prefetch={false} href="/system-design/problems/17-cdn" className="content-internal-link">CDN</Link>, pattern: "Anycast plus GeoDNS, with regional shield tiers in front of the origin", rationale: "A failed PoP withdraws its route and traffic reroutes to the next closest healthy PoP, so the edge is naturally active-active." },
  { system: <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link>, pattern: "One primary for postings, read replicas per region, async replication for analytics only", rationale: "A ledger cannot tolerate lost or divergent postings, so it takes a single ordered writer and synchronous durability instead of multi-writer conflict rules." },
];

const tableDecision = [
  { rpo: "Hours", rto: "Hours", pattern: "Backup and restore, with cross-region copies and a restore you have actually timed", example: "Internal analytics, dev tooling" },
  { rpo: "Minutes", rto: "Tens of minutes", pattern: "Pilot light: replicated data store running, compute off or minimal", example: "Back-office tools, batch pipelines" },
  { rpo: "Seconds", rto: "15 minutes or less", pattern: "Warm standby with async replication and automated, fenced promotion", example: "Most customer-facing tiers such as orders or file metadata" },
  { rpo: "About 0", rto: "Minutes", pattern: "Single writer with synchronous or three-region quorum replication, a witness, and automated fenced failover", example: "Payment state, ledger postings" },
  { rpo: "Seconds to minutes (reads are rebuildable)", rto: "Near 0", pattern: "Active-active serving of reads and delivery with a single write region", example: "CDN, video playback, search" },
  { rpo: "About 0", rto: "Near 0, and data is partitionable by key", pattern: "Active-active with a per-key home region or a quorum store", example: "Per-geography inventory, global key-value data" },
];

export const content: ConceptContent = {
  slug: "38-multi-region-and-disaster-recovery",
  title,
  summary,
  order: 38,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">A single region is a single point of failure for the whole product, so the real question is how far beyond it to go. Multi-region architecture places compute and data in several geographic regions, and disaster recovery (DR) is the plan and machinery that restores service when a region, or the data inside it, is lost. We start from two numbers, then buy only as much redundancy as they require.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A set of design choices covering how data reaches a second region (backup, async or sync replication), how traffic moves when a region fails, and how the team proves the whole path works before a real disaster.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Keep data loss within the RPO and downtime within the RTO when a region fails, while also giving distant users a nearby region and keeping regulated data where the law requires.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Payments and ledgers, global SaaS and file storage, content delivery, any system with a regional availability SLA, and any product with data residency obligations.</p>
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
          <p className="text-sm text-muted mb-2">Keep three questions apart, because candidates blur them. <strong>How much data can we lose</strong> is the RPO, <strong>how long can we be down</strong> is the RTO, and <strong>how much does one failure take with it</strong> is the blast radius. They are independent, so synchronous replication can give an RPO of 0 while a manual rebuild still gives an RTO of hours.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🗄️ RPO (data loss)</p>
              <p className="text-xs mt-1">Recovery point objective, the maximum data loss measured as time. It is set by how data reaches the second region, so it is a data path decision made through backup cadence, replication mode, and lag.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⏱️ RTO (downtime)</p>
              <p className="text-xs mt-1">Recovery time objective, the maximum downtime. It is set by how much is already running and how automated the cutover is, so it is a compute and traffic decision made through standby capacity, health checks, TTLs, and runbooks.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">💥 Blast radius</p>
              <p className="text-xs mt-1">The share of customers one failure or bad deploy can hurt. Regional isolation and cells shrink it, and a small blast radius often helps more than a faster failover.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask for RPO and RTO per tier before drawing any region, then pick the cheapest of the four DR tiers that meets both. Say out loud which data you refuse to make active-active, which is usually money and inventory, and why.</p>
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
          <p className="text-sm mb-2">Every HLD prompt with an availability target, a global user base, or regulated data eventually asks &quot;what if the whole region goes away?&quot; Three lenses:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">A regional outage, bad config push, or corrupted data would breach the SLA, users are spread across continents, or the law keeps certain data inside a jurisdiction.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Whole-product outages from one region, unrecoverable data loss, a failover path nobody has ever run, and legal exposure from data crossing borders.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Bounded RPO and RTO per tier, latency to the nearest region, and the smallest blast radius per dollar of redundancy.</p>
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
          <p className="text-sm">Walk a regional failure as interview steps. <strong>Step 1 (route):</strong> users resolve one global name to the nearest healthy region through GeoDNS or anycast, with health probes from several vantage points. <strong>Step 2 (write):</strong> the write commits in the key&apos;s home region or the single primary region, or on a majority of three regions when the RPO must be 0. <strong>Step 3 (replicate):</strong> the change streams to the other region, and the lag is your RPO exposure. <strong>Step 4 (detect and decide):</strong> repeated probe failures open a decision gate that is automated for tight RTOs and human approved for loose ones. <strong>Step 5 (fence, then promote):</strong> a majority including the witness agrees, the old primary is fenced, and the replica is promoted with a higher epoch. <strong>Step 6 (shift traffic):</strong> DNS weights flip and clients drain over the TTL. <strong>Step 7 (verify):</strong> smoke tests run, and failback happens later as a planned event.</p>
          <AsciiDiagram diagram={diagram1} />
          <h3>Failover timeline</h3>
          <p className="text-sm">The timeline below is the RTO budget. Thirty seconds of detection, about 20 seconds to vote, fence, promote, and flip DNS, and a 60 second TTL add up to about 110 seconds, as a best case for a fully automated warm standby whose capacity can already take the first wave of traffic. Scaling the standby to full size is a separate step that can take minutes, so it overlaps with the DNS drain and is not counted in the 110 seconds. A human who must be paged, decide, and approve adds minutes to tens of minutes, and a pilot light adds more because compute must be created first. That is why the tier table below quotes a longer RTO of about 15 minutes for warm standby. The shape matches the automated runbook in the <Link prefetch={false} href="/system-design/problems/97-backup-disaster-recovery" className="content-internal-link">Backup and Disaster Recovery</Link> problem, which budgets about 3 minutes end to end with its own timings and smoke tests.</p>
          <AsciiDiagram diagram={diagram2} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Narrate the order as detect, agree, fence, promote, route, verify. Interviewers listen for fence before promote, because promoting without fencing is exactly how split brain starts.</p>
          </div>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Each choice below moves the RPO, the RTO, or the cost, so we compare them in a fixed order: the RPO arithmetic, the four DR tiers, replication across regions, and traffic routing.</p>
          <h3>RPO is set by replication lag</h3>
          <p className="text-sm">Under async replication the RPO is not a constant. It equals the replication lag at the instant the region dies, which is a measured quantity that spikes during bursts, link trouble, and large batch jobs. Quote the RPO as a lag target you monitor, not as a property of the architecture.</p>
          <CodeBlock language="text" code={`Worked example: async replica in another region
  Write rate: 5,000 writes per second, about 1 KB each
  Normal replication lag (p99): 2 s
    Writes at risk = 5,000 x 2 = 10,000 writes (about 10 MB)
  Link degrades and lag climbs to 30 s
    Writes at risk = 5,000 x 30 = 150,000 writes (about 150 MB)

Business RPO = 1 s
  Normal lag (2 s) already breaks it, so something must change:
  1. Make the critical writes synchronous, paying one round trip each
     (about 70 ms, so a checkout with 3 sequential sync writes adds 3 x 70 = 210 ms)
  2. Commit by quorum across three regions (also about 70 ms per write)
  3. Renegotiate: keep RPO 1 s for payments, and accept RPO 1 min for the rest
  Alert when lag crosses half the RPO, so you react before the promise breaks`} />
          <h3>The four DR tiers</h3>
          <p className="text-sm">The four tier names are the ones AWS uses in its disaster recovery whitepaper and are common in interviews. The RPO and RTO figures are illustrative planning anchors that match the tier table in the Backup and DR problem, not guarantees, because real values depend on the stack and on how much of the failover is automated. Your drills, not this table, produce the real numbers, and you can mix tiers inside one product.</p>
          <ContentTable headers={["Tier", "What runs in the second region", "Typical RPO", "Typical RTO", "Relative cost"]} rows={tableTiers} />
          <h3>Replication across regions</h3>
          <p className="text-sm">The replication mode decides the RPO and what a remote outage does to your writes. For the mechanics of leaders and followers, see <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, &amp; Leader Election</Link>.</p>
          <ContentTable headers={["Mode", "RPO", "Write cost", "If the remote region is down"]} rows={tableReplication} />
          <p className="text-sm mt-3"><strong>Quorum placement</strong> is where candidates slip. With three regions and one replica each the majority is 2, so any single region can fail and writes continue with RPO 0. With only two regions neither side can tell a dead peer from a partition, so add a small third site as a witness. The rule is that no single region may hold half or more of the votes, so losing any one region still leaves a majority. Five replicas placed 2 + 2 + 1 survive the loss of any one region because at least 3 of 5 remain, while 3 + 1 + 1 does not because losing the big region leaves 2 of 5.</p>
          <h3>Traffic routing and failover</h3>
          <p className="text-sm">Routing decides how fast clients leave a dead region. For the edge mechanics, see <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN, Edge Caching, and Content Delivery</Link>.</p>
          <ContentTable headers={["Mechanism", "How failover happens", "Delay to budget", "Watch out for"]} rows={tableRouting} />
          <p className="text-sm mt-3"><strong>Health checks</strong> decide when to fail over, so they matter as much as the routing mechanism. Probe from several vantage points so the checker&apos;s own network trouble does not evict a healthy region, and require several consecutive failures so the system does not flap. Check a path that exercises the service rather than just the load balancer, but avoid checks that fail whenever a shared dependency is merely slow, or one flaky dependency fails every region at once. If every region looks unhealthy, fail open and keep serving.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Multi-region buys survival and latency at the price of money, complexity, and a consistency tax, so we state both sides:</p>
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
          <h3>Active-passive versus active-active</h3>
          <p className="text-sm">Active-passive keeps one writer, so consistency stays simple and failover is a deliberate act with a known RTO. Active-active removes the cold cutover and serves users from a nearby region, but every region now accepts writes, so concurrent updates to the same key need a rule. A common middle path serves reads and delivery from every region while keeping one write region, which is how the <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming Platform</Link> and <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> problems treat their data.</p>
          <p className="text-sm"><strong>Active-active is not free capacity.</strong> Each surviving region must absorb its share of a lost region. With total load T over three regions each serves T/3, and after one fails the survivors serve T/2 each, so each must be provisioned for T/2 and normal utilization is at most (T/3) / (T/2), about 67%. With two regions each must be provisioned for the full T, so normal utilization is at most 50%. The headroom overhead is 1/(N-1) for N regions, which is 100% for two regions and 50% for three.</p>
          <h3>What active-active costs you: conflict resolution</h3>
          <p className="text-sm">When two regions accept a write to the same key before they hear about each other, the system needs a rule. These are the four standard answers, and the <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> problem compares last-write-wins with hybrid logical clocks against vector clocks in detail.</p>
          <ContentTable headers={["Strategy", "How it works", "What it costs you", "Fits"]} rows={tableConflicts} />
          <p className="text-sm mt-3">None of the four can enforce a global invariant such as no overselling or no overdraft, because that check needs one place that sees every write. This is the CAP choice from <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem &amp; Consistency Models</Link> in concrete form. During a partition between regions you either reject some writes or accept conflicting ones, so money and inventory take a single writer per key while the rest of the product can go active-active.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Most multi-region outages come from the recovery machinery rather than the original fault, so we volunteer these five up front:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧠 Split Brain (Two Primaries)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A partition, not a crash, makes the standby believe the primary is dead. It promotes while the old primary is alive and still taking writes, so two histories diverge and cannot be merged cleanly.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Require a majority vote that includes a witness region, fence the old primary before promoting, and stamp writes with an epoch so storage rejects stale ones. Section 11 has the details.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧨 Replication Is Not a Backup</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> A bad migration, an accidental delete, or ransomware replicates to the second region within the lag window, so both copies are ruined together.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Keep point-in-time recovery from archived logs (see <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL)</Link>) plus immutable snapshots in a separate account, and time a restore regularly.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">📈 Failover Overload</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> The surviving region was sized for its normal share and suddenly receives 1.5x to 2x traffic, saturates, and the failure cascades into a second outage.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Provision the headroom from section 6, shed low-priority load first, cap retries, and use <Link prefetch={false} href="/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads" className="content-internal-link">Circuit Breakers, Retries, &amp; Bulkheads</Link> so clients do not hammer the survivor. Reserve standby capacity ahead of time for tight-RTO tiers.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🕰️ The TTL Assumption</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> &quot;The TTL is 60 seconds, so failover takes 60 seconds&quot; is wrong. Some resolvers and clients cache longer, and long-lived connections never re-resolve at all.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use a low TTL on failover records, measure the slow tail in drills, make clients re-resolve and retry, and use anycast or a global load balancer for tiers with tight RTOs.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧩 Untested Failover and Hidden Dependencies</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> The standby has drifted (older schema, expired certificates, missing quota, stale secrets), or a shared dependency such as auth, DNS, the secrets store, or the failover tooling itself lives in the region that just failed.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Run game days and restore tests as described in section 11, and keep the failover control plane outside any single region.</p>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">The classic mistakes are naming a multi-region design without an RPO and RTO, going active-active for a ledger, keeping backups in the failed region, promoting without fencing, and treating the TTL as the failover time. Expect the follow-ups &quot;what happens to the writes in the lag window?&quot;, &quot;how do you stop the old primary?&quot;, and &quot;how do you know any of this works?&quot;</p>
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
          <p className="text-sm mb-2">Nearly every storage and delivery problem in this set answers the multi-region question, and the answers differ by how much consistency the data needs:</p>
          <ContentTable headers={["Problem", "Multi-Region Pattern", "Rationale"]} rows={tableUsage} />
        </div>
      ),
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Pick the pattern from the RPO and RTO you are given, and mix tiers when different data has different needs:</p>
          <ContentTable headers={["Required RPO", "Required RTO", "Pattern", "Typical Example"]} rows={tableDecision} />
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Go beyond one region when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>The SLA is tighter than a manual rebuild</strong>, so the RTO cannot be met by restoring in the same region after an outage.</li>
              <li><strong>Losing the last hour of data is a business or legal event</strong>, so the RPO needs a live second copy.</li>
              <li><strong>Users are global</strong> and a cross-ocean round trip of about 70 ms or more hurts the experience.</li>
              <li><strong>Residency rules</strong> say data must be stored and processed inside a jurisdiction.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">🧭 Go active-active only when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li><strong>Data partitions by key</strong> (user, tenant, geography), so each key has exactly one home region.</li>
              <li><strong>Data is read-mostly, rebuildable, or merges safely</strong>, as with cached content, counters, and sets.</li>
              <li><strong>The team can run drills in every region</strong>, because an active-active setup that has never lost a region is an untested one.</li>
            </ul>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent block mb-2">⏭️ Stay in one region with multi-AZ and backups when:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>The SLA tolerates hours of downtime and a restore you have timed meets the RPO and RTO.</li>
              <li>The user base is regional and no residency rule forces a second location.</li>
              <li>Cross-region copies of backups are still the baseline here, because backups kept in the failed region are lost with it.</li>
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
          <p className="text-sm mb-2">Multi-region design is replication and failover stretched across slow, failure-prone links. The follower, lag, and election mechanics come from <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication, Failover, &amp; Leader Election</Link>, and the consistency you give up during an inter-region partition comes from <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem &amp; Consistency Models</Link>. The log shipping and point-in-time recovery that make an RPO measurable are covered in <Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">Write-Ahead Logging (WAL)</Link>. Home regions and cells are sharding applied to tenants, as in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Database Sharding and Partitioning</Link>, and the GeoDNS, anycast, and shield tiers that steer users come from <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN, Edge Caching, and Content Delivery</Link>.</p>
          <p className="text-sm mb-2">On the problem side, <Link prefetch={false} href="/system-design/problems/97-backup-disaster-recovery" className="content-internal-link">Backup and Disaster Recovery</Link> is the full tiering exercise with RPO and RTO per service tier and fenced failover, and the <Link prefetch={false} href="/system-design/problems/17-cdn" className="content-internal-link">CDN</Link> problem shows anycast and GeoDNS steering with PoP failover. <Link prefetch={false} href="/system-design/problems/25-dropbox-google-drive" className="content-internal-link">Dropbox / Google Drive</Link> defers active-active until residency or latency forces it, <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage (S3)</Link> keeps one authoritative region per bucket and replicates asynchronously, and the <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link> keeps payment state in a single write region. The <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming Platform</Link> serves playback active-active with single-primary metadata, the <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> resolves cross-region conflicts with last-write-wins or vector clocks, the <Link prefetch={false} href="/system-design/problems/96-hotel-booking-system" className="content-internal-link">Hotel Booking System</Link> routes bookings to the hotel&apos;s home region, and the <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger System</Link> keeps one ordered writer for postings.</p>
        </div>
      ),
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Split Brain, Fencing, and the Witness Region</h3>
          <p className="text-sm">Split brain means two nodes both believe they are primary. Three mechanisms layer together to prevent it. A <strong>witness or quorum</strong> decides who may lead, so the standby promotes only with a majority vote (2 of 3) and a primary that cannot reach a majority steps down. A <strong>lease</strong> makes that stepping down automatic, because the primary may accept writes only while it holds a time-bound lease and a new primary waits out the old lease plus a clock-skew margin. <strong>Fencing</strong> makes a slow or confused old primary harmless by revoking its storage credentials, blocking it at the network, or powering it off (STONITH, shoot the other node in the head), while an increasing <strong>epoch</strong> on every write lets storage reject anything older than the current epoch.</p>
          <CodeBlock language="typescript" code={`type Epoch = number;

// Storage side: the last line of defense against a stale primary
function acceptWrite(currentEpoch: Epoch, writeEpoch: Epoch): boolean {
  return writeEpoch >= currentEpoch; // a write stamped 7 is refused once the epoch is 8
}

// Failover side: majority first, then fence, then promote
function failover(votes: number, voters: number): Epoch | null {
  const majority = Math.floor(voters / 2) + 1;
  if (votes < majority) return null; // the minority side must never promote
  const newEpoch = bumpEpochInWitness(); // 7 becomes 8
  fenceOldPrimary(); // revoke credentials and block the network before promoting
  promoteReplica(newEpoch);
  return newEpoch;
}`} />
          <p className="text-sm">With only two regions and no witness you must choose between automatic failover that risks split brain and manual failover that costs RTO, so add the witness or make promotion a human decision. After the incident the old primary may hold writes that never replicated. Either discard them, which is the realized RPO, or export them for manual replay, and rebuild it as a replica before any planned failback. The <Link prefetch={false} href="/system-design/problems/97-backup-disaster-recovery" className="content-internal-link">Backup and Disaster Recovery</Link> problem budgets hours for failback depending on data volume.</p>

          <h3>Data Residency and Regional Isolation</h3>
          <p className="text-sm">Residency means regulated data must be stored and processed inside a jurisdiction. Personal data of EU users is the usual example because rules such as GDPR restrict transfers out of the EU unless specific safeguards are in place, and some countries require local storage outright. The design assigns each tenant or user a home region at signup and records it in a small global directory that holds only the pointer, never the personal data. Every request for that key routes to its home region, and the database, search index, queues, caches, logs, and encryption keys all stay inside the boundary. Global features then consume aggregates or pseudonymous IDs instead of raw rows.</p>
          <p className="text-sm">Residency collides with disaster recovery, because the standby for a regulated tenant must also sit inside the legal boundary. An EU tenant&apos;s DR pair is another EU region, never us-east, and a jurisdiction with a single region falls back to multi-AZ plus in-country backups. Backups, replicas, caches, and analytics exports are the usual leaks. Keys held inside the region also enable crypto-shredding for deletion requests, where destroying a user's encryption key makes every backup copy of that user's data unreadable, as in the Backup and DR problem, and <Link prefetch={false} href="/system-design/problems/25-dropbox-google-drive" className="content-internal-link">Dropbox / Google Drive</Link> names EU residency as the trigger for its multi-region phase.</p>

          <h3>Cell-Based Architecture</h3>
          <p className="text-sm">A cell is a complete, independent copy of the service stack that serves a fixed subset of customers. A thin router maps a tenant to a cell through a small cached mapping table, and cells never call each other. A failure, poison request, or bad deploy therefore stays inside one cell, and the blast radius is 1/N of customers. With 20 cells and a rollout that goes one cell at a time and halts on any health regression, a bad build reaches at most 1/20 = 5% of customers before it is stopped.</p>
          <AsciiDiagram diagram={diagram3} />
          <p className="text-sm">Cells combine with regions by giving each cell a DR pair in another region. The costs are more units to operate and a router that must itself stay simple and highly available, and a cap on cell size so one huge tenant does not recreate the single point of failure. This is sharding of the whole stack, not only the data.</p>

          <h3>Runbooks, Game Days, and Restore Tests</h3>
          <p className="text-sm">Failover code is the least exercised code in the system, so it rots. Standbys drift, certificates expire, quotas stay at defaults, and the runbook describes an architecture from two reorganizations ago. The only defense is to exercise the path, and the options run from cheapest to most real:</p>
          <ul className="list-disc pl-4 text-xs space-y-1">
            <li><strong>Restore tests</strong>: restore a recent backup into an isolated environment, compare row counts and checksums, run smoke queries, and time the restore against the RTO.</li>
            <li><strong>Failover drills in staging</strong>: automate the full sequence and run it on a schedule, which catches configuration drift early.</li>
            <li><strong>Game days in production</strong>: shift real traffic to the standby region or inject a regional failure with a rollback plan, then compare the measured RPO and RTO with the targets.</li>
            <li><strong>Serve from the standby routinely</strong>: send a slice of real traffic to the standby all the time, or rotate which region is primary, so the path is proven by use.</li>
          </ul>
          <p className="text-sm">Record the measured RPO and RTO of every drill and treat a miss as an incident. Keep the runbook as automation where possible, give every manual step an owner, and keep the failover tooling reachable when the primary region is gone.</p>
        </div>
      ),
    },
  ],
};
