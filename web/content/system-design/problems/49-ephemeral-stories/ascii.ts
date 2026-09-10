export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                       CLIENT (Mobile App)                                        │
│                                                                                                  │
│  ┌────────────────────────────┐  ┌────────────────────────────┐  ┌────────────────────────────┐  │
│  │ Story Tray                 │  │ Camera / Upload            │  │ Story Viewer               │  │
│  │                            │  │                            │  │                            │  │
│  │ • Ranked rings             │  │ • Capture + edit           │  │ • Full screen playback     │  │
│  │ • Unviewed indicators      │  │ • Choose audience          │  │ • Auto advance             │  │
│  │ • Pull to refresh          │  │ • Publish                  │  │ • Pre-fetch next 3         │  │
│  │                            │  │                            │  │ • Short-lived view session │  │
│  └─────────────┬──────────────┘  └──────────────┬─────────────┘  └─────────────┬──────────────┘  │
└────────────────┼────────────────────────────────┼──────────────────────────────┼─────────────────┘
                 │                                │                              │
                 └────────────────────────────────┼──────────────────────────────┘
                                                  │ HTTPS
                                                  ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                           API GATEWAY                                            │
│                                                                                                  │
│  Auth  •  rate limits  •  routing  •  request validation                                         │
│  Scenario: 500M stories/day  •  10B views/day  •  200K peak view req/s                           │
└───────────────┬─────────────────────────────────┬─────────────────────────────────┬──────────────┘
                │                                 │                                 │
                ▼                                 ▼                                 ▼
┌──────────────────────────────┐  ┌──────────────────────────────┐  ┌──────────────────────────────┐
│ Story Tray Service           │  │ Story Lifecycle Service      │  │ View / Reaction APIs         │
│                              │  │                              │  │                              │
│ • Ranked tray assembly       │  │ • Issue signed staging URL   │  │ • Authorize playback         │
│ • tray:{user_id} cache, 5m   │  │ • Verify owner, type, size   │  │ • Issue view session         │
│ • Unviewed ring state        │  │ • Finalize / soft delete     │  │ • Accept view beacon         │
│ • Celebrity pull on read     │  │ • Highlight copy + verify    │  │ • Accept reaction            │
│                              │  │                              │  │ • Author-only viewer list    │
└──────────────────────────────┘  └───────────────┬──────────────┘  └───────────────┬──────────────┘
                                                  │                                 │
                                                  ▼                                 │
                      ┌──────────────────────────────────────────────────────┐      │
                      │           STORY CREATION / MEDIA PIPELINE            │      │
                      │                                                      │      │
                      │ 1. Client PUT → S3 staging object                    │      │
                      │ 2. Cassandra row written, status=processing          │      │
                      │ 3. Cassandra CDC → Kafka story-uploaded              │      │
                      │ 4. Transcode variants + automated moderation         │      │
                      │ 5. Persist status=ready or status=failed             │      │
                      │ 6. CDC → Kafka story-ready only after success        │      │
                      │ 7. Retry ×3 → story-uploaded-dlq, status=failed      │      │
                      │                                                      │      │
                      │ Staging lifecycle reclaims abandoned uploads (~6h)   │      │
                      └───────────────────────────┬──────────────────────────┘      │
                                                  │                                 │
                                                  ▼                                 ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                       KAFKA EVENT BACKBONE                                       │
│                                                                                                  │
│  story-uploaded     → media processing                 (64 parts, key author_id)                 │
│  story-ready        → tray fan-out + CDN pre-warm      (64 parts, key author_id)                 │
│  story-viewed       → view tracker                     (64 parts, key viewer_id)                 │
│  story-reacted      → reaction tracker                 (32 parts, key reactor_id)                │
│  story-expired      → derived-state invalidation       (64 parts, key author_id)                 │
│  story-invalidated  → tray + audience cache refresh    (64 parts, key author_id)                 │
│                                                                                                  │
│  Retention 48h, replication factor 3                                                             │
└────────────────────────┬─────────────────────────────────────────────────┬───────────────────────┘
                         │                                                 │
                         ▼                                                 ▼
  ┌────────────────────────────────────────────┐    ┌────────────────────────────────────────────┐
  │            STORY-READY HANDOFF             │    │              ASYNC CONSUMERS               │
  │                                            │    │                                            │
  │ • ZADD active_stories:{shard}              │    │ • View tracker → bucketed Cassandra        │
  │   score = expires_at, 256 shards           │    │ • Reaction tracker + notifications         │
  │ • Insert bucketed story_expiry_queue row   │    │ • Expiry worker → story-expired            │
  │ • Invalidate follower tray caches          │    │ • Invalidation tracker → cache refresh     │
  │ • CDN pre-warm PoPs (>100K followers)      │    │ • Analytics                                │
  └──────────────────────┬─────────────────────┘    └──────────────────────┬─────────────────────┘
                         │                                                 │
                         └────────────────────────┬────────────────────────┘
                                                  ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                        STORY DISTRIBUTION                                        │
