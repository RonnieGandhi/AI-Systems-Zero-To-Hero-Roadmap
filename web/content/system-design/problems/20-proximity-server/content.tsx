import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total businesses", calculation: "Given", value: "200M" },
  { metric: "Business metadata size", calculation: "Given (media stored in S3)", value: "1 KB" },
  { metric: "Total business metadata", calculation: "200M x 1 KB", value: "200 GB" },
  { metric: "Search QPS", calculation: "Given", value: "100K" },
  { metric: "Business updates / day", calculation: "Given", value: "1M (low frequency)" },
  { metric: "Business updates / sec", calculation: "1M ÷ 86,400", value: "~11.57/sec" },
  { metric: "Implied search read/write ratio", calculation: "100K ÷ 11.57", value: "~8,640:1" },
  { metric: "Nearby Friends: Active users streaming location", calculation: "Given", value: "10M" },
  { metric: "Location updates / sec", calculation: "10M users ÷ 4s", value: "2.5M (10M users x 1 update per 4s)" },
];

const getNearbyApi = `GET /api/v1/search/nearby?lat=37.7749&lng=-122.4194&radius=5000&category=restaurant&q=pizza&sort=distance&limit=20&cursor=...
Response: 200 OK
{
  "businesses": [
    {
      "business_id": 123456,
      "name": "Joe's Pizza",
      "category": "restaurant",
      "address": "123 Main St, San Francisco, CA",
      "lat": 37.7751,
      "lng": -122.4190,
      "distance_meters": 45,
      "rating": 4.5,
      "review_count": 234,
      "price_level": "$$",
      "is_open": true,
      "photo_url": "..."
    }
  ],
  "has_more": true,
  "next_cursor": "eyJsYXN0X3NvcnRfa2V5IjoiLi4uIiwiaWQiOjIwMDB9"
}`;

const nearbyFriendsWS = `WebSocket /ws/v1/nearby-friends
{
  "type": "location_update",
  "lat": 37.7749,
  "lng": -122.4194
}

Server Push:
{
  "type": "nearby_friends",
  "friends": [
    {"user_id": "...", "name": "Alice", "distance_meters": 120, "last_updated": "10s ago"}
  ]
}`;

const businessesSchema = `CREATE TABLE businesses (
    business_id     BIGINT PRIMARY KEY,
    name            VARCHAR(256),
    category        VARCHAR(64),
    address         TEXT,
    city            VARCHAR(128),
    state           VARCHAR(64),
    country         VARCHAR(64),
    lat             DECIMAL(10,7),
    lng             DECIMAL(10,7),
    geohash         VARCHAR(12),
    phone           VARCHAR(20),
    website         TEXT,
    price_level     TINYINT,
    avg_rating      DECIMAL(2,1) DEFAULT 0.0,
    rating_sum      BIGINT DEFAULT 0,
    review_count    INT DEFAULT 0,
    hours           JSON,
    photos          JSON,
    is_active       BOOLEAN DEFAULT TRUE,
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP,
    INDEX idx_geohash (geohash),
    INDEX idx_category_geohash (category, geohash),
    INDEX idx_city (city)
);`;

const reviewsSchema = `CREATE TABLE reviews (
    review_id       BIGINT PRIMARY KEY,
    business_id     BIGINT NOT NULL,
    user_id         BIGINT NOT NULL,
    rating          TINYINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body            TEXT,
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP,
    UNIQUE KEY uq_user_business (user_id, business_id),
    INDEX idx_business_created (business_id, created_at)
);
-- Reviews are co-located with the business_id shard.`;

const quadTreeCode = `interface Business {
  businessId: number;
  lat: number;
  lng: number;
  category: string;
  avgRating: number;
}

interface QuadTreeNode {
  // Bounding box coordinates
  x1: number;
  y1: number;
  x2: number;
  y2: number;

  // Non-null only for leaf nodes (max 100 businesses per leaf)
  businesses?: Business[];

  // Child quadrants (null or undefined for leaf nodes)
  nw?: QuadTreeNode;
  ne?: QuadTreeNode;
  sw?: QuadTreeNode;
  se?: QuadTreeNode;
}`;

const redisIndexExample = `# Business details cache
Key:    biz:{business_id}
Value:  Hash { name, category, lat, lng, avg_rating, review_count, ... }
TTL:    3600

# Redis GeoIndex (alternative to the in memory GeoHash index)
GEOADD businesses:restaurant {lng} {lat} {business_id}
GEOSEARCH businesses:restaurant FROMLONLAT {lng} {lat} BYRADIUS 5 km
  WITHDIST COUNT 20 ASC`;

const redisNearbyFriends = `# Current location index, sharded by city and GeoHash prefix
# Keep the last location shard so movement can remove the stale entry.
# Perform the shard move and metadata update atomically (for example with a Lua script)
# If city or geohash_prefix changed, remove the old entry first:
ZREM geo:{old_city}:{old_geohash_prefix} {user_id}
ZREM geo_expiry:{old_city}:{old_geohash_prefix} {user_id}
GEOADD geo:{city}:{geohash_prefix} {lng} {lat} {user_id}
ZADD geo_expiry:{city}:{geohash_prefix} {expires_at_epoch} {user_id}
HSET user_location_meta:{user_id} city {city} geohash_prefix {geohash_prefix}

# Query all GeoHash shards covering the search circle
GEOSEARCH geo:{city}:{geohash_prefix} FROMLONLAT {lng} {lat} BYRADIUS 5 km
  WITHDIST COUNT 500 ASC
# Expand or paginate the candidate set if needed

# Expiry sweeper removes stale members from both indexes
ZRANGEBYSCORE geo_expiry:{city}:{geohash_prefix} -inf {now_epoch}
ZREM geo:{city}:{geohash_prefix} {expired_user_id}
ZREM geo_expiry:{city}:{geohash_prefix} {expired_user_id}

# Intersect the bounded candidate set with the user's friend set
for candidate_id in candidates:
    if SISMEMBER friends:{user_id} candidate_id:
        add to result`;

