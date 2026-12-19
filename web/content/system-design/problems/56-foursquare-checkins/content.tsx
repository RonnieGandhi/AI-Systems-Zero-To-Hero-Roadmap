import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Total venues", calculation: "Given (assumption documented in value)", value: "100M" },
  { metric: "DAU", calculation: "Given (15M daily active users)", value: "15M" },
  { metric: "Check-ins / day", calculation: "Given (10M check-ins/day)", value: "10M" },
  { metric: "Check-ins / sec", calculation: "Given", value: "~115 (peak 500)" },
  { metric: "Venue search queries / sec", calculation: "Given (10K QPS peak)", value: "10K" },
  { metric: "Recommendation queries / sec", calculation: "Given (5K QPS peak)", value: "5K" },
  { metric: "Tips / day", calculation: "Given (2M tips/day)", value: "2M" },
  { metric: "Total venue data", calculation: "100M x 2 KB", value: "200 GB" },
];

const checkinApi = `POST /api/v1/checkins
{
  "venue_id": "v-uuid",
  "lat": 37.7749,
  "lng": -122.4194,
  "shout": "Best croissants ever!",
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
  "text": "Try the almond croissant, it is life-changing!",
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
    created_at      TIMESTAMP, updated_at TIMESTAMP
);
CREATE INDEX idx_location ON venues USING GIST(location);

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

const kafkaEventDesign = `topic: checkin-events
partitions: 32
partition_key: user_id # Keeps a user's check-ins ordered for idempotency
retention: 7 days
replication_factor: 3
min.insync.replicas: 2
producer: Check-in Service after PostgreSQL INSERT; sync path returns 201 first
event:
  - event_id
  - checkin_id
  - user_id
  - venue_id
  - lat
  - lng
  - shout
  - visibility
  - timestamp
consumer_groups:
  feed-writer: LPUSH friend_feed:{friend_id} for visible check-ins
  mayorship: ZINCRBY mayor:{venue_id} (atomic, tie-break by timestamp)
  venue-stats: INCR venue checkin_count in Redis
  trending: ZINCRBY trending:{city} (1-hour sliding window)
  recommendations: update user preference vector
  notifications: push "Alice checked in at Tartine"
