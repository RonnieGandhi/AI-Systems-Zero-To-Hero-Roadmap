export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                   TORRENT ECOSYSTEM                                    │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  TRACKER (Optional — Centralized Peer Discovery)           │        │
│  │                                                            │        │
│  │  - Maintains list of peers per torrent (info_hash)         │        │
│  │  - Peer announces: "I have this torrent, here's my IP"     │        │
│  │  - On request: returns random subset of peers (50-200)     │        │
│  │  - Does NOT transfer any file data                         │        │
│  │  - Stateless: just a rendezvous point                      │        │
│  │  - Can be replaced by DHT (trackerless mode)               │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  DHT NETWORK (Kademlia — Distributed Hash Table)           │        │
│  │                                                            │        │
│  │  - Every peer is a DHT node (stores subset of peer lists)  │        │
│  │  - Key: info_hash → Value: list of peers with that torrent │        │
│  │  - Lookup: O(log N) hops to find responsible node          │        │
│  │  - announce_peer: "I have torrent X" → stored in DHT       │        │
│  │  - get_peers: "Who has torrent X?" → returns peer list     │        │
│  │  - No central server needed (fully decentralized)          │        │
│  │                                                            │        │
│  │  Node ID: 160-bit random (same space as SHA-1 info_hash)   │        │
│  │  Distance: XOR metric — d(A,B) = A ⊕ B                    │        │
│  │  Routing table: K-buckets (k=8 peers per distance range)   │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  PEER A (Leecher → Seeder)                                 │        │
│  │                                                            │        │
│  │  ┌────────────────────────────────────────┐                │        │
│  │  │  BitTorrent Client                     │                │        │
│  │  │                                        │                │        │
│  │  │  1. Parse .torrent file / magnet link  │                │        │
│  │  │     → Get info_hash, piece hashes,     │                │        │
│  │  │       file names, tracker URL          │                │        │
│  │  │                                        │                │        │
│  │  │  2. Contact tracker / DHT              │                │        │
│  │  │     → Get list of peers                │                │        │
│  │  │                                        │                │        │
│  │  │  3. Connect to peers (TCP)             │                │        │
│  │  │     → Exchange bitfield:               │                │        │
│  │  │       "I have pieces [1,3,7,42]"       │                │        │
│  │  │                                        │                │        │
│  │  │  4. Request pieces from peers          │                │        │
│  │  │     → Rarest-first strategy            │                │        │
│  │  │     → Download from multiple peers     │                │        │
│  │  │       simultaneously (pipelining)      │                │        │
│  │  │                                        │                │        │
│  │  │  5. Verify each piece (SHA-1 hash)     │                │        │
│  │  │     → If valid: mark as complete       │                │        │
│  │  │     → If corrupt: re-download          │                │        │
│  │  │                                        │                │        │
│  │  │  6. Upload pieces to other peers       │                │        │
│  │  │     → Tit-for-tat: prioritize peers    │                │        │
│  │  │       who upload to you                │                │        │
│  │  │     → Optimistic unchoking: randomly   │                │        │
│  │  │       try new peers every 30s          │                │        │
│  │  │                                        │                │        │
│  │  │  7. All pieces complete → become Seeder│                │        │
│  │  └────────────────────────────────────────┘                │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
│  Peer B ─── TCP ──── Peer A ─── TCP ──── Peer C                        │
│       ↕                    ↕                    ↕                      │
│  Peer D ─── TCP ──── Peer E ─── TCP ──── Peer F                        │
│                                                                        │
│  Each peer simultaneously uploads AND downloads different pieces       │
│  A downloads piece 42 from B while uploading piece 7 to D              │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  FILE → PIECES (typical: 256 KB – 4 MB per piece)          │        │
│  │                                                            │        │
│  │  movie.mkv (2 GB) → info_hash = SHA-1(metadata)            │        │
│  │    piece 0: [256 KB] → SHA-1 hash in .torrent              │        │
│  │    piece 1: [256 KB] → SHA-1 hash                          │        │
│  │    ...                                                     │        │
│  │    piece N: [remainder]                                    │        │
│  │                                                            │        │
│  │  Rarest-first: download least-common piece first             │        │
│  │    → maximizes swarm health, you become seeder faster      │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
