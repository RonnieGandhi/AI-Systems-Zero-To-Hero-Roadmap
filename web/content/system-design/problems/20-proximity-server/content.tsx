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



const kafkaEventDesign = `Topic: proximity_server-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "proximity_server-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: proximity_server-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Proximity Server (Yelp / Nearby Friends): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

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
  "preamble": {
    "prompt": "Design Proximity Server (Yelp / Nearby Friends).",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Geohash vs QuadTree vs S2, Spatial indexing in Redis, Radius search?",
        "why": "Forces scope negotiation — senior candidates trim before drawing boxes."
      },
      {
        "question": "What scale should we design for — DAU, QPS, data volume?",
        "why": "Drives every capacity decision; shows structured thinking."
      },
      {
        "question": "What are the read vs write patterns on the critical path?",
        "why": "Determines caching, DB choice, and replication topology."
      },
      {
        "question": "What consistency and durability guarantees are required?",
        "why": "Separates strong-consistency paths from eventual ones — a senior differentiator."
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
      "Single metro / region unless interviewer asks for multi-city",
      "Mobile clients with intermittent connectivity — server is source of truth",
      "Managed geo + messaging infra (Kafka, Redis, RDS) is acceptable"
    ]
  },
  "probes": [
    {
      "question": "How would you design Geohash vs QuadTree vs S2?",
      "answer": "Geohash vs QuadTree vs S2: H3 hex cells give equidistant neighbors; S2 has edge distortion. Index driver_id in cell → Redis ZSET with last_seen. Resolution: res 9 (~174m) urban, res 8 highway. Update: remove from old cell, add to new on each ping.",
      "level": "senior"
    },
    {
      "question": "How would you design spatial indexing in Redis?",
      "answer": "spatial indexing in Redis: When designing spatial indexing in redis in proximity server, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare spatial indexing in redis to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design radius search?",
      "answer": "radius search: When designing radius search in proximity server, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare radius search to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "senior"
    },
    {
      "question": "How would you design ranking by distance + relevance?",
      "answer": "ranking by distance + relevance: offline features → LambdaMART/neural LTR. Two-stage retrieve + rank. NDCG offline; A/B online.",
      "level": "staff"
    },
    {
      "question": "How would you design geo-sharding?",
      "answer": "geo-sharding: shard by tenant_id or hash(key); virtual nodes for even spread. RF=3, W=2 R=2 for strong quorum reads. Active-passive multi-region first; active-active needs conflict strategy. Automate failover with health checks + DNS/connection drain. State RPO/RTO explicitly in the design review.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "Location update ingestion — write QPS to geo-index exceeds single-cell capacity; matching latency degrades. Fix: partition by H3 cell, batch location pings, scale matching service independently from ingestion.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core proximity server flows. Optimize for shipping speed and correctness over scale.",
      "components": [
        "Single region",
        "Primary DB + Redis cache",
        "Synchronous core path",
        "Basic monitoring"
      ],
      "trigger": "p99 latency exceeds SLO or DB CPU sustained above 70%"
    },
    {
      "phase": "Phase 2: Growth (100K to 10M users)",
      "description": "Split read/write paths, introduce async processing for non-critical work, add caching layers and horizontal scaling.",
      "components": [
        "Read replicas or CQRS",
        "Message queue for async work",
        "CDN / edge caching",
        "Service-level SLOs"
      ],
      "trigger": "Hot keys, fan-out bottlenecks, or ops toil from manual scaling"
    },
    {
      "phase": "Phase 3: Scale (10M+ users)",
      "description": "Shard data plane, multi-region active-active or active-passive, formal DR runbooks, cost optimization.",
      "components": [
        "Database sharding / partitioning",
        "Multi-region replication",
        "Auto-scaling + chaos testing",
        "Dedicated platform/SRE ownership"
      ],
      "trigger": "Regional failure domain risk, compliance data residency, or linear cost growth unsustainable"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Core user-facing availability",
        "target": "99.95%",
        "rationale": "Budget for planned maintenance + unplanned failures without user-visible outage."
      },
      {
        "metric": "p99 latency (critical path)",
        "target": "Problem-specific — state target early and tie to capacity math",
        "rationale": "Interview credibility comes from connecting SLO to architecture choices."
      },
      {
        "metric": "Error rate (5xx)",
        "target": "< 0.1%",
        "rationale": "Distinguishes transient blips from systemic failure requiring rollback."
      },
      {
        "metric": "Data durability",
        "target": "99.999999999% (11 nines) for committed writes",
        "rationale": "Define which operations require fsync/quorum vs async replication."
      }
    ],
    "incidents": [
      {
        "scenario": "Primary database unavailable",
        "detection": "Health check failures, connection pool exhaustion alerts, elevated 5xx",
        "mitigation": "Failover to replica / promote standby; enable read-only degraded mode if writes impossible; queue writes if async path exists"
      },
      {
        "scenario": "Traffic spike (10× normal)",
        "detection": "RPS anomaly alert, autoscaling lag, latency SLO burn rate",
        "mitigation": "Rate limit non-critical endpoints; scale read path horizontally; pre-warm caches; shed load on expensive operations"
      },
      {
        "scenario": "Bad deploy causing elevated errors",
        "detection": "Canary metric regression, error budget burn, deployment correlation",
        "mitigation": "Automated rollback within 5 minutes; feature flag kill switch; maintain N-1 compatibility"
      }
    ],
    "costDrivers": [
      "Egress bandwidth and CDN (often dominates media/data-heavy systems)",
      "Database storage + IOPS at scale (plan compaction, TTL, tiering)",
      "Compute for async pipelines (right-size workers, spot instances for batch)",
      "Managed service premiums vs operational headcount trade-off"
    ],
    "multiRegion": "Start single-region with cross-AZ redundancy. Add read replicas in secondary region for DR. Move to active-active only when latency SLO or data residency requires it — accept conflict resolution complexity explicitly."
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
        <ul>
          <li><strong>Search nearby places</strong>: Given user's location and a radius, return nearby businesses/places (restaurants, gas stations, etc.)</li>
          <li><strong>Filter by category</strong>: Filter results by type (restaurant, hospital, ATM, etc.)</li>
          <li><strong>Sort by</strong>: Distance, rating, popularity, relevance</li>
          <li><strong>Business details</strong>: Name, address, phone, hours, photos, reviews</li>
          <li><strong>Add/update business</strong>: Business owners can add and update their listings</li>
          <li><strong>Reviews and ratings</strong>: Users can write reviews and rate businesses</li>
          <li><strong>Nearby Friends</strong> (variant): Show friends who are nearby in real-time</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Nearby search results in &lt; 100 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Read-Heavy</strong>: 100:1 read to write (business data changes infrequently)</li>
          <li><strong>Scalability</strong>: 200M+ businesses, 500M+ DAU</li>
          <li><strong>Geospatial Efficiency</strong>: Efficient spatial queries over large datasets</li>
          <li><strong>Real-time</strong> (for Nearby Friends): Location updates within seconds</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <CapacityTable rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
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
            <h3>Business Service</h3>
            <ul>
              <li>CRUD operations for business listings</li>
              <li>On create/update → update MySQL → async update geospatial index</li>
              <li>Hot business profiles cached in Redis to minimize database loads</li>
            </ul>
          </section>
          <section>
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
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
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
