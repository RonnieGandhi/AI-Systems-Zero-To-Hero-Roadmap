export const diagram1 = `
    Synchronous Replication (CP-leaning)       Asynchronous Replication (AP-leaning)

     Client ──write──► ┌───────────┐            Client ──write──► ┌───────────┐
                       │  Primary  │  ACK after sync               │  Primary  │  ACK immediately
                       └─────┬─────┘                                └─────┬─────┘
                             │ 1. WAL flush                               │ 1. WAL flush
                             │ 2. replicate (blocks)                      │ 2. replicate (async)
                             ▼                                            ▼
                       ┌───────────┐                                ┌───────────┐
                       │ Secondary │                                │ Secondary │  (may lag)
                       └───────────┘                                └───────────┘

                    Raft Leader Election (quorum = N/2 + 1)

     Follower (no heartbeat) ──timeout──► Candidate ──RequestVote──► peers
                                              │
                              majority votes  ▼
                                         ┌─────────┐
                                         │ Leader  │── periodic AppendEntries heartbeats ──► Followers
                                         └─────────┘`;
