import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total businesses", calculation: "Given", value: "200M" },
  { metric: "Business record size", calculation: "Given", value: "1 KB" },
  { metric: "Total business data", calculation: "Given", value: "200 GB" },
  { metric: "Search QPS", calculation: "Given", value: "100K" },
  { metric: "Business updates / day", calculation: "Given", value: "1M (low frequency)" },
  { metric: "Nearby Friends: Active users streaming location", calculation: "Given", value: "10M" },
  { metric: "Location updates / sec", calculation: "10M users ÷ 4s", value: "2.5M (10M users × 1 update per 4s)" },
];

const getNearbyApi = `GET /api/v1/search/nearby?lat=37.7749&lng=-122.4194&radius=5000&category=restaurant&sort=distance&limit=20
Response: 200 OK
{
  "businesses": [
    {
      "business_id": "biz-uuid",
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
  "total": 85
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
    rating          DECIMAL(2,1),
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

const quadTreeCode = `class QuadTreeNode {
    double x1, y1, x2, y2;    // bounding box
    List<Business> businesses; // non-null only for leaf nodes (max 100)
    QuadTreeNode NW, NE, SW, SE; // children (null for leaves)
}

class Business {
    long businessId;
    double lat, lng;
    String category;
    float rating;
}`;

const redisIndexExample = `# Business details cache
Key:    biz:{business_id}
Value:  Hash { name, category, lat, lng, rating, ... }
TTL:    3600

# Redis GeoIndex (alternative to in-memory QuadTree)
GEOADD businesses:restaurant {lng} {lat} {business_id}
GEORADIUS businesses:restaurant {lng} {lat} 5 km WITHCOORD WITHDIST COUNT 20 ASC`;

const redisNearbyFriends = `# User's current location
GEOADD user_locations {lng} {lat} {user_id}

# Query friends nearby
for friend_id in user.friends:
    GEODIST user_locations {user_id} {friend_id} m
    if distance < 5000:
        add to result`;

const geohashExplain = `GeoHash Precision:
  Length 1: ~5,000 km cell
  Length 4: ~39 km cell
  Length 5: ~4.9 km cell  ← Good for nearby search
  Length 6: ~1.2 km cell  ← Good for walking distance
  Length 7: ~150 m cell
  Length 8: ~38 m cell

Key property: Nearby locations share a common GeoHash prefix. "9q8yy" and "9q8yz" are adjacent cells.

Search algorithm:
1. Compute user's GeoHash at precision 5 (4.9 km cells)
2. Find all businesses in user's cell: WHERE geohash LIKE '9q8yy%'
3. Also search the 8 neighboring cells (edge cases: user near cell boundary)
4. Filter by actual distance (GeoHash cells are rectangular approximations)
5. Sort by distance`;

const quadTreeExplain = `Root (World)
├── NW (Americas)
│   ├── NW (Canada)
│   ├── NE (NE US) → [biz1, biz2, ..., biz87]  (leaf: 87 businesses)
│   ├── SW (SW US)
│   │   ├── NW (Bay Area) → [biz1, ..., biz95]  (leaf)
│   │   ├── NE (Central CA)
│   │   └── ...
│   └── SE (SE US)
├── NE (Europe/Asia)
└── ...

Search algorithm:
1. Start at root, traverse to leaf containing user's location
2. Collect all businesses in that leaf
3. If not enough results (radius extends beyond leaf) → check parent's sibling leaves
4. Continue expanding until enough results found or radius exceeded
5. Filter by actual distance

Building QuadTree: O(N log N), where N = number of businesses
Search: O(log N + M), where M = businesses in result
Memory: 200M businesses × 32 bytes = ~6.4 GB (fits in memory on a single server)
Rebuild: Every night. Incremental updates during the day`;

const tradeOffsTable = `Approach           Query Type    Scale      Pros                                  Cons                                        Best For
──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
GeoHash (DB index) Radius        200M+      Simple, SQL compatible, B-tree index  Cell boundary edge cases, need 8-neighbor   Small datasets, MySQL/Postgres geo
                                                                                  search
