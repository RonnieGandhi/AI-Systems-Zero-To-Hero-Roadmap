import type { ProblemContent } from "@/content/content-types";
import Link from "@/components/link";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total businesses", calculation: "Given", value: "200M" },
  { metric: "Business metadata size", calculation: "Given (media stored in S3)", value: "1 KB" },
  { metric: "Total business metadata", calculation: "200M x 1 KB", value: "200 GB" },
  { metric: "Compact index entry", calculation: "Assumed: id, coordinates, category, rating and flags, padded", value: "32 B" },
  { metric: "Spatial index, one full replica", calculation: "200M x 32 B (fits in memory on one server)", value: "6.4 GB" },
  { metric: "Search QPS", calculation: "Given (peak)", value: "100K" },
  { metric: "Business updates / day", calculation: "Given", value: "1M (low frequency)" },
  { metric: "Business updates / sec", calculation: "1M ÷ 86,400", value: "~11.57/sec" },
  { metric: "Implied search read/write ratio", calculation: "100K ÷ 11.57", value: "~8,640:1" },
  { metric: "Reviews / sec", calculation: "Given 100K reviews/day ÷ 86,400", value: "~1.16/sec" },
  { metric: "Covering set for a 5 km search", calculation: "At most 4 x 4 = 16 geohash length 5 cells of 3.87 by 4.88 km at San Francisco, 16 x 18.9 km2", value: "~302 km2" },
  { metric: "Candidates fetched per 5 km restaurant search", calculation: "302 km2 x 50 businesses/km2 (assumed dense metro) x 15% restaurants", value: "~2,300" },
  { metric: "Candidates inside the circle", calculation: "78.5 km2 x 50 x 15% (26% of the fetched set survives Haversine)", value: "~590" },
  { metric: "Search CPU", calculation: "100K QPS x ~1 ms per query = 100 cores busy, sized at 40% utilization", value: "~250 cores (16 servers x 16 cores)" },
  { metric: "Business profile reads / sec", calculation: "100K QPS x 20 results = 2M, then a 70% in-process cache hit rate leaves 600K for Redis", value: "600K/sec (~8 Redis nodes at 100K ops/s)" },
  { metric: "Nearby Friends: active users streaming location", calculation: "Given", value: "10M" },
  { metric: "Location updates / sec", calculation: "10M users ÷ 4 s", value: "2.5M" },
  { metric: "Location index memory", calculation: "10M x ~250 B (geo entry, expiry entry, bookkeeping)", value: "~2.5 GB" },
  { metric: "Friend queries / sec", calculation: "Assumed 10% of users have the screen open (1M), refreshed every 4 s", value: "250K" },
];

const getNearbyApi = `GET /api/v1/search/nearby?lat=37.7749&lng=-122.4194&radius=5000&category=restaurant&q=pizza&sort=relevance&limit=20&cursor=... HTTP/1.1

HTTP/1.1 200 OK
{
  "businesses": [
    {
      "business_id": "123456",
      "name": "Joe's Pizza",
      "category": "restaurant",
      "address": "123 Main St, San Francisco, CA",
      "location": { "lat": 37.7751, "lng": -122.4190 },
      "distance_meters": 45,
      "rating": 4.5,
      "review_count": 234,
      "price_level": "$$",
      "is_open": true,
      "photo_url": "https://cdn.example.com/p/123456.jpg"
    }
  ],
  "has_more": true,
  "next_cursor": "eyJzY29yZSI6MC44MSwiaWQiOiIxMjM0NTYifQ"
}

# radius is in meters (maximum 50,000), sort is "distance" or "relevance",
# the cursor encodes the last score and business_id so page boundaries stay stable`;

const nearbyFriendsWS = `WebSocket /ws/v1/nearby-friends

Client to server, every 4 seconds while sharing is on:
{ "type": "location_update", "lat": 37.7749, "lng": -122.4194 }

Server to client, every 4 seconds while the screen is open:
{
  "type": "nearby_friends",
  "friends": [
    { "user_id": "u-42", "name": "Alice", "distance_meters": 500, "age_seconds": 3 }
  ]
}
# distance_meters is rounded to the nearest 100 m and raw coordinates are never sent`;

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
    geohash         CHAR(8),        -- 8 characters, about 38 m by 19 m, any shorter prefix is a range scan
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
    INDEX idx_category_geohash (category, geohash),  -- WHERE category = ? AND geohash LIKE '9q8yy%'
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
-- 200 GB of businesses fits one MySQL primary with read replicas. If it is sharded later,
-- shard by business_id and keep a business's reviews on the same shard.`;

const quadTreeCode = `interface Business {
  businessId: string;
  lat: number;
  lng: number;
  category: string;
  avgRating: number;
}

interface QuadTreeNode {
  // Bounding box
  west: number;
  south: number;
  east: number;
  north: number;

  // Only leaf nodes hold businesses (split when a leaf passes 100)
  businesses?: Business[];

  // Child quadrants, undefined for leaf nodes
  nw?: QuadTreeNode;
  ne?: QuadTreeNode;
  sw?: QuadTreeNode;
  se?: QuadTreeNode;
}`;

const redisIndexExample = `# Business profile cache
Key:    biz:{business_id}
Value:  Hash { name, category, lat, lng, avg_rating, review_count, ... }
TTL:    3600

# Alternative to the in-memory geohash index for small catalogs (Redis 6.2 and later)
GEOADD businesses:restaurant {lng} {lat} {business_id}
GEOSEARCH businesses:restaurant FROMLONLAT {lng} {lat} BYRADIUS 5 km
  WITHDIST COUNT 20 ASC`;

const redisNearbyFriends = `# Shard key = geohash length 4 prefix (a metro-sized cell, about 39 km by 19.5 km).
# The braces are the Redis Cluster hash tag, so both keys of one prefix live in the same slot.
geo:{9q8y}            GEO set of user_id by position
geo_expiry:{9q8y}     sorted set of user_id by expires_at

# One ping, as a single Lua call (EVAL), so the two writes cannot be split:
GEOADD geo:{9q8y} {lng} {lat} {user_id}
ZADD   geo_expiry:{9q8y} {now + 15} {user_id}

# If the user crossed into another prefix, the gateway remembers the old one from its session.
# Add to the new shard FIRST, then remove from the old one. A user briefly in both keys is deduplicated
# on read, while the opposite order could make the user vanish for a moment.
GEOADD geo:{9q8z} {lng} {lat} {user_id}
ZADD   geo_expiry:{9q8z} {now + 15} {user_id}
ZREM   geo:{9q8y} {user_id}
ZREM   geo_expiry:{9q8y} {user_id}

# Query: every prefix key that covers the circle (1 to 4 keys for 5 km), with no COUNT limit.
# A COUNT before the friend filter would keep the nearest strangers and drop farther friends.
GEOSEARCH geo:{9q8y} FROMLONLAT {lng} {lat} BYRADIUS 5 km WITHDIST ASC
# Intersect with the friend set that the gateway loaded once per session, in process and with no Redis call.

# Sweeper, every second per shard
ZRANGEBYSCORE geo_expiry:{9q8y} -inf {now}
ZREM geo:{9q8y} {expired_user_id}
ZREM geo_expiry:{9q8y} {expired_user_id}`;

