import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2 } from "./ascii";

export const title = "Consistent Hashing";
export const summary = "Consistent hashing is the standard answer to: 'What happens when you add or remove a node?' If you default to \\hash(key) % N\\, you'll remap nearly ALL keys o...";

const tableData_0 = [
  {
    "v__virtual_nodes": "Low (10)",
    "distribution": "Uneven; hotspots",
    "memory_per_lookup_table": "Small",
    "rebalance_cost": "Faster"
  },
  {
    "v__virtual_nodes": "High (150)",
    "distribution": "Near-uniform",
    "memory_per_lookup_table": "Larger",
    "rebalance_cost": "More entries to update"
  },
  {
    "v__virtual_nodes": "Optimal range",
    "distribution": "100–200",
    "memory_per_lookup_table": "A few KB per entry",
    "rebalance_cost": "Acceptable"
  }
];

const tableData_1 = [
  {
    "trap": "Stopping at \\`hash(key) % N\\`",
    "why_it_kills_you": "This is the naive version — you've already failed",
    "how_to_avoid": "Lead with the % N problem, then present consistent hashing as the fix"
  },
  {
    "trap": "Forgetting vNodes",
    "why_it_kills_you": "Without vNodes, distribution is terrible and you'll get called out",
    "how_to_avoid": "Always say \"with 100–200 virtual nodes per physical server\""
  },
  {
    "trap": "Claiming it solves hot keys",
    "why_it_kills_you": "It doesn't — hot key mitigation is a separate problem",
    "how_to_avoid": "Explicitly say \"for hot keys, we need application-level solutions like local caching or shard splitting\""
  },
  {
    "trap": "No migration throttling",
    "why_it_kills_you": "Even 10% data movement at line rate = network saturation",
    "how_to_avoid": "Mention \"rate-limited migration\""
  },
  {
    "trap": "Not mentioning hash function",
    "why_it_kills_you": "Which hash? CRC32, MD5, SHA-256?",
    "how_to_avoid": "Say \"a fast non-cryptographic hash like xxHash or Murmur3 — distribution matters, not collision resistance\""
  }
];

