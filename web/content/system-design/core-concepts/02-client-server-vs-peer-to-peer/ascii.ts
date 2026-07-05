export const diagram1 = `   Client-Server (Central)              Peer-to-Peer (Decentralized)

        ┌───────────┐                         ┌──────┐  chunks  ┌──────┐
        │  Server   │                         │ Peer │◄────────►│ Peer │
        │ (state)   │                         └──┬───┘          └──┬───┘
        └─────┬─────┘                            │    chunks       │
     request  │  response                   ┌────┴────┐       ┌────┴────┐
   ┌──────────┼──────────┐                  │  Peer   │◄─────►│  Peer   │
   ▼          ▼          ▼                  └─────────┘       └─────────┘
┌────┐    ┌────┐    ┌────┐                (no mandatory master; peers are equals)
│ C1 │    │ C2 │    │ C3 │
└────┘    └────┘    └────┘

                 Hybrid (Central Control + P2P Data Plane)

                          ┌─────────────┐
                          │ Tracker/DHT │  metadata: who has which chunk hash
                          └──────┬──────┘
                                 │ lookup (small control traffic)
                     ┌───────────┴───────────┐
                     ▼                       ▼
                  ┌──────┐   chunk bytes   ┌──────┐
                  │ Peer │◄───────────────►│ Peer │
                  └──────┘  (bulk egress   └──────┘
                             off origin)`;