const geohashExplain = `GeoHash Precision (cell width by height, at the equator):
  Length 1: ~5,000 km cell
  Length 4: ~39 km by 19.5 km
  Length 5: ~4.9 km by 4.9 km (only ~3.9 km wide at San Francisco's latitude)
  Length 6: ~1.2 km by 0.6 km (~1.0 km by 0.6 km at San Francisco), good for walking distance
  Length 7: ~153 m cell
  Length 8: ~38 m cell

Key property: Nearby locations share a common GeoHash prefix. "9q8yy" and "9q8yz" are adjacent cells.

Search algorithm:
1. Choose the coarsest precision whose shorter cell edge (at your latitude) is at least the radius
2. Compute the GeoHash of the query point at that precision
3. Query the home cell plus its 8 neighbors, one prefix lookup per cell (for example WHERE geohash LIKE '9q8yy%').
   Under the rule in step 1, these 9 cells always cover the search circle
4. A 5 km search is the borderline case. Precision 5 breaks the rule in step 1 (a cell is 4.9 km tall but only ~3.9 km wide at
   San Francisco), so 9 cells can miss the edge of the circle. Use a 5 x 5 block (25 cells), the exact covering set of cells
   that intersect the circle, or precision 4 (far more candidates per cell)
5. Filter by actual distance because GeoHash cells are rectangular approximations
6. Sort by the requested ranking mode`;

const quadTreeExplain = `Root (World)
├── NW (Americas)
│   ├── NW (Canada)
│   ├── NE (NE US) -> [biz1, biz2, ..., biz87]  (leaf: 87 businesses)
│   ├── SW (SW US)
│   │   ├── NW (Bay Area) -> [biz1, ..., biz95]  (leaf)
│   │   ├── NE (Central CA)
│   │   └── ...
│   └── SE (SE US)
├── NE (Europe/Asia)
└── ...

Search algorithm:
1. Start at the root and recursively traverse nodes whose bounding boxes intersect the search circle
2. Prune nodes whose bounding boxes are entirely outside the search radius
3. Collect business candidates from intersecting leaf nodes
4. Continue until all intersecting nodes are examined or the bounded candidate set is satisfied
5. Filter by exact distance

Building QuadTree: O(N log N), where N = number of businesses
Search: O(log N + M), where M = businesses in result
Memory: 200M businesses x 32-byte compact entries = ~6.4 GB (fits in memory on a single server)
Rebuild: Every night. Incremental updates during the day`;

const tradeOffsTable = `Approach           Query Type    Scale      Pros                                  Cons                                        Best For
──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
GeoHash index      Radius        200M+      Simple, compact, prefix-friendly        Cell boundary edge cases, covering cells     Large static catalogs with regional sharding
                                                                                  search
QuadTree (in-mem)  Radius + arb  200M+      Fast, <6.4 GB for 200M biz, flexible  Requires dedicated servers, rebuild         Yelp-scale static data
                                            query                                 overhead
Redis Geo Set       Radius only   100M       Zero infrastructure, built-in         No polygon queries, precision degrades      Simple proximity (Tinder, Uber)
                                            GEORADIUS                             near poles
Google S2          Polygon/rad   Unlimited  Most accurate, hierarchical,          Application-level library, no built-in DB   Google Maps, complex geo queries
                                            Hilbert curve
PostGIS            Any           100M       Full spatial SQL, arbitrary shapes    Harder to scale horizontally                Complex shapes, GIS apps`;

const gridSearchExplain = `Two common implementations for "find businesses within 5 km":

Approach 1: Cell-based (GeoHash / QuadTree)
  Find the cell(s) covering the search area, then return all businesses in those cells
  
  Pros: Fast index lookup
  Cons: Returns businesses in rectangular area, not a circle
    Must post-filter to calculate actual distance for each result
    Produces more candidates than needed because rectangle corners extend beyond radius
    
  Optimization: use tighter cells (precision 6: ~1.2 km by 0.6 km at the equator)
    More cells to query (about 140 cells for a 5 km radius at precision 6, a 10 km by 10 km box over 1.2 km by 0.6 km cells, vs 9 to 25 at precision 5)
    Fewer false positives, resulting in less post-filtering

Approach 2: Sorted distance (brute force in memory)
  Load all nearby businesses, compute exact Haversine distance, sort
  Only works if "nearby" is well-bounded (< 100K candidates)
  
  For dense cities: 100K businesses in 5 km results in slow scans
  For sparse areas: 50 businesses in 50 km is trivial
  
  Best practice:
    1. Query grid cells to retrieve candidate set (~1K businesses)
    2. Execute exact Haversine distance calculation to filter to actual radius
    3. Sort by distance and paginate without returning all 1K candidates

Flat-earth approximation (fast, no trig, accurate to 0.1% for < 50 km):
  d = sqrt((Δlat)² + (Δlng x cos(lat))²) x 111 km/degree`;

const privacyExplain = `Privacy concern: sharing exact GPS coordinates exposes home/work locations.

Solution: Use precision-reduced location sharing

Level 1: Exact coordinates (high privacy risk):
  Share full GPS coordinates: lat=37.774929, lng=-122.419418
  Distance accurate to meters, revealing the exact building
  AVOID for social features

Level 2: Fuzzy location (recommended for Nearby Friends) ⭐:
  Truncate coordinates to 3 decimal places: lat=37.774, lng=-122.419
  Precision: roughly 100 to 150 meters of grid uncertainty
  "Alice is about 500m away", which prevents pinpointing the exact home
  Still accurate enough for "Alice is in this neighborhood"

Level 3: GeoHash cell (for approximate zone):
  Share GeoHash of precision 5 (about 4.9 km x 4.9 km cells at the equator)
  "Alice is in this part of downtown", identifying an approximate neighborhood rather than a precise location
  Works for: "Friends in the same neighborhood" features

Implementation:
  User sends precise GPS to the trusted backend over TLS only when location sharing is enabled
  Backend stores precise location only in regional Redis for proximity computation. A 15 second expiry index removes stale members, and disconnect handlers remove entries when possible
  API response: returns ONLY distance in meters or an approximate zone, never raw coordinates
  Frontend: shows "Alice is 800m away", preventing direct exposure of the exact location
  
  Privacy toggle: user can set "share location with friends" ON/OFF
  When OFF: friends see "Alice is in San Francisco" (city-level only)`;

