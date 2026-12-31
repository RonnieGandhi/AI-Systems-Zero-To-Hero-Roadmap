HTTP was built for the client to ask and the server to answer. "Real time" means the server has something new and the client has not asked. There are four common ways to close that gap, and the transport is the easy part. Surviving disconnects is where designs succeed or fail.

> **The answer in 30 seconds.** Poll if a few seconds of delay is fine. Use Server-Sent Events (SSE) for one-way feeds and WebSocket for frequent two-way traffic. Keep the truth in a durable log with a sequence number per stream, treat the socket as a disposable fast path, and on reconnect replay everything after the last sequence the client applied.

## Why it matters

Chat, live comments, presence, vehicle tracking, dashboards and token streaming all need it. A WebSocket is not the default answer to the word "live". It adds a tier of stateful servers that you must route to, drain on every deploy and recover after failures.

Interviewers follow the transport choice with three questions. How does the message find the right server? What happens to messages sent while the client was disconnected? What happens to a client that reads too slowly?

Audio and video are a different category. WebRTC normally carries media over UDP, and a WebSocket carries only the signalling that sets the call up, as in the [video conferencing](/system-design/problems/83-video-conferencing-zoom) design.

## How it works

### The four transports

```
 short poll          long poll              SSE                  WebSocket
 C ──GET──> S        C ──GET──> S           C ──GET──> S         C ──Upgrade──> S
 C <─empty─ S          (S holds it)         C <─stream─ S        C <───101───── S
   wait T              event happens          event happens        event happens
 C ──GET──> S        C <─event─ S           C <─data── S         C <──frame──── S
 C <─event─ S        C ──GET──> S again       (same stream)      C ───frame───> S
```

| | Short polling | Long polling | SSE | WebSocket |
|---|---|---|---|---|
| Direction | Request and response | Request, delayed response | Server to client | Both ways |
| Wire | Ordinary HTTP | HTTP held until event or timeout | One long `text/event-stream` response, UTF-8 text | HTTP upgrade, then text or binary frames |
| Infrastructure | Easy to balance and cache | Proxy idle timeouts must exceed the hold | Turn off proxy and CDN buffering | Upgrade support, long timeouts, connection-aware balancing |
| Reconnect | Each poll is independent | Client asks again | `EventSource` retries and sends `Last-Event-ID` | You write backoff, resume and dedupe |
| Over HTTP/2 | Requests share connections | Parked requests hold streams | Streams multiplex, avoiding HTTP/1.1 per-host limits | Usually its own TCP connection, WebSocket over HTTP/2 is not universal |
| Best for | Sparse updates | Restrictive networks | Ordered text feeds, token streaming | Chat, presence, collaboration |

Polling has a cost you can calculate. One million clients polling every five seconds make 200,000 requests a second, mostly empty, and an event waits 2.5 seconds on average. A 30 second long poll on a quiet stream drops that to about 33,333 a second, with one million requests parked. Persistent connections remove the empty requests and replace them with connection state.

[Network protocols](/system-design/core-concepts/03-network-protocols-http-grpc-websocket-dns) covers the wire details.

### The socket is a fast path over durable state

A connection lives on exactly one gateway server. The sender has to find it, and every reconnect has to repair whatever the fast path missed. A Pub/Sub publish or a successful socket write proves nothing about delivery.

```board
title: Send, route and deliver
group green Live path: a g1 g2 b

a [0,0] white: Sender A
g1 [1,0] white: Gateway G1 | holds A's socket
g2 [2,0] white: Gateway G2 | holds B's socket
b [3,0] white: Device B | applies in order
push [0,1] purple: Push queue | APNs or FCM
svc [1,1] green: Message service | assigns seq
routes [2,1] yellow: Route map | user to gateway | expires by TTL
log [1,2] yellow: Stream log | the truth

a -> g1: send
g1 -> svc: append
svc -> log
g1 -> routes: where is B?
g1 -> g2
g2 -> b
g1 ..> push: if no route
```

