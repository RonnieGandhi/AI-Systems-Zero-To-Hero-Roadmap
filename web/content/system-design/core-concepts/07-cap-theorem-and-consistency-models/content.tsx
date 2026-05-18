import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "CAP Theorem and Consistency Models";
export const summary = "CAP is the most frequently misunderstood concept in system design. Junior candidates quote 'choose two.' Senior candidates understand it's about partition be...";

const tableData_0 = [
  {
    "property": "**Consistency (C)**",
    "definition": "Every read sees the latest write (linearizability). All nodes agree on the same value at the same logical time.",
    "counter_example": "Reading a balance of \\$100 when the latest write was \\$150 (stale read)"
  },
  {
    "property": "**Availability (A)**",
    "definition": "Every request to a non-failing node receives a non-error response (not necessarily the latest data).",
    "counter_example": "The system returns \"503 Service Unavailable\" because it can't reach the primary"
  },
  {
    "property": "**Partition Tolerance (P)**",
    "definition": "The system continues operating despite arbitrary message loss between nodes.",
    "counter_example": "Two datacenters lose connectivity but users in each expect service"
  }
];

const tableData_1 = [
  {
    "model": "**Strict Serializability**",
    "guarantee": "Transactions appear to execute in a total order, consistent with real-time ordering",
    "when_to_use": "Financial ledgers, stock exchanges",
    "example_system": "Spanner, CockroachDB (serializable mode)"
  },
  {
    "model": "**Linearizability**",
    "guarantee": "Every read sees the latest write; operations appear instantaneous",
    "when_to_use": "Distributed locks, leader election, inventory decrement",
    "example_system": "etcd, ZooKeeper, DynamoDB (strong consistency mode)"
  },
  {
    "model": "**Sequential Consistency**",
    "guarantee": "Operations appear in program order, but no real-time guarantee",
    "when_to_use": "Less common; weaker than linearizability",
    "example_system": "Some older shared-memory systems"
  },
  {
    "model": "**Causal Consistency**",
    "guarantee": "Happens-before relationships preserved; concurrent operations can be seen in any order",
    "when_to_use": "Social media comments, collaborative editing",
    "example_system": "MongoDB (causal consistency sessions), DynamoDB"
  },
  {
    "model": "**Read-Your-Writes**",
    "guarantee": "User always sees their own recent writes (even if others don't)",
    "when_to_use": "User profile updates, shopping cart",
    "example_system": "MongoDB (primary read preference), DynamoDB (consistent read)"
  },
  {
    "model": "**Monotonic Reads**",
    "guarantee": "User never sees data go backwards in time (time only moves forward from their perspective)",
    "when_to_use": "Feeds, notifications",
    "example_system": "Most eventually consistent systems"
  },
  {
    "model": "**Eventual Consistency**",
    "guarantee": "If no new writes, eventually all replicas converge to the same value",
    "when_to_use": "View counts, like counts, analytics",
    "example_system": "Cassandra, DynamoDB (default), Riak"
  }
];

const tableData_2 = [
  {
    "system": "**Payment**",
    "strong_consistency": "Balance deduction, order creation",
    "eventual_consistency": "Transaction history display, receipt email"
  },
  {
    "system": "**Chat**",
    "strong_consistency": "Message write (the sender sees their own message)",
    "eventual_consistency": "Message delivery to other participants (acceptable at 200ms delay)"
  },
  {
    "system": "**Ride Hailing**",
    "strong_consistency": "Driver accepts trip (exactly-one assignment)",
    "eventual_consistency": "ETA display, driver location updates"
  },
  {
    "system": "**Social Feed**",
    "strong_consistency": "Post creation (author sees it immediately)",
    "eventual_consistency": "Follower news feeds (eventual is fine)"
  },
  {
    "system": "**Ecommerce**",
    "strong_consistency": "Inventory reservation, order placement",
    "eventual_consistency": "Product review count, \"people also bought\""
  }
];

const tableData_3 = [
  {
    "trap": "\"You choose two out of three\"",
    "why_it_kills_you": "CAP is about partition behavior; not a constant trade-off",
    "how_to_avoid": "Explain: \"During normal operation we have C+A. During partition we sacrifice one.\""
  },
  {
    "trap": "Treating eventual consistency as random",
    "why_it_kills_you": "It's not random — it's convergent with bounded staleness",
    "how_to_avoid": "Mention: \"Eventual consistency with a staleness bound of X seconds\""
  },
  {
    "trap": "Ignoring client-visible behavior",
    "why_it_kills_you": "\"We'll use AP\" — but what does the user see?",
    "how_to_avoid": "Describe: \"User A clicks post; User B sees it within 2 seconds. During partition, User B might not see it.\""
  },
  {
    "trap": "Not discussing quorum",
    "why_it_kills_you": "CAP is meaningless without read/write quorum values",
    "how_to_avoid": "Mention: \"W = 3, R = 2 gives us strong consistency (R+W > N). W = 1 gives better availability but eventually consistent reads.\""
  },
  {
    "trap": "Assuming one model for everything",
    "why_it_kills_you": "Same system needs different consistency for different operations",
    "how_to_avoid": "Per-feature consistency assignment"
  }
];

