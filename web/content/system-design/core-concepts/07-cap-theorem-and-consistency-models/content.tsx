import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "CAP Theorem & Consistency Models";
export const summary = "Translate each product invariant into a read/write contract. CAP constrains operation during a partition. linearizability, session guarantees, and conflict handling describe what clients observe the rest of the time.";

const contractRows = [
  {
    Contract: "Linearizable",
    "Client-visible rule": "Each operation takes effect at one point between its invocation and completion, in real-time order",
    "Where it earns its cost": "Lease ownership, seat reservation, balance checks",
    "What it does not solve": "A multi-step business workflow or an arbitrary client-side merge",
  },
  {
    Contract: "Sequential / causal",
    "Client-visible rule": "Preserve program order. causal models preserve dependencies while allowing unrelated concurrent operations to differ in order",
    "Where it earns its cost": "Conversation history, comments, collaborative operations",
    "What it does not solve": "Real-time freshness by itself. sequential consistency is weaker than linearizability",
  },
  {
    Contract: "Read-your-writes / monotonic reads",
    "Client-visible rule": "A session sees its own successful mutations and does not move backward to older values",
    "Where it earns its cost": "Profile edits, settings, a user reopening their own document",
    "What it does not solve": "Immediate visibility to other users or uniqueness across writers",
  },
  {
    Contract: "Eventual convergence",
    "Client-visible rule": "If updates stop and delivery/repair completes, replicas converge. there is no universal staleness deadline",
    "Where it earns its cost": "Search documents, counters that reconcile, derived feeds",
    "What it does not solve": "A correct merge rule, authorization, or prevention of over-selling",
  },
];

const operationRows = [
  {
    Operation: "Reserve the last seat",
    "Partition response": "Refuse or leave pending unless the authoritative owner can commit",
    Reason: "Two accepted reservations cannot be merged into one physical seat",
  },
  {
    Operation: "Add an item to a cart",
    "Partition response": "Accept independent versions and merge item sets or quantities using product rules",
    Reason: "Losing shopper intent is usually worse than a merge anomaly. a deleted item can reappear under naïve union",
  },
  {
    Operation: "Discover a changed product",
    "Partition response": "Serve the last indexed document and show backlog/freshness separately",
    Reason: "Search is derived state. checkout must re-read authoritative price and stock",
  },
  {
    Operation: "Register a lock owner",
    "Partition response": "Only the quorum-connected side advances ownership. the resource also checks a fencing token",
    Reason: "A paused old owner can outlive its lease and still attempt a write",
  },
];

