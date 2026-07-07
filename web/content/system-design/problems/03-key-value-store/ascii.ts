export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                            CLIENT                                      │
│                                                                        │
│  put(key, value, consistency=QUORUM)                                   │
│  get(key, consistency=QUORUM)                                          │
└───────────────────────────┬────────────────────────────────────────────┘
                            │
┌───────────────────────────▼───────────────────────────────────────────┐
│                    CLIENT LIBRARY / COORDINATOR                       │
│                                                                       │
│  1. Hash key → position on consistent hash ring                       │
│     slot = hash(key) % 2^128                                          │
│  2. Walk clockwise → find first node (= coordinator)                  │
│  3. Coordinator handles request:                                      │
│                                                                       │
│  WRITE PATH:                          READ PATH:                      │
│  ┌─────────────────────────────┐      ┌────────────────────────────┐  │
│  │ 1. Append to local WAL      │      │ 1. Send read to N replicas │  │
│  │    (fsync for durability)   │      │ 2. Wait for R responses    │  │
│  │ 2. Write to MemTable        │      │ 3. Return highest timestamp│  │
│  │    (in-memory skip list)    │      │ 4. If versions differ →    │  │
│  │ 3. Forward to N-1 replicas  │      │    READ REPAIR: send latest│  │
│  │ 4. Wait for W acks          │      │    to stale replicas       │  │
│  │ 5. Return success to client │      │                            │  │
│  │                             │      │ Read from each node:       │  │
│  │ If a replica is DOWN:       │      │  a. Check MemTable (newest)│  │
│  │  → Hinted Handoff: write    │      │  b. Check Bloom Filters    │  │
│  │    to substitute node with  │      │     per SSTable            │  │
│  │    hint = {target, data}    │      │  c. If BF says "maybe" →   │  │
│  │  → When target recovers,    │      │     read SSTable index →   │  │
│  │    forward hinted data      │      │     read data block        │  │
│  └─────────────────────────────┘      │  d. Return first match     │  │
│                                       └────────────────────────────┘  │
└───────────────────────────────────────────────────────────────────────┘

