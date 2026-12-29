import type { ConceptContent } from "@/content/content-types";
import { ContentTable, FlowList, Formula, FormulaList } from "@/content/components";
import Link from "@/components/link";

export const title = "Client-Server vs Peer-to-Peer Architecture";
export const summary = "Place authority and bulk transfer independently. Central services fit state that needs governance; peers can carry verified bytes or small-group media when their networks and incentives cooperate.";

const topologyRows = [
  {
    Topology: "Client-server",
    State: "A service enforces the authoritative transition",
    "Dominant cost": "Server capacity and egress grow with delivered work",
    "Best fit": "Payments, inventory, accounts, moderation, durable APIs",
  },
  {
    Topology: "Tracker-assisted P2P",
    State: "Central metadata and policy; peer-held content",
    "Dominant cost": "Discovery, integrity checks, churn, and peer upload",
    "Best fit": "Large public or distributable files",
  },
  {
    Topology: "Full P2P mesh",
    State: "Every participant exchanges directly with the others",
    "Dominant cost": "Client upload and connection count grow with participants",
    "Best fit": "Very small real-time groups",
  },
  {
    Topology: "Server-assisted media",
    State: "Signaling is central; an SFU routes media without decoding it",
    "Dominant cost": "Forwarding bandwidth and receiver fan-out",
    "Best fit": "Interactive group calls",
  },
];