export const content: ConceptContent = {
  slug: "07-cap-theorem-and-consistency-models",
  title,
  summary,
  order: 7,
  sections: [
    {
      type: "section-1",
      title: "1. Start with the invariant, not a database label",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <p>Consistency is a contract about operations, not a permanent property of a product badge. PostgreSQL can serve stale asynchronous-replica reads. a Dynamo-style store can request quorum responses without becoming generally linearizable. Ask what must never happen, then trace the exact read and write that enforce it.</p>
          <p>&ldquo;No double spend&rdquo. means the spend must atomically observe and update the authoritative balance under a suitable isolation protocol. Routing that check to a lagging replica defeats it. &ldquo;The shopper never loses an add&rdquo. points the other way: accept work on both sides of a partition and reconcile intent later. The same checkout can therefore be AP for cart edits, unavailable for final inventory reservation, and asynchronous for search.</p>
          <ContentTable headers={["Operation", "Partition response", "Reason"]} rows={operationRows} />
          <p>This is the useful CAP decision. Do not declare an entire architecture CP or AP and move on. identify the operation that becomes unavailable, the operation that may return old state, and the operation that can safely finish later.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. A partition exposes an impossible pair of promises",
      icon: "✂️",
      content: (
        <div className="stack-md">
          <p>Suppose replicas A and B cannot communicate. A client writes <code>x=2</code> to A. Before that update can reach B, another client reads B. If B returns <code>x=1</code>, the read is stale. If B must never return stale data, it cannot answer until communication recovers. No retry policy or extra replica changes that information gap.</p>
          <p>CAP&apos;s consistency condition is <strong>linearizability</strong>, not merely &ldquo;the copies eventually match.&rdquo. Its availability condition is a response for every request received by a non-failing node, not an attractive uptime percentage. Partition tolerance is the environment being assumed, not a third feature to toggle. Slow networks make the boundary operationally uncomfortable: a timeout cannot distinguish a crashed peer from a delayed one.</p>
          <p>PACELC adds the normal-operation question: when there is no partition, do you still wait for synchronous or remote coordination to obtain stronger consistency, or return sooner from local state? Cross-region synchronous commits put WAN delay on the write path. asynchronous regional replicas remove that wait but retain a nonzero recovery point.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/88-service-discovery" className="content-internal-link">Service Discovery</Link> design illustrates why both views matter. Raft protects registry mutations with a majority, while clients continue routing from cached instance lists when the registry loses quorum. The control-plane write is CP. the caller experience deliberately degrades to stale, locally available data.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Write the client contract more precisely than “strong” or “weak”",
      icon: "📜",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Contract", "Client-visible rule", "Where it earns its cost", "What it does not solve"]} rows={contractRows} />
          <p>Read-your-writes is often enough for a settings page. Store the write position returned by the primary, then route the next read to a replica that has applied at least that position. use a session token or primary fallback if that cannot be checked quickly. Sticky sessions alone are insufficient when connections migrate or a replica falls behind.</p>
          <p>Causal consistency is about dependencies, not wall-clock order. If reply B was written after seeing comment A, every reader should see A before B. Version vectors or dependency metadata can capture that relationship. A Lamport timestamp provides an order compatible with causality but cannot, by itself, prove two operations were concurrent.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/82-google-docs-collaborative-editing" className="content-internal-link">Collaborative Editing</Link> design separates these concerns: local echo feels immediate, one document owner orders operations, a quorum log makes acknowledged edits durable, and OT/CRDT rules make concurrent edits converge. &ldquo;Eventual consistency&rdquo. alone would specify none of those mechanisms.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Quorum overlap is arithmetic, not a linearizability certificate",
      icon: "🧮",
      content: (
        <div className="stack-md">
          <p>For a fixed set of N replicas, wait for W write acknowledgements and R read responses. With strict replica sets, the intersection inequality is straightforward:</p>
          <FormulaList items={[
            { label: "Nonempty read/write intersection", formula: String.raw`R+W>N\quad\Longrightarrow\quad |Q_R\cap Q_W|\ge R+W-N` },
            { label: "Common N=3 choice", formula: String.raw`R=2,\ W=2\quad\Longrightarrow\quad |Q_R\cap Q_W|\ge1` },
          ]} />
          <p>The shared replica can supply the newest version <strong>if the read protocol requests and compares versions correctly</strong>. This improves read-after-write visibility. it does not order concurrent operations in real time. A failed write may have reached some replicas without the client knowing, another writer may race the read, and replicas can apply responses at different times.</p>
          <p>Sloppy quorum changes another assumption. A substitute node can accept a write and hold a hint for an unavailable home replica. The W acknowledgements then need not come from the same fixed N-node set used by a later read, so the simple intersection proof no longer applies. Hinted handoff, read repair, and anti-entropy are still required.</p>
          <p>The repository&apos;s <Link prefetch={false} href="/system-design/problems/03-key-value-store" className="content-internal-link">Key-Value Store</Link> uses N=3, R=2, W=2 as one tunable Dynamo-style choice, not as a promise of universal linearizability. For a replicated state machine, stronger semantics instead come from quorum consensus, log ordering, leadership rules, and an appropriate read path.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Healing requires a conflict policy with product semantics",
      icon: "🩹",
      content: (
        <div className="stack-md">
          <FlowList items={[
            { title: "Detect history.", children: "Carry version metadata with the value. Dotted version vectors or vector clocks can distinguish an ancestor from concurrent siblings. wall-clock timestamps alone cannot." },
            { title: "Choose a merge.", children: "Replace a register, union a set, sum independent counter increments, or return siblings for application resolution. The merge must match what the user intended." },
            { title: "Repair every copy.", children: "Read repair handles touched keys. hinted handoff covers short replica absence. anti-entropy compares larger ranges and repairs missed or diverged state." },
            { title: "Keep authority checks live.", children: "A converged cached value must not override a newer authorization, price, stock, or deletion decision at the point of use." },
          ]} />
          <p>Last-write-wins is simple and bounded in metadata, but it deliberately discards a concurrent update. Clock skew can make the discarded value surprising. a hybrid logical clock improves timestamp ordering, not the business wisdom of discarding intent. Deletions need tombstones and retention long enough for repair, or an old replica can resurrect a value.</p>
          <p>A shopping-cart union is not universally safe either. If a user removes an item while another partitioned device adds it, the product must decide whether removal or addition wins. That decision is more useful than claiming the cart has &ldquo;eventual consistency&rdquo. and leaving the merge unspecified. The <Link prefetch={false} href="/system-design/problems/67-shopping-cart-system" className="content-internal-link">Shopping Cart</Link> design likewise defines explicit guest-cart merge semantics rather than treating Redis as the consistency answer.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Make degraded behavior observable and bounded",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>For every critical operation, record the failure response: reject, accept as pending, serve stale, or enqueue for later reconciliation. &ldquo;Available&rdquo. without that qualification hides whether a user received an old price, an uncommitted reservation, or a durable result.</p>
          <ul className="list-disc pl-4 space-y-1">
            <li><strong>Track actual lag:</strong> replica apply position and age, read-your-write violations, conflict/sibling counts, hinted-handoff backlog, and time since successful anti-entropy.</li>
            <li><strong>Bound derived state:</strong> TTLs or freshness SLIs limit exposure but do not create a consistency guarantee. Fail closed when stale authorization would disclose data.</li>
            <li><strong>Do not equate durability with freshness:</strong> a quorum write can preserve an acknowledged edit while a follower still returns an older view. Synchronous replication and linearizable reads are separate decisions.</li>
            <li><strong>Test the ambiguous case:</strong> a timeout may conceal a committed write. Retry with the same idempotency key and reconcile from recorded state rather than issuing a new logical operation.</li>
          </ul>
          <p>Use <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">Replication and Leader Election</Link> to design the ownership and recovery path, and <Link prefetch={false} href="/system-design/core-concepts/42-transaction-isolation-and-mvcc" className="content-internal-link">Transaction Isolation and MVCC</Link> for anomalies inside one database. Those mechanisms answer different questions from CAP.</p>
        </div>
      ),
    },
  ],
};
