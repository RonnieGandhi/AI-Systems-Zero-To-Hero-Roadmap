import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Total venues", value: "100M" },
  { metric: "DAU", value: "15M" },
  { metric: "Check-ins / day", value: "10M" },
  { metric: "Check-ins / sec", value: "~115 (peak 500)" },
  { metric: "Venue search queries / sec", value: "10K" },
  { metric: "Recommendation queries / sec", value: "5K" },
  { metric: "Tips / day", value: "2M" },
  { metric: "Total venue data", value: "100M Ã— 2 KB = 200 GB" },
];

const checkinApi = `POST /api/v1/checkins
{
  "venue_id": "v-uuid",
  "lat": 37.7749,
  "lng": -122.4194,
  "shout": "Best croissants ever! ðŸ¥",
  "photo_url": "https://cdn.example.com/photos/abc.jpg",
  "visibility": "friends"
}
Response: 201 Created
{
  "checkin_id": "ci-uuid",
  "venue": {"name": "Tartine Bakery", "category": "Bakery"},
  "points_earned": 5,
  "is_mayor": false
}`;

const searchVenues = `GET /api/v1/venues/search?q=pizza&lat=37.7749&lng=-122.4194&radius=2000&category=restaurant&min_rating=4.0&limit=20`;

const explore = `GET /api/v1/explore?lat=37.7749&lng=-122.4194&limit=20&time=2025-03-14T19:00:00Z`;

const addTip = `POST /api/v1/venues/{venue_id}/tips
{
  "text": "Try the almond croissant â€” it's life-changing!",
  "photo_url": "https://cdn.example.com/photos/tip.jpg"
}`;

const friendFeed = `GET /api/v1/feed/friends?limit=20&cursor={last}`;

const pgSchema = `CREATE TABLE venues (
    venue_id        UUID PRIMARY KEY,
    name            VARCHAR(255) NOT NULL,
    category_id     INT NOT NULL,
    location        GEOMETRY(Point, 4326) NOT NULL,
    lat             DECIMAL(10,7), lng DECIMAL(10,7),
    address         TEXT, city VARCHAR(100), country_code CHAR(2),
    phone           VARCHAR(20), website TEXT,
    price_tier      SMALLINT, rating DECIMAL(2,1),
    checkin_count   INT DEFAULT 0, tip_count INT DEFAULT 0,
    hours           JSONB, verified BOOLEAN DEFAULT FALSE,
    created_at      TIMESTAMP, updated_at TIMESTAMP,
    SPATIAL INDEX idx_location (location)
);

CREATE TABLE checkins (
    checkin_id      UUID PRIMARY KEY,
    user_id         UUID NOT NULL, venue_id UUID NOT NULL,
    lat DECIMAL(10,7), lng DECIMAL(10,7),
    shout TEXT, photo_url TEXT,
    visibility ENUM('public','friends','private') DEFAULT 'friends',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_user (user_id, created_at DESC),
    INDEX idx_venue (venue_id, created_at DESC)
);

CREATE TABLE tips (
    tip_id  UUID PRIMARY KEY,
    venue_id UUID NOT NULL, user_id UUID NOT NULL,
    text TEXT NOT NULL, photo_url TEXT,
    upvote_count INT DEFAULT 0, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);`;

