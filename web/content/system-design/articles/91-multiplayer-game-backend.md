Twenty players must believe they share one world, although each sees it late and by a different amount. The interesting work is hiding that delay without letting anyone cheat, then doing it for half a million matches at once.

> **The answer in 30 seconds.** Give each match to one dedicated server that alone decides what happens, ticking 30 times a second. Clients send inputs over UDP, predict their own movement and correct themselves from server snapshots. Matchmaking, profiles and chat are ordinary services off the game loop.

## Functional requirements

1. Queue solo or as a party, and be matched by region, mode and skill.
2. Play a real-time match with movement and combat decided by the server.
3. Reconnect to a match after a dropped connection.
4. Save results, progress and season rankings.
5. Record matches for replay.

**Out of scope:** voice chat, payments, client anti-cheat software and the rendering engine.

**Ask before designing:** is this a shooter where hit detection is competitive, how many players share a match, and what must survive a server crash? A turn-based game needs none of the netcode below.

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Tick time | 99th percentile under 33 ms | One match per simulation thread, no blocking calls |
| Network round trip | 99th percentile under 100 ms | Game servers in many regions |
| Matchmaking | 95% matched within 30 s | A rating window that widens |
| Fairness | Clients cannot set their position or damage | An authoritative server |
| Reliability | Under 0.1% of matches lost to crashes | Recovery matched to match importance |

## Capacity estimates

Take 10 million concurrent players, 20 per match, 30 ticks a second and 20-minute matches.

| Estimate | Working | So what |
|---|---|---|
| Matches | 10M ÷ 20 = 500,000 | At 10 per node, 50,000 nodes |
| State updates | 10M × 30 = 300M per second | Bytes per update decide the bill |
| Full snapshots | 300M × 2 KB = 600 GB/s | Too expensive, and too big for one packet |
| Delta snapshots | 300M × 200 bytes = 60 GB/s | Ten times less, about 6 KB/s per player |
| Match churn | 500,000 ÷ 1,200 s = about 417 starts and ends a second | Keep servers warm |

The sentence to say: **the matches are independent, so scaling the game is adding nodes. The effort goes into latency and bytes.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| World state | Positions, health, recent history | Game server memory, the truth during a match |
| Queue ticket | Player or party, rating, wait start | Region and mode, in Redis |
| Session route | Server address, epoch, state | Match id, in Redis |
| Checkpoint | Compact world state of a ranked match | Match id |
| Player | Rating, progress, inventory | Player id, in PostgreSQL |
| Match result | Score and stats | Match id and player id |

The keys that carry the correctness:

```
Redis
  mm:{region:mode}:rating    sorted set, ticket -> rating
  mm:{region:mode}:since     sorted set, ticket -> enqueue time
  ticket:{region:mode}:{id}  members, size, rating; expires without heartbeat
  match:{id}                 address, epoch, state
  ckpt:{id}                  epoch, tick, state blob

PostgreSQL
  players       (player_id, rating, rating_dev, volatility)
  match_results (match_id, player_id, epoch, score, rating_change)
                PRIMARY KEY (match_id, player_id)
  season_scores (season, player_id, points, version, reached_at)
```

The `{region:mode}` tag puts one queue's keys in the same Redis Cluster slot, so one script can claim players across all of them.

## API design

```
POST /v1/matchmaking/tickets   {mode, region, party_id}  -> ticket_id
DELETE /v1/matchmaking/tickets/{id}
WS   match_found               {match_id, udp_address, token}
GET  /v1/matches/{id}/session  -> {udp_address, token, epoch}  (reconnect)

UDP client -> server   {seq, inputs, ack_tick}
UDP server -> client   {tick, last_seq_processed, changes, events}
```

The token is signed, short-lived and valid for one player in one match, and the game server checks it before doing any work for that address. Inputs are intentions such as "move forward" or "fire", never "I am here" or "I hit him". The server ignores old or duplicate sequence numbers, and each packet repeats the last few inputs so one lost packet costs nothing.

## High-level design

### Who decides what happened?

| | Dedicated server | A player hosts | Lockstep peers |
|---|---|---|---|
| Cheating | Hard to fake outcomes | The host can cheat | Every peer sees all state |
| Latency | Same rules for all | Host has an advantage | Everyone waits for the slowest |
| Cost | You pay for compute | Nearly free | Nearly free |
| Choose it for | Competitive action games | Casual co-op | Strategy games with many units |

**My advice:** a dedicated authoritative server. It is the only option that is both fair and tolerant of one bad connection. Host it yourself only for casual modes where a cheating host hurts nobody.