sync_path: validate → anti-fraud → Postgres INSERT → 201 (< 200ms)
async_path: gamification, feeds, and trending via idempotent consumers
dlq: checkin-events-dlq; alert when mayorship consumer lag > 5 min`;

export const content: ProblemContent = {
  slug: "56-foursquare-checkins",
  quickCard: {
    kind: "hld",
    archetype: "A low-write, read-heavy geo problem. Validate and persist the check-in to Postgres on a sub-200ms path, then let Kafka consumers do mayorship, feeds and trending.",
    decisions: [
      { choice: "PostgreSQL for check-ins", why: "About 115 writes/sec is trivial, and ACID covers a check-in plus tip in one transaction where DynamoDB caps transactions at 25 items." },
      { choice: "Elasticsearch for nearby search with PostGIS as source of truth", why: "ES serves 10K+ QPS with category and rating filters. Debezium CDC adds about 1s of staleness, which discovery tolerates." },
      { choice: "Return 201 after the insert and fan out through Kafka", why: "Feeds, mayorship, trending and push run in consumers that dedupe on `checkin_id`, so replays never double count." },
      { choice: "Mayor as a Redis sorted set scored `count * 1e10 - timestamp`", why: "`ZINCRBY` is atomic and the composite score hands ties to the earliest check-in." },
      { choice: "Layered anti-fraud before the insert", why: "A 200m Haversine radius, a velocity check and a 20 per hour cap stop spoofed locations from corrupting venue analytics." },
    ],
    numbers: [
      { label: "total venues", value: "100M" },
      { label: "check-ins per second", value: "~115 (peak 500)" },
      { label: "venue search queries per second", value: "10K" },
      { label: "check-in API p99", value: "< 200ms" },
    ],
    failures: [
      { what: "Elasticsearch cluster turns yellow and search degrades", fix: "Serve search from PostGIS behind a rate limit, scale the ES data nodes and check Debezium CDC lag." },
      { what: "A trending venue turns `trending:{city}` into a Redis hot key", fix: "Shard the key by geohash prefix, add a local cache at the API layer and apply sliding window decay." },
      { what: "Kafka consumers are down for an hour", fix: "Postgres already holds the truth. Consumers resume from committed offsets and a reconciliation job rebuilds mayorship counts." },
    ],
    followUps: [
      "Redis evicts a mayor sorted set. How do you recover the right mayor?",
      "How would you merge duplicates like Starbucks and Starbucks Coffee placed 40m apart?",
      "How do you serve the friend feed for an account with a very large audience?",
    ],
  },
  category: "geo-location",
  difficulty: "medium",
  companies: ["Airbnb", "Uber", "Foursquare", "Google"],
  relatedConcepts: ["09-sharding-and-partitioning", "06-sql-vs-nosql", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns", "41-geospatial-indexing-geohash-quadtree-and-s2"],
  seniorDepth: {
    "slug": "56-foursquare-checkins",
    "targetLevel": "senior",
    "sheetGuidance": {
      "arch25": "Postgres for check-ins, ES for geo search, Kafka for async side effects. Draw check-in write path and mayorship Redis ZINCRBY. Anti-fraud: 200m radius plus velocity checks.",
      "arch50": "Kafka consumer idempotency, mayorship tie-breaking, ES vs PostGIS trade-off, CDC sync lag. Capacity: 115 writes/sec is trivial, so focus on read path (10K search QPS).",
      "arch75": "Staff: venue dedup ML pipeline, privacy-preserving location history, recommendation embedding freshness, and multi-city trending hot keys."
    },
    "preamble": {
      "prompt": "Design a location-based check-in system like Foursquare. Users check in at venues, discover nearby places, get recommendations, earn mayorships, and see friends' activity.",
      "clarifyingQuestions": [
        {
          "question": "How strict is location verification?",
          "why": "Balancing GPS spoofing prevention with user experience: a 200m radius represents the industry standard, because tighter thresholds cause false rejections indoors."
        },
        {
          "question": "Real-time or async for mayorship and feed updates?",
          "why": "Sync path must be < 200ms, while gamification can lag seconds via Kafka consumers."
        },
        {
          "question": "How do recommendations balance exploration vs exploitation?",
          "why": "Pure CF creates filter bubbles, so geo + context signals need ε-greedy exploration."
        }
      ],
      "inScope": [
        "Check-in with location validation",
        "Nearby venue search (< 200ms)",
        "Personalized recommendations",
        "Mayorship gamification",
        "Friend activity feed",
        "Tips and venue pages"
      ],
      "outOfScope": [
        "Turn-by-turn routing and navigation (covered in Map Rendering and Navigation)",
        "Payment processing at venues",
        "Venue owner merchant dashboard"
      ],
      "assumptions": [
        "100M venues, 15M DAU, 10M check-ins/day (~115/sec)",
        "10K venue search QPS peak",
        "Check-in sync path < 200ms and async side effects < 5s"
      ]
    },
    "probes": [
      {
        "question": "Why PostgreSQL for check-ins at only 115 writes/sec?",
        "answer": "A rate of 115 writes/sec is easily handled by Postgres, while relational storage provides ACID guarantees to persist a check-in and tip in a single transaction, PostGIS for administrative spatial queries, expressive joins for analytics, and operational reliability. DynamoDB restricts transactions to 25 items and lacks relational joins, while Cassandra complicates relational queries without supporting multi-row transactions. The natural scaling path introduces read replicas for analytics, Elasticsearch for full-text and geospatial search, and Redis for hot counters, avoiding premature adoption of complex NoSQL systems. Relational databases with appropriate indexing can scale to thousands of writes per second.",
        "level": "senior"
      },
      {
        "question": "Elasticsearch vs PostGIS for nearby venue search at 10K QPS?",
        "answer": "PostGIS provides precise ST_DWithin spatial queries but typically caps at 100 to 500 QPS per shard without specialized tuning. Elasticsearch geo_distance utilizes inverted indexes and geohash grids to easily support 10K or more QPS while simultaneously filtering by category, price, and user ratings. The primary trade-off is a 1-second CDC replication staleness from Postgres via Debezium, which is completely acceptable for venue discovery. PostGIS remains the durable source of truth while Elasticsearch serves as a read-optimized projection, with the application falling back to PostGIS if Elasticsearch nodes experience downtime.",
        "level": "senior"
      },
      {
        "question": "Mayorship race: two users tie with the same check-in count, who wins?",
        "answer": "Redis ZINCRBY operates atomically per user, but resolving a tie at identical check-in counts requires a deterministic tie-breaker where the user with the earliest check-in timestamp wins. This is implemented using a composite score equal to count multiplied by 1e10 minus the epoch timestamp, ensuring higher check-in counts win while equal counts break ties in favor of earlier arrivals. A daily background reconciliation job recalculates standings directly from Postgres for disputed venues, guarding against Redis memory evictions or prolonged consumer lag. The service issues notifications only when a true mayor transition occurs.",
        "level": "senior"
      },
      {
        "question": "How do you prevent GPS spoofing?",
        "answer": "The platform enforces a layered defense: first, a Haversine distance threshold verifies the device is within 200 meters of the venue, second, a velocity check rejects consecutive check-ins implying speeds over 500 km/h, third, an hourly rate limit caps accounts at 20 check-ins, fourth, mobile device attestation via Play Integrity validates operating system integrity, and fifth, machine learning anomaly detection identifies impossible transit patterns such as consecutive check-ins in distant cities within minutes. False positives are handled through manual appeals backed by photo metadata.",
        "level": "staff"
      },
      {
        "question": "Kafka check-in events: what happens if consumer groups are down for an hour?",
        "answer": "The check-in record in PostgreSQL acts as the authoritative source of truth, so the user receives a successful confirmation immediately. While downstream systems like mayorships, trending algorithms, and friend feeds temporarily lag, consumers resume processing from committed offsets once recovered. An hourly reconciliation job repairs any drifting mayorship counts from PostgreSQL, while trending calculations use sliding windows that naturally age out delayed events. Consumers employ checkin_id deduplication keys to guarantee idempotent processing and prevent duplicate score increments on replay.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Monolith with PostGIS",
        "description": "Single Postgres with PostGIS, synchronous mayorship updates, and direct database queries without Kafka.",
        "components": [
          "PostgreSQL",
          "PostGIS",
          "Sync side effects"
        ],
        "trigger": "Search latency > 500ms or check-in response blocked by side effects"
      },
      {
        "phase": "Phase 2: Elasticsearch and Kafka asynchronous pipeline",
        "description": "Postgres remains the source of truth, Elasticsearch powers search via CDC, and Kafka consumers process feeds, mayorships, and trending venues.",
        "components": [
          "PostgreSQL",
          "Elasticsearch",
          "Debezium CDC",
          "Kafka",
          "Redis"
        ],
        "trigger": "10K search QPS and mayorship races under concurrent check-ins"
      },
      {
        "phase": "Phase 3: Machine learning recommendations and sharding",
        "description": "128-dimensional user embeddings, Redis recommendation caches, offline machine learning venue deduplication, and multi-city trending partitioning.",
        "components": [
          "Spark embeddings",
          "Redis rec cache",
          "Dedup ML pipeline",
          "Trending shards"
        ],
        "trigger": "Recommendation p99 > 500ms and filter bubble complaints"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Check-in API p99",
          "target": "< 200ms",
          "rationale": "Synchronous execution path where the client waits for the response"
        },
        {
          "metric": "Venue search p99",
          "target": "< 200ms",
          "rationale": "Elasticsearch spatial queries on the critical discovery path"
        },
        {
          "metric": "Mayorship update lag",
          "target": "< 5s",
          "rationale": "Asynchronous processing through Kafka where gamification updates can lag slightly"
        }
      ],
      "incidents": [
        {
          "scenario": "Elasticsearch cluster health turns yellow with degraded search",
          "detection": "ES health API yellow, search p99 > 1s, and error rate spike",
          "mitigation": "Fallback to PostGIS with rate limit, scale ES data nodes, and check Debezium CDC lag"
        },
        {
          "scenario": "Trending venue creates a hot key bottleneck in Redis",
          "detection": "Single Redis shard CPU > 90% and trending:{city} key latency spike",
          "mitigation": "Shard by geohash prefix, add a local cache at the API layer, and use sliding window decay"
        }
      ],
      "costDrivers": [
        "ES: 100M venues x 2KB doc = 200GB index + replicas",
        "Postgres: 10M check-ins/day x 365 x 500B = ~1.8 TB/year",
        "ML embedding compute: nightly Spark on 15M users x 128-dim"
      ],
      "multiRegion": "Venues are global and check-ins are stored in user's home region. Search uses geo-routed ES cluster per continent. Trending is per-city (no cross-region consistency needed)."
    }
  },
  title: "Design Foursquare (Check-ins and Recommendations)",
  order: 56,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Focus on check-in validation and nearby venue discovery. The system requires location-verified check-ins, friend feeds, and personalized venue recommendations, while clarifying whether tips and reviews fall within scope.</p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: clarify the check-in radius, because a 50m threshold vs 500m substantially alters fraud detection and indoor user experience.</p>
          </div>
          <ul>
            <li><strong>Check-in</strong>: Users check in at venues with optional text/photo</li>
            <li><strong>Venue discovery</strong>: Search nearby venues by category, distance, rating</li>
            <li><strong>Recommendations</strong>: Personalized venue suggestions</li>
            <li><strong>Venue pages</strong>: Rich profiles with photos, tips, hours, menu, ratings</li>
            <li><strong>Tips</strong>: Users leave short tips/reviews</li>
            <li><strong>Lists</strong>: Curated venue lists</li>
            <li><strong>Friends</strong>: Social layer: see where friends checked in</li>
            <li><strong>Mayorships</strong>: Most frequent check-in at a venue earns &quot;Mayor&quot; status</li>
            <li><strong>Trending</strong>: Show what&apos;s trending nearby right now</li>
            <li><strong>Explore feed</strong>: Discovery feed of nearby popular/new venues</li>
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
          <p>Check-in under a few hundred ms and nearby search under 500ms. Spatial queries are the core.</p>
          <ul>
            <li><strong>Low Latency</strong>: Nearby venue search in &lt; 200 ms; recommendations in &lt; 500 ms</li>
            <li><strong>Location Accuracy</strong>: Relevant to user&apos;s exact location</li>
            <li><strong>Scalability</strong>: 100M+ venues, 50M+ MAU, 10M+ check-ins/day</li>
            <li><strong>Freshness</strong>: New venues appear in minutes and counts update in real-time</li>
            <li><strong>Personalization</strong>: Recommendations improve with history</li>
            <li><strong>Availability</strong>: 99.99%</li>
            <li><strong>Privacy</strong>: Users control check-in visibility</li>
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
          <p>Daily check-in volume and points of interest count drive the spatial index sharding strategy and stream processing capacity.</p>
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
          <p>
            Check-ins are a write-heavy geospatial event with asynchronous fan-out. We validate proximity server-side against geofences established in <Link prefetch={false} href="/system-design/problems/55-geofencing-service" className="content-internal-link">Geofencing Service</Link>, persist records to PostgreSQL, update mayorship counters in Redis, and publish activity to friend feeds via Kafka, while Elasticsearch powers nearby venue discovery and spatial filtering.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: mayorship is tracked via a per-venue Redis sorted set, so mention atomic ZINCRBY operations and periodic decay windows when interviewers ask about leaderboard mechanics.</p>
          </div>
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
          <section>
            <h3>Check-In Validation and Discovery Flow</h3>
            <p>The system evaluates client location coordinates against venue coordinates, confirms physical proximity to prevent fraud, and executes high-throughput spatial queries across millions of registered venues.</p>
          </section>
          <section>
            <h3>Venue Discovery: Nearby Search</h3>
            <ContentTable
              headers={["Approach", "Trade-off"]}
              rows={[
                { Approach: "PostGIS spatial query", "Trade-off": "Accurate, supports complex filters. DB query per request → may not handle 10K QPS." },
                { Approach: "Elasticsearch geo query ⭐", "Trade-off": "Full-text + geo + filtering in one query. Handles 10K+ QPS." },
              ]}
            />
            <p><strong>Recommended:</strong> Elasticsearch for user-facing search; PostGIS for admin queries.</p>
          </section>
          <section>
            <h3>Check-in Flow and Kafka Event Pipeline</h3>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>
          <section>
            <h3>Recommendation Service: Personalized Venue Discovery</h3>
            <p>Recommendation signals:</p>
            <ol>
              <li>User Profile Vector (cuisine, price, time preferences)</li>
              <li>Collaborative Filtering</li>
              <li>Context-Aware: time of day, day of week, weather</li>
              <li>Venue Quality: rating, check-in count, tip sentiment</li>
            </ol>
            <p>ML Architecture:</p>
            <ul>
              <li><strong>Offline</strong>: Spark computes user/venue embeddings (128-dim) nightly</li>
              <li><strong>Online</strong>: take candidates from the ES geo query, then calculate score = dot_product x recency x distance x context</li>
              <li>Cache in Redis (TTL: 15 min). Latency budget: ~100 ms total.</li>
            </ul>
          </section>
          <section>
            <h3>Mayorship: Race Conditions and Tie-Breaking</h3>
            <p><strong>&quot;Mayor&quot;</strong> = user with most check-ins at a venue in the last 60 days.</p>
            <p><strong>Redis</strong>: <code>mayor:{"{venue_id}"}</code> is a Sorted Set containing <code>{"{ user_id: checkin_count_60d }"}</code></p>
            <p>On check-in (async consumer):</p>
            <CodeBlock language="bash" code={`ZINCRBY mayor:{venue_id} 1 {user_id}
