import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent players", calculation: "Given", value: "10M" },
  { metric: "Concurrent game sessions", calculation: "Given", value: "500K" },
  { metric: "Tick rate", calculation: "Given", value: "30 ticks/sec" },
  { metric: "Total state updates / sec", calculation: "10M players x 30 ticks/sec", value: "300M" },
  { metric: "Network per player", calculation: "Given", value: "~150 KB/sec" },
  { metric: "Total bandwidth", calculation: "Given", value: "1.5 TB/sec" },
  { metric: "Game servers needed", calculation: "Given", value: "~50K" },
];

const ftRows = [
  { technique: "Agones orchestration", application: "Maintain a pre-warmed server pool with automated replacement of crashed pods." },
  { technique: "Health checks", application: "Edge gateways continuously monitor game server health and route players to healthy sessions upon failure." },
  { technique: "UDP resilience", application: "Lost packets are discarded while client-side interpolation smooths over missing ticks." },
  { technique: "Kafka RF=3", application: "Match results and player events survive broker failures through replication." },
  { technique: "Redis Cluster", application: "Session state and real-time leaderboards survive node failures via clustering." },
];

const kafkaEventDesign = `Topic: match-results
  Partitions: 64 (partition by match_id)
  Retention: 7 days
  Producers: Game Server on match end (scores, duration, player stats)
  Consumers: Leaderboard Service (sorted set updates), Profile Service (XP/currency), analytics warehouse

Topic: player-session-events
  Partitions: 128 (partition by player_id)
  Events: joined_lobby, match_started, disconnected, reconnect, cheat_flagged
  Consumers: Matchmaker (skill rating Glicko-2 updates), anti-cheat pipeline, presence service

Topic: anti-cheat-reports
  Low volume, containing server-authoritative violation signals
  Consumers: ban enforcement, manual review queue

Game tick path stays UDP, reserving Kafka exclusively for durable post-match and meta-game side effects.`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "91-multiplayer-game-backend",
  quickCard: {
    kind: "hld",
    archetype: "One authoritative 30 tick/sec simulation per session over UDP, where client prediction hides latency and interest management keeps egress affordable.",
    decisions: [
      { choice: "Server-authoritative loop at 30 ticks/sec", why: "The server owns physics and validates every input, so speed and teleport cheats fail and each tick gets a fixed 33ms." },
      { choice: "UDP for movement, TCP for chat and inventory", why: "A dropped TCP packet stalls everything behind it. Receiving tick 101 now beats waiting for a retransmitted tick 99." },
      { choice: "Client prediction with server reconciliation", why: "The client moves at once, then rewinds to the server state and replays unacknowledged inputs when the two diverge." },
      { choice: "Lag compensation by rewinding hitboxes", why: "The server tests a shot against positions at the tick the shooter saw, which favors the shooter at corner edges." },
      { choice: "Grid interest management plus delta compression", why: "Each player gets 10 to 15 nearby entities and only changed fields, roughly a 10x egress cut against all-to-all." },
    ],
    numbers: [
      { label: "concurrent players", value: "10M" },
      { label: "concurrent game sessions", value: "500K" },
      { label: "server tick rate", value: "30 ticks/sec" },
      { label: "total state updates per second", value: "300M" },
    ],
    failures: [
      { what: "Tick overrun when physics exceeds 33ms", fix: "Cap entities with tighter interest management, simplify collision meshes, and migrate sessions to underused nodes." },
      { what: "Game server crashes during a ranked match", fix: "Checkpoint state to Redis every 30 seconds so Agones starts a replacement and clients resume from that boundary." },
      { what: "DDoS floods the game server UDP ports", fix: "Per-IP ingress rate limits, move live sessions to fresh server IPs, and scrub traffic at the network edge." },
    ],
    followUps: [
      "How do you keep a tournament match alive with under 1 second of interruption if the primary server dies?",
      "How does the matchmaker widen its Glicko-2 rating window as wait time grows without wrecking match quality?",
      "Why does a TCP position stream freeze under packet loss, and what do you send over TCP instead?",
    ],
  },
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
        { "question": "Authoritative server or peer-to-peer with host migration?", "why": "Server-authoritative prevents cheating at the cost of additional latency, whereas peer-to-peer networking minimizes latency but exposes the game to memory manipulation." },
        { "question": "Tick rate: 20, 30, or 60 ticks/sec?", "why": "30 ticks/sec allows 33ms per tick, while 60 ticks/sec doubles bandwidth from 300M to 600M updates/sec." },
        { "question": "Game type: FPS (where lag compensation is critical) or turn-based (which is latency tolerant)?", "why": "FPS games require rollback lag compensation, while MOBAs prioritize interest management over precise hit detection." },
        { "question": "Max players per session: 10, 100, or 1000?", "why": "100 players multiplied by 30 ticks and state payload size dictates the required bandwidth per game server." }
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
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How would you design Game loop tick rate?", "answer": "The core invariant is that all players observe a consistent game state. The authoritative server runs at a fixed 30 ticks/sec (33ms per tick). In each tick cycle, the server receives player inputs, simulates authoritative physics, and broadcasts delta-compressed state to clients. Scaling across 500K active sessions at 30 ticks/sec produces 15M ticks/sec across a fleet of 50K game servers, averaging roughly 300 ticks/sec per server. UDP carries real-time state updates under a latest-state-wins policy, and alerts trigger whenever tick drift exceeds 2ms.", "level": "senior" },
      { "question": "How would you design client-side prediction?", "answer": "The invariant is that local input must feel instantaneous despite 50 to 100ms of network round-trip time. The client applies user input immediately to its local simulation. When the authoritative server transmits the true state each tick, the client compares its predicted coordinate against the server snapshot. If a divergence occurs, the client rewinds to the server state and replays unacknowledged inputs. While prediction handles local movement, the server retains sole authority over combat resolution.", "level": "senior" },
      { "question": "How would you design server reconciliation?", "answer": "The server state is the single source of truth, and the client must correct any discrepancy smoothly without jarring visual artifacts. When the client detects a delta exceeding a physics threshold between predicted and authoritative position, it interpolates the correction over 2 to 3 frames rather than teleporting. A client-side reconciliation ring buffer maintains pending inputs, and at 30 ticks/sec, corrections must settle within 66ms to avoid rubber-banding.", "level": "senior" },
      { "question": "How would you design lag compensation?", "answer": "The invariant is that high-ping players can land hits on moving targets fairly based on what was visible on their screen. When processing a firing event, the server rewinds its historical world simulation by the shooter's one-way network latency. The server stores entity transform histories for the past 200ms in a circular buffer. Upon receiving a shot packet, it validates raycasts against historical hitboxes at the time of firing, balancing shooter responsiveness against victim vulnerability.", "level": "staff" },
      { "question": "How would you design spatial partitioning (interest management)?", "answer": "Players only require updates for entities within their immediate perception radius. A 2D spatial grid or quadtree divides the game world into discreet cells, and players subscribe exclusively to adjacent cells matching view distance. In a 100-player battle royale session, naive all-to-all broadcasting creates 9,900 pairwise streams, whereas spatial filtering reduces this to 10 to 15 relevant entities per player, decreasing egress bandwidth from 1.5 TB/sec to 150 GB/sec.", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Game server CPU exhaustion. Scaling from 300M to 3B state updates per second causes physics and collision checks per tick to exceed the 33ms execution ceiling. The remediation requires finer-grained spatial partitioning to reduce interacting entities per tick, offloading non-critical AI simulation to auxiliary workers, and expanding the fleet from 50K to 500K server instances, with alerts configured on tick durations exceeding 30ms.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Listen Server", "description": "One player hosts (P2P with host). Works for 2-4 players. No dedicated infrastructure.", "components": ["P2P networking", "Host migration on disconnect", "Basic state sync"], "trigger": "Cheating in P2P or sessions exceed 4 players" },
      { "phase": "Phase 2: Dedicated Game Servers", "description": "Authoritative server per session, 30 tick/sec, client prediction. Matchmaking + lobby. 500K sessions.", "components": ["Game server fleet (50K)", "Matchmaking service", "UDP state sync", "Client prediction"], "trigger": "10M concurrent players or bandwidth exceeds 100 GB/sec" },
      { "phase": "Phase 3: Global Scale", "description": "Spatial partitioning, lag compensation, regional server allocation. 1.5 TB/sec bandwidth.", "components": ["Interest management (grid)", "Lag compensation", "Regional server pools", "Anti-cheat validation"], "trigger": "FPS hit detection complaints or cross-region latency > 150ms" }
    ],
    "operational": {
      "slos": [
        { "metric": "Tick duration p99", "target": "< 33ms (30 ticks/sec)", "rationale": "Missed ticks cause stuttering, and 500K sessions depend on consistent tick rates." },
        { "metric": "State sync latency p99", "target": "< 100ms", "rationale": "Composed of player RTT plus server processing, where delays above 150ms degrade gameplay." },
        { "metric": "Matchmaking wait time p99", "target": "< 30 seconds", "rationale": "With 10M concurrent players, protracted matchmaking queues directly cause player churn." },
        { "metric": "Session crash rate", "target": "< 0.1%", "rationale": "A dedicated game server crash abruptly disconnects all active players in that session." }
      ],
      "incidents": [
        { "scenario": "Game server tick overrun (physics too slow)", "detection": "Tick duration p99 exceeds 33ms and players report rubber-banding stutter.", "mitigation": "Constrain entity counts via aggressive interest management, simplify collision meshes, and auto-migrate sessions to underutilized nodes." },
        { "scenario": "DDoS on game server UDP ports", "detection": "Abnormal spikes in UDP packet volume accompany widespread player disconnects.", "mitigation": "Enforce per-IP ingress rate limits, migrate active sessions to fresh server IPs, and leverage network-edge DDoS scrubbing." },
        { "scenario": "Matchmaking queue grows unbounded", "detection": "Average queue wait exceeds 5 minutes due to game server shortages.", "mitigation": "Autoscale the game server fleet via Agones, temporarily widen MMR rating bands, and alert when server utilization exceeds 90%." }
      ],
      "costDrivers": ["Game server compute (50K servers x CPU for physics)", "Bandwidth (1.5 TB/sec egress)", "Matchmaking service compute", "Anti-cheat infrastructure"],
      "multiRegion": "Game servers allocated in region closest to players (matchmaking considers ping). Cross-region play only when player pool insufficient. State is session-local, so cross-region replication is not needed."
    }
  },
  title: "Design a Multiplayer Game Backend",
  order: 91,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Clarify game type and session size before drawing architecture diagrams, because an FPS operating at 30 ticks/sec with lag compensation requires a vastly different architecture than a 4-player cooperative lobby. Confirm whether matchmaking, persistence, and anti-cheat are in scope for this round.</p>
          <ul>
            <li>Real-time game state synchronization running at a fixed tick rate of 20 to 60 ticks/sec</li>
            <li>Matchmaking service grouping players of comparable skill into balanced game sessions</li>
            <li>Lobby management to create and join custom rooms, invite friends, and coordinate ready status</li>
            <li>Authoritative player input processing with server-side validation to eliminate speed and teleport cheats</li>
            <li>Persistent player progression, including match history, inventory, and experience points</li>
            <li>Global and seasonal rankings integrated with a high-throughput <Link prefetch={false} href="/system-design/problems/95-leaderboard-system" className="content-internal-link">Leaderboard System</Link></li>
            <li>In-game text and voice communication channels</li>
            <li>Replay capture subsystem capable of recording and replaying full match tick histories</li>
            <li>Delayed spectator stream mode to prevent tactical ghosting</li>
            <li>Cross-platform networking supporting PC, console, and mobile clients</li>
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
          <p>Interviewers probe latency first, so call out the tick budget (~33ms at 30 ticks/sec) and explain why UDP is preferred over TCP for position updates before they ask. Server-authoritative consistency and anti-cheat are the other non-negotiables.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: Target &lt; 50ms round-trip network latency, ideally under 20ms within regional clusters</li>
            <li><strong>Authoritative Tick Rate</strong>: Server processes physics and broadcasts state 20 to 64 times per second</li>
            <li><strong>High Availability</strong>: 99.9% uptime, because a game server crash abruptly terminates the active match</li>
            <li><strong>Strict Consistency</strong>: The server is authoritative, ensuring all clients converge on the same physical game state</li>
            <li><strong>Scalability</strong>: Support 10M+ concurrent players across 500K+ concurrent game sessions</li>
            <li><strong>Anti-Cheat Rigor</strong>: The server validates all physical actions, treating every connected client as untrusted</li>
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
          <p>Run the bandwidth math early because naive all-to-all fan-out is what breaks this design at 10M concurrent players. Interest management is not an optimization; it is the difference between 1.5 TB/sec and an infrastructure cost that can actually be provisioned.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Bandwidth derivation: 10M concurrent players receiving 30 state updates per second at roughly 50 bytes per compressed delta yields a 150 GB/sec baseline.
            A naive all-to-all broadcast where each player receives all other entity positions produces a 10x amplification, ballooning egress to approximately 1.5 TB/sec before spatial filtering.
            Spatial partitioning through grid cells cuts effective egress to approximately 150 GB/sec by limiting updates to 10 to 15 nearby entities, marking the difference between an economically viable deployment and an impossible network configuration at global scale.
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
            <p className="text-sm text-muted">In the interview room, clarify the game type before drawing, because an FPS operating at 30 ticks/sec with lag compensation differs fundamentally from turn-based lobby architectures.</p>
          </div>

          <p>The architecture bifurcates into two distinct networking planes: HTTP and WebSocket services manage matchmaking, party lobbies, and player profiles, while high-frequency UDP transports the authoritative 30-tick/sec game simulation loop. Once the matchmaker groups compatible players, it provisions a dedicated game server container through Agones, allowing clients to exchange input and state packets with sub-50ms latency using client-side prediction.</p>
          <p>At 300M state updates per second across 500K concurrent sessions, Agones manages pre-warmed pod pools, while a decoupled <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Kafka message pipeline</Link> processes post-match side effects, including leaderboard updates, player XP, and anti-cheat telemetry, safely off the tick hot path.</p>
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
          <p>Netcode architecture is where staff-level candidates distinguish themselves. We step through client prediction and server reconciliation for local responsiveness, lag compensation for fair hit registration, and interest management for bandwidth containment.</p>
          <section>
            <h3>Netcode: Client-Side Prediction and Server Reconciliation</h3>
            <p>A 50ms network round-trip introduces an unplayable delay if clients wait for server acknowledgment before rendering character motion. Prediction masks this latency while reconciliation preserves server authority.</p>
            <CodeBlock language="text" code={`Problem: 50ms round-trip creates a 50ms delay between pressing "move" and seeing movement.

Solution: Client-Side Prediction + Server Reconciliation
  1. Player presses "move forward".
  2. Client immediately moves character locally in the predicted direction.
  3. Client dispatches input packet to server containing tick timestamp and input vectors.
  4. Authoritative server simulates physics movement and transmits authoritative coordinates.
  5. Client receives server state for past tick T:
     - If coordinates match prediction: proceed without correction.
     - If coordinates diverge: rewind local entity to server coordinate at T and replay subsequent inputs.`} />
          </section>
          <section>
            <h3>Netcode: Entity Interpolation and Lag Compensation</h3>
            <p>Interpolation renders smooth opponent movement between discrete server packets, while server-side lag compensation ensures fair hit registration across varied latencies.</p>
            <CodeBlock language="text" code={`Interpolation (rendering remote opponents):
  Render other players ~50ms in the past (one tick behind).
  Smoothly interpolate positions between the two most recently received server ticks.
  Result: continuous visual motion despite discrete 33ms network packets.

Lag Compensation (server-side hit validation):
  Server rewinds world state to "favor the shooter".
  1. Player fires at tick 100, viewing opponents rendered at tick 99.
  2. Server receives firing packet and rewinds opponent hitboxes to tick 99 coordinates.
  3. Server traces raycast against historical hitboxes: if valid, register hit and apply damage.
  Trade-off: maximizes shooter accuracy responsiveness, occasionally causing targets to take damage near corner edges.`} />
          </section>
          <section>
            <h3>Matchmaking: Glicko-2 Rating and Queue Expansion</h3>
            <p>The matchmaker balances competitive match parity against queue waiting times, expanding rating search radiuses dynamically.</p>
            <CodeBlock language="text" code={`Queue process:
  1. Player enters matchmaking queue with rating, rating deviation, and regional affinity.
  2. Initial search: seek exact rating match (+/-50 rating points within local region).
  3. Dynamic widening: widen search window as wait time increases (+/-100, +/-200, then cross-region).
  4. Match quality evaluation: 1 - (avg_rating_diff / max_diff) * (1 - wait_penalty).
  5. Allocate match once quality score clears the regional acceptance threshold.

Search radius progression over queue wait time:
  0-30s:   +/-100 rating (tight, highly competitive)
  30-60s:  +/-200 rating
  60-120s: +/-400 rating
  120s+:   +/-1000 rating (prioritize game launch over strict parity)`} />
          </section>
          <section>
            <h3>State Compression and Interest Management</h3>
            <p>Delta encoding and entity prioritization reduce bandwidth requirements by an order of magnitude across massive multiplayer sessions.</p>
            <CodeBlock language="text" code={`Delta compression: transmit only modified fields relative to last acknowledged tick.
  Stationary players generate 0 bytes of coordinate payload.
  Typical compressed delta size: 200 bytes compared to 2 KB full snapshot (10x reduction).

Priority-based update frequencies:
  Immediate combat vicinity: full broadcast rate every tick (30 updates/sec).
  Distant visible entities: reduced broadcast rate (10 updates/sec).
  Obscured or off-screen entities: suppressed or baseline heartbeats (2 updates/sec).
  Combined bandwidth reduction: 5x to 10x savings across the fleet.`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Asynchronous event streaming isolates post-match accounting, XP calculations, and anti-cheat audits from the real-time physics loop.</p>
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
            <h3>Matchmaking and Lobby REST Endpoints</h3>
            <p>Standard RESTful endpoints govern pre-game flows such as queuing, lobby formation, and profile retrieval. Once matched, the client receives connection credentials and transitions entirely to UDP.</p>
            <CodeBlock language="http" code={`# Matchmaking endpoints
POST /api/matchmaking/queue
DELETE /api/matchmaking/queue
GET /api/matchmaking/status

# Lobby endpoints
POST /api/lobbies
POST /api/lobbies/{id}/join
POST /api/lobbies/{id}/ready
POST /api/lobbies/{id}/start

# Game session connection descriptor returned to client
# { "game_server": "gs-us-east-42.game.com", "port": 27015, "token": "jwt..." }

# Profile and Leaderboards
GET /api/players/{id}/stats
GET /api/leaderboard?season=s12&page=1`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="json" code={commonApiErrors} />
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
            <h3>PostgreSQL: Persistent Player Profiles and History</h3>
            <p>Relational storage manages durable player accounts, Glicko-2 ratings, and historical match outcomes with ACID guarantees.</p>
            <CodeBlock language="sql" code={`CREATE TABLE players (
    player_id UUID PRIMARY KEY,
    username TEXT UNIQUE,
    rating FLOAT DEFAULT 1500.0,
    rating_dev FLOAT DEFAULT 350.0,
    volatility FLOAT DEFAULT 0.06,
    matches_played INT DEFAULT 0,
    wins INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE match_history (
    match_id UUID,
    player_id UUID,
    team INT,
    result TEXT CHECK (result IN ('win','loss','draw')),
    kills INT DEFAULT 0,
    deaths INT DEFAULT 0,
    rating_change FLOAT,
    played_at TIMESTAMPTZ,
    PRIMARY KEY (match_id, player_id)
);`} />
          </section>
          <section>
            <h3>Redis and S3 Match Storage</h3>
            <p>Redis powers ephemeral matchmaking queues and live season leaderboards, while S3 archives compressed game replay blobs.</p>
            <CodeBlock language="redis" code={`# Matchmaking queue ordered by MMR rating
ZADD mm:queue:{region} 1540.50 player_uuid_101

# Active session routing metadata
HSET game:session:{game_id} server "gs-42" region "us-east" port 27015

# Seasonal competitive leaderboard
ZADD leaderboard:season:s12 1850.25 player_uuid_101`} />
            <CodeBlock language="text" code={`# S3 Replay Archive
Path: s3://replays/{match_id}.bin
Format: Compressed Protobuf tick log (gzip)
Storage Footprint: ~5 MB per 20-minute match session`} />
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
            <h3>Game Server Crash Recovery Strategies</h3>
            <p>Failure recovery differs based on the competitive stakes and duration of the match session:</p>
            <CodeBlock language="text" code={`Short casual matches (< 10 min):
  Match is declared void and discarded without impacting player ratings.

Ranked competitive matches:
  1. Game server writes incremental state checkpoints to Redis every 30 seconds.
  2. Upon container failure, Agones spins up a replacement container and loads the latest checkpoint.
  3. Connected clients reconnect automatically and resume play from the 30-second boundary.

Tournament esports matches:
  A warm shadow server ingests mirrored input packets in parallel.
  Upon primary failure, the gateway promotes the shadow instance with under 1 second of interruption.`} />
          </section>
          <section>
            <h3>Server-Authoritative Anti-Cheat Architecture</h3>
            <p>Treating game clients as untrusted rendering displays eliminates the vast majority of traditional multiplayer exploits:</p>
            <CodeBlock language="text" code={`Server-authoritative physics completely eliminates:
  Speed hacking, coordinate teleportation, invincibility, item duplication, and shooting through solid geometry.

Mitigating client-side perception hacks:
  Wallhacks: Occlusion culling ensures the server only transmits coordinates of entities within active line-of-sight.
  Aimbots: Statistical anomaly analysis detects inhuman angular velocity and sub-millisecond snapping, flagging accounts for automated bans.`} />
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
            <h3>Transport Protocol Selection: UDP vs TCP</h3>
            <p>The choice between UDP and TCP stems from whether real-time immediacy or guaranteed in-order delivery is critical to the game system.</p>
            <CodeBlock language="text" code={`TCP Characteristics:
  Guarantees delivery and strict packet ordering.
  Drawback: Head-of-line blocking stalls all incoming traffic if a single packet drops.

UDP Characteristics:
  Provides minimal connectionless packet delivery without retransmission delays.
  Receiving tick 101 immediately is far more valuable than waiting for a delayed tick 99 retransmission.
  Interpolation seamlessly bridges single-packet drop gaps.

Protocol Allocation:
  Use TCP for: party chat, marketplace transactions, inventory management, and kill feed notifications.
  Use UDP for: character coordinate streams, physics simulations, and continuous world snapshots.`} />
          </section>
          <section>
            <h3>Game Server Orchestration with Agones</h3>
            <p>Agones extends Kubernetes with custom resource definitions designed specifically for stateful, long-lived game server containers.</p>
            <CodeBlock language="text" code={`Agones lifecycle management:
  1. Maintains a warm buffer pool of "Ready" game server pods across regional clusters.
  2. Matchmaking service invokes Agones allocation API requesting a server in the target region.
  3. Agones transitions pod status from Ready to Allocated, returning public IP and UDP port.
  4. Matchmaking gateway provides connection token to players, who connect directly via UDP.
  5. Match concludes: server signals Agones to transition to Shutdown, prompting container teardown.`} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the authoritative 30-tick game loop, UDP transport rationale, and client prediction.</p>
                <ul className="minute-cut-list">
                  <li>30 ticks/sec authoritative server: establish the 33ms fixed tick budget (8 min)</li>
                  <li>UDP for real-time game state alongside TCP for inventory and chat (9 min)</li>
                  <li>Client-side prediction with server reconciliation to eliminate perceived input lag (8 min)</li>
                </ul>
              </li>
              <li>Lead with server-authoritative design, where the server owns physics, health calculations, and inventory while clients transmit inputs rather than authoritative positions.</li>
              <li>Employ UDP for position ticks where the latest state supersedes older packets, while relying on TCP for chat, inventory transactions, and kill feeds where reliability is mandatory.</li>
              <li>Walk through the fixed 33ms tick loop budget: receive, validate, simulate, snapshot, broadcast, and record.</li>
              <li>Detail delta-encoded personalized snapshots: each client receives only what changed within its active viewport rather than the entire world state.</li>
              <li>Explain entity interpolation: client engines render smooth opponent motion by interpolating between known server states approximately 50ms behind real-time.</li>
              <li>Highlight game server lifecycle management with Agones, explaining how pre-warmed pod pools minimize matchmaking wait times.</li>
              <li>Contrast lag compensation against client prediction, walking through the server-side rewind algorithm for fair hit registration.</li>
              <li>Identify the common pitfall of selecting TCP for real-time movement, where head-of-line blocking on a single lost packet freezes state processing until retransmission completes.</li>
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
          <p>Multiplayer backends continuously balance server-authoritative simulation accuracy against client responsiveness and network bandwidth.</p>
          <section>
            <h3>The Game Loop: One Tick End-to-End (33ms Budget)</h3>
            <p>Every tick must complete well within the 33ms threshold to prevent server frame drops and client stuttering.</p>
            <CodeBlock language="text" code={`Server tick rate: 30 ticks/sec yields 33ms per tick.

Tick 1042 processing schedule:
  T=0ms:   RECEIVE: Ingest all pending UDP client input packets (~60 player inputs).
  T=2ms:   VALIDATE: Inspect each input for speed hack violations, cooldowns, and bounding boxes.
  T=8ms:   SIMULATE: Run physics integration, projectile raycasts, and collision checks.
  T=15ms:  SNAPSHOT: Assemble authoritative world delta for tick 1042.
  T=18ms:  BROADCAST: Dispatch delta-compressed UDP packets tailored per player interest area.
  T=22ms:  RECORD: Append tick delta to in-memory replay ring buffer.
  T=23ms:  IDLE: 10ms safety headroom reserved for physics collision spikes.

Total execution: ~23ms utilized of 33ms budget, preserving a 10ms buffer for peak combat.`} />
          </section>
          <section>
            <h3>Entity Interpolation: Making Other Players Move Smoothly</h3>
            <p>Interpolating between past server states ensures fluid opponent rendering without requiring excessive network tick rates.</p>
            <CodeBlock language="text" code={`Without interpolation: Opponent characters appear to teleport every 33ms.
With interpolation: The client renders opponent positions smoothly between two acknowledged states.

Client renders between known server snapshots (lagging real-time by ~50ms to 100ms):
  T=0ms:   Player rendered at (100, 50) [tick 100]
  T=11ms:  Player rendered at (101.7, 50) [one-third interpolation]
  T=22ms:  Player rendered at (103.3, 50) [two-thirds interpolation]
  T=33ms:  Player rendered at (105, 50) [tick 101]

Trade-off:
  Remote opponents render slightly in the past, necessitating lag compensation for hit detection.
  Competitive esports titles increase server tick rates to 64 or 128 ticks/sec to compress this window.`} />
          </section>
        </div>
      ),
    },
  ],
};