const quadTreeDiagram = `Root (World)
├── NW (Americas)
│   ├── NW (Canada)
│   ├── NE (NE US) -> [biz1, biz2, ..., biz87]  (leaf with 87 businesses, illustrative)
│   ├── SW (SW US)
│   │   ├── NW (Bay Area) -> [biz1, ..., biz95]  (leaf)
│   │   ├── NE (Central CA)
│   │   └── ...
│   └── SE (SE US)
├── NE (Europe/Asia)
└── ...`;

const kafkaEventDesign = `Topic: business-changes (Debezium CDC from the MySQL binlog)
  Partitions: 16, key = business_id (changes to one business stay in order)
  Retention: 24 hours (enough for a replica to catch up after a restart)
  Replication factor 3, min.insync.replicas = 2

Producer: Debezium connector (INSERT, UPDATE and DELETE on businesses)
Consumers: every search server reads the topic with its OWN consumer group, "index-{server_id}",
  because each replica needs every event for its region. A shared group would give each event to only one replica.
  - Location change: remove the entry from its old cell and insert it into the new one
  - Other change: refresh the compact entry in place, and invalidate the Redis key biz:{business_id}
  - At about 12 events per second (1M updates a day) one consumer per server is far more than enough
  - Lag alert: consumer lag above 30 s means the index is stale beyond its SLO

Sync path: owner saves the listing, MySQL commits, the owner gets 200 OK
Async path: Debezium publishes the change, each server updates its in-memory index. Typical lag is about 2 s, SLO under 30 s.`;