1. **Connect.** The gateway terminates TLS, checks the session and writes a route entry for this device with a time to live (TTL).
2. **Commit.** The service assigns the next sequence number for the stream and appends the event durably, **before** acknowledging the sender.
3. **Route.** Find the recipient's gateways, or publish once to the gateways subscribed to the stream.
4. **Deliver.** Write to each local socket without blocking. The client applies in order and acknowledges the highest sequence it has applied.
5. **Recover.** With no route or no acknowledgement, send a push nudge. On reconnect, replay from the log.

```ts
interface ServerFrame {
  streamId: string;
  seq: number;       // dense within this stream, assigned by its sequencer
  messageId: string; // stable across retry and replay
  payload: unknown;
}
interface Resume { streamId: string; lastAppliedSeq: number }
interface Ack    { streamId: string; upToSeq: number }
```

The gateway does connection work only: authentication, parsing, heartbeats, subscriptions and bounded buffers. Business services scale on CPU and requests. Gateways scale on sockets and memory, and must drain slowly on deploy so a routine release does not disconnect everyone at once.

### Finding the right gateway

| Style | How it works | Good for | When it fails |
|---|---|---|---|
| Gateway directory | A TTL key maps each device to its gateway, the sender publishes there | Direct messages, notifications, presence | A stale entry misses live delivery, so gap repair is required |
| Topic subscription | Each gateway subscribes once per stream and fans out to local sockets | Live comments, reactions, a map viewport | Pub/Sub keeps nothing, so clients replay history or fetch a snapshot |
| Sticky hash | The balancer hashes user or room to one gateway, no lookup | Small fleets, a room pinned to one process | Resizing moves clients, and one hot room cannot spread |

```redis
# on connect and on every heartbeat: three missed 30 s intervals expire the route
SET ws_location:u42:device-7 gateway-G2 EX 90
SADD user_devices:u42 device-7

# find live devices, then publish to their gateways
SMEMBERS user_devices:u42
MGET ws_location:u42:device-7 ws_location:u42:device-9
PUBLISH gw:G2 "stream chat:c9, seq 118"
```

Keep one entry **per device**, so an active phone does not keep a dead laptop session alive. The set of devices has no per-member expiry, so drop members whose route key is gone. If the directory is down or stale, resume repairs delivery, and nothing is lost for good. [Redis](/system-design/technologies/redis-as-derived-state) suits expiring routes and Pub/Sub, not the only copy of a message that must arrive.

### Heartbeats tell silence from death

A phone that leaves coverage sends no close. NAT mappings and proxy idle timeouts expire without telling you. TCP keepalive is often set to hours, so send protocol pings or application heartbeats more often than the shortest idle timeout on the path.

A practical start is a ping every 30 seconds and a cut-off after two or three misses, so 60 to 90 seconds. Browser JavaScript cannot send WebSocket ping frames. The server sends them and the browser answers automatically, and your app can add its own heartbeat message if it needs to detect a dead server. Each heartbeat refreshes the route entry.

Shorter intervals find failure sooner and cost more load and mobile battery: ten million clients at 10 seconds make a million heartbeats a second, against about 333,333 at 30 seconds.

Never mark a message delivered because the gateway wrote bytes to its socket. Only the client's acknowledgement shows progress, and even that can be lost, so replay is at least once.

### Resume without a gap

Number events densely **per conversation or per stream**. A global counter is a needless bottleneck. A Snowflake-style ID works as a cursor but has holes, so it cannot prove that nothing is missing.

The order of recovery matters:

1. **Subscribe** to live events first and buffer them.
2. **Read** retained history after the client's last applied sequence.
3. **Send** the history.
4. **Drain** the live buffer.

If you read history first and subscribe after, an event written between the two appears in neither. With the right order the two can overlap, so the client sorts by sequence and drops duplicates.

```ts
function onFrame(f: ServerFrame, s: StreamState): void {
  if (f.seq <= s.lastApplied) return;
  s.pending.set(f.seq, f);
  while (s.pending.has(s.lastApplied + 1)) {
    const next = s.pending.get(s.lastApplied + 1)!;
    s.pending.delete(next.seq);
    render(next);
    s.lastApplied = next.seq;
  }
  if (s.pending.size) scheduleGapRepair(s);
  ackLater(s.streamId, s.lastApplied);
}
```

