import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { diagram1 } from "./ascii";

export const title = "Client-Server vs Peer-to-Peer Architecture";
export const summary = "Workloads drive architecture: centralized governance demands Client-Server, while massive bulk data distribution at sub-linear cost favors Peer-to-Peer.";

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
    "hybrid": "Control is fixed; bulk is P2P shared"
  }
];

const tableUsage = [
  {
    "system": "WhatsApp Messaging",
    "architecture": "Client-Server (XMPP Protocol)",
    "why": "Message ordering, offline queue, and delivery receipts require centralized relays."
  },
  {
    "system": "BitTorrent Downloads",
    "architecture": "Hybrid (Tracker-assisted P2P)",
    "why": "Eliminates server egress costs by letting peer swarms distribute file chunks directly."
  },
  {
    "system": "Zoom Video Calls",
    "architecture": "Client-Server (SFU-based)",
    "why": "Central Selective Forwarding Units mix streams; P2P mesh fails with >3 participants."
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
          <div className="p-4 rounded-xl border border-line bg-panel flex flex-col gap-3">
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">What:</span>
              <p className="text-sm mt-1">Centralized client-server topologies (where clients query a master host) vs decentralized peer networks (where nodes collaborate directly as equals).</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Primary purpose:</span>
              <p className="text-sm mt-1">Balancing central data governance and consistency against bulk bandwidth cost efficiency and network resilience.</p>
            </div>
            <div>
              <span className="text-xs font-bold tracking-wider uppercase text-accent font-mono">Usually used for:</span>
              <p className="text-sm mt-1">Large media distribution networks, real-time communications, and centralized application gateways.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">👑 Single Point of Governance</span>
              <p className="text-xs mt-1">Client-Server is ideal when you need strong consistency, immediate audit trails, and strict schema compliance.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">🌾 Decentralized Swarm Scale</span>
              <p className="text-xs mt-1">Peer-to-Peer is ideal when bandwidth dominates cost, and users are willing to share local upstream upload capacity.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel">
              <span className="text-xs font-bold text-accent-2 font-mono">⚖️ Hybrid Coordinator</span>
              <p className="text-xs mt-1">Centralize the metadata registry (tracker server) for security, but orchestrate data transfer directly P2P between peers.</p>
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
              <span className="text-xs font-bold text-accent-2 font-mono">Needed When:</span>
              <p className="text-xs mt-1">Designing ultra-high egress networks (e.g. game patch downloads or video chunking) or masterless cluster states.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-accent">
              <span className="text-xs font-bold text-accent font-mono">Avoids:</span>
              <p className="text-xs mt-1">Massive cloud egress billing charges, server network interface saturations, and single-point-of-failure outages.</p>
            </div>
            <div className="p-3 rounded-lg border border-line bg-panel border-l-4 border-l-blue-400">
              <span className="text-xs font-bold text-blue-400 font-mono">Optimizes For:</span>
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
          <p className="text-sm">Client-Server relies on centralized routing hosts; Peer-to-Peer routes data directly across neighboring node links:</p>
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
          <ul className="list-disc pl-4 space-y-1 text-sm">
            <li><strong>The Architectural Comparison Matrix</strong>: Comparing the structural dimensions:</li>
          </ul>
          <ContentTable headers={["Dimension", "Client-Server", "Peer-to-Peer", "Hybrid Topology"]} rows={tableDataComparison} />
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
            <span className="text-sm font-bold text-accent">🧱 NAT Traversal blockades (STUN/TURN relays)</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> Peers sit behind home routers and firewalls (symmetric NATs) which block direct inbound socket connections, preventing P2P transfers.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Implement **STUN** servers to discover public IPs, and fall back to public **TURN** relay servers when peer-to-peer direct paths are fully blocked (~10% of connections).</p>
          </div>

          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent">☠️ The Leech Starvation Trap</span>
            <p className="text-xs text-muted mt-1 mb-2"><strong>Problem:</strong> In pure P2P networks, if consumers download chunks without uploading back, the network runs out of available seeds and completely starves.</p>
            <p className="text-xs"><strong>Mitigation:</strong> Deploy game-theory incentives like BitTorrent's **Tit-for-Tat** algorithm (throttle download bandwidth for peers that refuse to upload).</p>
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
          <div className="p-4 rounded-xl border border-line bg-panel">
            <span className="text-sm font-bold text-accent-2 block mb-2">🎯 Think Peer-to-Peer When:</span>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>You are designing massive bulk distribution networks (e.g., distributing 100 GB game updates to 10M concurrent users).</li>
              <li>You require absolute masterless partition-tolerance where any node crash must not affect remaining operations.</li>
              <li>You want to offload high-volume edge streaming bandwidth from central host budgets to customer nodes.</li>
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
            <li><strong>Gossip Membership Protocol</strong>: Managing decentralized cluster status.</li>
            <li><strong>CDN & Edge Delivery</strong>: High-scale centralized edge proxies caching content.</li>
            <li><strong>Consistent Hashing</strong>: Dynamic peer mapping inside DHT networks.</li>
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
          <h3>Decentralized Discovery via DHT (Kademlia)</h3>
          <p className="text-sm">To eliminate the centralized Tracker Server entirely, advanced P2P networks use a **Distributed Hash Table (DHT)** like Kademlia:</p>
          <ol className="list-decimal pl-4 text-xs space-y-1">
            <li>Both peers and file hashes are mapped to a shared 160-bit integer key space.</li>
            <li>Distance between keys is calculated using the **XOR metric** ($d(x,y) = x \oplus y$).</li>
            <li>Peers store routing tables containing contacts to neighbors at varying XOR distances.</li>
            <li>To find a file chunk, peers query neighbors closer and closer to the file's hash in $O(\log N)$ hops.</li>
          </ol>
          <p className="text-sm">This enables fully autonomous, censorship-resistant file sharing without any central registry database.</p>
        </div>
      )
    }
  ]
};
