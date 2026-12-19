export const architectureAscii = `
┌───────────────────────────────────────────────────────────────────────────────────────┐
│                                      CLIENTS                                          │
│                                                                                       │
│  ┌───────────────────────┐                  ┌──────────────────────────────────────┐  │
│  │ Search Nearby         │                  │ Nearby Friends                       │  │
│  │ Businesses (REST)     │                  │ (WebSocket, ping every 4 s)          │  │
│  └───────────┬───────────┘                  └──────────────────┬───────────────────┘  │
└──────────────┼─────────────────────────────────────────────────┼──────────────────────┘
               │                                                 │
┌──────────────▼─────────────────────────────────────────────────▼──────────────────────┐
│                                   API GATEWAY                                         │
│                          Auth, rate limiting, geo routing                             │
└──────────────┬─────────────────────────────────────────────────┬──────────────────────┘
               │                                                 │
      ┌────────▼──────────────────┐                    ┌─────────▼────────────────────┐
      │ Proximity Search Service  │                    │ Nearby Friends Gateway       │
      │ (16 servers, ~1 ms CPU    │                    │ (stateful, 4 s refresh)      │
      │  per query)               │                    │                              │
      │ 1. Parse lat/lng/radius   │                    │ • Keeps last prefix and the  │
      │ 2. Pick GeoHash length    │                    │   friend set per session     │
      │    from the radius        │                    │ • Ping: one Lua call, add    │
      │ 3. Home cell + 8 neighbors│                    │   to new prefix, then        │
      │    or the covering set    │                    │   remove from the old one    │
      │ 4. Category + text filter │                    │ • Query prefix keys, no      │
      │ 5. Haversine exact filter │                    │   COUNT cut, then friend     │
      │ 6. Score, sort, page of 20│                    │   set intersection           │
      │ 7. Hydrate: local cache,  │                    │ • Push nearby friends        │
      │    Redis, then MySQL      │                    │ • Distance rounded to 100 m  │
      └───────────┬───────────────┘                    └─────────────┬────────────────┘
                  │                                                  │
      ┌───────────▼──────────────────────┐               ┌───────────▼─────────────────┐
      │ In-memory GeoHash index          │               │ Redis GEO, ~50 primaries    │
      │ (full regional copy per server)  │               │ + 2 read replicas each      │
      │                                  │               │                             │
      │ • Sorted 32 B entries by         │               │ geo:{9q8y} (length 4 prefix)│
      │   category + 8 char geohash      │               │ geo_expiry:{9q8y}           │
      │ • 6.4 GB for all 200M businesses │               │                             │
      │ • 9 cells if radius <= shorter   │               │ 50K pings/s per primary     │
      │   cell edge, else covering set   │               │ 15 s expiry, 1 s sweeper    │
      │ • 5 km at length 5: up to 16     │               │ Hot key splits into its 32  │
      │   cells, ~2,300 fetched, ~590    │               │ length 5 children           │
      │   inside the circle              │               │                             │
      │ Alternative: in-memory QuadTree  │               └─────────────────────────────┘
      └──────────────┬───────────────────┘
                     │ profile hydration (20 per query)
                     ▼
      ┌──────────────────────────────┐
      │ Redis Business Cache         │
      │                              │
      │ biz:{business_id}            │
      │ Hash: name, category, lat,   │
      │ lng, avg_rating, review_count│
      │ TTL: 3600s, ~8 nodes         │
      └──────────────┬───────────────┘
                     │ cache miss
                     ▼
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              MYSQL SOURCE OF TRUTH                                     │
│                                                                                        │
│ • Businesses + metadata + 8 char geohash (200M rows, 200 GB)                           │
│ • Reviews + rating_sum + review_count + avg_rating                                     │
│ • Business lifecycle / is_active                                                       │
│ • Primary plus multi-AZ read replicas                                                  │
└──────────────────────────────────────┬─────────────────────────────────────────────────┘
                                       │
                                       │ Debezium CDC (~12 events/s)
                                       ▼
                              ┌──────────────────────┐
                              │       Kafka          │
                              │   business-changes   │
                              │   16 partitions      │
                              │                      │
                              │ RF = 3               │
                              │ min ISR = 2          │
                              └──────────┬───────────┘
                                         │
                           ┌─────────────┴─────────────┐
                           │                           │
                           ▼                           ▼
                ┌──────────────────────┐    ┌────────────────────────┐
                │ Index updater on     │    │ Redis cache            │
                │ every search server  │    │ invalidation           │
                │ (own consumer group) │    │                        │
                │ • INSERT: add entry  │    │  Invalidate biz:{id}   │
                │ • MOVE: old cell to  │    │  on relevant changes   │
                │   new cell           │    └────────────────────────┘
                │ • UPDATE: refresh    │
                │ • DELETE: remove     │
                └──────────────────────┘

Business search:
GeoHash cells -> category/text filter -> Haversine -> score -> hydrate (cache, Redis, MySQL)

Nearby Friends:
WebSocket ping -> Redis GEO prefix key -> candidates -> friend-set intersection -> rounded distances

Index rebuild (nightly, ~5 min):
MySQL snapshot + CDC position -> build replacement index -> replay CDC -> swap
`;
