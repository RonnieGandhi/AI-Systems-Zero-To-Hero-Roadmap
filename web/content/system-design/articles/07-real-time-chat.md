Sending a chat message looks like passing bytes from one socket to another. The interview is about everything that goes wrong in between: phones lose signal, servers restart, and users still expect every message once, in order, on all their devices.

> **The answer in 30 seconds.** Hold connections on WebSocket gateways. Number each message within its conversation and write it to the database before acknowledging the sender. Treat live delivery as best effort, let clients fetch anything they missed by sequence number, and send a push to offline users.

One idea carries the design: the socket is only a fast hint, and the database is the record.

## Functional requirements

1. Send one-to-one and group messages in real time.
2. Keep history, synced across all of a user's devices.
3. Show delivered and read receipts, and presence.
4. Push to offline users and share media.

**Out of scope:** voice and video calls. Offer end-to-end encryption as a follow-up.

**Ask before designing:** how large can a group be, is history kept on the server, and is end-to-end encryption required?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Delivery latency | Under 100 ms at p99 to online users | Open connections, not polling |
| Durability | No acknowledged message is lost | Write before acknowledging |
| Ordering | One order per conversation | One sequencer per conversation |
| Offline push | Raised within 5 seconds | An asynchronous push queue |
| Availability | 99.99% | Any gateway can be lost |

## Capacity estimates

Take 50 million daily users, 500 million messages a day and 10 million open connections at once.

| Estimate | Working | So what |
|---|---|---|
| Messages | 500M a day = 5,800 per second, 58,000 at peak | A partitioned database handles this comfortably |
| Connections | 10M ÷ 100,000 per gateway = 100 gateways | Open sockets size this fleet, not message rate |
| Heartbeats | 10M sockets ÷ 30 s = 330,000 per second | Far more than messages, so batch the presence writes |
| Text storage | 500M × 200 bytes = 100 GB a day, 36 TB a year | Grows for ever, so partition from the start |
| Media | 10% of messages × 500 KB = 25 TB a day | Media must bypass your chat servers |

The fleet exists to **hold connections**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Message | Sender, sequence, body or media key | `(conversation_id, bucket)`, sorted by sequence. The truth |
| Send record | The number given to a client's message | `(sender, clientMessageId)` |
| Conversation | Type and members | Conversation id |
| User inbox | A user's conversations and their latest sequence | `user_id` |
| Read marker | Highest sequence read | `(user_id, conversation_id)` |
| Session | Device to gateway, with expiry | `user_id` in Redis, not durable |

```
messages      PRIMARY KEY ((conversation_id, bucket), seq)     bucket = seq / 100000
              sender, client_message_id, body | media_key, sent_at
send_records  PRIMARY KEY ((sender_id, client_message_id))     -> conversation_id, seq
members       PRIMARY KEY ((conversation_id), user_id)         joined_seq, role
inbox         PRIMARY KEY ((user_id), conversation_id)         latest_seq, read_seq

sessions:{user}   sorted set, member = device|gateway, score = expiry time
```

Messages go in a partitioned store such as Cassandra, since the only query is "a range of one conversation". Users, membership and inboxes fit a relational database sharded by id. `joined_seq` stops a new member reading history from before they joined, if that is the product rule.

## API design

```
WS   send {conversationId, clientMessageId,
           body}           ack {seq}
WS   message {conversationId, seq, body}
WS   delivered {conversationId, seq}
GET  /v1/sync                      -> conversations with latest_seq
GET  /v1/conversations/{id}/messages
       ?after_seq=41&limit=50
PUT  /v1/conversations/{id}/read {seq}
```

A client that gets no acknowledgement sends again with the **same** `clientMessageId`. The server checks membership on every send and every history read, so a removed member stops seeing new messages at once.

## High-level design

### What does "sent" mean?

| | Relay first | Store first, then deliver |
|---|---|---|
| The sender's tick means | A server received it | It is saved and will not be lost |
| If the recipient's gateway dies | The message can vanish | The client fetches it later |
| Added latency | Lowest | One database write |
| Multiple devices and history | Hard | Natural |

**My advice:** store first. A few milliseconds is a small price for never losing an acknowledged message. If the product keeps no server history, keep the same rule with a per-device mailbox that is emptied once each device confirms receipt.

### Draw this

