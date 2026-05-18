export const diagram1 = `
    Synchronous Replication (CP-leaning)      Asynchronous Replication (AP-leaning)
    
     ┌───────────┐      1. Write WAL      ┌───────────┐      1. Write WAL
     │  Primary  │───────────────────────►│  Primary  │───────────────────────►
     └─────┬─────┘                        └─────┬─────┘
           │                                    │
           │ 2. Sync Replicate (Block)          │ 2. Async Replicate (Non-blocking)
           ▼                                    ▼
     ┌───────────┐                        ┌───────────┐
     │ Secondary │                        │ Secondary │
     └───────────┘                        └───────────┘

                    Consensus Quorum Leader Election (Raft)
                    
                     ┌───────────┐     Heartbeat     ┌───────────┐
                     │ Candidate │──────────────────►│ Follower  │
                     └─────┬─────┘                   └─────┬─────┘
                           │                               │
                           │ RequestVote                   │ GrantVote
                           ▼ (Needs over N/2 votes)        ▼
                     ┌───────────┐                   ┌───────────┐
                     │ Follower  │◄──────────────────│  Leader   │
                     └───────────┘                   └───────────┘`;