export const content: ProblemContent = {
  slug: "56-foursquare-checkins",
  title: "Design Foursquare (Check-ins and Recommendations)",
  order: 56,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
        <ul>
          <li><strong>Check-in</strong>: Users check in at venues with optional text/photo</li>
          <li><strong>Venue discovery</strong>: Search nearby venues by category, distance, rating</li>
          <li><strong>Recommendations</strong>: Personalized venue suggestions</li>
          <li><strong>Venue pages</strong>: Rich profiles with photos, tips, hours, menu, ratings</li>
          <li><strong>Tips</strong>: Users leave short tips/reviews</li>
          <li><strong>Lists</strong>: Curated venue lists</li>
          <li><strong>Friends</strong>: Social layer â€” see where friends checked in</li>
          <li><strong>Mayorships</strong>: Most frequent check-in at a venue earns "Mayor" status</li>
          <li><strong>Trending</strong>: Show what's trending nearby right now</li>
          <li><strong>Explore feed</strong>: Discovery feed of nearby popular/new venues</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Nearby venue search in &lt; 200 ms; recommendations in &lt; 500 ms</li>
          <li><strong>Location Accuracy</strong>: Relevant to user's exact location</li>
          <li><strong>Scalability</strong>: 100M+ venues, 50M+ MAU, 10M+ check-ins/day</li>
          <li><strong>Freshness</strong>: New venues appear in minutes; counts update in real-time</li>
          <li><strong>Personalization</strong>: Recommendations improve with history</li>
          <li><strong>Availability</strong>: 99.99%</li>
          <li><strong>Privacy</strong>: Users control check-in visibility</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>Venue Discovery â€” Nearby Search</h3>
            <CodeBlock language="text" code={`Approach 1: PostGIS spatial query
  Accurate, supports complex filters. DB query per request â†’ may not handle 10K QPS.

Approach 2: Elasticsearch geo query â­
  Full-text + geo + filtering in one query. Handles 10K+ QPS.

Recommended: Elasticsearch for user-facing search; PostGIS for admin queries`} />
          </section>
          <section>
            <h3>Check-in Flow</h3>
            <CodeBlock language="text" code={`1. Client sends POST /api/v1/checkins
2. Check-in Service:
   a. Validate venue exists
   b. Anti-fraud: verify user location is within 200m of venue
   c. Create check-in record in PostgreSQL
   d. Publish to Kafka "checkin-events" topic
3. Downstream consumers update feed, mayorship, venue stats, recommendations, trending`} />
          </section>
          <section>
            <h3>Recommendation Service â€” Personalized Venue Discovery</h3>
            <CodeBlock language="text" code={`Recommendation signals:
  1. User Profile Vector (cuisine, price, time preferences)
  2. Collaborative Filtering
  3. Context-Aware: time of day, day of week, weather
  4. Venue Quality: rating, check-in count, tip sentiment

ML Architecture:
  Offline: Spark computes user/venue embeddings (128-dim) nightly
  Online: candidates from ES geo query â†’ score = dot_product Ã— recency Ã— distance Ã— context
  Cache in Redis (TTL: 15 min). Latency budget: ~100 ms total.`} />
          </section>
          <section>
            <h3>Mayorship â€” Gamification Logic</h3>
            <CodeBlock language="text" code={`"Mayor" = user with most check-ins at a venue in the last 60 days

Redis sorted set per venue: mayor:{venue_id} â†’ { user_id: count }

On check-in: ZINCRBY mayor:{venue_id} 1 {user_id}
If new score > current mayor's score â†’ new mayor! Send notifications.

Expiry: Daily cron recalculates counts from PostgreSQL`} />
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
          <section><h3>Check In</h3><CodeBlock language="http" code={checkinApi} /></section>
          <section><h3>Search Nearby Venues</h3><CodeBlock language="http" code={searchVenues} /></section>
          <section><h3>Get Explore Recommendations</h3><CodeBlock language="http" code={explore} /></section>
          <section><h3>Add Tip</h3><CodeBlock language="http" code={addTip} /></section>
          <section><h3>Get Friends' Recent Check-ins</h3><CodeBlock language="http" code={friendFeed} /></section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
      content: (
        <div className="stack-md">
          <section><h3>PostgreSQL + PostGIS</h3><CodeBlock language="sql" code={pgSchema} /></section>
          <section>
            <h3>Redis â€” Caches and Real-time</h3>
            <CodeBlock language="text" code={`mayor:{venue_id} â†’ Sorted Set { user_id: count }
venue:{venue_id} â†’ Hash { name, category, rating, lat, lng }
recs:{user_id}:{geohash} â†’ List of venue_ids (TTL: 900)
trending:{city} â†’ Sorted Set { venue_id: check-in count in last hour }
user_emb:{user_id} â†’ Binary (128-dim float32 vector)
friend_feed:{user_id} â†’ List of recent friend check-in IDs`} />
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
            { concern: "Check-in location fraud", solution: "Haversine distance + velocity check + rate limiting" },
            { concern: "Elasticsearch down", solution: "Fallback to PostGIS for search (degraded but functional)" },
            { concern: "Recommendation service down", solution: "Serve cached recs; fallback to popularity-based" },
            { concern: "Mayorship race condition", solution: "Redis ZINCRBY is atomic" },
            { concern: "Venue data inconsistency", solution: "ES synced from PostgreSQL via CDC (Debezium)" },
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
            <h3>Venue Deduplication</h3>
            <CodeBlock language="text" code={`Dedup pipeline:
  1. Normalize name (lowercase, punctuation, abbreviations)
  2. Geo-cluster within 50m
  3. Name similarity (Jaccard/edit distance)
  4. Category match
  5. ML model: combine features â†’ P(same_venue)
  6. P > 0.85 â†’ auto-merge; 0.5-0.85 â†’ human review`} />
          </section>
          <section>
            <h3>Privacy-Preserving Location History</h3>
            <CodeBlock language="text" code={`1. Store venue_id, not raw GPS (venue location is public)
2. Check-in aging: after 2 years, remove specific timestamps
3. Embeddings are irreversible
4. Friend visibility: server-side filtering
5. GDPR export/delete cascades to all data`} />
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
            <h3>PostgreSQL vs DynamoDB vs Cassandra for Check-ins</h3>
            <CodeBlock language="text" code={`PostgreSQL âœ“: ACID transactions for checkout, PostGIS, rich analytics (JOINs), ~115 writes/sec (trivial)
DynamoDB: 25-item transaction limit, no JOINs, cost adds up
Cassandra: Overkill for this scale, no transactions, no JOINs

At Foursquare scale: PostgreSQL is the right choice. Not everything needs NoSQL.`} />
          </section>
        </div>
      ),
    },
  ],
};