```board
group green Send path: gwa msg db
group purple Delivery path: recipient gwb pubsub

media [0,0] yellow: Object storage | photos and video
sender [0,1] white: Sender | creates clientMessageId
gwa [1,1] white: Gateway A | holds the socket
msg [2,1] blue: Message service | one sequencer per chat | ack after the write
db [3,1] green: Message database | the truth
recipient [0,2] white: Recipient | fetches any gap
gwb [1,2] white: Gateway B | holds the socket
pubsub [2,2] purple: Redis pub/sub | a hint, stores nothing
push [3,2] purple: Push queue | APNs and FCM
sessions [1,3] yellow: Session registry | device to gateway | expires

sender ..> media: upload
sender -> gwa: send
gwa -> msg
msg -> db
msg ..> pubsub
db ..> push: CDC
pubsub ..> gwb
gwb -> recipient
gwb -> sessions: register
```

Build it up: one server with sockets in memory, then a database for history, then many gateways with a session registry, then push for offline users. Media goes straight to object storage with a signed URL, and the message carries only its reference.

### One message, end to end

1. Asha types "on my way" and her phone creates a `clientMessageId`.
2. It goes up her open socket to gateway A, which forwards it to the owner of that conversation.
3. The owner gives it sequence 42 and writes it.
4. Asha gets the acknowledgement and one tick.
5. The owner looks up Ben's devices and publishes to the gateways that hold them.
6. Gateway B pushes it down Ben's socket, and his phone replies `delivered`.
7. Ben's tablet is offline, so it gets a push notification and fetches after sequence 41 when it opens.
8. Ben reads it, his read marker moves to 42, and Asha sees it.

## Deep dives

### What happens when you press send?

**The obvious approach** forwards the message to the recipient and saves it in the background. A crash between the two shows Asha a tick for a message that exists nowhere.

So the order is number, write, **then** acknowledge. The hard part is the lost acknowledgement: Asha's phone does not know whether the message was saved, so it sends again. A plain insert would now store it twice.

```
send(sender, cmid, conv, body):
    rec = send_records[sender, cmid]
    seq = none
    if rec:
        m = messages[conv, rec.seq]                     -- SERIAL read
        if m.cmid == cmid: return rec.seq               -- stored already
        if m is empty and rec.seq > highest_seq(conv):
            seq = rec.seq                               -- same slot, no double write
    if seq is none:
        seq = next_seq(conv)
        send_records[sender, cmid] = seq                -- conditional on rec unchanged
    insert messages[conv, seq] IF NOT EXISTS            -- quorum write
    if that slot holds another message: start again
    return seq
```

The record is written first, so a retry after a crash knows which slot to inspect. If the slot is still free and nothing later is stored, the retry writes there again, so a slow first attempt cannot produce a second copy. If another message took that slot or a later one, the retry takes a new number.

Pushes to offline users are fed by the database's change stream, not by this server, so a crash after the write cannot lose them.

**What fails next** is a write that times out. It may still land, so the owner must not guess. It reads the slot at quorum, and retries the same write until the answer is known.

> See [Safe commands](/system-design/playbooks/safe-commands-and-exclusive-state).

### How is order decided?

**The obvious approach** sorts by timestamp. Phones disagree by seconds or more, and servers by milliseconds, so a reply can appear above its question. A global counter gives one order but is a bottleneck nobody needs.

Order matters only **inside a conversation**. Give each conversation one owner, chosen by hashing its ID, and let the owner count. It keeps the next number in memory and, on taking over, reads the highest stored sequence first.

During a failover two servers may briefly believe they own it. The conditional insert settles it: only one of them can take a given number.

Write one conversation's messages in order. If 43 were stored and shown before 42, and 42 then failed, clients would keep asking for a hole that never fills. History is the authority: if a fetch after 41 returns 43 first, there is no 42.

**Where it breaks:** a huge busy group. One write at a time, at 5 ms each, caps a conversation near 200 messages a second. Batch waiting messages into one write, and rate limit senders.

Buckets of 100,000 messages stop a busy group growing one partition without end. This limits the row count, not the bytes, so measure.

### How does a message reach the recipient?

**The obvious approach** broadcasts every message to all 100 gateways. At 58,000 messages a second that is 5.8 million deliveries, almost all discarded.

The session registry maps each **device** to its gateway. Give every entry its own expiry, refreshed by heartbeats. One expiry on a per-user key keeps dead devices alive as long as any device is active. The owner reads the entries, then publishes once to each gateway involved.

```
connect:    ZADD sessions:{user} now+90s "phone|gw-07"
heartbeat:  push that member's expiry forward
lookup:     ZRANGEBYSCORE sessions:{user} now +inf     -- live devices only
```

