import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total businesses", value: "200M" },
  { metric: "Business record size", value: "1 KB" },
  { metric: "Total business data", value: "200 GB" },
  { metric: "Search QPS", value: "100K" },
  { metric: "Business updates / day", value: "1M (low frequency)" },
  { metric: "Nearby Friends: Active users streaming location", value: "10M" },
  { metric: "Location updates / sec", value: "2.5M (10M users Ã— 1 per 4s)" },
];

export const content: ProblemContent = {
  slug: "20-proximity-server",
  category: "geo-location",
  difficulty: "medium",
  stars: 3,
  title: "Design a Proximity Server (Yelp / Nearby Friends)",
  order: 20,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Search nearby places</strong>: Given user's location and radius, return nearby businesses/places</li>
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
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Nearby search results in &lt; 100 ms</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Read-Heavy</strong>: 100:1 read to write (business data changes infrequently)</li>
          <li><strong>Scalability</strong>: 200M+ businesses, 500M+ DAU</li>
          <li><strong>Geospatial Efficiency</strong>: Efficient spatial queries over large datasets</li>
          <li><strong>Real-Time</strong> (for Nearby Friends): Location updates within seconds</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable
          headers={["Metric", "Value"]}
          rows={capacityRows}
        />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <>
          <p><em>The proximity server uses a QuadTree in-memory index for fast geospatial search, backed by MySQL for persistent storage, Redis for caching, and Kafka CDC for incremental index updates.</em></p>
          <AsciiDiagram diagram={architectureAscii} />
        </>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Core Algorithm: Geospatial Indexing</h3>
            <h4>Approach 1: GeoHash</h4>
            <p>Divide the world into 2 halves alternately (longitude, latitude), encode as Base32. Nearby locations share a common GeoHash prefix. Search: compute user's GeoHash at precision 5 (4.9 km cells), find businesses in cell + 8 neighboring cells, filter by actual distance. Pros: simple, works with B-tree indexes. Cons: edge cases at cell boundaries, uneven cell sizes near poles.</p>
            <h4>Approach 2: QuadTree â­ (recommended for in-memory)</h4>
            <p>Start with entire world as root, recursively divide into 4 quadrants until each node has â‰¤ K businesses (e.g., 100). Query: traverse from root to matching leaf in O(log N) â€” typically 4-6 levels. If not enough results, expand to parent's sibling leaves. Building: O(N log N). Search: O(log N + M). Memory: 200M businesses Ã— 32 bytes = ~6.4 GB (fits in a single server). Rebuild nightly.</p>
            <h4>Approach 3: Google S2 Geometry</h4>
            <p>Uses Hilbert curve space-filling curve to map 2D to 1D. Each cell has a 64-bit Cell ID. More uniform cell sizes than GeoHash. Used by Google Maps, Foursquare.</p>
          </section>

          <section>
            <h3>Proximity Search Service</h3>
            <ol>
              <li>Receive query: <code>{'{'}lat, lng, radius, category, sort_by{'}'}</code></li>
              <li>Query geospatial index for businesses in radius</li>
              <li>Filter by category</li>
              <li>Rank by sort criteria (distance, rating, relevance)</li>
              <li>Enrich with business details from MySQL/Redis cache</li>
              <li>Return paginated results</li>
            </ol>
          </section>

          <section>
            <h3>Kafka CDC â€” Incremental QuadTree Updates</h3>
            <p>Full QuadTree rebuild from MySQL runs nightly (~5 minutes). During the day, Debezium CDC on MySQL captures row-level changes â†’ publishes to Kafka topic <code>business-changes</code>. QuadTree server consumes: insert (add to leaf, split if exceeds K=100), update location (remove from old leaf, insert into new), update metadata (in-place), delete (remove from leaf). Lag: business changes reflected within ~2 seconds.</p>
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Search Nearby</h3>
            <CodeBlock language="http" code={`GET /api/v1/search/nearby?lat=37.7749&lng=-122.4194&radius=5000&category=restaurant&sort=distance&limit=20
Response: 200 OK
{
  "businesses": [{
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
    "is_open": true
  }],
  "total": 85
}`} />
          </section>
          <section>
            <h3>Nearby Friends (WebSocket)</h3>
            <CodeBlock language="json" code={`// Client â†’ Server
{ "type": "location_update", "lat": 37.7749, "lng": -122.4194 }

// Server â†’ Client
{ "type": "nearby_friends", "friends": [
  {"user_id": "...", "name": "Alice", "distance_meters": 120, "last_updated": "10s ago"}
]}`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section>
            <h3>MySQL â€” Business Listings</h3>
            <CodeBlock language="sql" code={`CREATE TABLE businesses (
    business_id     BIGINT PRIMARY KEY,
    name            VARCHAR(256),
    category        VARCHAR(64),
    address         TEXT,
    lat             DECIMAL(10,7),
    lng             DECIMAL(10,7),
    geohash         VARCHAR(12),
    phone           VARCHAR(20),
    price_level     TINYINT,
    rating          DECIMAL(2,1),
    review_count    INT DEFAULT 0,
    hours           JSON,
    is_active       BOOLEAN DEFAULT TRUE,
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP,
    INDEX idx_geohash (geohash),
    INDEX idx_category_geohash (category, geohash)
);`} />
          </section>
          <section>
            <h3>In-Memory QuadTree Node</h3>
            <CodeBlock language="java" code={`class QuadTreeNode {
    double x1, y1, x2, y2;    // bounding box
    List<Business> businesses; // non-null only for leaf nodes (max 100)
    QuadTreeNode NW, NE, SW, SE;
}

class Business {
    long businessId;
    double lat, lng;
    String category;
    float rating;
}`} />
          </section>
          <section>
            <h3>Redis â€” Business Cache & Nearby Friends</h3>
            <CodeBlock language="text" code={`# Business details cache
biz:{business_id} â†’ Hash { name, category, lat, lng, rating, ... } TTL: 3600

# Redis GeoIndex
GEOADD businesses:restaurant {lng} {lat} {business_id}
GEORADIUS businesses:restaurant {lng} {lat} 5 km WITHCOORD WITHDIST COUNT 20 ASC

# Nearby Friends
GEOADD user_locations {lng} {lat} {user_id}
GEODIST user_locations {user_id} {friend_id} m`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "QuadTree server failure", solution: "Multiple replicas; rebuild from MySQL in < 5 minutes" },
            { concern: "MySQL read failure", solution: "Read replicas in multiple AZs" },
            { concern: "Stale geospatial index", solution: "Incremental updates during day; full rebuild nightly" },
            { concern: "Cache miss storm", solution: "Request coalescing + stale-while-revalidate" },
            { concern: "GeoHash boundary problem", solution: "Always search 8 neighboring cells; QuadTree expands to sibling nodes" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "â—Ž",
      content: (
        <div className="stack-md">
          <section>
            <h3>Scaling the QuadTree</h3>
            <p>200M businesses Ã— 32 bytes â‰ˆ 6.4 GB â†’ fits on a single server. For redundancy: replicate to multiple servers. For extremely large datasets: shard by region (US, Europe, Asia).</p>
          </section>
          <section>
            <h3>Density-Based Search Radius</h3>
            <p>In Manhattan (dense): default radius = 500 m. In rural areas: default radius = 50 km. Adaptive: start with small radius, expand until &gt;= 10 results.</p>
          </section>
          <section>
            <h3>Business Hours and Open/Closed Status</h3>
            <p>Store hours per day as JSON. On search, filter by "open now" using user's timezone (determined from location via timezone lookup table).</p>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>GeoHash vs QuadTree vs Redis GeoSet vs S2</h3>
            <ContentTable
              headers={["Approach", "Scale", "Pros", "Cons", "Best For"]}
              rows={[
                { approach: "GeoHash (DB index)", scale: "200M+", pros: "Simple, SQL compatible, B-tree index", cons: "Cell boundary edge cases, need 8-neighbor search", best: "Small datasets, MySQL/Postgres geo" },
                { approach: "QuadTree â­ (in-memory)", scale: "200M+", pros: "Fast, <6.4 GB for 200M biz, flexible query", cons: "Requires dedicated servers, rebuild overhead", best: "Yelp-scale static data" },
                { approach: "Redis GeoSet", scale: "100M", pros: "Zero infra, built-in GEORADIUS", cons: "No polygon queries, precision degrades near poles", best: "Simple proximity (Tinder, Uber)" },
                { approach: "Google S2", scale: "Unlimited", pros: "Most accurate, hierarchical, Hilbert curve", cons: "Application-level library, no built-in DB", best: "Complex geo queries" },
              ]}
            />
            <p><strong>Rule of thumb</strong>: Static data (businesses, POIs) â†’ QuadTree or GeoHash. Moving data (users, vehicles, drivers) â†’ Redis GeoSet.</p>
          </section>

          <section>
            <h3>Grid Search vs Pure Radius Trade-off</h3>
            <p><strong>Cell-based</strong> (GeoHash/QuadTree): Fast single index lookup, but returns rectangular area (must post-filter with Haversine distance). <strong>Sorted distance</strong> (brute force): Only works if candidates are well-bounded (&lt; 100K). <strong>Best practice</strong>: Cell query for candidate set (~1K businesses), then exact Haversine distance filter, sort by distance, paginate.</p>
            <p>For short distances (&lt; 50 km): flat-earth approximation works with 0.1% accuracy: <code>d = sqrt((Î”lat)Â² + (Î”lng Ã— cos(lat))Â²) Ã— 111 km/degree</code> â€” much faster than Haversine.</p>
          </section>

          <section>
            <h3>Nearby Friends: Location Privacy</h3>
            <p>Privacy concern: sharing exact GPS exposes home/work. Solution: precision-reduced location sharing. Level 1 (exact): share full GPS â€” reveals exact building (avoid). Level 2 â­ (fuzzy): truncate to 3 decimal places (~100m radius) â€” "Alice is about 500m away." Level 3 (GeoHash cell): 4.9 km cells â€” "in the area." Backend stores precise location in Redis (TTL: 5 min), but API returns only distance in meters, never raw coordinates.</p>
          </section>
        </div>
      ),
    },
  ],
};