QuadTree (in-mem)  Radius + arb  200M+      Fast, <6.4 GB for 200M biz, flexible  Requires dedicated servers, rebuild         Yelp-scale static data
                                            query                                 overhead
Redis GeoSet       Radius only   100M       Zero infrastructure, built-in         No polygon queries, precision degrades      Simple proximity (Tinder, Uber)
                                            GEORADIUS                             near poles
Google S2          Polygon/rad   Unlimited  Most accurate, hierarchical,          Application-level library, no built-in DB   Google Maps, complex geo queries
                                            Hilbert curve
PostGIS            Any           100M       Full spatial SQL, arbitrary shapes    Harder to scale horizontally                Complex shapes, GIS apps`;

const gridSearchExplain = `Two common implementations for "find businesses within 5 km":

Approach 1: Cell-based (GeoHash / QuadTree)
  Find the cell(s) covering the search area → return all businesses in those cells
  
  Pros: Fast! Single index lookup
  Cons: Returns businesses in rectangular area, not a circle
    → Must post-filter: calculate actual distance for each result
    → More results than needed (corner of rectangle extends beyond radius)
    
  Optimization: use tighter cells (resolution 6: ~1.2 km)
    More cells to query (25 cells for 5 km radius at res 6 vs 9 at res 5)
    But fewer false positives → less post-filtering

Approach 2: Sorted distance (brute force in memory)
  Load all nearby businesses, compute exact Haversine distance, sort
  Only works if "nearby" is well-bounded (< 100K candidates)
  
  For dense cities: 100K businesses in 5 km → too slow
  For sparse areas: 50 businesses in 50 km → trivial
  
  Best practice:
    1. Cell query to get candidate set (~1K businesses)
    2. Exact Haversine distance calculation to filter to actual radius
    3. Sort by distance, paginate (no need to return all 1K)

Flat-earth approximation (fast, no trig, accurate to 0.1% for < 50 km):
  d = sqrt((Δlat)² + (Δlng × cos(lat))²) × 111 km/degree`;

const privacyExplain = `Privacy concern: sharing exact GPS coordinates exposes home/work locations.

Solution: Use precision-reduced location sharing

Level 1 — Exact (high privacy risk):
  Share full GPS coordinates: lat=37.774929, lng=-122.419418
  Distance accurate to meters → reveals exact building
  AVOID for social features

Level 2 — Fuzzy location (recommended for Nearby Friends) ⭐:
  Truncate coordinates to 3 decimal places: lat=37.774, lng=-122.419
  Precision: ~100 meter radius
  "Alice is about 500m away" — can't pinpoint which house
  Still accurate enough for "Alice is in this neighborhood"

Level 3 — GeoHash cell (for "in the area"):
  Share GeoHash of precision 5 (4.9 km × 4.9 km cells)
  "Alice is in this part of downtown" — approximate zone, not location
  Works for: "Friends in the same neighborhood" features

Implementation:
  User shares precise GPS with backend (needed for computation)
  Backend stores precise location in Redis (TTL: 5 min)
  API response: returns ONLY distance in meters, never raw coordinates
  Frontend: shows "Alice is 800m away" → cannot triangulate exact position
  
  Privacy toggle: user can set "share location with friends" ON/OFF
  When OFF: friends see "Alice is in San Francisco" (city-level only)`;



const kafkaEventDesign = `Topic: business-changes (Debezium CDC from MySQL)
  Partitions: 16 (partition by business_id)
  Partition key: business_id
  Retention: 24 hours (index catch-up only)
  Replication factor: 3, min.insync.replicas: 2

Producer: Debezium connector on MySQL binlog (INSERT/UPDATE on businesses table)
Consumer: GeoHash index updater (consumer group "proximity-index-sync")
  - Incremental cell update: remove old GeoHash cell, insert into new cell
  - Invalidate Redis cache key biz:{business_id}
  - At ~12 events/sec (1M updates/day), single consumer suffices
  - Lag alert: CDC lag > 30s → search index stale