The sender's other devices are recipients too, or Asha's laptop never shows what she sent from her phone. A stale entry is harmless: the old gateway has no such socket, drops the frame, and the device syncs when it returns.

Redis pub/sub carries the message across. It does not store anything: if the subscriber is briefly gone, the message is gone from that path. Sequence numbers repair this.

```diagram
stored on server:   39   40   41   42   43

phone has:          39   40   41        43    hole seen, fetch after 41
tablet has:         39   40   41   42         looks complete, but is not
```

**The trap** is the second line. If the **last** message is lost, there is no gap to see. Include the latest sequence numbers of active conversations in heartbeat replies, and always sync on reconnect. The sync call reads the user's inbox, compares each `latest_seq` with what the device holds, and pages in the difference.

> Compare the transport options in [WebSockets, SSE and Polling](/system-design/core-concepts/39-real-time-delivery-websocket-sse-and-polling).

### How do receipts and large groups work?

**The obvious approach** stores a delivered flag and a read flag per message per member. A 200 person group then writes up to 400 rows for each message.

Store a marker instead. "Read up to 42" covers everything before it. It moves only forward, so a late update from an old device cannot move it back:

```sql
UPDATE inbox SET read_seq = 42
 WHERE user_id = :u AND conversation_id = :c AND read_seq < 42;
```

The same number gives unread counts, roughly `latest_seq − read_seq`, and syncs them across devices. "Delivered" is a second marker, set when a device confirms.

For a small group, update each member's inbox and send to each online device. **Where it breaks** is a channel with 100,000 members, where one message would mean 100,000 inbox writes. For those, store the message once, send it once to each gateway with subscribers, and let gateways fan out locally. Offline members pull when they open the channel. Show a read **count** or nothing, not a list per message.

### What happens when a gateway dies?

About 100,000 sockets drop together. **The obvious client** reconnects at once. All of them hit the other gateways in the same second, then query history to catch up, and the database takes the blow.

- Back off with random jitter, spread over tens of seconds.
- Page the catch-up, newest conversations first.
- Shed new connections at a gateway that is already full.
- For planned deploys, ask clients to move a few thousand at a time.

No message is lost, because anything acknowledged was already stored. Messages the sender typed during the gap stay in an outbox on the phone and go out in order, with their original ids, after reconnecting.

**What fails next** is the session registry. 100,000 new registrations arrive with the reconnects, on top of the heartbeats. Refresh sessions in one batch per gateway rather than one call per socket.

A half-dead connection is the sneaky case. A phone that moved from Wi-Fi to mobile data leaves a socket the server still believes is open, and frames written to it go nowhere. Only the missing device confirmation or heartbeat reveals it, which is why you close silent sockets and never treat a successful write as delivery.

Presence follows the same heartbeats: say, a ping every 30 seconds and offline after 90 seconds of silence. Delay the "offline" event a little so a tunnel does not make users flicker, and publish presence only to people currently looking.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Gateway dies | A short reconnect | Jittered reconnect, then sync by sequence |
| Conversation owner dies | Sends pause for a few seconds | A new owner reads the highest sequence, clients retry with the same id |
| Redis pub/sub drops a signal | A late message | Gap or heartbeat check triggers a fetch |
| Session registry lost | Live delivery pauses | Heartbeats rebuild it, and sync covers the gap |
| Database short of a quorum | Messages stay unsent on the phone | Retry later, never show a tick |
| Push queue lags | Late notifications | The change stream replays, collapse repeats per conversation |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Store before acknowledging | Nothing acknowledged is lost | One database write of latency |
| One sequencer per conversation | A clear order | Failover care, and hot chats concentrate writes |
| Redis pub/sub for delivery | Fast and simple | Lost signals that sync must repair |
| Read markers, not per-message flags | Very few writes | No record of when each message was read |
| Stateful WebSocket gateways | Instant push | Reconnect storms and draining on deploys |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Send it over the socket, then save it" | Save first, then acknowledge |
| "Order by timestamp" | A sequence number per conversation |
| "Redis pub/sub delivers it" | It is a hint, and history repairs losses |
| "Kafka topic per user" | Millions of mailboxes are better as database rows and a registry |
| "Exactly-once delivery" | Retries plus deduplication by ID |
| "Clients will notice a gap" | Not for the last message, so sync on reconnect and heartbeat |

**How deep to go:** with one to two years of experience, gateways, store-before-ack and offline sync make a strong answer. Senior candidates are expected to raise ordering, duplicate sends and reconnect storms.