export const content: ConceptContent = {
  slug: "02-client-server-vs-peer-to-peer",
  title,
  summary,
  order: 2,
  sections: [
    {
      type: "section-1",
      title: "1. Separate the authority path from the byte path",
      icon: "🧭",
      content: (
        <div className="stack-md">
          <p>The useful question is not whether a system is &quot;decentralized.&quot; It is which operations need a trusted decision and which operations merely move data. A file&apos;s manifest, access policy, and content hashes can come from a service while verified pieces travel between peers. A payment cannot make that split: both its command and its balance transition need the ledger&apos;s authority.</p>
          <p>Centralization is not the same as a single physical server. A client-server control plane can be replicated, partitioned, and deployed in several regions. Peer-to-peer is not automatically fault tolerant either: losing the only seeder for a rare piece stalls that piece regardless of how many unrelated peers remain.</p>
          <ContentTable headers={["Topology", "State", "Dominant cost", "Best fit"]} rows={topologyRows} />
          <p>Start client-server for ordinary product APIs. Introduce a peer data path only after measuring origin egress, peer upload, relay fallback, and the security cost. A <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN</Link> often obtains most of the bandwidth benefit without exposing clients to swarm complexity.</p>
        </div>
      ),
    },
    {
      type: "section-2",
      title: "2. A swarm works only while every piece has supply",
      icon: "🧩",
      content: (
        <div className="stack-md">
          <p>The <Link prefetch={false} href="/system-design/problems/92-p2p-file-transfer-bittorrent" className="content-internal-link">P2P File Transfer</Link> design makes the mechanism concrete. Split a 4 GiB object into 2 MiB pieces: 2,048 verification units. A peer advertises a piece only after checking its hash; corrupt data is discarded and fetched elsewhere. Smaller 16 KiB block requests pipeline transfer inside a piece, but a hash failure still wastes the whole verification unit.</p>
          <FlowList
            items={[
              { title: "Discover.", children: "A tracker returns a compact peer sample quickly. Kademlia DHT lookup and peer exchange keep discovery alive through tracker failures and churn." },
              { title: "Diversify sources.", children: "Request different blocks from several peers, so one slow uplink does not determine the whole download." },
              { title: "Protect scarcity.", children: "Rarest-first scheduling obtains pieces held by few peers before those peers disappear. Strict sequential download can leave the swarm missing its tail." },
              { title: "Reciprocate.", children: "Tit-for-tat gives upload slots to useful peers, while an optimistic slot tests newcomers. Without this, free riders consume capacity they never replenish." },
            ]}
          />
          <p>Tracker cost is often overstated. At 10K peers announcing every 30 minutes, one swarm generates only about <strong>5.6 announces/s</strong>. Flash crowds, many swarms, and availability are stronger reasons to add a DHT than that steady-state request rate.</p>
        </div>
      ),
    },
    {
      type: "section-3",
      title: "3. Discovery is a routing problem, not a broadcast",
      icon: "🕸️",
      content: (
        <div className="stack-md">
          <p>Kademlia assigns node and content identifiers in the same key space and measures distance with XOR:</p>
          <Formula>{String.raw`d(x,y)=x\oplus y`}</Formula>
          <p>A lookup asks a few known nodes closest to the target. Each response supplies peers or closer contacts, so iterations approach the target in <strong>O(log N)</strong> routing steps rather than flooding the network. Stored peer records expire and are refreshed; there is no globally current roster.</p>
          <p>This is a different use of hashing from <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">consistent hashing</Link>. A cache ring chooses an owner for a key. Kademlia discovers contacts progressively closer to an identifier and tolerates incomplete, eventually consistent answers.</p>
          <p>Decentralized discovery enlarges the attack surface. Attackers can advertise unreachable peers or crowd routes with Sybil identities. Mix tracker, DHT, and peer-exchange sources, constrain suspicious address concentration, and authenticate the content rather than trusting peer claims. Piece hashes protect integrity only when their metadata is bound to a trusted info hash or obtained in an authenticated manifest.</p>
        </div>
      ),
    },
    {
      type: "section-4",
      title: "4. Group media breaks mesh upload before server relay does",
      icon: "📹",
      content: (
        <div className="stack-md">
          <p>Real-time media has a different bottleneck from file swarms. Pieces cannot arrive late, and each participant produces a continuous stream. In a full mesh, every sender uploads an independent copy to every other participant:</p>
          <FormulaList
            items={[
              { label: "Sender uplink in a mesh", formula: String.raw`B_{up}=(N-1)\times b` },
              { label: "Five-person example at 1.5 Mbps per stream", formula: String.raw`B_{up}=4\times1.5=6\ \mathrm{Mbps}` },
            ]}
          />
          <p>Simulcast can raise the actual encoded uplink further. Home connections therefore make mesh unattractive beyond a small group even before CPU and NAT problems are counted.</p>
          <p>The <Link prefetch={false} href="/system-design/problems/83-video-conferencing-zoom" className="content-internal-link">Video Conferencing</Link> design uses a selective forwarding unit (SFU): each client publishes to the server, which forwards encoded packets without decoding and compositing them. Receivers get appropriate quality layers. An MCU can reduce receiver streams by composing one layout, but pays decode/encode CPU and adds latency.</p>
          <p>The SFU is a centralized media relay, not a contradiction of peer-to-peer design. Use direct peer media for a two-party call when it works; move to an SFU when group size, recording, or network conditions justify it. Its NIC and encryption capacity still need explicit sizing.</p>
        </div>
      ),
    },
    {
      type: "section-5",
      title: "5. NAT makes the fallback path part of the architecture",
      icon: "🧱",
      content: (
        <div className="stack-md">
          <p>Two private addresses cannot simply open arbitrary inbound connections to each other. WebRTC uses ICE to try candidates: local addresses, server-reflexive addresses discovered through STUN, and relay addresses allocated by TURN. Connectivity checks choose a working pair.</p>
          <p>Symmetric NAT and firewalls that block UDP can defeat direct peer paths. TURN restores connectivity by relaying every media packet, which restores server bandwidth cost too. Relay capacity must be measured and provisioned; it is not a footnote. TURN over TCP or TLS can cross stricter networks but brings ordered retransmission and head-of-line delay back to loss-sensitive media.</p>
          <p>Native BitTorrent clients have another option: abandon an unreachable pair and use other peers, port mapping, or UDP hole punching. They do not normally relay bulk pieces through TURN. Browser-based WebTorrent does use WebRTC and therefore inherits STUN/TURN behavior.</p>
          <p>Signaling remains necessary even when media is direct. A service exchanges session descriptions, candidates, authentication, and membership. If signaling later fails, established media can continue while joins and controls stop—an example of separating planes rather than calling the entire product P2P.</p>
        </div>
      ),
    },
    {
      type: "section-6",
      title: "6. Untrusted peers change the correctness contract",
      icon: "🛡️",
      content: (
        <div className="stack-md">
          <p>A server-controlled response can rely on service-side authorization and schema validation. Peer-supplied data needs content-level verification and resource limits.</p>
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>Poisoning:</strong> verify every piece against authenticated metadata before sharing it. A failed combined-piece hash does not always identify which contributing peer cheated; isolate sources when attribution matters.</li>
            <li><strong>Hash weakness:</strong> legacy BitTorrent v1 uses SHA-1, which is no longer collision resistant. BitTorrent v2 uses SHA-256 Merkle trees, enabling block-level verification against a tree.</li>
            <li><strong>Privacy:</strong> direct peers learn network addresses. A relay hides the peer address from the other endpoint but makes the relay a trusted observer of connection metadata.</li>
            <li><strong>Authorization:</strong> a public content hash is not permission to download. Private distribution still needs expiring credentials, membership checks, and revocation outside the untrusted peer protocol.</li>
            <li><strong>Resource abuse:</strong> cap connections, queued blocks, metadata size, and announcements. Otherwise a malicious swarm can exhaust memory or turn discovery into an amplifier.</li>
          </ul>
          <p>Do not use P2P to evade audit or deletion requirements. If every peer may retain a piece forever, the product cannot honestly promise centrally enforced erasure.</p>
        </div>
      ),
    },
    {
      type: "section-7",
      title: "7. Choose by the expensive invariant",
      icon: "⚖️",
      content: (
        <div className="stack-md">
          <p>Keep commands, balances, bookings, and moderation decisions on an authoritative service. That service can scale through ordinary <Link prefetch={false} href="/system-design/core-concepts/08-replication-failover-and-leader-election" className="content-internal-link">replication and failover</Link>; peer replication does not remove the need to arbitrate conflicting writes.</p>
          <p>Consider peer transfer when all of these hold: the payload is large and repeatedly consumed, recipients can upload, integrity can be verified end to end, churn is tolerable, and fallback bandwidth is affordable. Rarest-first and reciprocity matter as much as the network topology.</p>
          <p>Choose an SFU instead of mesh for interactive groups, and choose a CDN instead of P2P when recipients are mostly passive viewers. For large audiences that can tolerate seconds of delay, segmented HTTP through a CDN is usually simpler than maintaining a low-latency media session per viewer.</p>
          <p>The resulting architecture is often deliberately mixed: central authentication and manifests, a CDN or web seed as reliable supply, peer exchange as an optimization, and a durable service for account state. The invariant decides what must remain centralized; the economics decide what may leave it.</p>
        </div>
      ),
    },
  ],
};
