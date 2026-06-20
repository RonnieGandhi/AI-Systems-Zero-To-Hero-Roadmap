export const architectureAscii = `
               ┌────────────────────────────────────────────────────────┐
               │                 ZooKeeper Ensemble                     │
               │                                                        │
               │   ┌─────────────┐       ┌─────────────┐                │
               │   │ Follower 1  │◄─────►│   Leader    │                │
               │   │ (Node A)    │       │  (Node B)   │                │
               │   └──────┬──────┘       └──────┬──────┘                │
               │          ▲                     ▲                       │
               │          │                     │                       │
               │   ┌──────▼──────┐              │                       │
               │   │ Follower 2  │◄─────────────┘                       │
               │   │ (Node C)    │                                      │
               │   └─────────────┘                                      │
               └──────────▲─────────────────────▲───────────────────────┘
                          │                     │
               ┌──────────▼────────┐   ┌────────▼──────────┐
               │    Client 1       │   │    Client 2       │
               │ (Kafka Broker 1)  │   │ (Kafka Broker 2)  │
               └───────────────────┘   └───────────────────┘
`;

export const znodeTreeAscii = `
                            [ / (root) ]
                            /          \\
                          /              \\
              [ /services ]              [ /config ]
              /           \\                    |
            /               \\                  |
 [ /payment_svc ]    [ /auth_svc ]        [ /db_url ]
     /        \\             |
   /            \\           |
[node_1]      [node_2]   [node_1]
(ephemeral) (ephemeral) (ephemeral)
  ↑             ↑
(Client connection drops -> node is automatically deleted)
`;

export const zabAscii = `
--- ZAB (ZooKeeper Atomic Broadcast) Write Protocol ---

1. Client sends WRITE request (e.g., SET /config) to Follower 1.
2. Follower 1 forwards WRITE to Leader.
3. Leader creates a PROPOSAL (zxid: 100) and broadcasts to all Followers.
4. Followers append PROPOSAL to their local Transaction Log on disk.
5. Followers reply with ACK to Leader.
6. Leader waits for a QUORUM of ACKs (e.g., 2 out of 3 nodes).
7. Leader broadcasts COMMIT to all Followers.
8. Leader applies change to its own In-Memory Tree and replies SUCCESS to Client.
9. Followers apply change to their In-Memory Trees.
`;
