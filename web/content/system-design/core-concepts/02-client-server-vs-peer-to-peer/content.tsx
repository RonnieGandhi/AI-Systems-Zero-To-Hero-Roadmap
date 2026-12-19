import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { diagram1 } from "./ascii";

export const title = "Client-Server vs Peer-to-Peer Architecture";
export const summary = "Choose client-server when you need centralized control and strong consistency. Choose peer-to-peer when bulk distribution cost matters more than a single source of truth.";

const tableDataComparison = [
  {
    "dimension": "Control Plane",
    "client_server": "Strictly Centralized",
    "peer_to_peer": "Fully Decentralized",
    "hybrid": "Centralized trackers + P2P data"
  },
  {
    "dimension": "Consistency Model",
    "client_server": "Strong (Single source of truth)",
    "peer_to_peer": "Eventual (Gossip anti-entropy)",
    "hybrid": "Tunable per chunk / operation"
  },
  {
    "dimension": "Network Egress Cost",
    "client_server": "Linear with traffic volume",
    "peer_to_peer": "Sub-linear (Peers upload data)",
    "hybrid": "Control stays fixed while bulk data is shared P2P"
  }
];

const tableUsage = [
  {
    "system": "WhatsApp Messaging",
    "architecture": "Client-Server (custom XMPP-derived protocol)",
    "why": "Message ordering, offline queue, and delivery receipts require centralized relays."
  },
  {
    "system": "Stripe Payments API",
    "architecture": "Client-Server (REST)",
    "why": "Ledger authority, idempotency keys, and PCI audit trails demand a single trusted origin."
  },
  {
    "system": "BitTorrent Downloads",
    "architecture": "Hybrid (Tracker-assisted P2P)",
    "why": "Eliminates server egress costs by letting peer swarms distribute file chunks directly."
  },
  {
    "system": "Windows Update Delivery Optimization",
    "architecture": "Hybrid (CDN + P2P delivery)",
    "why": "A central service supplies the update manifest and content hashes while devices can share chunks with nearby peers to cut origin egress on large updates."
  },
  {
    "system": "Zoom Video Calls",
    "architecture": "Client-Server (SFU-style media routing)",
    "why": "Central Selective Forwarding Units receive one upstream per participant and forward it to the others without decoding, whereas a full P2P mesh needs every client to upload a separate copy to every other client, which breaks down beyond a handful of participants."
  }
];

const tableTradeoffs = [
  {
    "benefit": "**Centralized Client-Server Auditing** (trivial to enforce access controls, compliance rules, and single-source-of-truth states)",
    "cost": "**Infrastructure Egress Bills** (paying for all data delivery bandwidth, leading to multi-million dollar hosting expenses)"
  },
  {
    "benefit": "**Decentralized Peer Uploads** (nodes absorb the bulk of bandwidth costs, scaling throughput naturally as peer count grows)",
    "cost": "**Malicious Peer Risks** (peers can inject corrupted chunks, spoof trackers, or leak IP addresses)"
  }
];

