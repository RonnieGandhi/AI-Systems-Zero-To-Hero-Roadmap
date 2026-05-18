export const diagram1 = `
               Gossip Message Propagation Loop
                              
        ┌──────────┐    Gossip     ┌──────────┐
        │  Node A  │──────────────►│  Node B  │ (Receives update,
        └────┬─────┘               └────┬─────┘  marks state version)
             │                          │
             │ Gossip                   │ Gossip
             ▼                          ▼
        ┌──────────┐               ┌──────────┐
        │  Node C  │               │  Node D  │
        └──────────┘               └──────────┘
        
                              Phi Accrual Heartbeat suspicion
                              
  Normal Heartbeats: ───[Pulse]───[Pulse]───[Pulse]───► Suspicion Level (phi) = 0 (Safe)
  
  Delayed Heartbeat: ───[Pulse]─────────────[Delayed]─► Suspicion Level (phi) rises
                                                         (Triggers failure alert at threshold 8)`;
