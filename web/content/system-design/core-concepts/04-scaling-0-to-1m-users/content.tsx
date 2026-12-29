import type { ConceptContent } from "@/content/content-types";
import { ContentTable, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Scaling 0 to 1M Users";
export const summary = "Scale the resource that measurement shows is saturating. Move state out of application instances, protect the primary database, and partition only with a concrete write, storage, or recovery limit.";

const triggerRows = [
  {
    Evidence: "App CPU or worker pool saturates; data and sessions are external",
    Change: "Add stateless application instances behind a load balancer",
    "New liability": "Connection pools, deploy coordination, and shared dependency load",
  },
  {
    Evidence: "Repeated indexed reads dominate; working set fits available cache",
    Change: "Cache hot results and bound miss admission",
    "New liability": "Staleness, invalidation, eviction, and cold-start misses",
  },
  {
    Evidence: "Reads remain expensive after query/index work",
    Change: "Add read replicas for lag-tolerant queries",
    "New liability": "Replication lag and write replay on every replica",
  },
  {
    Evidence: "Payload bandwidth or long jobs dominate request latency",
    Change: "Use object storage/CDN and durable asynchronous workers",
    "New liability": "Progress tracking, retries, backlogs, and partial completion",
  },
  {
    Evidence: "Primary write I/O, lock contention, storage, or recovery exceeds its budget",
    Change: "Partition a documented access path",
    "New liability": "Routing, hot keys, cross-partition operations, and rebalancing",
  },
];

export const content: ConceptContent = {
  slug: "04-scaling-0-to-1m-users",
  title,
  summary,
  order: 4,
  sections: [
    {
      type: "section-1",
      title: "1. Growth is a sequence of resource limits",
      icon: "📏",
      content: (
        <div className="stack-md">
          <p>A user count is a poor deployment plan. A read-heavy million-user link service and a million-user chat system have opposite bottlenecks. Use <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">estimation</Link> to derive peak operations, concurrent work, payload flow, and stored bytes; use production metrics to find which resource exhausts first.</p>
          <p>The goal is not to reach a prescribed &quot;scaled architecture.&quot; Every added layer should remove a measured constraint without violating a correctness invariant. If a single relational primary already meets the write SLO with recovery headroom, sharding is an operational regression.</p>
          <ContentTable headers={["Evidence", "Change", "New liability"]} rows={triggerRows} />
          <p>The order is deliberately not tied to user bands. Vertical sizing, a better index, or removing an N+1 query may be the cheapest next move at any stage. Horizontal scale is what remains when the work cannot be made cheaper enough.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Make application instances replaceable",
      icon: "📦",
      content: (
        <div className="stack-md">
          <p>Separate the database from the application host so CPU, memory, disk I/O, patching, and failure domains can be managed independently. Then remove instance-local request state: local session files, in-memory user registries, and durable job records prevent arbitrary routing and clean replacement.</p>
          <p>A stateless request handler can read a session from shared storage or validate a token, perform the operation, and return. Any healthy instance can take the next request. Autoscaling, rolling deploys, and node failure then change capacity rather than user identity.</p>
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>Server-side sessions</strong> can be revoked and rotated centrally, but every validation may hit shared state. Cache carefully and define behavior when that state is unavailable.</li>
            <li><strong>Signed tokens</strong> avoid a session lookup, but revocation, key rotation, token size, and stale authorization become explicit problems.</li>
            <li><strong>WebSockets are intentionally stateful.</strong> Isolate them in a gateway tier with a session registry and resumable history; do not pretend every connection can migrate freely.</li>
            <li><strong>Local caches are disposable optimization.</strong> They cannot own the only copy of a write or a job acknowledgment.</li>
          </ul>
          <p>The <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Chat</Link> architecture keeps business services stateless while gateways own sockets. This is more accurate than calling the entire system stateless.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Buy read capacity in the cheapest correct place",
      icon: "📚",
      content: (
        <div className="stack-md">
          <p>First inspect the query. An unindexed predicate, a large <code>SELECT *</code>, or one query per feed item will defeat added hardware. <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing</Link> reduces work for every subsequent read path.</p>
          <p>Next distinguish repeated hot reads from unique scans. URL mappings and session records have reusable working sets; an analytics table scan usually does not. A cache helps only when hits avoid enough authoritative reads to repay its memory and consistency cost. <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching</Link> must also bound a miss storm during expiry or node loss.</p>
          <p>Read replicas scale queries that tolerate lag. They do not scale writes: the primary originates every mutation, and each replica replays it. After a write, reading your own update from a lagging replica can return old state. Route such reads to the primary, use a consistency token, or wait for the required replica position.</p>
          <p>Static assets and shareable media move to a <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN</Link>. That reduces both origin requests and physical distance. Private or rapidly changing responses need a deliberate cache key and expiry policy, not a blanket rule.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. The primary becomes the serialization point",
      icon: "🗄️",
      content: (
        <div className="stack-md">
          <p>Application servers scale by adding processes. The primary scales by doing more serialized work: constraint checks, lock ordering, WAL writes, replication, checkpoints, and reads that require current state. Adding application instances can accelerate its collapse by opening more connections and issuing more concurrent writes.</p>
          <p>Use this simple capacity check, then validate with benchmarks:</p>
          <Formula>{String.raw`N=\left\lceil\frac{\text{peak demand}}{\text{measured capacity per instance}\times u}\right\rceil`}</Formula>
          <p>Here <code>u</code> is target utilization, not an arbitrary safety tax. If ten instances at 70% just meet peak, losing two leaves eight at 87.5% for the same demand (10 x 70% / 8). Size for the failure scenario as well as the normal one.</p>
          <p>Before partitioning, reduce primary work: fix queries, pool and cap connections, batch writes, move reports elsewhere, and make retries idempotent. For a burst that may complete later, a durable queue can smooth arrival rate. It cannot rescue insufficient mean throughput:</p>
          <FormulaList
            items={[{ label: "Backlog growth", formula: String.raw`\Delta Q=(\lambda_{arrival}-\mu_{service})\times t` }]}
          />
          <p>If arrivals remain above service capacity, the backlog is unbounded. Add workers or shed work; a larger queue only delays rejection and increases recovery time.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Large payloads and slow work leave the request tier",
      icon: "🚚",
      content: (
        <div className="stack-md">
          <p>Scaling a web application is not only adding web servers. In <Link prefetch={false} href="/system-design/problems/15-video-streaming-platform" className="content-internal-link">Video Streaming</Link>, the API issues upload credentials and updates metadata; clients transfer media directly to object storage. Transcoding runs on workers and playback uses a CDN. Proxying every byte through the API would consume NIC, memory, and request time without improving authority.</p>
          <p>A job scheduler or transcoding pipeline needs a different correctness contract from a web request. Persist the job before acknowledging it, expose status, make worker completion idempotent, and expire or renew leases so a dead worker does not strand the job. Queue depth is a signal; oldest-job age is usually closer to the user experience.</p>
          <p>Asynchrony moves latency rather than deleting it. The user gets an early accepted response, then waits for workers. Failure states must be visible and retryable, and downstream side effects need deduplication. See <Link prefetch={false} href="/system-design/core-concepts/17-message-queues-fundamentals" className="content-internal-link">Message Queues</Link> and the repository&apos;s <Link prefetch={false} href="/system-design/problems/60-video-transcoding-pipeline" className="content-internal-link">Video Transcoding Pipeline</Link>.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Partition a workload, not a user milestone",
      icon: "🔪",
      content: (
        <div className="stack-md">
          <p>Sharding becomes justified when one primary cannot meet a requirement after cheaper fixes: sustained write I/O, dataset size, lock contention, memory, backup time, or recovery time. Start with a key that keeps the hottest transaction and query inside one partition. <code>account_id</code> suits per-account history; it does not automatically make transfers between two accounts a local transaction.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/78-banking-ledger-system" className="content-internal-link">Banking Ledger</Link> illustrates why the last step is expensive. A single PostgreSQL transaction can atomically post entries and update balances. Once accounts are on different shards, a transfer needs local self-balanced postings through suspense accounts, retries, and reconciliation. Moving money is no longer one ACID operation.</p>
          <p><Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding</Link> also creates hot-key and rebalancing problems. A celebrity or merchant can saturate a partition even with uniform key counts. Measure request weight, not just rows per shard, and keep rebalancing bandwidth below the live-traffic budget.</p>
          <p>Prefer managed partitioning or a database designed for the target access pattern when it meets the invariants. Application-owned shards, distributed joins, and cross-shard uniqueness are a substantial engineering product, not a diagram label.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Split services at operational boundaries",
      icon: "🧱",
      content: (
        <div className="stack-md">
          <p>Microservices do not follow automatically from more users. Split when a component needs independent scaling, isolation, ownership, deployment, or a different data/consistency model. Media workers, notification delivery, and ledger posting have clear reasons to differ. Splitting every entity into a service mostly adds RPCs.</p>
          <p>Each new boundary replaces a local call with a timeout, partial failure, schema version, and retry policy. Multi-row transactions may become sagas; simple queries may become fan-out and assembly. Those are acceptable costs when the boundary solves a real constraint, not a rite of passage.</p>
          <p>During growth, verify three things after each change: the bottleneck actually moved, the previous tier did not become the new unbounded dependency, and degradation is controlled. Autoscaling reacts more slowly than a flash crowd, and adding capacity to one tier can overload the next.</p>
          <p>A sound evolution can end with stateless APIs, isolated stateful gateways, a protected primary with read scaling, object storage/CDN for bytes, durable workers for slow jobs, and a small number of deliberately partitioned stores. It can also end much earlier. The evidence, not the title &quot;1M users,&quot; decides.</p>
        </div>
      ),
    },
  ],
};