export const content: ProblemContent = {
  slug: "20-proximity-server",
  quickCard: {
    kind: "hld",
    archetype: "Two geo workloads: a read-heavy radius search over a static catalog on an in-memory GeoHash index, and a write-heavy Nearby Friends stream on Redis GEO.",
    decisions: [
      { choice: "In-memory GeoHash index for the static business catalog", why: "Home cell plus 8 neighbors when the radius fits the shorter cell edge, else the covering set. Haversine trims the corners." },
      { choice: "Redis GEO sharded by GeoHash length 4 prefix for friends", why: "Each ping overwrites one position, and nearby candidates meet the friend set with no COUNT cut first." },
      { choice: "Debezium CDC through Kafka, one consumer group per search server", why: "A moved business leaves its old cell and joins the new one, so no full rebuild is needed." },
      { choice: "15 second expiry index on friend locations", why: "A sweeper drops stale members using a sorted set of expiry times, so no phantom friends appear." },
    ],
    numbers: [
      { label: "businesses in the catalog", value: "200M" },
      { label: "search queries per second", value: "100K" },
      { label: "Nearby Friends location updates per second", value: "2.5M" },
      { label: "business search p99 target", value: "< 100 ms" },
    ],
    failures: [
      { what: "Businesses at GeoHash cell edges go missing from results", fix: "Read the home cell plus 8 neighbors if the radius fits the shorter edge, else the covering set, then verify with Haversine." },
      { what: "A Redis GEO shard saturates in a dense city", fix: "Split the hot length 4 key into its 32 length 5 children, add read replicas, and stretch client update intervals to 10 seconds at peak." },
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
      "arch25": "Draw two paths. Static business search is an in-memory GeoHash index with MySQL behind it, and real time Nearby Friends is Redis GEO fed by WebSocket pings. State 100K search QPS and 2.5M location updates per second.",
      "arch50": "Add the radius to precision rule with the 5 km borderline case, the candidate arithmetic (about 2,300 fetched and 590 inside the circle), denormalized avg_rating, and Kafka CDC for index refresh.",
      "arch75": "Staff depth: regional replicas sized by CPU and not memory, Redis shards by length 4 prefix with the add-before-remove move, the friend filter without distance-first truncation, and what breaks first at 10x."
    },
    "preamble": {
      "prompt": "Design a proximity server like Yelp that searches 200M businesses within a radius at 100K QPS, plus a Nearby Friends variant that shows which friends are close, using real time location updates from 10M active users.",
      "clarifyingQuestions": [
        {
          "question": "Should static businesses and moving friends share one index, or take separate paths?",
          "why": "Businesses change about 11.57 times per second while friends produce 2.5M pings per second, a ratio of over 200,000 to 1. One index would let the friend write storm hurt the read path of the catalog, so they get separate stores and separate scaling."
        },
        {
          "question": "What search radius do users pick, and how dense is the data in the middle of a city?",
          "why": "The radius sets the GeoHash precision and density sets the candidate count. A 500 m search uses length 6 cells, a 3 km search uses length 5, and a 5 km search is the borderline case that needs the covering set of up to 16 cells, with about 2,300 restaurant candidates fetched in a dense metro."
        },
        {
          "question": "Is the result sorted by distance only, or by a blend of distance, rating and relevance?",
          "why": "A 5-star place 500 m away should beat a 2-star place 100 m away. That needs a retrieval stage that does not cut by distance first and a scoring stage with weights, which changes whether a cheap distance sort is enough."
        },
        {
          "question": "How fresh must a new or edited listing be, and how fresh must a friend's position be?",
          "why": "A listing may lag by under 30 seconds, so CDC through Kafka is fine. A friend's position must reach a viewer within 5 seconds, which fixes the 4 second ping interval and a 4 second refresh of the nearby list."
        },
        {
          "question": "Who may see a friend's location, and at what precision?",
          "why": "Sharing exact coordinates exposes homes and workplaces. The design returns only a rounded distance, honors a per-friend visibility setting, and expires a stale position after 15 seconds."
        }
      ],
      "inScope": [
        "Radius search over 200M businesses with category and optional text filters",
        "Choosing GeoHash precision from the radius and handling cell borders",
        "Ranking by distance, rating and popularity with cursor pagination",
        "Index freshness through Debezium CDC and a nightly rebuild",
        "Nearby Friends on Redis GEO with expiry, sharding and a friend filter",
        "Location privacy for friends"
      ],
      "outOfScope": [
        "Payment processing",
        "Turn by turn navigation and map tile rendering",
        "Driver matching and dispatch, covered by the ride hailing design",
        "Photo storage and moderation of reviews"
      ],
      "assumptions": [
        "200M businesses at 1 KB of metadata each (200 GB, media in S3) and a 32 byte index entry each (6.4 GB per full replica)",
        "100K peak search QPS, 1M business updates per day (about 11.57 per second), and 100K reviews per day",
        "A dense metro has about 50 businesses per km2, and about 15% of them are restaurants",
        "10M users stream a location every 4 seconds (2.5M pings per second), and 10% of them keep the friends screen open, refreshed every 4 seconds (250K queries per second)",
        "Search p99 under 100 ms, friend freshness under 5 seconds, 99.99% availability for search"
      ]
    },
    "probes": [
      {
        "question": "Which spatial index would you pick for 200M static businesses, and how is the cell size chosen?",
        "answer": "I would use an in-memory sorted array of 32 byte entries keyed by category and an 8 character GeoHash, which makes a query at any precision a binary search plus a contiguous scan, so the whole catalog is 6.4 GB. The precision comes from the radius. Pick the coarsest length whose shorter cell edge at the query latitude is at least the radius, then read the home cell and its 8 neighbors, which always cover the circle. At San Francisco length 5 cells are 3.87 by 4.88 km and length 6 cells are 0.97 by 0.61 km, so 500 m uses length 6 and 3 km uses length 5. A QuadTree adapts to density with deeper splits in cities but costs a tree walk and a nightly rebuild, S2 is best for polygons and global coverings, and H3 shines for moving drivers and surge zones, so GeoHash is the simplest good fit for static points and also works as a plain MySQL column with a prefix scan.",
        "level": "senior"
      },
      {
        "question": "Walk through a 5 km restaurant search in San Francisco with the numbers. Where can it go wrong at cell edges?",
        "answer": "At 5 km the radius is larger than the 3.87 km cell width at length 5, so 9 cells could miss the edge of the circle. I take the covering set of cells that intersect the circle, at most 4 by 4 = 16 cells of 18.9 km2, so about 302 km2 against a circle of 78.5 km2. At an assumed 50 businesses per km2 and 15% restaurants that is about 2,300 candidates fetched, and the Haversine pass keeps about 590 inside the circle, which is 26%. Then a text filter such as pizza narrows them, scoring ranks them, and the first 20 are returned. Length 4 would read 9 cells of about 600 km2 each, and length 6 would take about 140 lookups, so length 5 with the covering set is the middle ground. The failure mode is querying only the home cell or only 9 cells when the radius exceeds the shorter edge, and the test is a set of border cases, including points a few meters apart across a cell edge.",
        "level": "senior"
      },
      {
        "question": "How do you store and shard the real time locations for Nearby Friends in Redis?",
        "answer": "Each user is one member of a GEO set whose key is the GeoHash length 4 prefix of the position, which is a metro-sized cell of about 39 km by 19.5 km, for example geo:{9q8y}. A second sorted set geo_expiry:{9q8y}, scored by the expiry time, lets a sweeper remove members after 15 seconds of silence, which is three missed 4 second pings. The braces are a hash tag that keeps both keys of a prefix in one slot, so a ping is a single Lua call doing GEOADD and ZADD. The 2.5M pings per second spread over about 50 primaries at 50K each, and the 10M positions take about 2.5 GB. When a user crosses into another prefix the gateway adds to the new key first and then removes from the old one, because a brief duplicate is deduplicated on read while the opposite order can make the user vanish. A failed shard heals itself because the next ping 4 seconds later repopulates it.",
        "level": "senior"
      },
      {
        "question": "How does the friends query work, and why would COUNT 500 on the GEOSEARCH be a bug?",
        "answer": "A viewer's gateway runs GEOSEARCH BYRADIUS 5 km on the prefix keys that cover the circle, typically 1 to 4 keys, and intersects the results with the friend set that it loaded once for the session and keeps in memory, so the intersection costs no Redis calls. If I applied COUNT 500 ASC first, a dense metro with thousands of strangers inside 5 km would return the nearest 500 of them and drop a friend who is 3 km away, which is distance-first truncation. So the query has no COUNT, and the bounded candidate set of about 1,000 members (an assumption for a dense metro) is filtered by the friend set. At 250K queries per second over 50 shards, each shard sees about 5K per second when a circle touches one prefix key (more when it spans several) at an assumed 0.3 ms each, around 1.5 cores, which one single-threaded primary also busy with 50K pings per second cannot absorb, so the queries go to 2 read replicas per shard. A few milliseconds of replica lag is fine because positions are seconds old anyway.",
        "level": "senior"
      },
      {
        "question": "How do you stop a friend from learning someone's exact home location?",
        "answer": "Precise coordinates travel from the phone to the trusted backend over TLS only while sharing is on, and they live only in the regional Redis with a 15 second expiry and removal on disconnect. Other users never receive coordinates. They receive a distance rounded to the nearest 100 m or, at a coarser level, a zone such as a GeoHash length 5 cell. Rounding matters because a friend who can query repeatedly while walking around could triangulate from exact distances, so queries are rate limited per viewer and a user can choose which friends see them at all. Turning sharing off shows only a city. The trade-off is lower precision, which is fine because the product needs near or far and not a pin.",
        "level": "senior"
      },
      {
        "question": "Rank a 5-star place 500 m away above a 2-star place 100 m away. How do the retrieval and scoring stages work?",
        "answer": "Stage one retrieves the whole bounded candidate set for the radius, with no cut by distance, so a good place near the edge is not hidden. Stage two scores each candidate with score = 0.6 x (1 minus distance / radius) + 0.3 x (avg_rating / 5) + 0.1 x popularity, where popularity is log1p(review_count) divided by log1p of the highest review count so it stays between 0 and 1. For a 5 km radius the 500 m, 5-star place gets 0.6 x 0.9 + 0.3 x 1.0 = 0.84 and the 100 m, 2-star place gets 0.6 x 0.98 + 0.3 x 0.4 = 0.708, so the better place wins when popularity is equal. For a text query such as pizza, a name-token inverted index on the search server is intersected with the cell candidates before scoring, and long free text goes to Elasticsearch in the later phase. Pagination uses a cursor holding the last score and business_id. At staff level the static weights give way to a learned model such as LambdaMART trained on clicks, and every ranking change is A/B tested on 1% of traffic first.",
        "level": "staff"
      },
      {
        "question": "How does a new, moved or deleted listing reach the search index, and how do you rebuild the index safely?",
        "answer": "The owner's edit commits to MySQL, and Debezium turns the binlog into events on the business-changes topic, keyed by business_id so each business stays in order. Every search server reads the topic with its own consumer group, because each replica needs every event, and a shared group would hand each event to only one replica. A move removes the entry from its old cell and adds it to the new one, other edits refresh the entry in place, and a delete removes it and invalidates biz:{id} in Redis. At 11.57 events per second this is trivial, typical lag is about 2 seconds, and the SLO is under 30 seconds with a MySQL fallback read for listings changed in the last 30 seconds. The nightly rebuild is a safety net against drift. It records a consistent snapshot and its CDC position, builds a replacement from a compact export of about 6.4 GB (the same 32 byte entries) in roughly 5 minutes, which is about 21 MB per second, replays events since that position, and swaps only when caught up, so no update falls in the gap.",
        "level": "staff"
      },
      {
        "question": "How do you size and shard the search tier for 100K QPS, and what happens in a hot downtown?",
        "answer": "Memory is not the constraint, since the whole world is 6.4 GB and a region averages about 1.6 GB, so each server keeps a full copy of its region's index and any server can answer any query for that region. CPU is the constraint. One query costs about 1 ms, which comes from fetching about 2,300 candidates, running Haversine at about 100 ns each, filtering, scoring and serializing, so 100K QPS keeps about 100 cores busy. Sized at 40% utilization that is about 250 cores, or 16 servers of 16 cores, spread over four regions (US-West, US-East, EU and APAC) because users rarely search across oceans. A hot downtown simply raises load on every replica of that region evenly, since there is no per-cell shard to overload, and a short result cache keyed by cell, category and radius bucket absorbs repeated lunchtime queries. Profile hydration reads 20 results per query, so about 2M reads per second drop to 600K after a 70% in-process hit rate and spread over about 8 Redis nodes.",
        "level": "staff"
      },
      {
        "question": "What breaks first when traffic grows 10x?",
        "answer": "Nearby Friends ingestion breaks first. Pings would reach 25M per second, which is about 500 primaries at 50K each, while business search only needs about 10x more identical replicas and CDC stays at about 120 events per second. Rather than buy 500 shards, cut the write rate. Skip a ping when the user has moved less than about 20 m since the last one and send only a heartbeat before the 15 second expiry, stretch the interval to 10 seconds under load, batch pings per gateway, and split hot length 4 keys into their 32 length 5 children across more nodes so each key stays under one node's ceiling. The second pressure point is profile hydration, which grows to about 6M Redis reads per second after a 70% local hit rate, so a larger in-process cache or replicating the hot profiles into the search servers helps.",
        "level": "staff"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: MySQL with an in-process GeoHash index (up to 10M businesses)",
        "description": "One application server loads a compact GeoHash index of the businesses from a single MySQL primary at boot and resolves radius queries in memory with a Haversine pass. For 10M businesses the index is about 320 MB at 32 bytes each, and full records stay in MySQL. No Redis or Kafka is needed yet.",
        "components": [
          "MySQL with lat, lng and an 8 character geohash column",
          "In-process GeoHash index",
          "REST search API",
          "Denormalized avg_rating column"
        ],
        "trigger": "Search load outgrows one server, the catalog passes about 10M businesses, or the Nearby Friends feature launches"
      },
      {
        "phase": "Phase 2: A separate search tier and Redis for friends",
        "description": "Search moves into its own stateless tier where every server holds the full index and reads Debezium CDC through Kafka with its own consumer group. Redis caches business profiles, a WebSocket gateway streams friend pings into GEO sets sharded by length 4 prefix, and read replicas answer friend queries.",
        "components": [
          "Proximity Search Service (replicated full-index servers)",
          "Redis GEO (Nearby Friends by prefix)",
          "Kafka CDC (business-changes)",
          "Redis business cache (biz:{id})",
          "WebSocket gateway (friend location streaming)"
        ],
        "trigger": "Search QPS grows toward 100K, the catalog grows toward 200M businesses, and friend pings reach 2.5M per second"
      },
      {
        "phase": "Phase 3: Regional clusters and learned ranking",
        "description": "Split into regional clusters in US-West, US-East, EU and APAC, each with its own regional MySQL replicas and index copies. Add an Elasticsearch cluster for free text and neighborhood polygons such as the Mission District, and replace the hand tuned ranking weights with a learned model.",
        "components": [
          "Regional Proximity Search clusters",
          "Elasticsearch (text search and neighborhood polygons)",
          "LambdaMART ranking service",
          "Cross region MySQL read replicas",
          "Incremental GeoHash cell updates and nightly verified rebuild"
        ],
        "trigger": "Users search by neighborhood name and free text, and global QPS at 100K makes cross-ocean latency and per-region capacity matter"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Business radius search p99",
          "target": "< 100 ms",
          "rationale": "About 1 ms of index and ranking CPU plus a pipelined read of 20 profiles from the local cache or Redis, leaving most of the budget for the network and the gateway"
        },
        {
          "metric": "Nearby Friends freshness",
          "target": "< 5 seconds",
          "rationale": "A ping every 4 seconds and a viewer refresh every 4 seconds mean a position reaches a screen within about 4 seconds of arriving at the gateway"
        },
        {
          "metric": "Location write latency p99",
          "target": "< 5 ms warn, page at 50 ms",
          "rationale": "A ping is one Lua call on one shard, so a slow shard shows up first here, and 50K pings per second per primary leaves little headroom"
        },
        {
          "metric": "Business index freshness after update",
          "target": "< 30 seconds",
          "rationale": "Kafka CDC delivers binlog changes to every index replica. Typical propagation is about 2 seconds and the SLO is under 30 seconds."
        },
        {
          "metric": "Search availability",
          "target": "99.99%",
          "rationale": "The read-heavy workload tolerates degraded modes that serve a slightly stale index or cached profiles rather than empty results"
        }
      ],
      "incidents": [
        {
          "scenario": "GeoHash boundary false negatives where businesses at cell edges are omitted",
          "detection": "Users report businesses visible on the map but missing from search, and a synthetic probe of known border points fails",
          "mitigation": "Read the home cell plus 8 neighbors when the radius is no larger than the shorter cell edge. Otherwise, as with 5 km at length 5, read the complete covering set, then verify with Haversine and keep border tests in CI."
        },
        {
          "scenario": "Redis GEO shard saturation during a high density event",
          "detection": "GEOADD p99 passes 5 ms (warning) and 50 ms (page), and WebSocket update queues back up",
          "mitigation": "Split the hot length 4 key into its 32 length 5 children across more nodes, add read replicas for queries, and throttle client update intervals to 10 seconds during the event"
        },
        {
          "scenario": "Kafka CDC consumer lag producing stale search listings",
          "detection": "Consumer lag passes 30 seconds, so newly published restaurants miss the freshness SLO",
          "mitigation": "Scale the consumers, keep updates single-cell and incremental, and fall back to MySQL reads for listings updated in the last 30 seconds"
        },
        {
          "scenario": "Expiry sweeper stalls and phantom friends appear",
          "detection": "Members in geo_expiry with scores older than 15 seconds keep growing, and users report friends who are not there",
          "mitigation": "Restart the sweeper, and also filter by expiry score at read time so a stalled sweeper cannot show positions older than 15 seconds"
        }
      ],
      "costDrivers": [
        "Search CPU, about 250 cores at 100K QPS, which dominates and not memory, because a full index replica is only 6.4 GB",
        "Redis GEO: about 50 primaries for 2.5M pings per second, 2 read replicas each for 250K friend queries per second, and about 2.5 GB of data",
        "Redis business profile cache: about 8 nodes for 600K reads per second",
        "MySQL: 200M rows at 1 KB is 200 GB, with multi-AZ read replicas in each region",
        "Kafka CDC is minimal at about 12 events per second"
      ],
      "multiRegion": "Business data is partitioned by region, and each region runs its own search servers with index copies built from regional MySQL replicas. Users are routed to the nearest region by GeoDNS. Each region owns writes for its businesses and keeps asynchronous replicas elsewhere for disaster recovery. Nearby Friends stays regional because positions are ephemeral and the fastest recovery is the next ping."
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
            Start by asking whether the scope covers static places, moving friends, or both. How often entities move and the default search radius decide which geospatial structure fits, so settle those two answers before drawing anything.
          </p>
          <p><strong>In Scope:</strong></p>
          <ul>
            <li><strong>Search nearby places</strong>: Given a location and radius, return nearby businesses such as restaurants, cafes and ATMs.</li>
            <li><strong>Filter by category</strong>: Narrow results by business type (restaurant, hospital, ATM, and so on).</li>
            <li><strong>Optional text query</strong>: Narrow results by business name or other listing text when a query is supplied.</li>
            <li><strong>Sort and rank</strong>: Order results by distance or by a relevance score that blends distance, rating and popularity.</li>
            <li><strong>Business details</strong>: Return a profile with name, address, hours, photos and reviews.</li>
            <li><strong>Add or update a business</strong>: Let owners register listings and edit them.</li>
            <li><strong>Reviews and ratings</strong>: Accept reviews and keep a live average rating on the listing.</li>
            <li><strong>Nearby Friends variant</strong>: Stream location pings and show which friends are within a few kilometers.</li>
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
            <li>Photo storage and moderation of reviews, and driver matching, which belongs to the ride hailing design.</li>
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
          <p>Query latency on the search path and write throughput on the friends path are the two things to defend. The read-heavy catalog justifies an aggressive in-memory index, while the friend stream justifies an in-memory store with expiry.</p>
          <ul>
            <li><strong>Low latency</strong>: Nearby search p99 under 100 ms.</li>
            <li><strong>High availability</strong>: 99.99% for discovery queries.</li>
            <li><strong>Read to write ratio</strong>: About 8,640:1 for the catalog, from 100K search QPS against 1M business updates per day (about 11.57 per second).</li>
            <li><strong>Scalability</strong>: 200M businesses and 100K peak search QPS, and a separate 2.5M location updates per second for Nearby Friends.</li>
            <li><strong>Geospatial efficiency</strong>: Work proportional to the cells touched, not to the size of the catalog.</li>
            <li><strong>Real time updates</strong>: A friend&apos;s position reaches a viewer within 5 seconds, and a listing change reaches search within 30 seconds.</li>
            <li><strong>Privacy</strong>: Other users never receive raw coordinates, and a silent phone drops out within 15 seconds.</li>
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
          <p>Do the math before choosing a structure, because the numbers show that the catalog index is tiny and the friend stream is huge. Object count and write rate decide whether a grid or an adaptive tree is appropriate, and CPU per query decides how many servers answer 100K QPS.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Three conclusions follow. The whole catalog index is 6.4 GB, so every search server can hold a full copy of its region and no query needs to cross servers. Search is limited by CPU, not memory, because a 5 km query fetches about 2,300 candidates and runs Haversine on each, and about 250 cores handle 100K QPS. And the friends path is the heavy one, with 2.5M pings per second against 11.57 business updates per second, so it gets its own store.
          </p>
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
              In the room: clarify nearby places vs nearby friends first. Friends need real time location writes, while place listings are almost entirely read.
            </p>
          </div>
          <p>
            Walk through the diagram by separating the two paths. Static businesses are served by an in-memory GeoHash index on search servers, kept fresh by Debezium change events from MySQL. Nearby Friends pings arrive over WebSocket and overwrite one position in a Redis GEO set. Both paths read only the cells that cover the search circle, then apply an exact distance filter, and the business path adds ranking and profile hydration.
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
            The index structure and its update path are tightly coupled, so both come before the query path. Business search reads constantly and changes rarely, while friend location is the opposite, so each mode gets its own index and its own caching.
          </p>
          <section>
            <h3>Core Algorithm: Geospatial Indexing</h3>
            <p>Four index families cover almost every interview, and the production choice here is GeoHash for the catalog. For the full comparison see <Link prefetch={false} href="/system-design/core-concepts/41-geospatial-indexing-geohash-quadtree-and-s2" className="content-internal-link">Geospatial Indexing: Geohash, Quadtree, S2 and H3</Link>.</p>
            <h4>Option 1: GeoHash</h4>
            <p>GeoHash halves the longitude and latitude ranges alternately, interleaves the bits, and encodes them as a base 32 string, so nearby points share a prefix. The catalog index is a sorted array of compact entries keyed by category and an 8 character hash, so a search at any precision is a binary search followed by a contiguous scan. The precision comes from the radius, as in the examples below.</p>
            <ContentTable
              headers={["GeoHash length", "Cell width by height at the equator", "San Francisco note"]}
              rows={[
                { length: "Length 4", size: "39 km by 19.5 km", note: "" },
                { length: "Length 5", size: "4.9 km by 4.9 km", note: "Only 3.9 km wide at San Francisco, 4.9 km tall" },
                { length: "Length 6", size: "1.2 km by 0.6 km", note: "1.0 km by 0.6 km at San Francisco, walking distance" },
                { length: "Length 7", size: "153 m by 153 m", note: "" },
                { length: "Length 8", size: "38 m by 19 m", note: "" },
              ]}
            />
            <p>Prefix means containment: every point in &quot;9q8yy&quot; lies inside &quot;9q8y&quot;. Nearby points usually share a prefix, but not always.</p>
            <FlowList items={[
              { title: "Choose the precision.", children: <>Choose the coarsest length whose SHORTER cell edge at the query latitude is at least the radius.</> },
              { title: "Hash the query point.", children: <>Hash the query point at that length.</> },
              { title: "Read the neighboring cells.", children: <>Read the home cell plus its 8 neighbours. Under the rule in step 1 these 9 cells always cover the search circle.</> },
              { title: "Cover larger circles.", children: <>When the radius is larger than the shorter edge of the finest useful length, use the exact covering set of cells that intersect the circle.</> },
              { title: "Filter by distance.", children: <>Filter by exact Haversine distance, because cells are rectangles, not circles.</> },
              { title: "Rank.", children: <>Rank by the requested sort mode.</> },
            ]} />
            <p>Examples at San Francisco, where the shorter edge is the cell width at length 5 and the cell height at length 6:</p>
            <ContentTable
              headers={["Radius", "Precision and covering", "Candidate outcome"]}
              rows={[
                { radius: "500 m", covering: "Length 6 (0.61 km >= 0.5 km), 3 x 3 cells = 5.3 km2 for a 0.79 km2 circle", outcome: "15% of fetched points survive" },
                { radius: "3 km", covering: "Length 5 (3.87 km >= 3 km), 3 x 3 cells = 170 km2 for a 28.3 km2 circle", outcome: "17% survive" },
                { radius: "5 km", covering: "Length 5 is the borderline case, the shorter edge is 3.87 km < 5 km, so 9 cells can miss the edge of the circle. Use the covering set (at most 4 x 4 = 16 cells, 302 km2) or a 5 x 5 block (25 cells). Length 4 would be 9 cells of about 600 km2 each, which is far too many candidates.", outcome: "26% survive" },
              ]}
            />

            <h4>Option 2: QuadTree (alternative in-memory structure)</h4>
            <p>A QuadTree starts with the world as the root and splits a node into 4 quadrants (NW, NE, SW, SE) once it holds more than K businesses, for example K = 100. It adapts to density, which makes it a good alternative when the data is very uneven.</p>
            <CodeBlock language="text" code={quadTreeDiagram} />
            <FlowList items={[
              { title: "Traverse intersecting nodes.", children: <>Start at the root and recursively visit nodes whose bounding boxes intersect the search circle.</> },
              { title: "Prune.", children: <>Prune nodes whose boxes are entirely outside the circle.</> },
              { title: "Collect.", children: <>Collect businesses from the intersecting leaves.</> },
              { title: "Filter.", children: <>Filter by exact distance.</> },
            ]} />
            <p>Build is O(N log N) for N businesses. Search is O(log N + M) for M businesses returned. Each level halves the cell width, so 13 levels reach about 4.9 km from the 40,075 km world, and dense districts keep splitting.</p>
            <p>With 200M businesses and a threshold of 100, there are at least 2M leaves. Memory is 200M x 32-byte entries = 6.4 GB plus node overhead for the 2M leaves, which fits in memory on one server. Rebuild every night, with incremental updates during the day.</p>

            <h4>Option 3: Google S2 Geometry</h4>
            <p>S2 is the better fit once shapes or global data appear.</p>
            <ul>
              <li>It projects the Earth onto a cube and orders cells along a Hilbert curve, which maps the surface to one dimension while keeping neighbors close.</li>
              <li>Each cell has a 64-bit ID, and a parent&apos;s ID range contains its children.</li>
              <li>A circle or polygon becomes a bounded covering of mixed-level cells, each one a contiguous ID range.</li>
              <li>Cell sizes stay more uniform than GeoHash across latitudes.</li>
              <li>MongoDB&apos;s 2dsphere index is built on S2 cells.</li>
            </ul>

            <h4>Option 4: Uber H3</h4>
            <p>H3 is the better fit for moving points and per-cell aggregates such as surge.</p>
            <ul>
              <li>It tiles the globe with hexagons plus 12 pentagons, over resolutions 0 to 15.</li>
              <li>Every neighbor of a hexagon is the same distance away, unlike a square whose diagonal neighbors are 1.41 times farther.</li>
              <li>Resolution 9 has an edge of about 201 m and resolution 7 about 1.41 km, which suits surge zones.</li>
              <li>A k-ring of radius k holds 3k^2 + 3k + 1 cells (7, 19 and 37 for k = 1, 2, 3).</li>
              <li>The hierarchy is approximate, because a child hexagon is not exactly inside its parent.</li>
            </ul>
          </section>
          <section>
            <h3>Proximity Search Service</h3>
            <p>A radius query reads a few cells, filters, ranks and hydrates. Each step shrinks the set, which is what keeps one query near 1 ms of CPU.</p>
            <ol>
              <li>Receive the query: <code>{"{lat, lng, radius, category, sort}"}</code>.</li>
              <li>Pick the GeoHash length from the radius and read the home cell plus 8 neighbors, or the covering set when the radius exceeds the shorter edge. In the 5 km example that fetches about 2,300 category-matched candidates.</li>
              <li>Apply the exact Haversine distance and keep the candidates inside the circle (about 590 in the example).</li>
              <li>Apply the optional text query through a name-token inverted index on the same server.</li>
              <li>Score and sort. Distance mode uses exact distance, and relevance mode blends distance, rating and popularity.</li>
              <li>Hydrate the first page of 20 from the local cache, then Redis, then MySQL on a miss.</li>
              <li>Return the page with a cursor holding the last score and business_id for stable page boundaries.</li>
            </ol>
            <p>
              The scoring formula is score = 0.6 x (1 minus distance / radius) + 0.3 x (avg_rating / 5) + 0.1 x popularity, where popularity is log1p(review_count) divided by log1p of the highest review count, so it stays between 0 and 1. For a 5 km radius a 5-star place at 500 m scores 0.6 x 0.9 + 0.3 x 1.0 = 0.84, and a 2-star place at 100 m scores 0.6 x 0.98 + 0.3 x 0.4 = 0.708, so the better place ranks first. The retrieval stage never cuts by distance before scoring, otherwise a strong result near the edge of the circle would disappear.
            </p>
          </section>
          <section>
            <h3>Business Service</h3>
            <p>Business listings are mostly static, so the catalog is indexed once and updated asynchronously when an owner edits a listing.</p>
            <ul>
              <li>It handles create, read, update and delete for listings, and writes the change to MySQL.</li>
              <li>Debezium then emits the change event that updates the in-memory index.</li>
              <li>A review create or update writes the review row and adjusts <code>rating_sum</code>, <code>review_count</code> and <code>avg_rating</code> in one transaction, and the resulting business row change flows through the same CDC pipeline.</li>
              <li>A delete marks the business inactive, and CDC removes it from the index and invalidates its Redis profile.</li>
              <li>Hot profiles stay cached in Redis to protect the MySQL replicas.</li>
            </ul>
          </section>
          <section>
            <h3>Kafka CDC: Incremental GeoHash Updates</h3>
            <p>Change data capture separates database writes from in-memory index updates and keeps every search replica converging on the same state.</p>
            <ul>
              <li><strong>Debezium</strong> reads the MySQL binlog and publishes row changes to the <code>business-changes</code> topic.</li>
              <li>Every search server consumes the topic with its own consumer group and applies each event to its in-memory index:
                <ul>
                  <li>Insert: compute the entry&apos;s cell and add it.</li>
                  <li>Location change: remove the entry from its old cell and insert it into the new one.</li>
                  <li>Metadata change: refresh the entry in place, with no cell change.</li>
                  <li>Delete: remove the entry.</li>
                </ul>
              </li>
              <li>The same stream invalidates <code>biz:{"{id}"}</code> in the Redis profile cache.</li>
              <li>Typical lag is about 2 seconds against an SLO of under 30 seconds.</li>
              <li>A nightly rebuild catches drift. It records a consistent MySQL snapshot and its CDC position, builds a replacement index from a compact export of about 6.4 GB (the same 32 byte entries) in roughly 5 minutes, which is about 21 MB per second, replays the events since that position, and swaps only after it has caught up, so no update is lost in the gap.</li>
            </ul>
          </section>
          <section>
            <h3>Nearby Friends: Real Time Architecture</h3>
            <p>Moving friends produce a high-rate write stream, so the index lives in memory and is built to forget stale positions.</p>
            <ul>
              <li>Each user streams a location every 4 seconds over a WebSocket held by a stateful gateway. The gateway remembers the user&apos;s last prefix and friend set for the session.</li>
              <li>A ping is one Lua call that does GEOADD into the length 4 prefix key and ZADD into its expiry index with a 15 second expiry. That is three missed pings of tolerance.</li>
              <li>A viewer with the screen open is refreshed every 4 seconds. The gateway runs GEOSEARCH on the prefix keys covering the circle, with no COUNT cut, and intersects the result with the in-memory friend set.</li>
              <li>At 250K queries per second, each shard takes about 5K queries per second, so reads go to 2 read replicas per shard, and the primary keeps its capacity for 50K pings per second.</li>
              <li>A sweeper removes expired members once a second per shard, and a disconnect removes the entry at once when possible.</li>
            </ul>
          </section>
          <section>
            <h3>Reviews and Rating Denormalization</h3>
            <p>Ratings are copied onto the business row so that search never joins the review table.</p>
            <p>
              At roughly 100K reviews per day (about 1.16 writes per second), reviews stay in the same MySQL database as businesses, so no separate review service or queue is needed. Each review insert or update runs in one transaction. A new review adds its rating to <code>rating_sum</code> and increments <code>review_count</code>, and an edited review applies the difference between the old and new rating. The transaction then sets <code>avg_rating = rating_sum / review_count</code>. A UNIQUE constraint on (user_id, business_id) allows one review per user per business, and search reads the denormalized <code>avg_rating</code> from the index entry or Redis profile.
            </p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka decouples MySQL writes from the in-memory index consumers and absorbs bursts of listing edits.</p>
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
            <p>Nearby search is the primary read operation. Business management, reviews and friend location use the endpoints below.</p>
            <CodeBlock language="http" code={getNearbyApi} />
          </section>
          <section>
            <h3>Get Business Details</h3>
            <CodeBlock language="http" code={"GET /api/v1/businesses/{business_id}"} />
          </section>
          <section>
            <h3>Add or Update Business</h3>
            <CodeBlock language="http" code={"POST /api/v1/businesses\n{ \"name\": \"Joe's Pizza\", \"category\": \"restaurant\", \"location\": { \"lat\": 37.7751, \"lng\": -122.4190 } }"} />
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
            <CodeBlock language="json" code={nearbyFriendsWS} />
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
            <p>MySQL is the source of truth, and the geohash column makes a MySQL prefix scan a working fallback. The search servers hold a compact copy of each row in memory, and Redis holds hot profiles and live friend locations.</p>
            <CodeBlock language="sql" code={businessesSchema} />
          </section>
          <section>
            <h3>MySQL: Reviews</h3>
            <CodeBlock language="sql" code={reviewsSchema} />
          </section>
          <section>
            <h3>In-Memory QuadTree Node</h3>
            <p>This is the node shape for the QuadTree alternative.</p>
            <CodeBlock language="typescript" code={quadTreeCode} />
          </section>
          <section>
            <h3>Redis: Business Cache &amp; GeoIndex</h3>
            <CodeBlock language="redis" code={redisIndexExample} />
          </section>
          <section>
            <h3>Redis: Nearby Friends (Real Time)</h3>
            <CodeBlock language="redis" code={redisNearbyFriends} />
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
          <p>The failures to design for are a stale index, a missed result at a cell border, and a hot shard in a dense city.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={[
              { concern: "Search server failure", solution: "Identical replicas behind the load balancer. A replacement loads the compact export, replays CDC from its offset, and joins in minutes" },
              { concern: "MySQL read failure", solution: "Read replicas across availability zones, and the search path survives because it reads the in-memory index first" },
              { concern: "Stale geospatial index", solution: "Incremental CDC updates with a lag alert at 30 seconds, plus a verified nightly rebuild" },
              { concern: "Cache miss storm", solution: "Request coalescing combined with stale-while-revalidate caching" },
              { concern: "Redis GEO shard failure", solution: "A replica is promoted, and any lost positions return with the next ping 4 seconds later" },
              { concern: "Expiry sweeper stalls", solution: "Reads also check the expiry score, so no position older than 15 seconds is shown" },
            ]}
          />
          <section>
            <h3>GeoHash and Cell Boundary Mitigation</h3>
            <p>A point just across a cell edge has no shared prefix with its neighbor, so queries must read neighboring cells.</p>
            <ul>
              <li>A user near a cell edge would miss businesses just across the boundary if only the home cell were read.</li>
              <li><strong>Neighbor expansion</strong>: choose the coarsest length whose shorter cell edge is at least the radius, then read the home cell plus 8 neighbors. A 5 km search at length 5 is the borderline case, because a cell is only 3.9 km wide at San Francisco, so it uses the covering set of at most 16 cells or a 5 by 5 block.</li>
              <li><strong>QuadTree traversal</strong>: visit every node whose box intersects the circle, which also reaches sibling quadrants near a border.</li>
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
            <p>Memory is cheap here and CPU is the scaling axis, which simplifies the topology.</p>
            <ul>
              <li>200M businesses x 32 bytes is 6.4 GB for the whole world, so a server can hold a full replica.</li>
              <li>Search is limited by CPU, about 1 ms per query, so 100K QPS needs about 250 cores, or 16 servers of 16 cores.</li>
              <li>Split the fleet by region (US-West, US-East, EU, APAC) so each server holds only its region, roughly 1.6 GB, and users search nearby.</li>
              <li>If a catalog ever outgrew one server&apos;s memory, shard the index by GeoHash prefix and send each query to the one or two shards that own its cells.</li>
            </ul>
          </section>
          <section>
            <h3>Density-Based Search Radius</h3>
            <ul>
              <li>In dense urban cores such as Manhattan, default to a 500 meter radius, which maps to length 6 cells.</li>
              <li>In rural areas with sparse listings, default to a 50 kilometer radius with a much coarser length.</li>
              <li>Adaptive radius: begin with a local radius and widen it until at least 10 results are found.</li>
            </ul>
          </section>
          <section>
            <h3>Business Hours and Open/Closed Status</h3>
            <ul>
              <li>Store hours per day as JSON: <code>{"{\"mon\": {\"open\": \"09:00\", \"close\": \"22:00\"}, ...}"}</code></li>
              <li>When searching, apply &quot;open now&quot; in the business&apos;s local timezone, which comes from a timezone polygon lookup on its coordinates.</li>
            </ul>
          </section>

          <section>
            <h3>Architectural Context and Related Systems</h3>
            <p>
              Proximity indexing is the foundation for several real time and discovery systems.
              Driver and rider matching with moving entities is covered in{" "}
              <Link prefetch={false} href="/system-design/problems/19-ride-hailing-uber" className="content-internal-link">
                Ride Hailing (Uber)
              </Link>
              , and dispatch with delivery estimates is covered in{" "}
              <Link prefetch={false} href="/system-design/problems/21-food-delivery" className="content-internal-link">
                Food Delivery
              </Link>
              . Tile rendering and routing, which this article leaves out, are covered in{" "}
              <Link prefetch={false} href="/system-design/problems/54-map-rendering-navigation" className="content-internal-link">
                Map Rendering and Navigation
              </Link>
              , and checkout billing connects to{" "}
              <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">
                Payment Gateway
              </Link>
              . Friend status and connection lifecycle connect to{" "}
              <Link prefetch={false} href="/system-design/problems/50-user-presence-system" className="content-internal-link">
                User Presence System
              </Link>
              . For foundations, review{" "}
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
                Database Sharding and Partitioning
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
                  <li>Clarify scope and separate places from friends (3 min)</li>
                  <li>GeoHash index, precision from the radius, and candidate retrieval (8 min)</li>
                  <li>WebSocket location ingestion and Redis GEO storage (6 min)</li>
                  <li>Location privacy through distance rounding (4 min)</li>
                  <li>Hot-cell caching and request coalescing for dense areas (4 min)</li>
                </ul>
              </li>
              <li><strong>Scope first:</strong> Separate the two modes immediately. Static business search is 200M points with about 11.57 writes per second, whereas Nearby Friends is 10M moving users at 2.5M writes per second. Separate stores keep friend writes from touching search latency.</li>
              <li>Frame the core problem as nearest-neighbor search under a 100 ms limit. Compare GeoHash with a QuadTree, then choose GeoHash for the static catalog and show the precision rule with a 3 km and a 5 km example.</li>
              <li>Describe how phones stream pings to stateful WebSocket gateways, which write regional Redis GEO sets sharded by length 4 prefix, applying <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for Interview Systems</Link>.</li>
              <li>Cover location privacy directly. Precise coordinates stay in the trusted backend, and other users see only a rounded distance or a zone.</li>
              <li>Discuss <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link> for hot downtown queries, with request coalescing and stale-while-revalidate.</li>
              <li>Set a 15 second expiry on location records for a 4 second ping interval, and remove the entry on disconnect when possible, so stale records never show phantom nearby users.</li>
              <li>Avoid the classic pitfall of computing Haversine across all pairs. Read the index cells first to narrow the candidates, then apply exact distance only to those.</li>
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
            <p>Choosing the spatial index is the central trade-off. Compare grid indexing with tree hierarchies and justify GeoHash for nearby place search.</p>
            <ContentTable
              headers={["Approach", "Pros", "Cons", "Best for"]}
              rows={[
                { approach: "GeoHash index", pros: "Simple and compact, and a prefix is a range scan in any B-tree or sorted array", cons: "Cell boundary cases, and a covering set once the radius passes the shorter cell edge", bestFor: "Static catalogs, with regional sharding by prefix" },
                { approach: "QuadTree (in memory)", pros: "Adapts to density, and about 6.4 GB for 200M entries plus node overhead", cons: "A stateful structure to rebuild and shard yourself", bestFor: "Read-heavy catalogs with very uneven density" },
                { approach: "Redis GEO set", pros: "No extra infrastructure, and GEOSEARCH is built in", cons: "No polygons, a limited latitude range of about 85.05 degrees, and each key lives on one node", bestFor: "Moving points such as friends and drivers" },
                { approach: "Google S2", pros: "Hilbert curve ordering, mixed-level coverings, and good for polygons and global data", cons: "A library at the application level, not a database feature", bestFor: "Complex regions and global ID range scans" },
                { approach: "Uber H3", pros: "Uniform neighbors, ring search, fair aggregates", cons: "Needs a library, and the hierarchy is only approximate", bestFor: "Surge zones and moving driver matching" },
                { approach: "PostGIS (R-tree)", pros: "Full spatial SQL and arbitrary shapes", cons: "Harder to scale horizontally", bestFor: "Polygons and GIS applications" },
              ]}
            />
            <p><strong>Rule of thumb:</strong> For static points of interest, prefer a GeoHash index or a QuadTree. For fast-moving entities such as users, riders or vehicles, use Redis GEO sets or H3 cells.</p>
          </section>
          <section>
            <h3>Grid Search vs Pure Radius Trade-off</h3>
            <p>There are two ways to answer &quot;find businesses within 5 km&quot;.</p>
            <ContentTable
              headers={["Approach", "Benefits", "Costs and tuning"]}
              rows={[
                { approach: "Cell-based (GeoHash or QuadTree)", benefits: "Find the cells covering the search circle, then read every business in them. Fast lookup with no scan of the catalog.", costs: "The cells are rectangles, so the corners return businesses outside the circle. The 5 km case above fetches 302 km2 for a 78.5 km2 circle, so about 3 of 4 candidates are discarded. Finer cells fetch less. Length 6 for 5 km is a 10 km by 10 km box over cells of 1.2 km by 0.6 km (equator sizes), about 140 cells, against 9 to 25 at length 5. Fewer false positives, but many more lookups." },
                { approach: "Distance scan (brute force)", benefits: "Compute exact Haversine distance for every business in a bounded candidate set and sort. A sparse area is trivial.", costs: "Only works if the set is bounded, for example under 100K candidates. Dense cities fit that limit only after a category filter." },
              ]}
            />
            <p>Best practice is to use the cell index to fetch the category-filtered candidates, about 2,300 in the 5 km example, run exact Haversine and keep the roughly 590 inside the radius, then score, sort, and return the first page of 20 without sending the rest.</p>
            <p>Haversine is the exact great-circle distance. A flat-earth approximation is cheaper and accurate to a small fraction of a percent at city scale, but Haversine stays correct near the antimeridian and costs little on a few thousand candidates:</p>
            <Formula>{String.raw`d = \sqrt{(\Delta\mathrm{Lat})^2 + (\Delta\mathrm{Lng} \times \cos(\mathrm{lat}))^2} \times 111\mathrm{\ km\ per\ degree}`}</Formula>
          </section>
          <section>
            <h3>Nearby Friends: Location Privacy and Precision Levels</h3>
            <p>Precise coordinates reveal home and work locations.</p>
            <ContentTable
              headers={["Precision level", "Data shared", "Use"]}
              rows={[
                { level: "Level 1: exact coordinates", data: "lat=37.774929, lng=-122.419418 identifies the building", use: "Avoid for social features" },
                { level: "Level 2: fuzzy distance", data: "Return only \"about 500 m away\", with the distance rounded to the nearest 100 m, never coordinates. Truncating a stored position to 3 decimals is a grid of about 111 m by 88 m at San Francisco.", use: "Recommended for Nearby Friends" },
                { level: "Level 3: coarse zone", data: "Share a geohash length 5 cell (4.9 km by 4.9 km at the equator, 3.9 km wide at San Francisco). \"Alice is in this part of downtown\" works for \"friends in the same neighbourhood\".", use: "Neighbourhood-level sharing" },
              ]}
            />
            <p>A friend who can query repeatedly while walking around can triangulate a person from exact distances. Round the distance, rate limit queries per viewer, and let the user choose which friends see them.</p>
            <p>The phone sends precise GPS to the trusted backend over TLS only while sharing is on. Precise positions live only in regional Redis, with a 15 s expiry and removal on disconnect. API responses carry distance in meters or a zone, never raw coordinates. With privacy off, friends see &quot;Alice is in San Francisco&quot; at city level.</p>
          </section>
        </div>
      ),
    },
  ],
};
