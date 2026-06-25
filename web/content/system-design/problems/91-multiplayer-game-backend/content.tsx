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



const kafkaEventDesign = `Topic: multiplayer_game_backend-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "multiplayer_game_backend-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: multiplayer_game_backend-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Multiplayer Game Backend: async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "91-multiplayer-game-backend",
  category: "realtime-systems",
  difficulty: "hard",
  companies: ["Epic Games","Roblox","Riot Games","Valve"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["31-system-design-interview-patterns","03-network-protocols-http-grpc-websocket-dns","07-cap-theorem-and-consistency-models","05-consistent-hashing"],
  seniorDepth: {
  "slug": "91-multiplayer-game-backend",
  "targetLevel": "staff",
  "preamble": {
    "prompt": "Design Multiplayer Game Backend.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Game loop tick rate, Client-side prediction, Server reconciliation?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
      }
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
    {
      "question": "How would you design Game loop tick rate?",
      "answer": "Game loop tick rate: When designing game loop tick rate in multiplayer game backend, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare game loop tick rate to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design client-side prediction?",
      "answer": "client-side prediction: When designing client-side prediction in multiplayer game backend, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare client-side prediction to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design server reconciliation?",
      "answer": "server reconciliation: nightly batch compares internal ledger to PSP settlement files. Flag mismatches (missing capture, duplicate refund). Idempotent reconciliation job keyed by settlement_date. Human queue for amount deltas > threshold. Never auto-adjust without audit trail.",
      "level": "senior"
    },
    {
      "question": "How would you design lag compensation?",
      "answer": "lag compensation: When designing lag compensation in multiplayer game backend, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare lag compensation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design spatial partitioning (interest management)?",
      "answer": "spatial partitioning (interest management): When designing spatial partitioning (interest management) in multiplayer game backend, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare spatial partitioning (interest management) to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core multiplayer game backend flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Ultra-Low Latency</strong>: &lt; 50ms round-trip (ideally &lt; 20ms)</li>
          <li><strong>Tick Rate</strong>: Server processes game state at 20-64 times per second</li>
          <li><strong>High Availability</strong>: 99.9%: game server crash = game lost</li>
          <li><strong>Consistency</strong>: Server is authoritative: all clients see same game state</li>
          <li><strong>Scalability</strong>: 10M+ concurrent players, 500K+ sessions</li>
          <li><strong>Anti-Cheat</strong>: Server validates all actions; client is untrusted</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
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
