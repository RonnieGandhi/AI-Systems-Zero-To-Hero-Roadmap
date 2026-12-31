A green dot looks like the smallest feature in a chat app. At 200 million connected users it is a huge write path, and the hardest users are the ones who leave without saying goodbye.

> **The answer in 30 seconds.** Each device keeps one WebSocket open and sends a heartbeat every 30 seconds, which renews a 60 second lease in Redis. The account's status is computed from all its leases in one atomic step. Only real changes are published, and only to people who are looking. Everyone else reads the status when they open a screen.

## Functional requirements

1. Show online, away or offline across all of a user's devices.
2. Show a last seen time.
3. Show typing in an open chat.
4. Hide all of this from blocked or restricted contacts.

**Out of scope:** delivering messages. That is the [chat system](/system-design/problems/07-real-time-chat), and presence must be able to fail without taking chat down.

**Ask before designing:** how many users are connected at once, how quickly must a silent disconnect show up, and who is allowed to see a status?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Scale | 200 million concurrent users, 500 friends each | State in memory, selective pushes |
| Delivery | A detected change reaches watchers within 5 s | Push, not polling |
| Detection | A silently dead device noticed within 60 s | Leases that expire |
| Lookup | 50 users answered under 50 ms at p99 | One batched cache read |
| Availability | 99.99% | Replicated, sharded state |
| Failure mode | Never show a false offline | An "unknown" state |

## Capacity estimates

Assume 200 million connected devices, 100,000 sockets per gateway and 100,000 script calls a second per Redis primary. Take 2 million status changes a second as a deliberately high planning figure, with 15 people watching each user.

| Estimate | Working | So what |
|---|---|---|
| Heartbeats | 200M ÷ 30 s = 6.7M a second | No database should see these |
| Gateways | 200M ÷ 100,000 = 2,000 | Losing one drops 100,000 sockets |
| Redis primaries | 6.7M ÷ 100,000 = about 70 | Shard by user, and add headroom |
| Push to friends | 2M × 500 = 1B a second | Not affordable |
| Push to watchers | 2M × 15 = 30M a second | 33 times less |

**The 33 times saving comes from product behaviour, not from hardware.** Question the 2 million too. If each user truly changes state 10 times an hour, that is about 560,000 a second, and a heartbeat that only renews a lease is not a change.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Device lease | Activity, gateway, connection ID, expiry time | A field in `presence:{uid}` |
| Account status | Online, away or offline, and a revision | Same hash |
| Watcher set | Who has this user on screen | `watchers:{uid}` |
| Gateway lease | Which devices a gateway holds | Gateway ID |
| Privacy rules | Blocks and visibility settings | `user_id`, database with a cache |
| Last seen | When the account went offline | `user_id`, in Cassandra |

One hash per account holds the leases and the combined status, so one script can read and change both.

```
Redis (rebuilt by heartbeats and watch calls)
  presence:{uid}     hash
     d:phone         active | gw-17 | conn-9 | expiresAt
     d:laptop        idle   | gw-42 | conn-3 | expiresAt
     status          online
     rev             1767139200123
  watchers:{uid}     sorted set: member viewer:device, score = expiry
  gw:{gatewayId}     lease, 10 s, renewed every 3 s
  gwdev:{gatewayId}  set of uid:device, changed on connect and disconnect

Cassandra (durable)
  last_seen (user_id PRIMARY KEY, last_active timestamp)
```

Only last seen and the privacy rules are durable truth. A lost Redis shard is refilled by the next heartbeats and watch calls.

## API design

```
WS -> heartbeat {device_id, connection_id, activity: active|idle}
WS -> watch     {user_ids}     reply: current statuses
WS <- presence  {user_id, status, revision}
WS -> typing    {chat_id}      forwarded, never stored
POST /v1/presence/batch {user_ids}
     -> [{user_id, status, last_seen, revision}]
        status is online | away | offline | unknown
```

The server takes the viewer's identity from the authenticated socket, never from the payload. A client keeps the highest revision it has applied and drops anything older, so a late push cannot turn a green dot grey.

