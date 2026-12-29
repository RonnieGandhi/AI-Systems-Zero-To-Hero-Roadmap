import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Database Sharding and Partitioning";
export const summary = "Partition from the hot access paths: keep common operations local, make skew and secondary lookups explicit, and treat rebalancing and cross-shard writes as protocols rather than routing details.";

const routingRows = [
  {
    Placement: "Hash of a partition key",
    "Locality and distribution": "Usually spreads independent keys. destroys ordered traversal across the full key space",
    "Best fit": "User/tenant/conversation-local point and bounded-list queries",
    "Watch for": "A hot key remains hot. modulo resizing can move most keys",
  },
  {
    Placement: "Contiguous ranges",
    "Locality and distribution": "Neighboring keys share a shard and range scans stay local",
    "Best fit": "Time-bounded chunks, ordered ID ranges, archive/drop by range",
    "Watch for": "The newest time range or sequential IDs can concentrate writes",
  },
  {
    Placement: "Lookup directory",
    "Locality and distribution": "A key or range map points to an owner. movement need not change the hash",
    "Best fit": "Tenant pinning, bespoke placement, live migration and heterogeneous nodes",
    "Watch for": "Directory consistency, caching, availability and an extra routing hop",
  },
  {
    Placement: "Home region / tenant",
    "Locality and distribution": "Places a user's or organization's working set near its writers and readers",
    "Best fit": "Residency requirements, tenant isolation, predictable single-region writes",
    "Watch for": "Travel, global relationships, re-homing and uneven tenant sizes",
  },
];

const accessRows = [
  {
    "Hot access path": "Messages in one conversation, newest sequence first",
    Layout: "Route by conversation_id. bound partitions with a sequence bucket. cluster by descending sequence",
    "Secondary path": "User inbox is a separate per-user projection, not a scan of every conversation shard",
  },
  {
    "Hot access path": "Who does A follow. who follows B",
    Layout: "Denormalize outgoing and incoming adjacency lists. bucket a celebrity's incoming list",
    "Secondary path": "Multi-hop recommendations run offline rather than as distributed pointer chasing",
  },
  {
    "Hot access path": "One customer's orders and checkout",
    Layout: "Co-locate customer order state by user_id or tenant_id",
    "Secondary path": "Merchant-wide search needs its own merchant-keyed projection or analytics path",
  },
  {
    "Hot access path": "Debit A and credit B",
    Layout: "Account sharding keeps each balance local, but a random pair is often cross-shard",
    "Secondary path": "Keep a same-ledger ACID fast path. use explicit in-flight/suspense state for the distributed case",
  },
];