export const content: ConceptContent = {
  slug: "07-cap-theorem-and-consistency-models",
  title,
  summary,
  order: 7,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>CAP is the most frequently misunderstood concept in system design. Junior candidates quote "choose two." Senior candidates understand it's about partition behavior specifically. Staff candidates can map any feature to where it sits on the consistency spectrum and explain what end users experience during a partition. The question is never just about CAP — it's about your ability to reason about failure.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>CAP states: <strong>during a network partition</strong>, a distributed system must choose between consistency and availability. You cannot guarantee both simultaneously when the network is split.</p>
          <p><strong>The critical nuance</strong>: CAP is about partition behavior only. During normal operation (no partition), you CAN have both C and A.</p>
          <ContentTable headers={["Property","Definition","Counter-example"]} rows={tableData_0} />
          <p><strong>Why P is mandatory in practice</strong>: Networks fail. Between datacenters, between racks, between processes. You cannot "choose not to have partitions." Therefore, practical design is about CP vs AP — what do you sacrifice during a partition?</p>
          <h3>During a Partition: CP vs AP</h3>
          <p><strong>CP (Consistent + Partition-tolerant)</strong>:</p>
          <ul>
  <li>Sacrifice availability during partition</li>
  <li>Block writes until quorum is re-established</li>
  <li>Users may see errors or timeouts</li>
  <li>Example: HBase, ZooKeeper, etcd, MongoDB (strong consistency config)</li>
</ul>
          <p><strong>AP (Available + Partition-tolerant)</strong>:</p>
          <ul>
  <li>Sacrifice linearizability during partition</li>
  <li>Accept writes on both sides; reconcile later</li>
  <li>Users always get a response (potentially stale)</li>
  <li>Example: Cassandra (eventual), DynamoDB (eventual), Riak</li>
</ul>
          <h3>Consistency Models Spectrum (Beyond Binary CAP)</h3>
          <p>CAP is binary during partition. But consistency in practice is a spectrum of guarantees:</p>
          <ContentTable headers={["Model","Guarantee","When to Use","Example System"]} rows={tableData_1} />
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Not every feature in your system needs strong consistency. The skill is assigning different consistency levels to different operations:</p>
          <ContentTable headers={["System","Strong Consistency","Eventual Consistency"]} rows={tableData_2} />
          <h3>How to Discuss CAP in production environments</h3>
          <ol>
  <li><strong>Don't say "we'll choose AP/CP."</strong> That's too binary and shows shallow understanding.</li>
  <li><strong>Say</strong>: "During normal operation, we maintain both consistency and availability. During a partition, this specific subsystem will [choose CP/AP] because [user-visible impact]."</li>
  <li><strong>Give the user-facing consequence</strong>: "If the regions lose connectivity, users in one region won't see messages from the other region until the partition heals. However, each region remains fully operational for its local users. This is an acceptable degradation for a chat system."</li>
  <li><strong>Discuss the reconciliation strategy</strong>: "After the partition heals, we use last-write-wins with vector clocks for conflicting updates, or a CRDT-based approach for collaborative editing."</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_3} />
          <h3>Consistency in Practice: Quorum-Based Systems</h3>
          <p>In Dynamo-style eventually consistent stores, consistency is tunable:</p>
          <AsciiDiagram diagram={diagram1} />
          <p><strong>Practical quorums</strong>:</p>
          <ul>
  <li>R=1, W=N {"\u2192"} fast reads, slow writes (optimized for read-heavy)</li>
  <li>R=N, W=1 {"\u2192"} fast writes, slow reads (optimized for write-heavy)</li>
  <li>R=2, W=2 (N=3) {"\u2192"} balanced, strong consistency</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>KV Store</strong> (Problem 10): Tunable consistency via quorum reads/writes — the canonical CAP design problem</li>
  <li><strong>Payment Gateway</strong> (Problem 16): Strong consistency for ledger (CP), eventual for analytics (AP)</li>
  <li><strong>Chat</strong> (Problem 7): Message ordering (causal consistency), presence (eventual)</li>
  <li><strong>News Feed</strong> (Problem 6): Posts (read-your-writes), timeline rebuild (eventual)</li>
  <li><strong>Distributed Consensus</strong> (Problem 30): Linearizability required — this is the CP extreme</li>
  <li><strong>Google Docs</strong> (Problem 26): CRDTs provide eventual consistency with no conflicts</li>
  <li><strong>Blob Storage S3</strong> (Problem 15 Batch 2): Strong read-after-write for new objects (a well-known design milestone)</li>
  <li><strong>Uber</strong> (Problem 14): Trip assignment (strong consistency), driver location (eventual)</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>CAP applies DURING partition — not a constant trade-off all the time</li>
  <li>P is not optional in distributed systems (networks fail)</li>
  <li>Practical choice: CP (block until consistent) or AP (accept writes, reconcile later)</li>
  <li>Consistency is a SPECTRUM: linearizable {"\u2192"} causal {"\u2192"} read-your-writes {"\u2192"} eventual</li>
  <li>Different features need different consistency levels in the same system</li>
  <li>Tunable: \<code>R + W &gt; N\</code> = strong; \<code>R + W ≤ N\</code> = eventual</li>
  <li>Always describe what the USER sees during partition</li>
</ul>
        </div>
      ),
    },
  ],
};
