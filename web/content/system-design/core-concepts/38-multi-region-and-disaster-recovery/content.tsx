import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Multi-Region Architecture and Disaster Recovery";
export const summary = "Regional recovery starts with a data-loss bound (RPO) and a downtime bound (RTO), then combines replication, fenced promotion, traffic movement, capacity headroom, and tested restoration. Active-active writes additionally require key ownership or explicit conflict semantics.";

const tableTiers = [
  { tier: "Backup and restore", running: "Backups/snapshots and infrastructure definitions; compute and data stores are rebuilt on demand", rpo: "Backup age, often hours", rto: "Restore plus rebuild, often hours", cost: "$" },
  { tier: "Pilot light", running: "Replicated data store and minimal critical services; application capacity is created or scaled during recovery", rpo: "Replication lag, often minutes", rto: "Tens of minutes is a planning anchor", cost: "$$" },
  { tier: "Warm standby", running: "Complete reduced-capacity stack already serving health checks and able to take traffic", rpo: "Replication lag, often seconds", rto: "Minutes; automation can do better", cost: "$$$" },
  { tier: "Active-active", running: "Every region serves production traffic; writes need ownership, quorum, or merge rules", rpo: "Workload dependent, not automatically zero", rto: "Near zero for healthy surviving paths", cost: "$$$$" },
];

const tableReplication = [
  { mode: "Asynchronous", loss: "All acknowledged writes missing from the promoted replica at failure; exposure tracks measured lag", latency: "No remote round trip on commit", remoteFailure: "Writes continue and lag grows, silently worsening RPO" },
  { mode: "Synchronous remote", loss: "Near zero for the covered crash model if acknowledgment requires durable remote receipt", latency: "One inter-region round trip per synchronous commit boundary", remoteFailure: "Writes stall, or explicitly degrade to async and abandon the zero-RPO claim" },
  { mode: "Three-region quorum", loss: "Near zero while a committed majority survives and promotion respects it", latency: "Wait for the required acknowledgments, not necessarily the slowest region", remoteFailure: "One region can be lost with three well-placed voters; leader change may still pause writes" },
];

const tableRouting = [
  { mechanism: "GeoDNS / latency DNS", movement: "Health checks remove the failed region from answers", time: "Resolver/client caching and connection draining; TTL is a lower bound, not a guarantee", risk: "Low TTL increases query traffic. Existing sockets may never re-resolve, and the DNS provider must survive the failure." },
  { mechanism: "Anycast", movement: "The unhealthy site withdraws its BGP advertisement", time: "Routing convergence, often tens of seconds but potentially longer", risk: "In-flight connections can reset; BGP follows network topology, not application health or spare capacity." },
  { mechanism: "Global proxy or SDK failover", movement: "Layer-7 routing or the client selects another healthy region", time: "Potentially seconds, without resolver cache in the path", risk: "The proxy/control plane becomes a dependency; blind retries can overload the survivor." },
];

const tableConflicts = [
  { strategy: "Per-key home region", semantics: "One region serializes each user, tenant, hotel, or ledger key; other regions hold replicas", cost: "Remote writers pay a cross-region hop; home-region loss requires fenced ownership transfer", fit: "Inventory, payments, per-tenant SaaS" },
  { strategy: "Last-write-wins", semantics: "A timestamp selects one value and discards concurrent updates", cost: "Lost writes are intended behavior; skew can select an unexpected winner", fit: "Overwrite-tolerant profile fields and cache-like state" },
  { strategy: "Version vectors / siblings", semantics: "Replicas distinguish causal successors from concurrent versions and retain conflicts", cost: "Application merge logic and metadata growth", fit: "Carts and Dynamo-style data where both values matter" },
  { strategy: "CRDTs", semantics: "Supported operations merge commutatively and idempotently so replicas converge", cost: "Restricted data types, metadata/tombstones, no general cross-record invariant", fit: "Counters, sets, presence, collaborative state" },
];