### Draw this

```board
group blue Matchmaking: lobby mm queue
group green Game path: client server

client [0,1] white: Game client | predicts own movement | interpolates others
lobby [1,0] white: Gateway and lobby | parties, tickets
mm [2,0] blue: Matchmaker | widens rating window | claims a group at once
queue [3,0] yellow: Redis queues | per region and mode
server [1,1] green: Game server | owns one match | 30 ticks a second
fleet [2,1] blue: Fleet allocator | warm servers per region
replay [0,2] yellow: Object storage | replays
ckpt [1,2] yellow: Redis checkpoints | ranked, every 30 s
bus [2,2] purple: Result stream | Kafka
db [3,2] yellow: PostgreSQL | profiles, history

client -> lobby
lobby -> mm
mm -> queue
mm -> fleet
fleet -> server
client -> server: UDP
server -> ckpt
server ..> replay
server ..> bus
bus -> db
```

Build it in this order:

1. **One server, one match:** inputs in, snapshots out.
2. **Feel:** prediction, reconciliation, interpolation.
3. **Getting in:** lobby, matchmaker and a pool of servers.
4. **Bytes:** deltas and interest filtering.
5. **Afterwards:** results, rankings, replays and recovery.

### One match, end to end

1. A party leader queues. One ticket goes into the region and mode queue.
2. The matchmaker finds 20 compatible players and claims their tickets in one step.
3. It asks the fleet allocator for a ready server in the region with the best ping.
4. It writes the session route with epoch 1 and sends each player the address and a token.
5. Clients connect over UDP. The server starts ticking when enough have joined.
6. Each tick the server applies inputs, simulates, and sends every player their own delta.
7. A ranked match writes a checkpoint every 30 seconds.
8. At the end the server publishes the result, waits for the broker to acknowledge it, uploads the replay and shuts down. A fresh server joins the pool.

## Deep dives

### Why does the game not feel laggy?

**The obvious approach** is to send the input, wait for the server, then draw the result. With a 60 ms round trip every keypress feels stuck, and with 150 ms the game is unplayable.

**Instead**, the client guesses and then corrects:

```diagram
Client                                        Server
 applies inputs 41, 42, 43 at once
   |------------- input 41 ------------------>|  simulates 41
   |<------- state, "processed up to 41" -----|
 resets to that state, replays 42 and 43
```

Your own character moves at once (**prediction**). Each input is kept in a buffer. When a snapshot arrives, the client jumps to the server's state and replays the inputs the server has not seen yet (**reconciliation**):

```
on snapshot(state, last_seq):
    drop buffered inputs with seq <= last_seq
    me = state
    for input in buffer: me = simulate(me, input)
    draw: ease from the old position to me, or snap if far off
```

If the guess was right, nothing visible changes. This needs client and server to run the same movement code. When they differ, or the server keeps rejecting inputs, the player sees rubber-banding.

Other players cannot be predicted well, so draw them about two ticks (66 ms) in the past. There are then two real positions to glide between (**interpolation**), and one lost packet goes unnoticed.

Use UDP, because a lost position is replaced by the next one. TCP holds newer data back while it resends old data, so a single lost packet freezes movement for at least a round trip.

> See [Networking](/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns).

### I shot him on my screen. Did it count?

**The obvious approach** tests the shot against where the target is when the packet arrives. The shooter aimed at where the target **was**, so anyone with latency has to lead their shots by guesswork.

**Instead**, the server keeps about 200 ms of position history, about 6 ticks, in a ring buffer. It rewinds hitboxes to what the shooter saw, tests the shot, and applies damage now. This is **lag compensation**.

The rewind is roughly the round trip plus the interpolation delay. For a 60 ms round trip that is 126 ms, about 4 ticks.

```
rewind = min(shooter_rtt + interp_delay, 200 ms)
targets = history.at(now - rewind)     -- interpolate between ticks
if ray_hits(shot, targets) and shooter_alive and weapon_ready:
    apply damage in the current tick
```

**The trap:** the victim can be hit just after reaching cover. That is the price of favouring the shooter. Cap the rewind, so a player with terrible latency cannot shoot far into the past. Measure the round trip on the server, and do not trust a timestamp the client chose, or a cheat can pick its own rewind.

The same authority handles other cheats. Movement faster than the rules allow, firing during a reload and walking through walls are impossible because the server simulates them itself. Aimbots send perfectly legal inputs, so you catch them by statistics afterwards.

### How do you fit a tick into 33 ms and 200 bytes?

