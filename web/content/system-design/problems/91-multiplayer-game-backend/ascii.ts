export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         GAME CLIENTS                                   │
│  PC / Console / Mobile                                                 │
│  ┌───────────────────────────────────────────┐                         │
│  │  Client Game Engine                       │                         │
│  │  - Render game world                      │                         │
│  │  - Capture player input                   │                         │
│  │  - Client-side prediction                 │                         │
│  │  - Interpolation for remote players       │                         │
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
│  │- Glicko-2│  │- Room CRUD │  │            │  │- Redis Sorted│        │
│  │  rating  │  │- Ready up  │  │- PostgreSQL│  │  Sets        │        │
│  │- Queue   │  │- Invite    │  │  player DB │  │- ZREVRANK    │        │
│  │  by skill│  │  friends   │  │- Redis     │  │  for rank    │        │
│  │- Widen   │  │- Transfer  │  │  session   │  │- Per-season  │        │
│  │  search  │  │  to game   │  │  cache     │  │  leaderboard │        │
│  │  over    │  │  server    │  │            │  │              │        │
│  │  time    │  │            │  │            │  │              │        │
│  └────┬─────┘  └────────────┘  └────────────┘  └──────────────┘        │
│       │                                                                │
│       │  Matched → allocate game server                                │
│       │                                                                │
└───────│────────────────────────────────────────────────────────────────┘
        │
┌───────▼────────────────────────────────────────────────────────────────┐
│              GAME SERVER LAYER (Stateful, Per-Session)                 │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────┐      │
│  │  Dedicated Game Server (one per game session)                │      │
│  │                                                              │      │
│  │  Game Loop (30 ticks/sec = every 33ms):                      │      │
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
│  │  - Input: UDP from clients (unreliable, fast)                │      │
│  │  - State: UDP to clients (delta compressed)                  │      │
│  │  - Reliable events: TCP/WS (kills, scores, chat)             │      │
│  │                                                              │      │
│  │  Anti-Cheat (server-authoritative):                          │      │
│  │  - Client sends "I pressed W" NOT "I'm at position X"        │      │
│  │  - Server simulates what pressing W does                     │      │
│  │  - Mismatch → reject and correct client                      │      │
│  │  - ✅ Prevents: speed hacks, teleporting, infinite health    │      │
│  │  - ❌ Harder: wallhack (only send visible player positions)  │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                        │
│  Orchestration: Agones (K8s-native game server orchestrator)           │
│  - Pool of "ready" servers (pre-warmed)                                │
│  - Matchmaker requests → Agones allocates → returns address            │
│  - Game ends → recycle server (terminate pod, start fresh)             │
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
│  │   reports    │  │ - Purchases  │  │ - Presence   │  │           │   │
│  └──────────────┘  └──────────────┘  └──────────────┘  └───────────┘   │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
