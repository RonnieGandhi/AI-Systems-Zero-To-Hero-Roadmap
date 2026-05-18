export const diagram1 = `                    ROOT = H(AB || CD)
                  /                    \
          AB = H(A || B)          CD = H(C || D)
         /        \              /        \
    A=H(B1)   B=H(B2)     C=H(B3)   D=H(B4)
      ↑         ↑           ↑         ↑
    Block 1   Block 2    Block 3   Block 4`;

export const diagram2 = `Replica 1 Root: 0xA3F1        Replica 2 Root: 0xB742
  │ Different!                      │
Replica 1 AB: 0x7C4D           Replica 2 AB: 0x7C4D
  Same → left subtree OK       │
Replica 1 CD: 0x8E92           Replica 2 CD: 0xD3F5
  │ Different!                      │
Replica 1 C: 0x1A2B            Replica 2 C: 0x1A2B
  Same → C subtree OK          │
Replica 1 D: 0x9B3C            Replica 2 D: 0x5F8A
  Different → Block 4 needs repair!`;

export const diagram3 = `Cassandra uses Merkle trees for read-repair and anti-entropy:
1. Build Merkle tree of data on each replica
2. Compare trees → find divergent partitions
3. Stream only the differing data between replicas
4. Avoids full data transfer for minor inconsistencies`;

export const diagram4 = `Dropbox uses Merkle-like trees:
1. Server + Client both have file system tree with hashes
2. Compare root → if different, recursively compare
3. Only upload/download changed blocks (not entire files)
4. Bandwidth minimized: only changed data moves`;

export const diagram5 = `Git's object model IS a Merkle tree:
  Commit → points to tree → blobs (file contents)
  SHA-1 of content = content-addressable storage
  Two commits with same tree SHA = identical state`;

