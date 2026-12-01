export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                        CLIENT                                          │
│  ┌───────────────────────────────────────────────────┐                 │
│  │  Client Library                                   │                 │
│  │  - Find leader (via any node or service discovery)│                 │
│  │  - Send write to leader                           │                 │
│  │  - Retry on leader change                         │                 │
│  │  - Read from leader (linearizable) or follower    │                 │
│  │    (lease-based / stale reads)                    │                 │
│  └───────────────────────┬───────────────────────────┘                 │
└──────────────────────────│─────────────────────────────────────────────┘
                           │
┌──────────────────────────│────────────────────────────────────────────┐
│                    RAFT CLUSTER (5 nodes)                             │
│                          │                                            │
│         ┌────────────────▼──────────────────┐                         │
│         │          NODE 1 (LEADER)          │                         │
│         │                                   │                         │
│         │  ┌─────────────────────────────┐  │                         │
│         │  │   Consensus Module          │  │                         │
│         │  │   - Current term: 42        │  │                         │
│         │  │   - State: LEADER           │  │                         │
│         │  │   - Voted for: self         │  │                         │
│         │  │   - Match index per follower│  │                         │
│         │  │   - Next index per follower │  │                         │
│         │  └─────────────┬───────────────┘  │                         │
│         │                │                  │                         │
│         │  ┌─────────────▼──────────────┐   │                         │
│         │  │   Log (append-only)        │   │                         │
│         │  │   [1: set x=1 │ term 40]   │   │                         │
│         │  │   [2: set y=2 │ term 40]   │   │                         │
│         │  │   [3: del x   │ term 41]   │   │                         │
│         │  │   [4: set z=3 │ term 42]   │   │ ← commit index = 4      │
│         │  │   [5: set w=4 │ term 42]   │   │ ← uncommitted           │
│         │  └─────────────┬──────────────┘   │                         │
│         │                │                  │                         │
│         │  ┌─────────────▼───────────────┐  │                         │
│         │  │   State Machine             │  │                         │
│         │  │   (Key-Value Store,         │  │                         │
│         │  │    Config Store, etc.)      │  │                         │
│         │  │   Applied through index 4   │  │                         │
│         │  └─────────────────────────────┘  │                         │
│         │                                   │                         │
│         │  ┌─────────────────────────────┐  │                         │
│         │  │   Stable Storage (WAL)      │  │                         │
│         │  │   - Current term            │  │                         │
│         │  │   - Voted for               │  │                         │
│         │  │   - Log entries (fsync'd)   │  │                         │
│         │  └─────────────────────────────┘  │                         │
│         └───────────┬──────────┬────────────┘                         │
│                     │          │                                      │
│      AppendEntries  │          │  AppendEntries                       │
│      (replicate)    │          │  (replicate)                         │
│                     │          │                                      │
│    ┌────────────────▼───┐   ┌──▼──────────────────┐                   │
│    │   NODE 2 (FOLLOWER)│   │  NODE 3 (FOLLOWER)  │                   │
│    │   Term: 42         │   │  Term: 42           │                   │
│    │   Log: [1..4]      │   │  Log: [1..3]        │                   │
│    │   State machine    │   │  State machine      │                   │
│    │    applied: 3      │   │   applied: 3        │                   │
│    └────────────────────┘   └─────────────────────┘                   │
│                                                                       │
│    ┌────────────────────┐   ┌─────────────────────┐                   │
│    │   NODE 4 (FOLLOWER)│   │  NODE 5 (FOLLOWER)  │                   │
│    │   Term: 42         │   │  Term: 42           │                   │
│    │   Log: [1..5]      │   │  Log: [1..4]        │                   │
│    │   State machine    │   │  State machine      │                   │
│    │    applied: 3      │   │   applied: 3        │                   │
│    └────────────────────┘   └─────────────────────┘                   │
│                                                                       │
│  Commit rule: entry committed when replicated to majority (3 of 5)    │
│  Entry 4: on nodes 1,2,4,5 → 4/5 = majority → COMMITTED               │
│  Entry 5: on nodes 1,4 → 2/5 = not majority → UNCOMMITTED             │
│  Followers learn commit index 4 from the next heartbeat, so they      │
│  still show applied: 3 until it arrives                               │
│                                                                       │
│  Timing: heartbeat 50 to 100ms, election timeout 150 to 300ms         │
│  Failover: ~500ms worst case for detection and election,              │
│  < 30s SLO for client-visible recovery (find leader, retry)           │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
`;
