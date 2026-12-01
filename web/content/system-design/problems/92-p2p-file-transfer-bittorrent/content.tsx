import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import Link from "@/components/link";

const capacityRows = [
  { metric: "File size", calculation: "Given (assumption documented in value)", value: "4 GB (typical movie)" },
  { metric: "Piece size", calculation: "Given (assumption documented in value)", value: "2 MB resulting in 2,000 pieces" },
  { metric: "Peers in swarm", calculation: "Given (assumption documented in value)", value: "10,000" },
  { metric: "Seeders (have complete file)", calculation: "Given (assumption documented in value)", value: "2,000" },
  { metric: "Leechers (downloading)", calculation: "Given (assumption documented in value)", value: "8,000" },
  { metric: "Per-peer upload capacity", calculation: "Given (assumption documented in value)", value: "1 Mbps avg" },
  { metric: "Total swarm upload capacity", calculation: "10,000 x 1 Mbps", value: "10 Gbps" },
  { metric: "Download time (single peer, 10 Mbps)", calculation: "4 GB / 10 Mbps", value: "~53 min" },
  { metric: "Download time (full swarm)", calculation: "4 GB / 10 Gbps aggregate upload", value: "~5 min at equilibrium" },
];

const rarestFirst = `Problem: If every peer downloads piece 1 first, piece 1 becomes abundant
while rare pieces risk permanent unavailability if the originating seeder departs.

Rarest-first strategy:
  1. Track which pieces each connected peer advertises via bitfield and have messages.
  2. Compute the aggregate availability count for each piece across all active peer connections.
  3. Prioritize downloading the piece with the lowest global availability first.
  4. Bootstrap exception: the first few pieces are selected uniformly at random to acquire uploadable data quickly.

Concrete priority example:
  Piece 1: Available across 50 peers -> Low priority
  Piece 42: Available from only 2 peers -> High priority (download immediately)
  Piece 99: Available from only 1 peer -> Critical priority
  
  If the single peer serving piece 99 disconnects, that piece is lost and the swarm cannot complete.`;

const titForTat = `Problem: Free-riding leechers who consume swarm download bandwidth without uploading degrade performance.

Solution: Tit-for-tat reciprocating choking algorithm
  1. Every 10 seconds, unchoke the top 4 peers ranked by their upload rate to this node.
  2. Every 30 seconds, perform optimistic unchoking: select 1 random peer to evaluate its upload capacity.
  3. All other connected peers remain choked, meaning this node will not upload blocks to them.

Algorithmic outcome:
  - High-bandwidth uploaders receive reciprocal high-bandwidth downloads.
  - Non-contributing or throttled peers experience severely restricted download speeds.
  - Newly joined peers bootstrap successfully through the optimistic unchoke rotation.
  - Reaches a Nash equilibrium where mutual uploading maximizes aggregate swarm health.`;

const dhtLookup = `Kademlia XOR Routing Example:
  Local Node A ID: 01101001
  Target Info Hash: 01100011
  Initial XOR Distance: 01101001 XOR 01100011 = 00001010 (decimal 10)

Iteration 1:
  Select alpha=3 closest known routing contacts to target info hash.
  Dispatch parallel find_node(01100011) RPC queries over UDP.

Iteration 2:
  Nearest responding peer returns its own closest known contacts:
    [01100001, 01100010, 01100100]
  Distance evaluation: 01100010 XOR 01100011 = 00000001 (distance = 1, closer match).
  Dispatch follow-up find_node queries to these refined contacts.

Iteration 3:
  Node 01100010 responds directly with target contact [01100011].
  Issue get_peers(info_hash) to retrieve the active swarm peer IP list.

Theoretical hops: O(log2 N), yielding at most ~23 hops across 10M nodes.
Practical traversal: Resolves in 4 to 8 hops in real-world swarms.`;

