import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1, diagram2 } from "./ascii";

export const title = "Consistent Hashing";
export const summary = "Consistent hashing minimizes data remapping when scaling node pools, making it the bedrock of elastic distributed caches and databases.";

const tableVnodes = [
  {
    "vnodes": "Low (10 vNodes)",
    "distribution": "Uneven (Hotspots likely)",
    "memory": "Minimal (< 1 KB per server)",
    "rebalance": "Ultra-fast"
  },
  {
    "vnodes": "Optimal (100–200 vNodes)",
    "distribution": "Near-Uniform (Skew < 5%)",
    "memory": "Small (A few KB per server)",
    "rebalance": "Highly manageable"
  },
  {
    "vnodes": "High (500+ vNodes)",
    "distribution": "Flawlessly Uniform",
    "memory": "Larger (Megabytes at scale)",
    "rebalance": "Slower update times"
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Elastic Scaling** (adding or removing a node only remaps 1/N of total keys)",
    "cost": "**Memory Lookup Overhead** (must traverse a sorted hash ring array in O(log S) time)"
  },
  {
    "benefit": "**Load Balancing via vNodes** (distributes keys uniformly even with low physical server counts)",
    "cost": "**Rebalance Overhead** (moving data on node changes still incurs disk/network migration IO)"
  }
];

const tableUsage = [
  {
    "problem": "Consistent Distributed Cache",
    "usage": "Routing cache keys across Memcached/Redis nodes to avoid full invalidation on restarts"
  },
  {
    "problem": "Stateful WebSocket Connections",
    "usage": "Directing user chat sockets statefully to the exact same gateway server with minimum disconnects"
  },
  {
    "problem": "DynamoDB / Cassandra Sharding",
    "usage": "Deciding which database partition owns which primary key hash clockwise"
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
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">Consistent hashing is a specialized hashing topology where resizing the server partition array only requires remapping 1/N of the keys on average.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Preventing massive data rebalancing cascades and cache invalidation storms when nodes scale up or down.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Distributed caches, DynamoDB-style databases, and stateful reverse proxies.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-2",
      title: "2. Core Mental Model",
      icon: "🧠",
      content: (
        <div className="stack-md">
          <p className="text-sm text-muted mb-2">How should I think about this inside system architectures?</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⭕ The Shared Ring Space</p>
              <p className="text-xs mt-1">Map both physical servers and keys onto the exact same circular hash ring (from 0 to 2^64 - 1).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧭 Clockwise Ownership</p>
              <p className="text-xs mt-1">A key is assigned to the first server encountered moving clockwise. Removing a node only shifts its immediate segment.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🎭 Virtual Node Spans</p>
              <p className="text-xs mt-1">Deploy 100-200 virtual points per physical machine to distribute keys uniformly across the ring.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-3",
      title: "3. Why It Matters in HLD",
      icon: "🎯",
      content: (
        <div className="stack-md">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Node membership changes frequently due to auto-scaling, spots, rolling deploys, or hardware crashes.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Naive modulo rebalancing (hash(key) % N) which remaps almost 100% of keys whenever N changes, crashing downstream DBs.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Minimal network rebalance blast radius, elastic scaling velocity, and predictable routing latencies.</p>
            </div>
          </div>
        </div>
      )
    },
    {
      type: "section-4",
      title: "4. Architecture & Data Flow",
      icon: "🗺️",
      content: (
        <div className="stack-md">
          <p className="text-sm">In a consistent hashing topology, keys and servers are mapped to the same circular hash ring. Keys route to the nearest clockwise server:</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>Virtual Nodes (vNodes) Allocation</h3>
          <p className="text-sm">To prevent hashing hotspots, physical servers map to multiple scattered points on the ring:</p>
          <AsciiDiagram diagram={diagram2} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Minimal Key Remapping</strong>: Only 1/N of keys migrate on average when scaling out by one node.</li>
            <li><strong>vNode Scaling Matrix</strong>: Adjusting virtual nodes balances key distribution against lookup map memory overhead:</li>
          </ul>
          <ContentTable headers={["V (Virtual Nodes)", "Distribution", "Memory", "Rebalance Cost"]} rows={tableVnodes} />
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Benefit", "Cost"]} rows={tableTradeoffs} />
        </div>
      )
    },
    {
      type: "section-7",
      title: "7. Failure / Bottleneck Awareness",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔥 The Celebrity Hotspot Problem</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Consistent hashing maps key ranges clockwise, but if a single key (e.g. <code>celebrity_tweet_100</code>) receives 100,000 QPS, it completely crushes its destination broker regardless of virtual node uniformity.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement application-level local caches, or add random query salting suffixes to replicate hot keys across multiple ring positions.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🛑 Rebalance Network Saturation</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Even though consistent hashing limits data migration to 1/N, scaling out massive Cassandra clusters can still trigger gigabytes of network migration data at line rate, choking production requests.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement strict rate-limited and phased background data rebalancing throttles.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-8",
      title: "8. Common HLD Usage",
      icon: "💼",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Problem", "Usage"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Consistent Hashing When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing dynamic distributed key-value stores (e.g. Cassandra, DynamoDB).</li>
              <li>You must scale stateless or stateful websocket gateway arrays behind reverse proxies.</li>
              <li>You want to dynamically scale distributed cache node clusters without completely invalidating current entries.</li>
            </ul>
          </div>
        </div>
      )
    },
    {
      type: "section-10",
      title: "10. Related Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Sharding & Database Partitioning</strong>: The physical separation of data sets.</li>
            <li><strong>LSM-Tree Storage Engines</strong>: Heavy sharding keys structure.</li>
            <li><strong>Gossip Membership Protocol</strong>: Decentralized coordination of node ring positions.</li>
          </ul>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Why Modulo Hashing Fails First</h3>
          <p className="text-sm">The naive approach maps key K to server <strong>hash(K) mod N</strong>. It works until N changes. Add one cache node (N=4 → N=5) and roughly <strong>80% of keys remap</strong> to different servers — a cache stampede and thundering herd on the database. Remove a failed node and the same catastrophe repeats in reverse.</p>
          <p className="text-sm">Consistent hashing exists because elastic infrastructure <strong>changes N constantly</strong> — auto-scaling, rolling deploys, spot instance preemption. With a hash ring, adding or removing one physical node remaps only about <strong>1/N</strong> of keys on average. That is the entire reason interviewers expect you to graduate from modulo to a ring when discussing distributed caches or Dynamo-style partitions.</p>

          <h3>Hash Ring Array Search Mechanics</h3>
          <p className="text-sm">In production systems (e.g., Libketama, Cassandra), the hash ring is represented in memory as a sorted array of virtual node hashes mapped to physical server addresses. When a request arrives with key K:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Calculate the hash value of the key: h = xxHash(K).</li>
            <li>Execute a Binary Search (O(log V) where V = N * vNodes) over the sorted ring array to find the first vNode hash greater than or equal to h.</li>
            <li>If no vNode hash is greater than h, wrap around and select the first element in the array (index 0).</li>
          </ol>
          <h3>Non-Cryptographic Hashing Efficiency</h3>
          <p className="text-sm">Never use heavy cryptographic hash functions like SHA-256 or MD5 for key routing on the ring. Consistent hashing is CPU bound. Production systems select ultra-fast, high-distribution non-cryptographic hashes like **Murmur3** or **xxHash** to execute routing lookups in under 10 nanoseconds.</p>
        </div>
      )
    }
  ]
};
