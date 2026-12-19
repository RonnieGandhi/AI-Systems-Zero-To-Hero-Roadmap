import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, FormulaList } from "@/content/components";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "25M" },
  { metric: "Swipes / day", calculation: "Given", value: "2B" },
  { metric: "Swipes / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~23K (peak 100K)" },
  { metric: "Matches / day", calculation: "Given", value: "30M" },
  { metric: "Avg profiles in deck", calculation: "Given", value: "200/session" },
  { metric: "Profile size", calculation: "Given", value: "5 KB (metadata) + 5 MB (photos)" },
  { metric: "Geo-query fan-out", calculation: "Given", value: "~10K profiles per 50 km radius in dense city" },
];

const tinderApiSignatures = `// Tinder Discovery, Swiping, and Matchmaking Domain Signatures

export type SwipeAction = "left" | "right" | "super_like";

export interface ProfileCard {
  userId: string;
  name: string;
  age: number;
  photos: string[];
  bio: string;
  distanceKm: number;
  commonInterests: string[];
}

export interface DiscoveryResponse {
  profiles: ProfileCard[];
}

export interface SwipeRequest {
  targetUserId: string;
  action: SwipeAction;
}

export type IdempotencyKey = string;

export interface UndoResponse {
  restoredTargetUserId: string;
  restoredAction: SwipeAction;
  undoneAt: string;
}

export interface SwipeResponse {
  match: boolean;
  matchId?: string;
  matchedAt?: string;
}

export interface MatchSummary {
  matchId: string;
  user: {
    userId: string;
    name: string;
    photos: string[];
  };
  matchedAt: string;
}

export interface MatchesResponse {
  matches: MatchSummary[];
  nextCursor?: string;
}

export interface TinderClient {
  getDiscoveryDeck(count?: number): Promise<DiscoveryResponse>;
  submitSwipe(request: SwipeRequest, idempotencyKey: IdempotencyKey): Promise<SwipeResponse>;
  undoLastSwipe(idempotencyKey: IdempotencyKey): Promise<UndoResponse>;
  getMatches(cursor?: string, limit?: number): Promise<MatchesResponse>;
}`;

const discoveryApi = `GET /api/v1/discovery?count=20 HTTP/1.1
Host: api.tinder.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "profiles": [
    {
      "user_id": "u-uuid-101",
      "name": "Alice",
      "age": 28,
      "photos": [
        "https://cdn.tinder.com/photos/alice_1.webp",
        "https://cdn.tinder.com/photos/alice_2.webp"
      ],
      "bio": "Love hiking, specialty coffee, and urban architecture.",
      "distance_km": 5.2,
      "common_interests": ["hiking", "photography"]
    }
  ]
}`;

const swipeApi = `POST /api/v1/swipes HTTP/1.1
Host: api.tinder.com
Authorization: Bearer <user_token>
Content-Type: application/json
Idempotency-Key: swp-req-7f31

{
  "target_user_id": "u-uuid-101",
  "action": "right"
}

HTTP/1.1 200 OK
Content-Type: application/json

{
  "match": true,
  "match_id": "m-uuid-5002",
  "matched_at": "2026-03-15T18:42:00Z"
}`;

const undoApi = `POST /api/v1/swipes/undo HTTP/1.1
Host: api.tinder.com
Authorization: Bearer <user_token>
Content-Type: application/json
Idempotency-Key: undo-req-21fa

HTTP/1.1 200 OK
Content-Type: application/json

{
  "restored_target_user_id": "u-uuid-101",
  "restored_action": "right",
  "undone_at": "2026-03-15T18:50:00Z"
}`;

const matchesApi = `GET /api/v1/matches?cursor=m-uuid-5001&limit=20 HTTP/1.1
Host: api.tinder.com
Authorization: Bearer <user_token>

HTTP/1.1 200 OK
Content-Type: application/json

{
  "matches": [
    {
      "match_id": "m-uuid-5001",
      "user": {
        "user_id": "u-uuid-102",
        "name": "Bob",
        "photos": ["https://cdn.tinder.com/photos/bob_1.webp"]
      },
      "matched_at": "2026-03-15T18:30:00Z"
    }
  ],
  "next_cursor": "m-uuid-4980"
}`;

const pgTinder = `CREATE TABLE users (
    user_id         CHAR(36) PRIMARY KEY,
    name            VARCHAR(100),
    birth_date      DATE,
    gender          ENUM('M','F','NB'),
    bio             TEXT,
    photo_urls      JSON,
    last_active     TIMESTAMP,
    latitude        DECIMAL(10,7),
    longitude       DECIMAL(10,7),
    elo_score       FLOAT DEFAULT 1000,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE preferences (
    user_id         CHAR(36) PRIMARY KEY,
    gender_pref     SET('M','F','NB'),
    age_min         TINYINT,
    age_max         TINYINT,
    distance_km     SMALLINT DEFAULT 50,
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE matches (
    match_id        BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id_1       CHAR(36) NOT NULL,
    user_id_2       CHAR(36) NOT NULL,
    matched_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CHECK (user_id_1 < user_id_2),
    UNIQUE KEY (user_id_1, user_id_2),
    INDEX idx_user1 (user_id_1, matched_at DESC),
    INDEX idx_user2 (user_id_2, matched_at DESC)
);

CREATE TABLE match_outbox (
    event_id        BIGINT PRIMARY KEY AUTO_INCREMENT,
    match_id        BIGINT NOT NULL,
    event_type      VARCHAR(50) NOT NULL,
    event_key       VARCHAR(200) NOT NULL,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    published_at    TIMESTAMP NULL,
    UNIQUE KEY (event_type, event_key)
);

CREATE TABLE swipe_history (
    swipe_id        BIGINT PRIMARY KEY AUTO_INCREMENT,
    request_id      VARCHAR(100) NOT NULL,
    request_hash    CHAR(64) NOT NULL,
    user_id         CHAR(36) NOT NULL,
    target_user_id  CHAR(36) NOT NULL,
    action          ENUM('left','right','super_like') NOT NULL,
    response_status TINYINT NULL,
    match_id        BIGINT NULL,
    matched_at      TIMESTAMP NULL,
    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    undone_at       TIMESTAMP NULL,
    UNIQUE KEY uq_swipe_request (user_id, request_id),
    INDEX idx_user_time (user_id, created_at DESC, swipe_id DESC)
);`;

