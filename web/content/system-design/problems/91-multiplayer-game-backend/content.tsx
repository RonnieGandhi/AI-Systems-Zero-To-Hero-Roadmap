import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent players", calculation: "Given", value: "10M" },
  { metric: "Concurrent game sessions", calculation: "Given", value: "500K" },
  { metric: "Tick rate", calculation: "Given", value: "30 ticks/sec" },
  { metric: "Total state updates / sec", calculation: "10M players × 30 ticks/sec", value: "300M" },
  { metric: "Network per player", calculation: "Given", value: "~150 KB/sec" },
  { metric: "Total bandwidth", calculation: "Given", value: "1.5 TB/sec" },
  { metric: "Game servers needed", calculation: "Given", value: "~50K" },
];

const ftRows = [
  { technique: "Agones orchestration", application: "Pre-warmed server pool; auto-replace crashed pods" },
  { technique: "Health checks", application: "Gateway monitors game servers; redirect on failure" },
  { technique: "UDP resilience", application: "Lost packets -> interpolation fills gaps" },
  { technique: "Kafka RF=3", application: "Match results, events survive broker failure" },
  { technique: "Redis Cluster", application: "Session state, leaderboard survives node failure" },
];



const kafkaEventDesign = `Topic: match-results
  Partitions: 64 (partition by match_id)
  Retention: 7 days
  Producers: Game Server on match end (scores, duration, player stats)
  Consumers: Leaderboard Service (ZINCRBY), Profile Service (XP/currency), analytics warehouse

Topic: player-session-events
  Partitions: 128 (partition by player_id)
  Events: joined_lobby, match_started, disconnected, reconnect, cheat_flagged
  Consumers: Matchmaker (skill rating Glicko-2 updates), anti-cheat pipeline, presence service

Topic: anti-cheat-reports
  Low volume; server-authoritative violation signals
  Consumers: ban enforcement, manual review queue

Game tick path stays UDP — Kafka only for durable post-match and meta-game side effects`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "91-multiplayer-game-backend",
  category: "realtime-systems",
  difficulty: "hard",
  companies: ["Epic Games", "Roblox", "Riot Games", "Valve"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns", "03-network-protocols-http-grpc-websocket-dns", "07-cap-theorem-and-consistency-models", "05-consistent-hashing"],
  seniorDepth: {
    "slug": "91-multiplayer-game-backend",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "30 ticks/sec authoritative server. UDP for game state. Client-side prediction.",
      "arch50": "10M concurrent players, 500K sessions, 300M state updates/sec. Spatial partitioning.",
      "arch75": "Lag compensation, interest management, 1.5 TB/sec bandwidth, 50K game servers."
    },
    "preamble": {
      "prompt": "Design a multiplayer game backend supporting 10M concurrent players across 500K game sessions at 30 ticks/sec, with 300M state updates/sec and client-side prediction for responsive gameplay.",
      "clarifyingQuestions": [
        { "question": "Authoritative server or peer-to-peer with host migration?", "why": "Server-authoritative prevents cheating but adds latency; P2P reduces latency but enables hacks." },
        { "question": "Tick rate — 20, 30, or 60 ticks/sec?", "why": "30 ticks/sec = 33ms per tick; 60 doubles bandwidth (300M → 600M updates/sec)." },
        { "question": "Game type — FPS (lag compensation critical) or turn-based (latency tolerant)?", "why": "FPS needs rollback lag compensation; MOBA needs interest management more than hit detection." },
        { "question": "Max players per session — 10, 100, or 1000?", "why": "100 players × 30 ticks × state size drives bandwidth per game server." }
      ],
      "inScope": [
        "Game loop tick rate",
        "Client-side prediction",
        "Server reconciliation",
        "Lag compensation",
        "Spatial partitioning (interest management)",
        "UDP vs TCP"
      ],
      "outOfScope": [
        "Detailed frontend/UI pixel implementation",
        "Org structure, staffing, and hiring plan"
      ],
      "assumptions": [
        "Clarify scale (DAU, QPS, data volume) for multiplayer game backend in the first 5 minutes",
        "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design Game loop tick rate?", "answer": "Invariant: all players see consistent game state. Authoritative server runs fixed 30 ticks/sec (33ms per tick). Each tick: receive inputs → simulate physics → broadcast state delta to clients. 500K sessions × 30 ticks = 15M ticks/sec across 50K game servers (~300 ticks/sec per server). UDP for state updates (unreliable, latest-state-wins). Alert on tick drift > 2ms.", "level": "senior" },
      { "question": "How would you design client-side prediction?", "answer": "Invariant: local input feels instant despite 50-100ms network RTT. Client applies input immediately to local state (predict). Server sends authoritative state each tick. On mismatch: rewind to server state, replay pending inputs. Prediction works for movement; server validates hits (lag compensation). Without prediction, 100ms RTT makes game feel sluggish.", "level": "senior" },
      { "question": "How would you design server reconciliation?", "answer": "Invariant: server state is truth; client corrects smoothly. Server sends state snapshot every tick. Client compares predicted vs authoritative position. If delta > threshold: interpolate correction over 2-3 frames (not teleport). Reconciliation queue stores last N inputs for replay. At 30 ticks/sec, correction must complete within 66ms to avoid visible rubber-banding.", "level": "senior" },
      { "question": "How would you design lag compensation?", "answer": "Invariant: high-ping player can hit low-ping player fairly. Server rewinds world state by shooter's latency when validating hit detection. Store position history for last 200ms per entity. On shot: check hit against historical positions at (now - shooter_RTT). Trade-off: favors shooter, can feel unfair to target. Essential for FPS at 10M concurrent players with variable latency.", "level": "staff" },
      { "question": "How would you design spatial partitioning (interest management)?", "answer": "Invariant: players only receive updates for nearby entities. Grid/quadtree partitions world into cells. Player subscribes to entities in adjacent cells (view distance). 100-player session: instead of 100 × 99 = 9,900 state pairs, each player receives ~10-15 nearby entities. Reduces bandwidth from 1.5 TB/sec to ~150 GB/sec. Alert on entities per player > 50.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10×?", "answer": "Game server CPU — 300M state updates/sec becomes 3B; physics simulation per tick exceeds 33ms budget. Fix: spatial partitioning reduces entities per tick, offload non-critical simulation (AI) to separate workers, scale from 50K to 500K game servers. Alert on tick duration p99 > 30ms.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1 — Listen server", "description": "One player hosts (P2P with host). Works for 2-4 players. No dedicated infrastructure.", "components": ["P2P networking", "Host migration on disconnect", "Basic state sync"], "trigger": "Cheating in P2P or sessions exceed 4 players" },
      { "phase": "Phase 2 — Dedicated game servers", "description": "Authoritative server per session, 30 tick/sec, client prediction. Matchmaking + lobby. 500K sessions.", "components": ["Game server fleet (50K)", "Matchmaking service", "UDP state sync", "Client prediction"], "trigger": "10M concurrent players or bandwidth exceeds 100 GB/sec" },
      { "phase": "Phase 3 — Global scale", "description": "Spatial partitioning, lag compensation, regional server allocation. 1.5 TB/sec bandwidth.", "components": ["Interest management (grid)", "Lag compensation", "Regional server pools", "Anti-cheat validation"], "trigger": "FPS hit detection complaints or cross-region latency > 150ms" }
    ],
    "operational": {
      "slos": [
        { "metric": "Tick duration p99", "target": "< 33ms (30 ticks/sec)", "rationale": "Missed ticks cause stuttering; 500K sessions depend on consistent tick rate" },
        { "metric": "State sync latency p99", "target": "< 100ms", "rationale": "Player RTT + server processing; above 150ms gameplay degrades" },
        { "metric": "Matchmaking wait time p99", "target": "< 30 seconds", "rationale": "10M concurrent players; long waits cause churn" },
        { "metric": "Session crash rate", "target": "< 0.1%", "rationale": "Game server crash = all players in session disconnected" }
      ],
      "incidents": [
        { "scenario": "Game server tick overrun (physics too slow)", "detection": "Tick duration p99 > 33ms; players report stuttering", "mitigation": "Reduce entity count via interest management; simplify physics for overloaded servers; auto-migrate sessions to less loaded servers" },
        { "scenario": "DDoS on game server UDP ports", "detection": "UDP packet rate spike; legitimate player disconnects", "mitigation": "Rate limit per source IP; move session to new server IP; anti-DDoS at network edge" },
        { "scenario": "Matchmaking queue grows unbounded", "detection": "Queue depth > 5 min wait; insufficient game servers", "mitigation": "Auto-scale game server fleet; relax skill matching temporarily; alert on server utilization > 90%" }
      ],
      "costDrivers": ["Game server compute (50K servers × CPU for physics)", "Bandwidth (1.5 TB/sec egress)", "Matchmaking service compute", "Anti-cheat infrastructure"],
      "multiRegion": "Game servers allocated in region closest to players (matchmaking considers ping). Cross-region play only when player pool insufficient. State is session-local — no cross-region replication needed."
    }
  } as any,
  title: "Design a Multiplayer Game Backend",
  order: 91,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify game type and session size before you draw anything — an FPS at 30 ticks/sec with lag compensation is a different architecture than a 4-player co-op lobby. Confirm whether matchmaking, persistence, and anti-cheat are in scope for this round.</p>
          <ul>
            <li>Real-time game state synchronization (tick-based: 20-60 ticks/sec)</li>
            <li>Matchmaking: group players of similar skill into game sessions</li>
            <li>Lobby system: create/join rooms, invite friends, ready-up</li>
            <li>Player input processing with server-authoritative validation (anti-cheat)</li>
            <li>Game state persistence: save progress, inventory, stats</li>
            <li>Leaderboard: global and seasonal rankings</li>
            <li>In-game chat (text and voice)</li>
            <li>Replay system: record and playback full game sessions</li>
            <li>Spectator mode: watch live games with slight delay</li>
            <li>Cross-platform play (PC, console, mobile)</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will probe latency first — call out the tick budget (~33ms at 30 ticks/sec) and why UDP beats TCP for position updates before they ask. Server-authoritative consistency and anti-cheat are the other non-negotiables.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: &lt; 50ms round-trip (ideally &lt; 20ms)</li>
            <li><strong>Tick Rate</strong>: Server processes game state at 20-64 times per second</li>
            <li><strong>High Availability</strong>: 99.9%: game server crash = game lost</li>
            <li><strong>Consistency</strong>: Server is authoritative: all clients see same game state</li>
            <li><strong>Scalability</strong>: 10M+ concurrent players, 500K+ sessions</li>
            <li><strong>Anti-Cheat</strong>: Server validates all actions; client is untrusted</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Run the bandwidth math early — naive all-to-all fan-out is what breaks this design at 10M concurrent players. Interest management is not an optimization; it is the difference between 1.5 TB/sec and something you can actually provision.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Bandwidth derivation: 100M concurrent players × 30 state updates/sec × ~50 bytes/update ≈ 150 GB/sec per-player fan-out baseline.
            Naive all-to-all (each player receives all others) × ~10× amplification → ~1.5 TB/sec before interest management.
            Spatial partitioning (grid/quadtree, ~10–15 nearby entities) cuts effective egress to ~150 GB/sec — the difference between viable and impossible at global scale.
          </p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: clarify game type before drawing — FPS at 30 ticks/sec with lag compensation is a different architecture than turn-based lobby play.</p>
          </div>

          <p>Walk your interviewer through two planes: HTTP/WebSocket for matchmaking, lobbies, and profiles; UDP for the authoritative 30-tick/sec game loop. Matchmaking assigns players to dedicated game servers that broadcast state deltas with client-side prediction so local input feels instant despite 50–100ms RTT.</p>
          <p>At 300M state updates/sec and 500K concurrent sessions, the diagram below shows how Agones pre-warms game server pods while Kafka handles durable post-match side effects — leaderboard updates, XP, anti-cheat flags — off the tick hot path.</p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Netcode is where senior candidates separate from junior ones. I usually walk through prediction and reconciliation first (local responsiveness), then lag compensation (fair hit detection), then interest management (bandwidth survival).</p>
          <section>
            <h3>Netcode: Client-Side Prediction + Server Reconciliation</h3>
            <CodeBlock language="text" code={`Problem: 50ms round-trip -> 50ms delay between pressing "move" and seeing movement

Solution: Client-Side Prediction + Server Reconciliation
  1. Player presses "move forward"
  2. Client: immediately moves character locally (feels responsive)
  3. Client: sends input to server (timestamp + input)
  4. Server: simulates movement, sends authoritative position back
  5. Client: receives server position at time T
     - If matches prediction -> great, no correction needed
     - If different -> rewind to server state at T, replay all inputs since T`} />
          </section>
          <section>
            <h3>Netcode: Interpolation + Lag Compensation</h3>
            <CodeBlock language="text" code={`Interpolation (other players):
  Render other players ~50ms in the past (one tick behind)
  Smooth interpolation between known positions
  Result: smooth movement despite discrete server ticks

Lag Compensation (shooting):
  Server-side rewind ("favor the shooter")
  1. Player shoots at tick 100, sees world at tick 99
  2. Server receives shot -> rewinds to tick 99
  3. Checks if shot would hit at tick 99 -> YES -> register hit
  Trade-off: shooter's experience prioritized, victim gets shot "around corners"`} />
          </section>
          <section>
            <h3>Matchmaking: Glicko-2 Algorithm</h3>
            <CodeBlock language="text" code={`Queue process:
  1. Player enters queue with (rating, deviation, region)
  2. Initially: search for exact match (+/-50 rating, same region)
  3. Over time: widen search (+/-100, +/-200, then cross-region)
  4. Quality score: 1 - (avg_rating_diff / max_diff) x (1 - wait_penalty)
  5. Accept match when quality > threshold

search_radius increases with wait time:
  0-30s: +/-100 (tight, fair)
  30-60s: +/-200
  60-120s: +/-400
  120s+: +/-1000 (match anyone)`} />
          </section>
          <section>
            <h3>State Compression (Bandwidth Optimization)</h3>
            <CodeBlock language="text" code={`Delta compression: only send what changed since last acknowledged tick
  Player didn't move? Skip (0 bytes)
  Typical delta: 200 bytes vs 2 KB full state (10x reduction)

Priority-based updates:
  Nearby players: full update every tick (30/sec)
  Far players: reduced rate (10/sec)
  Off-screen: minimal updates (2/sec)
  Result: 5-10x bandwidth reduction`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <p>REST covers everything before the game starts — queue, lobby, profile. Once matched, the client gets a game-server endpoint and JWT; real-time state never touches these HTTP routes.</p>
          <section>
            <CodeBlock language="text" code={`# Matchmaking
POST /api/matchmaking/queue       -> Enter queue {rating, region, party_ids}
DELETE /api/matchmaking/queue     -> Leave queue
GET /api/matchmaking/status       -> Queue status, estimated wait time

# Lobby
POST /api/lobbies                 -> Create lobby room
POST /api/lobbies/{id}/join       -> Join lobby
POST /api/lobbies/{id}/ready      -> Ready up
POST /api/lobbies/{id}/start      -> Start game (host only)

# Game connection
{ "game_server": "gs-us-east-42.game.com", "port": 27015, "token": "jwt..." }

# Profile & Stats
GET /api/players/{id}/stats       -> Win rate, K/D, matches played

# Leaderboard
GET /api/leaderboard?season=s12&page=1    -> Top players`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL: Persistent Player Data</h3>
            <CodeBlock language="sql" code={`CREATE TABLE players (
    player_id UUID PRIMARY KEY, username TEXT UNIQUE,
    rating FLOAT DEFAULT 1500.0, rating_dev FLOAT DEFAULT 350.0,
    volatility FLOAT DEFAULT 0.06, matches_played INT DEFAULT 0,
    wins INT DEFAULT 0, created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE match_history (
    match_id UUID, player_id UUID, team INT,
    result TEXT CHECK (result IN ('win','loss','draw')),
    kills INT DEFAULT 0, deaths INT DEFAULT 0,
    rating_change FLOAT, played_at TIMESTAMPTZ,
    PRIMARY KEY (match_id, player_id)
);`} />
          </section>
          <section>
            <h3>Redis + S3</h3>
            <CodeBlock language="text" code={`# Redis
ZADD mm:queue:{region} {rating} {player_id}     -- Matchmaking queue
HSET game:session:{game_id} server "gs-42" ...   -- Active sessions
ZADD leaderboard:season:s12 {rating} {player_id}  -- Rankings

# S3
Path: s3://replays/{match_id}.bin
Format: compressed tick log (protobuf per tick, gzipped)
Size: ~5 MB per 20-min game`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Technique", "Application"]} rows={ftRows} />
          <section>
            <h3>Game Server Crash Recovery</h3>
            <CodeBlock language="text" code={"Short matches (< 10 min): Game lost -> don't count for ranking\n\nLong/ranked matches:\n  1. Checkpoint game state every 30s to Redis\n  2. On crash -> spin up new server -> load checkpoint -> players reconnect\n  3. Resume from ~30 seconds ago (acceptable)\n\nTournament matches:\n  Shadow server receives all inputs in real-time\n  On primary crash -> promote shadow -> seamless failover (less than 1s)"} />
          </section>
          <section>
            <h3>Anti-Cheat</h3>
            <CodeBlock language="text" code={"Server-authoritative prevents:\n  Speed hacks, teleporting, infinite health, item duplication, wall shooting\n\nClient-side cheats (harder):\n  Wallhack: only send positions of players within view range\n  Aimbot: statistical analysis (inhuman accuracy -> flag -> ban)"} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Why UDP Over TCP for Game State</h3>
            <CodeBlock language="text" code={`TCP: Guaranteed delivery + ordering -> but if packet lost, everything waits
UDP: No guarantees -> if packet lost, skip it, use next one
  Getting tick 101 is more important than retransmitting tick 99
  Lost tick -> interpolation fills the gap -> player barely notices

Use TCP for: chat messages, inventory changes, kill feed (reliable events)
Use UDP for: position updates, state snapshots (real-time, loss-tolerant)`} />
          </section>
          <section>
            <h3>Game Server Orchestration with Agones</h3>
            <CodeBlock language="text" code={`Agones (Kubernetes-native game server orchestrator):
  1. Maintain pool of "Ready" game servers (pre-warmed containers)
  2. Matchmaker calls Agones API: "allocate server in us-east"
  3. Agones marks Ready -> Allocated -> returns IP:port
  4. Players connect -> game begins
  5. Game ends -> server transitions to Shutdown -> pod recycled`} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>30 ticks/sec authoritative server (8 min)</li>
                  <li>UDP for game state; TCP for inventory/chat (9 min)</li>
                  <li>Client-side prediction with server reconciliation (8 min)</li>
                </ul>
              </li>
              <li>Lead with server-authoritative design — the server owns physics, health, and inventory; clients send inputs, never state.</li>
              <li>UDP for position ticks (loss-tolerant, latest state wins); TCP for chat, inventory, and kill feed (must be reliable).</li>
              <li>Fixed tick loop with a strict budget (~33ms at 30 ticks/sec): receive → validate → simulate → snapshot → broadcast → record.</li>
              <li>Delta-encoded personalized snapshots — each client receives only what changed in their view, not the full world state.</li>
              <li>Entity interpolation on clients renders smooth movement between server ticks ~100ms behind real-time.</li>
              <li>Agones pre-warms game server pods; matchmaker allocates by region to minimize player-to-server latency.</li>
              <li>Common pitfall: using TCP for real-time movement — head-of-line blocking on one lost packet freezes all players until retransmit completes.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <p>Game backends trade authoritative server correctness against client prediction smoothness.</p>
          <section>
            <h3>The Game Loop: One Tick End-to-End (33ms Budget)</h3>
            <CodeBlock language="text" code={`Server tick rate: 30 ticks/sec -> 33ms per tick

Tick 1042 processing:
  T=0ms:   RECEIVE — Read all pending UDP packets (~60 inputs)
  T=2ms:   VALIDATE — Check each input (speed, cooldown, collision)
  T=8ms:   SIMULATE — Physics, projectiles, hit detection
  T=15ms:  SNAPSHOT — Build game state for tick 1042
  T=18ms:  BROADCAST — Personalized snapshots with delta encoding
  T=22ms:  RECORD — Append to replay buffer
  T=23ms:  IDLE (10ms headroom for spikes)

Total: ~23ms of 33ms budget. 10ms headroom for spikes.`} />
          </section>
          <section>
            <h3>Entity Interpolation: Making Other Players Move Smoothly</h3>
            <CodeBlock language="text" code={`Without interpolation: choppy movement between ticks
With interpolation: render BETWEEN two known server states

Client renders BETWEEN two known server states (100ms behind real-time):
  T=0ms:    player at (100, 50)   — tick 100
  T=11ms:   player at (101.7, 50) — 1/3 between ticks
  T=22ms:   player at (103.3, 50) — 2/3 between ticks
  T=33ms:   player at (105, 50)   — tick 101

Trade-off: other players rendered ~100ms behind real-time.
Competitive games use tick rates of 64-128 (Valorant: 128-tick = 7.8ms).`} />
          </section>
        </div>
      ),
    },
  ],
};