export const content: ConceptContent = {
  slug: "09-sharding-and-partitioning",
  title,
  summary,
  order: 9,
  sections: [
    {
      type: "section-1",
      title: "1. The partition key is a query plan",
      icon: "🗝️",
      content: (
        <div className="stack-md">
          <p>Sharding splits a logical dataset into independent horizontal partitions. It adds write and storage capacity only when requests can use those partitions independently. If every request broadcasts to all shards and merges results, adding nodes increases coordination and tail latency instead of creating a clean capacity multiplier.</p>
          <p>List the top reads and writes before naming a key. For each, specify the routing predicate, rows returned, ordering, and transaction boundary. A good partition key usually has high cardinality, stable ownership, and enough locality that the hot path touches one bounded partition. &ldquo;Shard by user&rdquo. is incomplete when the important query is merchant-wide or global.</p>
          <ContentTable headers={["Hot access path", "Layout", "Secondary path"]} rows={accessRows} />
          <p>Do not confuse this with vertical partitioning, which separates columns or services. Moving large blobs out of a hot row can improve cache locality without distributing writes. Native table partitions inside one database also simplify retention and pruning but do not add machines. horizontal sharding is the step that changes ownership and failure boundaries.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Separate key choice from the placement algorithm",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p><code>user_id</code> answers &ldquo;which rows belong together?&rdquo. Hash, range, or directory mapping answers &ldquo;which physical node owns that group?&rdquo. You can hash user IDs into fixed slots and later move slots between nodes. that is different from re-sharding the logical data by a new key.</p>
          <ContentTable headers={["Placement", "Locality and distribution", "Best fit", "Watch for"]} rows={routingRows} />
          <p>With simple modulo placement, increasing N to N+1 changes the divisor and typically remaps about N/(N+1) of keys. <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent hashing</Link> or fixed slots reduces movement. it does not choose a useful application partition key. Redis Cluster&apos;s 16,384 slots, for example, are a placement mechanism, not a reason to put a multi-row transaction in different slots.</p>
          <p>Put routing in a client library, proxy, or native coordinator. All three need one versioned ownership map, timeout/retry rules, and protection against stale routes. A proxy simplifies applications but adds a network hop and a fleet to scale. client routing avoids that hop but makes topology rollout part of every SDK.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Co-locate the invariant, not just the rows",
      icon: "🧷",
      content: (
        <div className="stack-md">
          <p>A seat and its reservation count belong under one atomic writer. A wallet balance and its ledger entries belong in one local commit whenever the counterparties permit it. A conversation&apos;s messages need one ordered sequence source. These are stronger requirements than wanting similar rows on the same machine.</p>
          <p>When a transaction spans independent shards, local ACID no longer covers the whole operation. Either coordinate atomic commitment with 2PC and accept its blocking behavior, or record durable intermediate states and use retries/compensations. Do not hide the boundary behind a &ldquo;distributed SQL&rdquo. label without asking what consensus and latency that database supplies.</p>
          <FormulaList items={[
            { label: "Random pair crosses S equally sized shards", formula: String.raw`P(\text{cross-shard})=1-\frac{1}{S}` },
            { label: "S=64", formula: String.raw`P(\text{cross-shard})=\frac{63}{64}\approx98.4\%` },
          ]} />
          <p>The <Link prefetch={false} href="/system-design/problems/74-digital-wallet-system" className="content-internal-link">Digital Wallet</Link> uses that arithmetic to make the cross-shard saga a normal path rather than a rare exception. If nearly every transfer pays coordination, consider co-locating frequent counterparties, changing the flow, or using a database designed for distributed transactions. more shards do not remove the invariant.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Reverse queries become their own data model",
      icon: "🔀",
      content: (
        <div className="stack-md">
          <p>A local index helps after a request reaches a shard. It does not tell you which shard contains <code>email=...</code> when rows are partitioned by <code>user_id</code>. A global lookup keyed by email, a second denormalized table, or scatter-gather are different answers with different freshness and write costs.</p>
          <CodeBlock language="text" code={`follower list: partition=(follower_id)       -> who does Alice follow?
following list: partition=(followee_id)      -> who follows Bob?
celebrity list: partition=(followee_id, bucket)
                bucket=hash(follower_id) % B -> B bounded reads, merged in order`} />
          <p>The <Link prefetch={false} href="/system-design/problems/51-social-graph-store" className="content-internal-link">Social Graph Store</Link> keeps both directions because two single-partition reads beat a cluster-wide reverse scan. The cost is two mutations and consistency/reconciliation work. A multi-partition logged batch is not a substitute for a general isolated cross-shard transaction.</p>
          <p>Keep scatter-gather for rare administration or bounded analytics. Its response time is gated by the slowest participant, its load grows with shard count, and globally sorted pagination needs a merge with stable tie-breakers. A product search or recommendation path should use a purpose-built retrieval index instead.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Uniform bytes do not imply uniform load",
      icon: "🔥",
      content: (
        <div className="stack-md">
          <p>Measure QPS, write bytes, lock hold time, and result size per partition. A celebrity can saturate one node while average bytes per shard look perfect. Hashing the celebrity ID again merely chooses a different hot node.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Split independent writes:</strong> use <code>(key,bucket)</code> subkeys, then gather B values for a full read or aggregate. This works for follower lists and counters, but B-way reads and ordering now cost more.</li>
            <li><strong>Split read-only copies:</strong> replicate a hot immutable value and distribute reads. A local cache helps further but introduces freshness policy.</li>
            <li><strong>Keep serialized work serialized:</strong> salting one balance or one scarce-seat counter cannot preserve a single atomic invariant unless an aggregation/ownership protocol restores it.</li>
            <li><strong>Isolate exceptional tenants:</strong> dedicated shards or directories help a whale tenant, at the cost of stranded capacity and placement control.</li>
          </ul>
          <p>Range sharding has the mirror-image problem: recent time ranges are convenient to expire and scan but can take every insert. Partition within the active range, batch at ingestion, or choose a composite layout that spreads writes while preserving time pruning.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Rebalancing needs ownership states",
      icon: "🚧",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Snapshot and stream.", children: "Copy a consistent range checkpoint, then replay changes that arrived during the copy. Rate-limit disk, network, compaction and index-building consumption." },
            { title: "Dual-write or forward.", children: "While the destination catches up, keep the source authoritative and make both owners follow an explicit write/forwarding rule." },
            { title: "Cut over by version.", children: "Verify the applied position, publish a newer ownership map, drain old routes, and make old owners reject or forward stale writes." },
            { title: "Clean up later.", children: "Only delete the source after the destination is durable and no supported client can still use the old ownership version." },
          ]} />
          <p>Moving only 1/N of keys still means a large transfer at high N or large datasets. Reserve headroom so rebalancing plus normal traffic does not saturate the surviving shards. Autoscaling and deploys should not repeatedly trigger competing transfers.</p>
          <p>For caches, &ldquo;migration&rdquo. can simply mean a miss storm because values are reconstructable. For a database, an empty destination is data loss. Treat those as separate protocols even if they share the same hash ring.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Shard when a measured boundary remains",
      icon: "📏",
      content: (
        <div className="stack-md">
          <p>First remove the cheaper bottleneck: fix queries and indexes, pool connections, cache reusable results, archive cold partitions, tune storage, add read replicas for reads that tolerate lag, or vertically scale the primary. None of these expands single-writer capacity indefinitely, but each avoids years of cross-shard operational work when it suffices.</p>
          <p>Shard when measured write throughput, working set, storage, recovery time, tenant isolation, or residency exceeds the single-node/single-writer design after those steps. Include replication and rebuild headroom in the calculation. &ldquo;disk is 90% full&rdquo. is already late because streaming a new copy needs time and free capacity.</p>
          <p>Then document the denied operations: cross-shard joins, global uniqueness, ordered global pagination, multi-key transactions, and consistent backups. The <Link prefetch={false} href="/system-design/core-concepts/10-indexing-and-query-optimization" className="content-internal-link">Indexing</Link> guide covers local access paths. <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions</Link> covers the atomicity you deliberately gave up.</p>
        </div>
      ),
    },
  ],
};
