export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────┐
│                          API Layer                                    │
│  POST /follow    DELETE /unfollow    GET /followers    GET /following │
│  GET /mutual-friends    GET /suggestions                              │
└────────────────────────────┬──────────────────────────────────────────┘
                             │
                      ┌──────▼──────┐
                      │ Follow      │
                      │ Service     │
                      │ (Stateless) │
                      └──────┬──────┘
                             │
        ┌────────────────────┼────────────────────┐
        │                    │                    │
  ┌─────▼──────┐     ┌───────▼──────┐    ┌────────▼─────┐
  │  Write     │     │  Read Path   │    │ Count        │
  │  Path      │     │              │    │ Service      │
  │            │     │ Redis cache  │    │              │
  │ 1.Validate │     │ for hot users│    │ Redis INCR/  │
  │ 2.Write to │     │              │    │ DECR atomic  │
  │  Cassandra │     │ Cassandra    │    │              │
  │  (both     │     │ for cold     │    │ Hourly       │
  │   tables)  │     │ users        │    │ reconcile    │
  │ 3.Update   │     │              │    │ with DB      │
  │  Redis     │     │              │    │              │
  │ 4.INCR/DECR│     │              │    │              │
  │  count     │     │              │    │              │
  │ 5.Kafka    │     │              │    │              │
  │  event     │     │              │    │              │
  └─────┬──────┘     └──────────────┘    └──────────────┘
        │
   ┌────▼───────────────────────────────────────────────┐
   │              Kafka (follow-events)                 │
   │                                                    │
   │  Consumers:                                        │
   │  1. Feed Fan-Out: deliver new posts to followers   │
   │  2. Notification: "Alice followed you"             │
   │  3. Follow Suggestion: update mutual friend graphs │
   │  4. Analytics: follow/unfollow trends              │
   └────────────────────────────────────────────────────┘

┌───────────────────────────────────────────────────────────────────────┐
│                    Storage Architecture                               │
│                                                                       │
│  ┌───────────────────┐  ┌───────────────────┐  ┌────────────────────┐ │
│  │    Cassandra      │  │     Redis         │  │    MySQL (counts)  │ │
│  │                   │  │                   │  │                    │ │
│  │  following table  │  │  following:{uid}  │  │  user_counts table │ │
│  │  PK: (user_id,    │  │  = Sorted Set     │  │  follower_count    │ │
│  │      follows)     │  │  (hot users only) │  │  following_count   │ │
│  │                   │  │                   │  │                    │ │
│  │  followers table  │  │  followers:{uid}  │  │  Source of truth   │ │
│  │  PK: (user_id,    │  │  = Sorted Set     │  │  for counts        │ │
│  │      bucket,      │  │  (hot users only) │  │                    │ │
│  │      follower)    │  │                   │  │                    │ │
│  │                   │  │  is_following:    │  │                    │ │
│  │  is_following     │  │  {uid}:{target}   │  │                    │ │
│  │  PK: (follower,   │  │  = "1" (TTL 24h)  │  │                    │ │
│  │      followee)    │  │                   │  │                    │ │
│  └───────────────────┘  └───────────────────┘  └────────────────────┘ │
└───────────────────────────────────────────────────────────────────────┘
`;
