export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                           Clients                                    │
│                                                                      │
│  ┌─────────────────┐              ┌─────────────────┐                │
│  │ Search Nearby   │              │ Nearby Friends  │                │
│  │ Businesses      │              │ (Real-Time)     │                │
│  │ (REST)          │              │ (WebSocket)     │                │
│  └────────┬────────┘              └────────┬────────┘                │
└───────────┼────────────────────────────────┼─────────────────────────┘
            │                                │
┌───────────▼────────────────────────────────▼─────────────────────────┐
│                         API Gateway                                  │
│  Auth, rate limiting, geo-routing                                    │
└───────────┬────────────────────────────────┬─────────────────────────┘
            │                                │
┌───────────▼──────────┐          ┌──────────▼───────────────┐
│  Proximity Search    │          │  Nearby Friends          │
│  Service             │          │  Service (Real-Time)     │
│                      │          │                          │
│  1. Parse lat/lng    │          │  • WebSocket per user    │
│  2. Compute GeoHash  │          │  • Receive location      │
│  3. Query QuadTree   │          │    updates every 4s      │
│     or Redis Geo     │          │  • Query friends' locs   │
│  4. Filter by radius │          │  • Push nearby list      │
│  5. Enrich from cache│          │                          │
└───────┬──────┬───────┘          └──────┬─────┬─────────────┘
        │      │                         │     │
        │      │                    ┌────▼─────▼─────┐
        │      │                    │  Redis Geo     │
        │      │                    │  (User Locs)   │
        │      │                    │                │
        │      │                    │  GEOADD        │
        │      │                    │  user_locations│
        │      │                    │  {lng} {lat}   │
        │      │                    │  {user_id}     │
        │      │                    └────────────────┘
        │      │
┌───────▼──────┴───────┐
│  Geospatial Index    │
│                      │
│  Option A: In-Memory │       ┌────────────────────┐
│  QuadTree Servers    │       │  Redis             │
│  (replicated, each   │       │  (Business Cache)  │
│   holds full tree:   │       │                    │
│   200M biz × 32B     │       │  biz:{id} → Hash   │
│   = 6.4 GB per node) │       │  { name, category, │
│                      │       │    lat, lng,       │
│  Option B: Redis     │       │    rating, ... }   │
│  GeoIndex            │       │  TTL: 3600         │
│  GEOADD businesses:  │       └────────────────────┘
│  {category}          │
│  {lng} {lat} {biz_id}│
│  GEORADIUS 5km       │
└──────────┬───────────┘
           │
┌──────────▼────────────┐
│  MySQL                │
│  (Business Listings)  │
│                       │
│  Source of truth for  │
│  all business data.   │
│  QuadTree rebuilt     │
│  from MySQL nightly.  │
│  Incremental updates  │
│  via Kafka CDC.       │
└───────────────────────┘
`;