Bound that reorder buffer, and ask for a targeted replay if a gap does not close. If the cursor is older than retention, answer "resync required" and send a snapshot. Streams where only the latest value matters (positions, counts, dashboards) skip replay and load current state.

## Choosing and trade-offs

**My advice:** pick the cheapest transport that meets direction, delay, payload and proxy constraints. If sparse polling meets the freshness target, skip the stateful tier entirely. Use SSE for browser feeds, and WebSocket when the client talks as often as it listens.

### Sizing the gateway fleet

Take 10 million concurrent connections and 3 zones. A lean idle socket can cost 10 to 20 KB in an event-driven server. Budget 64 KB to cover TLS state, kernel buffers and short queues, and measure with slow readers. The 100,000 sockets per gateway here is a chosen memory and blast-radius limit, not a kernel maximum.

| Item | Working | Result |
|---|---|---|
| Connection memory | 10M x 64 KB | 640 GB across the fleet |
| Gateways with no headroom | 10M / 100K | 100 |
| Surviving one zone loss | 100 gateways needed from 2 of 3 zones | 150, filling to 100K after a loss |
| Per-gateway baseline | 66,667 x 64 KB | About 4.3 GB |
| Heartbeats | 10M / 30 s / 150 | About 2,222 a second each |
| Reconnect wave | 3.33M over 60 s across 100 survivors | About 556 new connections a second each |

Each socket uses a file descriptor, so raise the limits above your target. Inbound clients sharing one listening port do not use up server ports. Ephemeral ports run out when a proxy opens one upstream connection per client to the same destination, so multiplex, add source addresses or pass through at layer 4.

Idle sockets make memory and descriptors the usual limit. Reconnect waves are different: TLS handshakes, token checks, route writes and history reads all spike CPU and the services behind. Limit the accept rate and verify tokens locally. [Load balancing](/system-design/core-concepts/14-load-balancing-algorithms) covers least connections and draining, and the [gateway](/system-design/technologies/gateway-and-load-balancing) is where admission limits live.

## Failure modes

### The slow reader

One client that stops reading can grow gateway memory without limit. Give each connection a bounded queue, and give the gateway an overall budget. If 66,667 connections may each queue 256 KB, that is about 17 GB, far above the 4.3 GB baseline.

| Stream type | When the queue is full | Why |
|---|---|---|
| Latest state: position, total, presence | Keep only the newest value per key | Old values are useless |
| Lossy feed: sampled reactions | Drop old or new by choice and record a gap | Freshness beats completeness |
| Must-deliver history: chat | Disconnect and let the client resume | The gateway is not durable storage |

### The reconnect storm

A gateway or zone dies and every client returns at once. Use exponential backoff with full jitter, a retry hint from the server and a handshake limit per gateway. A first window of one second may be too tight for hundreds of thousands of clients. Reset the backoff only after a connection has stayed healthy for a while, or accept-then-drop becomes a tight loop. See [backpressure and load shedding](/system-design/core-concepts/37-backpressure-and-load-shedding).

### Push is a nudge, not a channel