const tableApplications = [
  { design: <Link prefetch={false} href="/system-design/problems/97-backup-disaster-recovery" className="content-internal-link">Backup and Disaster Recovery</Link>, choice: "Per-service RPO/RTO tiers, immutable restore points, fenced promotion, and scheduled drills", reason: "Payment state and analytics should not buy the same recovery tier." },
  { design: <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link>, choice: "Single write region with a passive recovery region", reason: "Two active writers cannot safely merge an external charge attempt." },
  { design: <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming Platform</Link>, choice: "Active-active playback and edge delivery, single-primary metadata", reason: "Rebuildable delivery scales geographically without multi-writer metadata conflicts." },
  { design: <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link>, choice: "Local quorum operations and asynchronous inter-region replication with explicit conflict resolution", reason: "Availability and local latency matter, but conflict loss must be acknowledged." },
  { design: <Link prefetch={false} href="/system-design/problems/87-blob-storage-s3" className="content-internal-link">Blob Storage</Link>, choice: "One authoritative region per bucket with asynchronous DR copies", reason: "Cross-region replication is recovery, not globally strong read-after-write." },
  { design: <Link prefetch={false} href="/system-design/problems/96-hotel-booking-system" className="content-internal-link">Hotel Booking</Link>, choice: "Inventory writes routed to each hotel's home region", reason: "Single-key ownership prevents concurrent overselling." },
  { design: <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link>, choice: "One ordered writer and durable replication; remote analytics can lag", reason: "Ledger invariants cannot be reconstructed from divergent regional histories." },
  { design: <Link prefetch={false} href="/system-design/problems/17-cdn" className="content-internal-link">CDN</Link>, choice: "Anycast/GeoDNS with independently serving PoPs and regional shields", reason: "Stateless cached delivery is naturally active-active; the authoritative origin is a separate failure domain." },
];

