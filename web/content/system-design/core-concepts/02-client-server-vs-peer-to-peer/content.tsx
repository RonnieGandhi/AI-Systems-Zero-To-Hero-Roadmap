import type { ConceptContent } from "@/content/content-types";
import { ContentTable, CodeBlock } from "@/content/components";

export const title = "Client-Server vs Peer-to-Peer Architecture";
export const summary = "evaluators want to see if you can select architecture based on workload, not dogma. The candidate who says 'everything is client-server' misses cost, resilie...";

const tableData_0 = [
  {
    "dimension": "**Control plane**",
    "client_server": "Centralized",
    "peer_to_peer": "Distributed",
    "hybrid": "Centralized trackers + P2P data"
  },
  {
    "dimension": "**Consistency**",
    "client_server": "Strong (single source of truth)",
    "peer_to_peer": "Eventual (anti-entropy/gossip)",
    "hybrid": "Tunable per operation"
  },
  {
    "dimension": "**Scalability cost**",
    "client_server": "Infrastructure-heavy (server farm)",
    "peer_to_peer": "Shared across peers (peer upload)",
    "hybrid": "Server for control, peers for bulk"
  },
  {
    "dimension": "**Security & trust**",
    "client_server": "Easier governance, ACLs, audit",
    "peer_to_peer": "Harder — peers may be malicious",
    "hybrid": "Server-verified chunks + P2P distribution"
  },
  {
    "dimension": "**NAT/firewall issues**",
    "client_server": "Minimal (outbound client connections)",
    "peer_to_peer": "Significant (needs STUN/TURN/relays)",
    "hybrid": "Relay as fallback for unreachable peers"
  },
  {
    "dimension": "**Latency (first byte)**",
    "client_server": "Server RTT",
    "peer_to_peer": "Depends on peer distance + discovery",
    "hybrid": "Server for bootstrap, peers for data"
  },
  {
    "dimension": "**Cost profile**",
    "client_server": "Linear with traffic",
    "peer_to_peer": "Sub-linear (peers absorb distribution)",
    "hybrid": "Fixed control cost + peer bandwidth"
  },
  {
    "dimension": "**Failure mode**",
    "client_server": "Server outage = system down",
    "peer_to_peer": "Partition-tolerant, graceful degradation",
    "hybrid": "Control plane down = no new joins"
  }
];

const tableData_1 = [
  {
    "system": "WhatsApp",
    "architecture": "Client-server (XMPP variant)",
    "why": "Message ordering, delivery guarantees, E2E encryption needs central relay"
  },
  {
    "system": "BitTorrent",
    "architecture": "P2P (tracker-assisted DHT)",
    "why": "File distribution cost, resilience to tracker failure"
  },
  {
    "system": "Zoom",
    "architecture": "Client-server (SFU-based)",
    "why": "Media server mixes/forwards streams; P2P-only fails for >2 participants"
  },
  {
    "system": "Spotify (initial)",
    "architecture": "P2P + server",
    "why": "Saved 85% bandwidth costs; moved to server-only as CDN costs dropped"
  },
  {
    "system": "Blockchain",
    "architecture": "P2P",
    "why": "Decentralized trust; no central authority required"
  },
  {
    "system": "CDN",
    "architecture": "Client-server (edge proxies)",
    "why": "Cache control, invalidation, geo-routing are centrally managed"
  },
  {
    "system": "Git",
    "architecture": "Hybrid (server for coordination, peer-to-peer file transfer via pack files on fetch)",
    "why": "Centralized source-of-truth repo, distributed clones"
  }
];