ZREVRANGE mayor:{venue_id} 0 0`} />
            <p>If <code>user_id == current_mayor</code>, notify &quot;You&apos;re the new mayor!&quot;</p>
            <p><strong>Race</strong>: when two users tie at the same count, break the tie by earliest check-in timestamp (store score as <code>count * 1e10 - timestamp</code> for lexicographic ordering).</p>
            <p><strong>Daily cron</strong>: recompute from PostgreSQL for venues with disputed mayorships (handles Redis eviction or consumer lag &gt; 24h).</p>
            <p><strong>Stale mayor window</strong>: if no check-in for 60 days, mayorship expires.</p>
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
            <h3>Core Check-in and Discovery Endpoints</h3>
            <p>The service exposes RESTful endpoints for recording presence, searching local venues, retrieving personalized discovery feeds, and following friend activity.</p>
          </section>
          <section><h3>Check In</h3><CodeBlock language="http" code={checkinApi} /></section>
          <section><h3>Search Nearby Venues</h3><CodeBlock language="http" code={searchVenues} /></section>
          <section><h3>Get Explore Recommendations</h3><CodeBlock language="http" code={explore} /></section>
          <section><h3>Add Tip</h3><CodeBlock language="http" code={addTip} /></section>
          <section><h3>Get Friends&apos; Recent Check-ins</h3><CodeBlock language="http" code={friendFeed} /></section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section><h3>PostgreSQL + PostGIS</h3><CodeBlock language="sql" code={pgSchema} /></section>
          <section>
            <h3>Redis: Caches and Real-time</h3>
            <ContentTable
              headers={["Key", "Data structure and value"]}
              rows={[
                { Key: "mayor:{venue_id}", "Data structure and value": "Sorted Set { user_id: count }" },
                { Key: "venue:{venue_id}", "Data structure and value": "Hash { name, category, rating, lat, lng }" },
                { Key: "recs:{user_id}:{geohash}", "Data structure and value": "List of venue_ids (TTL: 900)" },
                { Key: "trending:{city}", "Data structure and value": "Sorted Set { venue_id: check-in count in last hour }" },
                { Key: "user_emb:{user_id}", "Data structure and value": "Binary (128-dim float32 vector)" },
                { Key: "friend_feed:{user_id}", "Data structure and value": "List of recent friend check-in IDs" },
              ]}
            />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable
          headers={["Concern", "Solution"]}
          rows={[
            { concern: "Check-in location fraud", solution: "Haversine distance + velocity check + rate limiting" },
            { concern: "Elasticsearch down", solution: "Fallback to PostGIS for search (degraded but functional)" },
            { concern: "Recommendation service down", solution: "Serve cached recs and fall back to popularity-based" },
            { concern: "Mayorship race condition", solution: "Redis ZINCRBY is atomic" },
            { concern: "Venue data inconsistency", solution: "ES synced from PostgreSQL via CDC (Debezium)" },
          ]}
        />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Venue Deduplication &amp; Ranking</h3>
            <p>
              User-generated venues duplicate quickly (&quot;Starbucks&quot;, &quot;Starbucks Coffee&quot; 40m apart).
              Offline ML dedup merges candidates before they pollute search ranking, and mayorship and trending keys must
              point at canonical <code>venue_id</code> or counts split across duplicates.
            </p>
            <FlowList items={[
              { title: "Normalize name", children: "Lowercase, punctuation, abbreviations." },
              { title: "Geo-cluster", children: "Group candidates within 50m." },
              { title: "Name similarity", children: "Compare Jaccard/edit distance." },
              { title: "Category match", children: "Check that venue categories agree." },
              { title: "ML model", children: "Combine features → P(same_venue)." },
              { title: "Decision", children: "P > 0.85 → auto-merge; 0.5-0.85 → human review." },
            ]} />
          </section>
          <section>
            <h3>Privacy-Preserving Location History</h3>
            <ol>
              <li>Store <code>venue_id</code>, not raw GPS (venue location is public)</li>
              <li>Check-in aging: after 2 years, remove specific timestamps</li>
              <li>Embeddings are irreversible</li>
              <li>Friend visibility: server-side filtering</li>
              <li>GDPR export/delete cascades to all data</li>
            </ol>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>PostgreSQL for durable check-ins, Elasticsearch for geospatial venue search, Kafka for asynchronous fan-out (5 min)</li>
                  <li>Check-in write path: radius validation, persistence, and mayorship ZINCRBY in Redis (6 min)</li>
                  <li>Anti-fraud mechanisms: 200m geofence radius and velocity checks between consecutive check-ins (5 min)</li>
                  <li>Friend feed fan-out: pushing updates to friend activity streams asynchronously via Kafka consumers (5 min)</li>
                  <li>Staff-level topics: venue deduplication, leaderboards, and privacy controls on location history (4 min)</li>
                </ul>
              </li>
              <li>Explain check-in flow: verify user is near venue via geospatial radius, write check-in, and update feeds and leaderboards.</li>
              <li>Cover venue search via geospatial index and text search hybrid using Elasticsearch geo_query.</li>
              <li>Discuss duplicate check-in prevention with idempotent request keys.</li>
              <li>Mention friend activity feed as fan-out-on-write for normal users and fan-out-on-read for high-follower accounts.</li>
              <li>Cover mayorships and badges as asynchronous stream aggregation jobs rather than inline operations on the check-in path.</li>
              <li>Common pitfall: accepting check-ins without GPS proximity validation, because spoofed locations corrupt venue analytics.</li>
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
            <h3>Storage and Spatial Index Trade-Offs</h3>
            <p>
              Evaluating database storage engines, spatial indexing strategies, and caching patterns balances ACID safety against sub-millisecond response times. Compare with caching strategies in <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns & Invalidation</Link> and partitioning models in <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding & Partitioning</Link>.
            </p>
          </section>
          <section>
            <h3>PostgreSQL vs DynamoDB vs Cassandra for Check-ins</h3>
            <ContentTable
              headers={["Database", "Assessment"]}
              rows={[
                { Database: "PostgreSQL ✓", Assessment: "ACID for check-in + tip in one txn, PostGIS geo queries, rich analytics JOINs, ~115 writes/sec (trivial at this scale)" },
                { Database: "DynamoDB", Assessment: "25-item transaction limit, no JOINs, cost adds up for geo queries" },
                { Database: "Cassandra", Assessment: "Overkill for 115 writes/sec, no multi-row transactions" },
              ]}
            />
            <p>At Foursquare scale (~10M check-ins/day): PostgreSQL is correct. Scale path: read replicas for analytics, ES for search, Redis for hot counts.</p>
          </section>
          <section>
            <h3>Elasticsearch vs PostGIS for Venue Search</h3>
            <p><strong>PostGIS</strong>: accurate spatial queries, complex polygon filters, but ~100 QPS per shard without tuning. Good for admin/backfill.</p>
            <p><strong>Elasticsearch geo_query</strong>: an inverted index plus a geo hash grid delivers 10K+ QPS with filters (category, rating, price). Slight staleness (CDC lag ~1s) is acceptable for search. Recommendation: ES for user-facing search, with PostGIS as source of truth synced via Debezium CDC.</p>
          </section>
        </div>
      ),
    },
  ],
};
