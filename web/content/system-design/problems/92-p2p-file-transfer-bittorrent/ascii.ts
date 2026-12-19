export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                   TORRENT ECOSYSTEM                                    │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  TRACKER (Optional: Centralized Peer Discovery)            │        │
│  │                                                            │        │
│  │  - Maintains list of peers per torrent (info_hash)         │        │
│  │  - Peer announces: "I have this torrent, here's my IP"     │        │
│  │  - On request: returns a random subset (default 50 peers)  │        │
│  │  - Does NOT transfer any file data                         │        │
│  │  - Announce interval ~30 min: ~5.6 req/sec per 10K peers   │        │
│  │  - Can be replaced by DHT (trackerless mode)               │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
│  ┌────────────────────────────────────────────────────────────┐        │
│  │  DHT NETWORK (Kademlia: Distributed Hash Table)            │        │
│  │                                                            │        │
│  │  - Peers run DHT nodes (store subsets of peer lists)       │        │
│  │  - Key: info_hash → Value: list of peers with that torrent │        │
│  │  - Lookup: O(log N) steps via get_peers over UDP           │        │
│  │  - announce_peer: "I have torrent X" → stored in DHT       │        │
│  │  - get_peers: "Who has torrent X?" → returns peer list     │        │
│  │  - No central server needed (fully decentralized)          │        │
│  │                                                            │        │
│  │  Node ID: 160-bit random (same space as SHA-1 info_hash)   │        │
│  │  Distance: XOR metric: d(A,B) = A ⊕ B                      │        │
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
│  │  │  3. Connect to peers (TCP or uTP)      │                │        │
│  │  │     → Exchange bitfield (pieces held): │                │        │
│  │  │       "I have pieces [1,3,7,42]"       │                │        │
│  │  │                                        │                │        │
│  │  │  4. Request 16 KiB blocks from peers   │                │        │
│  │  │     → Rarest-first, endgame at the tail│                │        │
│  │  │     → Download from multiple peers     │                │        │
│  │  │       simultaneously (pipelining)      │                │        │
│  │  │                                        │                │        │
│  │  │  5. Verify each piece (SHA-1 hash)     │                │        │
│  │  │     → If valid: mark as complete       │                │        │
│  │  │     → If corrupt: re-download          │                │        │
│  │  │                                        │                │        │
│  │  │  6. Upload pieces to other peers       │                │        │
│  │  │     → Tit-for-tat: prioritize peers    │                │        │
│  │  │       who upload to you (3 slots)      │                │        │
│  │  │     → Optimistic unchoke: 1 slot,      │                │        │
│  │  │       random peer, rotated every 30s   │                │        │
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
│  │  FILE → PIECES (this design: 2 MiB per piece)              │        │
│  │                                                            │        │
│  │  movie.mkv (4 GiB) → info_hash = SHA-1(info dict)          │        │
│  │    piece 0: [2 MiB] → SHA-1 hash in .torrent               │        │
│  │    piece 1: [2 MiB] → SHA-1 hash                           │        │
│  │    ...                                                     │        │
│  │    piece 2,047: last piece → 2,048 hashes, ~40 KB          │        │
│  │                                                            │        │
│  │  Rarest-first: download least-common piece first           │        │
│  │    → maximizes swarm health, you become seeder faster      │        │
│  └────────────────────────────────────────────────────────────┘        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