const redisTinder = `# Geospatial index for proximity queries
geospatial_index:
  key: "users:geo:{geohash_prefix}"
  type: "geospatial index per spatial cell"
  operation: "GEOADD users:geo:{geohash_prefix} {lng} {lat} {user_id}"
  query: "Run GEOSEARCH in parallel against the user's cell and enough neighboring cells to cover the requested radius, merge the bounded candidate sets, and apply exact distance filtering (GEORADIUS for legacy clients)"
  note: "COUNT 10000 applies per cell query. Apply exact distance filtering with stored coordinates after the merged cell results"

# Swipe history to filter already-seen profiles
swipe_history:
  key: "swiped:{user_id}:{bucket}"
  type: "SET"
  purpose: "Optional recent exact exclusion cache for the discovery deck, while the persistent swipe_history table remains authoritative for undo and audit operations"
  retention: "Bound recent buckets with TTL rather than retaining the full multi-month history in one Redis set"

# Right-swipe tracking for mutual match detection
right_swipe_history:
  key: "swiped_right:{user_id}:{bucket}"
  type: "SET"
  purpose: "Stores right-swiped target IDs in bucketed keys for scalable history lookups, while pair-scoped state handles atomic mutual-match evaluation"

super_like_inbox:
  key: "super_likes:{target_user_id}"
  type: "ZSET"
  purpose: "Queues active Super Likes for recipient discovery-deck prioritization, with expiry timestamp as the sorted-set score"
  retention: "Bound by the Super Like visibility window and remove expired entries during deck generation"

match_pair_state:
  key: "match_pair:{min_user_id:max_user_id}"
  type: "HASH"
  purpose: "Stores both users' right-swipe state on one Redis Cluster hash slot so reciprocal-like evaluation remains atomic"
  ttl_policy: "Retain for the maximum matchability window or rehydrate from durable right-swipe history before evaluating a cache miss"

# Pre-computed discovery deck queue
precomputed_deck:
  key: "deck:{user_id}"
  type: "LIST"
  purpose: "Ordered candidate user IDs ready for immediate consumption during the next swipe session"
  ttl_seconds: 3600

deck_generation_lock:
  key: "deck_gen:{user_id}"
  type: "SET NX EX"
  purpose: "Per-user single-flight lease preventing concurrent workers from rebuilding the same deck"
  ttl_seconds: 30
  renewal: "Extend while generation is active, releasing only when the owner token still matches"`;

const mutualMatchLuaScript = `-- KEYS[1]: match_pair:{min_user_id:max_user_id}
-- ARGV: [1] current_field, [2] request_id
-- The full normalized pair is the Redis Cluster hash tag, so all state for the pair stays on one slot.
-- Durable swipe history is persisted before this fast-path cache mutation.
local pair_key = KEYS[1]
local current_field = ARGV[1]
local request_id = ARGV[2]
local request_field = 'request:' .. request_id

-- Reject an already-processed request without changing state
if redis.call('HEXISTS', pair_key, request_field) == 1 then
  return 2
end

local other_field = 'right_a'
if current_field == 'right_a' then
  other_field = 'right_b'
end

-- Check whether the other side has already liked this pair
local already_liked = redis.call('HGET', pair_key, other_field)

-- Record the current user's right swipe
redis.call('HSET', pair_key, current_field, '1')
redis.call('HSET', pair_key, request_field, 'processed')
redis.call('EXPIRE', pair_key, 2592000)

if already_liked == '1' then
  -- Mutual match confirmed atomically. Durable match persistence follows idempotently.
  return 1
end

-- Recorded right swipe, but no mutual match yet
return 0`;

const durableSwipeSql = `-- Persist every swipe before relying on Redis match state
-- requestHash is SHA-256 over the canonical request payload
START TRANSACTION;

INSERT INTO swipe_history (request_id, request_hash, user_id, target_user_id, action, created_at)
VALUES (:requestId, :requestHash, :userId, :targetUserId, :action, NOW())
ON DUPLICATE KEY UPDATE request_id = request_id;

-- Read the existing row for this user and request ID.
SELECT request_hash, swipe_id, target_user_id, action, response_status, match_id, matched_at, created_at, undone_at
FROM swipe_history
WHERE user_id = :userId AND request_id = :requestId
FOR UPDATE;

-- If the request ID already exists, the stored request_hash must equal :requestHash.
-- Return the persisted response fields for an identical finalized retry and HTTP 409 Conflict for a payload mismatch.
-- A newly detected match fills response_status=1, match_id, and matched_at in the same relational transaction as the canonical match and outbox event.
-- A completed non-match fills response_status=0 so a retry cannot change its historical result merely because a later swipe created a match.
-- After the Redis script returns 0, finalize the request result atomically:
UPDATE swipe_history
SET response_status = 0
WHERE user_id = :userId AND request_id = :requestId AND response_status IS NULL;

COMMIT;`;

const idempotentMatchSql = `-- Idempotent match insertion using normalized pair IDs
-- Application code guarantees user_id_1 < user_id_2 and the database CHECK enforces it
START TRANSACTION;

INSERT INTO matches (user_id_1, user_id_2, matched_at)
VALUES (LEAST(:userA, :userB), GREATEST(:userA, :userB), NOW())
ON DUPLICATE KEY UPDATE matched_at = matched_at;

UPDATE swipe_history
SET response_status = 1,
    match_id = (SELECT match_id FROM matches WHERE user_id_1 = LEAST(:userA, :userB) AND user_id_2 = GREATEST(:userA, :userB)),
    matched_at = (SELECT matched_at FROM matches WHERE user_id_1 = LEAST(:userA, :userB) AND user_id_2 = GREATEST(:userA, :userB))
WHERE user_id = :currentUserId AND request_id = :requestId;

INSERT INTO match_outbox (match_id, event_type, event_key, created_at)
SELECT match_id, 'MATCH_CREATED', CONCAT(LEAST(:userA, :userB), ':', GREATEST(:userA, :userB)), NOW()
FROM matches
WHERE user_id_1 = LEAST(:userA, :userB)
  AND user_id_2 = GREATEST(:userA, :userB)
ON DUPLICATE KEY UPDATE event_type = event_type;

COMMIT;`;

const bloomFilterRedisCommands = `# Add a target profile to the current bounded Bloom filter bucket
BF.ADD swiped_bf:{user_id}:{bucket} {target_user_id}

# Check the active Bloom filter bucket before adding a candidate to the discovery deck
BF.EXISTS swiped_bf:{user_id}:{bucket} {candidate_id}

# Bulk membership check for a candidate batch within one bucket
BF.MEXISTS swiped_bf:{user_id}:{bucket} {candidate_id_1} {candidate_id_2} {candidate_id_3}

# Rotate or chain additional buckets as history grows so each filter stays near its design capacity.`;

const superLikeRedisCommands = `# Record an active Super Like for the recipient
ZADD super_likes:{target_user_id} {expiry_timestamp} {sender_user_id}

# Remove expired or consumed Super Likes during deck generation
ZREMRANGEBYSCORE super_likes:{target_user_id} -inf {current_timestamp}

# Fetch active Super Likes whose expiry has not passed
ZRANGEBYSCORE super_likes:{target_user_id} {current_timestamp} +inf LIMIT 0 10`;

