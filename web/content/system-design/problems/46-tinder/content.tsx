import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";
import { architectureAscii } from "./ascii";
import { AsciiDiagram } from "@/components/ascii-diagram";

const capacityRows = [
  { metric: "DAU", calculation: "Given", value: "25M" },
  { metric: "Swipes / day", calculation: "Given", value: "2B" },
  { metric: "Swipes / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "~23K (peak 100K)" },
  { metric: "Matches / day", calculation: "Given", value: "30M" },
  { metric: "Avg profiles in deck", calculation: "Given", value: "200/session" },
  { metric: "Profile size", calculation: "Given", value: "5 KB (metadata) + 5 MB (photos)" },
  { metric: "Geo-query fan-out", calculation: "Given", value: "~10K profiles per 50 km radius in dense city" },
];

const discoveryApi = `GET /api/v1/discovery?count=20
→ 200 OK
{ "profiles": [
    { "user_id": "u-uuid", "name": "Alice", "age": 28,
      "photos": ["url1", "url2"], "bio": "Love hiking...",
      "distance_km": 5.2, "common_interests": ["hiking", "photography"] },
    ...
]}`;

const swipeApi = `POST /api/v1/swipes
{ "target_user_id": "u-uuid", "action": "right" }
→ 200 OK { "match": true, "match_id": "m-uuid" }  // or "match": false`;

const matchesApi = `GET /api/v1/matches?cursor={last_match_id}&limit=20
→ 200 OK { "matches": [{ "match_id": "m-uuid", "user": {...}, "matched_at": "..." }] }`;

const pgTinder = `CREATE TABLE users (
    user_id         BIGINT PRIMARY KEY AUTO_INCREMENT,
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
    user_id         BIGINT PRIMARY KEY,
    gender_pref     SET('M','F','NB'),
    age_min         TINYINT,
    age_max         TINYINT,
    distance_km     SMALLINT DEFAULT 50,
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE TABLE matches (
    match_id        BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id_1       BIGINT,
    user_id_2       BIGINT,
    matched_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY (user_id_1, user_id_2),
    INDEX idx_user1 (user_id_1, matched_at DESC),
    INDEX idx_user2 (user_id_2, matched_at DESC)
);`;

const redisTinder = `# Geospatial index for proximity queries
Key:    users:geo
Type:   GeoSet
Ops:    GEOADD users:geo {lng} {lat} {user_id}
Query:  GEORADIUS users:geo {lng} {lat} 50 km COUNT 10000

# Swipe history (who has this user swiped on?)
Key:    swiped:{user_id}
Type:   SET (all swiped user_ids — left or right)
Purpose: Filter already-seen profiles from discovery

# Right-swipe tracking (for match detection)
Key:    swiped_right:{user_id}
Type:   SET (user_ids this user swiped right on)

# Pre-computed discovery deck
Key:    deck:{user_id}
Type:   LIST (ordered user_ids for next swipe session)
TTL:    1 hour`;

const ftRows = [
  { concern: "Match consistency", solution: "Redis Lua script ensures atomic check-and-set for mutual match" },
  { concern: "Location staleness", solution: "Update location only when app is in foreground; TTL of 24 hours" },
  { concern: "Swipe history too large", solution: "Bloom filter for 'already swiped' check (false positive = user re-shown, not harmful)" },
  { concern: "Redis GeoSet loss", solution: "Rebuild from MySQL user locations on startup" },
  { concern: "Unfair ranking", solution: "Elo score decay for inactive users; reset periodically" },
];



const commonApiErrors = buildApiErrorsForProblem("46-tinder");
export const content: ProblemContent = {
  slug: "46-tinder",
  title: "Design Tinder (Matching System)",
  order: 46,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Profile creation</strong>: Photos, bio, age, gender, preferences (age range, distance, gender)</li>
          <li><strong>Discovery (Swiping)</strong>: Show nearby profiles one at a time; user swipes right (like) or left (pass)</li>
          <li><strong>Matching</strong>: When both users swipe right on each other → MATCH → enable chat</li>
          <li><strong>Geo-based discovery</strong>: Only show users within configured radius (e.g., 50 km)</li>
          <li><strong>Chat</strong>: Matched users can text message each other</li>
          <li><strong>Super Like</strong>: Special like that notifies the other user immediately</li>
          <li><strong>Undo</strong>: Undo last swipe (premium feature)</li>
          <li><strong>Boost</strong>: Temporarily increase visibility (premium)</li>
          <li><strong>Block/Report</strong>: Safety features</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Swipe deck loads in &lt; 200 ms</li>
          <li><strong>Geo-Accuracy</strong>: Distance calculation accurate within 1 km</li>
          <li><strong>Consistency</strong>: Mutual match must be EXACTLY consistent (no one-sided matches)</li>
          <li><strong>Scalability</strong>: 75M+ MAU, 2B+ swipes/day</li>
          <li><strong>Privacy</strong>: Location never exposed to other users (only distance shown)</li>
          <li><strong>Freshness</strong>: New users/profile updates reflected in discovery within minutes</li>
        </ul>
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
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: <AsciiDiagram diagram={architectureAscii} />,
    },
    {
      type: "component-deep-dive",
      title: "Mutual Match — Atomic Lua Script",
      icon: "⇌",
      content: (
        <CodeBlock code={`Problem: Simultaneous mutual swipe → Double Match
A swipes right on B at T=0.000, B swipes right on A at T=0.001
Without protection: Both check → both see no prior right-swipe → 
both record → both detect match → TWO match records.

Solution: Redis Lua script (atomic, single-threaded):
  local already_liked = redis.call('SISMEMBER', 'swiped_right:'..B, A)
  redis.call('SADD', 'swiped_right:'..A, B)
  if already_liked == 1 then
    return 1  -- MATCH
  end
  return 0  -- no match yet

Match record written to MySQL idempotently:
  INSERT IGNORE INTO matches (user_id_1, user_id_2) VALUES (min(A,B), max(A,B))
  Always store (smaller_id, larger_id) → prevents duplicate match records.`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Already-Swiped Tracking — Bloom Filter",
      icon: "⇌",
      content: (
        <CodeBlock code={`Problem: User has swiped on 50K profiles over 6 months.
  swiped:{user_id} SET in Redis = 50K × 16 bytes = 800 KB per user
  200M users × 800 KB = 160 TB just for swipe dedup → TOO EXPENSIVE

Bloom filter approach ⭐:
  BF per user: 50K entries, 0.1% false positive rate → 72 KB per user
  200M users × 72 KB = 14 TB → 10× reduction

  False positive impact: BF says "already swiped" but actually not →
    User never sees that profile → missed opportunity, but harmless
    At 0.1% rate → 1 in 1000 profiles incorrectly filtered → acceptable

  Implementation:
    BF.ADD swiped_bf:{user_id} {target_user_id}
    BF.EXISTS swiped_bf:{user_id} {candidate_id}
    → If exists → filter out from deck
    → If not exists → show in deck (guaranteed correct)

  Cassandra stores exact swipe history for auditing / undo feature.
  Bloom filter is a READ optimization, not the source of truth.`} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Profile Boost — Temporary Visibility Increase",
      icon: "⇌",
      content: (
        <CodeBlock code={`Premium feature: "Boost" places your profile at the top of nearby users' decks

Implementation:
  On boost activation:
    SET boost:{user_id} {expiry_timestamp} EX 1800  (30-minute boost)
    ZADD boosted_users:{geohash_prefix} {score=999} {user_id}

  During deck generation for nearby users:
    1. First: pull boosted users in this geo area (ZREVRANGE boosted_users:...)
    2. Then: normal ranked candidates
    3. Mix: 1 boosted profile per 5 normal profiles
    
  Revenue model: ~$5 per boost → at 10M boosts/month = $50M/month
  
  Anti-abuse: Max 1 boost per 12 hours, no stacking.
  Fairness: If too many boosts in one area → dilute effect (each boost gets
  fewer guaranteed views → prevents boost-only decks)`} />
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <>
          <h4>Get Discovery Deck</h4>
          <CodeBlock code={discoveryApi} />
          <h4>Swipe</h4>
          <CodeBlock code={swipeApi} />
          <h4>Get Matches</h4>
          <CodeBlock code={matchesApi} />
        </>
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
        <>
          <h4>MySQL: Core Data</h4>
          <CodeBlock code={pgTinder} />
          <h4>Redis: Location &amp; Swipe State</h4>
          <CodeBlock code={redisTinder} />
        </>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <>
          <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
          <h4>Stale Location: User Moves to New City</h4>
          <CodeBlock code={`Alice was in New York → Tinder shows NY profiles
Alice flies to London → still showing NY profiles!

Solution: Update location on app open + every 30 minutes while active
  GEOADD users:geo {new_lng} {new_lat} {user_id}
  Invalidate cached deck: DEL deck:{user_id}
  → Next swipe request regenerates deck with London profiles`} />
        </>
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
            <ul>
              <li>Scope the core loop first: fetch deck → swipe → check mutual match — each step has different read/write characteristics.</li>
              <li>Center geospatial discovery on Redis GEO commands (<code>GEOADD</code>, <code>GEORADIUS</code>) with a configurable radius filter before ranking.</li>
              <li>Precompute and cache each user's swipe deck in Redis — regenerating candidates on every swipe request is too slow at scale.</li>
              <li>Detect mutual matches with atomic Redis operations or a Contention pattern on the ordered user pair to prevent duplicate match records.</li>
              <li>Discuss ranking evolution: simple Elo (deprecated) vs ML-based P(mutual match) — mention cold-start handling for new users.</li>
              <li>Store photos on object storage behind CDN and Edge Delivery; profile metadata stays in a relational DB.</li>
              <li>Invalidate the cached deck when location changes — stale geo data shows profiles from the wrong city.</li>
              <li>Common pitfall: querying all users within radius on every swipe without a pre-built candidate pool and exclusion set.</li>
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
        <>
          <h4>Elo Score vs ML Ranking</h4>
          <CodeBlock code={`Elo Score (Tinder's original approach):
  Each user has an Elo rating (like chess)
  If a high-Elo user swipes right on you → your Elo increases more
  If a low-Elo user swipes left → less impact
  Show users with similar Elo scores to each other
  
  ✓ Simple, computationally cheap
  ✗ Reduces to "attractiveness ranking" → ethical concerns
  ✗ New users with no swipe data → cold start
  ✗ Doesn't account for individual preferences
  
  Tinder deprecated Elo in 2019.

ML-based scoring ⭐ (current approach):
  Features: profile completeness, photo quality, bio length,
            shared interests, response rate in chat, activity level
  Model: predicts P(mutual match) for each pair
  
  ✓ Considers compatibility, not just attractiveness
  ✓ Handles cold start (content-based features for new users)
  ✗ More compute-intensive (inference per candidate pair)
  ✗ Feedback loop: model trained on past matches → may reinforce biases`} />
          <h4>Geohash vs H3 vs R-tree for Proximity</h4>
          <CodeBlock code={`Redis GeoSet (Geohash internally) ⭐:
  GEORADIUS: find all users within radius
  ✓ Built into Redis, zero additional infrastructure
  ✓ Fast: O(N) where N = users in the area
  ✗ Accuracy decreases near poles (Geohash distortion)
  ✗ No polygon queries (only radius)

H3 (Uber's hexagonal grid):
  ✓ Uniform cell sizes worldwide (no pole distortion)
  ✓ Hierarchical (zoom levels for different granularities)
  ✗ Not built into Redis (application-level conversion needed)

PostGIS / R-tree:
  ✓ Arbitrary polygon queries
  ✓ Most accurate spatial operations
  ✗ Slower than Redis for simple proximity
  ✗ Harder to scale horizontally`} />
        </>
      ),
    },
  ],
};
