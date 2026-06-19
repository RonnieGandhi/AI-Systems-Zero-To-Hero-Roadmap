export const architectureAscii = `
  ┌───────────────┐        ┌───────────────────┐
  │   Client 1    ├───────►│    Follower 1     │
  └───────────────┘        └─────────┬─────────┘
                                     │ (Forward writes)
  ┌───────────────┐        ┌─────────▼─────────┐
  │   Client 2    ├───────►│      Leader       │
  └───────────────┘        └─────────┬─────────┘
                                     │ (Propose & Commit)
  ┌───────────────┐        ┌─────────▼─────────┐
  │   Client 3    ├───────►│    Follower 2     │
  └───────────────┘        └───────────────────┘
`;

export const znodeTreeAscii = `
               / (root)
             /   \\
            /     \\
       /app1       /app2
       /   \\         |
      /     \\        |
   /conf   /nodes  /conf
            /  \\
           /    \\
      /node1   /node2  (Ephemeral Nodes)
`;

export const zabAscii = `
Leader Phase:
1. Leader receives write request: \`SET /app1/conf "v2"\`
2. Leader generates Proposal (TxID: 5) and broadcasts to all Followers.
3. Followers append Proposal to disk (Transaction Log) and reply with ACK.
4. Once Leader receives ACKs from majority (Quorum), it broadcasts COMMIT.
5. All nodes apply the change to their in-memory Znode tree.
`;
