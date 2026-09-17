export const architectureAscii = `
                         ┌────────────────────────────────────┐
                         │     CLIENTS / CLIENT SESSIONS      │
                         │                                    │
                         │ • Kafka Brokers                    │
                         │ • Hadoop                           │
                         │ • Service Discovery                │
                         │ • Distributed Locks                │
                         │ • onfig Clients                    │    
                         └───────────────┬────────────────────┘
                                         │
                              reads / writes / watches
                                         │
          ┌──────────────────────────────┼──────────────────────────────┐
          │                              │                              │
          ▼                              ▼                              ▼
┌────────────────┐              ┌────────────────┐              ┌────────────────┐
│   FOLLOWER A   │─────────────►│     LEADER     │◄─────────────│   FOLLOWER B   │
│                │              │                │              │                │
│ local reads    │              │ ZAB proposal   │              │ local reads    │
│ may be stale   │              │ ordering       │              │ may be stale   │
│ forwards write │              │ quorum commit  │              │ forwards write │
└───────┬────────┘              └────────┬───────┘              └────────┬───────┘
        │                                │                               │
        │                                │                               │
        │                   ┌────────────┼─────────────┐                 │
        │                   │            │             │                 │
        │                   ▼            ▼             ▼                 │
        │             ┌────────────┐ ┌────────────┐ ┌────────────┐       │
        └────────────►│ FOLLOWER C │ │ FOLLOWER D │ │ OBSERVER   │◄──────┘
                      │            │ │            │ │ optional   │
                      │ vote       │ │ vote       │ │ read only  │
                      │ replica    │ │ replica    │ │ no vote    │
                      └────┬───────┘ └────┬───────┘ └────┬───────┘
                           │              │              │
                           └──────────────┼──────────────┘
                                          │
                            full znode tree on every
                           voting replica / observer
                                          │
                         ┌────────────────▼──────────────┐
                         │       IN-MEMORY ZNODE TREE    │
                         │                               │
                         │ /services /config /locks      │
                         │ + Stat metadata + ACLs        │
                         │ + session / ephemeral state   │
                         └───────────────────────────────┘

                Writes: any client node → Leader → ZAB quorum → commit
                Reads: local Leader / Follower / Observer
                Watches: pushed over long-lived client sessions
`;

export const znodeTreeAscii = `
                              [ / root ]
                              /       \\
                             /         \\
                    [ /services ]    [ /config ]
                     /       \\             |
                    /         \\            |
           [ /payment ]     [ /auth ]   [ /db_url ]
             /      \\          |
            /        \\         |
      [node_0001] [node_0002] [node_0001]
       ephemeral   ephemeral    ephemeral
            \\          |          /
             \\         |         /
              \\        |        /
               └── session expiry
                     or client
                  session loss
                         │
                         ▼
              ephemeral znode deleted

      Sequential naming example:
      /locks/resource/lock-00000001
      /locks/resource/lock-00000002
      /locks/resource/lock-00000003

      Lock rule:
      lowest sequence acquires the lock,
      while each waiter watches only its predecessor.
`;

export const zabAscii = `
--- ZAB (ZooKeeper Atomic Broadcast) Write Protocol ---

1. Client sends WRITE request to any ZooKeeper server.
2. If the request reaches a Follower, that server forwards it to the Leader.
3. Leader assigns the next zxid and creates a PROPOSAL.
4. Leader broadcasts the PROPOSAL to the voting Followers.
5. Voting Followers append the transaction to their local transaction log.
6. Followers return ACKs after durably accepting the proposal.
7. Leader waits for a quorum of 3 out of 5 voting servers.
8. Leader COMMITs the transaction and applies it to its in-memory znode tree.
9. Leader returns SUCCESS to the client.
10. Followers apply the committed transaction to their in-memory trees.

Notes:
• Observers receive replicated state but do not participate in the write quorum.
• The transaction log plus fuzzy snapshots support crash recovery.
• During leader recovery, the new Leader reconciles follower histories before new proposals resume.
`;
