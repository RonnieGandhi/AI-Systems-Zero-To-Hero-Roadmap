import type { ConceptContent } from "@/content/content-types";
import { CodeBlock, ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Consistent Hashing";
export const summary = "Use a stable key-to-node mapping to bound reassignment during membership changes. Virtual nodes spread ranges, but replication, migration, hot keys, and client topology versions still need explicit design.";

const placementRows = [
  {
    Scheme: "Modulo",
    Lookup: "O(1): hash(key) mod N",
    "Membership change": "Most keys change bucket when N changes",
    "Good use": "Fixed bucket counts or a deliberately rehashed offline structure",
  },
  {
    Scheme: "Token ring with vnodes",
    Lookup: "O(log V) binary search over V sorted tokens",
    "Membership change": "Only ranges adjacent to changed tokens move",
    "Good use": "Dynamo-style ownership and client-routed cache pools",
  },
  {
    Scheme: "Rendezvous / highest random weight",
    Lookup: "O(N) scores, or optimized variants",
    "Membership change": "Only keys previously assigned to an added/removed node move",
    "Good use": "Small or medium node sets without ring maintenance",
  },
  {
    Scheme: "Fixed slots",
    Lookup: "O(1) slot calculation plus a slot map",
    "Membership change": "Selected slots move between nodes",
    "Good use": "Redis Cluster's 16,384-slot model; not a vnode ring",
  },
];

export const content: ConceptContent = {
  slug: "05-consistent-hashing",
  title,
  summary,
  order: 5,
  sections: [
    {
      type: "section-1",
      title: "1. The resize problem is key movement",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p>With <code>node = hash(key) mod N</code>, changing N changes the divisor. Nearly every key can map elsewhere. On a cache, that means a mass miss and a sudden origin load; on a database, it means copying most of the dataset.</p>
          <p>Consistent hashing makes ownership depend on relative positions that do not change when an unrelated node joins. Add one node and it takes selected ranges from existing owners. Remove one and its ranges go to other owners. The average fraction moved for one added node in a balanced N-node system is about <strong>1/(N+1)</strong> of keys; for one removed node it is about <strong>1/N</strong>. A single physical token can produce much worse skew, which is why virtual nodes matter.</p>
          <FormulaList
            items={[
              { label: "Modulo addition, N to N+1", formula: String.raw`\text{unchanged keys}\approx\frac{1}{N+1}` },
              { label: "Balanced ring addition", formula: String.raw`\text{moved keys}\approx\frac{K}{N+1}` },
            ]}
          />
          <p>For N=4, modulo typically retains only about one fifth of key assignments when moving to five buckets. A balanced ring instead gives the new node about one fifth. The exact result depends on hash values and token placement.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Ring lookup is successor search",
      icon: "⭕",
      content: (
        <div className="stack-md">
          <p>Hash node tokens and keys into one circular identifier space. A key belongs to the first token at or after its hash, wrapping to the first token when necessary. Store tokens in a sorted structure and use successor search.</p>
          <CodeBlock
            language="text"
            code={`tokens (sorted): A1=1000, B1=2500, A2=5000, C1=6000, B2=7500
key hash = 3000 -> successor A2=5000 -> physical node A
key hash = 9000 -> wrap to A1=1000 -> physical node A`}
          />
          <FlowList
            items={[
              { title: "Join.", children: "Publish new tokens. Each new token claims only the range between its predecessor and itself; transfer ownership before treating the new node as fully ready." },
              { title: "Leave.", children: "Successor ranges absorb the departed tokens. Replicas must already exist or be rebuilt, otherwise minimal remapping is not durability." },
              { title: "Route.", children: "Clients or coordinators use the same topology version. A stale ring can send writes to an old owner during transition." },
            ]}
          />
          <p>The lookup is O(log V) for V tokens, not O(log N) physical nodes. Hashing should be stable and well distributed, not cryptographic by default. Cassandra commonly uses Murmur3 partitioning; other systems use different hashes and ring widths.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Virtual nodes distribute ranges, not hot requests",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>A physical node receives many scattered tokens. Random token placement leaves uneven gaps; many tokens reduce the chance that one machine owns an unusually large share. More tokens also spread a failed node&apos;s ranges across more survivors instead of dumping everything onto one clockwise neighbor.</p>
          <ContentTable headers={["Scheme", "Lookup", "Membership change", "Good use"]} rows={placementRows} />
          <p>Vnode count is a tuning parameter, not a guarantee of &quot;100 to 200 is optimal.&quot; More tokens mean larger routing metadata and more transfer coordination. Weight token counts or range assignments for heterogeneous hardware. Some modern systems prefer deterministic balanced ranges rather than purely random tokens.</p>
          <p>Uniform keys per node does not imply uniform QPS or bytes. One viral key remains one ring position. Split its writes across logical subkeys when semantics permit, replicate read-only variants, cache locally, or coalesce requests. If a counter must be strongly serialized, salting changes its read and aggregation semantics rather than making contention disappear.</p>
          <p>Bound-load hashing is another option when cache nodes have sharply different load: divert selected requests from an overloaded primary to other candidates. That requires explicit consistency and capacity policy; the plain ring does not do it.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Replication walks past repeated physical nodes",
      icon: "🧬",
      content: (
        <div className="stack-md">
          <p>In a Dynamo-style store, the first successor is not enough. For replication factor R, walk clockwise until R <strong>distinct physical nodes</strong> are selected, skipping additional vnodes belonging to an already selected machine. Apply rack or zone constraints so one failure domain cannot hold every copy.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> uses this ownership to select a preference list. A coordinator can then request R read responses and W write acknowledgments from N replicas (N is replication factor there, not node count). Quorum overlap <code>R + W &gt; N</code> improves read-after-write visibility under its protocol assumptions; it does not make concurrent leaderless writes universally linearizable.</p>
          <p>During an outage, a sloppy quorum may write to a substitute outside the normal preference list and retain a hint for later handoff. This preserves availability but means the current ring alone cannot tell you where every newest copy resides. Read repair and anti-entropy remain necessary.</p>
          <p>A cache usually treats ownership as disposable: a miss repopulates from authority. A database treats it as a transfer protocol. Do not describe both as simply &quot;redirect to the next node.&quot;</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Rebalancing is a production write path",
      icon: "🚧",
      content: (
        <div className="stack-md">
          <p>Moving less data is not moving no data. Range streaming consumes source disk, destination disk, network, compaction, and live request capacity. Rate-limit it and measure the oldest pending range, not just the number of tokens transferred.</p>
          <p>A safe transition needs explicit ownership states. While the new owner is catching up, writes may need to go to both old and new owners, reads may fall back to the old range, and cleanup must wait until the new copy is complete. Otherwise &quot;atomic ring update&quot; hides a data-loss window.</p>
          <p>Clients also need coherent topology versions. A new node with an empty cache creates misses for its newly assigned keys even if no bytes migrate. Prewarming and request coalescing reduce the origin spike, as discussed in <Link prefetch={false} href="/system-design/problems/27-distributed-cache" className="content-internal-link">Distributed Cache</Link>.</p>
          <p>Rolling deploys and autoscaling can change membership repeatedly. Debounce unnecessary rebalances, avoid flapping nodes, and ensure data movement cannot start faster than it completes. During failure recovery, reserve capacity for rebuilding replicas rather than running every survivor at full utilization.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Do not use a ring to pin every connection",
      icon: "🔌",
      content: (
        <div className="stack-md">
          <p>Consistent hashing can route a user toward the same stateful gateway, but it does not make a TCP connection portable. If that gateway dies, the socket dies; another node cannot resume its kernel state. Recovery still needs heartbeat expiry, jittered reconnect, session registration, and durable history cursors.</p>
          <p>Long-lived connections also defeat the assumption that newly computed ownership quickly balances current load. Existing sockets stay put unless deliberately drained. New connections may distribute evenly while the old fleet remains hot.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">Real-Time Chat</Link> design therefore treats gateway routing and message durability separately. A registry finds active device sessions, Pub/Sub provides fast cross-gateway delivery, and persistent conversation sequences recover anything lost with a socket.</p>
          <p>Use ordinary <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">load balancing</Link> for stateless requests. Sticky hashing adds value only when local state or cache affinity saves enough work to justify its drain and failure behavior.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Pick the simplest mapping that survives churn",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>Use a vnode ring when range ownership and Dynamo-style preference lists fit the storage design. Consider rendezvous hashing when a modest node set and simple client implementation matter more than O(N) scoring. Use fixed slots when the chosen system already provides that protocol; Redis Cluster slots should not be mislabeled as a consistent-hash ring.</p>
          <p>Keep modulo for fixed bucket layouts or when an inexpensive full rehash is acceptable. Jump consistent hash is another minimal-movement option for ordered bucket numbers with little metadata, but its removal semantics and bucket model differ from arbitrary vnode membership.</p>
          <p>Whatever the scheme, specify membership distribution, ownership during transfer, replica placement, hot-key handling, and recovery. Those mechanisms—not the circular drawing—determine whether the cluster remains correct while nodes change. Broader key and query trade-offs are in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>.</p>
        </div>
      ),
    },
  ],
};
