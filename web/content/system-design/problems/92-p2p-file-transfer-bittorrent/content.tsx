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
  { metric: "Download time (single peer)", calculation: "4 GB / 10 Mbps combined", value: "~53 min" },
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
  companies: ["BitTorrent","Netflix","Spotify","Valve"],
  relatedConcepts: ["02-client-server-vs-peer-to-peer","05-consistent-hashing","27-merkle-tree","28-gossip-protocol"],
  seniorDepth: {
  "slug": "92-p2p-file-transfer-bittorrent",
  "targetLevel": "staff",
  "sheetGuidance": {
    "arch75": "Staff level: multi-region, cost at scale, migration path, and production metrics."
  },
  "preamble": {
    "prompt": "Design P2P File Transfer System (like BitTorrent).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Piece selection (rarest first), Peer discovery (DHT/tracker), Tit-for-tat incentive?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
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
      "Clarify scale (DAU, QPS, data volume) for p2p file transfer bittorrent in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Piece selection (rarest first)?",
      "answer": "Piece selection (rarest first): When designing piece selection (rarest first) in p2p file transfer bittorrent, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare piece selection (rarest first) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design peer discovery (DHT/tracker)?",
      "answer": "peer discovery (DHT/tracker): When designing peer discovery (dht/tracker) in p2p file transfer bittorrent, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare peer discovery (dht/tracker) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design tit-for-tat incentive?",
      "answer": "tit-for-tat incentive: When designing tit-for-tat incentive in p2p file transfer bittorrent, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare tit-for-tat incentive to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design NAT traversal (STUN/TURN)?",
      "answer": "NAT traversal (STUN/TURN): When designing nat traversal (stun/turn) in p2p file transfer bittorrent, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare nat traversal (stun/turn) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design swarm management?",
      "answer": "swarm management: tracker for peer discovery; rarest-first chunk exchange. NAT via STUN/TURN. SHA-1 per chunk for integrity.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core p2p file transfer bittorrent flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
        <CapacityTable rows={capacityRows} />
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
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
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