const boostActivationRedis = `# Set active boost TTL flag for 30 minutes (1800 seconds)
SET boost:{user_id} {expiry_timestamp} EX 1800

# Store boost expiry as the sorted-set score so expired boosts can be removed
ZADD boosted_users:{geohash_prefix} {expiry_timestamp} {user_id}

# Remove expired boosts before selecting active candidates
ZREMRANGEBYSCORE boosted_users:{geohash_prefix} -inf {current_timestamp}

# Retrieve currently active boosted candidates in the target geohash cell
ZRANGEBYSCORE boosted_users:{geohash_prefix} {current_timestamp} +inf LIMIT 0 10`;

const boostMixingPolicyYaml = `boost_delivery_pipeline:
  candidate_assembly:
    step_1: "Remove expired boosts, then fetch active boosted users in the local geohash cell via ZRANGEBYSCORE"
    step_2: "Retrieve normal ranked candidate pool via geospatial filter and Elo scoring"
    step_3: "Prefer roughly 1 boosted profile per 5 organic profiles when eligible candidates are available"
    step_4: "Cap total boosted insertions at maximum 2 profiles per 200-card session deck"
  anti_abuse_controls:
    cooldown: "Maximum 1 boost per user every 12 hours with stacking disallowed"
    saturation_handling: "If active boosts exceed regional thresholds, dilute view delivery evenly"
  monetization_metrics:
    pricing: "Approximately $5 per 30-minute boost"
    projected_volume: "10M monthly boosts generating approximately $50M per month in revenue"`;

const staleLocationRedisCommands = `# Remove the member from the previous regional geohash cell
ZREM users:geo:{old_geohash_prefix} {user_id}

# Add the member to the new regional geohash cell
GEOADD users:geo:{new_geohash_prefix} {new_lng} {new_lat} {user_id}

# Remove the member from the previous boost index if a boost is active
ZREM boosted_users:{old_geohash_prefix} {user_id}

# Re-index only if the boost is still active (application-side condition)
if expiry_timestamp > current_timestamp:
  ZADD boosted_users:{new_geohash_prefix} {expiry_timestamp} {user_id}

# Invalidate the existing precomputed deck queue immediately
DEL deck:{user_id}

# Subsequent deck generation queries the new cell and neighboring cells using London coordinates`;

const rankingTradeoffYaml = `elo_scoring_approach:
  mechanism: "Calculates a single scalar rating updated when users swipe on each other"
  update_rule: "Receiving a like from a high-score account increases rating substantially, while left passes apply downward adjustments"
  strengths:
    - "Computationally inexpensive with minimal storage overhead"
    - "Can be maintained directly in Redis with hourly database persistence"
  drawbacks:
    - "Collapses multi-faceted compatibility into a single attractiveness rank"
    - "Suffers from severe cold-start limitations for new accounts"
    - "Fails to capture personalized niche preferences or reciprocal compatibility"
  status: "Historical baseline. Tinder states that its current recommendation system no longer relies on Elo"

ml_predictive_scoring:
  mechanism: "Predicts the probability of a mutual match P(mutual match) using multi-modal candidate features"
  feature_inputs:
    - "Profile completeness, bio length, and verified photo attributes"
    - "Shared interests, lifestyle tags, and common social connections"
    - "Chat response rate, messaging reciprocity, and active app sessions"
  strengths:
    - "Optimizes for reciprocal conversational engagement rather than superficial popularity"
    - "Solves cold-start issues by leveraging content-based attributes before interaction data accumulates"
  drawbacks:
    - "Substantially higher computational cost requiring two-stage retrieval and re-ranking"
    - "Susceptible to historical feedback loops that may reinforce algorithmic bias"`;

const spatialIndexTradeoffYaml = `redis_geoset_geohash:
  mechanism: "Encodes latitude and longitude into 52-bit integer Geohashes mapped into a Redis sorted set"
  query_command: "GEORADIUS or GEOSEARCH within specified kilometer radius"
  strengths:
    - "Native Redis geospatial commands with low operational overhead"
    - "Can provide low latency retrieval for bounded candidate sets, with actual complexity and latency depending on index size and query shape"
  drawbacks:
    - "Geohash cell shape and physical size vary with latitude, so fixed prefix lengths do not represent uniform ground area"
    - "Limited to radius or bounding-box lookups with no arbitrary polygon boundary support"

uber_h3_hexagonal_grid:
  mechanism: "Partitions the planetary surface into hierarchical hexagonal grid cells"
  strengths:
    - "Hexagonal cells provide more uniform neighborhood topology than rectangular grids"
    - "Hierarchical nesting across 16 resolution levels with consistent cell-based spatial indexing"
  drawbacks:
    - "Requires application-level conversion libraries because H3 is not built natively into Redis"
    - "More complex neighbor traversal logic compared to standard range scans"

postgis_gist_spatial:
  mechanism: "PostGIS GiST index using bounding boxes for spatial candidate pruning inside PostgreSQL"
  strengths:
    - "Supports arbitrary polygonal geo-fencing, political boundaries, and complex spatial joins"
    - "Supports exact geometry predicates and full PostGIS GIS capabilities when relational spatial querying is required"
  drawbacks:
    - "Significantly higher query latency (5ms to 50ms) compared to in-memory Redis queries"
    - "Horizontal sharding of spatial indexes is complex and requires specialized distributed spatial clusters"`;

const ftRows = [
  { concern: "Match consistency", solution: "Pair-scoped Redis Lua performs atomic reciprocal-like evaluation, while the relational unique constraint, transaction, and durable outbox make the canonical match and downstream notification event idempotent" },
  { concern: "Location staleness", solution: "On foreground location updates, remove the user from the previous regional geohash cell, add the new coordinates to the current cell, invalidate the deck, and apply a 24-hour stale-location cleanup policy" },
  { concern: "Swipe history too large", solution: "Bloom filter provides a memory-efficient exclusion hint, while exact persistent swipe history remains authoritative for undo and audit operations" },
  { concern: "Redis geospatial index loss", solution: "Rebuild geospatial index from persistent MySQL user location coordinates upon cold startup" },
  { concern: "Unfair ranking", solution: "Apply the illustrative Elo decay or, in a modern model, monitor ranking exposure and recalibrate periodically to keep feeds fresh and reduce popularity feedback loops" },
];