**The obvious approach** sends the whole world to everyone each tick. Twenty entities at about 100 bytes is 2 KB, more than one safe UDP packet of about 1,200 bytes, and 600 GB/s across the fleet.

**Instead**, send less:

- **Deltas:** send only what changed since the last tick the client **acknowledged**, not the last one sent. A lost packet then needs no special repair. Keep recent snapshots per client, and send a full keyframe when the client falls too far behind.
- **Interest management:** split the map into cells and send a player their own cell and its neighbours. Update distant things 10 times a second instead of 30. On a 100-player map this is essential, since a full snapshot is about 10 KB.
- **Visibility:** do not send what a player cannot see. It saves bytes and gives wallhacks less to reveal, though it cannot stop them all.

Then the tick itself:

| Point in the tick | Work |
|---|---|
| 0 ms | Read queued inputs |
| 2 ms | Validate sequence, cooldowns and speed |
| 8 ms | Simulate physics and shots |
| 15 ms | Capture world state |
| 18 ms | Build and send each player's delta |
| 22 ms | Append to the replay buffer |

That leaves about 10 ms for a busy fight. Nothing on this thread may block, so checkpoints, logs and uploads are handed to other threads. When a tick runs over, players stutter. Alert at 28 ms, stop placing matches on that node, and reduce update rates for distant objects.

### How does matchmaking avoid putting one player in two games?

**The obvious approach** lets workers read the queue, pick 20 players and then delete them. Two workers pick overlapping groups, and one player gets two match invitations.

**Instead**, each worker starts with the longest waiter and searches a narrow rating window (say plus or minus 100), widening it to 200 after 30 seconds and 400 after 60. Then it claims the whole group in **one atomic script**:

```
for id in ticket_ids:
    if not ZSCORE rating_set id then return FAIL
for id in ticket_ids:
    ZREM rating_set id
    ZREM since_set  id
return OK
```

It checks every ticket before removing any, because a Redis script does not roll back earlier writes. A party is one ticket, so it is never split. A ticket whose heartbeat has expired is removed when found. If server allocation then fails, put the tickets back with their original wait time.

About 8,300 players a second join (10 million over 20 minutes). Spread over region and mode queues, one Redis shard each is comfortable. Splitting further by rating band makes widening cross shards, so do it only when forced, and move long waiters into a shared queue.