export const content: ConceptContent = {
  slug: "05-consistent-hashing",
  title,
  summary,
  order: 5,
  sections: [
    {
      type: "section-1",
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>Consistent hashing is the standard answer to: "What happens when you add or remove a node?" If you default to \<code>hash(key) % N\</code>, you'll remap nearly ALL keys on every node change. this is critical to analyze whether you think about rebalancing blast radius — a fundamental distributed systems concern.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p><strong>Problem</strong>: You have N servers storing key-value pairs. You hash the key and do \<code>hash(key) % N\</code> to pick a server. When N changes (server added or removed), \<code>% N\</code> changes for nearly every key {"\u2192"} massive data migration.</p>
          <p><strong>Solution</strong>: Place both servers AND keys on the same hash ring (0 to 2^64-1). Map a key to the NEXT server clockwise on the ring. When a server is added/removed, only keys between that server and its predecessor remap.</p>
          <p><strong>Concrete example</strong>:</p>
          <AsciiDiagram diagram={diagram1} />
          <p>Only ~1/N of keys move on average when a node changes, vs nearly ALL with modulo.</p>
          <h3>Virtual Nodes (vNodes): The Distribution Fix</h3>
          <p>Without virtual nodes, the basic algorithm has a critical flaw: hash distribution is lumpy. If servers map to unevenly spaced points on the ring, some servers get disproportionately more keys than others.</p>
          <p><strong>Solution</strong>: Instead of placing 1 point per server, place V virtual points per server (typically V = 100–150).</p>
          <AsciiDiagram diagram={diagram2} />
          <p>Each vNode is a "mini responsibility zone" on the ring. With V = 100, a single server gets 100 tiny, scattered zones. The distribution approaches uniform.</p>
          <p><strong>Trade-offs</strong>:</p>
          <ContentTable headers={["V (virtual nodes)","Distribution","Memory per lookup table","Rebalance cost"]} rows={tableData_0} />
          <h3>Consistent Hashing + Replication</h3>
          <p>To store data on R replicas:</p>
          <ul>
  <li>Map key to its primary node (first clockwise from key's hash).</li>
  <li>Store replicas on the next R-1 distinct physical nodes clockwise.</li>
  <li>When a node fails, the next clockwise nodes already have the data.</li>
</ul>
          <p>This pattern appears in Dynamo-style KV stores, Cassandra, and Riak.</p>
          <h3>When to Use / When Not to Use</h3>
          <p><strong>Use consistent hashing when</strong>:</p>
          <ul>
  <li>Node pool changes frequently (auto-scaling, spot instances, rolling deploys)</li>
  <li>You need minimum data movement on topology changes</li>
  <li>You're building a distributed cache, KV store, or partition router</li>
  <li>You want to minimize rebalance network cost</li>
</ul>
          <p><strong>Avoid consistent hashing when</strong>:</p>
          <ul>
  <li>Cluster is tiny and static (3–5 nodes never change) — simple modulo is fine</li>
  <li>You need strict range-ordered scans (range partitioning works better)</li>
  <li>A centralized partition table (like HDFS NameNode) is simpler and acceptable</li>
  <li>Hot key skew is your bottleneck (consistent hashing does not solve hot keys)</li>
</ul>
          <h3>Consistent Hashing Does NOT Solve</h3>
          <ul>
  <li><strong>Hot keys</strong>: If key "celebrity_tweet_123" gets 1M QPS, consistent hashing routes it to one server regardless of the algorithm.</li>
  <li><strong>Heterogeneous hardware</strong>: If one server has 4× the capacity, basic consistent hashing gives it the same share. Use weighted vNodes.</li>
  <li><strong>Data migration speed</strong>: Even if only 10% of keys move, moving them at line rate can saturate the network. You need throttled migration.</li>
</ul>
          <h3>How to Explain This in production environments</h3>
          <ol>
  <li>"The fundamental problem is...": \<code>hash(key) % N\</code> remaps nearly all keys when N changes.</li>
  <li>Draw the ring: Place ~5 servers and ~10 keys on a ring to show the concept.</li>
  <li>Mention vNodes: "In practice, each server has 100–200 virtual nodes for distribution balance."</li>
  <li>Add replication: "We store replicas on the next R clockwise physical nodes."</li>
  <li>Mention limitations: "Consistent hashing does not handle hot keys. A celebrity key still needs application-level hot-key mitigation."</li>
  <li>Tie to the problem: "In this URL Shortener, we'd use consistent hashing to distribute shortened URLs across cache nodes so that adding cache nodes doesn't invalidate the entire cache."</li>
</ol>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_1} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ul>
  <li><strong>KV Store</strong> (Problem 10): Partition assignment and replication placement</li>
  <li><strong>Distributed Cache</strong> (Problem 3): Cache node membership and hot-key-aware placement</li>
  <li><strong>CDN</strong> (Problem 18): Origin shielding — which edge node talks to which origin server</li>
  <li><strong>Load Balancer</strong> (Problem 31): Sticky sessions with minimal disruption on backend changes</li>
  <li><strong>Message Broker / Kafka</strong> (Problem 5): Producer partition assignment (Kafka uses consistent hashing internally for partition-to-broker mapping)</li>
  <li><strong>Chat</strong> (Problem 7): WebSocket session routing to maintain sticky connections</li>
  <li><strong>Blob Storage S3</strong> (Problem 15 Batch 2): Metadata partition routing across storage nodes</li>
  <li><strong>Rate Limiter</strong> (Problem 2): Sharding rate limit counters across Redis nodes</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. Key Takeaways & Core Concepts Summary",
      icon: "⏱️",
      content: (
        <div className="stack-md">
          <ul>
  <li>Problem: \<code>hash(key) % N\</code> remaps nearly everything when N changes</li>
  <li>Solution: Ring-based mapping — key maps to next clockwise server</li>
  <li>vNodes: 100–200 per physical server for near-uniform distribution</li>
  <li>Replication: Store on next R clockwise physical nodes</li>
  <li>Data movement: ~1/N of keys on average (vs ~all with modulo)</li>
  <li>DOES NOT solve: hot keys, heterogeneous hardware, migration speed</li>
  <li>Hash function: fast, non-cryptographic (xxHash/Murmur3)</li>
  <li>Always mention: "rate-limited phased migration" for rebalancing</li>
</ul>
        </div>
      ),
    },
  ],
};
