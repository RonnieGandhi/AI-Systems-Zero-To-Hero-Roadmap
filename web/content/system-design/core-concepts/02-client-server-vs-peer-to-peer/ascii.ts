export const diagram1 = `     Client-Server (Central)             Peer-to-Peer (Decentralized)
     
         ┌───────────┐                       ┌──────┐      ┌──────┐
         │  Server   │                       │ Peer │◄────►│ Peer │
         └─────┬─────┘                       └──┬───┘      └──┬───┘
      ┌────────┼────────┐                       │             │
      ▼        ▼        ▼                       ▼             ▼
   ┌────┐   ┌────┐   ┌────┐                  ┌──────┐      ┌──────┐
   │ C1 │   │ C2 │   │ C3 │                  │ Peer │◄────►│ Peer │
   └────┘   └────┘   └────┘                  └──────┘      └──────┘

                 Hybrid (Central Control + P2P Data)
                 
                          ┌─────────────┐
                          │ Tracker Srv │ (Metadata discovery)
                          └──────┬──────┘
                                 │
                     ┌───────────┴───────────┐
                     ▼                       ▼
                  ┌──────┐   P2P Chunks   ┌──────┐
                  │ Peer │◄──────────────►│ Peer │
                  └──────┘                └──────┘`;
