Plain HTTP answers when you ask. Real-time features need the server to tell you something changed, to many people, over connections that keep dropping.

> **The answer in 30 seconds.** Poll if a few seconds of delay is fine. Use Server-Sent Events when the server does the talking and WebSockets when both sides do. Route each update only to the gateways holding interested users, and give every client a way to catch up after a disconnect, because pushes will be missed.

## The problem

There are two separate hops, and interviews often blur them.

1. **Client to server.** How does a change reach a browser or phone?
2. **Server to server.** A change happens on one machine while the interested user is connected to another. How does it get there?

Then comes the part that decides whether the design is correct: the client went into a tunnel for 20 seconds. What did it miss, and how does it find out?

## Solutions, simplest first

### 1. Poll

The client asks every few seconds.

```
GET /orders/9?since_version=12      every 5 s
-> 204 No Content                   nothing changed
-> 200 {version: 13, status: ...}   changed
```

It works through every proxy, needs no special servers and recovers from disconnects by itself. The cost is waste: 100,000 clients polling every 5 seconds is 20,000 requests a second, mostly answered with "nothing new". Average delay is half the interval.

**Move on when** you need sub-second updates, or the empty requests cost too much.

### 2. Long polling

The server holds the request open until there is something to say, or for about 30 seconds. The client then asks again at once. Delay drops sharply and it is still ordinary HTTP. The weak spots are the gap between one response and the next request, and a burst of reconnects when one event releases many held requests. Send a cursor with each request so nothing falls into the gap.

### 3. Server-Sent Events

One HTTP response that never ends, carrying text events from server to client.

```
GET /jobs/77/events
Accept: text/event-stream
Last-Event-ID: 41

id: 42
data: {"progress": 60}

id: 43
data: {"progress": 75}
```

The browser's `EventSource` reconnects by itself and sends the last id it saw. Replaying from that id is still your job. This is a good fit for notifications, progress, dashboards, scores and token streams. The client sends anything back with a normal request.

Two practical traps: a proxy that buffers responses will hold your events, and on HTTP/1.1 a browser allows only about six connections per host across tabs. Use HTTP/2.

### 4. WebSocket

After an HTTP upgrade, both sides send messages at any time over one connection. Choose it for chat, collaborative editing or games, where the client speaks often.

You now own more. Send heartbeats, or a load balancer will close idle connections and dead ones will linger. Reconnect with backoff. Authenticate at connect time with a cookie or a short-lived ticket, and check permissions on every subscription, not only at connect.

| Need | Use |
|---|---|
| Delay of seconds is fine | Polling |
| Push without new infrastructure | Long polling |
| Server to client stream | SSE |
| Frequent messages both ways | WebSocket |
| Audio and video between users | WebRTC, with signalling and relay servers |
| Fleets of small devices | MQTT |

[Real-time delivery](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling) compares the protocols in more detail.

### Getting the update to the right server

With one server, you loop over its connections. With twenty, you need routing.

**Pull.** Gateways poll a store for changes to what their users watch. Simple, and fine when delay is tolerant and watched items are few.

**Publish and subscribe.** Each gateway subscribes to the channels its connected users care about. A service publishes once, and the broker copies it to those gateways. Any gateway can take any user. This is the default to propose.

**Hash ownership.** A [consistent hash](/system-design/core-concepts/05-consistent-hashing) of a document or room id picks one server, and everyone in that room connects to it. Choose it when the server holds live state, such as merging edits. Adding or losing a server moves rooms, so clients must reconnect and state must be reloadable.

A third variant sends to a specific user: a registry maps `user -> gateway, connection id`, and the sender calls that gateway.

```board
title: Persist, then push
group green Durable path: api db svc
group blue Live path: client gw bus
client [0,0] white: Client | keeps last seen sequence
gw [1,0] blue: Gateway | holds the sockets
bus [2,0] purple: Pub/Sub | per room channels
api [1,1] white: History API | after sequence N
db [2,1] green: Message store | source of truth
svc [3,1] white: Message service | 1 saves, 2 publishes

gw ..> client
bus ..> gw
svc -> db
svc -> bus: publish
client -> api: catch up
api -> db
```

Save first, then publish. If the publish is lost, the message is still there for the next catch-up. [Redis Pub/Sub](/system-design/technologies/redis-as-derived-state) keeps nothing for absent subscribers, which is acceptable only because of the arrow labelled "catch up". Use a log such as [Kafka](/system-design/technologies/kafka-as-replayable-log) when backend consumers need replay.

## Hard parts

### Recovery without gaps

Give each stream a number that only goes up: a sequence per chat, a version per document, a timestamp per vehicle. A socket guarantees order only while it lasts, so the number has to be in your messages.

On connect or reconnect there is a race between reading current state and receiving live updates. Do it in this order:

```
1. subscribe to the live channel, buffer what arrives
2. fetch the snapshot          -> state at sequence 120
3. apply buffered messages with sequence > 120
4. continue live; on a jump from 124 to 126, fetch 125
```

Fetching first and subscribing second loses whatever changed in between.

The right recovery depends on the state:

| State | On reconnect |
|---|---|
| [Chat](/system-design/problems/07-real-time-chat) messages | Page all messages after the last sequence |
| [Presence](/system-design/problems/50-user-presence-system) | Read current status, history does not matter |
| [Vehicle position](/system-design/problems/58-realtime-vehicle-tracking) | Take the latest point, ignore older timestamps |
| [Model output](/system-design/problems/108-llm-chat-application-chatgpt) | Resume the same generation from the last token id |
| Document edits | Snapshot plus operations since its version |