│                                                                                                  │
│  story-ready                                                                                     │
│       │                                                                                          │
│       ├── Standard account (< 10K followers, illustrative cutoff)                                │
│       │      └── invalidate follower tray caches and rebuild on the next miss                    │
│       │                                                                                          │
│       └── High-follower / celebrity account                                                      │
│              └── skip the write fan-out and resolve active state on read                         │
│                                                                                                  │
│  Expiry / invalidation                                                                           │
│    • Durable expiry queue → expiry worker → story-expired                                        │
│    • Manual delete or audience change → story-invalidated                                        │
│    • Remove only the affected story, dropping the author from active_stories                     │
│      only when no active story remains                                                           │
└─────────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                                  ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                           STORY TRAY READ PATH   (Story Tray Service)                            │
│                                                                                                  │
│  1. Get followed accounts from the Social Graph service                                          │
│  2. Read tray:{user_id}, and on a miss, rebuild candidates from follows                          │
│  3. Celebrity authors resolved from active_stories:{shard}, with standard from cache             │
│  4. Check story_viewed:{viewer}:{author} for unviewed ring state                                 │
│  5. Score = interaction × recency × unviewed × close_friend − fatigue                            │
│  6. Authorize current audience, filtering status, is_deleted, and expires_at                     │
│  7. Return the first 20 authors with metadata                                                    │
│  8. Cache tray:{user_id} for 5 minutes          (p99 target < 300 ms)                            │
└─────────────────────────────┬─────────────────────────────────────────┬──────────────────────────┘
                              │                                         │
                              ▼                                         ▼
          ┌──────────────────────────────────────┐  ┌──────────────────────────────────────┐
          │         Social Graph Service         │  │     Close Friends Authorization      │
          │                                      │  │                                      │
          │ • Followed accounts                  │  │ • MySQL: durable membership          │
          │ • Relationship source of truth       │  │ • Redis: versioned auth cache        │
          │                                      │  │ • Fail closed on version mismatch    │
          └──────────────────────────────────────┘  └──────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                       VIEW / REACTION PATH                                       │
│                                                                                                  │
│  View story                                                                                      │
│    → verify status=ready, not deleted, expires_at, audience                                      │
│    → issue a short-lived view_session_id                                                         │
│    → return a signed CDN URL expiring no later than expires_at                                   │
│    → publish story-viewed (event_id + view_session_id) to Kafka                                  │
│                                                                                                  │
│  View tracker                                                                                    │
│    → validate the view session, then dedupe on (story_id, viewer_id)                             │
│    → viewer_bucket = hash(viewer_id) % 256, durable Cassandra write                              │
│    → commit the Kafka offset only after the durable write succeeds                               │
│    → update story_viewed ZSET and the 32 sharded view counters                                   │
│                                                                                                  │
│  Viewer list (author only)                                                                       │
│    → ownership check, then query 256 buckets with bounded parallelism                            │
│    → merge bucket-local pages behind an opaque cursor (no global order)                          │
│                                                                                                  │
│  Reaction                                                                                        │
│    → validate active story + audience, upsert by (story_id, reactor_id)                          │
│    → notify the author only after the durable reaction write                                     │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                           DATA STORES                                            │
│                                                                                                  │
│  ┌────────────────────────────┐  ┌────────────────────────────┐  ┌────────────────────────────┐  │
│  │ S3 + CDN                   │  │ Cassandra                  │  │ Redis  (derived only)      │  │
│  │                            │  │                            │  │                            │  │
│  │ • Staging (~6h lifecycle)  │  │ • stories (TTL→expires_at) │  │ • active_stories:{shard}   │  │
│  │ • Processed variants       │  │ • story_viewers, 256 bkts  │  │   ZSET, 256 shards         │  │
│  │ • Edge cache + pre-warm    │  │ • story_reactions, 256 bkts│  │ • tray:{user_id}, 5m TTL   │  │
│  │ • Highlights: permanent    │  │ • story_expiry_queue ×256  │  │ • story_viewed:{v}:{a} 48h │  │
│  │ • Lifecycle delete ≥ 24h   │  │ • expires_at authoritative │  │ • story_views:{s}:{b} 48h  │  │
│  │ • Origin shield, fetch cap │  │ • TWCS reclaims expired    │  │   32 counter shards        │  │
│  │ • Signed URL ≤ expires_at  │  │ • CDC feeds Kafka          │  │ • versioned audience cache │  │
│  └────────────────────────────┘  └────────────────────────────┘  └────────────────────────────┘  │
│                                                                                                  │
│  ┌────────────────────────────────────────────┐  ┌────────────────────────────────────────────┐  │
│  │ MySQL                                      │  │ Kafka                                      │  │
│  │                                            │  │                                            │  │
│  │ • close_friends: source of truth           │  │ • 6 topics, 48h retention, RF 3            │  │
│  │ • close_friends_membership_version         │  │ • story-uploaded-dlq for poison media      │  │
│  │ • Relational metadata                      │  │ • Replay rebuilds derived Redis state      │  │
│  └────────────────────────────────────────────┘  └────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘

EXPIRY MODEL
────────────────────────────────────────────────────────────────────────────────────────────────────
Logical access:  expires_at <= now → reject on every serving path
Cassandra:       per-write TTL equal to the remaining lifetime, so TWCS reclaims later
S3:              lifecycle eligible after 24h → physical deletion is asynchronous
Redis:           derived entries expire or are pruned by expires_at
Recovery:        expiry queue + sweeper rebuild derived state when an event is missed
Highlights:      copy to permanent storage and verify before the original expires
`;