import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Hotels", calculation: "Given", value: "1M" },
  { metric: "Rooms (total)", calculation: "Given", value: "50M" },
  { metric: "Bookable room-nights (next 365 days)", calculation: "Given", value: "18.25B" },
  { metric: "Searches / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
  { metric: "Bookings / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "5K" },
  { metric: "Peak (holiday season)", calculation: "Given", value: "5× normal" },
];

const searchFlow = `1. User searches "NYC, Dec 20-25, 2 guests"
2. Search Service queries Elasticsearch (geo + filters)
3. For top 50 results: check room_inventory in Redis cache
   (fallback to PostgreSQL for cache miss)
4. Pricing Service computes dynamic price per hotel per night
5. Return sorted results (by price, rating, or relevance)`;

const bookingFlow = `1. User selects hotel + room type + dates
2. Booking Service: BEGIN PostgreSQL transaction
3. SELECT ... FOR UPDATE on room-night inventory rows
4. Check availability for ALL dates in range
5. Decrement booked_rooms for each room-night
6. Create reservation (status=PENDING)
7. COMMIT
8. Payment Service charges card
9. Update reservation status=CONFIRMED
10. Notification Service sends confirmation email`;

const inventoryModel = `Unlike ticketing where each seat is unique:
  Hotels have POOLED inventory: "5 Deluxe King rooms available on Dec 20"

Room-Night Inventory:
  hotel_id + room_type + date → available_count

  Hotel ABC, Deluxe King:
  Dec 20: 5 available (of 10 total)
  Dec 21: 3 available
  Dec 22: 0 available ? SOLD OUT
  Dec 23: 7 available

Booking "Dec 20-23" requires ALL 4 nights to have availability
  → Atomic decrement across all 4 dates in one transaction`;

const overbookingStrategy = `Airlines/Hotels intentionally overbook by 5-10% (data-driven):
  10 rooms, sell 11 reservations
  Historical no-show rate: 15% → expect 1-2 no-shows
  If all 11 show up → "walk" lowest-priority guest to partner hotel

Implementation:
  available_count can go negative (to overbooking limit)
  overbooking_limit = total_rooms × overbooking_factor (e.g., 1.1)
  
  Decision: ML model predicts no-show probability per booking
  - Business traveler, booked recently: low no-show risk
  - Leisure, booked 6 months ago, no prepayment: high no-show risk`;

const pgSchema = `CREATE TABLE room_inventory (
    hotel_id     UUID, room_type TEXT, date DATE,
    total_rooms  INT, booked_rooms INT, overbooking_limit INT,
    price_cents  INT,
    PRIMARY KEY (hotel_id, room_type, date)
);

CREATE TABLE reservations (
    reservation_id UUID PRIMARY KEY,
    hotel_id UUID, room_type TEXT,
    guest_id UUID, checkin DATE, checkout DATE,
    status TEXT,  -- PENDING|CONFIRMED|CANCELLED|CHECKED_IN|COMPLETED
    total_price_cents INT, payment_id UUID,
    cancellation_policy TEXT,
    created_at TIMESTAMPTZ
);`;

const bookingTransaction = `BEGIN;
-- Lock all room-night rows for the date range
SELECT booked_rooms, total_rooms, overbooking_limit
FROM room_inventory
WHERE hotel_id = $1 AND room_type = $2 AND date BETWEEN $3 AND $4
FOR UPDATE;

-- Check ALL dates have availability
-- If any date has booked_rooms >= overbooking_limit → ROLLBACK

UPDATE room_inventory SET booked_rooms = booked_rooms + 1
WHERE hotel_id = $1 AND room_type = $2 AND date BETWEEN $3 AND $4;

INSERT INTO reservations (...) VALUES (...);
COMMIT;`;

const shardingStrategy = `Shard by hotel_id:
  room_inventory: Shard key = hotel_id
  Booking transaction: hits ONE shard (single-shard ACID transaction)
  1M hotels / 16 shards = ~62,500 hotels per shard
  
  Within each shard: partition room_inventory by date range
    PARTITION BY RANGE (date), 1 month per partition

Search (cross-shard):
  Step 1: Elasticsearch returns matching hotels (not sharded by hotel)
  Step 2: Group hotels by shard → fan-out availability queries
  Step 3: Merge results → return to client with prices

Optimization: Redis cache per hotel with availability bitmap
  Key: avail:{hotel_id}:{room_type}:{month}
  Value: bitmask (1 bit per day, 1=available, 0=booked)`;

const vsTicketing = `Ticketing: Each seat is unique → seat-level locking
Hotel: Pooled inventory → count-based → simpler locking
Ticketing: One event, one time → no date-range complexity
Hotel: Multi-night stays → must lock ALL dates atomically
Ticketing: No overbooking (each seat is physical)
Hotel: Controlled overbooking is standard industry practice`;

const searchStaleness = `Problem: Search shows "5 rooms available" → user clicks → booking fails

Option 1: Real-time availability on every search result
  → 50K searches/sec × 50 hotels = 2.5M DB queries/sec → DB dies

Option 2: Cached availability with staleness ?
  Redis bitmap per hotel, refreshed every 30 seconds
  Final check at booking time (authoritative DB with FOR UPDATE)
  Acceptable UX: < 1% of booking attempts fail due to staleness

Option 3: Pessimistic display (show fewer rooms than available)
  Cache shows "available" only if real availability > 2`;



const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "96-hotel-booking-system",
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Booking.com","Expedia","Airbnb","TripAdvisor"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga","07-cap-theorem-and-consistency-models","31-system-design-interview-patterns","06-sql-vs-nosql"],
  seniorDepth: {
  "slug": "96-hotel-booking-system",
  "targetLevel": "staff",
  "preamble": {
    "prompt": "Design Hotel Booking System.",
    "clarifyingQuestions": [
      {
        "question": "Which of these is highest priority: Variant of ticketing, Room availability calendar, Overbooking policy?",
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
      "Variant of ticketing",
      "Room availability calendar",
      "Overbooking policy",
      "Cancellation",
      "Price optimization",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Flight and travel package bundling",
      "Property management / housekeeping systems",
      "Revenue-management ML model internals"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for hotel booking system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "How would you design Variant of ticketing?",
      "answer": "Variant of ticketing: inventory as room-night units. Hold with TTL during checkout; row lock or Redis on confirm. Controlled overbooking with walk policy. Cancellation rules in policy table.",
      "level": "senior"
    },
    {
      "question": "How would you design room availability calendar?",
      "answer": "room availability calendar: inventory as room-night units. Hold with TTL during checkout; row lock or Redis on confirm. Controlled overbooking with walk policy. Cancellation rules in policy table.",
      "level": "senior"
    },
    {
      "question": "How would you design overbooking policy?",
      "answer": "overbooking policy: inventory as room-night units. Hold with TTL during checkout; row lock or Redis on confirm. Controlled overbooking with walk policy. Cancellation rules in policy table.",
      "level": "senior"
    },
    {
      "question": "How would you design cancellation?",
      "answer": "cancellation: When designing cancellation in hotel booking system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare cancellation to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "How would you design price optimization?",
      "answer": "price optimization: When designing price optimization in hotel booking system, open with the user-facing invariant it protects and which service owns it. Describe the persistence or state model, how it behaves at 10× traffic, and the first metric you'd alert on. Compare price optimization to one simpler alternative and name the scenario where that alternative breaks. Close with a concrete number from your capacity table.",
      "level": "staff"
    },
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core hotel booking system flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Hotel Booking System",
  order: 96,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Search hotels</strong> by location, dates, guests, price range, amenities, star rating</li>
          <li><strong>View room types</strong>, photos, reviews, availability calendar</li>
          <li><strong>Book room(s)</strong>: select dates → reserve → pay → confirm</li>
          <li><strong>Overbooking management</strong>: controlled overbooking with walking policy</li>
          <li><strong>Cancellation</strong> with policy enforcement (free cancel before X days)</li>
          <li><strong>Price management</strong>: dynamic pricing based on demand, season, events</li>
          <li><strong>Loyalty program</strong>: points accrual and redemption</li>
          <li><strong>Calendar-based inventory</strong> (each room-night is a separate unit)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Consistency</strong>: No double-booking of the same room-night</li>
          <li><strong>High Availability</strong>: 99.99%: booking failures = lost revenue</li>
          <li><strong>Low Latency</strong>: Search &lt; 200ms, booking &lt; 2s</li>
          <li><strong>Scalability</strong>: 1M+ hotels, 100M+ room-nights of inventory</li>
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
            <h3>Search Service + Elasticsearch</h3>
            <p>Geo queries (bounding box), full-text (hotel name, description), faceted filtering (star rating, amenities, price range). Search flow: ES returns matching hotels → Availability Service validates inventory → Pricing Service computes price → Return sorted results.</p>
          </section>

          <section>
            <h3>Booking Service: Critical Path</h3>
            <p>PostgreSQL ACID with SELECT FOR UPDATE prevents double-booking. Hold-and-confirm pattern: reserve (PENDING, 15-min TTL) ? charge payment ? confirm (CONFIRMED). Multi-night atomicity: must lock ALL room-night rows in date range.</p>
          </section>

          <section>
            <h3>Pricing Service</h3>
            <p>Dynamic pricing: Base price × demand_multiplier × season_factor × day_of_week_factor. Demand signals: booking velocity, search volume, competitor rates, inventory remaining percentage. Rate parity: centralized pricing source.</p>
          </section>

          <section>
            <h3>Calendar-Based Inventory Model</h3>
            <CodeBlock language="text" code={inventoryModel} />
          </section>

          <section>
            <h3>Overbooking Strategy</h3>
            <CodeBlock language="text" code={overbookingStrategy} />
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
            <CodeBlock language="http" code={`GET  /api/hotels/search?location=NYC&checkin=2026-12-20&checkout=2026-12-25&guests=2
POST /api/bookings          → {hotel_id, room_type, checkin, checkout, guest_info, payment}
GET  /api/bookings/{id}     → Booking details
DELETE /api/bookings/{id}   → Cancel
GET  /api/hotels/{id}/availability → start=...&end=...`} />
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
            <h3>PostgreSQL</h3>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Booking Transaction: Race Condition Prevention</h3>
            <CodeBlock language="sql" code={bookingTransaction} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ul>
          <li><strong>Payment failure after inventory reserved</strong>: Hold for 15 min → auto-release if unpaid</li>
          <li><strong>Double-booking prevention</strong>: SELECT FOR UPDATE + transaction isolation</li>
          <li><strong>Search-to-book staleness</strong>: Availability shown may be stale by seconds → final check at booking time</li>
          <li><strong>Rate parity</strong>: Price must be consistent across OTAs → centralized pricing service</li>
        </ul>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <CodeBlock language="text" code={vsTicketing} />
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Pooled inventory model: guests book a room TYPE (Deluxe King × 3 nights), not a specific room — assign the physical room at check-in.</li>
              <li>Controlled overbooking with no-show prediction — airlines do this; cap the ratio and reconcile with walk-in/no-show data daily.</li>
              <li>Atomic booking via <code>SELECT FOR UPDATE</code> on <code>room_inventory</code> rows for the date range — prevents double-booking under concurrent requests.</li>
              <li>Search shows eventually consistent availability; final atomic inventory check happens at booking time — search index is not the source of truth.</li>
              <li>Payment authorization hold with 15-minute TTL — auto-release inventory if checkout is abandoned.</li>
              <li>Rate parity across OTAs requires a centralized pricing service — same room must show the same price everywhere.</li>
              <li>Common pitfall: decrementing inventory in the search index at query time — race conditions between search and book cause double-bookings.</li>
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
            <h3>Scalability: Sharding Strategy</h3>
            <CodeBlock language="text" code={shardingStrategy} />
          </section>

          <section>
            <h3>Race Condition: Isolation Levels</h3>
            <p>READ COMMITTED + FOR UPDATE is sufficient since room_inventory rows are pre-created. No INSERTs during booking: only UPDATEs. SERIALIZABLE not needed.</p>
          </section>

          <section>
            <h3>Pooled Inventory vs Named-Room Assignment</h3>
            <p>Pooled: "5 Deluxe King rooms available": any of the 5 rooms. Simpler booking logic, flexible. Named: Room 401 tracked individually. Industry practice: Pooled inventory for booking, named assignment at check-in. Exception: luxury hotels sell specific rooms.</p>
          </section>

          <section>
            <h3>Eager Payment vs Lazy Payment</h3>
            <p>Hybrid (industry standard): Authorization hold at booking ? validates card. No-show fee: charge 1 night if guest doesn't cancel. Non-refundable rate: charge immediately (lower price, no cancellation).</p>
          </section>

          <section>
            <h3>Search Staleness vs Real-Time Availability</h3>
            <CodeBlock language="text" code={searchStaleness} />
          </section>
        </div>
      ),
    },
  ],
};
