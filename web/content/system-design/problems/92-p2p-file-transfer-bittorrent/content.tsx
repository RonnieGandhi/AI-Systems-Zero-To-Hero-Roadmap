import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FlowList } from "@/content/components";
import Link from "@/components/link";

const capacityRows = [
  { metric: "File size", calculation: "Given", value: "4 GB (32 Gb)" },
  { metric: "Piece count", calculation: "4 GiB / 2 MiB per piece", value: "2,048 pieces" },
  { metric: "Piece hashes in the .torrent", calculation: "2,048 x 20 B (SHA-1)", value: "~40 KB" },
  { metric: "Blocks per piece", calculation: "2 MiB / 16 KiB per request", value: "128" },
  { metric: "Peers in swarm", calculation: "Given", value: "10,000 (2,000 seeders, 8,000 leechers)" },
  { metric: "Upload per peer", calculation: "Given (home connections are asymmetric)", value: "1 Mbps avg" },
  { metric: "Total swarm upload", calculation: "10,000 x 1 Mbps", value: "10 Gbps" },
  { metric: "Fair share per leecher", calculation: "10 Gbps / 8,000 leechers", value: "1.25 Mbps" },
  { metric: "Flash-crowd completion at fair share", calculation: "32 Gb / 1.25 Mbps = 25,600 sec", value: "~7.1 hours" },
  { metric: "One leecher from one 10 Mbps source", calculation: "32 Gb / 10 Mbps = 3,200 sec", value: "~53 min" },
  { metric: "Client-server with a 1 Gbps origin", calculation: "1 Gbps / 8,000 = 125 kbps, 32 Gb / 125 kbps", value: "~71 hours, 32 TB sent by the origin" },
  { metric: "Tracker announces per swarm", calculation: "10,000 peers / 1,800 sec interval", value: "~5.6/sec (56/sec at 100K peers)" },
];