### Fan-out

Outgoing traffic is message size times recipients times rate.

```
200 bytes x 100,000 viewers x 10 updates a second = 200 MB a second
```

One popular live stream does this while the rest of the fleet is idle. Cut each factor:

- **Recipients:** send only to people watching now. A million followers is not a million open screens. Filter by room, viewport and visibility.
- **Rate:** batch every 200 ms, or keep only the newest value for things like prices and like counts.
- **Size:** send the change, not the whole object.
- **Tree:** publish once per gateway, and let each gateway copy to its local sockets.

For [live comments](/system-design/problems/36-live-comments-system) on a huge stream, nobody can read 2,000 a second. Sampling is a product decision that saves the system.

### Slow clients

A phone on a bad network reads slower than you write. Its buffer grows on the gateway until memory runs out. Bound each connection's queue. When it is full, drop superseded updates, or close the connection and let it resync. [Backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding) covers the wider idea.

### Connection fleet and reconnect storms

Memory follows open connections. At a planning figure of 30 KB each, a million connections need about 30 GB before application state, spread over many gateways for safety.

When a gateway dies or you deploy, its users all reconnect at once. Reconnecting a million clients immediately can take down authentication and the history API. Use exponential backoff with random jitter. Spreading a million reconnects over 60 seconds is about 17,000 a second. Drain gateways slowly during deploys.

### Stale registry entries

A user reconnects to gateway B before gateway A notices the old socket died. When A cleans up, it must not delete B's entry. Store a connection id with each entry and delete only if it still matches.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Polling | Stateless servers and free recovery | Delay and wasted requests |
| SSE | Simple push with built-in reconnect | One direction, text only |
| WebSocket | Fast two-way messages | Stateful gateways and your own protocol |
| Pub/Sub routing | Any user on any gateway | Extra hop and broker traffic |
| Hash ownership | Live state in one place | Rebalancing and failover work |

Do not add a socket to a page whose data changes twice a day.

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "Use WebSockets" | Say which direction data flows and why SSE or polling is not enough |
| "The server pushes it, so the user has it" | It is stored first, and the client confirms or catches up |
| "TCP keeps messages ordered" | Only on one connection, so messages carry sequence numbers |
| "Pub/Sub delivers to the user" | It delivers to gateways subscribed at that instant |
| "Add more gateways" | Also cap fan-out, bound buffers and add jitter to reconnects |

## 60-second recall

- **Two hops:** client to gateway, and service to the right gateway.
- **Ladder:** poll, long poll, SSE, WebSocket.
- **Routing:** pub/sub by default, hash ownership when the server holds state.
- **Recovery:** subscribe, snapshot, apply newer, detect gaps.
- **Cost:** size times recipients times rate.
- **Failure:** slow clients, reconnect storms, stale registry entries.
- **Line to remember:** the push is a hint, the store is the record.

:::depth Senior | Delivery receipts and offline users | "Sent" has several meanings, so name them.
A chat message passes through states: accepted by the server and stored, delivered to a device, and read. Each is a separate acknowledgement. The single tick a sender sees should mean the server committed it, nothing more.

The sender attaches its own message id. If the acknowledgement is lost and it resends, the server returns the existing sequence instead of creating a second message.

For delivery, each device reports the highest sequence it has stored. The server keeps one cursor per device and conversation, which is far smaller than one receipt per message. In large groups, aggregate or drop read receipts, because a message to 1,000 members can otherwise create 1,000 writes.

An offline device gets a mobile push notification as a prompt. Push services are best effort and may collapse or delay messages, so the notification carries no truth. When the app opens, it syncs from its cursor like any reconnect.
:::

:::depth Senior | Sizing a gateway | Connections are cheap until they all do something together.
A gateway's limits are memory per connection, outgoing bandwidth, TLS handshakes and file descriptors. Idle connections mostly cost memory. Handshakes cost CPU, so the figure that matters during an incident is new connections per second, which is far lower than the number you can hold.

Plan for losing one gateway or one zone. If 20 gateways each hold 50,000 connections and one dies, the other 19 must accept about 2,600 more each. Leave that headroom.

Balance by open connection count rather than request rate, because connections are long lived. A newly added gateway receives nothing until clients reconnect, so scaling out does not relieve existing ones by itself. Close a small fraction gradually to rebalance.

Benchmark with your own message sizes and TLS settings. Quoted records of millions of connections on one machine describe idle sockets.
:::

:::depth Staff | Ordering across many writers | Someone has to hand out the sequence.
A per-conversation sequence needs one point of decision: a row counter updated in the insert transaction, or a single partition owner that numbers messages. Both limit one conversation's write rate, which is rarely a problem for humans typing.

Timestamps from different servers are not a substitute. Clock differences of a few milliseconds reorder messages that arrived close together, and a client cannot detect a gap in timestamps the way it can in 124, 125, 126.

If an owner server assigns numbers, failover must not reissue them. The new owner reads the last committed number from the store, and the store rejects writes from an older owner using an epoch check, as in [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing).

Across regions, one sequence means a cross-region round trip for some writers. Either give each conversation a home region, or accept concurrent edits and merge them with operational transforms or CRDTs. The first is much simpler and is what you should propose unless offline editing is required.
:::