## High-level design

### Who needs to hear about a change?

This choice decides your whole load.

| | Push to every friend | Push to watchers | Clients poll |
|---|---|---|---|
| A status change costs | One message per friend | One per person looking | Nothing |
| Freshness | Seconds | Seconds | Up to the poll interval |
| Weak spot | Large friend lists | Tracking who is looking | Most polls find no change |
| Choose it for | Small closed teams | Consumer and work chat | Profile pages, huge audiences |

**My advice:** push to watchers. The client says which users are on screen, you push changes for those only, and anything off screen is fetched when it appears. Polling is the honest fallback for a celebrity's followers.

> The transport trade-off is in [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### Draw this

```board
group green Detect: device gateway script sweep
group blue Deliver: viewer pubsub fanout watchers

device [0,0] white: Devices | heartbeat every 30 s
gateway [1,0] white: WebSocket gateways | hold sockets | time out quiet ones
script [2,0] green: Redis presence script | 60 s lease per device | account status + revision
sweep [3,0] red: Gateway sweep | covers dead gateways
viewer [0,1] white: Watching screens | drop older revisions
pubsub [1,1] purple: Redis Pub/Sub | a channel per gateway
fanout [2,1] blue: Fan-out worker | waits 2 s, checks privacy | finds watchers' gateways
watchers [3,1] yellow: Watcher sets | who has this user | on screen
seen [2,2] yellow: Cassandra | last seen | written on offline only

device -> gateway: beat
gateway -> script: renew
sweep !> script
script -> fanout: change
fanout -> watchers: who
fanout -> pubsub: push
pubsub -> gateway: deliver
gateway -> viewer: status
fanout ..> seen: offline
```

Earn each box:

1. **One server:** a socket per device and a list of who is connected.
2. **Devices vanish silently:** a lease that ends unless renewed.
3. **Many gateways:** shared leases in Redis, and Pub/Sub to reach the right gateway.
4. **Too many pushes:** watcher lists, then coalescing.
5. **History:** write last seen only when an account goes offline.

### One status change, end to end

1. Asha opens her chat list. Her app sends `watch` for the 15 people on screen.
2. The server adds her to each watcher set, then returns their current statuses.
3. Ben opens the app on his phone. The gateway runs the presence script, which adds a lease and moves Ben from offline to online with a new revision.
4. Because the status changed, the gateway hands the event to the fan-out worker that owns Ben's user ID.
5. The worker waits 2 seconds, reads Ben's current status, and reads his watchers.
6. It drops anyone Ben has hidden himself from, finds each viewer's gateway and publishes once per gateway.
7. Asha's gateway writes the frame to her socket, and her app applies it because the revision is newer.
8. Ben's phone enters a tunnel. No heartbeat arrives, the lease lapses, and the same path announces offline and records last seen.

## Deep dives

### How do you absorb 6.7 million heartbeats a second?

**The obvious approach** updates a `last_active` column on every heartbeat. **It breaks** on arithmetic. A well-tuned relational primary handles tens of thousands of writes a second, so you would need hundreds of primaries to store values that are worthless a minute later.

**Instead**, the gateway that holds the socket turns each beat into one script call on one Redis key:

```
-- KEYS[1] = presence:{uid}      now = server time from Redis
if op == beat:   set d:{device} = activity, gateway, conn, now + 60 s
if op == close:  delete d:{device} only if its conn == this conn
delete every d:* field with expiresAt <= now
new = online if any field is active
      else away if any field is left
      else offline
if new != status:
    rev = max(now_ms, rev + 1)
    status = new
    changed = true
return changed, status, rev
```

The script does three jobs at once: renew the lease, recompute the status, and say whether anything changed. Most beats return `changed = false` and stop there. Server time decides every expiry, so a phone with a wrong clock does no harm.

Keep the gateway, connection ID and activity inside that one field. A second key for routing doubles the write rate to 13.4 million for nothing.

**What fails next:** a gateway dies and 100,000 phones reconnect at once. Each app waits a random delay with growing backoff before retrying, and the gateways cap how many handshakes they accept a second. A reconnect is just another beat with a new `connection_id`, so it needs no special path.

> Key design and hot keys: [Redis Patterns](/system-design/core-concepts/13-redis-patterns-for-interview-systems).

### How do you know someone left?

A logout sends a message. A flat battery, a tunnel or a killed app sends nothing. So never wait to be told. Every device holds a lease that it must keep renewing.

Be honest about the delay:

```diagram
time       0s           30s          40s                         90s
           |------------|------------|----------------------------|
phone      beat         beat         dies                         (silent)
lease      until 60s    until 90s    still valid                  expires
others see online       online       online, 50 s more            offline
```

A silently dead device is noticed 30 to 60 seconds after it dies, plus processing. The 5 second delivery target covers only the trip from detection to the watcher's screen. These are two separate budgets. If the product needs faster detection, shorten the interval and the lease, and pay in writes and battery.

**Who notices the expiry?** A Redis key or field that lapses runs none of your code. So the gateway holding the socket keeps its own timer. When a socket has been quiet for 60 seconds, the gateway runs the script with `op = close`. That covers the usual dead phone at no extra cost per heartbeat.

A dead gateway takes its timers with it. That is what the gateway lease is for. When `gw:{id}` lapses, a sweeper walks `gwdev:{id}`, waits a minute for clients to reconnect elsewhere, and recomputes every account still pointing at the dead gateway.

As a last guard, readers apply the same expiry rule. A batch lookup ignores any lease past its `expiresAt`, so a missed timer can delay a push but never makes a lookup say online forever.

**The trap:** a phone moves from Wi-Fi to mobile data and opens a new connection. Later the old socket finally closes and removes the lease. The user now looks offline while typing. That is why `close` deletes only when the stored `connection_id` matches the connection that closed.

> Leases and their failure cases: [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing).

### How do three devices become one status?

Status belongs to the account, not to a device.

| Live leases | Account shows |
|---|---|
| At least one active | online |
| Some, all idle | away |
| None | offline |

**The obvious approach** reads the device list, decides, then writes the answer. **It breaks** when a laptop closes and a phone connects at the same moment:

| Time | Laptop's handler | Phone's handler |
|---|---|---|
| 1 | Reads: only the laptop | |
| 2 | | Adds the phone, writes online |
| 3 | Removes the laptop, writes offline | |

The user is on their phone and shows offline, and stays that way until the next change. Running the whole read and write as one script removes the gap, because Redis runs nothing else in the middle. Keeping everything under `presence:{uid}` means the script touches one key on one shard.

The revision moves **only when the account status changes**. Closing a laptop while the phone stays active publishes nothing. Skipped revision numbers are harmless, because each push carries the full state and not a delta.

**Away is the client's call.** The server cannot see whether anyone is looking at the screen. The app reports `idle` after a few minutes without input, and sends a beat immediately on each switch instead of waiting for the timer.

> The same pattern of one owner for hot state: [Hot State with an Authority](/system-design/playbooks/hot-state-with-an-authority).

### How does a change reach the right screens?

**The obvious approach** looks up all 500 friends and pushes to each. That is the billion a second you ruled out, mostly to people whose app is showing something else.

**Instead:**

1. When a chat list appears, the client sends `watch`. The server adds the viewer to each user's watcher set, then reads current statuses. Subscribe first and read second, so no change slips between.
2. Watcher entries carry an expiry as their score. The client refreshes them while the screen stays open, and the worker trims old ones with `ZREMRANGEBYSCORE`. Closed screens drop out without an unsubscribe.
3. On a change, the worker filters watchers by block and privacy rules, looks up their gateways and publishes one message per gateway listing its local recipients.

Do not use classic Pub/Sub across one large Redis Cluster, because every publish is broadcast to all nodes. Use sharded Pub/Sub, or a separate set of Pub/Sub servers chosen by gateway ID.

Pub/Sub is a fast path, not a record. A message published while a gateway is reconnecting is gone. The next `watch` reads the truth again, so the client re-watches everything after any reconnect. You would never deliver chat messages this way.

**Flapping.** A train passes three tunnels and your user changes state six times. Changes for one user all go to the same worker, chosen by user ID. It starts a 2 second timer on the first change, then reads the current status when the timer fires. If the status equals what it last sent, it sends nothing. Holding for 5 seconds would spend the entire delivery budget on waiting.

Typing indicators skip all of this. The client sends at most one every 3 seconds, the server forwards it to people with that chat open, and the receiver hides it after 5 seconds. Nothing is stored.

**The trap:** checking privacy on the lookup but not on the push. Then the setting is broken. Both paths must call the same check, and a block must also remove the viewer from the watcher set.

> Snapshot plus stream, in general: [Live State Delivery](/system-design/playbooks/live-state-delivery).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Redis shard failing over | Some dots are hidden | Return `unknown`, then wait one full lease before declaring anyone offline |
| Gateway dies | Its users flicker at worst | Clients reconnect with jitter, the gateway sweep cleans up the rest |
| Pub/Sub message lost | One dot is stale | The next `watch` reads current state |
| Fan-out worker dies | Changes for some users are not pushed | Another takes over, and clients refresh watches periodically |
| Cassandra is down | Last seen is old or missing | Queue the offline write and retry it |
| Privacy cache unavailable | Statuses are hidden | Fail closed: show `unknown` rather than leak |

**The trap** in the first row is treating "no key" as offline. A promoted replica may be missing recent writes, so the whole app turns grey and then green again. That is worse than showing nothing. When the service learns of a failover, it marks that shard as recovering for 60 seconds, and reads that find no lease there return `unknown`.

**Last seen** is written only on the change to offline. Use the transition time as the write timestamp, so a delayed worker cannot overwrite a newer value:

```
INSERT INTO last_seen (user_id, last_active) VALUES (?, ?)
USING TIMESTAMP ?;   -- the transition time in microseconds
```

> Why a promoted replica can be behind: [Replication](/system-design/core-concepts/08-replication-failover-and-leader-election).

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| 30 s heartbeat, 60 s lease | One late beat is usually forgiven | Slow to notice a dead phone |
| Push to watchers only | Far fewer pushes | You must track who is looking |
| Pub/Sub delivery | Simple and fast | Lost messages, repaired on next watch |
| 2 s coalescing | Less flicker | Part of the delivery budget |
| Unknown during failover | No mass false offline | Dots vanish for a while |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Save the status to the database on each heartbeat" | Leases in memory, and a durable write only on going offline |
| "The TTL detects disconnects in 5 seconds" | Detection takes up to the lease length, and 5 seconds is delivery |
| "Notify all friends on every change" | Push to people who are looking, and let the rest read on open |
| "Redis expiry will trigger the offline event" | Nothing runs on expiry unless I build it, so gateways time out sockets |
| "Socket closed, so mark the user offline" | End that device's lease if the connection ID matches, then recompute |
| "No key means offline" | During a failover it means unknown |

**How deep to go:** with one to two years of experience, leases, multi-device status and watcher-only push make a strong answer. Senior candidates are expected to raise the reconnect race, failover flapping and privacy on the push path.

## 60-second recall

- **Detect:** a heartbeat every 30 seconds renews a 60 second lease per device.
- **Combine:** one hash and one script per user, and the revision moves only on change.
- **Expire:** gateway timers for dead phones, gateway leases for dead gateways.
- **Deliver:** watcher sets, Pub/Sub per gateway, a fresh read on open.
- **Numbers:** 6.7M heartbeats a second. 1B naive pushes, about 30M to watchers.
- **Durable:** last seen only.
- **Line to remember:** losing Redis means unknown, not offline.

:::depth Senior | Why not let Redis expiry events drive offline? | They can be late, lost or published by a node you are not listening to.
Redis publishes an expired event when it actually removes a key, not at the exact TTL. A key nobody touches is removed by a background sampler, so the event can trail the expiry. The event travels over Pub/Sub, so a disconnected listener never sees it, and in Redis Cluster each node publishes only its own.

Some designs still use a separate key per device and subscribe to these events. It works as an accelerator if you also run a repair sweep that compares device lists with live keys. That sweep has to walk every connected account, which at 200 million users is a lot of constant work.

Timers in the gateway are cheaper. The work already sits next to the socket, and it grows with failures, not with users. Recomputing an account is safe to run twice, so a gateway and a sweeper racing each other cannot hurt anything.

Whichever you pick, measure the gap between a lease's `expiresAt` and the moment the offline push was sent. That number is what users feel.
:::

:::depth Senior | A revision that goes backwards | A reset counter makes every client reject fresh updates.
Clients ignore a revision lower than one they already applied. If the account hash is evicted or loses recent writes in a failover, a simple counter restarts or repeats. Watchers who saw 812 then receive 5 and silently drop the new state.

- Keep the account hash when the user goes offline, and run this Redis with an eviction policy that does not remove it.
- Build the revision inside the script as the larger of the server's time in milliseconds and the previous value plus one. Even a rebuilt hash starts above the old numbers, apart from small clock differences between nodes.
- On `watch`, let the returned status replace the client's value outright instead of comparing it.

The last rule is the safety net, because it repairs whatever the first two miss.

A worked case with a simple counter: the hash is lost, the next beat rebuilds it at revision 1, and a watcher holding 812 ignores every update until the counter passes 812.
:::

:::depth Staff | The celebrity who comes online | Watching only helps when few people watch.
An account with 10 million followers flips to online while 300,000 of them have its profile or chat open. One change becomes 300,000 pushes, and six flaps in a minute become 1.8 million.

Cap the watcher set, say at 10,000. Above the cap, refuse new subscriptions and tell clients to poll slowly against a cached answer. The status is then up to a minute stale, which nobody notices for a public figure. Hiding presence for such accounts is simpler still and worth offering first.

The same hash is also a hot key if 300,000 clients read it. A one second cache in each API server turns that into a few hundred reads a second.

Large groups need the same treatment. Show "240 online" from a periodic count instead of streaming every member's changes.

A worked case: 20 such accounts flapping once a minute at 300,000 watchers each is 6 million pushes a minute, or 100,000 a second, for dots nobody is waiting on. The cap turns that into cached reads you can size in advance.
:::

:::depth Staff | Presence across regions | Keep connections local and let summaries travel.
One global registry makes every heartbeat cross an ocean. Instead, each region owns the leases for devices connected to it.

When an account's status in a region changes, send that summary to the regions where it has watchers. Each of them combines the summaries: online anywhere wins, then away, then offline. Keep one record per source region with its own revision, so a late message from one cannot undo news from another. A phone connected in Europe and a laptop in India then show online as long as either region says so.

If a region is cut off, treat its users as unknown, not offline. If few friendships cross regions, a simpler design is enough: ask the other region only when a chat opens.

The cost of the summary is small. If 10% of status changes have watchers in another region, 560,000 changes a second become about 56,000 cross-region messages, against 6.7 million heartbeats that never leave home.
:::

:::depth Senior | Background apps and batteries | Phones close sockets, so decide what a sleeping app should look like.
A mobile app in the background often loses its socket within seconds or minutes, and the operating system gives it no reliable chance to say goodbye. Decide what that means for the product. Showing last seen is more honest than pretending the person is online, and a delivered push notification is not proof of presence.

A longer mobile lease of 75 to 90 seconds, 2.5 to 3 heartbeats, forgives weak networks. The price is noticing real departures later: with 90 seconds, a dead phone can look online for a minute and a half.

Heartbeats also cost battery, because each one can wake the radio. Piggyback them on other traffic, so a chat message just sent counts as a beat, and ask the client to lengthen the interval when the screen is off. The server must then accept a per-device lease length, kept in the lease field itself.
:::
