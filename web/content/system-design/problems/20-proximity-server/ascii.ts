export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────────────────┐
│                                      CLIENTS                                          │
│                                                                                       │
│  ┌───────────────────────┐                  ┌──────────────────────────────────────┐  │
│  │ Search Nearby         │                  │ Nearby Friends                       │  │
│  │ Businesses (REST)     │                  │ (WebSocket, real time)               │  │
│  └───────────┬───────────┘                  └──────────────────┬───────────────────┘  │
└──────────────┼─────────────────────────────────────────────────┼──────────────────────┘
               │                                                 │
┌──────────────▼─────────────────────────────────────────────────▼──────────────────────┐
│                                   API GATEWAY                                         │
│                          Auth, rate limiting, geo routing                             │
└──────────────┬─────────────────────────────────────────────────┬──────────────────────┘
               │                                                 │
      ┌────────▼──────────────────┐                    ┌─────────▼────────────────────┐
      │ Proximity Search Service  │                    │ Nearby Friends Service       │
      │                           │                    │                              │
      │ 1. Parse lat/lng/radius   │                    │ • Persistent WebSocket       │
      │ 2. Compute GeoHash        │                    │ • Receive location every 4s  │
      │ 3. Find covering cells    │                    │ • Write regional Redis GEO   │
      │ 4. Query GeoHash index    │                    │   by city + GeoHash prefix   │
      │ 5. Category + text filter │                    │ • Query nearby candidates    │
      │ 6. Haversine exact filter │                    │ • Intersect friend set       │
      │ 7. Rank results           │                    │ • Push nearby results        │
      │ 8. Redis → MySQL hydrate  │                    │ • 15s expiry + disconnect    │
      │    on cache miss          │                    │   cleanup                    │
      └───────────┬───────────────┘                    └─────────────┬────────────────┘
                  │                                                  │
                  │                                                  │
      ┌───────────▼──────────────────────┐               ┌───────────▼─────────────────┐
      │ Production GeoHash Index         │               │ Regional Redis GEO          │
      │ (dedicated search servers)       │               │                             │
      │                                  │               │ city + GeoHash prefix       │
      │ • Compact business_id +          │               │ spatial shards              │
      │   coordinates + searchable data  │               │                             │
      │ • Radius dependent covering      │               │ GEOADD / GEOSEARCH          │
      │   cells                          │               │ 15s expiry index            │
      │ • 9 cells for common 5 km case   │               │ stale member cleanup        │
      │ • Larger radii use full covering │               │                             │
      │   cell set                       │               │ Candidate locations are     │
      │ • Exact Haversine second pass    │               │ intersected with the user's │
      │ • ~6.4 GB compact entries/full   │               │ friend set                  │
      │   replica for 200M businesses    │               └──────────────┬──────────────┘
      │                                  │                              │
      │ Alternative: in memory QuadTree  │                              │
      │ for highly uneven density        │                              │
      └──────────────┬───────────────────┘                              │
                     │                                                  │
                     │ business metadata                                │ friend membership
                     │ hydration                                        │
                     ▼                                                  ▼
      ┌──────────────────────────────┐                    ┌──────────────────────────────┐
      │ Redis Business Cache         │                    │ Friend Set / Membership      │
      │                              │                    │                              │
      │ biz:{business_id}            │                    │ Used to filter spatial       │
      │ Hash: name, category, lat,   │                    │ candidates to actual friends │
      │ lng, avg_rating, review_count│                    │                              │
      │ TTL: 3600s                   │                    └──────────────────────────────┘
      └──────────────┬───────────────┘
                     │ cache miss
                     ▼
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              MYSQL SOURCE OF TRUTH                                     │
│                                                                                        │
│ • Businesses + metadata + GeoHash                                                      │
│ • Reviews + rating_sum + review_count + avg_rating                                     │
│ • Business lifecycle / is_active                                                       │
│ • Durable business records                                                             │
│ • Reviews co-located with business_id shard                                            │
└──────────────────────────────────────┬─────────────────────────────────────────────────┘
                                       │
                                       │ Debezium CDC
                                       ▼
                              ┌──────────────────────┐
                              │       Kafka          │
                              │   business-changes   │
                              │                      │
                              │ • INSERT             │
                              │ • UPDATE             │
                              │ • DELETE             │
                              │                      │
                              │ RF = 3               │
                              │ min ISR = 2          │
                              └──────────┬───────────┘
                                         │
                           ┌─────────────┴─────────────┐
                           │                           │
                           ▼                           ▼
                ┌──────────────────────┐    ┌────────────────────────┐
                │ GeoHash Index        │    │ Redis Business Cache   │
                │ Updater              │    │ Invalidation           │
                │                      │    │                        │
                │ • INSERT → add cell  │    │  Invalidate biz:{id}   │
                │ • UPDATE → move      │    │  on relevant changes   │
                │   old cell → new     │    │                        │
                │ • metadata refresh   │    └────────────────────────┘
                │ • DELETE → remove    │
                │   from cell          │
                └──────────────────────┘

Business search:
GeoHash Index → candidate filtering → Haversine → ranking → Redis/MySQL hydration

Nearby Friends:
WebSocket → regional Redis GEO → spatial candidates → friend-set intersection → results

Production GeoHash rebuild:
MySQL consistent snapshot + CDC position → build replacement index → replay CDC → cut over
`;
