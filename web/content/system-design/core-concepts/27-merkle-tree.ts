export const title = "Merkle Tree";
export const summary = "| | |";
export const content = `# Merkle Tree

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Low-Medium — appears in sync, consistency, and integrity discussions |
| **Prerequisites** | Consistent Hashing (05), Replication & Failover (08) |
| **Taught in** | KV Store, Dropbox (delta sync), Blob Storage, Distributed Consensus, P2P File Transfer, Blockchain |

## Why Interviewers Ask This

"How do you efficiently detect differences between two replicas with terabytes of data?" Merkle trees. Interviewers use this to test whether you understand incremental data comparison at scale. If your answer is "compare every file hash," you'll transfer the entire dataset to find one changed block. A Merkle tree finds the difference in O(log n) comparisons.

## What It Is

A Merkle tree (hash tree) is a tree where:
- **Leaf nodes** contain hashes of data blocks
- **Internal nodes** contain hashes of their children concatenated
- **Root hash** represents the entire dataset

\`\`\`
                    ROOT = H(AB || CD)
                  /                    \
          AB = H(A || B)          CD = H(C || D)
         /        \              /        \
    A=H(B1)   B=H(B2)     C=H(B3)   D=H(B4)
      ↑         ↑           ↑         ↑
    Block 1   Block 2    Block 3   Block 4
\`\`\`

## How It Detects Differences (Anti-Entropy)

Two replicas compare their trees to find divergent data:

\`\`\`
Replica 1 Root: 0xA3F1        Replica 2 Root: 0xB742
  │ Different!                      │
Replica 1 AB: 0x7C4D           Replica 2 AB: 0x7C4D
  Same → left subtree OK       │
Replica 1 CD: 0x8E92           Replica 2 CD: 0xD3F5
  │ Different!                      │
Replica 1 C: 0x1A2B            Replica 2 C: 0x1A2B
  Same → C subtree OK          │
Replica 1 D: 0x9B3C            Replica 2 D: 0x5F8A
  Different → Block 4 needs repair!
\`\`\`

Only 4 hash comparisons to find the divergent block out of 4 blocks, instead of comparing all 4 data blocks byte-by-byte.

For 1 million blocks: finds divergence in ~20 hash comparisons instead of 1 million block transfers.

## Interview Use Cases

### 1. Replica Synchronization (Cassandra, Dynamo)

\`\`\`
Cassandra uses Merkle trees for read-repair and anti-entropy:
1. Build Merkle tree of data on each replica
2. Compare trees → find divergent partitions
3. Stream only the differing data between replicas
4. Avoids full data transfer for minor inconsistencies
\`\`\`

### 2. Dropbox / Delta Sync

\`\`\`
Dropbox uses Merkle-like trees:
1. Server + Client both have file system tree with hashes
2. Compare root → if different, recursively compare
3. Only upload/download changed blocks (not entire files)
4. Bandwidth minimized: only changed data moves
\`\`\`

### 3. Blockchain / Data Integrity

\`\`\`
Bitcoin block header = Merkle root of all transactions in the block.
SPV (Simplified Payment Verification): verify a transaction is in a block 
without downloading the entire block.
\`\`\`

### 4. Git Version Control

\`\`\`
Git's object model IS a Merkle tree:
  Commit → points to tree → blobs (file contents)
  SHA-1 of content = content-addressable storage
  Two commits with same tree SHA = identical state
\`\`\`

## Trade-offs

| Aspect | Behavior |
|---|---|
| **Build cost** | O(n) — must hash every data block (expensive for millions of blocks) |
| **Storage overhead** | 2× number of blocks × hash size (internal node count ≈ leaf count) |
| **Update cost** | O(log n) — only update path to root (efficient for incremental changes) |
| **Comparison cost** | O(log n) comparisons to find a single difference |
| **Network cost for sync** | Only differing blocks transferred; no full dataset comparison |
| **Hash collisions** | Use cryptographic hash (SHA-256) to avoid collisions; negligible risk |

## Merkle Tree Variants

| Variant | Description | Use |
|---|---|---|
| **Standard Merkle Tree** | Binary tree of hashes | General integrity, sync, Git |
| **Merkle Patricia Tree** | Compressed trie with Merkle hashing | Ethereum state trie |
| **Sparse Merkle Tree** | Fixed-size (2^256 leaves); proofs of non-inclusion | Blockchain state proofs |
| **Merkle DAG** | Directed acyclic graph of hashes (not strictly a tree) | IPFS, Git (commit graph) |

## When to Use Merkle Trees

- Comparing large datasets between two nodes
- Efficient incremental synchronization (only transfer changed blocks)
- Verifying data integrity without trusting the data source
- Proving inclusion of a specific item in a large dataset (Merkle proofs)
- When rebuild cost (O(n)) is acceptable (done periodically, not per-write)

## When NOT to Use Merkle Trees

- Write-heavy workloads (too expensive to rebuild after every write)
- Small datasets (overhead > benefit; just compare directly)
- When you need real-time synchronization (trees are built periodically)
- When simple hash of the entire dataset is sufficient (only need to know IF different, not WHERE)

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Rebuilding too frequently | O(n) cost for every write kills performance | "Trees built periodically (e.g., every N minutes or on demand); incremental updates when possible" |
| Using non-cryptographic hash | Collisions → false equivalence → data inconsistency | "SHA-256 for collision resistance; the computational cost is acceptable for periodic builds" |
| Ignoring build cost | "We'll use Merkle trees" but database has 1B records → hours to build | "We build incrementally or shard the tree (one tree per partition)" |
| Assuming real-time consistency | Merkle trees detect inconsistency eventually, not immediately | "Merkle trees for anti-entropy background process; replication for real-time consistency" |

## Where This Appears Across the 103 Problems

- **KV Store** (Problem 10): Cassandra-style read-repair and anti-entropy using Merkle trees
- **Dropbox** (Problem 19): Delta sync — file tree with hashes to detect changed chunks
- **Blob Storage S3** (Problem 15 Batch 2): Block-level integrity verification
- **P2P File Transfer** (Problem 30 Batch 2): Chunk hash verification in BitTorrent (piece hashes form a Merkle tree-like structure)
- **Distributed Consensus** (Problem 30): State machine replication verification

## 5-Minute Revision Card

- Merkle tree: leaf = hash(data block), parent = hash(left || right), root = hash of everything
- Difference detection: compare roots → if different, recurse → O(log n) to find differing block
- Build cost: O(n) — must hash all blocks. Update cost: O(log n) — only root path changes.
- Use: replica sync (Cassandra anti-entropy), delta sync (Dropbox), integrity (blockchain), content-addressing (Git)
- Hash: cryptographic (SHA-256) to avoid collisions. Non-crypto for performance if collision risk acceptable.
- Not for: write-heavy (too expensive), real-time (periodic builds), small datasets (overhead > benefit)`;