export const content: ProblemContent = {
  slug: "92-p2p-file-transfer-bittorrent",
  quickCard: {
    kind: "hld",
    archetype: "A swarm where every downloader also uploads, so supply grows with demand. Rarest-first, tit-for-tat choking and a DHT make it work.",
    decisions: [
      { choice: "2 MiB pieces, each verified with SHA-1", why: "A 4 GB file becomes 2,048 pieces and a ~40 KB hash list. Corrupt pieces are discarded and re-requested elsewhere." },
      { choice: "Rarest-first piece selection", why: "Fetching pieces held by the fewest peers keeps the last pieces from vanishing when their only seeder leaves." },
      { choice: "Tit-for-tat choking with optimistic unchoke", why: "Unchoke the 3 fastest uploaders every 10 seconds plus 1 random peer rotated every 30, so free-riders starve and newcomers bootstrap." },
      { choice: "Tracker to bootstrap, Kademlia DHT to scale", why: "XOR routing finds peers in O(log N) steps and removes the tracker as a single point of failure." },
      { choice: "Port mapping and UDP hole punching, relay last", why: "Many peers sit behind NAT. UPnP or NAT-PMP opens ports, hole punching covers more, and other peers cover the rest." },
    ],
    numbers: [
      { label: "pieces for 4 GB at 2 MiB each", value: "2,048" },
      { label: "aggregate swarm upload", value: "10 Gbps" },
      { label: "one leecher from a 10 Mbps source", value: "~53 min" },
      { label: "flash-crowd completion at 1 Mbps upload", value: "~7.1 hours" },
    ],
    failures: [
      { what: "Swarm dies when every seeder leaves", fix: "Run super-seeding on the original seed, add an HTTP web seed, or ask a seedbox to rejoin." },
      { what: "Free-riders soak up swarm bandwidth", fix: "Keep them choked so they only get the optimistic slot, and ban peers that serve corrupt data." },
      { what: "Tracker saturates under a flash crowd", fix: "Add DHT and peer exchange, cache peer lists on clients and use longer announce intervals." },
    ],
    followUps: [
      "A swarm grows to 100K peers and tracker queries saturate. How do you move discovery off the tracker?",
      "How does a magnet link find peers and metadata when no .torrent file exists?",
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
      "arch25": "Split the file into 2 MiB pieces with a SHA-1 hash each, find peers through a tracker, and download with rarest-first selection over 16 KiB block requests.",
      "arch50": "Do the swarm math: 10,000 peers at 1 Mbps upload give 10 Gbps, a fair share of 1.25 Mbps per leecher and about 7 hours for a flash crowd, then add tit-for-tat choking with 4 upload slots.",
      "arch75": "Go to staff depth with Kademlia DHT lookups and magnet links, NAT traversal, endgame mode, poisoning and eclipse defenses, and what breaks first at 10x."
    },
    "preamble": {
      "prompt": "Design a BitTorrent-style peer-to-peer system that distributes a 4 GB file to a swarm of 10,000 peers (2,000 seeders and 8,000 leechers). Peers have about 1 Mbps of upload and 10 Mbps of download, no peer is trusted, and discovery must keep working when the tracker is down.",
      "clarifyingQuestions": [
        {
          "question": "Is a central tracker acceptable, or must discovery work without any server?",
          "why": "A tracker is simple and cheap, but it is a single point of failure and a takedown target. A Kademlia DHT removes it at the cost of slower, eventually consistent discovery, so the answer decides whether we build both."
        },
        {
          "question": "Are peers trusted, and how do we handle free-riders and corrupt data?",
          "why": "Untrusted peers force a hash check on every piece and a choking policy that rewards uploaders, so a leecher that never uploads gets only the optimistic slot."
        },
        {
          "question": "Do all peers have public addresses, or are most behind NAT?",
          "why": "Home peers are mostly behind NAT, so we need port mapping, hole punching and a plan for pairs of peers that cannot connect at all."
        },
        {
          "question": "Is this a flash crowd for one hot file or a steady stream of arrivals?",
          "why": "A flash crowd is limited by total upload (10 Gbps shared by 8,000 leechers), while steady arrivals are helped by finished peers who keep seeding."
        }
      ],
      "inScope": [
        "Pieces, blocks and SHA-1 verification",
        "Rarest-first selection and endgame mode",
        "Tit-for-tat choking with optimistic unchoke",
        "Tracker announces and Kademlia DHT lookups, including magnet links",
        "NAT traversal and uTP",
        "Swarm math, poisoning defenses and seeder loss"
      ],
      "outOfScope": [
        "Search over torrents and content indexing",
        "Legal and takedown handling",
        "Client user interface",
        "BitTorrent v2 hybrid torrents beyond a short mention"
      ],
      "assumptions": [
        "4 GB (4 GiB) file with 2 MiB pieces, so 2,048 pieces, 128 blocks of 16 KiB per piece and about 40 KB of SHA-1 hashes",
        "10,000 peers with 1 Mbps average upload and 10 Mbps download, so 10 Gbps of total upload",
        "Trackers set an announce interval of about 30 minutes",
        "About 10M nodes in the DHT, and each client keeps a few dozen connections open"
      ]
    },
    "probes": [
      {
        "question": "Why split the file into pieces and blocks, and how do you stop a bad peer from corrupting a download?",
        "answer": "Pieces are the unit of verification and sharing. A 4 GiB file in 2 MiB pieces gives 2,048 pieces, and the .torrent stores a 20-byte SHA-1 hash for each, about 40 KB in total. Pieces are requested as 16 KiB blocks (128 per piece), so one request is small and a peer can pipeline many requests across many connections. A peer announces a piece with have only after the whole piece passes its hash check. A failed check discards the 2 MiB, re-requests it from another peer and counts a strike against the sources, and a peer that keeps sending bad data is banned. The info_hash is the SHA-1 of the info dictionary, so the hash list itself is protected. The cost of a larger piece is wasted bandwidth on failure.",
        "level": "senior"
      },
      {
        "question": "Why rarest-first, and what is the last-piece problem?",
        "answer": "If every peer fetches the same popular pieces, those pieces become abundant while the rest depend on a few seeders. If the only holder of piece 99 leaves, no one in the swarm can finish. Each client counts how many connected peers hold each piece from bitfield and have messages and requests the lowest count first. This spreads rare pieces quickly and lets the swarm tolerate seeder loss. The first few pieces (about 4) are picked at random so a new peer has something to upload sooner. Near the end, endgame mode sends requests for the remaining blocks to all unchoked peers and cancels the duplicates as blocks arrive, so one slow peer cannot stall the tail. Local counts are only an estimate of global rarity because a client sees just its own connections.",
        "level": "senior"
      },
      {
        "question": "Explain choking. Who gets unchoked, how often, and how does a brand-new peer get started?",
        "answer": "A node uploads to about 4 peers at a time. Every 10 seconds it ranks interested peers by the rate they upload to it and unchokes the 3 fastest. The 4th slot is the optimistic unchoke, a random peer rotated every 30 seconds. A new peer has nothing to upload, so it can only get data from optimistic slots, which is how it bootstraps. A free-rider gets that same single slot and nothing more, so its speed collapses as the swarm fills with reciprocators. The design is a heuristic and not a proven equilibrium, since clients that upload to just the right peers can game it, and the optimistic slot is a deliberate leak to find better partners. Seeders cannot rank by download rate, so they unchoke by how fast a peer can take data or rotate round-robin.",
        "level": "senior"
      },
      {
        "question": "Show the swarm math. Can 10,000 peers really finish a 4 GB download in 5 minutes?",
        "answer": "No. Total upload is 10,000 x 1 Mbps = 10 Gbps, and all of it serves the 8,000 leechers, so each gets 10 Gbps / 8,000 = 1.25 Mbps. A 32 Gb file at 1.25 Mbps takes 25,600 seconds, about 7.1 hours. Five minutes would need about 107 Mbps of upload per peer. A single leecher from one 10 Mbps source needs 3,200 seconds, about 53 minutes, and that is also the best any peer can do from its own 10 Mbps downlink. A client-server origin with 1 Gbps serves 8,000 leechers at 125 kbps each, about 71 hours, and it must send 32 TB. The P2P win is that supply grows with demand, and that finished peers keep seeding, so later arrivals see more capacity. Speed rises with average upload until the 10 Mbps downlink caps it.",
        "level": "senior"
      },
      {
        "question": "Most peers sit behind NAT. How do two of them connect?",
        "answer": "Start with the cheap options. The client asks the router to open a port with UPnP or NAT-PMP, and a peer with a mapped port accepts incoming connections. Where that fails, uTP over UDP supports hole punching with a rendezvous message relayed by a third peer that both already talk to (the BEP 55 extension). Success depends on the NAT type, and symmetric NATs usually defeat punching. When a pair cannot connect, the client simply uses other peers, because a swarm of 10,000 offers many that can. BitTorrent itself does not use TURN relays since relaying file traffic is expensive, but a browser swarm (WebTorrent) must use WebRTC with STUN and optional TURN. uTP also uses a delay-based congestion controller that backs off when home users start other traffic.",
        "level": "senior"
      },
      {
        "question": "Walk through a Kademlia lookup and how a magnet link finds the file with no tracker.",
        "answer": "A magnet link carries only the 20-byte info_hash. The client looks up that key in the DHT by sending get_peers to the alpha = 3 closest known nodes in parallel over UDP. Each response returns either peers (values) or closer nodes, and the client iterates until no closer node appears, which takes O(log2 N) steps, up to about 23 for 10M nodes and usually fewer. Then it connects to the peers, fetches the info dictionary from them through the metadata extension (ut_metadata), and verifies it against the info_hash before use. To be discoverable it sends announce_peer to the closest nodes with the token from get_peers, and these entries expire, so it re-announces periodically. Each node keeps 160 k-buckets of k = 8 contacts, refreshed when idle for 15 minutes. DHT discovery is slower than a tracker, so clients use both.",
        "level": "staff"
      },
      {
        "question": "When do you need more than a single tracker, and what does the DHT cost you?",
        "answer": "Tracker load is peers divided by announce interval. At 10,000 peers and a 30-minute interval a swarm sends about 5.6 announces per second, and 100K peers send about 56 per second, which is small for one swarm. The pain comes from many swarms, flash crowds where thousands join in a minute, and the fact that a tracker is a single point of failure. A tracker is therefore replicated, and clients add peer exchange and the DHT. The DHT costs more per lookup, gives eventually consistent results, and is open to anyone, so an attacker can crowd a key. Defenses are node IDs tied to the node's IP (BEP 42) and verifying every peer set through the info_hash and piece hashes. We keep the tracker for fast bootstrap and the DHT for resilience.",
        "level": "staff"
      },
      {
        "question": "The last seeder leaves and the swarm is stuck at 97%. What do you do?",
        "answer": "The swarm can complete only if every piece exists somewhere among the remaining peers, which is called distributed copies. If the count drops below 1, some piece has no holder. Prevention comes first. The original seed uses super-seeding, advertising one piece at a time and giving the next only after it appears elsewhere, so every piece leaves the origin once. Clients seed for a while after finishing, and we monitor the distributed copy count with an alert when it falls below 1.5. Recovery comes from an HTTP web seed (a plain URL serving the same file), a seedbox that rejoins, or a CDN fallback. The remaining peers keep the pieces they have, so a seed that returns for a few minutes can unblock all of them.",
        "level": "staff"
      },
      {
        "question": "How do you defend against poisoned data, fake peers and hash weaknesses?",
        "answer": "Every piece is checked against the hash from the .torrent, and that file is identified by the info_hash, so a poisoned peer can only waste bandwidth. We track blocks per source, re-download a failed piece, and ban peers after repeated failures. Because a piece can contain blocks from many peers, a failed check does not immediately say who cheated, so clients attribute fault by re-requesting the blocks from a single peer when needed. Sybil attackers can fill the peer list and the DHT, which is why we cap connections per IP range and mix tracker, DHT and peer-exchange sources. SHA-1 is considered weak against collisions, and BitTorrent v2 moves to SHA-256 Merkle trees with 16 KiB leaves, which also lets a peer verify a block against the tree before the piece completes.",
        "level": "staff"
      },
      {
        "question": "Traffic grows 10x to a 100K-peer swarm for a hot file. What breaks first?",
        "answer": "Per-peer speed does not get worse, because both supply and demand grow, so fair share stays about 1.25 Mbps. The first things to break are the start of the flash crowd and discovery. At the start only the origin seed holds the file, so the first copy of 4 GB leaves a 100 Mbps origin in about 5 minutes and rarest-first needs more time to spread it, which makes super-seeding and a web seed important. Announce traffic is about 56 per second for this one swarm and thousands per second across many hot swarms, so a single tracker needs replicas, and clients lean on the DHT and peer exchange for the rest. Each client still keeps only a few dozen connections, so the connection count per peer does not grow with swarm size.",
        "level": "staff"
      }
    ],
    "evolution": [
      { "phase": "Phase 1: Centralized Download", "description": "One HTTP server or CDN serves the file. Cost and bandwidth scale linearly with downloaders, and 8,000 leechers on a 1 Gbps origin get about 125 kbps each.", "components": ["HTTP file server", "CDN distribution"], "trigger": "A popular file overwhelms origin bandwidth or the egress bill" },
      { "phase": "Phase 2: Tracker-Based P2P", "description": "Torrent files with 2 MiB pieces and SHA-1 hashes, a tracker for peers, rarest-first selection and tit-for-tat choking.", "components": ["Tracker server", "Peer wire protocol", "Piece management", "Choking algorithm"], "trigger": "The tracker becomes a bottleneck, a single point of failure or a takedown target" },
      { "phase": "Phase 3: Decentralized Swarm", "description": "Kademlia DHT, magnet links, peer exchange, uTP congestion control, NAT traversal and web seeds as a fallback.", "components": ["Kademlia DHT", "UPnP and hole punching", "uTP protocol", "Endgame mode", "Web seeds"], "trigger": "Tracker outages or the need for trackerless operation" }
    ],
    "operational": {
      "slos": [
        { "metric": "Download completion rate", "target": "Above 95% of started downloads", "rationale": "A swarm that cannot finish is the clearest sign of missing pieces or lost seeders." },
        { "metric": "Time to first verified piece", "target": "Under 30 seconds after adding a torrent, at p95", "rationale": "It covers peer discovery, handshakes and one piece download, and a long wait makes users abandon." },
        { "metric": "Upload to download ratio per peer", "target": "Above 0.8 on average", "rationale": "Tit-for-tat only works if peers upload roughly what they take." },
        { "metric": "Distributed copies per swarm", "target": "At least 1.5", "rationale": "Below 1.0 some piece has no holder and nobody can finish." }
      ],
      "incidents": [
        { "scenario": "Swarm stalls because the last seeders left", "detection": "Distributed copies fall below 1 and downloads stop at the same percentage.", "mitigation": "Enable super-seeding on the origin, bring up an HTTP web seed and ask seedboxes to rejoin." },
        { "scenario": "Free-riders dominate swarm bandwidth", "detection": "The upload to download ratio falls below 0.3 for more than 20% of peers.", "mitigation": "Keep them choked so they use only the optimistic slot and prefer reciprocating peers." },
        { "scenario": "Tracker overload during a flash crowd", "detection": "Announce latency passes 100ms and error rates rise.", "mitigation": "Add tracker replicas, lengthen the announce interval, and rely on the DHT and peer exchange." }
      ],
      "costDrivers": ["Origin or web seed egress during the first hour", "Tracker and DHT bootstrap node infrastructure", "Seedbox capacity for long-tail files", "Optional relay bandwidth for WebRTC peers"],
      "multiRegion": "The DHT is global by construction and has no regions. Trackers run in several regions for fast bootstrap, and clients prefer nearby peers through round-trip time and the peer list ordering. File data lives only on peers, so there is no central store to replicate."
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
          <p>Start by clarifying whether tracker-based BitTorrent, a trackerless DHT or both are in scope, because peer discovery is the first architectural fork.</p>
          <ul>
            <li><strong>Distribute massive files</strong> (100 MB to 100 GB) across thousands of distributed peers without central bandwidth bottlenecks</li>
            <li><strong>Fixed-size piece decomposition</strong>: Split files into pieces of 256 KB to a few MB that can be downloaded independently and out of order, requested as 16 KiB blocks</li>
            <li><strong>Peer discovery</strong>: Locate active swarm members possessing needed pieces using centralized trackers or decentralized DHT</li>
            <li><strong>Rarest-first piece scheduling</strong>: Prioritize downloading pieces held by the fewest peers to maximize replication</li>
            <li><strong>Tit-for-tat fairness</strong>: Incentivize contribution by preferentially uploading to peers who reciprocate with download bandwidth</li>
            <li><strong>Torrent metadata and magnet links</strong>: Carry file metadata, SHA-1 piece hashes and tracker endpoints in a .torrent, or only the info hash in a magnet link</li>
            <li><strong>Kademlia DHT</strong>: Provide trackerless peer discovery using XOR distance routing</li>
            <li><strong>Cryptographic piece validation</strong>: Verify each completed chunk against its SHA-1 hash before advertising availability</li>
            <li><strong>Resumable transfers</strong>: Resume interrupted downloads by re-checking pieces on disk, and upload completed pieces immediately</li>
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
          <p>The distinctive quality of a peer-to-peer system is that more downloaders bring more upload bandwidth. Be ready to cover free-riding defenses and hash verification as well.</p>
          <ul>
            <li><strong>Inverse Scalability</strong>: Per-peer speed stays roughly constant as the swarm grows, because supply grows with demand, unlike a client-server origin</li>
            <li><strong>High Fault Tolerance</strong>: Any single peer can leave without hurting availability, as long as every piece still exists on some remaining peer</li>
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
          <p>Do the swarm math honestly, because it is easy to overstate what a swarm delivers. The useful comparison is total upload supply against total download demand, and the file size is 4 GiB split into 2 MiB pieces.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            A lone leecher on a 10 Mbps source needs 32 Gb / 10 Mbps = 3,200 seconds, about 53 minutes, and that is also the floor for any peer on a 10 Mbps downlink.
            In a flash crowd, total upload is 10,000 x 1 Mbps = 10 Gbps and all of it serves 8,000 leechers, so each gets 1.25 Mbps and finishes in about 7.1 hours. A five minute finish would need roughly 107 Mbps of upload per peer.
            The client-server alternative is far worse, since a 1 Gbps origin gives each of 8,000 leechers 125 kbps (about 71 hours) and must send 32 TB. The swarm helps because supply grows with demand and because finished peers keep seeding. So per-peer speed is limited by the larger of the downlink time and the supply time.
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
            <p className="text-sm text-muted">Clarify tracker vs DHT discovery as the first fork, and explain how peers behind NAT connect.</p>
          </div>

          <p>The architecture has three subsystems. Discovery uses trackers and Kademlia DHT nodes, the peer wire protocol moves data in both directions over TCP or uTP, and a local choking state machine prevents free-riding. For NAT, clients use UPnP or NAT-PMP port mapping and UDP hole punching, and they fall back to other peers when a pair cannot connect.</p>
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
          <p>This section covers the core algorithms. Rarest-first scheduling prevents swarm starvation, tit-for-tat unchoking rewards uploaders, and Kademlia DHT routing gives decentralized discovery.</p>
          <section>
            <h3>Piece Selection: Rarest-First Algorithm</h3>
            <p>Rarest-first gives poorly replicated pieces priority, which protects the swarm when seeders leave.</p>
            <p>If every peer downloads piece 1 first, piece 1 becomes abundant while rare pieces risk permanent unavailability if the only seeder holding them departs.</p>
            <FlowList items={[
              { title: "Track advertised pieces", children: "Record which pieces each connected peer advertises via bitfield and have messages." },
              { title: "Count local availability", children: "Count how many connected peers hold each piece." },
              { title: "Request the rarest piece", children: "Request blocks of the piece with the lowest count first." },
              { title: "Bootstrap with random pieces", children: "Choose the first few pieces at random (mainline clients use about 4) so the peer has something to upload and enters the reciprocation pool quickly." },
            ]} />
            <ContentTable
              headers={["Piece", "Peers holding it", "Priority"]}
              rows={[
                { "Piece": "Piece 1", "Peers holding it": "50 peers", "Priority": "Low priority" },
                { "Piece": "Piece 42", "Peers holding it": "2 peers", "Priority": "High priority (download immediately)" },
                { "Piece": "Piece 99", "Peers holding it": "1 peer", "Priority": "Critical priority" },
              ]}
            />
            <p>If the single peer holding piece 99 disconnects and no seeder has it, the swarm cannot complete.</p>
          </section>

          <section>
            <h3>Tit-for-Tat (Choking Algorithm)</h3>
            <p>Choking gives upload slots to peers that upload to us, which makes contributing the best strategy for most peers.</p>
            <p>Free-riding leechers who download without uploading degrade the swarm. Tit-for-tat choking is the BEP 3 reference behavior.</p>
            <FlowList items={[
              { title: "Rank reciprocating peers", children: "A node uploads to about 4 peers at a time. Every 10 seconds it re-ranks interested peers by the rate at which they upload to it, and unchokes the 3 fastest." },
              { title: "Use the optimistic unchoke", children: "The 4th slot goes to one random peer, rotated every 30 seconds." },
              { title: "Choke the rest", children: "All other connected peers stay choked, meaning this node sends them no blocks." },
            ]} />
            <p>Fast uploaders receive fast downloads in return. Non-contributing peers only get what the single optimistic slot gives them. New peers bootstrap through the optimistic slot and can start reciprocating once they hold a piece.</p>
            <p>It is a heuristic and not a proven equilibrium: research clients such as BitTyrant showed it can be gamed.</p>
          </section>

          <section>
            <h3>Kademlia DHT Lookup</h3>
            <p>Kademlia uses an XOR metric over 160-bit node IDs to organize routing tables, so a lookup takes O(log N) steps.</p>
            <p>This example uses 8-bit IDs for illustration. Real IDs are 160 bits.</p>
            <ContentTable
              headers={["Value", "Bits"]}
              rows={[
                { "Value": "Local node A ID", "Bits": "01101001" },
                { "Value": "Target info hash", "Bits": "01100011" },
              ]}
            />
            <Formula>{String.raw`01101001\ \mathrm{XOR}\ 01100011 = 00001010\ (\mathrm{decimal}\ 10)`}</Formula>
            <FlowList items={[
              { title: "Iteration 1", children: "Pick the alpha = 3 closest contacts in the routing table. Send get_peers(info_hash) to all three over UDP in parallel." },
              { title: "Iteration 2", children: "A responder with no peer list returns its closest known nodes and a write token: [01100001, 01100010, 01100100]. The distance check is 01100010 XOR 01100011 = 00000001 (distance 1, closer). Send get_peers to those new contacts." },
              { title: "Iteration 3", children: "Node 01100010 holds peers for the info hash and returns them in values. Stop when no closer nodes appear. Then announce_peer(info_hash, port, token) to the closest nodes so this peer becomes discoverable." },
            ]} />
            <p>Complexity: O(log2 N) iterations, about 23 for 10M nodes in the worst case. Real lookups usually finish in far fewer because each hop can cut the remaining distance by more than one bit.</p>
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
            <p>BitTorrent has no REST API, because the wire protocol is the interface. Peers keep long-lived TCP (or uTP) connections and exchange compact length-prefixed binary messages. Tracker announces are plain HTTP GET requests with the info hash, peer id, port and counters, and DHT queries are small UDP messages.</p>
            <p>Peer handshake over TCP (or uTP):</p>
            <CodeBlock language="text" code={`<pstrlen=19><pstr="BitTorrent protocol"><reserved=8 bytes>
<info_hash=20 bytes><peer_id=20 bytes>`} />
            <p>Messages after the handshake use <code>&lt;length prefix 4 bytes&gt;&lt;message id 1 byte&gt;&lt;payload&gt;</code>.</p>
            <ContentTable
              headers={["Message", "Meaning"]}
              rows={[
                { "Message": "choke", "Meaning": "Tells the peer this node will not answer its requests." },
                { "Message": "unchoke", "Meaning": "Tells the peer requests are now allowed." },
                { "Message": "interested", "Meaning": "Says the peer has pieces this node wants." },
                { "Message": "not interested", "Meaning": "Says the peer has nothing this node wants." },
                { "Message": "have", "Meaning": "Announces that a piece has been verified (piece index)." },
                { "Message": "bitfield", "Meaning": "Sends a bitmap of all completed pieces, once, right after the handshake." },
                { "Message": "request", "Meaning": "Asks for one 16 KiB block (piece index, byte offset, length)." },
                { "Message": "piece", "Meaning": "Delivers the requested block." },
                { "Message": "cancel", "Meaning": "Withdraws an outstanding request (used heavily in endgame mode)." },
              ]}
            />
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
            <p>The .torrent file holds the tracker URL and a concatenated list of 20-byte SHA-1 hashes, one per piece. For this file that is 2,048 hashes, about 40 KB.</p>
            <CodeBlock language="json" code={`{
  "announce": "http://tracker.example.com/announce",
  "info": {
    "name": "movie.mkv",
    "piece length": 2097152,
    "pieces": "<concatenated SHA-1 hashes of all pieces>",
    "length": 4294967296
  }
}

info_hash = SHA-1 of the bencoded info dict, a 20-byte swarm identifier (BitTorrent v2 uses SHA-256 and Merkle trees)`} />
          </section>
          <section>
            <h3>Kademlia DHT Routing Table</h3>
            <p>Each node picks a 160-bit identifier (BEP 42 derives it from the IP address to resist Sybil nodes). The routing table has up to 160 k-buckets, each holding up to k = 8 contacts in one XOR distance range, and the buckets split lazily, so only the ones near the node ID are populated.</p>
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
            <p>Near the end of a download, the last blocks may be stuck on a slow peer. Once every remaining block has already been requested from someone, which is typically the last few percent of the file, the client sends duplicate requests for them to all unchoked peers. It accepts the first valid response and sends cancel messages for the rest.</p>
          </section>
          <section>
            <h3>Peer Churn and Swarm Maintenance</h3>
            <p>Peers join and leave constantly. Clients re-announce to the tracker about every 30 minutes (the tracker sets the interval) and re-announce to the DHT periodically before stored entries expire. They keep a few dozen connections open and replace dropped ones from the peer list.</p>
          </section>
          <section>
            <h3>Piece Corruption and Anti-Poisoning</h3>
            <p>Every piece is verified against its SHA-1 hash before it is marked complete or announced. On a mismatch the piece is discarded and re-requested from other peers, and peers that repeatedly contribute to failed pieces are banned.</p>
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
            <p>In a client-server design the origin bandwidth is the bottleneck, and its cost grows linearly with downloaders. In a swarm each downloader also uploads, so 10,000 peers at 1 Mbps add 10 Gbps of capacity, while the origin only has to send each piece once. The gain is cost and scale, and it is not magic speed, since each leecher still gets about 1.25 Mbps in the flash crowd.</p>
          </section>
          <section>
            <h3>Magnet Links and Trackerless Torrents</h3>
            <p>A magnet URI carries only the 20-byte info hash. The client finds peers through the DHT, then fetches the info dictionary from those peers using the ut_metadata extension and checks it against the info hash, so no .torrent hosting is needed.</p>
          </section>
          <section>
            <h3>WebTorrent: Browser-Based P2P</h3>
            <p>WebTorrent exchanges data between browsers over WebRTC data channels, with signaling through WebSocket trackers. This is where STUN and TURN belong, because browsers cannot open raw TCP or UDP sockets, and it can cut CDN egress for streaming video.</p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on rarest-first scheduling, tit-for-tat incentives and Kademlia DHT routing.</p>
                <ul className="minute-cut-list">
                  <li>2 MiB pieces with SHA-1 hash verification per piece (8 min)</li>
                  <li>Rarest-first piece scheduling across active peer connections (9 min)</li>
                  <li>Tracker and Kademlia DHT for robust peer discovery (8 min)</li>
                </ul>
              </li>
              <li>Frame the design around content-addressed chunking, where the 20-byte info hash identifies the swarm and the piece hashes give integrity verification for free.</li>
              <li>Detail how trackers and the DHT provide peer discovery, with clients keeping a few dozen connections and replacing churned peers continuously.</li>
              <li>Explain rarest-first piece selection: prioritizing the pieces held by the fewest peers accelerates overall swarm completion and prevents missing tail chunks.</li>
              <li>Walk through tit-for-tat choking. Upload slots go to the 3 fastest peers that upload to you, and one optimistic slot rotates every 30 seconds to probe new peers.</li>
              <li>Describe endgame mode, where the last outstanding blocks are requested from all unchoked peers in parallel to prevent tail stalls.</li>
              <li>Explain cryptographic verification: every piece is validated via SHA-1 upon receipt, corrupt chunks are discarded, and offending peers are blacklisted.</li>
              <li>Highlight the common pitfall of downloading pieces in sequential order, which ignores rarest-first and starves the swarm of rare pieces.</li>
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
          <p>P2P systems trade decentralization against discoverability, which is tracker simplicity against DHT complexity.</p>
          <section>
            <h3>Choking and Unchoking Algorithm: State Machine</h3>
            <p>Four flags per connection drive upload throttling and reciprocal bandwidth allocation.</p>
            <ContentTable
              headers={["Connection flag", "Meaning"]}
              rows={[
                { "Connection flag": "am_choking", "Meaning": "This node is not uploading to the remote peer" },
                { "Connection flag": "am_interested", "Meaning": "This node wants pieces the remote peer has" },
                { "Connection flag": "peer_choking", "Meaning": "The remote peer is not uploading to us" },
                { "Connection flag": "peer_interested", "Meaning": "The remote peer wants pieces we have" },
              ]}
            />
            <FlowList items={[
              { title: "Connection established", children: "Bitfields are exchanged and interest flags are set." },
              { title: "Every 10 seconds", children: "Rank interested peers by the rate they upload to us and unchoke the top 3." },
              { title: "Every 30 seconds", children: "Rotate the optimistic unchoke slot to one random interested peer." },
            ]} />
            <h4>Seeder policy</h4>
            <p>A seeder downloads nothing, so there is no upload rate to reward. Older clients unchoke the peers they can upload to fastest, which spreads data quickly. Newer clients rotate unchoke slots round-robin, so one fast peer cannot hog the seed.</p>
          </section>

          <section>
            <h3>Routing Table Maintenance in Kademlia</h3>
            <p>When a message arrives from node X, the local node computes the XOR distance and picks the matching k-bucket. If the bucket is full, the node pings the least-recently-seen entry. If that contact responds, it is kept and node X is dropped, because nodes that have been up longer tend to stay up longer. A bucket with no activity for 15 minutes is refreshed with a lookup.</p>
          </section>

          <section>
            <h3>Why Piece Size Matters</h3>
            <p>Piece size trades metadata size and disk efficiency against scheduling flexibility.</p>
            <ContentTable
              headers={["Piece size", "Benefits", "Costs"]}
              rows={[
                { "Piece size": "Small piece size (256 KB)", "Benefits": "Finer granularity gives rarest-first more choices and lets a peer start uploading sooner. Less data is wasted when one piece fails its hash check", "Costs": "For 4 GB that is 16,384 pieces and a ~320 KB hash list in the .torrent, plus more have messages" },
                { "Piece size": "Large piece size (4 MB)", "Benefits": "Smaller .torrent (1,024 pieces, ~20 KB of hashes) and less protocol overhead. Better sequential disk I/O", "Costs": "A peer cannot upload a piece until it has all of it, so reciprocation starts later, and a failed hash check wastes 4 MB" },
              ]}
            />
            <p><strong>Our choice:</strong> 2 MiB, which gives 2,048 pieces and ~40 KB of hashes. Clients usually pick the piece size so the hash list stays small, and for very large files that means pieces of several MB.</p>
          </section>
        </div>
      ),
    },
  ],
};

