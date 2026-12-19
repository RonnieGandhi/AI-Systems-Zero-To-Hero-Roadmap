import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1, diagram2 } from "./ascii";

export const title = "Consistent Hashing";
export const summary = "Consistent hashing limits key movement when nodes join or leave, which is why distributed caches and Dynamo-style databases rely on a hash ring instead of modulo.";

const tableVnodes = [
  {
    "vnodes": "Low (10 vNodes)",
    "distribution": "Uneven (Hotspots likely)",
    "memory": "Minimal (well under 1 KB per server)",
    "rebalance": "Few, large ranges move per change"
  },
  {
    "vnodes": "Optimal (100–200 vNodes)",
    "distribution": "Near-Uniform (std dev about 7 to 10%)",
    "memory": "Small (A few KB per server)",
    "rebalance": "Highly manageable"
  },
  {
    "vnodes": "High (500+ vNodes)",
    "distribution": "Tighter (std dev about 4% at 500, shrinking as 1/sqrt(V))",
    "memory": "Larger (megabytes across a ring of thousands of servers)",
    "rebalance": "Many small ranges move, so ring updates take longer"
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Elastic Scaling** (adding or removing a node only remaps about 1/N of total keys)",
    "cost": "**Memory Lookup Overhead** (must traverse a sorted hash ring array in O(log V) time, where V is the total number of virtual nodes)"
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
    "problem": "Dynamo-style Stores (Cassandra, Riak)",
    "usage": "Deciding which node owns which primary key hash clockwise on a token ring, as in the original Dynamo paper"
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
          <p className="text-sm mb-3">When you&apos;re sharding a cache in an interview, you&apos;ll reach for consistent hashing because naive modulo remaps almost every key every time you add a node. It&apos;s the go-to answer for elastic distributed caches and Dynamo-style partitions.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">A hashing topology where resizing the server partition array only requires remapping 1/N of the keys on average, instead of nearly all of them.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Prevent massive data rebalancing cascades and cache invalidation storms when nodes scale up or down.</p>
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
          <p className="text-sm text-muted mb-2">Picture servers and keys on the same ring where ownership moves clockwise, so only a slice of keys shifts when membership changes:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⭕ The Shared Ring Space</p>
              <p className="text-xs mt-1">Map both physical servers and keys onto the exact same circular hash ring (from 0 to 2^64 minus 1).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🧭 Clockwise Ownership</p>
              <p className="text-xs mt-1">A key is assigned to the first server encountered moving clockwise. Removing a node only shifts its immediate segment.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🎭 Virtual Node Spans</p>
              <p className="text-xs mt-1">Deploy 100-200 virtual points per physical machine to even out key distribution across the ring (load std dev falls roughly as 1/sqrt(V)).</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Many candidates start with <code>hash(key) % N</code>. If the interviewer nods but asks what happens when you scale from 10 to 11 nodes, that&apos;s your cue to draw a ring and mention virtual nodes. Follow up with hot-key mitigation, because the ring alone does not solve celebrity traffic.</p>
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
          <p className="text-sm mb-2">Consistent hashing matters the moment node membership becomes elastic, whether from auto-scaling, rolling deploys, or spot preemption. We frame it around three lenses:</p>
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
          <p className="text-sm">Narrate the ring as an interview walkthrough. <strong>Step 1 (map the ring):</strong> hash both servers and keys onto the same 0 to 2^64 space. <strong>Step 2 (clockwise ownership):</strong> a key belongs to the first server encountered moving clockwise. <strong>Step 3 (node join):</strong> adding a server only steals the segment immediately before it on the ring, so about 1/N keys move. <strong>Step 4 (node leave):</strong> the next clockwise server absorbs the departed node&apos;s segment. <strong>Step 5 (virtual nodes):</strong> scatter 100 to 200 vNodes per physical machine so load stays uniform even with few servers.</p>
          <AsciiDiagram diagram={diagram1} />
          
          <h3>Virtual Nodes (vNodes) Allocation</h3>
          <p className="text-sm">To prevent hashing hotspots, physical servers map to multiple scattered points on the ring:</p>
          <AsciiDiagram diagram={diagram2} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">When they ask what happens scaling from 10 to 11 nodes with modulo, say that modulo remaps about 10/11 (roughly 91%) of keys, then draw the ring and say only about 1/11 of keys move. Then mention vNodes and hot-key mitigation, because the ring alone does not solve celebrity traffic.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">These numbers are what we cite when the interviewer asks about rebalance cost and memory overhead:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>Minimal Key Remapping</strong>: Only 1/N of keys migrate on average when scaling out by one node.</li>
            <li>Virtual node count trades memory for uniform key distribution on the ring:</li>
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
          <p className="text-sm mb-2">The ring solves remapping, but it does not solve every distributed problem. We state the trade-off:</p>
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
          <p className="text-sm mb-2">Consistent hashing does not eliminate hot keys or rebalance I/O, so we volunteer these mitigations:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🔥 Hot Key on One Ring Segment</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Even with uniform vNodes, a single hot key (e.g. <code>celebrity_tweet_100</code>) can concentrate all its traffic on one node.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Local caches on the hot path, or replicate the key under salted suffixes so reads spread across multiple ring positions.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🛑 Rebalance Traffic Spikes</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Adding a node still moves about 1/N of the data, and at Cassandra scale that can be gigabytes of background transfer competing with live traffic.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Rate-limit and phase rebalancing; run during low-traffic windows where possible.</p>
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
          <p className="text-sm mb-2">Name the ring when the problem involves elastic cache pools or Dynamo-style partitions:</p>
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
          <p className="text-sm mb-2">Draw a hash ring when membership changes frequently and naive modulo would remap everything:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Consistent Hashing When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing dynamic distributed key-value stores (e.g. Cassandra, Riak, or anything modeled on the Dynamo paper).</li>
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
          <p className="text-sm">The ring connects to sharding, load balancing, and gossip membership, so expect cross-questions across all three. The physical placement of keys across distributed nodes is the subject of <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link>, which often uses a ring under the hood. Steering connections across an elastic pool of cache nodes is what <Link prefetch={false} href="/system-design/core-concepts/14-load-balancing-algorithms" className="content-internal-link">Load Balancing Algorithms</Link> handles, and the decentralized way nodes agree on each other&apos;s ring positions comes from the <Link prefetch={false} href="/system-design/core-concepts/28-gossip-protocol" className="content-internal-link">Gossip Protocol</Link>.</p>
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
          <p className="text-sm">The naive approach maps key K to server <strong>hash(K) mod N</strong>. It works until N changes. Add one cache node, moving from N=4 to N=5, and roughly <strong>80% of keys remap</strong> to different servers, which triggers a cache stampede and a thundering herd on the database. Remove a failed node and the same catastrophe repeats in reverse.</p>
          <p className="text-sm">Consistent hashing exists because elastic infrastructure <strong>changes N constantly</strong> through auto-scaling, rolling deploys, and spot instance preemption. With a hash ring, adding or removing one physical node remaps only about <strong>1/N</strong> of keys on average. That is the entire reason interviewers expect you to graduate from modulo to a ring when discussing distributed caches or Dynamo-style partitions.</p>

          <h3>Hash Ring Array Search Mechanics</h3>
          <p className="text-sm">In production systems (e.g., Libketama, Cassandra), the hash ring is represented in memory as a sorted array of virtual node hashes mapped to physical server addresses. When a request arrives with key K:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Calculate the hash value of the key: h = xxHash(K).</li>
            <li>Execute a Binary Search (O(log V) where V = N * vNodes) over the sorted ring array to find the first vNode hash greater than or equal to h.</li>
            <li>If no vNode hash is greater than h, wrap around and select the first element in the array (index 0).</li>
          </ol>
          <h3>Non-Cryptographic Hashing Efficiency</h3>
          <p className="text-sm">Key routing does not need cryptographic strength, only a well-mixed, fast hash. Some older clients (Libketama uses MD5) pay for a heavier hash, but modern systems favor non-cryptographic hashes like <strong>Murmur3</strong> (Cassandra&apos;s default partitioner) or <strong>xxHash</strong>, which keep the per-request hash cost tiny compared with the network hop.</p>
          <p className="text-sm"><strong>Rendezvous (Highest-Random-Weight) hashing</strong> is an alternative when you want minimal key movement without maintaining a sorted ring: score each server as <code>hash(server, key)</code> and pick the highest score. Lookup is O(N) across servers but much simpler than vNode ring maintenance, which makes it common in small-to-medium cache clusters.</p>
        </div>
      )
    }
  ]
};
