export const architectureAscii = `
                         ┌───────────────────────────────┐
                         │       Lock Manager            │
                         │ Redis SET NX / Redlock /      │
                         │ etcd lease / ZooKeeper znode  │
                         └───────────────┬───────────────┘
                                         │
                         grant lock + fencing token
                                         │
        ┌────────────────────────────────┼────────────────────────────────┐
        │                                │                                │
┌───────▼───────┐                ┌───────▼────────┐                ┌──────▼────────┐
│   Client A    │                │ Protected      │                │   Client B    │
│               │                │ Resource       │                │               │
│ owner=A       │                │ DB / Storage   │                │ owner=B       │
│ token=42      │                │                │                │               │
└───────┬───────┘                │ stores max     │                └───────┬───────┘
        │                        │ fencing_token  │                        │
        │ SET lock:X A NX EX 30  │                │                        │
        ├───────────────────────►│                │                        │
        │◄──── grant token=42 ───┤                │                        │
        │                        │                │                        │
        │       write(token=42)  │                │                        │
        ├───────────────────────►│ ACCEPT         │                        │
        │                        │                │                        │
        │lease expires / A pauses│                │  B acquires lock       │
        │                        │                │◄──── token=43 ─────────┤
        │                        │                │                        │
        │                        │                │  write(token=43)       │
        │                        │◄───────────────┤ ACCEPT                 │
        │                        │                │                        │
        │ wakes and writes       │                │                        │
        ├───────────────────────►│ REJECT         │                        │
        │ token=42               │ 42 < 43        │                        │
        │                        │ stale holder   │                        │
        │                        │                │                        │
        │ conditional release    │                │                        │
        ├───────────────────────►│                │                        │
        │  verify lock token     │                │                        │
        │                        │                │                        │
        │ IMPORTANT: fencing is enforced by the protected resource,        │
        │ not by the lock service alone.                                   │
        └──────────────────────────────────────────────────────────────────┘
`;