## 60-second recall

- **Connections:** WebSocket gateways, about 100K each, 100 gateways.
- **Send:** number, persist, ack, publish.
- **Order:** per conversation, one owner, conditional write.
- **Retry:** same `clientMessageId`, same result.
- **Recovery:** fetch after the last sequence you have.
- **Offline:** push as a nudge only.
- **Media:** direct to object storage.

:::depth Senior | End-to-end encryption changes the features | The server can route messages but can no longer read them.
Each device publishes public keys to a directory. The sender fetches them and sets up a session with every recipient device, following a protocol such as Signal's. Do not invent your own.

Note "device", not "user". A message to someone with three devices is encrypted three times, and your own other devices need copies too.

Server-side search and content moderation are gone, so search moves to the device and abuse handling relies on user reports. A new device cannot read old history unless it is restored from an encrypted backup or another device.

In groups, encrypting each message for hundreds of devices is too slow. Instead each sender hands members its own sender key over the one-to-one sessions and encrypts each message once with it. Those keys must be replaced when someone leaves, or the person who left could read what follows.

The server still sees who talks to whom, when and how often. Say that, because "encrypted" does not mean "private in every way". The directory is also a point of trust, so clients should show a warning when someone's key changes.
:::

:::depth Senior | Uploading media | The chat path should only ever see a small reference.
The client asks for a signed upload URL, uploads in parts so a dropped connection resumes, then sends a message containing the object key, size and checksum. With encryption, it encrypts the file first and puts the file key inside the encrypted message.

A tiny thumbnail, a few kilobytes, can travel inside the message, so the chat renders at once while the full file downloads.

Downloads need their own authorisation, because a guessable or permanent URL leaks private photos. Issue short-lived URLs after checking the requester is a member of that conversation.

Forwarding should copy the reference, not the bytes. That means a file can have many messages pointing at it, so delete it only when none remain. Sweep away uploads that no message ever referenced after a day or so.

The full pattern is in [large payload lifecycle](/system-design/playbooks/large-payload-lifecycle).
:::

:::depth Senior | Push notifications without noise | A push is a nudge, never the delivery.
APNs and FCM may delay, merge or drop notifications, so the app always fetches the message from history when it opens.

Send a push only when no device of the user is actively showing that conversation. A collapse key per conversation turns 30 messages into one notification that updates, instead of 30 buzzes.

Wait a second or two before pushing. If a device acknowledges delivery in that time, cancel the push.

With end-to-end encryption the server cannot write "Ben: see you at 6". Either send a generic notification, or send the ciphertext so the app can decrypt it on the device before showing it, within the small payload limit.

Respect mutes at the server, not only in the app, so muted groups cost no pushes. After a regional outage, millions of queued pushes are due at once. Collapse them, send direct messages before group messages, and obey the provider's throttling. More in the [notification system](/system-design/problems/05-notification-system).
:::

:::depth Staff | Sequencer failover in more detail | Ownership is a lease, and leases need fencing.
Each conversation partition has an owner holding a lease with an increasing epoch. A new owner reads the highest stored sequence before issuing numbers.

A conditional write per message is safe but costs extra replica round trips at 58,000 messages a second. The cheaper option is to have the storage layer reject writes carrying an old epoch, which needs a store that checks it atomically with the write.

The third option is a replicated log per partition, using consensus, where the position in the log is the order. It removes the race entirely and costs you that machinery to run.

Note what a lease alone does not do. An owner paused past its lease can wake and write. Only a check at the storage layer stops it. Say which mechanism you are relying on. See [control plane and fencing](/system-design/playbooks/control-plane-and-fencing).

Failover time is mostly detection. Shorter leases recover faster and cause more false takeovers.
:::

:::depth Staff | Users on different continents | One conversation needs one place that orders it.
Give each conversation a home region that assigns its numbers. Members elsewhere pay a cross-region trip on send, perhaps 100 to 200 ms, and their local gateways fan out quickly once the message arrives. Choose the home from where most members are.

The sender's app should show the message at once with a pending mark, so the wait is invisible.

Handing out separate number ranges to each region looks faster but does not give one order: a message numbered 500 in one region can be sent before message 100 in another.

Moving a conversation's home must stop the old owner before the new one starts, using the same epoch as any failover.

If the home region is lost, you choose between waiting, which keeps one order, and promoting a standby with asynchronous copies, which can lose the last seconds of acknowledged messages. State which one you promised.
:::
