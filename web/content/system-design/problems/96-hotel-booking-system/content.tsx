import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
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
  { metric: "Peak (holiday season)", calculation: "Given", value: "5x normal" },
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
  Dec 22: 0 available (SOLD OUT)
  Dec 23: 7 available

Booking "Dec 20-23" requires ALL 4 nights to have availability
  → Atomic decrement across all 4 dates in one transaction`;

const overbookingStrategy = `Airlines/Hotels intentionally overbook by 5-10% (data-driven):
  10 rooms, sell 11 reservations
  Historical no-show rate: 15% → expect 1-2 no-shows
  If all 11 show up → "walk" lowest-priority guest to partner hotel

Implementation:
  available_count can go negative (to overbooking limit)
  overbooking_limit = total_rooms x overbooking_factor (e.g., 1.1)
  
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
  → 50K searches/sec x 50 hotels = 2.5M DB queries/sec → DB dies

Option 2: Cached availability with staleness (Recommended)
  Redis bitmap per hotel, refreshed every 30 seconds
  Final check at booking time (authoritative DB with FOR UPDATE)
  Acceptable UX: < 1% of booking attempts fail due to staleness

Option 3: Pessimistic display (show fewer rooms than available)
  Cache shows "available" only if real availability > 2`;



const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "96-hotel-booking-system",
  quickCard: {
    kind: "hld",
    archetype: "A ticketing variant where inventory is a pooled count per room-night and a stay spans many nights, so the booking must lock a whole date range atomically.",
    decisions: [
      { choice: "Pooled inventory keyed by hotel, room type and date", why: "Guests book a type such as Deluxe King, so locking is count-based and the room is assigned at check-in." },
      { choice: "`SELECT FOR UPDATE` on every room-night row in the stay", why: "One PostgreSQL transaction either decrements all nights or rolls back, so no partial stay is ever booked." },
      { choice: "READ COMMITTED with row locks, not SERIALIZABLE", why: "Inventory rows are pre-created, so booking only issues UPDATEs and phantom inserts cannot occur." },
      { choice: "Shard inventory by `hotel_id`", why: "A booking touches one shard and stays a single-shard ACID transaction, with monthly date partitions inside each shard." },
      { choice: "Search from Elasticsearch plus a Redis availability bitmap", why: "Live checks would mean 2.5M database queries per second. A 30-second stale bitmap is fixed by a final locked check." },
    ],
    numbers: [
      { label: "searches per second", value: "50K" },
      { label: "bookings per second", value: "5K" },
      { label: "bookable room-nights, next 365 days", value: "18.25B" },
      { label: "holiday season peak", value: "5x normal" },
    ],
    failures: [
      { what: "Search shows rooms available but the booking fails", fix: "Refresh the bitmap every 30 seconds, invalidate on booking or cancel, and always run the authoritative locked check at booking time." },
      { what: "Payment is captured but the inventory decrement fails", fix: "Saga pattern refunds on inventory failure, booking retries are idempotent, and a reconciliation job sweeps the leftovers." },
      { what: "Row locks pile up on a popular hotel at holiday peak", fix: "Partition inventory by hotel and date, retry with optimistic locking, queue requests per hotel, and alert above 5% retries." },
    ],
    followUps: [
      "Two guests book Dec 20 to 23 and Dec 22 to 25. How do the locks interact?",
      "How do you set the overbooking limit, and what happens when every guest shows up?",
      "How does a cancellation release inventory under free and non-refundable policies?",
    ],
  },
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Booking.com", "Expedia", "Airbnb", "TripAdvisor"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns", "06-sql-vs-nosql"],
  seniorDepth: {
    "slug": "96-hotel-booking-system",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Room-night inventory. Hold with 15-min TTL at checkout. Row lock on confirm.",
      "arch50": "1M hotels, 50K searches/sec, 5K bookings/sec. 18.25B bookable room-nights.",
      "arch75": "Controlled overbooking, cancellation policies, dynamic pricing, peak 5x holiday surge."
    },
    "preamble": {
      "prompt": "Design a hotel booking system for 1M hotels with 50K searches/sec, 5K bookings/sec (25K peak during holidays), and 18.25B bookable room-nights with inventory holds and overbooking policies.",
      "clarifyingQuestions": [
        { "question": "Inventory model: room-night units or physical room assignment at check-in?", "why": "Room-night is simpler (18.25B units); physical assignment deferred to hotel PMS." },
        { "question": "Hold duration during checkout: 10 min or 30 min?", "why": "Longer hold reduces double-booking risk but locks inventory from other searchers." },
        { "question": "Overbooking allowed? What's the walk policy?", "why": "Airlines overbook 5-15%; hotels walk guests to comparable property + compensation." },
        { "question": "Cancellation policy: free cancellation until when?", "why": "Flexible vs non-refundable affects inventory release timing and revenue." }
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
        "Standard reliability target 99.9% to 99.99% unless problem implies higher (payments, booking)",
        "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
      ]
    },
    "probes": [
      { "question": "How does hotel inventory differ from ticketing, and when is overbooking acceptable?", "answer": "Invariant: a confirmed booking guarantees a room. Inventory consists of room-night units (hotel_id, room_type, date). Unlike ticketing where each seat is unique with zero overbooking, hotels allow 5-10% overbooking based on historical no-show data. Booking decrements an availability counter. Holds during checkout use Redis SET hold:{hotel}:{type}:{date} EX 900 (15 minutes). Confirmation requires an atomic decrement in PostgreSQL with row locking. The system supports 5K bookings/sec (25K peak) and enforces idempotency via client_request_id.", "level": "senior" },
      { "question": "How would you design room availability calendar?", "answer": "Invariant: search results reflect real-time availability. Bitmap or counter per (hotel, room_type, date) for 365 days. 18.25B bookable room-nights across 1M hotels. Search: Elasticsearch geo + filter by date range + availability > 0. Hot hotels cached in Redis. 50K searches/sec.", "level": "senior" },
      { "question": "How would you design overbooking policy?", "answer": "Invariant: hotel revenue maximized without excessive walks. Allow 5-10% overbooking based on historical no-show rate per hotel. Track: confirmed - checked_in = expected_no_shows. Walk policy: relocate to comparable hotel + 1 night free + transport. Alert when overbooking exceeds historical no-show rate.", "level": "senior" },
      { "question": "How would you design cancellation?", "answer": "Invariant: cancelled rooms return to inventory immediately (or per policy). Free cancel until 24h before check-in → increment availability. Non-refundable → no inventory return. Partial refund tiers in policy table. Async: release hold on payment timeout. At 5K bookings/sec, ~10% cancel rate = 500 releases/sec.", "level": "staff" },
      { "question": "How would you design price optimization?", "answer": "Invariant: prices reflect demand without manual intervention. Dynamic pricing: base_rate x demand_multiplier (occupancy > 80% → 1.5x). Last-minute discount: < 24h and occupancy < 50% → 0.8x. Competitor price monitoring. ML model predicts optimal price per room-night. Revenue management separate from booking path (async update).", "level": "staff" },
      { "question": "What is the first thing that breaks as traffic grows 10x?", "answer": "Inventory row lock contention on popular hotels during holiday peak: 25K bookings/sec on NYC hotels causes serializable transaction retries. Mitigation: partition inventory by (hotel_id, date), implement optimistic locking with retries, and queue booking requests per hotel. Alert on booking retry rates > 5%.", "level": "senior" }
    ],
    "evolution": [
      { "phase": "Phase 1: Basic booking", "description": "PostgreSQL inventory, simple search, manual holds. Single region.", "components": ["PostgreSQL room-nights", "Basic search API", "15-min hold in Redis"], "trigger": "50K searches/sec or holiday peak double-bookings" },
      { "phase": "Phase 2: Scale search and book", "description": "Elasticsearch geo search, atomic inventory, overbooking policy. 5K bookings/sec.", "components": ["Elasticsearch", "Atomic inventory decrement", "Overbooking engine", "Cancellation service"], "trigger": "Peak 5x surge during holidays causes lock contention" },
      { "phase": "Phase 3: Revenue optimization", "description": "Dynamic pricing, demand forecasting, walk policy automation. 1M hotels.", "components": ["ML pricing engine", "Demand forecasting", "Walk policy automation", "Multi-region inventory"], "trigger": "Revenue per room-night below competitor benchmarks" }
    ],
    "operational": {
      "slos": [
        { "metric": "Search latency p99", "target": "< 200ms", "rationale": "50K searches/sec; users compare multiple hotels" },
        { "metric": "Booking confirmation latency p99", "target": "< 2 seconds", "rationale": "5K bookings/sec; includes payment authorization" },
        { "metric": "Double-booking rate", "target": "0%", "rationale": "Inventory invariant: atomic decrement prevents oversell" },
        { "metric": "Hold-to-confirm conversion", "target": "> 60%", "rationale": "15-min hold; low conversion means inventory locked unnecessarily" }
      ],
      "incidents": [
        { "scenario": "Double-booking on popular hotel during peak", "detection": "Two confirmed bookings for same room-night; customer complaint", "mitigation": "Immediate walk policy activation; upgrade or relocate; root cause: lock timeout → switch to serializable isolation" },
        { "scenario": "Stale availability in search results", "detection": "Booking fails after search showed available; conversion drops", "mitigation": "Invalidate search cache on booking/cancel; reduce cache TTL to 30s for hot hotels" },
        { "scenario": "Payment succeeds but booking fails", "detection": "Payment captured but inventory decrement failed", "mitigation": "Saga pattern: refund on inventory failure; idempotent booking retry; reconciliation job" }
      ],
      "costDrivers": ["Elasticsearch cluster (1M hotels indexed)", "Redis hold storage (peak concurrent holds)", "PostgreSQL inventory (18.25B room-night rows)", "Payment processing fees"],
      "multiRegion": "Search served from regional Elasticsearch replicas. Inventory authoritative in primary region per hotel geography. Cross-region booking rare; route to hotel's region."
    }
  },
  title: "Design a Hotel Booking System",
  order: 96,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether dynamic pricing and controlled overbooking are in scope, because they change the architecture significantly. Hotel booking lives or dies on inventory correctness, so clarify double-booking prevention and cancellation policy before listing search filters.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will stress-test consistency above all else, because zero double-booking is the invariant they will prioritize before search latency. They will also probe holiday peak surge (5x normal) and how you handle stale search results vs authoritative inventory at booking time.</p>
          <ul>
            <li><strong>Consistency</strong>: No double-booking of the same room-night</li>
            <li><strong>High Availability</strong>: 99.99%: booking failures = lost revenue</li>
            <li><strong>Low Latency</strong>: Search &lt; 200ms, booking &lt; 2s</li>
            <li><strong>Scalability</strong>: 1M+ hotels, 100M+ room-nights of inventory</li>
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
          <p>Room-night inventory is your primary storage driver, as 100M hotels x 365 days x room types scales rapidly. Search QPS and booking peak (holiday weekends) determine how much you can cache vs validate live.</p>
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
          <p>In the interview, split search from booking because they operate under different consistency models. Elasticsearch finds candidate hotels by geo and filters, while the inventory service maintains authoritative truth on whether dates from Dec 20 to Dec 25 remain available.</p>
          <p>The booking path is transactional: hold with a 15-minute TTL in Redis, charge payment, then atomically confirm with SELECT FOR UPDATE on every room-night row in the date range. Multi-night stays must lock all nights or roll back entirely.</p>
          <p>Pricing and overbooking sit off the critical path: dynamic rates update asynchronously, and controlled overbooking is a revenue optimization layered on top of the inventory invariant, rather than a substitute for it.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask whether search can show slightly stale availability, because accepting under 1% booking failures from cache lag avoids 2.5M live database queries per second at 50K searches.</p>
          </div>
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <p>Walk through the hold-and-confirm pattern: reserve with a 15-minute TTL, charge payment, and atomically confirm. Multi-night bookings must lock every room-night row in the date range, rolling back the entire reservation on any partial failure.</p>
          <section>
            <h3>Search Service and Elasticsearch</h3>
            <p>Search is read-heavy and cacheable; begin here because it is the user entry point, while making clear that Elasticsearch is not the source of truth for availability.</p>
            <p>The Search Service evaluates bounding-box geo queries, full-text hotel name queries, and faceted filters (star rating, amenities, price range). Elasticsearch returns candidate hotels, the Availability Service validates inventory against Redis, the Pricing Service computes dynamic rates, and the service returns sorted results.</p>
          </section>

          <section>
            <h3>Booking Service: Critical Path</h3>
            <p>The booking service requires careful scrutiny: pessimistic row locks and multi-night atomicity separate a passing design from a staff-level solution.</p>
            <p>PostgreSQL ACID transactions with <code>SELECT FOR UPDATE</code> prevent double-booking. Under the hold-and-confirm pattern, the system reserves inventory in a <code>PENDING</code> state with a 15-minute TTL, processes card payment, and transitions to <code>CONFIRMED</code>. Multi-night atomicity guarantees that all room-night rows across the entire date range lock together.</p>
          </section>

          <section>
            <h3>Pricing Service</h3>
            <p>Dynamic pricing is decoupled from inventory: demand signals feed a pricing engine that updates rates asynchronously without blocking the booking transaction.</p>
            <p>Dynamic rates compute as base price x demand_multiplier x season_factor x day_of_week_factor. Ingested demand signals include booking velocity, search volume, competitor rates, and remaining inventory percentage. A centralized pricing engine enforces rate parity across all distribution channels.</p>
          </section>

          <section>
            <h3>Calendar-Based Inventory Model</h3>
            <p>Hotels operate on pooled inventory rather than seat-level assignment. Each room-night functions as an independent availability counter, simplifying individual row locking but requiring multi-date transactional atomicity.</p>
            <CodeBlock language="text" code={inventoryModel} />
          </section>

          <section>
            <h3>Overbooking Strategy</h3>
            <p>Controlled overbooking is industry-standard practice: evaluate historical no-show probabilities and define explicit walk policies to protect guest experience during sold-out nights.</p>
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
          <p>Present search as a cacheable GET and booking as an idempotent POST. Emphasize client-generated reservation tokens and explicit 409 Conflict responses when inventory is exhausted, preventing silent partial bookings.</p>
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
          <li><strong>Payment failure after inventory reserved</strong>: Hold for 15 minutes with automatic inventory release if payment is not completed.</li>
          <li><strong>Double-booking prevention</strong>: Use SELECT FOR UPDATE within transaction isolation to serialize concurrent bookings on the same room-night.</li>
          <li><strong>Search-to-book staleness</strong>: Availability shown in search results may lag by seconds, so the system executes an authoritative check at booking time.</li>
          <li><strong>Rate parity</strong>: Room prices must remain consistent across distribution channels, enforced by a centralized pricing service.</li>
        </ul>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Comparison with Event Ticketing Systems</h3>
            <p>
              While an event <Link prefetch={false} href="/system-design/problems/23-ticketing-system" className="content-internal-link">Ticketing System</Link> manages discrete physical seat units where each seat is unique and overbooking is strictly prohibited, hotel booking operates on pooled room-night inventory across date ranges with controlled overbooking.
            </p>
            <CodeBlock language="text" code={vsTicketing} />
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>

              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Room-night inventory (8 min)</li>
                  <li>Hold with 15-min TTL at checkout (9 min)</li>
                  <li>Row lock on confirm (8 min)</li>
                </ul>
              </li>
              <li>Pooled inventory model: guests book a room type (such as Deluxe King for 3 nights) rather than a specific room, deferring physical room assignment to check-in.</li>
              <li>Controlled overbooking with no-show prediction: cap the overbooking ratio and reconcile with walk-in and no-show statistics daily.</li>
              <li>Atomic booking via <code>SELECT FOR UPDATE</code> on <code>room_inventory</code> rows across the date range to prevent double-booking under concurrent requests.</li>
              <li>Search displays eventually consistent availability, while final atomic inventory verification occurs at booking time.</li>
              <li>Payment authorization holds use a 15-minute TTL to automatically release inventory if checkout is abandoned.</li>
              <li>Rate parity across OTAs requires a centralized pricing service to ensure the same room displays identical pricing across channels.</li>
              <li>Common pitfall: decrementing inventory in the search index at query time, where race conditions between search and book cause double-bookings.</li>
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
            <p>Hybrid (industry standard): An authorization hold at booking validates the card. A no-show fee charges 1 night if the guest does not cancel within the policy window. Non-refundable rates charge immediately in exchange for a discounted price.</p>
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
