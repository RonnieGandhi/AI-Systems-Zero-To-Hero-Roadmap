export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         GAME CLIENTS                                   │
│  PC / Console / Mobile                                                 │
│  ┌───────────────────────────────────────────┐                         │
│  │  Client Game Engine                       │                         │
│  │  - Render game world                      │                         │
│  │  - Capture player input                   │                         │
│  │  - Client-side prediction                 │                         │
│  │  - Interpolate remote players (~66ms back)│                         │
│  │  - Send inputs via UDP                    │                         │
│  │  - Receive state via UDP                  │                         │
│  └──────────────────────┬────────────────────┘                         │
│                         │ UDP (game) + TCP/WS (meta)                   │
└─────────────────────────│──────────────────────────────────────────────┘
                          │
┌─────────────────────────│──────────────────────────────────────────────┐
│                PLATFORM SERVICES LAYER                                 │
│                         │                                              │
│  ┌──────────────────────▼──────────────────────────────┐               │
│  │  Gateway / Router                                   │               │
│  │  - JWT auth, request routing, DDoS protection       │               │
│  └──────────────────────┬──────────────────────────────┘               │
│                         │                                              │
│  ┌──────────┐  ┌────────▼───┐  ┌────────────┐  ┌──────────────┐        │
│  │Matchmaker│  │ Lobby      │  │ Profile &  │  │ Leaderboard  │        │
│  │ Service  │  │ Service    │  │ Inventory  │  │ Service      │        │
│  │          │  │            │  │ Service    │  │              │        │
│  │- Glicko-2│  │- Room CRUD │  │            │  │- Redis sorted│        │
│  │  rating  │  │- Ready up  │  │- PostgreSQL│  │  set, ZADD   │        │
│  │- Queue   │  │- Invite    │  │  player DB │  │  composite   │        │
│  │  by skill│  │  friends   │  │- Redis     │  │  tie-break   │        │
│  │- Widen   │  │- Transfer  │  │  session   │  │- ZREVRANK    │        │
│  │  search  │  │  to game   │  │  cache     │  │  for rank    │        │
│  │  over    │  │  server    │  │            │  │              │        │
│  │  time    │  │            │  │            │  │              │        │
│  └────┬─────┘  └────────────┘  └────────────┘  └──────────────┘        │
│       │                                                                │
│       │  Matched, so allocate a game server (Agones)                   │
│       │                                                                │
└───────│────────────────────────────────────────────────────────────────┘
        │
┌───────▼────────────────────────────────────────────────────────────────┐
│     GAME SERVER LAYER (50K nodes, 10 sessions per node, 1 per core)    │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────┐      │
│  │  Game session (about 20 players, one simulation thread)      │      │
│  │                                                              │      │
│  │  Game loop (30 ticks/sec = 33ms budget, about 23ms used):    │      │
│  │  ┌───────────────────────────────────────────────────────┐   │      │
│  │  │  tick() {                                             │   │      │
│  │  │    1. Receive all player inputs since last tick       │   │      │
│  │  │    2. Validate inputs (anti-cheat):                   │   │      │
│  │  │       - Speed hack? (moved too far in one tick)       │   │      │
│  │  │       - Wall hack? (shot through solid wall)          │   │      │
│  │  │       - Aimbot? (statistical accuracy analysis)       │   │      │
│  │  │    3. Simulate game physics (movement, collisions)    │   │      │
│  │  │    4. Resolve actions (damage, pickups, scores)       │   │      │
│  │  │    5. Update authoritative game state                 │   │      │
│  │  │    6. Send delta-compressed state to all clients      │   │      │
│  │  │    7. Record tick for replay system                   │   │      │
│  │  │  }                                                    │   │      │
│  │  └───────────────────────────────────────────────────────┘   │      │
│  │                                                              │      │
│  │  Networking:                                                 │      │
│  │  - Input: UDP from clients (~64 B datagrams)                 │      │
│  │  - State: UDP to clients (~200 B delta datagrams)            │      │
│  │  - Reliable events: acked layer on UDP (kills, scores)       │      │
│  │                                                              │      │
│  │  Anti-Cheat (server-authoritative):                          │      │
│  │  - Client sends "I pressed W" NOT "I'm at position X"        │      │
│  │  - Server simulates what pressing W does                     │      │
│  │  - Mismatch: reject and correct the client                   │      │
│  │  - ✅ Prevents: speed hacks, teleporting, infinite health    │      │
│  │  - ❌ Harder: wallhack (only send visible player positions)  │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                        │
│  Orchestration: Agones (K8s-native game server orchestrator)           │
│  - Pool of Ready servers per cluster (under ~5K nodes each)            │
│  - Matchmaker requests, Agones allocates and returns the address       │
│  - Game ends, so the pod shuts down and a fresh one replaces it        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│              DATA & ASYNC LAYER                                        │
│                                                                        │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌───────────┐   │
│  │ Kafka        │  │ PostgreSQL   │  │ Redis        │  │ S3        │   │
│  │ - Match      │  │ - Players    │  │ - Sessions   │  │ - Replays │   │
│  │   results    │  │ - Match      │  │ - Matchmaking│  │ - ~5 MB   │   │
│  │ - Events     │  │   history    │  │   queues     │  │   per 20  │   │
│  │ - Anti-cheat │  │ - Inventory  │  │ - Leaderboard│  │   min game│   │
│  │   reports    │  │ - Purchases  │  │ - Checkpoint │  │           │   │
│  └──────────────┘  └──────────────┘  └──────────────┘  └───────────┘   │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