const chokingAlgorithm = `Connection state machine per peer connection tracks 4 flags:
  am_choking:      This node is currently choking the remote peer (not uploading)
  am_interested:   This node is interested in pieces held by the remote peer
  peer_choking:    The remote peer is choking this node (not uploading to us)
  peer_interested: The remote peer is interested in pieces held by this node

Evaluation cycles:
  1. Connection established -> Bitfield exchanged -> Evaluate every 10 seconds.
  2. Rank all interested peers by incoming upload speed to us -> Unchoke top 4 bidders.
  3. Every 30 seconds: Optimistically unchoke 1 random peer to discover prospective high-speed seeders.

Seeder operational policy:
  Seeders possess all pieces and do not receive uploaded data.
  Instead, seeders rank interested peers by their download speeds to maximize distribution rate.`;

const wireProtocol = `Peer handshake over TCP:
  <pstrlen=19><pstr="BitTorrent protocol"><reserved=8 bytes>
  <info_hash=20 bytes><peer_id=20 bytes>

Core wire protocol messages:
  choke          -> Notifies peer that this node will not fulfill data requests.
  unchoke        -> Notifies peer that data transfers are now permitted.
  interested     -> Expresses desire for pieces advertised in peer's bitfield.
  not interested -> Declares that the peer possesses no needed pieces.
  have           -> Broadcasts completion of a specific piece index.
  bitfield       -> Transmits initial bitmap of all completed pieces.
  request        -> Solicits a 16 KB sub-piece block (piece index, byte offset, length).
  piece          -> Delivers raw binary payload corresponding to a requested block.`;