export const content: ConceptContent = {
  slug: "38-multi-region-and-disaster-recovery",
  title,
  summary,
  order: 38,
  sections: [
    {
      type: "section-1",
      title: "1. RPO and RTO buy different machinery",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p><strong>Recovery point objective (RPO)</strong> bounds data loss in time. <strong>Recovery time objective (RTO)</strong> bounds service interruption. They are independent: synchronous replication can preserve every committed write while a manual application rebuild still takes six hours. Blast radius is a third axis—how many customers a region, cell, or bad deployment can hurt.</p>
          <p>Set both objectives per data class and user journey before drawing regions. The recovery tier then becomes an economic choice rather than a badge of architectural maturity.</p>
          <ContentTable headers={["Tier", "What already exists in the recovery region", "RPO comes from", "RTO comes from", "Relative cost"]} rows={tableTiers} />
          <p>The times above are planning anchors, not properties of a product vendor. A warm standby with human approval can miss its RTO; a practiced automated pilot light can outperform an untested active-active deployment. Mix tiers inside one product: payment state may require synchronous durability while recommendation data is restored from snapshots.</p>
          <p>Do not add multi-region writes merely to lower read latency. Regional read replicas, caches, and an active-active delivery tier often solve that problem without creating write conflicts. See <Link prefetch={false} href="/system-design/technologies/object-storage-and-edge" className="content-internal-link">object storage and edge delivery</Link> for that simpler split.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Replication lag is the realized RPO",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Mode", "Potential loss", "Write latency", "When the remote side fails"]} rows={tableReplication} />
          <p>With 5,000 writes/s of roughly 1 KB each, two seconds of asynchronous lag puts 10,000 acknowledged writes (about 10 MB) at risk. A degraded link that raises lag to 30 seconds raises exposure to 150,000 writes. A business RPO of one second is already broken at normal p99 lag of two seconds.</p>
          <FormulaList items={[
            { label: "Exposure at normal lag", formula: String.raw`5{,}000\times2=10{,}000\ \text{writes}` },
            { label: "Exposure at degraded lag", formula: String.raw`5{,}000\times30=150{,}000\ \text{writes}` },
            { label: "Three sequential synchronous writes", formula: String.raw`3\times70\ \mathrm{ms}=210\ \mathrm{ms\ added\ remote\ wait}` },
          ]} />
          <p>The remedy is not to relabel asynchronous replication “near zero RPO.” Make only the critical commit boundary synchronous, use a quorum store where its semantics fit, or negotiate a larger RPO for the rest of the workload. Alert at a fraction of the RPO and record exposure in writes as well as seconds.</p>
          <p>Quorum placement deserves explicit arithmetic. Three voters in three regions tolerate one regional loss. Five voters placed 2+2+1 also leave at least three after any one region fails; 3+1+1 leaves only two after losing the largest region. Two regions without a third witness cannot distinguish a dead peer from a partition safely. The <Link prefetch={false} href="/system-design/playbooks/control-plane-and-fencing" className="content-internal-link">control-plane and fencing playbook</Link> covers this ownership boundary.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Failover creates a new ownership epoch, not just a new DNS answer",
      icon: "🛡️",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Detect.", children: "Multiple external vantage points observe repeated failures of a service-level probe. One observer's network problem must not evict a healthy region." },
            { title: "Decide.", children: "A surviving majority, including a witness where needed, authorizes promotion. A minority must never elect itself." },
            { title: "Fence.", children: "Revoke the old writer's credentials, block its storage/network path, or power it off. Then advance an epoch that storage enforces." },
            { title: "Promote and move.", children: "Promote an eligible replica, route new connections, drain old ones, and run smoke checks before declaring recovery." },
            { title: "Reconcile and rebuild.", children: "Handle acknowledged writes missing from the new primary, rebuild the old region as a replica, and plan failback separately." },
          ]} />
          <CodeBlock language="typescript" code={`function promote(votes: number, voters: number): number | null {
  if (votes < Math.floor(voters / 2) + 1) return null;
  const epoch = advanceEpochInQuorum();
  fencePreviousWriter(epoch);       // before new writes are accepted
  promoteEligibleReplica(epoch);
  return epoch;
}

function acceptWrite(currentEpoch: number, presentedEpoch: number): boolean {
  return presentedEpoch === currentEpoch; // exact match rejects delayed old-epoch writes
}`} />
          <p>Leases reduce how long an isolated writer can continue, but clock behavior and lease expiry are not a substitute for fencing at the resource. The old primary can be paused rather than dead. Storage must reject its stale epoch even if the network fence is incomplete.</p>
          <p>A possible automated budget is 30 seconds to detect, 20 seconds to vote/fence/promote/change routing, and 60 seconds of DNS drain: about 110 seconds before residual client behavior and smoke checks. This is not a universal RTO. A 15-minute human-approved warm-standby plan and a three-minute rehearsed automated plan can both be rational; measured drills determine the number.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Traffic movement and surviving capacity share one RTO budget",
      icon: "🌐",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Routing mechanism", "How traffic moves", "Delay to budget", "Failure caveat"]} rows={tableRouting} />
          <p>Headroom determines whether the surviving route is useful. With total load <code>T</code> spread across <code>N</code> equal regions, each normally carries <code>T/N</code>. After one region fails, each survivor carries <code>T/(N-1)</code>. To accept that load without scaling first, normal utilization must be at most <code>(N-1)/N</code>: 50% with two regions and 67% with three. The extra provisioned capacity relative to normal aggregate use is <code>1/(N-1)</code>.</p>
          <p>Warm standbys can scale during failover, but instance startup, cache warming, connection establishment, and quota increases all consume RTO. Shed low-priority traffic and cap retries while that happens. Failover that moves every client into a cold survivor simply relocates the outage.</p>
          <p>Health checks need a blast radius too. Probe enough of the request path to detect a real regional failure, but do not make every region fail because one shared dependency is slow. Require consecutive failures, add hysteresis, and define the all-regions-unhealthy behavior—usually keep serving rather than withdrawing every route.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Active-active writes need ownership or merge semantics",
      icon: "🔀",
      content: (
        <div className="stack-md">
          <p>Active-active reads are straightforward when data can be rebuilt or served with bounded staleness. Active-active writes are different: two regions can accept changes before either learns about the other. Choose the conflict behavior explicitly.</p>
          <ContentTable headers={["Strategy", "Semantics", "Cost", "Appropriate data"]} rows={tableConflicts} />
          <p>No merge rule in this table can enforce “never oversell” or “never overdraw.” Those invariants require a serialization point that observes every competing write. Give the resource one home region or use a quorum protocol with suitable transaction semantics. During an inter-region partition, the alternative is to reject some writes; this is the concrete availability/consistency choice from <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP and consistency models</Link>.</p>
          <p>Splitting responsibilities is usually best. The video design serves playback everywhere but metadata from one primary; the payment design serves regional dashboards while charging remains single-writer. Active-active is not one system-wide switch.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Replicas cannot repair logical corruption",
      icon: "🧨",
      content: (
        <div className="stack-md">
          <p>Replication copies mistakes as faithfully as valid writes. A bad migration, accidental deletion, or ransomware reaches every replica within the lag window. Keep immutable snapshots in a separate security boundary and archived logs for point-in-time recovery. Restore a base backup and replay to just before the damaging operation; promoting the newest replica cannot undo it.</p>
          <p><Link prefetch={false} href="/system-design/core-concepts/23-wal-and-data-durability" className="content-internal-link">WAL durability</Link> explains the log positions behind that restore. Test integrity and usability, not only backup existence: restore into an isolated environment, compare counts/checksums, run application smoke queries, and measure the full time against RTO.</p>
          <h3>Residency narrows the available recovery regions</h3>
          <p>A tenant&apos;s home region must cover more than its primary database. Search indexes, queues, caches, logs, backups, analytics exports, and encryption keys can all carry regulated data. A small global directory should map tenant to home region without duplicating the regulated records. An EU tenant&apos;s recovery pair normally remains inside the permitted jurisdiction; a US region is not an interchangeable standby.</p>
          <h3>Cells reduce the failure you must recover from</h3>
          <p>A cell is a complete stack serving a fixed tenant subset. Cells do not synchronously call one another, so a bad deployment or poison request can stay within one cell. Twenty cells with progressive rollout limit an initial bad-cell blast radius to about 5% of customers. Each cell still needs its own recovery pair, and the cell router must remain simple and independently available.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Recovery is a tested distributed system of its own",
      icon: "🧪",
      content: (
        <div className="stack-md">
          <p>Failover code runs rarely and drifts quickly. Standbys develop older schemas, expired certificates, missing quotas, stale secrets, and undersized capacity. Auth, DNS, secret management, artifact storage, and the failover controller itself can all accidentally depend on the region being recovered.</p>
          <FlowList items={[
            { title: "Restore regularly.", children: "Recover a recent backup in isolation, validate data and application behavior, and record elapsed time." },
            { title: "Exercise staging failover.", children: "Automate detection through fencing, promotion, routing, and smoke tests; compare actual timings with the budget." },
            { title: "Run production game days.", children: "Move a bounded traffic slice or inject a regional failure with rollback, then measure loss and client-drain tails." },
            { title: "Use the recovery path routinely.", children: "Serve real reads from standby or rotate primary responsibility so the path does not exist only in a runbook." },
          ]} />
          <p>Treat every missed measured RPO/RTO as an incident. Automate manual steps where possible, give the remaining steps an owner, and keep evidence of the last successful test. The <Link prefetch={false} href="/system-design/playbooks/hot-state-with-an-authority" className="content-internal-link">hot-state authority playbook</Link> and <Link prefetch={false} href="/system-design/technologies/postgresql-for-authoritative-state" className="content-internal-link">PostgreSQL field guide</Link> distinguish the recoverable source of truth from disposable serving state.</p>
        </div>
      ),
    },
    {
      type: "section-8",
      title: "8. Match the recovery design to the data class",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Applied design", "Regional choice", "Why this boundary fits"]} rows={tableApplications} />
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">replication and leader election</Link> for replica eligibility and elections, <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">partitioning</Link> for home-region and cell keys, and <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">edge delivery</Link> for Anycast and GeoDNS mechanics. A second region is justified when its tested data-loss, downtime, latency, or residency benefit exceeds its ongoing cost; otherwise multi-AZ plus cross-region backups is the more honest design.</p>
        </div>
      ),
    },
  ],
};
