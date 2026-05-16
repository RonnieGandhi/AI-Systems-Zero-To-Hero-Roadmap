export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                   Client (Mobile/Desktop/Web)                          │
│                                                                        │
│  Heartbeat Logic:                                                      │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ • App open → send {type: "status", status: "online"}             │  │
│  │ • Every 30s (desktop) / 60s (mobile) → ping frame heartbeat      │  │
│  │ • App background → send {type: "status", status: "away"}         │  │
│  │ • App close → send {type: "status", status: "offline"}           │  │
│  │ • Force kill → no event sent → server TTL handles it (60-120s)   │  │
│  │ • 5 min no touch/scroll → client sends "away" automatically      │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                        │
│  Receive Presence Updates:                                             │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │ • Only subscribe for friends currently visible on screen         │  │
│  │   (chat list, conversation header, friend list)                  │  │
│  │ • On navigate to chat with Bob → subscribe to Bob's presence     │  │
│  │ • On navigate away → unsubscribe from Bob                        │  │
│  │ • Updates received via existing WebSocket connection             │  │
│  └──────────────────────────────────────────────────────────────────┘  │
└───────────────────────┬────────────────────────────────────────────────┘
                        │ WebSocket (persistent connection)
                        ▼
┌────────────────────────────────────────────────────────────────────────┐
│                  WebSocket Gateway Cluster                             │
│                                                                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐       ┌──────────┐           │
│  │ WS Srv 1 │  │ WS Srv 2 │  │ WS Srv 3 │  ...  │ WS Srv N │           │
│  │ 100K conn│  │ 100K conn│  │ 100K conn│       │ 100K conn│           │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘       └────┬─────┘           │
│       │             │             │                  │                 │
│  Each server maintains local connection map:                           │
│  { user_id → WebSocket_conn_reference }                                │
│                                                                        │
│  Connection routing (WHERE is user connected?):                        │
│  Redis Hash: ws_location:{user_id} → "ws-server-3:port"                │
│  Set on connect, deleted on disconnect                                 │
│  Used by Fan-Out Service to route presence pushes                      │
└───────────────────────┬────────────────────────────────────────────────┘
                        │
         ┌──────────────┼─────────────────────┐
         │              │                     │
  ┌──────▼──────┐ ┌─────▼───────┐  ┌──────────▼───────────┐
  │ Heartbeat   │ │ Presence    │  │ Subscription         │
  │ Processor   │ │ Query       │  │ Manager              │
  │             │ │ Service     │  │                      │
  │ Receives    │ │             │  │ Manages who is       │
  │ 6.7M pings  │ │ "Is Alice   │  │ subscribed to whose  │
  │ /sec        │ │  online?"   │  │ presence changes     │
  │             │ │             │  │                      │
  │ For each:   │ │ Batch API:  |  │ On subscribe:        │
  │ SET presence│ │ check 50    │  │ SADD presence_subs:  │
  │ :{uid}:     │ │ user_ids in │  │   {target} {subber}  │
  │ {device}    │ │ one call    │  │                      │
  │ "online"    │ │ (pipeline)  │  │ On unsubscribe:      │
  │ EX 60       │ │             │  │ SREM                 │
  │             │ │             │  │                      │
  │ Detect      │ │ Privacy     │  │ On target status     │
  │ status      │ │ filter:     │  │ change → notify only │
  │ CHANGE:     │ │ check perms │  │ subscribers          │
  │ was offline │ │ before      │  │                      │
  │ now online  │ │ returning   │  │ Cleanup: unsubscribe │
  │ → Kafka     │ │ presence    │  │ on WS disconnect     │
  │ event       │ │             │  │                      │
  └──────┬──────┘ └─────────────┘  └──────────────────────┘
         │
  ┌──────▼───────────────────────────────────────────────────────┐
  │                    Redis Cluster                             │
  │                                                              │
  │  ┌─────────────────────────────────────────────────────────┐ │
  │  │ Presence State (per user per device):                   │ │
  │  │   presence:{uid}:mobile  = "online"   TTL: 120s         │ │
  │  │   presence:{uid}:desktop = "online"   TTL: 60s          │ │
  │  │   presence:{uid}:web     = "away"     TTL: 60s          │ │
  │  └─────────────────────────────────────────────────────────┘ │
  │                                                              │
  │  ┌─────────────────────────────────────────────────────────┐ │
  │  │ Aggregated Status:                                      │ │
  │  │   presence_agg:{uid} = Hash {                           │ │
  │  │     status: "online",                                   │ │
  │  │     last_active: 1710412800,                            │ │
  │  │     devices: "mobile,desktop"                           │ │
  │  │   }  TTL: 120s                                          │ │
  │  └─────────────────────────────────────────────────────────┘ │
  │                                                              │
  │  ┌─────────────────────────────────────────────────────────┐ │
  │  │ Subscription Sets:                                      │ │
  │  │   presence_subs:{uid} = SET of user_ids wanting updates │ │
  │  │   Example: presence_subs:alice = {bob, carol}           │ │
  │  │   (Bob and Carol have Alice's chat open)                │ │
  │  └─────────────────────────────────────────────────────────┘ │
  │                                                              │
  │  ┌─────────────────────────────────────────────────────────┐ │
  │  │ WebSocket Location Routing:                             │ │
  │  │   ws_location:{uid} = "ws-server-3:8080"                │ │
  │  │   (Which WS server holds this user's connection)        │ │
  │  └─────────────────────────────────────────────────────────┘ │
  │                                                              │
  │  ┌─────────────────────────────────────────────────────────┐ │
  │  │ Typing Indicator (ephemeral):                           │ │
  │  │   typing:{conversation_id}:{uid} = "1"  TTL: 5s         │ │
  │  │   Auto-expires if user stops typing                     │ │
  │  └─────────────────────────────────────────────────────────┘ │
  └──────────────────────┬───────────────────────────────────────┘
                         │
  ┌──────────────────────▼────────────────────────────────────────┐
  │              Fan-Out / Notification Service                   │
  │                                                               │
  │  Triggered on status CHANGE (online↔offline, online↔away):    │
  │                                                               │
  │  1. Read subscribers: SMEMBERS presence_subs:{uid}            │
  │     → [bob, carol] (only users with chat/list open)           │
  │                                                               │
  │  2. For each subscriber:                                      │
  │     a. Read ws_location:{subscriber} → "ws-server-7:8080"     │
  │     b. Send inter-server message to ws-server-7:              │
  │        {type: "presence_update", user: uid, status: "offline"}│
  │     c. ws-server-7 pushes to subscriber's WebSocket           │
  │                                                               │
  │  3. Batching optimization:                                    │
  │     Collect all presence changes in 3-second window           │
  │     Send ONE message per subscriber with all changes:         │
  │     {updates: [{uid: "alice", status: "offline"},             │
  │                {uid: "dave", status: "online"}]}              │
  │                                                               │
  │  Inter-server communication:                                  │
  │     Option A: Redis Pub/Sub (channel per WS server)           │
  │     Option B: gRPC between WS servers (lower latency)         │
  │     Option C: Shared message bus (Kafka — but adds latency)   │
  │     Recommended: Redis Pub/Sub (already in stack)             │
  └───────────────────────────────────────────────────────────────┘

  ┌────────────────────────────────────────────────────────────────┐
  │              Cassandra (Persistent Last Seen)                  │
  │                                                                │
  │  On going offline → write last_active to Cassandra:            │
  │    INSERT INTO last_seen (user_id, last_active, device)        │
  │    VALUES (uid, now(), 'mobile');                              │
  │                                                                │
  │  Query: when user opens chat with someone who is offline       │
  │    SELECT last_active FROM last_seen WHERE user_id = ?         │
  │    → "Last seen today at 2:30 PM"                              │
  └────────────────────────────────────────────────────────────────┘
`;
