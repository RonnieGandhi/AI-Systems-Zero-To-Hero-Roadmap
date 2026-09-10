import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "File size", calculation: "Given (assumption documented in value)", value: "4 GB (typical movie)" },
  { metric: "Piece size", calculation: "Given (assumption documented in value)", value: "2 MB → 2,000 pieces" },
  { metric: "Peers in swarm", calculation: "Given (assumption documented in value)", value: "10,000" },
  { metric: "Seeders (have complete file)", calculation: "Given (assumption documented in value)", value: "2,000" },
  { metric: "Leechers (downloading)", calculation: "Given (assumption documented in value)", value: "8,000" },
  { metric: "Per-peer upload capacity", calculation: "Given (assumption documented in value)", value: "1 Mbps avg" },
  { metric: "Total swarm upload capacity", calculation: "10,000 × 1 Mbps", value: "10 Gbps" },
  { metric: "Download time (single peer, 10 Mbps)", calculation: "4 GB / 10 Mbps", value: "~53 min" },
  { metric: "Download time (full swarm)", calculation: "4 GB / 10 Gbps aggregate upload", value: "~5 min at equilibrium" },
];

const rarestFirst = `Problem: If everyone downloads piece 1 first, piece 1 becomes common
         and rare pieces might become unavailable if the only seeder leaves

Rarest-first:
  1. Track which pieces each connected peer has (via bitfield + have messages)
  2. Count availability of each piece across all connected peers
  3. Download the piece with LOWEST availability first
  4. Exception: first few pieces → random (get something to upload ASAP)

Example:
  Piece 1: available from 50 peers  → low priority
  Piece 42: available from 2 peers  → HIGH priority (download NOW)
  Piece 99: available from 1 peer   → CRITICAL priority
  
  If the 1 peer with piece 99 leaves → piece 99 lost forever → swarm can't complete`;

const titForTat = `Problem: Free-riders (download but never upload) degrade the swarm

Solution: Preferentially upload to peers who reciprocate
  1. Every 10 seconds, unchoke top 4 peers by upload rate to you
  2. Every 30 seconds, optimistic unchoke: randomly unchoke 1 peer
     (gives new peers a chance to prove themselves)
  3. All other peers are "choked" (you won't upload to them)

Result:
  - Fast uploaders get fast downloads (reciprocity)
  - Slow/no uploaders get slow downloads
  - New peers get bootstrapped via optimistic unchoke
  - Nash equilibrium: everyone uploads → everyone benefits`;

const dhtLookup = `Setup: NodeA = 01101001, info_hash = 01100011
  XOR distance = 00001010 (= 10 decimal)

  Iteration 1: Pick a=3 closest known nodes to target
    Send find_node(01100011) to all 3 in parallel (UDP)

  Iteration 2: Closest node responds with ITS closest nodes
    [01100001, 01100010, 01100100]
    01100010 ? 01100011 = 00000001 (dist=1) ? EVEN CLOSER!
    Send find_node to these new closer nodes

  Iteration 3: Node 01100010 responds: [01100011] ? This IS the target!
    Send get_peers(info_hash) → receives peer list

  Total hops: O(log2 10M) ˜ 23 hops max. In practice: 4-8 hops.`;

const chokingAlgorithm = `Each peer connection has 4 boolean states:
  am_choking:      We are choking them (not uploading)
  am_interested:   We are interested in their pieces
  peer_choking:    They are choking us
  peer_interested: They are interested in our pieces

State transitions:
  CONNECTION ESTABLISHED ? BITFIELD EXCHANGE ? EVERY 10 SECONDS
    Rank interested peers by upload speed TO US ? Unchoke top 4
  ? EVERY 30 SECONDS: Optimistic Unchoke (random 1 peer)

Seeder behavior (special case):
  Seeders have all pieces → nobody uploads TO them
  Instead: unchoke peers with fastest DOWNLOAD rate`;

const wireProtocol = `# Peer handshake (TCP)
<pstrlen=19><pstr="BitTorrent protocol"><reserved=8 bytes>
<info_hash=20 bytes><peer_id=20 bytes>

# Messages:
choke          → "I won't upload to you"
unchoke        → "I will upload to you"
interested     → "I want pieces you have"
not interested → "I don't need anything from you"
have           → "I just completed piece #42"
bitfield       → "Here's a bitmap of all pieces I have"
request        → "Send me piece #42, offset 0, length 16384"
piece          → "Here's the data for piece #42"`;

const pieceSizeTradeoff = `Small pieces (256 KB):
  → Fine-grained piece selection → better rarest-first distribution
  ✓ Faster initial upload capability
  ✓ Less data wasted if piece fails hash check
  ? More SHA-1 hashes in .torrent file
  ✗ More protocol overhead, more seeks on HDD

Large pieces (4 MB):
  ✓ Smaller .torrent file, less protocol overhead
  ✓ Better sequential disk I/O
  ? Slower to complete first piece
  ✗ More data wasted on hash failure

Industry standard: 256 KB – 2 MB (adaptive based on total file size)`;



