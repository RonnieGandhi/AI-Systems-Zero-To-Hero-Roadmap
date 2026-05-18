export const diagram1 = `
               Distributed Quorum Overlap (R + W > N)                              
  Total Nodes Fleet (N = 3 Nodes)
  ┌────────────────────────────────────────────────────────┐
  │                 Node 1       Node 2       Node 3       │
  └────────────────────────────────────────────────────────┘
  
  Write Quorum (W = 2 Nodes): Nodes must acknowledge write
  ┌─────────────────────────────┐
  │         Node 1       Node 2 │
  └─────────────────────────────┘
  
  Read Quorum (R = 2 Nodes): Nodes must respond to read
                ┌─────────────────────────────┐
                │        Node 2       Node 3  │
                └─────────────────────────────┘
                             ▲
                     Overlapping Node
                (Guarantees reading latest value!)`;