Sync path: business owner updates listing → write MySQL → return 200
Async path: CDC event → update in-memory GeoHash index + Redis cache (< 30s freshness)`;

const commonApiErrors = buildApiErrors(["realtime"], []);
export const content: ProblemContent = {
  slug: "20-proximity-server",
      stars: 3,
  category: "geo-location",
  difficulty: "easy",
  companies: ["Uber","Lyft","Google","Meta","Airbnb"],
  apiErrorDomains: ["realtime"],
  relatedConcepts: ["05-consistent-hashing","06-sql-vs-nosql","12-caching-patterns-and-invalidation","31-system-design-interview-patterns"],
  seniorDepth: {
  "slug": "20-proximity-server",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Draw two paths: static business search (GeoHash index + MySQL) and real-time Nearby Friends (Redis GEO). State 100K search QPS and 2.5M location updates/sec.",
    "arch50": "Add ranking (distance then category filter then text), denormalized avg_rating on business row, and Kafka CDC for index refresh on business updates.",
    "arch75": "Staff: 200M business scale with geo-sharding by region, location-name polygon search (Mission District), and Haversine second-pass filtering."
  },
  "preamble": {
    "prompt": "Design a proximity server like Yelp — search 200M businesses within a radius, plus a Nearby Friends variant with real-time location sharing for 10M active users.",
    "clarifyingQuestions": [
      {
        "question": "Static business search vs real-time friend locations — same index or separate paths?",
        "why": "Businesses update ~1M/day (low write); friends update every 4 seconds (2.5M writes/sec). Mixing them in one index creates write amplification on the read-heavy business path."
      },
      {
        "question": "GeoHash, QuadTree, or Redis GEO — which spatial index for 200M businesses?",
        "why": "200M × 1 KB = 200 GB fits in memory with GeoHash grid cells. QuadTree is better for uneven density; Redis GEO caps at ~50M members per key."
      },
      {
        "question": "How do we rank results — pure distance, or distance + rating + relevance?",
        "why": "A 5-star restaurant 500m away should beat a 2-star one 100m away. Ranking order matters: filter by distance first, then category, then text match."
      },
      {
        "question": "How do reviews affect search without a separate review database?",
        "why": "At ~100K reviews/day, denormalized avg_rating on the business row (updated on each review insert) avoids a join at query time. Write throughput is tiny."
      }
    ],
    "inScope": [
      "Geohash vs QuadTree vs S2",
      "Spatial indexing in Redis",
      "Radius search",
      "Ranking by distance + relevance",
      "Geo-sharding",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Full payment processing (#24)",
      "Turn-by-turn map rendering (#54)",
      "Driver/rider identity verification and background checks"
    ],
    "assumptions": [
      "200M businesses (1 KB each = 200 GB), 100K search QPS, 1M business updates/day",
      "10M users streaming location for Nearby Friends at 1 update per 4 seconds (2.5M updates/sec)",
      "Search results in under 100 ms; friend location visible within 5 seconds",
      "Read:write ratio ~1000:1 for business data; reviews denormalized into business row"
    ]
  },
  "probes": [
    {
      "question": "GeoHash vs QuadTree vs S2 — which index for 200M businesses?",
      "answer": "GeoHash divides the world into base-32 cells with shared prefixes for nearby points. At precision 6 (~1.2 km cells), 200M businesses map to ~500K cells — each cell holds ~400 businesses, small enough for in-memory sorted scan. QuadTree adapts to density (more splits in cities) but requires tree traversal per query. S2/H3 are better for globe-scale routing but add complexity for a Yelp-style local search. For 100K search QPS, GeoHash with 8 neighboring cells (to handle boundary cases) plus Haversine second-pass filtering is the sweet spot. Redis GEO works for Nearby Friends (10M users) but not 200M static businesses.",
      "level": "senior"
    },
    {
      "question": "How would you design spatial indexing in Redis for Nearby Friends?",
      "answer": "Nearby Friends needs sub-second location freshness for 10M active users at 2.5M updates/sec. Redis GEO stores user_id → (lat, lng) in a GEOADD key per city region. On location ping: GEOADD updates position; on friend query: GEORADIUSBYMEMBER returns friends within radius in O(N+log(M)). Partition by city bounding box — San Francisco users go to geo:sf, not a global key. At 2.5M updates/sec, shard across 50 Redis instances (~50K updates/sec each). Alternative: in-memory QuadTree per city in the app server avoids Redis network hop but loses persistence on crash. Alert on GEOADD latency p99 exceeding 5 ms.",
      "level": "senior"
    },
    {
      "question": "How would you design radius search for businesses?",
      "answer": "Given (lat, lng, radius_meters, category), the Proximity Search Service: (1) compute GeoHash of user location at precision matching radius, (2) fetch the cell plus 8 neighbors from the in-memory GeoHash index, (3) filter by category bitmask, (4) Haversine second-pass to exact distance, (5) sort by distance then rating. Step 2 returns ~3,600 candidates from 9 cells; step 4 narrows to ~200 within radius; step 5 returns top 50. At 100K QPS, the index must be in-memory (200 GB across 10 index servers). Business details (name, hours, photos) come from Redis cache (biz:{id}) with MySQL fallback. Without the Haversine pass, GeoHash cell corners include false positives up to 40% at cell boundaries.",
      "level": "senior"
    },
    {
      "question": "How would you design ranking by distance and relevance?",
      "answer": "Two-stage ranking keeps latency under 100 ms at 100K QPS. Stage 1 (retrieve): GeoHash radius search returns ~200 candidates sorted by distance. Stage 2 (rank): re-score with weighted formula: score = 0.6 × (1 - distance/max_radius) + 0.3 × (avg_rating/5) + 0.1 × popularity_log. Text query ('pizza') filters candidates via inverted index on business name before geo search — sequence matters: geo filter first (200M → 200), then text (200 → 30), not text first. For staff: learned-to-rank (LambdaMART) replaces hand-tuned weights, trained offline on click-through data. A/B test ranking changes on 1% traffic before full rollout.",
      "level": "staff"
    },
    {
      "question": "How would you design geo-sharding for 200M businesses?",
      "answer": "At 200 GB of business data, a single region's index fits in memory on 10 servers — no global sharding needed initially. Geo-shard by metro bounding box: US-West, US-East, EU, APAC each run an independent Proximity Search Service with its own GeoHash index loaded from regional MySQL replica. Cross-region search is rare (user in SF doesn't search Tokyo restaurants). Nearby Friends geo-shards by city in Redis — 50 cities × 200K users each. When a single metro exceeds 50M businesses (China, India), sub-shard by GeoHash prefix within the region. Kafka CDC (business-changes topic) propagates updates to all index replicas within 30 seconds.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Nearby Friends location ingestion at 25M updates/sec (10× the 2.5M baseline). Redis GEOADD on a single city key becomes CPU-bound. Fix: partition users across 10 Redis shards by user_id hash within each city. Second bottleneck: GeoHash index rebuild on Kafka CDC lag — 10M business updates/day (10×) means index staleness exceeds 5-minute SLO. Scale CDC consumers and switch to incremental cell updates instead of full index rebuild.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — MySQL + GeoHash in application memory (under 10M businesses)",
      "description": "Single MySQL database with lat/lng columns. Application loads GeoHash index into memory on startup. Simple radius query with Haversine. No Redis, no Kafka — 10M businesses fit in 10 GB RAM.",
      "components": [
        "MySQL (business listings with lat/lng)",
        "In-memory GeoHash index",
        "REST search API",
        "Denormalized avg_rating column"
      ],
      "trigger": "100K search QPS exceeds single-server capacity; business count grows past 10M"
    },
    {
      "phase": "Phase 2 — Distributed index + Nearby Friends (10M to 100M businesses)",
      "description": "GeoHash index sharded across 10 search servers. Redis GEO for Nearby Friends (10M users, 2.5M updates/sec). Kafka CDC propagates business updates to index replicas. Redis caches hot business details.",
      "components": [
        "Proximity Search Service (10-node GeoHash cluster)",
        "Redis GEO (Nearby Friends per city)",
        "Kafka CDC (business-changes)",
        "Redis business cache (biz:{id})",
        "WebSocket gateway (friend location streaming)"
      ],
      "trigger": "200M businesses require 200 GB index; friend location updates hit 2.5M/sec"
    },
    {
      "phase": "Phase 3 — Global scale (100M to 200M businesses)",
      "description": "Regional geo-sharding (US-West, US-East, EU, APAC). Location-name polygon search via Elasticsearch GeoJSON index. Learned-to-rank replaces hand-tuned scoring. Review denormalization with upsert constraint (one review per user per business).",
      "components": [
        "Regional Proximity Search clusters",
        "Elasticsearch (location-name polygons, text search)",
        "LambdaMART ranking service",
        "Cross-region MySQL read replicas",
        "Incremental GeoHash cell updates (no full rebuild)"
      ],
      "trigger": "Users search by neighborhood name ('Mission District') not just coordinates; 100K QPS across multiple regions"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Business radius search p99",
        "target": "< 100 ms",
        "rationale": "GeoHash cell lookup + Haversine filter + Redis cache hit for 100K QPS"
      },
      {
        "metric": "Nearby Friends location freshness",
        "target": "< 5 seconds",
        "rationale": "10M users at 1 update per 4 seconds; friends see position within one ping cycle"
      },
      {
        "metric": "Business index freshness after update",
        "target": "< 30 seconds",
        "rationale": "Kafka CDC from MySQL to GeoHash index replicas; new restaurant visible quickly"
      },
      {
        "metric": "Search availability",
        "target": "99.99%",
        "rationale": "Read-heavy (1000:1); degraded mode serves stale index rather than empty results"
      }
    ],
    "incidents": [
      {
        "scenario": "GeoHash boundary false negatives (business at cell edge missed)",
        "detection": "User reports restaurant visible on map but not in search results; support tickets cluster around specific coordinates",
        "mitigation": "Always query 8 neighboring cells; Haversine second-pass confirms exact distance; add integration test for boundary coordinates"
      },
      {
        "scenario": "Redis GEO shard overload during festival (500K users in one city)",
        "detection": "GEOADD latency p99 exceeds 50 ms; friend location updates queue up",
        "mitigation": "Pre-shard city into 10 Redis GEO keys by user_id prefix; scale Redis cluster; reduce update frequency to 10 seconds during event"
      },
      {
        "scenario": "Kafka CDC lag causes stale business data in search index",
        "detection": "Newly opened restaurant not appearing after 5 minutes; CDC consumer lag alert",
        "mitigation": "Scale CDC consumers; switch to incremental cell update; serve MySQL fallback for recently updated businesses"
      }
    ],
    "costDrivers": [
      "In-memory GeoHash index: 200 GB across 10 search servers (RAM is primary cost)",
      "Redis GEO cluster: 10M active users × ~100 bytes = 1 GB (cheap compared to search index)",
      "MySQL storage: 200M rows × 1 KB = 200 GB with read replicas",
      "Kafka CDC: low volume at 1M business updates/day (~12/sec)"
    ],
    "multiRegion": "Business data is partitioned by metro region — each region runs an independent search cluster. Nearby Friends uses regional Redis GEO. Cross-region search routes via GeoDNS to the nearest regional cluster. MySQL primary per region with async replication for disaster recovery."
  }
} as any,
  title: "Design a Proximity Server (Yelp / Nearby Friends)",
  order: 20,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether the scope is nearby places, nearby friends, or both. Update frequency for moving objects and default query radius shape the entire geospatial design.</p>
          <ul>
          <li><strong>Search nearby places</strong>: Given user's location and a radius, return nearby businesses/places (restaurants, gas stations, etc.)</li>
          <li><strong>Filter by category</strong>: Filter results by type (restaurant, hospital, ATM, etc.)</li>
          <li><strong>Sort by</strong>: Distance, rating, popularity, relevance</li>
          <li><strong>Business details</strong>: Name, address, phone, hours, photos, reviews</li>
          <li><strong>Add/update business</strong>: Business owners can add and update their listings</li>
          <li><strong>Reviews and ratings</strong>: Users can write reviews and rate businesses</li>
          <li><strong>Nearby Friends</strong> (variant): Show friends who are nearby in real-time</li>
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
          <p>Your interviewer will care most about spatial query latency and location write throughput on this problem. The read-heavy ratio justifies aggressive geospatial indexing and cell-based caching.</p>
          <ul>
          <li><strong>Low Latency</strong>: Nearby search results in &lt; 100 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Read-Heavy</strong>: 100:1 read to write (business data changes infrequently)</li>
          <li><strong>Scalability</strong>: 200M+ businesses, 500M+ DAU</li>
          <li><strong>Geospatial Efficiency</strong>: Efficient spatial queries over large datasets</li>
          <li><strong>Real-time</strong> (for Nearby Friends): Location updates within seconds</li>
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
        <p>Run this math before you shard the geospatial index. Object count, update rate, and query QPS tell you whether grid-based partitioning or geohash prefix routing fits.</p>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: scope nearby places vs nearby friends upfront — friends need real-time location writes; places are mostly static.</p>
          </div>
          <p>
            Walk your interviewer through the diagram by read vs write path. Static businesses are indexed in a geospatial structure partitioned by grid cell.
            For nearby friends, location updates stream in via WebSocket and overwrite the user&apos;s cell entry. Radius queries hit only the cells overlapping the search area, then results are sorted by distance and filtered.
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
            Index structure and update path are tightly coupled — we&apos;ll cover both before discussing query serving.
          </p>
          <p>
            Business search is read-heavy with infrequent writes; friend location is write-heavy with
            frequent reads. Each mode needs a different spatial index and caching strategy. The sections
            below compare GeoHash, QuadTree, and Redis GEO approaches and walk through the radius search algorithm.
          </p>
          <section>
            <p>Spatial indexing makes nearby queries fast.</p>
            <h3>Core Algorithm: Geospatial Indexing</h3>
            <p><strong>Option 1: GeoHash</strong></p>
            <p>Divide the world into 2 halves alternately (longitude, latitude), encode as Base32. Nearby locations share a common GeoHash prefix.</p>
            <CodeBlock language="text" code={geohashExplain} />
            
            <p><strong>Option 2: QuadTree ⭐ (recommended for in-memory)</strong></p>
            <p>Start with the entire world as the root node. Recursively divide each node into 4 quadrants (NW, NE, SW, SE) until a node has ≤ K businesses (e.g., K=100). Leaf nodes contain the actual business locations.</p>
            <CodeBlock language="text" code={quadTreeExplain} />

            <p><strong>Option 3: Google S2 Geometry</strong></p>
            <ul>
              <li>Uses a space-filling curve (Hilbert curve) to map 2D space to 1D</li>
              <li>Each cell has a 64-bit Cell ID</li>
              <li>Minimal cell covering set logic for arbitrary shapes and polygons</li>
              <li>More uniform cell sizes than GeoHash</li>
              <li>Used by: Google Maps, Foursquare</li>
            </ul>

            <p><strong>Option 4: Uber H3 Index</strong></p>
            <ul>
              <li>Hexagonal grid system rather than square/rectangular</li>
              <li>Hexagons have uniform distance to all 6 immediate neighbors (unlike squares, where diagonal distance is different)</li>
              <li>Resolution 9 (~174m edge) for precise tracking; Resolution 7 (~1.2km edge) for surge pricing zones</li>
              <li>Finding neighbors is a fast O(1) memory lookup</li>
            </ul>
          </section>
          <section>
            <p>Radius queries hit overlapping grid cells, then sort and filter — this is the hot read path.</p>
            <h3>Proximity Search Service</h3>
            <ol>
              <li>Receive query: <code>{"{lat, lng, radius, category, sort_by}"}</code></li>
              <li>Query geospatial index (QuadTree) for businesses in radius</li>
              <li>Filter by category</li>
              <li>Rank by sort criteria (distance, rating, relevance)</li>
              <li>Enrich with business details from Redis cache (or fallback to MySQL)</li>
              <li>Return paginated results</li>
            </ol>
          </section>
          <section>
            <p>Business listings are mostly static — index once, update on owner edits.</p>
            <h3>Business Service</h3>
            <ul>
              <li>CRUD operations for business listings</li>
              <li>On create/update → update MySQL → async update geospatial index</li>
              <li>Hot business profiles cached in Redis to minimize database loads</li>
            </ul>
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Kafka CDC: Incremental QuadTree Updates</h3>
            <ul>
              <li>Full QuadTree rebuild from MySQL runs nightly (~5 minutes for 200M businesses)</li>
              <li><strong>Debezium CDC</strong> on MySQL captures row-level changes → publishes to Kafka topic <code>business-changes</code></li>
              <li>QuadTree server consumes changes:
                <ul>
                  <li>Insert: Add business to leaf node; if leaf exceeds K=100, split into 4 quadrants</li>
                  <li>Update location: Remove from old leaf, insert into new leaf</li>
                  <li>Update metadata: Update in-place</li>
                  <li>Delete: Remove from leaf node</li>
                </ul>
              </li>
              <li>CDC stream also updates Redis business cache and Redis GeoIndex</li>
              <li>Lag: business changes reflected in search within ~2 seconds</li>
            </ul>
          </section>
          <section>
            <p>Nearby friends need real-time writes — quantize coordinates for privacy before indexing.</p>
            <h3>Nearby Friends: Real-Time Architecture</h3>
            <ul>
              <li>Different from business search (businesses are static; friends move)</li>
              <li><strong>How it works</strong>:
                <ul>
                  <li>Each user streams location every 4 seconds via WebSocket</li>
                  <li>Location stored in Redis Geo Set (user_locations)</li>
                  <li>When user opens "Nearby Friends": query Redis for each friend's distance</li>
                  <li>Optimization: Use GeoHash to pre-filter and only check friends in same/adjacent GeoHash cells</li>
                </ul>
              </li>
            </ul>
          </section>
          <section>
            <p>Denormalize ratings onto business records so search results do not require a join.</p>
            <h3>Reviews and Rating Denormalization</h3>
            <p>
              At roughly 100K reviews per day (~1 write/sec), reviews stay in the same MySQL database as
              businesses — no separate review service or message queue is needed. Each review insert updates
              the business row&apos;s <code>avg_rating</code> and <code>review_count</code> columns in the
              same transaction. A UNIQUE constraint on (user_id, business_id) enforces one review per user
              per business via upsert. Search reads the denormalized rating from Redis cache or the GeoHash
              index without joining a reviews table.
            </p>
          </section>
          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
          <p>Update location and nearby query are the two core endpoints.</p>
          <section>
            <h3>Search Nearby</h3>
            <CodeBlock language="http" code={getNearbyApi} />
          </section>
          <section>
            <h3>Get Business Details</h3>
            <CodeBlock language="http" code={"GET /api/v1/businesses/{business_id}"} />
          </section>
          <section>
            <h3>Add/Update Business</h3>
            <CodeBlock language="http" code={"POST /api/v1/businesses\n{ \"name\": \"Joe's Pizza\", \"lat\": 37.7751, \"lng\": -122.4190, ... }"} />
          </section>
          <section>
            <h3>Nearby Friends (Real-Time Variant)</h3>
            <CodeBlock language="text" code={nearbyFriendsWS} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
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
          <p>Geospatial index entries keyed by cell ID; optional Redis for hot nearby results.</p>
          <section>
            <h3>MySQL: Business Listings</h3>
            <CodeBlock language="sql" code={businessesSchema} />
          </section>
          <section>
            <h3>In-Memory QuadTree Node</h3>
            <CodeBlock language="java" code={quadTreeCode} />
          </section>
          <section>
            <h3>Redis: Business Cache & GeoIndex</h3>
            <CodeBlock language="text" code={redisIndexExample} />
          </section>
          <section>
            <h3>Redis: Nearby Friends (Real-Time)</h3>
            <CodeBlock language="text" code={redisNearbyFriends} />
          </section>
          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={"Topic: business-changes (Debezium CDC from MySQL)\n  Partition key: business_id\n  Consumers: GeoHash index updater, Redis biz:{id} cache invalidation"} />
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
          <p>Index lag on fast-moving objects, boundary effects at cell edges, and hot cells.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "QuadTree server failure", solution: "Multiple replicas; rebuild from MySQL in < 5 minutes" },
              { concern: "MySQL read failure", solution: "Read replicas in multiple AZs" },
              { concern: "Stale geospatial index", solution: "Incremental updates during day; full rebuild nightly" },
              { concern: "Cache miss storm", solution: "Request coalescing + stale-while-revalidate" },
            ]}
          />
          <section>
            <h3>Specific: GeoHash / Cell Boundary Problem</h3>
            <ul>
              <li>A user at the edge of a cell might miss businesses just across the border</li>
              <li><strong>Solution</strong>: Always search the 8 neighboring cells in addition to the user's cell</li>
              <li>For QuadTree: expand search to sibling nodes when results near the boundary</li>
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
          <p>Privacy (fuzzed locations), geofencing, and historical trails are follow-ups.</p>
          <section>
            <h3>Scaling the QuadTree</h3>
            <ul>
              <li>200M businesses × 32 bytes ≈ 6.4 GB → fits easily on a single server</li>
              <li>Replicate to multiple servers (read replicas) for high QPS</li>
              <li>For extremely large datasets: shard by geographic region (US, Europe, Asia)</li>
            </ul>
          </section>
          <section>
            <h3>Density-Based Search Radius</h3>
            <ul>
              <li>In Manhattan (dense): default radius = 500 m</li>
              <li>In rural areas: default radius = 50 km</li>
              <li>Adaptive: start with small radius, expand until &gt;= 10 results</li>
            </ul>
          </section>
          <section>
            <h3>Business Hours and Open/Closed Status</h3>
            <ul>
              <li>Store hours per day as JSON: <code>{"{\"mon\": {\"open\": \"09:00\", \"close\": \"22:00\"}, ...}"}</code></li>
              <li>On search: filter by "open now" using user's timezone (determined from location via timezone lookup table)</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and places vs friends scope (3 min)</li>
                <li>Geospatial grid indexing for radius queries (8 min)</li>
                <li>WebSocket location update ingestion (6 min)</li>
                <li>Privacy via coordinate quantization (4 min)</li>
                <li>Hot-cell caching for dense urban areas (4 min)</li>
              </ul>
            </li>
              <li><strong>Scope first:</strong> Two related problems — static business search (Yelp, 200M POIs) vs dynamic Nearby Friends (10M users). Use separate indexes; do not merge write paths.</li>
              <li>Frame as a geospatial nearest-neighbor problem with strict latency SLO — index choice (geohash grid vs quadtree) comes first.</li>
              <li>Explain location update ingestion via WebSocket and write to a spatial index sharded by geohash prefix.</li>
              <li>Cover privacy: quantize coordinates to grid cells, never expose exact GPS to friends without consent.</li>
              <li>Discuss Caching Patterns for hot urban cells where query density exceeds single-shard capacity.</li>
              <li>Mention ephemeral location TTL — stale entries must expire or friends see phantom nearby users.</li>
              <li>Common pitfall: haversine distance on every user pair — O(n²) brute force fails; always index first, filter second.</li>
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
          <p>Your interviewer will push on spatial index structure. Walk through grid vs geohash vs R-tree and state what you&apos;d pick for nearby-place search.</p>
          <section>
            <h3>GeoHash vs QuadTree vs Redis GeoSet vs S2 vs H3</h3>
            <CodeBlock language="text" code={tradeOffsTable} />
            <p><strong>Rule of thumb:</strong> Static data (businesses, POIs) → QuadTree or GeoHash. Moving data (users, vehicles, drivers) → Redis GeoSet.</p>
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