const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "92-p2p-file-transfer-bittorrent",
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
        { "question": "Centralized tracker or fully decentralized DHT?", "why": "Tracker is simpler but single point of failure; DHT scales but adds discovery latency." },
        { "question": "How to handle free-riders who download but never upload?", "why": "Tit-for-tat choking punishes leechers; optimistic unchoking discovers new peers." },
        { "question": "NAT traversal strategy for peers behind firewalls?", "why": "~60% of peers are behind NAT; STUN for hole-punching, TURN as relay fallback." },
        { "question": "Piece size trade-off — 256 KB vs 2 MB vs 4 MB?", "why": "2 MB pieces × 4 GB = 2,000 pieces; smaller pieces = more overhead, larger = slower rarest-first granularity." }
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
        "4 GB file, 2 MB pieces → 2,000 pieces per torrent",
        "10,000 peers per swarm (2,000 seeders, 8,000 leechers); 1 Mbps avg upload per peer",
        "10 Gbps aggregate swarm upload capacity; ~5 min download at equilibrium"
      ]
    },
    "probes": [
      { "question": "How would you design Piece selection (rarest first)?", "answer": "Invariant: all pieces become available quickly across the swarm. Track piece availability across connected peers. Prioritize downloading the rarest piece (fewest peers have it). 4 GB file ÷ 2 MB = 2,000 pieces. Rarest-first prevents 'last piece problem' where final pieces have no seeders. Alternative (random selection) leaves rare pieces stranded, stalling 10% of downloads.", "level": "senior" },
      { "question": "How would you design peer discovery (DHT/tracker)?", "answer": "Invariant: peers find each other without central coordination. Tracker: centralized server returns peer list for info_hash. DHT (Kademlia): decentralized lookup via XOR distance, no single point of failure. Hybrid: tracker for bootstrap, DHT for ongoing discovery. 10,000 peers per swarm; tracker handles ~100 req/sec (lightweight). DHT lookup: O(log N) hops.", "level": "senior" },
      { "question": "How would you design tit-for-tat incentive?", "answer": "Invariant: uploaders are rewarded with download bandwidth. Choking: limit uploads to top 4 peers by download rate received. Unchoke top 4 every 10 seconds. Optimistic unchoke: reserve 1 slot for random peer (discover new uploaders). Free-riders get choked → download stalls. 10 Gbps swarm capacity requires balanced upload/download across 10K peers.", "level": "senior" },
      { "question": "How would you design NAT traversal (STUN/TURN)?", "answer": "Invariant: peers behind NAT can still connect directly. STUN: discover public IP:port. UDP hole-punching: both peers send to each other's public endpoint simultaneously. Success rate ~60-80%. TURN relay: fallback for symmetric NAT (~20% of peers). Relay adds latency but ensures connectivity. uTP (micro Transport Protocol) over UDP for congestion control.", "level": "staff" },
      { "question": "How would you design swarm management?", "answer": "Invariant: swarm health improves as more peers join. Seeder/leecher ratio tracked by tracker. Seeder (has complete file) stays in swarm to help leechers. Endgame mode: when > 95% complete, request remaining pieces from all peers simultaneously. SHA-1 hash per 2 MB piece verifies integrity. 2,000 seeders × 1 Mbps = 2 Gbps seed capacity.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10×?", "answer": "Tracker overload — 100K peers per swarm querying tracker every 30s = 3,333 req/sec per torrent. Fix: migrate to DHT for peer discovery, tracker only for bootstrap, cache peer lists client-side. Alert on tracker response time > 100ms.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1 — Centralized download", "description": "Single HTTP server serves file. No P2P. Bandwidth limited to server capacity.", "components": ["HTTP file server", "CDN distribution"], "trigger": "Popular file overwhelms server bandwidth" },
      { "phase": "Phase 2 — Tracker-based P2P", "description": "BitTorrent protocol with tracker, rarest-first, tit-for-tat. 2 MB pieces with SHA-1.", "components": ["Tracker server", "Peer wire protocol", "Piece management", "Choking algorithm"], "trigger": "Tracker becomes bottleneck or single point of failure" },
      { "phase": "Phase 3 — Decentralized swarm", "description": "DHT peer discovery, uTP congestion control, NAT traversal. 10K peer swarms.", "components": ["Kademlia DHT", "STUN/TURN NAT traversal", "uTP protocol", "Endgame mode"], "trigger": "Tracker censorship or need for trackerless operation" }
    ],
    "operational": {
      "slos": [
        { "metric": "Download completion rate", "target": "> 95% of started downloads", "rationale": "Swarm health measured by successful completions" },
        { "metric": "Time to first byte", "target": "< 5 seconds after torrent add", "rationale": "Peer discovery + first piece download" },
        { "metric": "Upload/download ratio per peer", "target": "> 0.8 average", "rationale": "Tit-for-tat ensures swarm sustainability" },
        { "metric": "Piece integrity", "target": "100% SHA-1 verified", "rationale": "Corrupted pieces must be re-downloaded" }
      ],
      "incidents": [
        { "scenario": "Swarm dies (all seeders leave)", "detection": "Seeder count drops to 0; active downloads stall at > 90%", "mitigation": "Super-seeding mode for initial seeder; incentive bonus for staying as seeder; web seed fallback" },
        { "scenario": "Free-rider dominates swarm bandwidth", "detection": "Upload/download ratio < 0.3 for > 20% of peers", "mitigation": "Aggressive choking; reduce unchoke slots; ban peers with 0 upload after 5 min" },
        { "scenario": "NAT traversal failure rate spikes", "detection": "> 40% of peer connections fail; TURN relay usage spikes", "mitigation": "Deploy additional TURN servers; enable uTP protocol; IPv6 support reduces NAT issues" }
      ],
      "costDrivers": ["TURN relay bandwidth (~20% of peers)", "Tracker/DHT infrastructure", "Seeder bandwidth incentive (super-seeding)", "IPv6 transition infrastructure"],
      "multiRegion": "DHT is inherently global (Kademlia routing). Trackers deployed per region for bootstrap. Peers prefer geographically close connections (lower latency, higher throughput). No central data store — file data lives on peers."
    }
  } as any,
  title: "Design a P2P File Transfer System (like BitTorrent)",
  order: 92,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether tracker-based BitTorrent, trackerless DHT, or both are in scope — peer discovery is the first architectural fork.</p>
          <ul>
            <li><strong>Distribute large files</strong> (100MB-100GB) across thousands of peers without central server bottleneck</li>
            <li><strong>File split into fixed-size pieces</strong> (256KB-4MB); each piece independently downloadable</li>
            <li><strong>Peer discovery</strong>: find peers who have pieces of the desired file</li>
            <li><strong>Piece selection</strong>: download rarest pieces first (rarest-first strategy)</li>
            <li><strong>Tit-for-tat</strong>: preferentially upload to peers who upload to you</li>
            <li><strong>Torrent file / magnet link</strong>: metadata describing file, piece hashes, tracker URL</li>
            <li><strong>Distributed Hash Table (DHT)</strong>: trackerless peer discovery (Kademlia)</li>
            <li><strong>Integrity verification</strong>: SHA-1 hash per piece</li>
            <li><strong>Resume interrupted downloads</strong>; partial file sharing while downloading</li>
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
          <p>The counterintuitive NFR here is scalability through peers — more downloaders means more upload bandwidth, not less. Your interviewer will also expect you to address free-riding (tit-for-tat) and piece integrity before they move on.</p>
          <ul>
            <li><strong>Scalability</strong>: More downloaders = more bandwidth (opposite of client-server!)</li>
            <li><strong>Fault Tolerance</strong>: Any peer can leave at any time without affecting others</li>
            <li><strong>Decentralization</strong>: No single point of failure (DHT for trackerless mode)</li>
            <li><strong>Integrity</strong>: Corrupted pieces detected and re-downloaded from another peer</li>
            <li><strong>Fairness</strong>: Tit-for-tat prevents free-riding</li>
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
          <p>Contrast solo download time against swarm throughput — interviewers want to see you understand why P2P wins only when the swarm is healthy. The table below gives you anchor numbers to defend piece size and peer-count assumptions.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            <strong>Reconciling download times:</strong> a single peer at 10 Mbps needs ~53 min for 4 GB (table row above).
            With 10,000 peers and rarest-first piece selection, aggregate swarm upload ≈ 10 Gbps — effective download completes in ~5 min at equilibrium.
            The ~53 min figure is the worst-case solo leech; the ~5 min target assumes a healthy swarm with seeders and balanced tit-for-tat upload.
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
            <p className="text-sm text-muted">In the room: tracker vs DHT is the first fork — mention NAT hole punching when you explain peers behind firewalls.</p>
          </div>

          <p>In the interview, draw three boxes: tracker/DHT for discovery, peer wire protocol for piece exchange, and the choking algorithm that keeps free-riders from draining the swarm. NAT traversal (uTP, hole punching) is a common follow-up — mention it when you explain why peers behind firewalls still connect.</p>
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
          <p>I walk through piece selection first (rarest-first keeps the swarm alive), then tit-for-tat (incentives), then DHT (trackerless scale). Each algorithm answers a different failure mode — stalled downloads, free-riders, and tracker outage.</p>
          <section>
            <h3>Piece Selection: Rarest-First Algorithm</h3>
            <CodeBlock language="text" code={rarestFirst} />
          </section>

          <section>
            <h3>Tit-for-Tat (Choking Algorithm)</h3>
            <CodeBlock language="text" code={titForTat} />
          </section>

          <section>
            <h3>Kademlia DHT Lookup</h3>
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
          <p>BitTorrent has no REST API — the wire protocol <em>is</em> the interface. Walk your interviewer through the handshake, bitfield, and request/reject messages; that is more impressive than inventing HTTP endpoints.</p>
          <section>
            <h3>BitTorrent Wire Protocol</h3>
            <CodeBlock language="text" code={wireProtocol} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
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
            <CodeBlock language="json" code={`{
  "announce": "http://tracker.example.com/announce",
  "info": {
    "name": "movie.mkv",
    "piece length": 2097152,
    "pieces": "<concatenated SHA-1 hashes of all pieces>",
    "length": 4294967296
  }
}

info_hash = SHA-1(bencoded info dict) → 20-byte identifier`} />
          </section>
          <section>
            <h3>Kademlia DHT Routing Table</h3>
            <p>Node ID: 160-bit random number. K-buckets: 160 buckets, each stores up to 8 nodes. Bucket i: nodes with distance 2^i to 2^(i+1) from self.</p>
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
            <p>Problem: Last few pieces take forever. Solution: When &lt; 5% remaining, request ALL missing pieces from ALL peers. First response wins, cancel duplicates.</p>
          </section>
          <section>
            <h3>Peer Churn</h3>
            <p>Peers constantly join and leave. Tracker: re-announce every 30 min. DHT: announce every 15 min, timeout after 15 min. Client: maintain 20-50 connections, replace disconnected peers.</p>
          </section>
          <section>
            <h3>Piece Corruption</h3>
            <p>Every piece verified with SHA-1 hash. If hash mismatch ? discard, re-download from different peer. Ban peers that repeatedly send corrupt data.</p>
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
            <h3>Why P2P {'>'} Client-Server for Large Files</h3>
            <p>Client-Server: server bandwidth = bottleneck, cost ? number of downloaders. P2P: more downloaders = more aggregate bandwidth ? faster for everyone. 10,000 peers × 1 Mbps each = 10 Gbps total upload.</p>
          </section>
          <section>
            <h3>Magnet Links</h3>
            <p>magnet:?xt=urn:btih:&lt;info_hash&gt;: No .torrent file needed. Piece hashes fetched from peers via extension protocol. DHT used for initial peer discovery. Fully decentralized.</p>
          </section>
          <section>
            <h3>WebTorrent</h3>
            <p>Browser-based P2P using WebRTC data channels. WebRTC signaling via WebSocket tracker. Same algorithms. Use case: streaming video P2P to reduce CDN costs.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>2 MB pieces with SHA-1 hash per piece (8 min)</li>
                  <li>Rarest-first piece selection (9 min)</li>
                  <li>Tracker and DHT for peer discovery (8 min)</li>
                </ul>
              </li>
              <li>Frame as content-addressed chunking: <code>info_hash</code> (SHA-1 of piece hashes) identifies the swarm — integrity and dedup are built into the protocol.</li>
              <li>Tracker and DHT provide peer discovery; clients maintain 20–50 connections and replace churned peers continuously.</li>
              <li>Rarest-first piece selection maximizes swarm efficiency — downloading pieces fewest peers have accelerates overall completion.</li>
              <li>Tit-for-tat choking: upload bandwidth goes to peers who upload to you; optimistic unchoke periodically probes new peers.</li>
              <li>End-game mode when &lt; 5% remains: request all missing pieces from all peers in parallel — first response wins.</li>
              <li>Every piece verified with SHA-1 on receipt; corrupt data discarded and peer banned after repeated failures.</li>
              <li>Common pitfall: sequential piece download in order — ignores rarest-first strategy and starves the swarm when popular pieces are already saturated.</li>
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
          <p>P2P systems trade decentralization against discoverability — tracker simplicity vs DHT complexity.</p>
          <section>
            <h3>Choking/Unchoking Algorithm: State Machine</h3>
            <CodeBlock language="text" code={chokingAlgorithm} />
          </section>

          <section>
            <h3>Routing Table Maintenance</h3>
            <p>On receiving message from node X: compute distance, find bucket. If bucket full: ping least recently seen node; if it responds ? keep it (prefer long-lived nodes), discard X. Empirical: nodes online for 1 hour likely stay online. Bucket refresh every 15 minutes.</p>
          </section>

          <section>
            <h3>Why Piece Size Matters</h3>
            <CodeBlock language="text" code={pieceSizeTradeoff} />
          </section>
        </div>
      ),
    },
  ],
};
