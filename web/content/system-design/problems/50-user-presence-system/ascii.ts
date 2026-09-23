export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                 CLIENT  (mobile / desktop / web)                                 │
│                                                                                                  │
│  Heartbeat and activity logic                                                                    │
│  ┌────────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ • Connect or resume → open WebSocket, register device, send first heartbeat                │  │
│  │ • Every 30s → heartbeat {device_id, connection_id, activity_state}                         │  │
│  │ • Inactive for 5 min → report activityState = idle                                         │  │
│  │ • Graceful close → best-effort close signal only                                           │  │
│  │ • Force kill or abrupt loss → no event at all, so the server TTL decides                   │  │
│  │ • Server receipt time is authoritative for lease refresh and expiry                        │  │
│  └────────────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                                  │
│  Receiving presence updates                                                                      │
│  ┌────────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ • Subscribe only to contacts currently visible or in an open chat                          │  │
│  │ • Re-subscribe as the viewport or active conversation changes                              │  │
│  │ • Updates arrive on the existing WebSocket connection                                      │  │
│  │ • Each update carries {status, revision, timestamp}                                        │  │
│  │ • Apply only a greater revision, and refresh from Redis on a detected gap                  │  │
│  └────────────────────────────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────┬─────────────────────────────────────────────────┘
                                                 │ WebSocket (persistent connection)
                                                 ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                    WEBSOCKET GATEWAY CLUSTER                                     │
│                                                                                                  │
│  ┌──────────────────┐    ┌──────────────────┐    ┌──────────────────┐    ┌──────────────────┐    │
│  │ WS Srv 1         │    │ WS Srv 2         │    │ WS Srv 3         │    │ WS Srv N         │    │
│  │ ~100K conn*      │    │ ~100K conn*      │    │ ~100K conn*      │    │ ~100K conn*      │    │
│  └──────────────────┘    └──────────────────┘    └──────────────────┘    └──────────────────┘    │
│                                                                                                  │
│  Local connection map:  (user_id, device_id) → active WebSocket connection                       │
│                                                                                                  │
│  Connection routing registry (Redis):                                                            │
│    ws_location:{uid}:{device_id} → {server_id, device_type, connection_id}                       │
│    • Written on connect, refreshed on every heartbeat                                            │
│    • Disconnect deletes it only if connection_id still matches                                   │
│    • TTL 60s clears stale locations after a gateway crash                                        │
│                                                                                                  │
│  * Illustrative connection density assumption                                                    │
└──────────────┬─────────────────────────────────┬─────────────────────────────────┬───────────────┘
               │                                 │                                 │
               ▼                                 ▼                                 ▼
┌──────────────────────────────┐  ┌──────────────────────────────┐  ┌──────────────────────────────┐
│ Heartbeat Processor          │  │ Presence Query Service       │  │ Subscription Manager         │
│                              │  │                              │  │                              │
│ • ~6.7M heartbeats/s         │  │ • Batch API, ≤ 50 user_ids   │  │ • Tracks active observers    │
│ • Refresh device lease       │  │   per call, pipelined        │  │ • subscribe → ZADD           │
│ • Refresh ws_location        │  │ • Privacy + block checks     │  │   presence_subs:{target}     │
│ • Recompute account state    │  │   before every read          │  │ • score = refresh time       │
│   only when it changes       │  │ • p99 < 50 ms for 50 users   │  │ • Stale members pruned       │
│ • Bump revision on change    │  │ • Redis miss or outage       │  │   by score                   │
│ • Expiry events + repair     │  │   → status unknown           │  │ • Status change → fan out    │
│   sweep for missed expiry    │  │                              │  │   to active subscribers      │
└──────────────┬───────────────┘  └──────────────┬───────────────┘  └──────────────┬───────────────┘
               │                                 │                                 │
               └─────────────────────────────────┼─────────────────────────────────┘
                                                 ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                          REDIS CLUSTER                                           │