┌───────────────────────────────────────────────────────────────────────┐
│                    CONSISTENT HASH RING                               │
│                                                                       │
│           vnode_A3        vnode_B1                                    │
│              \\             /                                          │
│    vnode_C2 ── ○────○────○ ── vnode_A1                                │
│              /   RING      \\                                          │
│    vnode_B3 ── ○────○────○ ── vnode_C1                                │
│              \\              /                                         │
│           vnode_A2        vnode_B2                                    │
│                                                                       │
│  Each physical node → 150-200 virtual nodes on ring                   │
│  Key hashes to a position → walk clockwise to first vnode             │
│  Next N-1 DISTINCT physical nodes = replicas                          │
│  Adding a node: only ~1/N of keys migrate (minimal disruption)        │
└───────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    STORAGE NODE (each of N nodes)                      │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │  MemTable (In-Memory)                                            │  │
│  │  • Sorted skip list (O(log n) insert/lookup)                     │  │
│  │  • Threshold: 64 MB → flush to disk as immutable SSTable         │  │
│  │  • Concurrent reads during flush (swap to new MemTable)          │  │
│  └──────────────────────┬───────────────────────────────────────────┘  │
│                         │ flush (when 64 MB)                           │
│  ┌──────────────────────▼───────────────────────────────────────────┐  │
│  │  WAL (Write-Ahead Log)                                           │  │
│  │  • Append-only file, fsynced on every write (durability)         │  │
│  │  • On crash: replay WAL to reconstruct MemTable                  │  │
│  │  • Format: │ CRC │ timestamp │ key_len │ val_len │ key │ value │ │  │
│  │  • Truncated after MemTable flush completes                      │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                         │                                              │
│  ┌──────────────────────▼───────────────────────────────────────────┐  │
│  │  SSTables (Sorted String Tables — Immutable on Disk)             │  │
│  │                                                                  │  │
│  │  Level 0: [SST-1] [SST-2] [SST-3]  ← freshly flushed, may        │  │
│  │                                       overlap in key ranges      │  │
│  │  Level 1: [SST-A─────────] [SST-B─────────]  ← compacted,        │  │
│  │                                                 non-overlapping  │  │
│  │  Level 2: [SST-X───────────────] [SST-Y───────────────]          │  │
│  │                                                                  │  │
│  │  Each SSTable contains:                                          │  │
│  │   • Data blocks (sorted key-value pairs, compressed)             │  │
│  │   • Sparse index (key → block offset)                            │  │
│  │   • Bloom filter (false positive ~1%, eliminates 99% disk reads) │  │
│  │   • Footer (metadata, compression codec, checksum)               │  │
│  │                                                                  │  │
│  │  Compaction (background):                                        │  │
│  │   • Size-tiered: merge similarly-sized SSTables (write-optimized)│  │
│  │   • Leveled: non-overlapping levels, 10x size growth per level   │  │
│  │     (read-optimized)                                             │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │  Merkle Tree (Anti-Entropy)                                      │  │
│  │                                                                  │  │
│  │  • One per key range owned by this node                          │  │
│  │  • Leaf = hash(key + value)                                      │  │
│  │  • Parent = hash(left_child + right_child)                       │  │
│  │  • Periodically compare root hash with replica's root hash       │  │
│  │  • If roots differ → walk tree to find divergent leaves          │  │
│  │  • Sync only divergent keys (bandwidth-efficient repair)         │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                    CLUSTER MANAGEMENT                                  │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │  Gossip Protocol (Decentralized Failure Detection)               │  │
│  │                                                                  │  │
│  │  Every 1 second, each node:                                      │  │
│  │   1. Pick a random peer                                          │  │
│  │   2. Exchange membership state:                                  │  │
│  │      {node_id, status, heartbeat_counter, token_ranges, load}    │  │
│  │   3. Merge: take max(heartbeat_counter) per node                 │  │
│  │                                                                  │  │
│  │  Failure detection: Phi Accrual Failure Detector                 │  │
│  │   • Track heartbeat inter-arrival times (mean + stddev)          │  │
│  │   • phi = -log10(P(no heartbeat for this long))                  │  │
│  │   • phi > 8 → declare node SUSPECT → after grace period → DEAD   │  │
│  │   • Advantage over fixed timeout: adapts to network conditions   │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │  Hinted Handoff (Temporary Failure Handling)                     │  │
│  │                                                                  │  │
│  │  Node B is down. Write for key K (replicas = A, B, C):           │  │
│  │   1. Coordinator writes to A and C (both alive)                  │  │
│  │   2. For B's copy: write to substitute node D with hint:         │  │
│  │      hint = {target: B, key: K, value: V, timestamp: T}          │  │
│  │   3. When B recovers (detected via gossip):                      │  │
│  │      D forwards all hinted data to B                             │  │
│  │   4. D deletes the hints after B acknowledges                    │  │
│  │                                                                  │  │
│  │  Hint TTL: 3 hours (if B doesn't recover, hints are dropped      │  │
│  │  and full repair via Merkle trees is needed)                     │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │  Conflict Resolution                                             │  │
│  │                                                                  │  │
│  │  Option 1 — Vector Clocks (Dynamo):                              │  │
│  │   {node_A: 3, node_B: 1} vs {node_A: 2, node_C: 1}               │  │
│  │   Neither dominates → CONFLICT → return both to client           │  │
│  │   Client merges (application-aware resolution)                   │  │
│  │                                                                  │  │
│  │  Option 2 — Last-Write-Wins (Cassandra):                         │  │
│  │   Compare timestamps → highest wins → simpler but may lose data  │  │
│  │   Use Hybrid Logical Clocks to avoid wall-clock skew issues      │  │
│  └──────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
`;

export const sstableLayout = `
┌───────────────────────────────────────────┐
│ Data Block 1                              │
│  key1 | timestamp | value1                │
│  key2 | timestamp | value2                │
│  ...                                      │
├───────────────────────────────────────────┤
│ Data Block 2                              │
│  ...                                      │
├───────────────────────────────────────────┤
│ Index Block (sparse index)                │
│  key1 → offset_block1                     │
│  key100 → offset_block2                   │
├───────────────────────────────────────────┤
│ Bloom Filter                              │
├───────────────────────────────────────────┤
│ Footer (metadata, version, compression)   │
└───────────────────────────────────────────┘
`;