const tableData_2 = [
  {
    "trap": "Defaulting to client-server without analysis",
    "why_it_kills_you": "Shows you can't evaluate trade-offs",
    "how_to_avoid": "Walk through the 3-question framework"
  },
  {
    "trap": "Assuming P2P is always cheaper",
    "why_it_kills_you": "NAT traversal needs relay servers (~10% of peers); relay costs can match CDN",
    "how_to_avoid": "Mention relay fallback costs"
  },
  {
    "trap": "Ignoring incentive mechanisms",
    "why_it_kills_you": "P2P dies without peers contributing",
    "how_to_avoid": "Mention tit-for-tat, reputation, or BitTorrent's rarest-first"
  },
  {
    "trap": "Forgetting security",
    "why_it_kills_you": "Malicious peers inject bad data",
    "how_to_avoid": "Mention hash verification (Merkle), chunk signing, tracker trust"
  },
  {
    "trap": "No churn handling",
    "why_it_kills_you": "Peers come and go constantly",
    "how_to_avoid": "Mention DHT redundancy, piece rarity, redundant connections"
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
      title: "1. Architectural Significance & Core Principles",
      icon: "◎",
      content: (
        <div className="stack-md">
          <p>evaluators want to see if you can select architecture based on workload, not dogma. The candidate who says "everything is client-server" misses cost, resilience, and throughput trade-offs. The candidate who says "P2P is always better for file transfer" misses security, audit, and consistency requirements. The correct answer is always: "It depends on the control, consistency, and cost profile of the workload."</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. Core Architecture & Design Details",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>Ask these three questions in order:</p>
          <p><strong>1. Do you need centralized control?</strong> If you need strong consistency, auditing, access control, compliance — you need client-server (at minimum for the control plane, even if the data plane is P2P).</p>
          <p><strong>2. Is bandwidth cost a major driver?</strong> If you're serving large files (video, software updates, game assets) to millions of users, P2P can cut origin/CDN egress by 80%+. This is why BitTorrent, Skype (pre-Microsoft), and WebTorrent exist.</p>
          <p><strong>3. Can you tolerate eventual behavior?</strong> P2P systems are eventually convergent. You cannot guarantee ordering, freshness, or consistency across all peers simultaneously. If users can tolerate 2–5 seconds of staleness, P2P becomes viable.</p>
          <h3>Comparison Table</h3>
          <ContentTable headers={["Dimension","Client-Server","Peer-to-Peer","Hybrid"]} rows={tableData_0} />
          <h3>When to Use Each</h3>
          <h3>Use Client-Server When</h3>
          <ul>
  <li>Strong consistency or ACID semantics required (payments, ledgers, inventory)</li>
  <li>Access control and compliance matter (GDPR, HIPAA, PCI)</li>
  <li>Business logic must be centrally enforced (pricing, fraud rules, auth)</li>
  <li>Debugging and audit trails are non-negotiable</li>
</ul>
          <h3>Use P2P When</h3>
          <ul>
  <li>Large file distribution dominates (video, software updates, game patches)</li>
  <li>Bandwidth cost is a major concern at scale</li>
  <li>Best-effort availability is acceptable (not life-critical systems)</li>
  <li>Users are willing to contribute resources (tit-for-tat incentives)</li>
</ul>
          <h3>Use Hybrid (Centralized Control Plane + P2P Data Plane) When</h3>
          <ul>
  <li>You need content moderation or access control but want to offload bandwidth</li>
  <li>Users need discovery (tracker) but data transfer is large and cacheable</li>
  <li>You can serve a server-verified hash list while peers distribute chunks</li>
</ul>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Practical Real-World Implementations",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <ContentTable headers={["System","Architecture","Why"]} rows={tableData_1} />
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Key Technical Pitfalls & Gotchas",
      icon: "⚠️",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Trap","Why it kills you","How to avoid"]} rows={tableData_2} />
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
  <li><strong>P2P File Transfer</strong> (Problem 30 Batch 2): Core design — tracker, DHT, piece selection, incentive model</li>
  <li><strong>CDN</strong> (Problem 18): Why CDN is client-server, not P2P (cache control, invalidation, security)</li>
  <li><strong>Video Conferencing</strong> (Problem 17 Batch 2): Why SFU (server-based) beats mesh (P2P) for 25+ participants</li>
  <li><strong>Chat</strong> (Problem 7): Why WhatsApp is client-server, not P2P (message ordering, offline queue)</li>
  <li><strong>Live Streaming</strong> (Problem 10 Batch 2): Ingest is client-server; distribution might use P2P for cost</li>
  <li><strong>Blob Storage S3</strong> (Problem 15 Batch 2): Pure client-server — strong consistency needed</li>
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
  <li>Decision framework: control {"\u2192"} cost {"\u2192"} consistency {"\u2192"} choose</li>
  <li>P2P bandwidth scales with peers; server bandwidth scales with users</li>
  <li>Hybrid = centralized control plane + decentralized data plane</li>
  <li>P2P needs: discovery (DHT/tracker), integrity (Merkle/hash), incentives (tit-for-tat)</li>
  <li>Always mention NAT traversal cost (~10% relay) when proposing P2P</li>
</ul>
        </div>
      ),
    },
  ],
};