const pieceSizeTradeoff = `Small piece size (256 KB):
  - Finer granularity enables superior rarest-first distribution across early swarm stages.
  - Faster initial piece completion unlocks earlier reciprocal upload capability.
  - Minimal bandwidth wasted if a single piece fails SHA-1 checksum verification.
  - Cost: larger .torrent metadata files and increased disk seek overhead on spinning media.

Large piece size (4 MB):
  - Compact .torrent metadata file with minimal protocol header overhead.
  - Superior sequential disk I/O performance on modern NVMe and storage arrays.
  - Cost: slower initial piece completion delays entering the tit-for-tat upload pool.
  - Substantial bandwidth penalty if a 4 MB payload fails SHA-1 hash validation.

Industry standard: 256 KB to 2 MB, dynamically selected based on overall file size.`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "92-p2p-file-transfer-bittorrent",
  quickCard: {
    kind: "hld",
    archetype: "A swarm where every downloader also uploads, so capacity grows with demand. Rarest-first pieces, tit-for-tat choking and DHT discovery make it hold together.",
    decisions: [
      { choice: "2 MB pieces, each verified with SHA-1", why: "A 4 GB file becomes 2,000 pieces. Corrupt ones are discarded and re-requested elsewhere, and repeat offenders are blacklisted." },
      { choice: "Rarest-first piece selection", why: "Fetching pieces held by the fewest peers keeps the last pieces from vanishing when their only seeder leaves." },
      { choice: "Tit-for-tat choking with optimistic unchoke", why: "Unchoke the top 4 uploaders every 10 seconds and 1 random peer every 30, so free-riders starve and newcomers bootstrap." },
      { choice: "Tracker to bootstrap, Kademlia DHT to scale", why: "XOR routing resolves in 4 to 8 hops in practice and removes the tracker as a single point of failure." },
      { choice: "STUN hole punching with TURN relay fallback", why: "About 60% of consumer peers sit behind NAT. TURN covers the symmetric NAT cases where punching fails." },
    ],
    numbers: [
      { label: "pieces for 4 GB at 2 MB each", value: "2,000" },
      { label: "aggregate swarm upload", value: "10 Gbps" },
      { label: "download time, one peer at 10 Mbps", value: "~53 min" },
      { label: "download time, full swarm", value: "~5 min at equilibrium" },
    ],
    failures: [
      { what: "Swarm dies when every seeder leaves", fix: "Run super-seeding on the original seeds, add incentive bonuses, or fall back to HTTP web seeds." },
      { what: "Free-riders soak up swarm bandwidth", fix: "Enforce strict choking, cut unchoke slots, and drop leechers that upload nothing after 5 minutes." },
      { what: "NAT traversal failures spike TURN relay load", fix: "Add TURN relay nodes, require uTP transport, and prefer IPv6 peering where available." },
    ],
    followUps: [
      "A swarm grows to 100K peers and tracker queries saturate. How do you move discovery off the tracker?",
      "How does a magnet link find peers and metadata when no `.torrent` file exists?",
      "Why is a 4 MB piece size worse than 256 KB for early swarm health, and what size do you pick?",
    ],
  },
  category: "infrastructure",
  difficulty: "hard",
  companies: ["BitTorrent", "Netflix", "Spotify", "Valve"],
  relatedConcepts: ["02-client-server-vs-peer-to-peer", "05-consistent-hashing", "27-merkle-tree", "28-gossip-protocol"],
  seniorDepth: {
    "slug": "92-p2p-file-transfer-bittorrent",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "2 MB pieces, SHA-1 hash per piece. Rarest-first selection. Tracker for peer discovery.",
      "arch50": "10K peer swarm, 4 GB file, 10 Gbps aggregate upload. Tit-for-tat choking.",
      "arch75": "DHT decentralized discovery, NAT traversal (STUN/TURN), optimistic unchoking."
    },
    "preamble": {
      "prompt": "Design a BitTorrent-style P2P file transfer system distributing a 4 GB file across a 10,000-peer swarm with 2 MB pieces, achieving download in ~5 minutes via rarest-first piece selection.",
      "clarifyingQuestions": [
        { "question": "Centralized tracker or fully decentralized DHT?", "why": "A centralized tracker is simpler but introduces a single point of failure, whereas DHT scales infinitely at the expense of slight discovery latency." },
        { "question": "How to handle free-riders who download but never upload?", "why": "Tit-for-tat choking starves uncooperative leechers while optimistic unchoking discovers capable new contributors." },
        { "question": "NAT traversal strategy for peers behind firewalls?", "why": "Approximately 60% of consumer peers operate behind NAT, necessitating STUN hole-punching with TURN relay fallback." },
        { "question": "Piece size trade-off: 256 KB vs 2 MB vs 4 MB?", "why": "A 4 GB file divided into 2 MB chunks yields 2,000 pieces, balancing rarest-first scheduling granularity against metadata footprint." }
      ],
      "inScope": [
        "Piece selection (rarest first)",
        "Peer discovery (DHT/tracker)",
        "Tit-for-tat incentive",
        "NAT traversal (STUN/TURN)",
        "Swarm management",
        "Capacity estimation with shown math"
      ],
      "outOfScope": [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      "assumptions": [
        "4 GB file, 2 MB pieces resulting in 2,000 pieces per torrent",
        "10,000 peers per swarm (2,000 seeders, 8,000 leechers) with 1 Mbps average upload per peer",
        "10 Gbps aggregate swarm upload capacity, enabling ~5 minute download completion at equilibrium"
      ]
    },
    "probes": [
      { "question": "How would you design Piece selection (rarest first)?", "answer": "The core invariant is that every piece must replicate rapidly across the swarm to prevent data starvation. Each client monitors piece availability across its connected peers and prioritizes requesting the rarest pieces first. A 4 GB file split into 2 MB chunks produces 2,000 pieces. Rarest-first prevents the last-piece problem where the final surviving chunks lack active seeders, whereas naive random selection leaves rare pieces stranded and stalls up to 10% of downloads.", "level": "senior" },
      { "question": "How would you design peer discovery (DHT/tracker)?", "answer": "Peers must discover swarm members without requiring continuous central server coordination. A centralized tracker maintains in-memory peer lists keyed by info hash and serves random subsets of active IPs. In trackerless deployments, a Kademlia Distributed Hash Table enables decentralized lookups using XOR distance metrics. Production clients adopt a hybrid architecture, querying trackers for rapid bootstrapping and relying on DHT for resilience and scale.", "level": "senior" },
      { "question": "How would you design tit-for-tat incentive?", "answer": "Contributing upload bandwidth must directly correlate with download throughput to discourage free-riding. Each peer ranks connected leechers by incoming transfer rate and unchokes only the top 4 uploaders every 10 seconds. To prevent deadlock and discover new bandwidth, the node optimistically unchokes 1 random peer every 30 seconds. Leechers who upload nothing are choked, ensuring the 10 Gbps swarm capacity remains self-sustaining.", "level": "senior" },
      { "question": "How would you design NAT traversal (STUN/TURN)?", "answer": "Peers situated behind residential firewalls must establish direct TCP or UDP connections. STUN discovers external public IP and port mappings, enabling simultaneous UDP hole punching with a 60% to 80% success rate. For restrictive symmetric NAT topologies, TURN relays provide guaranteed fallback transmission. In addition, the micro Transport Protocol (uTP) runs over UDP to implement congestion control that yields automatically to competing home traffic.", "level": "staff" },
      { "question": "How would you design swarm management?", "answer": "Swarm health improves endogenously as participating downloaders transition into uploaders. Trackers monitor seeder-to-leecher ratios, while clients initiate endgame mode when less than 5% of the file remains by requesting missing blocks from all unchoked peers in parallel. Each 2 MB chunk is validated against its SHA-1 hash before marking completion. With 2,000 seeders contributing 1 Mbps each, the swarm sustains 2 Gbps of dedicated seeding bandwidth.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Tracker server query saturation. Having 100K peers per swarm announcing every 30 seconds generates over 3,300 requests per second per active torrent. The remediation shifts swarm discovery to the Kademlia DHT, retains trackers solely for cold bootstrapping, and enforces client-side peer list caching with alerts configured if tracker response latencies exceed 100ms.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Centralized Download", "description": "Single HTTP server serves file. No P2P. Bandwidth limited to server capacity.", "components": ["HTTP file server", "CDN distribution"], "trigger": "Popular file overwhelms server bandwidth" },
      { "phase": "Phase 2: Tracker-Based P2P", "description": "BitTorrent protocol with tracker, rarest-first, tit-for-tat. 2 MB pieces with SHA-1.", "components": ["Tracker server", "Peer wire protocol", "Piece management", "Choking algorithm"], "trigger": "Tracker becomes bottleneck or single point of failure" },
      { "phase": "Phase 3: Decentralized Swarm", "description": "DHT peer discovery, uTP congestion control, NAT traversal. 10K peer swarms.", "components": ["Kademlia DHT", "STUN/TURN NAT traversal", "uTP protocol", "Endgame mode"], "trigger": "Tracker censorship or need for trackerless operation" }
    ],
    "operational": {
      "slos": [
        { "metric": "Download completion rate", "target": "> 95% of started downloads", "rationale": "Swarm health is evaluated by overall successful download completion percentages." },
        { "metric": "Time to first byte", "target": "< 5 seconds after torrent add", "rationale": "Encompasses initial peer discovery and first validated piece download." },
        { "metric": "Upload/download ratio per peer", "target": "> 0.8 average", "rationale": "Tit-for-tat incentives require reciprocal contribution for swarm viability." },
        { "metric": "Piece integrity", "target": "100% SHA-1 verified", "rationale": "Corrupted or poisoned pieces must be discarded and re-downloaded immediately." }
      ],
      "incidents": [
        { "scenario": "Swarm dies (all seeders leave)", "detection": "Active seeder count drops to 0 and incomplete downloads stall above 90%.", "mitigation": "Activate super-seeding mode on original seed nodes, provide incentive bonuses, or fall back to HTTP web seeds." },
        { "scenario": "Free-rider dominates swarm bandwidth", "detection": "Upload-to-download ratio falls below 0.3 for more than 20% of connected peers.", "mitigation": "Enforce strict tit-for-tat choking, restrict unchoke slots, and disconnect leechers providing zero upload after 5 minutes." },
        { "scenario": "NAT traversal failure rate spikes", "detection": "Over 40% of direct peer handshakes fail, driving massive spikes in TURN relay bandwidth.", "mitigation": "Provision supplementary TURN relay nodes, mandate uTP transport, and prioritize IPv6 peer peering." }
      ],
      "costDrivers": ["TURN relay bandwidth (~20% of peers)", "Tracker/DHT infrastructure", "Seeder bandwidth incentive (super-seeding)", "IPv6 transition infrastructure"],
      "multiRegion": "DHT is inherently global via Kademlia routing. Trackers are deployed regionally for rapid bootstrapping. Peers favor geographically proximate connections for lower latency and higher throughput. No central data store: file data lives exclusively on peers."
    }
  },
  title: "Design a P2P File Transfer System (like BitTorrent)",
  order: 92,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by clarifying whether tracker-based BitTorrent, trackerless DHT, or both are in scope, because peer discovery represents the first architectural fork.</p>
          <ul>
            <li><strong>Distribute massive files</strong> (100 MB to 100 GB) across thousands of distributed peers without central bandwidth bottlenecks</li>
            <li><strong>Fixed-size piece decomposition</strong>: Partition files into 256 KB to 4 MB chunks that can be downloaded independently and out of order</li>
            <li><strong>Peer discovery</strong>: Locate active swarm members possessing needed pieces using centralized trackers or decentralized DHT</li>
            <li><strong>Rarest-first piece scheduling</strong>: Prioritize downloading pieces held by the fewest peers to maximize replication</li>
            <li><strong>Tit-for-tat fairness</strong>: Incentivize contribution by preferentially uploading to peers who reciprocate with download bandwidth</li>
            <li><strong>Torrent metadata and magnet links</strong>: Encapsulate file metadata, SHA-1 piece hashes, and tracker discovery endpoints</li>
            <li><strong>Kademlia DHT</strong>: Provide trackerless peer discovery using XOR distance routing</li>
            <li><strong>Cryptographic piece validation</strong>: Verify each completed chunk against its SHA-1 hash before advertising availability</li>
            <li><strong>Resumable transfers</strong>: Support resumption of interrupted downloads and enable immediate seeding of completed pieces</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>The counterintuitive architectural quality of peer-to-peer networks is scalability through peers, where more downloaders generate more aggregate upload bandwidth. Ensure you address free-riding defenses and cryptographic integrity verification.</p>
          <ul>
            <li><strong>Inverse Scalability</strong>: Swarm capacity grows proportionally with downloader count, reversing traditional client-server bottlenecks</li>
            <li><strong>High Fault Tolerance</strong>: Any participating peer can disconnect without degrading file availability across the remaining swarm</li>
            <li><strong>True Decentralization</strong>: Eliminate single points of failure by supporting trackerless operation via Kademlia DHT</li>
            <li><strong>Strict Data Integrity</strong>: Detect and discard corrupted or tampered blocks before writing them to disk</li>
            <li><strong>Economic Fairness</strong>: Enforce game-theoretic tit-for-tat rules to prevent free-riding leechers from exhausting capacity</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Contrast single-client download durations against aggregate swarm throughput, because interviewers want to see that you understand why P2P outperforms client-server architectures only when the swarm is healthy.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            <strong>Reconciling download times:</strong> A single leecher downloading from a lone 10 Mbps source requires approximately 53 minutes to transfer a 4 GB file.
            In a healthy swarm of 10,000 peers employing rarest-first piece scheduling, aggregate swarm upload reaches approximately 10 Gbps, allowing effective downloads to complete in roughly 5 minutes at equilibrium.
            The 53-minute metric represents the worst-case solo leecher, whereas the 5-minute target demonstrates the exponential scaling of collaborative upload swarms.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the interview room, clarify tracker vs DHT discovery as the initial fork, making NAT hole punching critical when explaining how peers behind firewalls connect.</p>
          </div>

          <p>The architecture consists of three principal subsystems: discovery services (centralized trackers and Kademlia DHT nodes), the peer wire protocol governing bi-directional TCP data transfer, and the local choking state machine that prevents free-riding. NAT traversal mechanisms such as STUN and TURN ensure peers behind consumer firewalls can establish direct connections.</p>
          <p>For foundational context on how peer coordination replaces centralized file servers, review <Link prefetch={false} href="/system-design/core-concepts/02-client-server-vs-peer-to-peer" className="content-internal-link">Client-Server vs Peer-to-Peer Architectures</Link>.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>This section explores the core algorithms underpinning BitTorrent: rarest-first piece scheduling to prevent swarm starvation, tit-for-tat unchoking to incentivize uploading, and Kademlia DHT routing for decentralized discovery.</p>
          <section>
            <h3>Piece Selection: Rarest-First Algorithm</h3>
            <p>Rarest-first ensures that poorly replicated chunks receive immediate download priority, protecting the swarm against seeder attrition.</p>
            <CodeBlock language="text" code={rarestFirst} />
          </section>

          <section>
            <h3>Tit-for-Tat (Choking Algorithm)</h3>
            <p>Game-theoretic unchoking rewards nodes that contribute upload bandwidth, reaching a cooperative Nash equilibrium across the swarm.</p>
            <CodeBlock language="text" code={titForTat} />
          </section>

          <section>
            <h3>Kademlia DHT Lookup</h3>
            <p>Kademlia employs an XOR metric to organize 160-bit node identifiers into binary routing trees, achieving O(log N) lookup complexity.</p>
            <CodeBlock language="text" code={dhtLookup} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>BitTorrent Wire Protocol</h3>
            <p>BitTorrent does not rely on a REST API because the wire protocol itself acts as the interface. The protocol runs over persistent TCP sockets using compact binary framed messages.</p>
            <CodeBlock language="text" code={wireProtocol} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="json" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>.torrent File (Bencoded)</h3>
            <p>The .torrent metadata file contains tracker announce URLs and a concatenated list of SHA-1 hashes covering every fixed-size piece.</p>
            <CodeBlock language="json" code={`{
  "announce": "http://tracker.example.com/announce",
  "info": {
    "name": "movie.mkv",
    "piece length": 2097152,
    "pieces": "<concatenated SHA-1 hashes of all pieces>",
    "length": 4294967296
  }
}

info_hash = SHA-1(bencoded info dict) yielding a 20-byte swarm identifier`} />
          </section>
          <section>
            <h3>Kademlia DHT Routing Table</h3>
            <p>Each node generates a 160-bit random identifier. The routing table maintains 160 k-buckets, where each bucket retains up to k=8 contact records for nodes residing within specific XOR distance intervals.</p>
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <section>
            <h3>Endgame Mode</h3>
            <p>When fewer than 5% of pieces remain incomplete, slow peer links can delay transfer completion. The client broadcasts requests for all outstanding blocks to all unchoked peers in parallel, accepting the first valid response and cancelling outstanding duplicates.</p>
          </section>
          <section>
            <h3>Peer Churn and Swarm Maintenance</h3>
            <p>Peers continuously join and depart. Clients re-announce to trackers every 30 minutes and republish to the DHT every 15 minutes, while maintaining a pool of 20 to 50 active TCP connections and replacing disconnected sockets dynamically.</p>
          </section>
          <section>
            <h3>Piece Corruption and Anti-Poisoning</h3>
            <p>Every downloaded piece is verified against its authoritative SHA-1 hash. If a checksum mismatch occurs, the block is discarded and re-requested from an alternate peer, while peers sending corrupt blocks repeatedly are blacklisted.</p>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Why P2P Outperforms Client-Server for Large Files</h3>
            <p>In client-server architectures, server bandwidth is the bottleneck and infrastructure cost scales linearly with downloaders. In P2P architectures, additional downloaders contribute aggregate upload bandwidth, accelerating transfer speeds for the entire swarm. For example, 10,000 peers uploading at 1 Mbps yield 10 Gbps of collective transfer capacity.</p>
          </section>
          <section>
            <h3>Magnet Links and Trackerless Torrents</h3>
            <p>Magnet URIs encapsulate only the 20-byte cryptographic info hash. Clients bootstrap discovery through DHT nodes and fetch piece metadata directly from connected swarm peers via extension protocols, rendering centralized .torrent hosting unnecessary.</p>
          </section>
          <section>
            <h3>WebTorrent: Browser-Based P2P</h3>
            <p>WebTorrent facilitates peer-to-peer data exchange directly inside web browsers using WebRTC data channels. WebRTC signaling executes over WebSocket trackers, enabling streaming video distribution directly between browser tabs to minimize CDN egress bills.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on rarest-first scheduling, tit-for-tat incentives, and Kademlia DHT routing.</p>
                <ul className="minute-cut-list">
                  <li>2 MB pieces with SHA-1 hash verification per chunk (8 min)</li>
                  <li>Rarest-first piece scheduling across active peer connections (9 min)</li>
                  <li>Tracker and Kademlia DHT for robust peer discovery (8 min)</li>
                </ul>
              </li>
              <li>Frame the design around content-addressed chunking: the 20-byte info hash identifies the swarm, embedding integrity verification and deduplication directly into the protocol.</li>
              <li>Detail how trackers and DHT provide peer discovery, with clients maintaining 20 to 50 connections and replacing churned peers continuously.</li>
              <li>Explain rarest-first piece selection: prioritizing the pieces held by the fewest peers accelerates overall swarm completion and prevents missing tail chunks.</li>
              <li>Walk through tit-for-tat choking: upload bandwidth is allocated to peers who upload to you, while optimistic unchoking periodically probes new peers.</li>
              <li>Describe endgame mode when less than 5% of data remains, requesting missing blocks from all peers in parallel to prevent tail latency stalls.</li>
              <li>Explain cryptographic verification: every piece is validated via SHA-1 upon receipt, corrupt chunks are discarded, and offending peers are blacklisted.</li>
              <li>Highlight the common pitfall of downloading pieces in sequential order, which ignores the rarest-first strategy and starves the swarm when popular pieces saturate.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>P2P systems trade decentralization against discoverability, contrasting tracker simplicity against DHT complexity.</p>
          <section>
            <h3>Choking and Unchoking Algorithm: State Machine</h3>
            <p>The peer wire state machine governs upload throttling and reciprocal bandwidth allocation across four distinct connection states.</p>
            <CodeBlock language="text" code={chokingAlgorithm} />
          </section>

          <section>
            <h3>Routing Table Maintenance in Kademlia</h3>
            <p>When a message arrives from node X, the local node calculates XOR distance and checks the corresponding k-bucket. If the bucket is full, the node pings the least-recently-seen entry. If that contact responds, it is retained because empirical studies show long-lived nodes remain online significantly longer, and node X is discarded. Buckets refresh periodically every 15 minutes.</p>
          </section>

          <section>
            <h3>Why Piece Size Matters</h3>
            <p>Selecting piece chunk sizes represents a delicate trade-off between metadata overhead, disk I/O efficiency, and rarest-first scheduling flexibility.</p>
            <CodeBlock language="text" code={pieceSizeTradeoff} />
          </section>
        </div>
      ),
    },
  ],
};

