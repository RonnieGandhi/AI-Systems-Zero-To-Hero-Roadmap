import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Concurrent players", calculation: "Given", value: "10M" },
  { metric: "Concurrent game sessions", calculation: "Given", value: "500K" },
  { metric: "Average players per session", calculation: "10M / 500K", value: "20" },
  { metric: "Tick rate", calculation: "Given", value: "30 ticks/sec (33ms)" },
  { metric: "Simulation ticks per second", calculation: "500K sessions x 30 ticks/sec", value: "15M" },
  { metric: "Client state updates per second", calculation: "10M players x 30 ticks/sec", value: "300M" },
  { metric: "Game server nodes", calculation: "500K sessions / 10 sessions per node", value: "50K" },
  { metric: "Ticks per node per second", calculation: "10 sessions x 30 ticks/sec", value: "300" },
  { metric: "Egress with full 2 KB snapshots", calculation: "300M x 2 KB", value: "600 GB/sec" },
  { metric: "Egress with delta plus interest management", calculation: "300M x ~200 B per datagram", value: "60 GB/sec" },
  { metric: "Ingress of player inputs", calculation: "300M x ~64 B per datagram", value: "~20 GB/sec" },
  { metric: "Matches ending per second", calculation: "500K sessions / 1,200 sec (20-minute matches)", value: "~417" },
  { metric: "Replay storage", calculation: "417 matches/sec x 5 MB", value: "~2 GB/sec, ~180 TB/day" },
];

const ftRows = [
  { technique: "Agones orchestration", application: "A Fleet keeps a pre-warmed pool of Ready game servers and replaces crashed pods automatically." },
  { technique: "Health checks", application: "Each game server reports health to Agones. A server that stops reporting is marked Unhealthy and replaced, and the gateway stops routing new joins to it." },
  { technique: "UDP resilience", application: "Lost packets are discarded, and client interpolation smooths over a single missing tick because the next snapshot arrives 33ms later." },
  { technique: "Kafka replication factor 3", application: "Match results and player events survive a broker failure through replication." },
  { technique: "Redis checkpoints and replicas", application: "Ranked session checkpoints, matchmaking queues and leaderboards live in Redis with replicas, and a lost queue is rebuilt from client re-queue requests." },
];

const kafkaEventDesign = `topics:
  match-results:
    partitions: 64 # partition by match_id
    retention: 7 days
    rate: ~417 matches/sec, about 8.3K player result rows/sec (417 x 20 players)
    producers: game server on match end (scores, duration, player stats)
    consumers:
      - Leaderboard Service (sorted set updates with a composite tie-break score, idempotent per match_id)
      - Profile Service (XP and currency)
      - analytics warehouse
  player-session-events:
    partitions: 128 # partition by player_id, so one player's events stay ordered
    events: [joined_lobby, match_started, disconnected, reconnect, cheat_flagged]
    consumers:
      - Matchmaker (Glicko-2 rating updates)
      - anti-cheat pipeline
      - presence service
  anti-cheat-reports:
    volume: low
    events: server-authoritative violation signals
    consumers: [ban enforcement, manual review queue]

# The 30 ticks/sec game path stays on UDP.
# Kafka carries only durable post-match and meta-game side effects.`;

