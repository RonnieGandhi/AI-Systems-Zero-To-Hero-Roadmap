export const diagram1 = `Client
  │  ┌───────────────┐
  ├──►  NameNode/Master   ← metadata: filename → block locations
  │    (single active)      in-memory for speed; backed by edit log + fsimage
  │
  │  ┌─────────────────────────────────────┐
  └──► DataNode 1    DataNode 2    DataNode 3   ...
       [Block A, C]   [Block B, A]   [Block C, B]
       
       (each block: typically 64–128 MB, replicated 3×)`;

export const diagram2 = `1. Client → NameNode: "Create file /data/events.log"
2. NameNode → Client: "Write block 0 to DataNode 1 (pipeline: DN1 → DN2 → DN3)"
3. Client → DN1: Chunk of data
4. DN1 → DN2: Forward chunk
5. DN2 → DN3: Forward chunk
6. DN3 → DN2 → DN1 → Client: ACK chain
7. Client → NameNode: "Block 0 complete"
8. NameNode updates metadata`;

export const diagram3 = `1. Client → NameNode: "Read /data/events.log, block 0"
2. NameNode → Client: "Block 0 replicas: DN3 (closest), DN1 (further), DN2 (furthest)"
3. Client → DN3: Read block 0
4. If DN3 fails → Client → DN1: Read block 0 (transparent failover)`;

