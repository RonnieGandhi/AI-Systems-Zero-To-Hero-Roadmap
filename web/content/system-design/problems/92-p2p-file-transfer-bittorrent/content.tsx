import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "File size", value: "4 GB (typical movie)" },
  { metric: "Piece size", value: "2 MB ? 2,000 pieces" },
  { metric: "Peers in swarm", value: "10,000" },
  { metric: "Seeders (have complete file)", value: "2,000" },
  { metric: "Leechers (downloading)", value: "8,000" },
  { metric: "Per-peer upload capacity", value: "1 Mbps avg" },
  { metric: "Total swarm upload capacity", value: "10,000 × 1 Mbps = 10 Gbps" },
  { metric: "Download time (single peer)", value: "4 GB / 10 Mbps combined = ~30 min" },
];

const rarestFirst = `Problem: If everyone downloads piece 1 first, piece 1 becomes common
         and rare pieces might become unavailable if the only seeder leaves

Rarest-first:
  1. Track which pieces each connected peer has (via bitfield + have messages)
  2. Count availability of each piece across all connected peers
  3. Download the piece with LOWEST availability first
  4. Exception: first few pieces ? random (get something to upload ASAP)

Example:
  Piece 1: available from 50 peers  ? low priority
  Piece 42: available from 2 peers  ? HIGH priority (download NOW)
  Piece 99: available from 1 peer   ? CRITICAL priority
  
  If the 1 peer with piece 99 leaves ? piece 99 lost forever ? swarm can't complete`;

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
  - Nash equilibrium: everyone uploads ? everyone benefits`;

const dhtLookup = `Setup: NodeA = 01101001, info_hash = 01100011
  XOR distance = 00001010 (= 10 decimal)

  Iteration 1: Pick a=3 closest known nodes to target
    Send find_node(01100011) to all 3 in parallel (UDP)

  Iteration 2: Closest node responds with ITS closest nodes
    [01100001, 01100010, 01100100]
    01100010 ? 01100011 = 00000001 (dist=1) ? EVEN CLOSER!
    Send find_node to these new closer nodes

  Iteration 3: Node 01100010 responds: [01100011] ? This IS the target!
    Send get_peers(info_hash) ? receives peer list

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
  Seeders have all pieces ? nobody uploads TO them
  Instead: unchoke peers with fastest DOWNLOAD rate`;

const wireProtocol = `# Peer handshake (TCP)
<pstrlen=19><pstr="BitTorrent protocol"><reserved=8 bytes>
<info_hash=20 bytes><peer_id=20 bytes>

# Messages:
choke          ? "I won't upload to you"
unchoke        ? "I will upload to you"
interested     ? "I want pieces you have"
not interested ? "I don't need anything from you"
have           ? "I just completed piece #42"
bitfield       ? "Here's a bitmap of all pieces I have"
request        ? "Send me piece #42, offset 0, length 16384"
piece          ? "Here's the data for piece #42"`;

const pieceSizeTradeoff = `Small pieces (256 KB):
  ? Fine-grained piece selection ? better rarest-first distribution
  ? Faster initial upload capability
  ? Less data wasted if piece fails hash check
  ? More SHA-1 hashes in .torrent file
  ? More protocol overhead, more seeks on HDD

Large pieces (4 MB):
  ? Smaller .torrent file, less protocol overhead
  ? Better sequential disk I/O
  ? Slower to complete first piece
  ? More data wasted on hash failure

Industry standard: 256 KB – 2 MB (adaptive based on total file size)`;

export const content: ProblemContent = {
  slug: "92-p2p-file-transfer-bittorrent",
  title: "Design a P2P File Transfer System (like BitTorrent)",
  order: 92,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Scalability</strong>: More downloaders = more bandwidth (opposite of client-server!)</li>
          <li><strong>Fault Tolerance</strong>: Any peer can leave at any time without affecting others</li>
          <li><strong>Decentralization</strong>: No single point of failure (DHT for trackerless mode)</li>
          <li><strong>Integrity</strong>: Corrupted pieces detected and re-downloaded from another peer</li>
          <li><strong>Fairness</strong>: Tit-for-tat prevents free-riding</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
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
      title: "Protocol",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>BitTorrent Wire Protocol</h3>
            <CodeBlock language="text" code={wireProtocol} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Models",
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

info_hash = SHA-1(bencoded info dict) ? 20-byte identifier`} />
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
      title: "Fault Tolerance & Deep Dives",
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
            <p>magnet:?xt=urn:btih:&lt;info_hash&gt; — No .torrent file needed. Piece hashes fetched from peers via extension protocol. DHT used for initial peer discovery. Fully decentralized.</p>
          </section>
          <section>
            <h3>WebTorrent</h3>
            <p>Browser-based P2P using WebRTC data channels. WebRTC signaling via WebSocket tracker. Same algorithms. Use case: streaming video P2P to reduce CDN costs.</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Choking/Unchoking Algorithm — State Machine</h3>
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