│                                                                                                  │
│  Sharded by {uid}. The 20+ shard figure is an illustrative capacity target.                      │
│  Keys touched by one Lua script share the {uid} hash tag, so they land on one slot.              │
│                                                                                                  │
│  ┌────────────────────────────────────────────┐  ┌────────────────────────────────────────────┐  │
│  │ Per-Device Presence Lease                  │  │ Registered Devices                         │  │
│  │                                            │  │                                            │  │
│  │ presence:{uid}:{device_id} = online | away │  │ user_devices:{uid} = SET {device_id, ...}  │  │
│  │ TTL 60s base, or 75-90s hardened mobile    │  │ Written on connect                         │  │
│  │ Refreshed by SETEX on each heartbeat       │  │ Repair drops IDs whose lease key is gone   │  │
│  └────────────────────────────────────────────┘  └────────────────────────────────────────────┘  │
│                                                                                                  │
│  ┌────────────────────────────────────────────┐  ┌────────────────────────────────────────────┐  │
│  │ Derived Account Presence                   │  │ Presence Subscriptions                     │  │
│  │                                            │  │                                            │  │
│  │ presence:{uid} = {status, last_active,     │  │ presence_subs:{uid} = ZSET                 │  │
│  │                   revision}                │  │ member = subscriber_id                     │  │
│  │ online   if any device is online           │  │ score  = last refresh timestamp            │  │
│  │ away     if devices remain, none online    │  │ Pruned by score to bound membership        │  │
│  │ offline  only when no device key remains   │  │                                            │  │
│  └────────────────────────────────────────────┘  └────────────────────────────────────────────┘  │
│                                                                                                  │
│  ┌────────────────────────────────────────────┐  ┌────────────────────────────────────────────┐  │
│  │ WebSocket Location                         │  │ Privacy + Relationship Cache               │  │
│  │                                            │  │                                            │  │
│  │ ws_location:{uid}:{device_id} = HASH       │  │ privacy:{uid} = rules + version            │  │
│  │ {server_id, device_type, connection_id}    │  │ presence_hidden:{uid} = SET blocked ids    │  │
│  │ TTL 60s, refreshed by heartbeat            │  │ Durable source of truth lives elsewhere    │  │
│  └────────────────────────────────────────────┘  └────────────────────────────────────────────┘  │
│                                                                                                  │
│  ┌────────────────────────────────────────────┐  ┌────────────────────────────────────────────┐  │
│  │ Typing Indicator                           │  │ Expiry Detection                           │  │
│  │                                            │  │                                            │  │
│  │ typing:{conversation_id}:{uid} = 1, TTL 5s │  │ Expiry notifications are best effort       │  │
│  │ Client throttles to one signal per 3s      │  │ Periodic repair sweep reconciles misses    │  │
│  │ Ephemeral: never written to a database     │  │ Detector re-aggregates devices atomically  │  │
│  └────────────────────────────────────────────┘  └────────────────────────────────────────────┘  │
│                                                                                                  │
│  Capacity: ~6.7M heartbeats/s → ~13.4M baseline key refresh writes/s                             │
│            (device lease + ws_location both refreshed per heartbeat)                             │
│  Degraded read: return unknown rather than a misleading offline.                                 │
└────────────────────────────────────────────────┬─────────────────────────────────────────────────┘
                                                 │ account-level status change only
                                                 ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                  FAN-OUT / NOTIFICATION SERVICE                                  │
│                                                                                                  │
│  Trigger: account status change only (online / away / offline)                                   │
│                                                                                                  │
│  Volume:  2M changes/s x 500 friends       = 1B naive pushes/s                                   │
│           online-only filter               → ~100 recipients                                     │
│           open-chat filter                 → ~15 recipients ≈ 30M attempts/s                     │
│           coalescing                       → ~15 pushes per change (33x cut)                     │
│                                                                                                  │
│  1. ZRANGEBYSCORE presence_subs:{uid} <active_cutoff> +inf                                       │
│     and drop members scoring below the cutoff                                                    │
│  2. Re-check privacy and block rules before dispatch                                             │
│  3. For each active subscriber device:                                                           │
│       a. read ws_location:{subscriber}:{device_id}                                               │
│       b. deduplicate destinations per gateway                                                    │
│       c. publish to that gateway's Redis Pub/Sub channel                                         │
│       d. gateway pushes {userId, status, revision, timestamp} locally                            │
│  4. Coalesce for up to 5s, flushing earlier so network and processing                            │
│     time still fit inside the propagation SLO:                                                   │
│       {updates: [{uid:"alice", status:"offline", revision:43},                                   │
│                  {uid:"dave",  status:"online",  revision:91}]}                                  │
│                                                                                                  │
│  Pub/Sub is a latency optimization, not the source of truth. A missed push                       │
│  is repaired by re-reading current state from Redis.                                             │
│  Celebrity guard: >100K followers → rate limit + pull on view.                                   │
└────────────────────────────────────────────────┬─────────────────────────────────────────────────┘
                                                 │ online → offline transition (async)
                                                 ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                CASSANDRA  (PERSISTENT LAST SEEN)                                 │
│                                                                                                  │
│  Written only on the account-level online → offline transition:                                  │
│    UPSERT last_seen (user_id, last_active, last_active_device,                                   │
│                      transition_revision)                                                        │
│                                                                                                  │
│  • Asynchronous, off the heartbeat path                                                          │
│  • transition_revision stops a delayed worker overwriting newer state                            │
│  • The expiry detector or a durable queue supplies the transition when                           │
│    stronger delivery guarantees are needed                                                       │
│                                                                                                  │
│  Offline read path:                                                                              │
│    no active device key in Redis → SELECT last_active FROM last_seen                             │
│    → privacy check → return a raw UTC timestamp, which the client localizes                      │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘

MULTI-REGION
────────────────────────────────────────────────────────────────────────────────────────────────────
• Repeat the gateway + Redis stack per region while keeping connection registries region-local.
• Cross-region presence: regional fan out, pull on chat open, or optional gossip.
• Scope the 5s propagation SLO to the region unless the product needs a global SLO.

DETECTION VS PROPAGATION BUDGETS
────────────────────────────────────────────────────────────────────────────────────────────────────
• 30s heartbeat + 60s TTL bounds abrupt-disconnect detection at roughly 60s after the
  last successful heartbeat, plus expiry processing and scheduling delay.
• The optional 75-90s mobile TTL profile raises that bound.
• The 5s SLO applies only after a status change has been detected.
`;