const kafkaEventDesign = `Topic: business-changes (Debezium CDC from MySQL)
  Partitions: 16 (partition by business_id)
  Partition key: business_id
  Retention: 24 hours (index catch-up only)
  Replication factor: 3, min.insync.replicas: 2

Producer: Debezium connector on MySQL binlog (INSERT/UPDATE/DELETE on businesses table)
Consumer: GeoHash index updater (consumer group "proximity-index-sync")
  - Incremental cell update: remove old GeoHash cell, insert into new cell
  - Invalidate Redis cache key biz:{business_id}
  - At ~12 events/sec (1M updates/day), single consumer suffices
  - Lag alert: CDC lag > 30s indicates search index staleness

Sync path: business owner updates listing, writes to MySQL, and receives 200 OK
Async path: CDC event updates the in memory GeoHash index and invalidates the Redis cache. Typical propagation is around 2 seconds, with a <30 second freshness SLO.`;

const commonApiErrors = buildApiErrors(["search", "realtime"], []);
export const content: ProblemContent = {
  slug: "20-proximity-server",
  quickCard: {
    kind: "hld",
    archetype: "Two geo workloads in one prompt: a read-heavy radius search over static businesses on a GeoHash index, and a write-heavy Nearby Friends stream on Redis GEO.",
    decisions: [
      { choice: "In-memory GeoHash index for the static business catalog", why: "Home cell plus 8 neighbors when the radius fits the shorter edge, else the covering set. Haversine then trims the corners." },
      { choice: "Redis GEO sharded by city and GeoHash prefix for friends", why: "Each ping overwrites one position, and the bounded nearby candidate set is intersected with the friend set." },
      { choice: "Debezium CDC through Kafka to update index cells", why: "A moved business leaves its old cell and joins the new one, and `biz:{id}` is invalidated, so no full rebuild is needed." },
      { choice: "15 second expiry index on friend locations", why: "A sweeper drops stale members using a sorted set of expiry times, so a vanished phone never appears as a phantom nearby user." },
    ],
    numbers: [
      { label: "businesses in the catalog", value: "200M" },
      { label: "search queries per second", value: "100K" },
      { label: "Nearby Friends location updates per second", value: "2.5M" },
      { label: "business search p99 target", value: "< 100 ms" },
    ],
    failures: [
      { what: "Businesses at GeoHash cell edges go missing from results", fix: "Query the home cell plus 8 neighbors if the radius fits the cell edge, else the covering set, then verify with Haversine and border tests." },
      { what: "A Redis GEO shard saturates in a dense city", fix: "Split the city into 10 or more keys by GeoHash prefix, add replicas, and stretch client update intervals to 10 seconds at peak." },
      { what: "CDC lag leaves new listings missing from search", fix: "Scale consumers, apply single-cell updates, and read MySQL directly for listings changed in the last 30 seconds." },
    ],
    followUps: [
      "How do you keep a friend's exact home location from reaching other users?",
      "Why GeoHash over a QuadTree or S2 here, and when would you switch?",
      "How do you rank a 5-star place 500m away above a 2-star place 100m away?",
    ],
  },
  stars: 3,
  category: "geo-location",
  difficulty: "easy",
  companies: ["Uber", "Lyft", "Google", "Meta", "Airbnb"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["05-consistent-hashing", "06-sql-vs-nosql", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns", "41-geospatial-indexing-geohash-quadtree-and-s2"],
  seniorDepth: {
    "slug": "20-proximity-server",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Draw two paths: static business search (GeoHash index + MySQL) and real time Nearby Friends (Redis GEO). State 100K search QPS and 2.5M location updates/sec.",
      "arch50": "Add ranking (distance then category filter then text), denormalized avg_rating on business row, and Kafka CDC for index refresh on business updates.",
      "arch75": "Staff: 200M business scale with geo sharding by region, location name polygon search (Mission District), and Haversine second-pass filtering."
    },
    "preamble": {
      "prompt": "Design a proximity server like Yelp to search 200M businesses within a radius, plus a Nearby Friends variant with real time location sharing for 10M active users.",
      "clarifyingQuestions": [
        {
          "question": "Static business search vs real time friend locations: should they share the same index or use separate paths?",
          "why": "Businesses update roughly 1M times per day with low write frequency, whereas friends update every 4 seconds producing 2.5M writes per second. Mixing them in one index creates massive write amplification on the read intensive business path."
        },
        {
          "question": "Between GeoHash, QuadTree, and Redis GEO, which spatial index best fits 200M businesses?",
          "why": "200M business metadata records total about 200 GB, but the geospatial index stores compact coordinates and business IDs rather than duplicating full records on every search node. GeoHash provides simple compact cell routing, while QuadTree adapts better to uneven density. Redis GEO is reserved for the much more dynamic Nearby Friends workload."
        },
        {
          "question": "How should results be ranked: pure distance, or a combination of distance, rating, and relevance?",
          "why": "A 5-star restaurant 500m away should rank ahead of a 2-star restaurant 100m away. Query execution order matters because filtering by distance first dramatically reduces candidates before evaluating category filters and text relevance."
        },
        {
          "question": "How do reviews affect search without a separate review database?",
          "why": "At roughly 100K reviews per day, denormalizing the average rating directly onto the business record avoids costly table joins at query time while keeping write throughput minimal."
        }
      ],
      "inScope": [
        "GeoHash vs QuadTree vs S2 vs H3",
        "Spatial indexing in Redis",
        "Radius search",
        "Ranking by distance + relevance",
        "Geo-sharding",
        "Capacity estimation with shown math"
      ],
      "outOfScope": [
        "Full payment processing",
        "Turn by turn map rendering and navigation",
        "Driver and rider identity verification and background checks"
      ],
      "assumptions": [
        "200M businesses (1 KB metadata each = 200 GB, with media stored in S3), 100K search QPS, 1M business updates/day",
        "10M users streaming location for Nearby Friends at 1 update per 4 seconds (2.5M updates/sec)",
        "Search results returned in under 100 ms, with friend locations updated and visible within 5 seconds",
        "Read to write ratio of roughly 8,640:1 for business search under the stated 100K search QPS and 1M business updates/day assumptions, with reviews denormalized onto business records"
      ]
    },
    "probes": [
      {
        "question": "Comparing GeoHash, QuadTree, and S2, which spatial index is optimal for 200M businesses?",
        "answer": "GeoHash divides the world into base-32 cells with shared prefixes for nearby points. At precision 6, cells are roughly 1.2 km wide by 0.6 km tall at the equator. The occupied cell count depends on geographic distribution, so sizing is based on the actual regional catalog rather than assuming a fixed number of occupied cells. Each cell stores compact business IDs and coordinates for an in memory candidate scan. A QuadTree adapts dynamically to population density through deeper splits in urban centers, but requires tree traversal on every query. Google S2 and Uber H3 excel at globe-scale routing but add unnecessary complexity for localized point of interest discovery. For a radius search, GeoHash picks the coarsest precision whose shorter cell edge is at least the radius and reads the home cell plus its 8 neighboring cells, combined with Haversine second pass filtering, which represents the optimal design. A precision 5 cell is 4.9 km by 4.9 km only at the equator and about 3.9 km wide at San Francisco's latitude, so a 5 km search at precision 5 reads the covering cell set (up to a 5 by 5 block) instead of 9 cells, and any radius larger than the shorter cell edge does the same. Redis GEO works effectively for dynamic Nearby Friends with 10M users, but is inefficient for 200M static business records.",
        "level": "senior"
      },
      {
        "question": "How would you design spatial indexing in Redis for Nearby Friends?",
        "answer": "Nearby Friends requires sub-second location freshness for 10M active users streaming 2.5M updates per second. Redis GEO maps each user identifier to latitude and longitude coordinates using GEOADD keys scoped by city and user hash bucket. When a location ping arrives, GEOADD overwrites the active position. A nearby query determines the GeoHash prefixes covering the search circle, queries only those spatial Redis GEO shards with GEOSEARCH, then filters the bounded candidate set against the user's friend set using pipelined membership checks. At 2.5M updates per second, the workload is sharded across 50 Redis instances handling roughly 50K updates per second each, with hot cities split into additional GeoHash prefixes when needed. An alternative in memory QuadTree per city in the application server avoids the Redis network hop, but forfeits persistence upon process restart. An operational alert triggers whenever GEOADD p99 latency exceeds 5 ms.",
        "level": "senior"
      },
      {
        "question": "How would you design radius search for businesses?",
        "answer": "Given latitude, longitude, radius in meters, and category, the Proximity Search Service executes five steps: first, compute the GeoHash of the user location at a precision matching the search radius, second, fetch the complete covering set of GeoHash cells for the radius from the in memory index, third, filter candidates by category ID, fourth, execute a Haversine second pass to filter by exact distance, and fifth, sort by the requested ranking mode. The second step yields approximately 3,600 candidates across the covering cells, the fourth step narrows those down to roughly 200 within the circular radius, and the fifth step returns the top 50. At 100K QPS, the index resides entirely in memory across 10 index servers with 200 GB total capacity. Business metadata including name, operating hours, and photos hydrates from the Redis cache key biz:{id} with MySQL as fallback. Without the Haversine pass, rectangular GeoHash cell corners produce up to 40% false positives along boundaries.",
        "level": "senior"
      },
      {
        "question": "How would you design ranking by distance and relevance?",
        "answer": "Two-stage ranking keeps latency under 100 ms at 100K QPS. In stage one retrieval, the GeoHash search determines the complete bounded candidate set within the radius rather than truncating the set by distance before text filtering. In stage two scoring, candidates are re-scored using the weighted formula: score = 0.6 x (1 - distance/max_radius) + 0.3 x (avg_rating/5) + 0.1 x popularity_log, where popularity_log can be derived from log1p(review_count). If a text query such as 'pizza' is present, an inverted index intersects the text matches with the geospatial candidate set before final ranking. This avoids scanning hundreds of millions of text records while preventing distance-first truncation from hiding relevant matches. At staff scale, learned-to-rank algorithms like LambdaMART replace static weights using offline models trained on click-through engagement. All ranking updates undergo A/B testing on 1% of live traffic prior to full deployment.",
        "level": "staff"
      },
      {
        "question": "How would you design geo sharding for 200M businesses?",
        "answer": "At 200 GB of business metadata, a compact regional geospatial index fits across 10 memory optimized servers, so global federation is unnecessary initially. The system geo shards by metro bounding box where US-West, US-East, EU, and APAC each operate an independent Proximity Search Service with a dedicated GeoHash index loaded from regional MySQL replicas. Cross region queries are negligible because a user in San Francisco rarely searches for restaurants in Tokyo. Nearby Friends geo shards by city across Redis clusters, supporting 50 cities with 200K active users each. When an ultra-dense metro exceeds 50M businesses, the service sub-shards by GeoHash prefix within that region. Kafka CDC on the business-changes topic propagates catalog updates to all regional search index replicas within 30 seconds.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "The first bottleneck is Nearby Friends location ingestion at 25M updates per second, which is 10 times the 2.5M baseline. Redis GEOADD commands on hot city cells become CPU-bound under this volume. To resolve this, subdivide hot city GeoHash prefixes across 10 or more spatial shards so location writes and nearby queries touch only the cells covering the requested area. The second bottleneck is GeoHash index synchronization under high CDC lag, where 10M business updates per day causes index staleness to exceed the 30 second SLO. The solution scales consumer workers and transitions strictly to incremental cell updates rather than periodic full index rebuilds.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: MySQL with Application Memory GeoHash (under 10M businesses)",
        "description": "A single MySQL primary stores business listings with latitude and longitude columns. The application server constructs a GeoHash index in memory upon boot, resolving radius queries with Haversine math. No Redis or Kafka is required because a compact geospatial index for 10M businesses can fit in roughly 10 GB of RAM, while full business records remain in MySQL.",
        "components": [
          "MySQL (business listings with lat/lng)",
          "In memory GeoHash index",
          "REST search API",
          "Denormalized avg_rating column"
        ],
        "trigger": "Search throughput exceeds single-server throughput while the business catalog surpasses 10M records"
      },
      {
        "phase": "Phase 2: Distributed Index and Real Time Nearby Friends (10M to 100M businesses)",
        "description": "The GeoHash index shards across 10 dedicated search nodes. Redis GEO clusters ingest Nearby Friends updates for 10M active users at 2.5M updates per second. Kafka CDC propagates MySQL catalog edits to all index replicas, while Redis caches hot business profile entities.",
        "components": [
          "Proximity Search Service (10 node GeoHash cluster)",
          "Redis GEO (Nearby Friends per city)",
          "Kafka CDC (business-changes)",
          "Redis business cache (biz:{id})",
          "WebSocket gateway (friend location streaming)"
        ],
        "trigger": "Catalog expansion to 200M businesses creates a 200 GB metadata catalog and requires distributed search capacity while friend updates reach 2.5M per second"
      },
      {
        "phase": "Phase 3: Multi-Region Federation and Machine-Learned Ranking (100M to 200M businesses)",
        "description": "Global infrastructure splits into regional geo shards across US-West, US-East, EU, and APAC. An Elasticsearch cluster indexes GeoJSON boundary polygons to resolve named neighborhoods like the Mission District. Machine-learned ranking algorithms replace manual weight heuristics, and review counts denormalize onto business records through idempotent upsert constraints.",
        "components": [
          "Regional Proximity Search clusters",
          "Elasticsearch (location name polygons, text search)",
          "LambdaMART ranking service",
          "Cross region MySQL read replicas",
          "Incremental GeoHash cell updates (no full rebuild)"
        ],
        "trigger": "Users query by neighborhood polygons rather than raw coordinates alone, and global search volume scales past 100K QPS"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Business radius search p99",
          "target": "< 100 ms",
          "rationale": "Includes GeoHash cell lookup, secondary Haversine distance filtering, and Redis profile hydration at 100K QPS"
        },
        {
          "metric": "Nearby Friends location freshness",
          "target": "< 5 seconds",
          "rationale": "10M users stream 1 update every 4 seconds, allowing friends to observe updated positions within a single ping interval"
        },
        {
          "metric": "Business index freshness after update",
          "target": "< 30 seconds",
          "rationale": "Kafka CDC delivers binlog modifications from MySQL to in memory GeoHash index replicas. Typical propagation is about 2 seconds and the SLO is under 30 seconds."
        },
        {
          "metric": "Search availability",
          "target": "99.99%",
          "rationale": "The read intensive workload allows degraded modes to serve cached or slightly stale index data rather than returning empty result sets"
        }
      ],
      "incidents": [
        {
          "scenario": "GeoHash boundary false negatives where businesses at cell edges are omitted",
          "detection": "Users report businesses visible on maps but missing from search results, with anomaly alerts detecting coordinate boundary clusters",
          "mitigation": "Search the home cell plus 8 neighbors when the radius is no larger than the shorter cell edge. Otherwise, as with 5 km at precision 5, search the complete covering cell set, then apply Haversine verification and integration tests across cell borders."
        },
        {
          "scenario": "Redis GEO shard saturation during high density city gatherings",
          "detection": "Redis GEOADD p99 latency exceeds 50 ms, causing WebSocket location update queues to back up",
          "mitigation": "Subdivide the congested city into 10 or more spatial Redis GEO keys by GeoHash prefix, scale cluster replicas, and dynamically throttle client update intervals to 10 seconds during peak density events"
        },
        {
          "scenario": "Kafka CDC consumer lag producing stale search index listings",
          "detection": "CDC consumer lag metrics exceed threshold, preventing newly published restaurants from appearing within the 30 second freshness SLO",
          "mitigation": "Scale Kafka consumer groups horizontally, enforce granular single cell updates instead of full tree invalidations, and fall back to MySQL reads for listings updated within the last 30 seconds"
        }
      ],
      "costDrivers": [
        "In memory GeoHash index: ~6.4 GB per full replica for compact spatial entries, with 10 replicas using ~64 GB of RAM before overhead",
        "Redis GEO cluster: 10M active users x ~100 bytes = 1 GB (minimal footprint relative to search index)",
        "MySQL storage: 200M rows x 1 KB = 200 GB provisioned with multi-AZ read replicas",
        "Kafka CDC: minimal resource consumption at 1M business updates per day (~12 events per second)"
      ],
      "multiRegion": "Business data is partitioned by metro region where each geography operates an autonomous search cluster. Nearby Friends routes through regional Redis GEO clusters. Cross region queries route through GeoDNS to the geographically closest point of presence. Each region owns writes for its geographic business partitions and maintains asynchronous read replicas in other regions for disaster recovery. Nearby Friends stays regional because location records are ephemeral."
    }
  },
  title: "Design a Proximity Server (Yelp / Nearby Friends)",
  order: 20,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>
            Start by asking your interviewer whether the scope covers static places, moving friends, or both.
            The update frequency of entities and default search radius dictate the underlying geospatial data structures.
          </p>
          <p><strong>In Scope:</strong></p>
          <ul>
            <li><strong>Search nearby places</strong>: Given a user location and radius, return nearby businesses and points of interest such as restaurants, cafes, and ATMs.</li>
            <li><strong>Filter by category</strong>: Filter results by business type (restaurant, hospital, ATM, etc.).</li>
            <li><strong>Optional text query</strong>: Narrow results by business name or other searchable listing text when a query is supplied.</li>
            <li><strong>Sort and rank</strong>: Rank results by distance, average rating, popularity, and relevance.</li>
            <li><strong>Business details</strong>: Return comprehensive profiles including name, address, operating hours, photos, and reviews.</li>
            <li><strong>Add or update business</strong>: Allow business owners to register listings and update operating details.</li>
            <li><strong>Reviews and ratings</strong>: Support user reviews and ratings with real time score aggregations.</li>
            <li><strong>Nearby Friends variant</strong>: Stream real time location pings and display active friends within proximity.</li>
          </ul>
          <p><strong>Out of Scope:</strong></p>
          <ul>
            <li>
              Full payment processing (see{" "}
              <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                Payment Gateway
              </Link>
              ).
            </li>
            <li>
              Turn by turn map rendering and route navigation (see{" "}
              <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">
                Map Rendering and Navigation
              </Link>
              ).
            </li>
            <li>Driver and rider identity verification, criminal background checks, and vehicle compliance.</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Spatial query latency and write throughput represent the primary evaluation vectors. The read intensive workload justifies aggressive geospatial indexing and cell-based caching.</p>
          <ul>
            <li><strong>Low Latency</strong>: Nearby search results returned in under 100 ms.</li>
            <li><strong>High Availability</strong>: 99.99% uptime for discovery queries.</li>
            <li><strong>Read to Write Ratio</strong>: Approximately 1,000:1 to 10,000:1. Under the stated 100K search QPS and 1M business updates/day assumptions, the workload is about 8,600:1.</li>
            <li><strong>Scalability</strong>: Scale across 200M+ businesses and 500M+ daily active users.</li>
            <li><strong>Geospatial Efficiency</strong>: Execute bounded spatial queries over massive distributed datasets.</li>
            <li><strong>Real Time Updates</strong>: Nearby Friends location updates visible to friends within 5 seconds.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Evaluate capacity figures before sharding the geospatial index. Object count, write velocity, and query QPS dictate whether grid partitioning or an alternative dynamic QuadTree structure is appropriate.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In the room: clarify nearby places vs nearby friends upfront, because friends require real time location writes whereas place listings are predominantly read-only.
            </p>
          </div>
          <p>
            Walk your interviewer through the diagram by separating read from write paths. Static businesses use a production GeoHash index on dedicated search nodes, partitioned by geographic cells.
            Nearby Friends location updates arrive through WebSocket and overwrite the active coordinate entry. Radius queries inspect only cells that cover the search area. Candidates then undergo exact distance filtering and ranking.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Index structures and update paths are tightly coupled, so understanding both is critical before analyzing query serving.
          </p>
          <p>
            Business search is read intensive with infrequent writes, whereas friend location is write intensive with frequent reads. Each mode requires a distinct spatial index and caching strategy. The subsections below evaluate GeoHash, QuadTree, Google S2, and Uber H3 approaches, followed by the radius search algorithm and streaming ingestion.
          </p>
          <section>
            <h3>Core Algorithm: Geospatial Indexing</h3>
            <p>Spatial indexing enables sub 100 millisecond proximity queries across hundreds of millions of coordinates. The production path uses GeoHash, while QuadTree remains an alternative for highly uneven density.</p>
            <p><strong>Option 1: GeoHash</strong></p>
            <p>Divide the world into 2 halves alternately by longitude and latitude, then encode the binary coordinates as Base32 strings. Nearby locations share a common GeoHash prefix.</p>
            <CodeBlock language="text" code={geohashExplain} />

            <p><strong>Option 2: QuadTree (alternative in memory structure)</strong></p>
            <p>Start with the entire world bounding box as the root node. Recursively divide each node into 4 quadrants (NW, NE, SW, SE) until a node contains at most K businesses (for example, K=100). Leaf nodes contain the actual business records.</p>
            <CodeBlock language="text" code={quadTreeExplain} />

            <p><strong>Option 3: Google S2 Geometry</strong></p>
            <ul>
              <li>Uses a space-filling Hilbert curve to map two-dimensional surface space to a one-dimensional sequence</li>
              <li>Encodes each cell into a compact 64-bit integer identifier</li>
              <li>Provides minimal cell covering set logic for arbitrary shapes and polygons</li>
              <li>Maintains more uniform cell sizes than GeoHash across varying latitudes</li>
              <li>Commonly used in production by Google Maps and Foursquare</li>
            </ul>

            <p><strong>Option 4: Uber H3 Index</strong></p>
            <ul>
              <li>Hexagonal grid system rather than square or rectangular cells</li>
              <li>Hexagons have uniform distance to all 6 immediate neighbors, unlike squares where diagonal neighbors are farther</li>
              <li>Resolution 9 (~201m edge) for precise tracking, and Resolution 7 (~1.41km edge) for surge pricing zones</li>
              <li>Finding adjacent neighbors is an efficient O(1) mathematical operation</li>
            </ul>
          </section>
          <section>
            <h3>Proximity Search Service</h3>
            <p>Radius queries hit overlapping grid cells, then filter candidates and rank them along the critical read path.</p>
            <ol>
              <li>Receive query: <code>{"{lat, lng, radius, category, sort_by}"}</code></li>
              <li>Query the production GeoHash index for businesses within the covering cells. QuadTree remains an alternative implementation for regions with highly uneven density.</li>
              <li>Filter candidates by business category code and optional text query</li>
              <li>Rank candidates by the requested sort mode. Distance uses exact distance, while relevance can combine distance, average rating, popularity, and optional text relevance.</li>
              <li>Enrich top candidates with business details from Redis cache or fall back to MySQL</li>
              <li>Return paginated results with a cursor containing the last ranking key and business_id for stable page boundaries</li>
            </ol>
          </section>
          <section>
            <h3>Business Service</h3>
            <p>Business listings are predominantly static, which allows indexing once and updating asynchronously on owner edits.</p>
            <ul>
              <li>Handles CRUD operations for business listings</li>
              <li>On create or update, write changes to MySQL. Debezium CDC then emits the asynchronous change event used to update the geospatial index.</li>
              <li>Review create or update writes the review row and adjusts <code>rating_sum</code>, <code>review_count</code>, and <code>avg_rating</code> in one transaction. The resulting business row change is captured by the same CDC pipeline used for index refresh.</li>
              <li>On delete, mark the business inactive and let CDC remove it from the GeoHash index and invalidate its Redis profile cache.</li>
              <li>Hot business profiles remain cached in Redis to minimize relational database read load</li>
            </ul>
          </section>
          <section>
            <h3>Kafka CDC: Incremental GeoHash Updates</h3>
            <p>Change data capture decouples database writes from in memory index updates and ensures consistency across search replicas.</p>
            <ul>
              <li>A full GeoHash index rebuild from MySQL executes nightly, taking roughly 5 minutes for 200M businesses. The rebuild records a consistent snapshot and CDC position, builds a replacement index from that snapshot, replays subsequent CDC events before cutover, and swaps the active index only after the new version catches up so no updates are lost during the rebuild.</li>
              <li><strong>Debezium CDC</strong> on MySQL captures row-level changes and publishes them to the Kafka topic <code>business-changes</code></li>
              <li>The GeoHash index cluster consumes changes:
                <ul>
                  <li>Insert: Compute the business&apos;s GeoHash cell and add its compact index entry.</li>
                  <li>Update location: Remove the business from its old cell and insert it into the new cell.</li>
                  <li>Update metadata: Refresh compact searchable fields without changing the cell when location is unchanged.</li>
                  <li>Delete: Remove the business entry from its GeoHash cell.</li>
                </ul>
              </li>
              <li>The CDC stream also invalidates the Redis business cache and updates Redis GeoIndex</li>
              <li>Typical end-to-end lag: catalog updates reflect in search results within approximately 2 seconds, with a &lt; 30 second freshness SLO</li>
            </ul>
          </section>
          <section>
            <h3>Nearby Friends: Real Time Architecture</h3>
            <p>Nearby friends requires high throughput real time writes, with privacy enforced by limiting what location information is exposed to other users.</p>
            <ul>
              <li>Unlike static business search, moving friends produce high frequency location streams that require an in memory spatial store.</li>
              <li><strong>Execution workflow</strong>:
                <ul>
                  <li>Each user streams ephemeral location coordinates every 4 seconds over a WebSocket connection</li>
                  <li>Location writes update a city and GeoHash prefix scoped Redis Geo Set. A 15 second expiry index removes stale members, and disconnect handlers remove entries when possible</li>
                  <li>When a user opens Nearby Friends, the service queries nearby candidates and intersects them with the user&apos;s friend set</li>
                  <li>Optimization: Use the spatial index to pre-filter nearby candidates before friend-set membership checks</li>
                </ul>
              </li>
            </ul>
          </section>
          <section>
            <h3>Reviews and Rating Denormalization</h3>
            <p>Denormalize ratings onto business records so proximity search queries never require expensive table joins.</p>
            <p>
              At roughly 100K reviews per day (~1.16 writes/sec), reviews stay in the same MySQL database as businesses,
              so no separate review service or message queue is required. Each review insert or update runs in one transaction. A new review adds its rating to <code>rating_sum</code> and increments <code>review_count</code>. An edited review applies the difference between the old and new rating. The transaction then recomputes <code>avg_rating = rating_sum / review_count</code>. A UNIQUE constraint on
              (user_id, business_id) enforces one review per user per business. Search reads the denormalized <code>avg_rating</code> directly from Redis cache or the GeoHash index without joining the review table.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>The Kafka event bus decouples relational write streams from in memory index consumers and buffers peak ingestion bursts.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>

        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Search Nearby</h3>
            <p>Nearby search is the primary read operation. Business management, reviews, and friend location use the endpoints below.</p>
            <CodeBlock language="http" code={getNearbyApi} />
          </section>
          <section>
            <h3>Get Business Details</h3>
            <CodeBlock language="http" code={"GET /api/v1/businesses/{business_id}"} />
          </section>
          <section>
            <h3>Add or Update Business</h3>
            <CodeBlock language="http" code={"POST /api/v1/businesses\n{ \"name\": \"Joe's Pizza\", \"lat\": 37.7751, \"lng\": -122.4190, ... }"} />
          </section>
          <section>
            <h3>Create Review</h3>
            <CodeBlock language="http" code={"POST /api/v1/businesses/{business_id}/reviews\n{ \"rating\": 5, \"body\": \"Great pizza!\" }"} />
          </section>
          <section>
            <h3>List Reviews</h3>
            <CodeBlock language="http" code={"GET /api/v1/businesses/{business_id}/reviews?limit=20&cursor=..."} />
          </section>
          <section>
            <h3>Nearby Friends (Real Time Variant)</h3>
            <CodeBlock language="text" code={nearbyFriendsWS} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="json" code={commonApiErrors} />
          </section>

        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>MySQL: Business Listings</h3>
            <p>The production geospatial index stores compact business entries keyed by GeoHash cell. Redis also serves hot business profiles and real time nearby locations.</p>
            <CodeBlock language="sql" code={businessesSchema} />
          </section>
          <section>
            <h3>MySQL: Reviews</h3>
            <CodeBlock language="sql" code={reviewsSchema} />
          </section>
          <section>
            <h3>In Memory QuadTree Node</h3>
            <CodeBlock language="typescript" code={quadTreeCode} />
          </section>
          <section>
            <h3>Redis: Business Cache & GeoIndex</h3>
            <CodeBlock language="redis" code={redisIndexExample} />
          </section>
          <section>
            <h3>Redis: Nearby Friends (Real Time)</h3>
            <CodeBlock language="redis" code={redisNearbyFriends} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="yaml" code={"Topic: business-changes (Debezium CDC from MySQL)\n  Partition key: business_id\n  Consumers: GeoHash index updater, Redis biz:{id} cache invalidation"} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>Mitigate index lag on fast-moving objects, boundary effects at cell edges, and hot-spotting in dense urban centers.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "GeoHash index server failure", solution: "Multiple replicas, with full GeoHash index rebuild from MySQL completing in under 5 minutes" },
              { concern: "MySQL read failure", solution: "Read replicas distributed across multiple availability zones" },
              { concern: "Stale geospatial index", solution: "Incremental updates during peak hours paired with a full nightly rebuild" },
              { concern: "Cache miss storm", solution: "Request coalescing combined with stale while revalidate caching" },
            ]}
          />
          <section>
            <h3>GeoHash and Cell Boundary Mitigation</h3>
            <p>Boundary conditions require specific neighbor querying to prevent false negative omissions.</p>
            <ul>
              <li>A user near the edge of a grid cell risks missing businesses located just across the cell boundary.</li>
              <li><strong>Neighbor expansion</strong>: Choose the coarsest precision whose shorter cell edge is at least the radius, then query the home cell plus its 8 neighbors. A 5 km search at precision 5 is the borderline case, because a cell is about 3.9 km wide at San Francisco's latitude, so it uses a 5 by 5 block or the full covering cell set required by the search circle.</li>
              <li><strong>QuadTree traversal</strong>: Expand boundary searches into sibling quadrant nodes whenever candidate counts near the perimeter are insufficient.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Scaling the In-Memory Spatial Index</h3>
            <p>Privacy controls with fuzzed locations, dynamic geofencing, and historical location trails are natural follow-up topics.</p>
            <ul>
              <li>200M businesses x 32 bytes ≈ 6.4 GB for compact spatial index entries, which fits in memory on a single commodity server.</li>
              <li>Replicate the in memory GeoHash index across multiple search servers to satisfy 100K QPS.</li>
              <li>For global scale, shard the GeoHash index by geographic regions such as North America, Europe, and Asia.</li>
            </ul>
          </section>
          <section>
            <h3>Density-Based Search Radius</h3>
            <ul>
              <li>In dense urban cores like Manhattan, configure the default search radius to 500 meters.</li>
              <li>In rural areas with sparse listings, expand the default search radius to 50 kilometers.</li>
              <li>Adaptive radius: begin with a localized radius and expand progressively until at least 10 results are retrieved.</li>
            </ul>
          </section>
          <section>
            <h3>Business Hours and Open/Closed Status</h3>
            <ul>
              <li>Store operating hours per day in JSON format: <code>{"{\"mon\": {\"open\": \"09:00\", \"close\": \"22:00\"}, ...}"}</code></li>
              <li>During search execution, filter by &quot;open now&quot; against the user&apos;s local timezone, which is derived from query coordinates via a timezone polygon lookup table.</li>
            </ul>
          </section>

          <section>
            <h3>Architectural Context and Related Systems</h3>
            <p>
              Proximity indexing forms the geospatial foundation for multiple real time and discovery platforms.
              Dynamic driver-rider matching with moving entities is explored in{" "}
              <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">
                Ride Hailing (Uber)
              </Link>
              , while dispatch and delivery route estimation are detailed in{" "}
              <Link prefetch={false} href="/system-design/problems/21-food-delivery" className="content-internal-link">
                Food Delivery
              </Link>
              . Vector tile rendering and shortest-path routing omitted from this scope are covered in{" "}
              <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">
                Map Rendering and Navigation
              </Link>
              , and checkout billing pipelines integrate with{" "}
              <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                Payment Gateway
              </Link>
              . Real-time friend status and connection lifecycle management connect to{" "}
              <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">
                User Presence System
              </Link>
              . For foundational concepts, review{" "}
              <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">
                Consistent Hashing
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                Caching Patterns and Invalidation
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">
                Redis Patterns for Interview Systems
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">
                Sharding and Partitioning
              </Link>
              ,{" "}
              <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">
                Back-of-the-Envelope Estimation
              </Link>
              , and{" "}
              <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                System Design Interview Patterns
              </Link>
              .
            </p>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25 minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Clarify functional requirements and scope separation between places and friends (3 min)</li>
                  <li>Geospatial grid indexing and candidate retrieval for radius queries (8 min)</li>
                  <li>WebSocket location update ingestion and Redis GEO storage (6 min)</li>
                  <li>User location privacy via coordinate quantization (4 min)</li>
                  <li>Hot-cell caching and request coalescing for dense urban areas (4 min)</li>
                </ul>
              </li>
              <li><strong>Scope first:</strong> Differentiate between the two architectural modes immediately. Static business search manages 200M points of interest with low write frequency, whereas dynamic Nearby Friends tracks 10M moving users. Maintain separate storage and indexing paths so high velocity location writes never degrade business search latency.</li>
              <li>Frame the core challenge as a geospatial nearest neighbor problem bounded by a strict 100 ms latency service level objective. Establish the spatial indexing structure early by comparing GeoHash grid bucketing with QuadTree partitioning, then select GeoHash for the stated workload.</li>
              <li>Detail how client devices stream ephemeral location pings over persistent WebSocket connections to stateful gateways, which buffer writes and update regional Redis Geo sets sharded by geohash prefix, applying concepts from <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link>.</li>
              <li>Address location privacy directly by keeping precise coordinates within the trusted backend and exposing only relative distances or an approximate zone to other users.</li>
              <li>Discuss <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link> to handle hot urban cells where search density threatens to saturate individual index shards, employing request coalescing and stale while revalidate headers.</li>
              <li>Enforce a short time to live on active location records, around 15 seconds for a 4 second update interval, and remove the entry on disconnect when possible. This prevents stale records from creating phantom nearby users.</li>
              <li>Avoid the common pitfall of computing Haversine distance across all pairs because quadratic comparison collapses at scale. Always query spatial index cells first to narrow candidates, then apply precise Haversine distance filtering only on candidate matches.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>GeoHash vs QuadTree vs Redis Geo Set vs S2 vs H3</h3>
            <p>Spatial index selection represents the central trade-off of this system. Compare grid indexing with QuadTree hierarchies and justify the production GeoHash choice for nearby place search.</p>
            <CodeBlock language="text" code={tradeOffsTable} />
            <p><strong>Rule of thumb:</strong> For static points of interest and businesses, prefer QuadTree or GeoHash indexes. For high frequency moving entities such as users, riders, or vehicles, choose Redis Geo sets.</p>
          </section>
          <section>
            <h3>Grid Search vs Pure Radius Trade-off</h3>
            <CodeBlock language="text" code={gridSearchExplain} />
          </section>
          <section>
            <h3>Nearby Friends: Location Privacy and Precision Levels</h3>
            <CodeBlock language="text" code={privacyExplain} />
          </section>
        </div>
      ),
    },
  ],
};