export const content: ProblemContent = {
  slug: "91-multiplayer-game-backend",
  quickCard: {
    kind: "hld",
    archetype: "One authoritative 30 tick/sec simulation per session over UDP, where prediction hides latency and delta compression cuts egress from 600 to 60 GB/sec.",
    decisions: [
      { choice: "Server-authoritative loop at 30 ticks/sec", why: "The server owns physics and validates every input, so speed and teleport cheats fail and each tick gets a fixed 33ms budget." },
      { choice: "UDP for movement, TCP or WebSocket for chat and inventory", why: "A dropped TCP packet stalls everything behind it. Receiving tick 101 now beats waiting for a retransmitted tick 99." },
      { choice: "Client prediction with server reconciliation", why: "The client moves at once, then rewinds to the server state and replays unacknowledged inputs when the two diverge." },
      { choice: "Lag compensation by rewinding hitboxes", why: "The server tests a shot against positions as the shooter saw them, rewound by round trip plus interpolation delay." },
      { choice: "Delta compression plus grid interest management", why: "Each player gets about 200 bytes per tick instead of a 2 KB snapshot, a 10x egress cut." },
    ],
    numbers: [
      { label: "concurrent players", value: "10M" },
      { label: "concurrent game sessions", value: "500K" },
      { label: "egress after delta compression", value: "60 GB/sec" },
      { label: "client state updates per second", value: "300M" },
    ],
    failures: [
      { what: "Tick overrun when physics exceeds 33ms", fix: "Cap entities with tighter interest management, simplify collision meshes, and migrate new sessions away from overloaded nodes." },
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
      "arch25": "Server-authoritative 30 ticks/sec loop with a 33ms budget, UDP for movement, client prediction with reconciliation, and Agones allocating one dedicated server per session.",
      "arch50": "Add the scale math: 10M players in 500K sessions of 20, 50K nodes with 10 sessions each, 300M updates/sec, and delta compression that takes egress from 600 GB/sec to 60 GB/sec.",
      "arch75": "Go to staff depth with lag compensation (round trip plus interpolation delay, capped at 200ms), grid interest management for 100-player maps, ranked checkpoint recovery, widening Glicko-2 windows, and what breaks first at 10x."
    },
    "preamble": {
      "prompt": "Design the backend for a multiplayer game with 10M concurrent players in 500K concurrent sessions (20 players on average). Each session runs an authoritative simulation at 30 ticks/sec, clients must feel instant despite 50 to 100ms of latency, and the platform also handles matchmaking, lobbies, progression and leaderboards.",
      "clarifyingQuestions": [
        {
          "question": "Is the game an FPS where hit detection is competitive, or a slower genre such as a MOBA or turn-based game?",
          "why": "An FPS needs lag compensation and a tick rate of 30 or higher, while a MOBA mostly needs interest management and tolerates coarser hit checks. We design for the FPS case because it is the hardest."
        },
        {
          "question": "Is the server authoritative, or is peer-to-peer with host migration acceptable?",
          "why": "Peer-to-peer minimizes latency and server cost, but the host can cheat and a host dropout ends the match. Ranked play needs a dedicated authoritative server, so that is what we assume."
        },
        {
          "question": "How many players per session, and is the tick rate fixed at 30?",
          "why": "Players per session sets the per-tick cost and the snapshot size. With 20 players a full snapshot is about 2 KB, but with 100 players it is about 10 KB, which is when grid interest management becomes mandatory."
        },
        {
          "question": "What must survive a server crash, and is voice in scope?",
          "why": "Casual matches can be voided, ranked matches need checkpoints, and tournaments need a warm shadow server. Voice runs on a separate relay, so we leave it out and design text chat only."
        }
      ],
      "inScope": [
        "Fixed 30 ticks/sec authoritative game loop with a 33ms budget",
        "UDP for state and inputs, with TCP or WebSocket for chat, lobbies and inventory",
        "Client prediction, server reconciliation and entity interpolation",
        "Lag compensation by rewinding hitboxes",
        "Delta compression and grid interest management",
        "Matchmaking with Glicko-2 ratings and Agones server allocation",
        "Crash recovery per match tier and post-match events through Kafka"
      ],
      "outOfScope": [
        "Voice chat media relay",
        "Game design, rendering and asset pipelines",
        "Payments and the in-game store",
        "Client-side anti-cheat software such as kernel drivers"
      ],
      "assumptions": [
        "10M concurrent players across 500K sessions, so about 20 players per session, with a mix of small matches and a few 100-player maps",
        "10 sessions per game server node, one simulation thread per session on a 16 vCPU machine, which gives 50K nodes",
        "Matches last about 20 minutes, so about 417 matches end per second and about 8.3K player results per second",
        "Players are within 20 to 60ms of a regional cluster, and a Kubernetes cluster stays under about 5,000 nodes, so the fleet spans many clusters",
        "A delta datagram averages about 200 bytes with headers and an input datagram about 64 bytes"
      ]
    },
    "probes": [
      {
        "question": "Why does the game run on UDP, and what do you do for events that must not be lost, such as a kill or a purchase?",
        "answer": "Movement is latest-state-wins, so waiting for a retransmitted tick 99 when tick 101 has arrived only adds delay. TCP also suffers head-of-line blocking, where one lost packet stalls everything behind it for at least a round trip. At 1 to 2% loss, a TCP position stream freezes visibly every few seconds, while UDP just skips a snapshot and interpolation covers the gap. Events that must arrive are handled differently. Inventory, chat, lobby and purchases go to platform services over TCP or WebSocket. Kills and scores inside the match ride a small reliability layer on the UDP channel (sequence numbers plus acks, resent until acknowledged). The failure mode is a reliable resend queue growing under heavy loss, so we cap it and disconnect the client when it falls too far behind.",
        "level": "senior"
      },
      {
        "question": "Walk through one 33ms tick. What happens when it takes longer?",
        "answer": "The loop receives about 20 inputs at 0ms, validates them by 2ms, simulates physics and raycasts by 8ms, builds the world delta by 15ms, sends per-player delta datagrams by 18ms, and appends the tick to the replay buffer by 22ms. That uses about 23ms and leaves 10ms of headroom for combat spikes. If a tick runs past 33ms the loop does not skip ahead. It catches up with the next tick, and players see stutter and late acks. We alert when tick p99 passes 28ms, because by 33ms players already feel it. The fix is to cap entities per session through interest management, simplify collision meshes and stop placing new sessions on that node. Since one session owns one core, a slow session cannot slow its neighbors.",
        "level": "senior"
      },
      {
        "question": "How do client prediction and server reconciliation work, and how do you avoid rubber-banding?",
        "answer": "The client applies each input locally at once and stores it in a ring buffer with a sequence number. Every snapshot from the server carries the last input sequence it processed. On receiving it, the client resets its entity to the server state and replays every stored input with a higher sequence number. When prediction was right nothing visibly changes. When it was wrong (a collision the client could not see) the error is small, so the client blends the correction over a few frames instead of snapping, and it snaps only when the error is large, for example more than a meter. Rubber-banding happens when the server rejects inputs repeatedly, which happens under sustained packet loss or a speed-hack flag, so repeated corrections are logged as a cheat signal. The server stays the sole authority on combat results, and prediction only covers local movement.",
        "level": "senior"
      },
      {
        "question": "Show the bandwidth math. Why does egress land at 60 GB/sec and not 600?",
        "answer": "There are 10M players receiving 30 datagrams per second, which is 300M datagrams per second. A full snapshot of 20 entities at about 100 bytes each is about 2 KB, so sending snapshots would cost 300M x 2 KB = 600 GB/sec, about 4.8 Tbps. Delta compression sends only fields changed since the last acknowledged tick, and priority rates send distant entities at 10 updates/sec and hidden ones at 2. That brings the average datagram to about 200 bytes, so 300M x 200 B = 60 GB/sec, a 10x cut. Inputs add about 300M x 64 B = 20 GB/sec of ingress. The failure mode is a client whose ack never arrives, because the server must fall back to a full snapshot for it, so we resend a full snapshot every second as a safety net.",
        "level": "senior"
      },
      {
        "question": "A ranked game server crashes mid-match. How do the players get back in?",
        "answer": "Three tiers of recovery exist, matched to their cost. Casual matches under 10 minutes are voided with no rating change. Ranked matches checkpoint session state (positions, health, scores, cooldowns) to Redis every 30 seconds, which is a few KB to tens of KB per session and only a few thousand writes per second across the fleet. When the pod dies, Agones starts a replacement from the warm pool, the session route in Redis points to the new address, clients reconnect with the same token and the match resumes from the last checkpoint. The cost is up to 30 seconds of lost play, and we accept that over voiding a ranked match. Tournament matches run a warm shadow server that receives mirrored inputs, so the gateway can promote it in under 1 second.",
        "level": "senior"
      },
      {
        "question": "How does lag compensation work, and what does it cost the player being shot?",
        "answer": "The shooter sees the world delayed by half the round trip plus the interpolation delay, and the shot packet needs another half to arrive. So the server rewinds hitboxes by the shooter's round trip plus the interpolation delay of about 66ms (two ticks). For a 60ms round trip that is about 126ms, or about 4 ticks. The server keeps a circular buffer of entity transforms for 200ms (about 6 ticks at 30/sec), runs the raycast against the rewound hitboxes, and applies damage in the present. We cap the rewind at 200ms so a player with 400ms ping cannot shoot into the past, and that player simply misses more. The cost lands on the victim, who may be hit a few ticks after reaching cover. Competitive titles shrink that window with 64 or 128 ticks/sec.",
        "level": "staff"
      },
      {
        "question": "What does interest management buy you in a 20-player match vs a 100-player map, and how does it help against wallhacks?",
        "answer": "In a 20-player match the savings mostly come from delta compression, because most entities are already near each other. On a 100-player map it is essential. Sending everyone to everyone is 100 x 99 = 9,900 entity streams and about 10 KB per full snapshot, which is 300 KB/sec per player. A grid of cells sized to the view distance lets each player subscribe to its own cell and the 8 neighbors, which is about 10 to 15 relevant entities and about 200 bytes after delta compression. Entities in neighboring cells update at a lower rate. The same filter helps against wallhacks, because the server adds an occlusion check and never sends positions of enemies the player cannot see. The failure mode is pop-in at cell borders, so we add a margin of one extra cell and a short hysteresis before unsubscribing.",
        "level": "staff"
      },
      {
        "question": "How does the matchmaker widen its rating window without wrecking match quality, and how does it avoid putting a player in two matches?",
        "answer": "About 8.3K players per second enter queues (10M players over 20-minute matches), so queues are sharded by region and mode and held in Redis sorted sets keyed by rating. Each player has a Glicko-2 rating (starting at 1500 with a deviation of 350). A worker scans a window around the oldest waiting player. The window starts at plus or minus 100, grows to 200 after 30 seconds and 400 after 60 seconds, and after 120 seconds reaches 1000 and may cross regions. Widening trades match quality for wait time, so we alert when the median rating gap in launched matches rises. To avoid double assignment the worker claims the chosen players with an atomic Lua script that removes them from the sorted set only if all are still present. A player who disconnects while queued is removed by a heartbeat TTL.",
        "level": "staff"
      },
      {
        "question": "Match results feed the leaderboard through Kafka. How do you keep the board correct under retries and ties?",
        "answer": "The match-results topic has 64 partitions keyed by match_id and carries about 8.3K player rows per second. The Leaderboard Service does not use plain ZINCRBY, since a redelivered message would add the points twice and ties would have no order. It computes the player's new total and writes it with ZADD as a composite score of points x 10^10 plus (MAX_TS minus timestamp), so earlier achievers rank higher. It records the match_id in a dedupe key before applying, which makes a replay a no-op, the same approach as the Leaderboard System design. The float64 limit means points must stay below about 900K. Results from different matches for one player may arrive out of order, so the update is a max-of-timestamp rule per player, and a lost Redis shard is rebuilt by replaying the 7-day Kafka retention.",
        "level": "staff"
      },
      {
        "question": "Traffic grows 10x to 100M concurrent players. What breaks first?",
        "answer": "Per-session tick cost does not change, because sessions are independent and we add nodes. What breaks is the control plane and the network. Matchmaking grows from about 8.3K to 83K players per second, which overloads single Redis queue shards and needs finer sharding by region, mode and rating band. Allocations rise from about 417 to about 4,170 per second, which Agones and the Kubernetes API handle per cluster, so we need many more clusters, since the fleet grows from 50K to 500K nodes and a cluster stays under about 5,000 nodes. Egress rises from 60 GB/sec to 600 GB/sec, so regional capacity and transit cost become the limit. We would respond with more regional clusters, a shorter priority-rate schedule for distant entities and a lower tick rate for casual modes.",
        "level": "staff"
      }
    ],
    "evolution": [
      { "phase": "Phase 1: Listen Server", "description": "One player hosts a peer-to-peer session for 2 to 4 players with host migration. No dedicated infrastructure and no authority over cheaters.", "components": ["Peer-to-peer networking", "Host migration on disconnect", "Basic state sync"], "trigger": "Cheating in ranked play or sessions grow beyond 4 players" },
      { "phase": "Phase 2: Dedicated Game Servers", "description": "One authoritative server per session at 30 ticks/sec with client prediction, a matchmaker and lobbies, allocated through Agones.", "components": ["Agones fleets with a warm pool", "Matchmaking service", "UDP state sync", "Client prediction and interpolation"], "trigger": "Sessions pass 50 players or egress passes 100 GB/sec" },
      { "phase": "Phase 3: Global Scale", "description": "Delta compression, grid interest management, lag compensation and regional fleets for 10M concurrent players, with checkpoints for ranked and shadow servers for tournaments.", "components": ["Interest management grid", "Lag compensation buffer", "Regional clusters", "Redis checkpoints", "Anti-cheat validation"], "trigger": "Hit detection complaints or cross-region latency above 150ms" }
    ],
    "operational": {
      "slos": [
        { "metric": "Tick duration p99", "target": "Under 33ms, warn at 28ms", "rationale": "A tick over 33ms makes the session stutter, and the 28ms warning leaves time to move sessions before players notice." },
        { "metric": "Round-trip latency p99", "target": "Under 100ms, with a typical target of 50ms or less", "rationale": "Prediction hides about 100ms, and anything above 150ms degrades shooting accuracy noticeably." },
        { "metric": "Matchmaking wait", "target": "p95 under 30 seconds, p99 under 120 seconds", "rationale": "The window widens in stages, so the p99 target matches the point where it reaches plus or minus 1000 and may cross regions." },
        { "metric": "Session crash rate", "target": "Under 0.1% of sessions", "rationale": "A crash disconnects all 20 players in that session, and ranked sessions pay up to 30 seconds of lost play." }
      ],
      "incidents": [
        { "scenario": "Game server tick overrun", "detection": "Tick duration p99 passes 28ms on a node and players report rubber-banding.", "mitigation": "Stop allocating new sessions to the node, tighten the interest radius, simplify collision meshes and let the matches drain." },
        { "scenario": "DDoS on game server UDP ports", "detection": "UDP packet volume spikes on a node together with mass disconnects.", "mitigation": "Apply per-IP ingress rate limits, move live sessions to fresh server IPs and scrub traffic at the network edge." },
        { "scenario": "Matchmaking queue wait passes 5 minutes", "detection": "Queue wait p99 rises while the Ready pool in Agones is empty.", "mitigation": "Raise the Fleet buffer and autoscale nodes, temporarily widen rating windows and alert when pool utilization passes 90%." }
      ],
      "costDrivers": ["Game server compute (50K nodes at 16 vCPU each)", "Egress bandwidth (60 GB/sec after compression)", "Replay storage (about 180 TB per day at 7-day retention)", "Matchmaking Redis and Kafka clusters"],
      "multiRegion": "Servers are allocated in the region with the lowest ping to the party, and cross-region play happens only after the rating window widens past 120 seconds. Session state is local to one server, so only profiles, ratings and leaderboards replicate across regions."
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
            <li>Real-time game state synchronization at a fixed 30 ticks/sec (competitive modes may run 64 or 128)</li>
            <li>Matchmaking service grouping players of comparable skill into balanced game sessions</li>
            <li>Lobby management to create and join custom rooms, invite friends, and coordinate ready status</li>
            <li>Authoritative player input processing with server-side validation to eliminate speed and teleport cheats</li>
            <li>Persistent player progression, including match history, inventory, and experience points</li>
            <li>Global and seasonal rankings integrated with a high-throughput <Link prefetch={false} href="/system-design/problems/95-leaderboard-system" className="content-internal-link">Leaderboard System</Link></li>
            <li>In-game text chat, with voice handled by a separate media relay outside this design</li>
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
          <p>Interviewers probe latency first, so state the tick budget (33ms at 30 ticks/sec) and explain why UDP beats TCP for position updates before they ask. Server-authoritative consistency and anti-cheat are the other non-negotiables.</p>
          <ul>
            <li><strong>Ultra-Low Latency</strong>: Typical round trip of 50ms or less, with a p99 under 100ms, which client prediction can hide</li>
            <li><strong>Authoritative Tick Rate</strong>: Server simulates and broadcasts 30 times per second, and each tick must finish within 33ms</li>
            <li><strong>High Availability</strong>: Under 0.1% of sessions crash, because a server crash ends the match for all 20 players in it</li>
            <li><strong>Strict Consistency</strong>: The server is authoritative, ensuring all clients converge on the same physical game state</li>
            <li><strong>Scalability</strong>: Support 10M concurrent players across 500K concurrent sessions on 50K game server nodes</li>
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
          <p>Run the bandwidth math early, because naive full snapshots are what break this design at 10M concurrent players. The average session holds 20 players, since 10M players over 500K sessions is 20. Each of those sessions needs one simulation thread, so 10 sessions fit on one 16 vCPU node and the fleet needs 50K nodes.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            A full snapshot of 20 entities at about 100 bytes each is about 2 KB, and sending it 30 times per second to 10M players costs 600 GB/sec, which is about 4.8 Tbps. Delta compression sends only the fields that changed since the last acknowledged tick, and priority rates send distant entities less often. Together they bring the average datagram to about 200 bytes, so egress becomes 300M x 200 B = 60 GB/sec, a 10x cut.
            Grid interest management adds little at 20 players, but it is essential on 100-player maps, where a full snapshot is about 10 KB and a player only needs the 10 to 15 entities nearby. Inputs flow the other way at about 64 bytes per datagram, which is about 20 GB/sec of ingress. At the end of a match the game server writes about 5 MB of replay data, and at about 417 matches per second that is about 2 GB/sec, so replays need a retention policy and not an unlimited archive.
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
            <p className="text-sm text-muted">Clarify the game type before drawing, because an FPS at 30 ticks/sec with lag compensation differs fundamentally from a turn-based lobby architecture.</p>
          </div>

          <p>The architecture has two networking planes. HTTP and WebSocket services handle matchmaking, party lobbies and player profiles, while UDP carries the authoritative 30 ticks/sec game loop. Once the matchmaker groups compatible players, it asks Agones for a dedicated game server in the target region. The clients then exchange inputs and state with that server directly and use client-side prediction to hide the network round trip.</p>
          <p>Across 500K concurrent sessions the fleet sends 300M state updates per second. Agones keeps pre-warmed pools of Ready servers in many regional clusters, because one Kubernetes cluster stays under about 5,000 nodes. A decoupled <Link prefetch={false} href="/system-design/problems/32-distributed-message-broker" className="content-internal-link">Kafka message pipeline</Link> then handles post-match side effects such as leaderboard updates, player XP and anti-cheat telemetry, off the tick hot path.</p>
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
          <p>Netcode is where staff-level candidates distinguish themselves. We step through client prediction and server reconciliation for local responsiveness, lag compensation for fair hit registration, and interest management for bandwidth containment.</p>
          <section>
            <h3>Netcode: Client-Side Prediction and Server Reconciliation</h3>
            <p>A 50ms round trip feels sluggish if the client waits for the server before it moves the character. Prediction hides that delay and reconciliation keeps the server in charge.</p>
            <p><strong>Problem:</strong> a 50ms round trip adds 50ms between pressing &quot;move&quot; and seeing movement.</p>
            <p><strong>Solution:</strong> client-side prediction plus server reconciliation.</p>
            <FlowList items={[
              { title: "Player presses \"move forward\".", children: "The local movement starts immediately rather than waiting for the server." },
              { title: "Predict and buffer the input.", children: <>Client moves the character locally at once and stores the input in a ring buffer with sequence number <Formula inline>N</Formula>.</> },
              { title: "Send the input.", children: <>Client sends the input (sequence <Formula inline>N</Formula>, input vector) to the server over UDP.</> },
              { title: "Simulate and acknowledge.", children: "Server simulates the input and sends back a snapshot that carries the last input sequence it processed." },
              { title: "Reconcile the snapshot.", children: <>Client receives a snapshot for input sequence <Formula inline>K</Formula>. If the predicted position at <Formula inline>K</Formula> matches, it drops inputs up to <Formula inline>K</Formula> and carries on. If it differs, the client resets the entity to the server state and replays every stored input after <Formula inline>K</Formula>, then blends the visible error away over a few frames. It snaps only if the error is large, e.g. over 1 meter.</> },
            ]} />
          </section>
          <section>
            <h3>Netcode: Entity Interpolation and Lag Compensation</h3>
            <p>Interpolation renders smooth opponent movement between discrete server packets, and server-side lag compensation keeps hit registration fair across different latencies.</p>
            <h4>Interpolation: rendering remote opponents</h4>
            <p>Render other players about 66ms in the past (two ticks), so two snapshots always bracket the render time even if one packet is lost. Blend positions between those two snapshots. The result is continuous motion despite discrete 33ms packets.</p>
            <h4>Lag compensation: server-side hit validation</h4>
            <Formula>{String.raw`\mathrm{rewind\ amount} = \mathrm{shooter\ round\ trip} + \mathrm{interpolation\ delay}\ (66\mathrm{ms}),\quad \text{capped at }200\mathrm{ms}`}</Formula>
            <FlowList items={[
              { title: "Fire the shot.", children: "Shooter has a 60ms round trip and fires. The server receives the shot about 30ms later." },
              { title: "Recover the shooter's view.", children: "The shooter saw the world about 126ms old (60ms round trip plus 66ms interpolation), roughly 4 ticks back." },
              { title: "Rewind the hitboxes.", children: "Server rewinds opponent hitboxes to that time from a 200ms circular history buffer (about 6 ticks)." },
              { title: "Validate in the past, apply in the present.", children: "Server runs the raycast against the rewound hitboxes. A hit applies damage in the present." },
            ]} />
            <p><strong>Trade-off:</strong> this favors the shooter, so a victim may be hit a few ticks after reaching cover.</p>
          </section>
          <section>
            <h3>Matchmaking: Glicko-2 Rating and Queue Expansion</h3>
            <p>The matchmaker balances match fairness against queue time by widening the rating window the longer a player waits.</p>
            <FlowList items={[
              { title: "Enter the queue.", children: "Player enters a per-region, per-mode queue (Redis sorted set by rating) with rating, deviation and region." },
              { title: "Scan the oldest entry.", children: "A worker takes the longest-waiting player and scans the window around its rating." },
              { title: "Expand with wait time.", children: "The window widens with wait time as shown below." },
              { title: "Claim and allocate.", children: "When enough compatible players are found, the worker claims them atomically (a Lua script removes all of them from the queue or none) and requests a server from Agones." },
              { title: "Drop disconnected players.", children: "Players who disconnect are dropped by a heartbeat TTL on their queue entry." },
            ]} />
            <ContentTable headers={["Queue wait", "Rating search window"]} rows={[
              { "Queue wait": "0-30s", "Rating search window": "+/-100 rating (tight, highly competitive)" },
              { "Queue wait": "30-60s", "Rating search window": "+/-200 rating" },
              { "Queue wait": "60-120s", "Rating search window": "+/-400 rating" },
              { "Queue wait": "120s+", "Rating search window": "+/-1000 rating, cross-region allowed (prioritize launching the game over strict parity)" },
            ]} />
            <p><strong>Glicko-2 starting values:</strong> rating 1500, deviation 350, volatility 0.06.</p>
          </section>
          <section>
            <h3>State Compression and Interest Management</h3>
            <p>Delta encoding and entity prioritization cut bandwidth by an order of magnitude.</p>
            <p><strong>Delta compression</strong> sends only fields changed since the last tick the client acknowledged. A stationary player adds 0 bytes of coordinate data. The typical result is about 200 bytes per datagram versus about 2 KB for a full 20-entity snapshot (10x). If a client stops acknowledging, the server falls back to a full snapshot, also sent every second as a safety net.</p>
            <p><strong>Grid interest management</strong> matters most on 100-player maps. The world is split into cells sized to the view distance. A player receives its own cell plus the 8 neighbors, about 10 to 15 relevant entities, instead of all 99 others.</p>
            <ContentTable headers={["Entity priority", "Update rate"]} rows={[
              { "Entity priority": "Combat vicinity", "Update rate": "Every tick (30 updates/sec)" },
              { "Entity priority": "Distant visible entities", "Update rate": "10 updates/sec" },
              { "Entity priority": "Obscured or off-screen entities", "Update rate": "2 updates/sec, or suppressed entirely when occluded" },
            ]} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka isolates post-match accounting, XP and anti-cheat audits from the real-time physics loop. At about 417 matches per second the volume is small, so the value is durability and decoupling, not throughput.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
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
            <p>Standard REST endpoints handle pre-game flows such as queuing, lobby formation and profile retrieval. Once matched, the client receives connection credentials and plays over UDP, while chat and inventory stay on the TCP or WebSocket platform services.</p>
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
GET /api/leaderboard?season=s12&page=1  # rank is read from the Redis sorted set, see the Leaderboard System`} />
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
            <p>Relational storage holds durable player accounts, Glicko-2 ratings and match outcomes with ACID guarantees. At about 8.3K result rows per second, one write cluster with partitions by month is enough, and the Kafka consumers batch their inserts.</p>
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
            <p>Redis holds matchmaking queues, session routing, ranked checkpoints and season leaderboards, while S3 archives compressed replays. The season leaderboard stores a composite score and is written with ZADD from the Leaderboard Service, not with a plain ZINCRBY. The composite is points x 10^10 plus an inverted timestamp (MAX_TS minus the timestamp), so the earlier achiever wins a tie and a replayed Kafka message is idempotent. The example below uses MAX_TS = 9999999999 and a result at timestamp 500.</p>
            <CodeBlock language="redis" code={`# Matchmaking queue ordered by MMR rating
ZADD mm:queue:{region} 1540.50 player_uuid_101

# Active session routing metadata
HSET game:session:{game_id} server "gs-42" region "us-east" port 27015

# Ranked checkpoint written every 30 seconds
SET game:checkpoint:{game_id} <state blob> EX 3600

# Seasonal leaderboard: composite = 18500 points x 10^10 + (9999999999 - 500)
ZADD leaderboard:season:s12 185009999999499 player_uuid_101`} />
            <CodeBlock language="yaml" code={`# S3 Replay Archive
path: s3://replays/{match_id}.bin
format: Compressed Protobuf tick log (gzip)
storage_footprint: ~5 MB per 20-minute match, about 180 TB/day at 417 matches/sec
retention: 7 days by default`} />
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
            <p>Recovery depends on the stakes and the length of the match.</p>
            <h4>Short casual matches (&lt; 10 min)</h4>
            <p>The match is declared void and discarded without impacting player ratings.</p>
            <h4>Ranked competitive matches</h4>
            <FlowList items={[
              { title: "Checkpoint the session.", children: "Game server writes a state checkpoint (a few KB to tens of KB) to Redis every 30 seconds." },
              { title: "Replace the failed server.", children: "Upon container failure, Agones allocates a replacement from the warm pool and loads the latest checkpoint." },
              { title: "Reconnect the players.", children: "The session route in Redis is updated, clients reconnect with the same token and resume play from the 30-second boundary. Up to 30 seconds of play is lost." },
            ]} />
            <h4>Tournament esports matches</h4>
            <p>A warm shadow server ingests mirrored input packets in parallel. Upon primary failure, the gateway promotes the shadow instance with under 1 second of interruption.</p>
          </section>
          <section>
            <h3>Server-Authoritative Anti-Cheat Architecture</h3>
            <p>Treating clients as untrusted displays removes most traditional exploits.</p>
            <p>Server-authoritative physics completely eliminates speed hacking, coordinate teleportation, invincibility, item duplication, and shooting through solid geometry.</p>
            <h4>Mitigating client-side perception hacks</h4>
            <ul>
              <li><strong>Wallhacks:</strong> Occlusion culling means the server only sends coordinates of entities the player could see.</li>
              <li><strong>Aimbots:</strong> Statistical analysis flags inhuman angular velocity and instant snapping, and flagged accounts go to ban review.</li>
            </ul>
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
            <p>The choice between UDP and TCP depends on whether immediacy or guaranteed in-order delivery matters more for a given message.</p>
            <ContentTable headers={["Protocol", "Characteristics"]} rows={[
              { Protocol: "TCP", Characteristics: "Guarantees delivery and strict packet ordering. The drawback is head-of-line blocking: it stalls all incoming traffic if a single packet drops." },
              { Protocol: "UDP", Characteristics: "Provides minimal connectionless packet delivery without retransmission delays. Receiving tick 101 immediately is far more valuable than waiting for a delayed tick 99 retransmission. Interpolation bridges single-packet drop gaps." },
            ]} />
            <h4>Protocol allocation</h4>
            <ul>
              <li><strong>TCP or WebSocket:</strong> party chat, marketplace transactions, inventory and lobby actions.</li>
              <li><strong>UDP:</strong> player inputs, world snapshots and acks.</li>
              <li><strong>Small reliability layer on UDP:</strong> sequence numbers, acks and resend for in-match events such as kills and scores.</li>
            </ul>
          </section>
          <section>
            <h3>Game Server Orchestration with Agones</h3>
            <p>Agones extends Kubernetes with custom resources built for stateful, long-lived game server containers. A single Kubernetes cluster stays under about 5,000 nodes, so the 50K-node fleet spans at least 10 clusters, in practice several per region.</p>
            <FlowList items={[
              { title: "Maintain a warm pool.", children: "A Fleet and its autoscaler keep a warm buffer of \"Ready\" game server pods in each regional cluster." },
              { title: "Request an allocation.", children: "Matchmaker calls the Agones allocation API (GameServerAllocation) for a server in the target region." },
              { title: "Allocate the server.", children: "Agones transitions pod status from Ready to Allocated, returning public IP and UDP port." },
              { title: "Connect the players.", children: "Matchmaker gives each player a connection token, and the players connect directly over UDP." },
              { title: "Shut down after the match.", children: "The server tells Agones to move to Shutdown, and the pod is torn down and replaced." },
            ]} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the authoritative 30 ticks/sec game loop, the UDP rationale and client prediction.</p>
                <ul className="minute-cut-list">
                  <li>30 ticks/sec authoritative server: establish the 33ms fixed tick budget (8 min)</li>
                  <li>UDP for real-time game state alongside TCP for inventory and chat (9 min)</li>
                  <li>Client-side prediction with server reconciliation to eliminate perceived input lag (8 min)</li>
                </ul>
              </li>
              <li>Lead with server-authoritative design, where the server owns physics, health calculations, and inventory while clients transmit inputs rather than authoritative positions.</li>
              <li>Employ UDP for position ticks where the latest state supersedes older packets, while relying on TCP or WebSocket for chat and inventory, and on an acked reliability layer for kills and scores.</li>
              <li>Walk through the fixed 33ms tick loop budget: receive, validate, simulate, snapshot, broadcast, and record.</li>
              <li>Detail delta-encoded personalized snapshots, where each client receives only what changed within its viewport rather than the whole world, and show the 600 GB/sec vs 60 GB/sec math.</li>
              <li>Explain entity interpolation: client engines render smooth opponent motion by interpolating between known server states about 66ms (two ticks) behind real time.</li>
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
          <p>Multiplayer backends balance server-authoritative accuracy against client responsiveness and network bandwidth.</p>
          <section>
            <h3>The Game Loop: One Tick End-to-End (33ms Budget)</h3>
            <p>Every tick must finish inside the 33ms budget, or the session stutters.</p>
            <p>A server tick rate of 30 ticks/sec yields 33ms per tick. Tick 1042 follows this processing schedule:</p>
            <ContentTable headers={["Time", "Stage", "Work"]} rows={[
              { Time: "T=0ms", Stage: "RECEIVE", Work: "Ingest pending UDP input packets (~20 player inputs for a 20-player session)." },
              { Time: "T=2ms", Stage: "VALIDATE", Work: "Inspect each input for speed hack violations, cooldowns, and bounding boxes." },
              { Time: "T=8ms", Stage: "SIMULATE", Work: "Run physics integration, projectile raycasts, and collision checks." },
              { Time: "T=15ms", Stage: "SNAPSHOT", Work: "Assemble authoritative world delta for tick 1042." },
              { Time: "T=18ms", Stage: "BROADCAST", Work: "Dispatch delta-compressed UDP packets tailored per player interest area." },
              { Time: "T=22ms", Stage: "RECORD", Work: "Append tick delta to in-memory replay ring buffer." },
              { Time: "T=23ms", Stage: "IDLE", Work: "10ms safety headroom reserved for physics collision spikes." },
            ]} />
            <p><strong>Total execution:</strong> ~23ms used of the 33ms budget, preserving a 10ms buffer for peak combat. Alert at tick p99 above 28ms.</p>
          </section>
          <section>
            <h3>Entity Interpolation: Making Other Players Move Smoothly</h3>
            <p>Interpolating between past server states gives smooth opponent motion without a higher tick rate.</p>
            <p><strong>Without interpolation:</strong> opponent characters appear to teleport every 33ms. <strong>With interpolation:</strong> the client renders opponent positions smoothly between two acknowledged states.</p>
            <p>The client renders between known server snapshots about 66ms, or two ticks, behind real time:</p>
            <ContentTable headers={["Time", "Rendered position", "Interpolation state"]} rows={[
              { Time: "T=0ms", "Rendered position": "(100, 50)", "Interpolation state": "Tick 100" },
              { Time: "T=11ms", "Rendered position": "(101.7, 50)", "Interpolation state": "One-third interpolation" },
              { Time: "T=22ms", "Rendered position": "(103.3, 50)", "Interpolation state": "Two-thirds interpolation" },
              { Time: "T=33ms", "Rendered position": "(105, 50)", "Interpolation state": "Tick 101" },
            ]} />
            <p><strong>Trade-off:</strong> remote opponents render slightly in the past, necessitating lag compensation for hit detection. Competitive esports titles raise the tick rate to 64 or 128 ticks/sec to shrink this window.</p>
          </section>
        </div>
      ),
    },
  ],
};