> See [Redis patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

### What if the game server dies?

**The obvious approach** restarts the server and hopes. The world lived in its memory, so there is nothing to restart from. Writing every tick to a database would be 15 million writes a second.

**Instead**, buy as much recovery as the match deserves:

| Match type | Recovery | Lost |
|---|---|---|
| Casual | Cancel it, no rating change | The match |
| Ranked | New server loads the last checkpoint | Up to 30 s of play |
| Tournament | A standby with live state takes over | Very little, at double the cost |

Even if every match were ranked, a checkpoint each 30 seconds is about 17,000 writes a second.

The danger is a server that only looked dead. It paused, got replaced, and wakes up still sending packets. So every replacement bumps the session **epoch**, and each write is checked against it:

```
on checkpoint(match, epoch, state):
    if epoch != HGET match:{match} epoch then reject
    HSET ckpt:{match} epoch epoch tick tick state state
```

Run that as one script, with both keys tagged by match id. Clients ignore packets from an older epoch, and the result consumer rejects older results. Clients learn the new address from the session endpoint.

> This is [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing).

### What breaks, and what happens next?

| Failure | What the player sees | How you recover |
|---|---|---|
| Packet loss | Brief correction or a skipped pose | Repeated inputs, interpolation, deltas from the last ack |
| Game node dies | Freeze, then reconnect or void | Heartbeat stops, epoch bumps, restore by match type |
| Queue shard lost | Waiting restarts | Clients notice and queue again |
| Allocator has no warm server | Longer wait | Keep tickets, widen nothing, grow the pool |
| Result stream down | Rank updates late | Server spools the result and retries before exiting |
| Attack on game addresses | Mass disconnects | Scrub at the edge, rate limit by source, move matches |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Server authority | Fair outcomes | Compute cost and visible corrections |
| Client prediction | Instant response | Rubber-banding when the guess is wrong |
| Lag compensation | Shots land where you aimed | Victims hit behind cover |
| 30 ticks over 60 | Half the CPU and bandwidth | A longer delay and less precision |
| Delta snapshots | Ten times less egress | Per-client state on the server |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Send positions over WebSocket" | UDP for state, reliable delivery only where needed |
| "The client reports the hit" | The client sends input, the server decides |
| "Save the world to a database each tick" | Memory is the truth, checkpoint occasionally |
| "Autoscale when players arrive" | Keep warm servers, and never move a live match casually |
| "A server authority stops cheating" | It stops impossible actions, not good aimbots |

**How deep to go:** with one to two years of experience, an authoritative server, UDP, matchmaking and persistence are a solid answer. Seniors should explain prediction, lag compensation and the bandwidth numbers.

## 60-second recall

- **Match:** one server, one owner, 30 ticks.
- **Client:** send inputs, predict, reconcile, interpolate.
- **Shots:** rewind history, apply damage now.
- **Bytes:** delta from the acked tick, plus interest cells.
- **Queue:** claim the whole group in one script.
- **Crash:** recovery by match type, epoch fences the old server.
- **Line to remember:** clients ask, the server decides.

:::depth Senior | Events that must arrive over UDP | Positions may be lost, a kill may not.
Give important events (a death, a door opening, a score) their own sequence numbers. Resend them in each packet until the client acknowledges, and have the client apply each number once, in order.

```
server: outbox = [ev 7, ev 8]     -> packet carries 7 and 8
client: acks 7                    -> drop 7, keep sending 8
client: sees 7 again              -> ignore, already applied
```

This rebuilds only the reliability you need, without letting a lost event stall the movement updates behind it. Keep packets under about 1,200 bytes so they are not fragmented. Cap the unacknowledged list, and disconnect a client that falls too far behind rather than growing it forever.

Purchases, chat and inventory changes do not belong on this path. Send them over TCP or WebSocket to platform services with normal durable writes.

For example, at 30 ticks a second and a 100 ms round trip, an unacknowledged event goes out about 3 times before the first acknowledgement arrives. That costs a few dozen bytes and needs no retransmission timer. Order matters only within this channel, so movement never waits for it.
:::

:::depth Senior | Saving results exactly once in effect | The server will report twice sooner or later.
At match end the server publishes the result and retries until the broker acknowledges. Consumers insert each row under `(match_id, player_id)`, so a repeat changes nothing. Each result carries the server epoch, and consumers reject one older than the current route.

In the same transaction as that insert, update rating, rewards and the player's `season_scores` row, bumping its `version`.

The season board in Redis is a copy. Do not add points to it on each delivery, which double counts. Set the player's total, and only if the version you hold is newer than the one stored. Two consumers finishing different matches out of order then still converge. A lost board is rebuilt from `season_scores`.

More on [idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects) and [leaderboards](/system-design/problems/95-leaderboard-system).

What if the server dies before publishing? Then there is no result. For a casual match that is a void. For a ranked match the replacement restores the checkpoint, finishes the match and reports under the newer epoch. Keep the result on local disk until the acknowledgement arrives, so a broker outage does not hold 500,000 matches open in memory. Alert on matches that ended with no result row after a few minutes.
:::

:::depth Staff | Running 50,000 game nodes | Matches are stateful, so deploys and scaling must drain.
Keep a warm pool per region sized for the arrival rate. About 417 matches start each second worldwide, so a region taking a fifth of them needs about 80 ready servers for every second it takes to replace one. Allocation then takes a second or two instead of a cold start.

One orchestration cluster tops out around a few thousand nodes, so split each region into several and let the allocator pick one.

Never kill a node with live matches. Mark it unavailable for new ones and let it finish. A deploy therefore takes at least a match length, and clients must be matched only to servers that speak their version. Drain before scale-down too, so pack matches onto fewer nodes when load falls.

Pick the warm pool from the arrival rate times the startup time, then add headroom for an evening peak. A node that is Ready but idle costs money, and an empty pool costs queue time, so scale the pool by hour of day per region.
:::

:::depth Staff | A standby that can really take over in a second | Mirroring inputs alone is not enough.
A shadow server given the same inputs only matches if the simulation is deterministic. Floating point order, random numbers, thread timing and a single dropped input all break that. Either make the simulation deterministic and compare state hashes every few ticks, or stream state from the primary and accept the extra traffic.

Then budget the whole switch. Detect the failure from missed heartbeats in a few hundred milliseconds, move the route under a new epoch, and have clients already know the standby address so they do not wait for a lookup. If any step waits on a slow health check, the one-second promise is gone.

A false detection costs you too: the healthy primary is now fenced. Reserve this for matches where the money justifies it.

Also replay more than inputs. The standby needs the lag compensation history, cooldowns and each client's last processed sequence, or the first tick after takeover rejects valid inputs and rewinds shots against nothing.
:::