export const content: ProblemContent = {
  slug: "46-tinder",
  quickCard: {
    kind: "hld",
    archetype: "A geo-filtered swipe loop where a precomputed Redis deck keeps reads cheap and an atomic pair-scoped Lua check makes mutual matching race-free.",
    decisions: [
      { choice: "Precomputed deck in a Redis LIST", why: "Workers fill 200 IDs at `deck:{user_id}`, so each swipe is an O(1) `LPOP` with no geo query on the hot path." },
      { choice: "Geohash-partitioned Redis GEO index", why: "One `users:geo` key sits on one hash slot, so query the user's cell plus neighbors, then filter by exact distance." },
      { choice: "Lua script on a pair-scoped Redis hash", why: "Both users' right-swipe state shares one slot, so check and write are atomic and the crossed-swipe race disappears." },
      { choice: "Persist the swipe before the Redis check", why: "An idempotent `swipe_history` row per request lets a reconciler repair matches after Redis loss." },
      { choice: "Normalized pair row plus outbox event", why: "A unique `(user_id_1, user_id_2)` key makes the match insert idempotent, and the outbox survives a crash." },
    ],
    numbers: [
      { label: "swipes per day", value: "2B" },
      { label: "peak swipes per second", value: "100K" },
      { label: "swipe deck load p99", value: "< 200ms" },
      { label: "profiles within 50 km in a dense city", value: "~10K" },
    ],
    failures: [
      { what: "Two users swipe right on each other within milliseconds", fix: "Run check and write in one pair-scoped Lua script, and let the unique normalized pair row block duplicate matches." },
      { what: "Redis loses pair state or the process crashes mid-swipe", fix: "Rehydrate right swipes from durable history on a miss, and let a reconciliation worker replay missed matches." },
      { what: "A user travels and the deck serves the old city", fix: "On foreground location update, `ZREM` the old cell, `GEOADD` the new one, and `DEL deck:{user_id}` so generation targets the new city." },
    ],
    followUps: [
      "How does Undo work when the swipe has already produced a match?",
      "How do you keep paid Boost profiles from crowding out organic ones?",
      "The single geo key becomes a hot slot at 10x traffic. How do you shard it?",
    ],
  },
  category: "geo-location",
  difficulty: "hard",
  companies: ["Match Group", "Tinder", "Bumble", "Hinge"],
  relatedConcepts: [
    "05-consistent-hashing",
    "06-sql-vs-nosql",
    "12-caching-patterns-and-invalidation",
    "16-cdn-and-edge-delivery",
    "31-system-design-interview-patterns",
  ],
  seniorDepth: {
    slug: "46-tinder",
    targetLevel: "senior",
    preamble: {
      prompt: "Design Tinder, a geospatial dating and matchmaking platform where 25M DAU swipe through nearby profiles. Mutual right swipes create immediate matches across 2B swipes per day, requiring precomputed swipe decks that load in under 200ms.",
      clarifyingQuestions: [
        {
          question: "How large is the discovery radius, and do we show exact distance or a range?",
          why: "A 50 km radius in a dense metropolitan area returns approximately 10K profiles. For user privacy, display approximate rounded distances such as '3 km away' rather than raw latitude and longitude coordinates."
        },
        {
          question: "Must mutual matches be exactly-once, or is eventual consistency acceptable?",
          why: "One-sided matches damage user trust. The system requires an atomic check-and-set evaluation rather than asynchronous eventual reconciliation."
        },
        {
          question: "Should the system pre-compute the swipe deck or generate candidates on each request?",
          why: "Executing on-demand geospatial queries at 100K peak swipes per second would exhaust database resources. Maintaining a precomputed queue in Redis trades slight cache freshness for sub-millisecond read latency."
        },
        {
          question: "Do we rank candidates using scoring models such as Elo or Glicko, or show pure distance proximity?",
          why: "An Elo baseline can reduce popularity concentration while decaying scores for inactive accounts, which requires a dedicated scoring stage in deck generation."
        }
      ],
      inScope: [
        "Candidate recommendation and geospatial proximity filtering",
        "Swipe queue pre-computation and background refresh",
        "Mutual match detection with atomic consistency",
        "Elo and Glicko dynamic profile scoring",
        "Capacity estimation and storage sizing with explicit math"
      ],
      outOfScope: [
        "Full advertising auction and monetization exchange stack",
        "Content moderation at scale (covered in Content Moderation System)",
        "Direct real time messaging and chat infrastructure (covered in Real-Time Chat)"
      ],
      assumptions: [
        "25M DAU and 2B swipes per day (~23K average, 100K peak per second)",
        "Swipe deck p99 latency must stay below 200ms, and mutual matches must be atomically consistent and idempotent",
        "Approximately 10K active profiles reside within a 50 km radius in dense cities, with 200 profiles served per user session"
      ]
    },
    probes: [
      {
        question: "How do you combine geospatial search with preference and swipe-history filters?",
        answer: "Redis GEOADD stores user locations while GEOSEARCH identifies candidates within a 50 km radius. The pipeline then filters out previously swiped profiles via a Bloom filter or exact set, blocked accounts, inactive or deleted profiles, and profiles outside gender or age preferences. The Bloom filter is only a fast exclusion hint, while exact swipe history remains authoritative for undo behavior. Remaining candidates are ranked by multiplying Elo scores with activity recency. Because dense cities return approximately 10K candidates, which is too many for a single responsive lookup, a geohash grid pre-partitions locations so queries target the user's cell and enough neighboring cells to cover the requested radius. The service then applies exact distance filtering using the candidate's stored coordinates before ranking. Client responses never expose exact latitude and longitude, providing distances rounded to the nearest kilometer.",
        level: "senior"
      },
      {
        question: "Why pre-compute the swipe deck instead of running a geo query on every swipe?",
        answer: "A background worker initiates when a user opens the application, executing the geospatial query, filtering out seen profiles, ranking candidates, and pushing 200 profile identifiers into a Redis LIST at deck:{user_id}. A per-user generation guard prevents multiple workers from rebuilding the same deck concurrently. When the user swipes, the Swipe API executes an O(1) LPOP to retrieve the next profile without placing geospatial lookups on the latency critical path. The queue refreshes automatically when fewer than 20 cards remain. This architecture trades real time location freshness for predictable throughput, ensuring new nearby users appear within minutes while protecting Redis from melting under 100K peak swipes per second.",
        level: "senior"
      },
      {
        question: "How do you detect mutual matches without race conditions?",
        answer: "When a user swipes right, the application first persists the swipe event idempotently, then addresses a pair-scoped Redis key such as match_pair:{min_user_id:max_user_id}. Both users' right-swipe state is stored in that hash so the Lua script evaluates the reciprocal like and records the current side atomically in Redis Cluster. If pair state is missing because its retention window expired, the service rehydrates the relevant right-swipe state from durable history before evaluating the match. If a mutual right swipe is detected, the script returns a match signal. The match service then persists the canonical match row with a UNIQUE constraint across the normalized user pair inside a relational transaction and writes a durable match event to an outbox. A notification worker publishes the user-visible push notification from that durable event and deduplicates by event_id so retries do not send duplicate notifications. Redis Lua prevents concurrent evaluation races, while durable swipe history, the database transaction, and the outbox close the failure gaps around Redis loss, process failure, and notification retries. A retry of the same request_id returns the previously persisted result, while reuse of that request_id with a different payload is rejected as a conflict.",
        level: "senior"
      },
      {
        question: "What does Elo scoring buy you over sorting purely by distance?",
        answer: "In the illustrative Elo baseline, every user starts with a score of 1500. Receiving a right swipe awards points scaled by the relative score differential between users, whereas left passes apply small downward adjustments. This prevents popular profiles from dominating discovery feeds and creates balanced engagement across cohorts. Inactive users experience a decay of 5 points per week, resurfacing their profiles when they log back in. Dynamic scores are maintained in Redis and persisted to relational storage hourly, while Glicko modeling introduces uncertainty bounds for newer accounts to drive exploratory impressions.",
        level: "staff"
      },
      {
        question: "How do Super Likes and Boost change the deck and match paths?",
        answer: "Super Likes bypass standard deck ordering by notifying recipients immediately and displaying a highlighted card styling. They are recorded in a super_likes:{target} set so the deck worker prepends those candidates to the very front of the discovery queue. Profile Boost applies a temporary Elo bonus of plus 200 points for 30 minutes across an expanded geospatial radius. To prevent monetization features from overwhelming organic discovery, boosted profiles are capped at 2 slots per 200-card deck. Both flows share the standard Lua match script, ensuring Super Likes still require a mutual right swipe before generating a match.",
        level: "staff"
      },
      {
        question: "What is the first thing that breaks as traffic grows 10x?",
        answer: "Executing Redis geospatial search against a single monolithic users:geo key becomes a scaling bottleneck because one Redis Cluster key maps to one hash slot and therefore one primary shard at a time. To resolve this bottleneck, partition the geospatial index by geohash prefixes. Treat a 6-character prefix as an illustrative kilometer-scale cell rather than a uniform 1 km² guarantee, because physical cell dimensions vary by latitude. The deck worker queries the user's cell and enough neighboring cells to cover the requested radius, then applies exact distance filtering using candidate coordinates before ranking.",
        level: "senior"
      },
      {
        question: "How do you roll out a schema or API change without downtime?",
        answer: "Schema and API transitions follow an expand, dual-write, backfill, and contract sequence. The Swipe API first introduces optional attributes such as a super_like flag. In relational storage, matches tables receive nullable columns that backfill asynchronously. Ranking updates run behind feature flags to support A/B testing between Elo models and pure distance ranking. In the event of a regression, toggling the feature flag rolls back behavior within minutes, allowing existing Redis deck queues to expire naturally under standard TTL policies.",
        level: "staff"
      }
    ],
    evolution: [
      {
        phase: "Phase 1: MVP with On-Demand Geospatial Queries",
        description: "Each swipe request runs GEORADIUS, filters candidates, and returns the next profile while storing matches in MySQL. This architecture supports fewer than 1M users in a single city.",
        components: [
          "Swipe API with inline geo query",
          "Redis GEO index",
          "MySQL matches"
        ],
        trigger: "Deck load exceeds 200ms p99 at 23K swipes/sec"
      },
      {
        phase: "Phase 2: Pre-Computed Discovery Decks and Elo Scoring",
        description: "Background deck workers pre-fill Redis LIST queues, atomic Lua scripts handle match detection, Elo scoring ranks decks, and Bloom filters track swipe history.",
        components: [
          "Deck pre-computation workers",
          "Redis LIST deck queue",
          "Lua atomic match script",
          "Elo scoring service"
        ],
        trigger: "100K peak swipes per second make per-swipe geospatial queries unsustainable"
      },
      {
        phase: "Phase 3: Multi-Region Architecture at Global Scale (25M DAU)",
        description: "Geohash-partitioned index, sharded user store, multi region deployment with geo fenced matching, and a dedicated photo CDN for 5 MB profile image assets.",
        components: [
          "Geo-hash cell partitioning",
          "Sharded MySQL by user_id",
          "Regional geo indexes",
          "Photo CDN"
        ],
        trigger: "Cross-region latency degrades discovery queries while compliance mandates local data residency"
      }
    ],
    operational: {
      slos: [
        {
          metric: "Swipe deck load p99",
          target: "< 200ms",
          rationale: "LPOP from precomputed Redis LIST plus fetching profile data from cache"
        },
        {
          metric: "Match detection latency",
          target: "< 100ms",
          rationale: "Atomic Lua evaluation keeps reciprocal-like detection on the low latency swipe path. Durable persistence and notification publication then follow idempotently."
        },
        {
          metric: "Swipe write throughput",
          target: "100K swipes/sec peak",
          rationale: "2B daily swipes with approximately 4x peak factor"
        },
        {
          metric: "Geo accuracy",
          target: "Within 1 km",
          rationale: "Haversine calculation on stored candidate coordinates provides accurate distance while the API exposes only rounded distance"
        }
      ],
      incidents: [
        {
          scenario: "Redis Lua script timeout during match spike",
          detection: "Match creation p99 latency exceeds 100ms with Redis slowlog warnings on swiped_right keys",
          mitigation: "Shard swiped_right sets across user ID prefixes, increase Lua script timeouts, and alert on Redis evaluation errors"
        },
        {
          scenario: "Deck queue empty (user sees no profiles)",
          detection: "LPOP returns nil when the deck:{user_id} list length reaches zero",
          mitigation: "Trigger emergency deck refresh workers, temporarily expand geospatial search radius, and surface retry prompts in the client UI"
        },
        {
          scenario: "Geo index stale after user travels",
          detection: "User reports seeing profiles from wrong city",
          mitigation: "Execute GEOADD on every application foreground transition and expire stale index entries after 24 hours without updates"
        }
      ],
      costDrivers: [
        "Photo storage and CDN: 25M users x 5 MB photos",
        "Redis memory: deck queues (200 x 8B x 25M DAU) + geo index + swipe history Bloom filters",
        "Deck pre-computation compute: background workers per active user",
        "MySQL: 30M matches/day inserts + chat metadata"
      ],
      multiRegion: "Match users within same region only (geo fenced). Separate Redis geo index per region. Cross-region travel updates GEOADD on the regional index where user currently is."
    }
  },
  title: "Design Tinder (Matching System)",
  order: 46,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <div className="stack-md">
          <p>
            Scope the discussion primarily to discovery matchmaking and candidate generation. Key requirements include profile persistence, swipe interactions, mutual match verification, and precomputed recommendation decks, while confirming that direct messaging and moderation pipelines are handled by dedicated subsystems.
          </p>
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">
              In the room: mutual match detection is a great place to highlight bidirectional indexes, distributed set intersections, and atomic check-and-set operations.
            </p>
          </div>
          <ul>
            <li><strong>Profile Management</strong>: Users create and edit profiles with photos, bio, age, gender, and discovery preferences including age brackets, distance radius, and target gender.</li>
            <li><strong>Discovery Deck</strong>: Users browse nearby candidate profiles sequentially, swiping right to like or left to pass.</li>
            <li><strong>Mutual Match Detection</strong>: When two users mutually swipe right on each other, the system atomically records a match and enables direct messaging permissions.</li>
            <li><strong>Geospatial Discovery</strong>: Filter candidates strictly within a user-configurable distance radius, defaulting to 50 km.</li>
            <li><strong>Matched Chat</strong>: Matched pairs can exchange text messages and view mutual connection status.</li>
            <li><strong>Super Like</strong>: A high intent interaction that immediately highlights the sender&apos;s profile card in the recipient&apos;s discovery deck and issues a push notification.</li>
            <li><strong>Undo Interaction</strong>: A premium action allowing users to reverse their most recent swipe decision.</li>
            <li><strong>Profile Boost</strong>: A premium mechanism that temporarily elevates profile visibility across nearby candidate decks for 30 minutes.</li>
            <li><strong>Safety and Moderation Controls</strong>: Users can block abusive accounts or submit violation reports to halt matching interactions.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <div className="stack-md">
          <p>
            Discovery decks must load with sub-200ms latency, while mutual match detection and push notifications execute in near real time. Geospatial accuracy and data privacy remain core operational constraints.
          </p>
          <ul>
            <li><strong>Low Latency</strong>: Swipe decks load in under 200ms at the 99th percentile, with swipe action registrations completing in under 50ms.</li>
            <li><strong>Geospatial Accuracy</strong>: Distance estimations remain accurate within 1 km using geodesic approximations across partitioned coordinates.</li>
            <li><strong>Strict Consistency</strong>: Mutual match detection requires exact atomic consistency to eliminate duplicate records or one-sided false matches.</li>
            <li><strong>High Throughput Scalability</strong>: Support 25M daily active users, 75M monthly active users, and over 2B swipes per day with peak loads reaching 100K swipes per second.</li>
            <li><strong>Location Privacy</strong>: Exact geographic coordinates are never transmitted to other clients, exposing only approximate rounded distance offsets. Stored coordinates should be encrypted at rest and access controlled separately from public profile data.</li>
            <li><strong>Discovery Freshness</strong>: Profile updates, newly active users, and location changes reflect in candidate recommendation decks within minutes.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: <CapacityTable rows={capacityRows} />,
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <section>
            <h3>High-Level Topology</h3>
            <p>
              The matchmaking platform separates candidate deck generation from real time swipe processing. Geospatial discovery, preference filtering, and ranking run when the user opens the app or when the local deck drops below 20 cards. The swipe service first records the durable swipe event idempotently, then uses a pair-scoped Redis Lua script for immediate reciprocal-like detection. A confirmed match is returned only after the canonical relational match row and durable outbox event have committed, while profile media streams directly from CDN edge caches and structured profile metadata resides in relational database shards.
            </p>
            <AsciiDiagram diagram={architectureAscii} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Mutual Match Detection with Atomic Lua Scripts",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Concurrent right swipes represent a classic concurrency hazard where race conditions can produce duplicate matches. Without strict atomicity, both users can evaluate mutual interest simultaneously and trigger dual match events. Durable swipe history is the source of recovery truth. A Redis Lua script executes the pair-scoped check and write in one atomic round trip for the low latency path, while MySQL stores the canonical match row using an idempotent insert on the ordered user ID pair and a durable outbox event. A reconciliation worker repairs missed matches after Redis loss or a process crash.
          </p>

          <section>
            <h3>Race Condition Hazard in Concurrent Swipes</h3>
            <p>
              When user A and user B swipe right on each other within milliseconds, uncoordinated read-then-write checks allow both application servers to conclude they are the first to complete the match:
            </p>
            <ContentTable
              headers={["Time", "Concurrent Action"]}
              rows={[
                { time: "T=0.000s", concurrentAction: "User A swipes right on User B. Worker A reads User B's right-swipe set, which is empty." },
                { time: "T=0.001s", concurrentAction: "User B swipes right on User A. Worker B reads User A's right-swipe set, which is empty." },
                { time: "T=0.002s", concurrentAction: "Worker A records User A's right-swipe and evaluates no match." },
                { time: "T=0.003s", concurrentAction: "Worker B records User B's right-swipe and evaluates no match." },
              ]}
            />
            <p>Both users liked each other, but the system missed the mutual match.</p>
            <p><strong>Alternative race condition, duplicate match events:</strong> Both workers read after writes finish, both detect a mutual match, and both dispatch duplicate push notifications. A relational unique constraint is still required to prevent duplicate durable match rows.</p>
          </section>

          <section>
            <h3>Durable Swipe Persistence Before Match Evaluation</h3>
            <p>
              Every swipe is persisted idempotently before Redis performs fast reciprocal-like evaluation. This closes the failure gap where Redis state could be updated successfully but the process could crash before a durable swipe record exists. If pair-scoped Redis state is missing, the service rehydrates the relevant right-swipe state from durable history before evaluation. A reconciliation worker can replay durable right swipes after Redis loss or a process crash to repair missed matches.
            </p>
            <CodeBlock language="sql" code={durableSwipeSql} />
          </section>

          <section>
            <h3>Atomic Mutual Match Lua Script</h3>
            <p>
              Redis executes Lua scripts atomically in a single-threaded execution context, guaranteeing that checking the reciprocal like and adding the current swipe occur without interleaved operations:
            </p>
            <CodeBlock language="lua" code={mutualMatchLuaScript} />
          </section>

          <section>
            <h3>Eligibility and Safety Revalidation</h3>
            <p>
              Candidate filtering is not sufficient for correctness because a block, account deletion, moderation action, or preference change can occur after deck generation. The swipe service revalidates that both accounts are active, discoverable, and not blocked before recording the swipe or creating a match. Blocking an account also invalidates affected cached deck entries and suppresses future match notifications for that pair.
            </p>
          </section>

          <section>
            <h3>Canonical Idempotent Match Persistence</h3>
            <p>
              To prevent duplicate records in relational storage, the match service normalizes user IDs by storing the smaller ID in user_id_1 and the larger ID in user_id_2. The same transaction writes a durable outbox event so a match notification is not lost if the process fails after the database commit:
            </p>
            <CodeBlock language="sql" code={idempotentMatchSql} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Already-Swiped Tracking with Bloom Filters",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Active members swipe across tens of thousands of profiles over several months. Storing every evaluated user ID in an uncompressed Redis set demands hundreds of kilobytes per profile, amounting to dozens of terabytes across 25M daily active users. Bloom filters accept a 0.1% false-positive probability. A false positive causes a candidate that has not actually been swiped to be treated as already seen, so the candidate is omitted from the deck. This trades a small amount of recall for substantially lower Redis memory consumption. The 50,000-item sizing below applies to each bounded filter. When a user exceeds that capacity, rotate or chain additional filters so the target false-positive rate remains controlled. Persistent MySQL swipe history retains the exact durable swipe history with an undo marker for profile undo actions and audit logs.
          </p>

          <section>
            <h3>Memory Sizing Analysis and Trade-offs</h3>
            <p>
              Comparing raw Redis set storage against space-efficient probabilistic bit arrays for swipe deduplication across 25M daily active members and 200M total accounts:
            </p>
            <p>The raw Redis SET baseline assumes an average member history of 50,000 swiped profiles:</p>
            <FormulaList items={[
              { label: "Per-member Redis SET memory", formula: String.raw`50{,}000 \times 16\mathrm{\ bytes} = 800\mathrm{\ KB\ per\ active\ user}` },
              { label: "Fleet memory for 25M active users", formula: String.raw`25{,}000{,}000 \times 800\mathrm{\ KB} = 20\mathrm{\ TB}` },
              { label: "Fleet memory for 200M total accounts", formula: String.raw`200{,}000{,}000 \times 800\mathrm{\ KB} = 160\mathrm{\ TB}`, note: "Prohibitively expensive." },
            ]} />
            <p>The Bloom filter targets 50,000 items with a 0.1% false-positive rate, requiring ~90 KB per active user before implementation overhead:</p>
            <FormulaList items={[
              { label: "Fleet memory for 25M active users", formula: String.raw`25{,}000{,}000 \times 90\mathrm{\ KB} \approx 2.25\mathrm{\ TB}`, note: "Roughly 9x memory reduction versus the simplified raw-set model." },
              { label: "Fleet memory for 200M total accounts", formula: String.raw`200{,}000{,}000 \times 90\mathrm{\ KB} \approx 18\mathrm{\ TB}` },
            ]} />
            <p>A false positive indicates that a candidate is treated as already seen even though the user may not have swiped on them. At a 0.1% false-positive rate, approximately 1 in 1,000 membership checks can produce this omission. The system should tolerate this as a recall trade-off rather than treating the Bloom filter as authoritative history, because exact swipe history remains the source of truth for undo and audit behavior.</p>
          </section>

          <section>
            <h3>Redis Bloom Filter Operations</h3>
            <p>
              Discovery workers query the member&apos;s Bloom filter during candidate generation as a fast exclusion hint before assembling the deck queue. Because Bloom filters can return false positives, the exact swipe history remains authoritative whenever the business action requires certainty, such as undoing the most recent swipe:
            </p>
            <CodeBlock language="redis" code={bloomFilterRedisCommands} />
          </section>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Profile Boost and Temporary Visibility Mechanics",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>
            Profile Boost allows members to temporarily amplify their exposure within nearby discovery decks. To prevent boosted accounts from degrading organic recommendations, the matchmaking engine inserts boosted profiles into reserved priority slots rather than replacing entire queues. Capping boosted placements to 2 profiles per 200-card deck prevents dense metropolitan feeds from degrading into pay-to-win environments.
          </p>

          <section>
            <h3>Super Like Priority Queue</h3>
            <p>
              Active Super Likes are kept in a recipient-scoped sorted set so deck generation can surface eligible senders ahead of ordinary candidates. Expired or consumed entries are removed during queue assembly.
            </p>
            <CodeBlock language="redis" code={superLikeRedisCommands} />
          </section>

          <section>
            <h3>Boost Activation and Geospatial Indexing</h3>
            <p>
              When a user purchases a 30-minute boost, the service records expiration metadata and indexes the account within the local geohash cell:
            </p>
            <CodeBlock language="redis" code={boostActivationRedis} />
          </section>

          <section>
            <h3>Candidate Mixing and Anti-Abuse Safeguards</h3>
            <p>
              Deck generation interleaves boosted candidates with organic candidates while enforcing rate limits and saturation protections:
            </p>
            <CodeBlock language="yaml" code={boostMixingPolicyYaml} />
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
            <h3>Client API Type Definitions</h3>
            <p>
              RESTful contracts and client interface definitions for discovery deck consumption, swipe decision recording with idempotency keys, and cursor-paginated match synchronization.
            </p>
            <p>
              TypeScript domain interfaces defining card payloads, swipe mutation contracts, match representations, and client methods:
            </p>
            <CodeBlock language="typescript" code={tinderApiSignatures} />
          </section>

          <section>
            <h3>Core Dating and Discovery Endpoints</h3>
            <p>
              RESTful contracts for precomputed discovery deck fetching, immediate swipe decisions, and cursor-paginated match histories:
            </p>

            <h4>Get Discovery Deck</h4>
            <p>
              Fetches the next batch of precomputed candidate profile cards for the authenticated user session:
            </p>
            <CodeBlock language="http" code={discoveryApi} />

            <h4>Submit Swipe Action</h4>
            <p>
              Submits a left pass, right like, or Super Like decision and returns whether an immediate mutual match occurred:
            </p>
            <CodeBlock language="http" code={swipeApi} />

            <h4>Undo Last Swipe</h4>
            <p>
              Reverses the most recent eligible swipe using exact persisted history rather than the Bloom filter. The request uses an idempotency key stored by the API layer so retries return the same durable result. If the swipe has already created a durable match, use a separate unmatch flow rather than silently undoing the match:
            </p>
            <CodeBlock language="http" code={undoApi} />

            <h4>Get Matches</h4>
            <p>
              Retrieves a cursor-paginated list of mutual matches for the authenticated member:
            </p>
            <CodeBlock language="http" code={matchesApi} />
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
            <h3>Relational Storage: Profiles and Matches</h3>
            <p>
              MySQL relational schema storing core member profiles, discovery matching preferences, and canonical mutual match records with uniqueness constraints:
            </p>
            <CodeBlock language="sql" code={pgTinder} />
          </section>

          <section>
            <h3>In-Memory Storage: Geospatial and Swipe State</h3>
            <p>
              Redis data structure definitions for geospatial proximity indexing, fast swipe history filtering, and precomputed discovery deck queues:
            </p>
            <CodeBlock language="yaml" code={redisTinder} />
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
          <section>
            <h3>Resilience and Failure Recovery Matrix</h3>
            <p>
              Mitigation strategies for match consistency hazards, index invalidation, memory footprint expansion, and ranking fairness:
            </p>
            <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
          </section>

          <section>
            <h3>Stale Location Recovery: Relocation Handling</h3>
            <p>
              When a member travels to a new city, cached discovery decks and regional geospatial entries must be refreshed automatically:
            </p>
            <FlowList items={[
              { title: "Initial location", children: "The member resides in New York and receives recommendation decks consisting of New York profiles." },
              { title: "Travel", children: "The member travels to London. Without active invalidation, cached decks continue serving New York profiles." },
              { title: "Fresh coordinates", children: "On application launch in London, the location update service receives fresh GPS coordinates." },
              { title: "Reindex and invalidate", children: "The service removes the user from the previous regional cell, adds the new coordinates, and invalidates the cached deck so generation moves to London." },
            ]} />
            <CodeBlock language="redis" code={staleLocationRedisCommands} />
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
            <h3>Interview Walkthrough</h3>
            <p>
              Structuring the discussion to balance geospatial candidate generation, low latency deck delivery, and atomic match consistency within the target interview timeframe:
            </p>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">
                  Focus on the primary discovery and matching loop before delving into advanced multi region sharding or machine learning ranking models.
                </p>
                <ul className="minute-cut-list">
                  <li>Define the core loop across deck retrieval, swiping, mutual match evaluation, and push notifications (5 min)</li>
                  <li>Architect geospatial discovery using Redis GEO commands within a configurable radius filter (6 min)</li>
                  <li>Precompute and cache each user&apos;s swipe deck in Redis to isolate asynchronous deck generation from synchronous swiping (5 min)</li>
                  <li>Implement atomic mutual match detection using Redis Lua scripts and normalized relational pair constraints (5 min)</li>
                  <li>Explore staff-level extensions including dynamic ranking signals, Super Like queues, and velocity-based anti-spam limits (4 min)</li>
                </ul>
              </li>
              <li>Scope the core interaction loop early by separating discovery deck retrieval, swipe mutations, and mutual match verification using <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link>, noting that each step exhibits distinct read and write latency profiles.</li>
              <li>Anchor geospatial discovery in Redis GEO commands such as <code>GEOADD</code> and <code>GEOSEARCH</code> with a configurable distance boundary, similar to the spatial partitioning principles covered in <Link prefetch={false} href="/system-design/problems/20-proximity-server" className="content-internal-link">Design a Proximity Server</Link>.</li>
              <li>Precompute and cache each user&apos;s candidate swipe deck in Redis, applying strategies from <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link> because regenerating candidate pools on every swipe request degrades latency under high concurrency.</li>
              <li>Persist each swipe idempotently, detect mutual matches using pair-scoped Redis Lua scripts, and commit the canonical match row with a relational uniqueness constraint and durable outbox. Reconcile durable right swipes after Redis loss or process failure.</li>
              <li>Examine the transition from historical Elo scoring to modern machine learning models that estimate match probabilities, referencing the candidate generation and scoring techniques detailed in <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">Design a Recommendation System</Link> while addressing cold-start strategies for new users.</li>
              <li>Distribute profile photographs through object storage paired with <Link prefetch={false} href="/system-design/core-concepts/16-cdn-and-edge-delivery" className="content-internal-link">CDN and Edge Delivery</Link>, ensuring heavy media bytes never touch the primary application tier while structured profile metadata resides in relational database shards.</li>
              <li>Invalidate cached discovery decks when a user changes locations, ensuring stale geospatial indices do not present profiles from previously visited cities.</li>
              <li>Avoid the common pitfall of executing unfiltered geospatial radius queries on every swipe, instead decoupling candidate generation into background workers that maintain precomputed queues and Bloom exclusion filters.</li>
            </ul>
          </section>

          <section>
            <h3>Account Deletion and Data Erasure</h3>
            <p>
              Account deletion must remove the member from regional geospatial indexes, invalidate outstanding discovery decks, revoke active boosts and Super Likes, tombstone or delete durable profile and swipe data according to the retention policy, and purge media from object storage through an asynchronous deletion workflow. Because Bloom filters do not support ordinary per-member deletion, they remain a temporary recall optimization and should expire through bounded bucket rotation while canonical profile eligibility prevents deleted accounts from being served before the filter is retired. Deletion events should be idempotent so retries across regional workers converge on the same erased state.
            </p>
          </section>

          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              Explore how proximity indexes, real time messaging, recommendation pipelines, and distributed caching integrate across dating app architectures:
            </p>
            <ul>
              <li>
                <Link prefetch={false} href="/system-design/problems/20-proximity-server" className="content-internal-link">
                  Design a Proximity Server
                </Link>
                {" "}: Deep dive into Geohash prefixes, QuadTrees, and spatial radius search optimizations.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/07-real-time-chat" className="content-internal-link">
                  Design a Real-Time Chat System
                </Link>
                {" "}: WebSocket connection clusters, message sequencing, and inbox synchronization between matched pairs.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/81-content-moderation-system" className="content-internal-link">
                  Design a Content Moderation System
                </Link>
                {" "}: Automated NSFW photo scanning, profile text safety classifiers, and human review escalation queues.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/problems/48-recommendation-system" className="content-internal-link">
                  Design a Recommendation System
                </Link>
                {" "}: Two-tower embedding generation, approximate nearest neighbor search, and multi-factor ranking pipelines.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/05-consistent-hashing" className="content-internal-link">
                  Consistent Hashing
                </Link>
                {" "}: Bounded-load hash rings for sharding in-memory deck queues and regional geospatial indices.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">
                  Caching Patterns and Invalidation
                </Link>
                {" "}: Cache-aside patterns, proactive invalidation on travel events, and TTL strategies for profile decks.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/06-sql-vs-nosql" className="content-internal-link">
                  SQL vs NoSQL
                </Link>
                {" "}: Strict ACID guarantees for mutual match pairs vs wide-column append only stores for swipe activity logs.
              </li>
              <li>
                <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">
                  System Design Interview Patterns
                </Link>
                {" "}: Structuring scoping discussions, balancing read vs write workloads, and communicating engineering trade-offs.
              </li>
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
            <h3>Elo Rating vs Machine Learning Recommendation</h3>
            <p>
              Trade-offs between single-dimensional competitive scoring and multi-feature predictive models for candidate generation:
            </p>
            <CodeBlock language="yaml" code={rankingTradeoffYaml} />
          </section>

          <section>
            <h3>Geospatial Indexing: Redis Geohash, Uber H3, and PostGIS GiST</h3>
            <p>
              Comparing coordinate indexing models across latency, spatial distortion, query flexibility, and operational overhead:
            </p>
            <CodeBlock language="yaml" code={spatialIndexTradeoffYaml} />
          </section>
        </div>
      ),
    },
  ],
};