export const content: ConceptContent = {
  slug: "02-client-server-vs-peer-to-peer",
  title,
  summary,
  order: 2,
  sections: [
    {
      type: "section-1",
      title: "1. What It Is",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-3">When an interviewer asks how you&apos;d distribute a large file or handle real-time media, you&apos;re really choosing who owns state and who pays for egress. Client-server and P2P are the two poles, and most production systems land somewhere in between.</p>
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <p className="text-xs font-bold mt-1">What:</p>
              <p className="text-sm mt-1">In client-server, clients talk to a central host that owns state. In peer-to-peer, nodes act as equals and exchange data directly without a mandatory master.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Primary purpose:</p>
              <p className="text-sm mt-1">Let you trade centralized governance and consistency against bandwidth cost and resilience when no single coordinator can carry all traffic.</p>
            </div>
            <div>
              <p className="text-xs font-bold mt-1">Usually used for:</p>
              <p className="text-sm mt-1">Large media distribution, real-time communication topologies, and centralized API gateways, often as a hybrid that pairs a tracker with a P2P data plane.</p>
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
          <p className="text-sm text-muted mb-2">We let the workload pick the topology, and we do not default to P2P just because it sounds modern:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">👑 Single Point of Governance</p>
              <p className="text-xs mt-1">Client-server fits when you need strong consistency, audit trails, and schema enforcement from one authority.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">🌾 Decentralized Swarm Scale</p>
              <p className="text-xs mt-1">P2P fits when egress cost dominates and peers can contribute upload bandwidth (large software updates, file swarms).</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <p className="text-xs font-bold mt-1">⚖️ Hybrid Coordinator</p>
              <p className="text-xs mt-1">Centralize metadata (tracker, DHT bootstrap) for discovery, but move bytes peer-to-peer to avoid origin egress bills.</p>
            </div>
          </div>
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Pure P2P sounds elegant until you need audit logs, access control, or guaranteed delivery. If the prompt involves payments or user accounts, start with client-server and only add P2P for the data plane if egress cost is the bottleneck.</p>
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
          <p className="text-sm mb-2">Topology is not an aesthetic choice. It determines who owns consistency, who pays egress, and how hard failover becomes. We use three lenses to justify our pick:</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent-2">
              <p className="text-xs font-bold mt-1">Needed When:</p>
              <p className="text-xs mt-1">Designing ultra-high egress networks (e.g. large software update downloads or video chunking) or masterless cluster states.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <p className="text-xs font-bold mt-1">Avoids:</p>
              <p className="text-xs mt-1">Massive cloud egress billing charges, server network interface saturations, and single-point-of-failure outages.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <p className="text-xs font-bold mt-1">Optimizes For:</p>
              <p className="text-xs mt-1">Bandwidth scale efficiency, failover partition tolerance, and network-level distribution speed.</p>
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
          <p className="text-sm">Narrate the diagram as two parallel interview paths. <strong>Client-server path:</strong> every request routes through central hosts, which gives easy governance and predictable latency while the origin pays all egress. <strong>P2P path:</strong> a discovery step (a tracker or a DHT) maps peers, then bytes flow on direct links, so origin egress drops but control weakens. <strong>Hybrid path:</strong> centralize metadata and auth while you decentralize the bulk transfer. Say which path your prompt needs before you start drawing boxes.</p>
          <AsciiDiagram diagram={diagram1} />
        </div>
      )
    },
    {
      type: "section-5",
      title: "5. Key Characteristics",
      icon: "📋",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Once we pick a topology, we compare dimensions side by side, because interviewers expect us to articulate why client-server or P2P wins for this workload:</p>
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li>Client-server, P2P, and hybrid topologies differ on control, consistency, and egress cost:</li>
          </ul>
          <ContentTable headers={["Dimension", "Client-Server", "Peer-to-Peer", "Hybrid Topology"]} rows={tableDataComparison} />
        
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-3">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">If you draw P2P for a payment or booking system, expect pushback. Lead with client-server for the control plane and only add P2P to the data plane when egress cost is the stated bottleneck.</p>
          </div>
        </div>
      )
    },
    {
      type: "section-6",
      title: "6. Strategic Tradeoffs",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">Neither topology is free. We state what we gain and what we give up:</p>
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
          <p className="text-sm mb-2">P2P interviews almost always pivot to these failure modes, so we bring them up proactively:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">🧱 NAT Traversal (STUN/TURN)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Home routers and symmetric NATs block inbound connections, so two peers often cannot open a direct socket.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Use STUN to discover public endpoints, and fall back to TURN relay servers when direct paths fail. The share of connections that need a relay varies by network mix, but it is large enough that you must budget for TURN bandwidth.</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ Leech Starvation</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> If downloaders never upload, the swarm runs out of seeds and new downloads stall.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Incentivize reciprocity. BitTorrent&apos;s tit-for-tat strategy throttles peers that refuse to upload.</p>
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
          <p className="text-sm mb-2">Production systems rarely pick pure topologies. These examples show how real teams blend control with bandwidth economics:</p>
          <ContentTable headers={["System", "Topology Selection", "Architectural Rationale"]} rows={tableUsage} />
        </div>
      )
    },
    {
      type: "section-9",
      title: "9. Decision Signals",
      icon: "🚦",
      content: (
        <div className="stack-md">
          <p className="text-sm mb-2">We default to client-server unless the prompt has a clear signal for decentralization. Use these checklists to decide:</p>
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Stay Client-Server When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You need a single source of truth, such as ledgers, inventory counts, booking seats, or auth sessions where conflicting writes are catastrophic.</li>
              <li>Compliance, audit trails, or access control must be enforced centrally, as in payments, healthcare records, and enterprise SaaS.</li>
              <li>Payloads are small and egress cost is manageable, so most mobile APIs and CRUD backends never justify P2P complexity.</li>
              <li>Clients cannot reliably reach each other because of symmetric NAT or mobile networks, and TURN relay costs would erase the P2P savings anyway.</li>
              <li>Strong ordering or exactly-once semantics matter more than bandwidth savings, as in chat, notifications, and collaborative editing.</li>
            </ul>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel mt-3">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Peer-to-Peer When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing massive bulk distribution networks (e.g., distributing 100 GB game updates to 10M concurrent users).</li>
              <li>You require masterless partition tolerance where any node crash must not block remaining operations.</li>
              <li>Origin egress is the dominant cost and peers can contribute upload bandwidth without compromising integrity checks at a central tracker.</li>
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
          <p className="text-sm">Topology choices connect to discovery, caching, and key routing, so these are the threads to follow when the interviewer pushes deeper. The decentralized membership used in P2P swarms is exactly what the <Link prefetch={false} href="/system-design/core-concepts/28-gossip-protocol" className="content-internal-link">Gossip Protocol</Link> provides when there is no central registry to track who is alive. When you want to keep a central origin but still need global read scale, <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link> gives you centralized edge caching without a full P2P data plane. And the stable key placement that lets a DHT or a distributed cache ring survive node churn is the job of <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">Consistent Hashing</Link>.</p>
        </div>
      )
    },
    {
      type: "section-11",
      title: "11. Deep Dive (Optional)",
      icon: "🤿",
      content: (
        <div className="stack-md">
          <h3>Decentralized Discovery via DHT (Kademlia)</h3>
          <p className="text-sm">To remove the centralized tracker, P2P networks use a <strong>Distributed Hash Table (DHT)</strong> such as Kademlia:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Both peers and file hashes are mapped to a shared 160-bit integer key space.</li>
            <li>Distance between keys is calculated using the XOR metric: d(x,y) = x ⊕ y.</li>
            <li>Peers store routing tables containing contacts to neighbors at varying XOR distances.</li>
            <li>To find a file chunk, peers query neighbors closer and closer to the file's hash in O(log N) hops.</li>
          </ol>
          <p className="text-sm">This enables file lookup without a central registry, at the cost of more complex routing and weaker governance than client-server.</p>
        </div>
      )
    }
  ]
};