Mobile push can be late, merged or dropped. Keep content in your store and load it when the app opens. A user who reconnects between the route lookup and the push gets one harmless extra nudge. Collapse repeats and rate limit per user. Deduplicating by sequence or message ID makes at-least-once transport render [once](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### How real designs choose

| Design | Delivery | Recovery |
|---|---|---|
| [Real-time chat](/system-design/problems/07-real-time-chat) | WebSocket, per-device route, durable sequence, push when offline | Replay after last applied, dedupe |
| [Live comments](/system-design/problems/36-live-comments-system) | Gateways subscribe per stream | Subscribe, buffer, replay from last seen, drain |
| [Likes and reactions](/system-design/problems/35-live-likes-reactions) | Batched deltas every 500 ms with a window number | A gap fetches a fresh count |
| [User presence](/system-design/problems/50-user-presence-system) | Heartbeat every 30 s refreshes a 60 s TTL | Silence expires presence, a killed app sends no logout |
| [Vehicle tracking](/system-design/problems/58-realtime-vehicle-tracking) | MQTT in from vehicles, WebSocket to dashboards by map area | Load latest positions |
| [Metrics dashboard](/system-design/problems/40-realtime-dashboard-metrics) | One shared query per view instead of each viewer polling | Send a full snapshot |
| [Notifications](/system-design/problems/05-notification-system) | Push when no foreground socket exists | App fetches content on open |

The [live state delivery](/system-design/playbooks/live-state-delivery) pattern puts routing, the durable stream and the offline fallback together.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Real time, so WebSockets" | State direction and freshness, then pick the cheapest fit |
| "Pub/Sub delivers the message" | It reaches connected subscribers only, the log is the truth |
| "The socket write succeeded" | Wait for the client's acknowledgement |
| "Sticky sessions solve routing" | Explain what happens on resize and gateway death |
| "Reconnect and carry on" | Resume from a sequence, subscribe before replay |
| "Each server holds a million sockets" | Give the memory, zone headroom and reconnect numbers |

## 60-second recall

- **Choice:** poll, long poll, SSE, WebSocket, in rising order of state.
- **Truth:** durable log with a dense sequence per stream.
- **Route:** expiring per-device entry, or topic subscription.
- **Liveness:** 30 second heartbeats, expire after 2 or 3 misses.
- **Resume:** subscribe, read history, send, drain, dedupe.
- **Slow client:** coalesce, drop or disconnect, by stream type.
- **Line to remember:** the socket is disposable.

:::depth Senior | The gap between history and live | A wrong ordering loses messages only under load, so testing rarely catches it.
The client last applied sequence 100 and reconnects.

Wrong order: the gateway reads history and gets 101 to 105. Message 106 is published. The gateway then subscribes. It will deliver 107 onwards, and 106 is gone until something notices.

Right order:

```
1  subscribe, buffer live frames
2  read seq > 100          → 101..105
3  send 101..105
4  drain buffer            → 105, 106
5  client drops dup 105, applies 106
6  live 107, 108 …
7  client acks 108 (cumulative)
```

Two more traps. If history is read from a replica that lags, it may stop at 103 while the live buffer starts at 106. The client's gap check catches 104 and 105, so keep it even with the right order, and repair from the primary. And gap detection only fires when a later message arrives. If the last message in a quiet chat is lost, nothing reveals it. Send the latest sequence in the heartbeat reply, so the client can see it is behind.
:::

:::depth Senior | Deploying a stateful gateway fleet | Restarting all gateways is a self-inflicted zone failure, many times over.
With 150 gateways of about 66,667 connections, restarting 10 at once drops 667,000 clients. If they return within 5 seconds, the other 140 take over 130,000 handshakes a second between them, plus token checks and history reads.

Drain instead. Take a gateway out of the balancer so it gets no new connections. Send each client a "reconnect soon" message with a random delay spread over a few minutes, then close whatever remains. At 66,667 connections over 5 minutes, that is about 222 closes a second per draining gateway.

The arithmetic then sets your release time: 150 gateways, 5 at a time, 5 minutes a batch, is two and a half hours. If that is too slow, make gateways thinner so they need changes rarely. Keep business logic out of them, which is the best reason for the split between gateway and service.

Add capacity before draining, and remember that a least-connections balancer will pour new clients into the fresh, empty gateway. Ramp it gently.
:::

:::depth Staff | Fanning out to a room with a million viewers | One publish becomes a million writes, so change what you send.
A live stream has 1,000,000 viewers across 150 gateways, and comments arrive at 2,000 a second. Delivering each to each viewer is 2 billion frames a second. No fleet size fixes that, and no human reads 2,000 comments a second.

Change the contract in layers:

1. **Fan out to gateways once.** Each comment goes to 150 subscribers, 300,000 internal messages a second.
2. **Sample** per room to a readable rate, say 20 a second, keeping the sender's own and priority messages.
3. **Batch** into one frame every 500 ms. That is 2 frames per viewer per second, 2 million frames a second in total, or about 13,000 per gateway.

The durable store still keeps every comment for replay and moderation. What viewers get is an explicitly lossy live view, so do not promise a dense sequence over the sampled feed or clients will try to repair gaps that are intended. Number the batches instead.

Watch the subscription bus too. One hot channel lives on one shard. Split the room into several channels, or add a relay tier.
:::
