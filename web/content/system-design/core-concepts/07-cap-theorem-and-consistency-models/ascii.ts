export const diagram1 = `
          Distributed Quorum Overlap (N=3, W=2, R=2  →  R + W > N)

  Cluster:  ┌──────────┐  ┌──────────┐  ┌──────────┐
            │  Node 1  │  │  Node 2  │  │  Node 3  │
            └──────────┘  └──────────┘  └──────────┘

  WRITE (W=2): coordinator waits for 2 acks
            ┌──────────┐  ┌──────────┐
            │  Node 1  │  │  Node 2  │  ✓ written
            └──────────┘  └──────────┘

  READ  (R=2): coordinator reads from 2 nodes, returns newest version
                        ┌──────────┐  ┌──────────┐
                        │  Node 2  │  │  Node 3  │  ✓ overlap with write set
                        └──────────┘  └──────────┘
                                  ▲
                          Node 2 seen in BOTH paths
                          → read sees latest acked write

  Tune down W or R for lower latency; R + W ≤ N allows stale reads (AP-leaning).`;

export const diagram2 = `
          CAP During Network Partition (pick one)

  BEFORE partition:          AFTER partition (P):

       ┌─────────┐                 ┌─────────┐   ╳   ┌─────────┐
       │ Region A│◄───────────────►│ Region A│       │ Region B│
       │ + Leader│                 │ Leader  │       │ Leader? │
       └─────────┘                 └────┬────┘       └────┬────┘
                                        │                 │
  CP choice: reject writes on minority  │                 │ AP choice: accept writes
  side until quorum heals               ▼                 ▼ on both sides; reconcile later
                                   (consistent)      (available, eventual merge)`;
