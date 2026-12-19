import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FormulaList, FlowList } from "@/content/components";

const capacityRows = [
  { metric: "Hotels", calculation: "Given", value: "1M" },
  { metric: "Rooms (total)", calculation: "Given, about 50 rooms per hotel (50M / 1M)", value: "50M" },
  { metric: "Bookable room-nights (next 365 days)", calculation: "50M rooms x 365 nights", value: "18.25B" },
  { metric: "Average occupancy", calculation: "Assumption, fleet-wide average", value: "65%" },
  { metric: "Average stay", calculation: "Assumption, nights per booking with one room per booking", value: "3 nights" },
  { metric: "Occupied room-nights / day", calculation: "50M rooms x 65% occupancy", value: "32.5M" },
  { metric: "Confirmed bookings / day", calculation: "32.5M occupied room-nights / 3 nights per stay", value: "~10.8M" },
  { metric: "Average confirmed bookings / sec", calculation: "10.8M / 86,400 sec in a day", value: "~125" },
  { metric: "Searches / sec", calculation: "Given design target for the busiest second of a normal day", value: "50K" },
  { metric: "Booking attempts / sec (hold requests plus confirmations)", calculation: "Given design target for the busiest second of a normal day", value: "5K" },
  { metric: "Split of the 5K attempts at the 60% hold-to-confirm floor", calculation: "5K / 1.6 hold requests, and 60% of those holds confirm", value: "3,125 holds + 1,875 confirmations" },
  { metric: "Search to hold and search to booking at the target", calculation: "3,125 / 50K and 1,875 / 50K", value: "6.25% and 3.75%" },
  { metric: "Busiest-second headroom over the daily average", calculation: "1,875 confirmations / ~125 per sec", value: "~15x" },
  { metric: "If 5K attempts / sec lasted all day", calculation: "5K x 86,400 sec", value: "432M attempts / day" },
  { metric: "Peak (holiday season)", calculation: "Given", value: "5x normal" },
  { metric: "Peak searches / sec", calculation: "50K x 5", value: "250K" },
  { metric: "Peak booking attempts / sec", calculation: "5K x 5", value: "25K" },
  { metric: "Split of the peak attempts", calculation: "3,125 x 5 holds and 1,875 x 5 confirmations", value: "15,625 holds + 9,375 confirmations" },
  { metric: "Live availability queries / sec if search checked the database", calculation: "50K searches x 50 hotels per result page", value: "2.5M" },
];

const availabilityBitmap = `# Availability bitmap: one key per hotel, room type and month, one bit per day
# Bit index is the day of month minus 1, and 1 means available, 0 means booked
SETBIT avail:h_8f3a:deluxe-king:2026-12 19 1
GETBIT avail:h_8f3a:deluxe-king:2026-12 21

# Availability counter: sellable rooms left per hotel, room type and night
# value = overbooking_limit - booked_rooms - unexpired holds, and the braces keep one room type on one cluster slot
GET avail:{h_8f3a:deluxe-king}:2026-12-20

# Hold script (Lua, atomic): KEYS = hold key, expiry index, then one counter per night
# 1. if any night counter is below 1, return 0 and change nothing
# 2. DECR every night counter, SET the hold key with EX 900, ZADD the expiry index with the expiry time
EVAL "<hold.lua>" 5 hold:{h_8f3a:deluxe-king}:b_41d2 holdexp:{h_8f3a:deluxe-king} avail:{h_8f3a:deluxe-king}:2026-12-20 avail:{h_8f3a:deluxe-king}:2026-12-21 avail:{h_8f3a:deluxe-king}:2026-12-22 b_41d2 900

# Release script (Lua, atomic): runs on cancel and from the sweeper for entries in holdexp whose time has passed
# it deletes the hold key and the index entry, and only if the hold still existed does it INCR each night counter once
EVAL "<release.lua>" 2 hold:{h_8f3a:deluxe-king}:b_41d2 holdexp:{h_8f3a:deluxe-king} b_41d2`;

const pgSchema = `CREATE TABLE room_inventory (
    hotel_id          UUID,
    room_type         TEXT,
    date              DATE,
    total_rooms       INT,
    booked_rooms      INT,
    overbooking_limit INT,  -- absolute cap, for example total_rooms x 1.1
    price_cents       INT,
    PRIMARY KEY (hotel_id, room_type, date),
    CHECK (booked_rooms >= 0 AND booked_rooms <= overbooking_limit)  -- backstop if a writer skips the lock
) PARTITION BY RANGE (date);  -- 1 month per partition

CREATE TABLE reservations (
    reservation_id UUID PRIMARY KEY,  -- the client's Idempotency-Key, so a retry hits the same row
    hotel_id UUID, room_type TEXT,
    guest_id UUID, checkin DATE, checkout DATE,
    status TEXT,  -- PENDING|CONFIRMED|CANCELLED|CHECKED_IN|COMPLETED
    total_price_cents INT, payment_id UUID,
    cancellation_policy TEXT,
    hold_expires_at TIMESTAMPTZ,  -- set while PENDING, lets Redis counters be rebuilt after a loss
    created_at TIMESTAMPTZ
);`;

const bookingTransaction = `BEGIN;
-- Lock all room-night rows for the date range, in ascending date order
-- $3 = first night, $4 = last night (checkout minus one day)
SELECT booked_rooms, total_rooms, overbooking_limit
FROM room_inventory
WHERE hotel_id = $1 AND room_type = $2 AND date BETWEEN $3 AND $4
ORDER BY date
FOR UPDATE;

-- Check ALL dates have availability
-- ROLLBACK if any date has booked_rooms >= overbooking_limit

UPDATE room_inventory SET booked_rooms = booked_rooms + 1
WHERE hotel_id = $1 AND room_type = $2 AND date BETWEEN $3 AND $4;

-- Confirm the PENDING reservation created at hold time (a duplicate retry matches no row)
UPDATE reservations SET status = 'CONFIRMED'
WHERE reservation_id = $5 AND status = 'PENDING';
COMMIT;`;

const searchExample = `GET /api/hotels/search?location=NYC&checkin=2026-12-20&checkout=2026-12-25&guests=2&sort=price

Response: 200 OK
{
  "results": [
    {
      "hotel_id": "h_8f3a",
      "name": "Midtown Grand",
      "room_type": "Deluxe King",
      "star_rating": 4,
      "price_per_night_cents": 21500,
      "available": true
    }
  ]
}`;

const holdExample = `POST /api/holds
Authorization: Bearer <token>
Idempotency-Key: 7c9e6679-7425-40de-944b-e07fc1f90ae7
Content-Type: application/json

{
  "hotel_id": "h_8f3a",
  "room_type": "Deluxe King",
  "checkin": "2026-12-20",
  "checkout": "2026-12-25"
}

Response: 201 Created
{
  "reservation_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "status": "PENDING",
  "expires_at": "2026-12-01T10:15:00Z",
  "total_price_cents": 107500
}`;

const createBookingExample = `POST /api/bookings
Authorization: Bearer <token>
Idempotency-Key: 7c9e6679-7425-40de-944b-e07fc1f90ae7
Content-Type: application/json

{
  "hotel_id": "h_8f3a",
  "room_type": "Deluxe King",
  "checkin": "2026-12-20",
  "checkout": "2026-12-25",
  "guest_info": { "name": "Ada Lovelace", "email": "ada@example.com" },
  "payment": { "token": "pm_tok_123" }
}

Response: 201 Created
{
  "booking_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "status": "CONFIRMED",
  "total_price_cents": 107500
}

Response: 409 Conflict
{
  "error": "sold_out",
  "sold_out_dates": ["2026-12-22"]
}`;

const getBookingExample = `GET /api/bookings/{id}
Authorization: Bearer <token>

Response: 200 OK
{
  "booking_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "hotel_id": "h_8f3a",
  "room_type": "Deluxe King",
  "checkin": "2026-12-20",
  "checkout": "2026-12-25",
  "status": "CONFIRMED",
  "cancellation_policy": "FREE_UNTIL_24H_BEFORE_CHECKIN"
}`;

const cancelBookingExample = `DELETE /api/bookings/{id}
Authorization: Bearer <token>

Response: 200 OK
{
  "booking_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "status": "CANCELLED",
  "refund_cents": 107500
}`;

const availabilityExample = `GET /api/hotels/{id}/availability?room_type=Deluxe%20King&start=2026-12-20&end=2026-12-23

Response: 200 OK
{
  "room_type": "Deluxe King",
  "nights": [
    { "date": "2026-12-20", "available": true },
    { "date": "2026-12-21", "available": true },
    { "date": "2026-12-22", "available": false },
    { "date": "2026-12-23", "available": true }
  ]
}`;

const pooledVsNamedRows = [
  {
    approach: "Pooled inventory (industry practice for booking)",
    howItWorks: "A count per hotel, room type and date, such as 5 Deluxe King rooms available, where any of the 5 rooms can serve the guest",
    pros: "Simpler booking logic, flexible room assignment, and one row per room type per night to lock",
    cons: "The guest cannot choose a specific room until the hotel assigns one at check-in",
  },
  {
    approach: "Named-room assignment",
    howItWorks: "Each room, such as Room 401, is tracked individually per night",
    pros: "Supports guests who pick a specific room, which luxury hotels sell",
    cons: "Many more rows to lock per stay, and a range overlap check for every individual room",
  },
];

const holdVsReserveRows = [
  {
    approach: "Redis hold, then pay, then confirm (chosen)",
    howItWorks: "A Lua script decrements a per room type and night availability counter in Redis for every night of the stay and stores a 15-minute hold, so several guests cannot hold the last room, and a short PostgreSQL transaction confirms it afterward",
    pros: "Abandoned checkouts give their counters back on expiry with no writes to the hot inventory rows, and row locks are never held across the payment call",
    cons: "A rare race after payment (hold expired and the last room gone) forces a refund through the saga, and the counters must be rebuilt from PostgreSQL if Redis is lost",
  },
  {
    approach: "Decrement in PostgreSQL, then pay",
    howItWorks: "The transaction decrements booked_rooms and writes a PENDING reservation first, and payment runs afterward",
    pros: "No refund race, because inventory is already taken when the card is charged",
    cons: "Every abandoned checkout writes to the hottest rows and needs a sweeper to release them, which adds lock pressure at the holiday peak",
  },
];

export const content: ProblemContent = {
  slug: "96-hotel-booking-system",
  quickCard: {
    kind: "hld",
    archetype: "A ticketing variant with pooled room-night inventory, where a multi-night stay must lock a whole date range atomically.",
    decisions: [
      { choice: "Pooled inventory keyed by hotel, room type and date", why: "Guests book a type, so locking is count-based and the room is assigned at check-in." },
      { choice: "15-minute Redis hold that decrements a per-night counter, then pay, then confirm", why: "A hold counts against availability, so the last room cannot be held twice. Expiry gives it back, and no row lock spans the payment call." },
      { choice: "`SELECT FOR UPDATE` on every room-night row in the stay", why: "One transaction decrements all nights or rolls back, so no partial stay is booked." },
      { choice: "READ COMMITTED with row locks, not SERIALIZABLE", why: "Inventory rows are pre-created, so booking only issues UPDATEs and phantom inserts cannot occur." },
      { choice: "Shard inventory by `hotel_id`", why: "A booking touches one shard, so it stays a single-shard ACID transaction." },
      { choice: "Search from Elasticsearch plus a Redis availability bitmap", why: "Live checks would mean 2.5M database queries per second, so a 30-second stale bitmap gets a final locked check." },
    ],
    numbers: [
      { label: "searches per second", value: "50K" },
      { label: "holds plus confirms per second", value: "5K" },
      { label: "bookable room-nights, next 365 days", value: "18.25B" },
      { label: "confirmed bookings per day", value: "~10.8M" },
    ],
    failures: [
      { what: "Search shows availability but booking fails", fix: "Refresh the bitmap every 30 seconds, invalidate on booking or cancel, and lock-check at booking time." },
      { what: "Redis loses the availability counters and holds", fix: "Pause holds there and rebuild each counter from PostgreSQL as limit minus booked minus unexpired PENDING. Confirms stay authoritative." },
      { what: "Payment is captured but the inventory decrement fails", fix: "A saga refunds the charge, retries are idempotent, and reconciliation sweeps up." },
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
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga", "07-cap-theorem-and-consistency-models", "31-system-design-interview-patterns", "06-sql-vs-nosql", "38-multi-region-and-disaster-recovery", "42-transaction-isolation-and-mvcc"],
  seniorDepth: {
    slug: "96-hotel-booking-system",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Show pooled room-night inventory keyed by hotel, room type and date. Hold the stay at checkout by atomically decrementing a Redis availability counter per room type and night with a 15-minute TTL, then confirm with SELECT FOR UPDATE on every night in one PostgreSQL transaction. Be ready to explain why a multi-night stay must lock all nights or roll back entirely.",
      arch50:
        "Cover the capacity math (50M rooms x 365 nights = 18.25B room-nights, and 50M rooms x 65% occupancy / 3-night stays = about 10.8M confirmed bookings per day against a 5K per second peak-second attempt target), sharding by hotel_id across 16 shards, the Redis availability bitmap refreshed every 30 seconds, and why READ COMMITTED with row locks is enough because inventory rows are pre-created.",
      arch75:
        "For staff level, discuss the overbooking limit and walk policy, cancellation and refund tiers, the saga that refunds a charge when the locked confirm fails, per-hotel lock contention at the 5x holiday peak, and the search staleness trade-off.",
    },
    preamble: {
      prompt:
        "Design a hotel booking system like Booking.com or Expedia. Guests search hotels by location, dates and party size, hold and book a multi-night stay, and pay. The platform has 1M hotels with 50M rooms (18.25B bookable room-nights over the next 365 days), a design target of 50K searches per second and 5K booking attempts per second (hold requests plus confirmations) in the busiest second of a normal day, a 5x holiday peak, controlled overbooking and cancellation policies.",
      clarifyingQuestions: [
        {
          question: "Do guests book a room type or a specific room?",
          why: "Booking a type such as Deluxe King makes inventory a pooled count per hotel, room type and date, so locking is count-based and the room is assigned at check-in. Named rooms would need one row per room and an overlap check, and only luxury hotels that sell specific rooms need that path.",
        },
        {
          question: "How fresh must availability in search results be?",
          why: "Checking live availability for the top 50 results of 50K searches per second would cost 2.5M database queries per second. Accepting a 30-second stale Redis bitmap with a final locked check at booking time removes that load, at the price of under 1% of booking attempts failing from staleness.",
        },
        {
          question: "Is overbooking allowed, and what happens to a walked guest?",
          why: "Allowing 5 to 10% overbooking changes the availability check from total_rooms to overbooking_limit, and it needs a no-show model and a walk policy with a partner hotel. If overbooking is not allowed, the limit equals the room count and the walk machinery disappears.",
        },
        {
          question: "What are the cancellation rules, and when is the card charged?",
          why: "A free cancellation window returns nights to inventory and refunds the guest, while a non-refundable rate charges immediately and returns nothing. Charging before the confirm transaction, with a 15-minute hold that already took one unit off the availability counters, decides whether a failed confirm needs a refund saga.",
        },
      ],
      inScope: [
        "Hotel search by location, dates, guests and filters",
        "Pooled room-night inventory with an availability calendar",
        "Holding, paying and confirming a multi-night stay atomically",
        "Controlled overbooking with a walk policy",
        "Cancellation with free and non-refundable policies",
        "Dynamic pricing and rate parity across channels",
      ],
      outOfScope: [
        "Flight and travel package bundling",
        "Property management and housekeeping systems, including physical room assignment at check-in",
        "Revenue management model internals",
        "Card network and PCI compliance details inside the payment provider",
      ],
      assumptions: [
        "1M hotels with 50M rooms in total, which gives 18.25B bookable room-nights over the next 365 days (50M x 365)",
        "50K searches per second and 5K booking attempts per second (3,125 hold requests plus 1,875 confirmations at a 60% hold-to-confirm rate) in the busiest second of a normal day, with a 5x holiday peak of 250K searches and 25K attempts per second",
        "65% average occupancy and 3-night average stays, which give about 10.8M confirmed bookings per day (about 125 per second), so the 5K target is about 15x headroom over the daily average and not a sustained rate",
        "Each search validates availability for its top 50 hotels, and stale availability may lag by up to 30 seconds",
        "A checkout hold lasts 15 minutes, and hotels may overbook by 5 to 10% based on historical no-show rates",
        "99.99% booking availability, search p99 under 200ms, and booking confirmation p99 under 2 seconds including the card charge",
      ],
    },
    probes: [
      {
        question: "Why does a multi-night booking lock every night, and how do two overlapping stays avoid deadlock?",
        answer:
          "Pooled inventory keeps one count per hotel, room type and night, so a stay is only valid if every night has a free unit and all decrements land together. The transaction runs SELECT FOR UPDATE with ORDER BY date over every night, checks each against overbooking_limit, decrements them and rolls back on any shortfall. Stays from Dec 20 to 23 and Dec 22 to 25 share the night of Dec 22, so the second transaction waits on that row until the first commits and then reads the decremented count. Both lock in ascending date order, so they can never wait on each other in a cycle, and the lock window stays short because payment runs before the transaction.",
        level: "senior",
      },
      {
        question: "Why READ COMMITTED with row locks instead of SERIALIZABLE?",
        answer:
          "The room_inventory rows are pre-created for the booking window, so a booking only issues UPDATEs and no new row can appear inside the locked range. That rules out phantom reads, and FOR UPDATE row locks already serialize concurrent bookings on the same room-night. SERIALIZABLE would add predicate tracking and serialization failures that force client retries, which would hit exactly the popular hotels at the holiday peak. The trade-off is that correctness depends on every writer taking the lock, so a CHECK constraint on booked_rooms is a cheap backstop.",
        level: "senior",
      },
      {
        question: "Search showed 5 rooms but the booking failed. How do you keep staleness acceptable without 2.5M database queries per second?",
        answer:
          "Elasticsearch returns candidate hotels, and the Search Service checks only the top 50 of them against a Redis availability bitmap instead of the database. Live checks would cost 50K searches x 50 hotels = 2.5M database queries per second at normal load and 12.5M at the 5x peak. The bitmap refreshes every 30 seconds and is invalidated by booking and cancellation events on Kafka, while the locked transaction at booking time stays authoritative. The trade-off is that under 1% of booking attempts fail from staleness, which a pessimistic display can reduce by showing a hotel as available only when real availability exceeds 2.",
        level: "staff",
      },
      {
        question: "How does the Redis hold interact with the PostgreSQL confirm, and what if payment succeeds after the hold expired?",
        answer:
          "A hold decrements an availability counter per hotel, room type and night in Redis, so the last room can be held by only one guest. One Lua script checks that every night of the stay is at 1 or more, decrements them all, stores the hold with a 900 second TTL and adds it to an expiry index, or changes nothing if any night is at 0. The counter starts at overbooking_limit minus booked_rooms. A hold ends in one of three ways: confirm deletes it without giving the counters back, and cancel or expiry runs a release script that adds 1 back to each night exactly once. A sweeper releases indexed holds past their time because key expiry alone cannot increment a counter. The confirm transaction still decides, so if payment succeeds after the hold expired and another guest took the last room, the locked check fails after the card was charged and the Payment Service refunds through the saga. The retry is safe because reservation_id is the client's Idempotency-Key. If Redis is lost, the counters are rebuilt per hotel from PostgreSQL as overbooking_limit minus booked_rooms minus unexpired PENDING reservations (hold_expires_at in the future), holds for that hotel are refused until its counters exist, and confirms keep working because the PostgreSQL check is authoritative.",
        level: "senior",
      },
      {
        question: "How do you set the overbooking limit, and what happens when every guest shows up?",
        answer:
          "The overbooking_limit is total_rooms x overbooking_factor, so 10 rooms with a factor of 1.1 sell 11 reservations, and the transaction rejects any night where booked_rooms has reached the limit. With a 15% historical no-show rate, 11 reservations expect 1 to 2 no-shows, so all 11 arriving is the tail event. A model predicts no-show risk per booking, for example low for a business traveler who booked recently and high for a leisure guest who booked 6 months ago without prepayment, and the factor stays within 5 to 10% per hotel. When everyone does arrive, the lowest-priority guest is walked to a partner hotel with compensation, and an alert fires when overbooking exceeds the historical no-show rate.",
        level: "staff",
      },
      {
        question: "How does a cancellation release inventory under free and non-refundable policies?",
        answer:
          "A cancellation takes the same ordered row locks as a booking, decrements booked_rooms on every night of the stay, marks the reservation CANCELLED and publishes inventory-updates so the bitmap refreshes. The cancellation_policy on the reservation decides the refund, so free cancellation until 24 hours before check-in returns the full amount while a non-refundable rate returns nothing, and partial refund tiers live in the policy table. The policy also decides whether the nights return to sale. Only confirmations can be cancelled, and the 5K attempts per second include 1,875 confirmations. If 10% of them were cancelled, that would mean about 190 releases per second, or about 940 at the 25K attempts peak (9,375 confirmations), so the release path must stay a shard-local transaction.",
        level: "senior",
      },
      {
        question: "What breaks first at 10x traffic?",
        answer:
          "Lock contention on the hottest hotels breaks first. At 10x, 5K booking attempts per second becomes 50K, which is about 3,100 per shard across 16 shards on average and about 1,200 of those are confirmations that take row locks. Demand concentrates on a few hotels, though, and every booking for the same room type and night queues on one row lock, especially at the 5x holiday peak. Searches scale more gracefully because bitmap reads spread across Redis. The fix is to partition inventory by hotel and date, queue booking requests per hotel so they stop fighting over locks, retry with optimistic locking, and alert when the retry rate exceeds 5%. The trade-off is a queue wait that must still fit inside the 2 second booking budget.",
        level: "senior",
      },
      {
        question: "Why shard by hotel_id, and how does search work across shards?",
        answer:
          "A booking touches exactly one hotel, so sharding room_inventory by hotel_id keeps it a single-shard ACID transaction and avoids two-phase commit. With 1M hotels across 16 shards each shard owns about 62,500 hotels, and monthly range partitions inside a shard keep the active dates compact. Search is the cross-shard operation, because Elasticsearch is not sharded by hotel, the Search Service reads bitmaps from Redis, and only cache misses fan out to the owning shards before the results merge. The trade-off is that one very popular hotel cannot spread across shards, so its contention is handled with per-hotel queues rather than more shards.",
        level: "staff",
      },
      {
        question: "How does dynamic pricing stay off the booking path while keeping rate parity?",
        answer:
          "Prices are computed as base price x demand_multiplier x season_factor x day_of_week_factor, and the Pricing Service updates them asynchronously from booking velocity, search volume, competitor rates and remaining inventory percentage. A rule might apply 1.5x when occupancy exceeds 80% and 0.8x within 24 hours of check-in when occupancy is below 50%. The booking transaction never waits on the pricing engine, because prices are served from Redis and total_price_cents is fixed on the reservation when the hold is placed. One centralized pricing service feeds every channel, which is how rate parity holds across OTAs, and the trade-off is that a guest may see a price one update old.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Single PostgreSQL with live availability",
        description:
          "One PostgreSQL primary holds hotels, room_inventory and reservations. Search runs SQL filters with live availability joins, the checkout hold is a Redis counter decrement per room type and night with a 900 second TTL, and booking is one transaction with SELECT FOR UPDATE across the stay.",
        components: ["PostgreSQL primary", "SQL search with live availability", "Redis availability counters with a 15-minute hold TTL", "Booking Service with FOR UPDATE"],
        trigger: "Search p99 exceeds 200ms because live availability joins compete with booking writes as searches approach 50K per second",
      },
      {
        phase: "Phase 2: Split search and shard inventory",
        description:
          "Elasticsearch takes geo and filter queries, a Redis bitmap answers availability for the top 50 results, and room_inventory is sharded by hotel_id across 16 shards with monthly partitions. Kafka carries booking-events and inventory-updates, the saga refunds failed confirms, and a static overbooking limit and a cancellation service go live.",
        components: ["Elasticsearch", "Redis availability bitmap", "16 PostgreSQL shards by hotel_id", "Kafka booking-events and inventory-updates", "Payment saga", "Cancellation service"],
        trigger: "The 5x holiday peak (25K booking attempts per second, 9,375 of them confirmations) pushes the retry rate on hot hotels above 5% because bookings queue on the same row locks",
      },
      {
        phase: "Phase 3: Revenue optimization and regional scale",
        description:
          "Per-hotel booking queues absorb hot hotel contention, a pricing engine fed by search-analytics runs dynamic rates, a no-show model sets overbooking factors, and walk policy is automated. Search is served from regional Elasticsearch replicas while each hotel keeps one authoritative inventory region.",
        components: ["Per-hotel booking queues", "ML pricing engine", "No-show model and overbooking engine", "Walk policy automation", "Regional Elasticsearch replicas"],
        trigger: "Revenue per room-night trails competitor benchmarks, or search p99 exceeds 200ms for guests far from the primary region",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Search latency p99",
          target: "< 200ms",
          rationale: "Guests compare many hotels per session, and the availability check on the top 50 results must fit inside this budget",
        },
        {
          metric: "Booking confirmation latency p99",
          target: "< 2 seconds",
          rationale: "It includes the card charge and the confirm transaction, so the row lock window must stay short",
        },
        {
          metric: "Double-booking rate (booked_rooms above overbooking_limit)",
          target: "0%",
          rationale: "This is the one invariant that cannot be traded for latency, and it is enforced by FOR UPDATE with a CHECK constraint as backstop",
        },
        {
          metric: "Hold-to-confirm conversion",
          target: "> 60%",
          rationale: "A 15-minute hold takes a unit off the availability counter, so a hold that rarely converts hides inventory from other guests without producing revenue",
        },
        {
          metric: "Booking availability",
          target: "99.99%",
          rationale: "A failed booking is lost revenue, so the confirm path needs more headroom than search",
        },
        {
          metric: "Booking failures caused by stale search results",
          target: "< 1%",
          rationale: "It is the price paid for serving a bitmap that lags by up to 30 seconds instead of 2.5M live queries per second",
        },
      ],
      incidents: [
        {
          scenario: "Double-booking on a popular hotel during peak",
          detection: "A reconciliation query finds booked_rooms above overbooking_limit on a room-night, or a guest complains at check-in",
          mitigation:
            "Activate the walk policy for the affected guests with an upgrade or relocation. A common root cause is a lock timeout handler that retried without the lock, so make the confirm path fail closed with a retryable error, keep READ COMMITTED with FOR UPDATE since inventory rows are pre-created, and add a CHECK constraint so the database rejects any count above the limit.",
        },
        {
          scenario: "Stale availability in search results",
          detection: "Booking failures after a search showed availability cross 1% and conversion drops, usually alongside growing lag on the inventory-updates consumer",
          mitigation:
            "Force a bitmap refresh for the affected hotels, fix the consumer lag so invalidation on booking and cancellation works again, keep the 30-second refresh as the safety net, and show hot hotels as available only when real availability exceeds 2 until the lag clears.",
        },
        {
          scenario: "Payment succeeds but the booking fails",
          detection: "The payment webhook shows a captured charge while the reservation stays PENDING past the 15-minute hold, found by the reconciliation job",
          mitigation:
            "The saga refunds the charge or voids the authorization, the idempotent booking retry is offered to the guest, and the reconciliation job sweeps any remaining PENDING reservations that hold a payment_id.",
        },
        {
          scenario: "Redis loses availability counters and holds",
          detection: "Missing avail keys or a failover with data loss on the Redis shard, and hold requests for a hotel returning counter-not-found errors",
          mitigation:
            "Refuse new holds for the affected hotels and rebuild each counter from PostgreSQL as overbooking_limit minus booked_rooms minus the unexpired PENDING reservations (hold_expires_at in the future), then set the counter only if the key is still absent. Existing guests holding in checkout keep their reservation rows, so their confirms still work, and the locked confirm check keeps double-booking impossible during the rebuild.",
        },
        {
          scenario: "Row lock pile-up on one hotel at holiday peak",
          detection: "Lock wait time and the booking retry rate on one shard rise above 5%, with confirmation p99 approaching the 2 second SLO",
          mitigation:
            "Queue booking requests per hotel so they stop contending, shorten the confirm transaction by keeping payment outside it, retry with optimistic locking, and move the hottest hotels to dedicated partitions.",
        },
      ],
      costDrivers: [
        "Elasticsearch cluster sized for 1M indexed hotels and 50K searches per second, with 250K at the holiday peak",
        "Redis memory for availability bitmaps, one availability counter per hotel, room type and night in the booking window, and the peak number of concurrent 15-minute holds",
        "PostgreSQL storage for room_inventory, which holds one row per hotel, room type and date (1M hotels x 365 days = 365M rows for every room type offered per hotel, so about 1.5B rows at 4 room types) across 16 shards",
        "Payment processing fees on every booking, plus refunds when the confirm fails after the charge",
        "Walk compensation paid when overbooked hotels relocate guests",
      ],
      multiRegion:
        "Search is served from regional Elasticsearch replicas and regional Redis bitmaps. Inventory for each hotel is authoritative in one region near the hotel, so every booking stays a single-shard transaction in that region. A guest in another region sends the booking to the hotel's region, which adds one cross-region round trip inside the 2 second budget, and active-active writes for the same hotel are avoided because they would need distributed locks on the same rows.",
    },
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
            <li><strong>Book room(s)</strong> by selecting dates, reserving the stay, paying, and receiving a confirmation</li>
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
          <p>Your interviewer will stress-test consistency above all else, because zero uncontrolled overselling is the invariant they will prioritize before search latency. They will also probe the holiday peak surge (5x normal) and how you handle stale search results vs authoritative inventory at booking time.</p>
          <ul>
            <li><strong>Consistency</strong>: No double-booking of the same room-night, meaning booked_rooms never exceeds the controlled overbooking limit</li>
            <li><strong>Hold correctness</strong>: A hold counts against availability. It decrements a per room type and night counter in Redis atomically across the stay, and it is released exactly once on expiry or cancel, so several guests cannot hold the last room</li>
            <li><strong>High Availability</strong>: 99.99%, because booking failures mean lost revenue</li>
            <li><strong>Low Latency</strong>: Search &lt; 200ms, booking &lt; 2s</li>
            <li><strong>Throughput</strong>: In the busiest second of a normal day, 50K searches and 5K booking attempts per second, where an attempt is a hold request or a confirmation (3,125 holds and 1,875 confirmations at a 60% hold-to-confirm rate). The holiday peak is 5x that, which is 250K searches and 25K attempts per second</li>
            <li><strong>Scalability</strong>: 1M+ hotels and 18.25B bookable room-nights of inventory over the next 365 days, with about 10.8M confirmed bookings per day (about 125 per second on average) from 50M rooms at 65% occupancy and 3-night stays</li>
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
          <p>Room-night inventory is your primary storage driver. The 18.25B figure comes from 50M rooms across 1M hotels, which is about 50 rooms per hotel, multiplied by 365 bookable nights. This is a deliberately large scale assumption, because industry estimates of hotel rooms worldwide start at roughly 17.5M and vary with what is counted, so read the 50M as hotels plus other lodging. Search QPS and the booking peak on holiday weekends determine how much you can cache vs validate live. The first rows below derive the daily demand from the fleet, and the later rows are the peak targets that the services are provisioned for.</p>
          <CapacityTable rows={capacityRows} />
          <h4>What the 5K Per Second Counts</h4>
          <p>The 5K per second is a peak-second design target for booking attempts, not a daily average of confirmed bookings. The daily average comes from the fleet. 50M rooms at 65% occupancy give 32.5M occupied room-nights per day, which is about 11.9B per year and 65% of the 18.25B bookable. With an average stay of 3 nights, each booking covers 3 of those room-nights, so the platform confirms about 10.8M bookings per day, which is about 125 per second.</p>
          <p>Sustaining 5K attempts per second for a full day would be 432M attempts, which is about 15x the roughly 29M attempts this fleet generates per day (10.8M confirmations plus about 18M hold requests at a 60% hold-to-confirm rate). So 5K counts every request the booking path must absorb in the busiest second of a normal day, which is hold requests plus confirmations. At the 60% floor that is 3,125 hold requests and 1,875 confirmations, which against 50K searches per second is a 6.25% search-to-hold and a 3.75% search-to-booking funnel. Only the confirmations take PostgreSQL row locks on room-night rows, and 1,875 per second is the 15x headroom over the daily average of about 125 that absorbs promotions, retries and time-zone overlap.</p>
          <p>The holiday peak multiplies the same count by 5, which gives 25K attempts per second made of 15,625 hold requests and 9,375 confirmations. In the interview, size storage from the derived daily volume, size the Booking Service, the Redis holds and lock contention from the peak targets, and say out loud which of the two each number is.</p>
          <h4>Storage Rows vs Room-Night Units</h4>
          <p>Inventory is pooled by room type, so the database does not store one row per physical room-night. The table keeps one row per hotel, room type and date, which is 1M hotels x 365 days = 365M rows for every room type offered per hotel. With an assumed 4 room types per hotel that is about 1.5B rows, or about 91M per shard across 16 shards. That is far fewer than the 18.25B room-night units those rows represent, because each row holds a count.</p>
          <h4>Why Search Reads a Cache</h4>
          <p>If every result page validated its top 50 hotels against the database, 50K searches per second would produce 2.5M availability queries per second at normal load. At the 5x holiday peak, 250K searches per second would produce 12.5M queries per second, which is why search reads a Redis bitmap instead and only the booking transaction touches the authoritative rows.</p>
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <p>In the interview, split search from booking because they operate under different consistency models. Elasticsearch finds candidate hotels by geo and filters, a Redis availability bitmap lets the Search Service drop sold-out hotels cheaply, and PostgreSQL maintains the authoritative truth on whether the nights from Dec 20 to Dec 25 remain available.</p>
          <p>The booking path is transactional. The Booking Service first places a Redis hold with a 15-minute TTL on every night of the stay, then the Payment Service charges the card, and only then does a single PostgreSQL transaction confirm the stay with SELECT FOR UPDATE on every room-night row in the date range. Multi-night stays must lock all nights or roll back entirely.</p>
          <p>Pricing and overbooking sit off the critical path. Dynamic rates update asynchronously, and controlled overbooking is a revenue optimization layered on top of the inventory invariant rather than a substitute for it.</p>
          <p>After each commit the Booking Service publishes to Kafka. The booking-events topic drives confirmation emails from the Notification Service, the inventory-updates topic refreshes the Redis bitmap, and search-analytics carries the search volume that the Pricing Service reads as a demand signal.</p>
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
            <p>Search is read-heavy and cacheable, so begin here because it is the user entry point, while making clear that Elasticsearch is not the source of truth for availability.</p>
            <p>The Search Service evaluates bounding-box geo queries, full-text hotel name queries, and faceted filters (star rating, amenities, price range). Elasticsearch returns candidate hotels, the Search Service validates the top 50 against the Redis availability bitmap, the Pricing Service computes dynamic rates, and the service returns sorted results.</p>
            <FlowList items={[
              { title: "Search.", children: "User searches \"NYC, Dec 20-25, 2 guests\"." },
              { title: "Find candidates.", children: "Search Service queries Elasticsearch (geo + filters)." },
              { title: "Validate availability.", children: "For top 50 results: check the availability bitmap in Redis (fallback to PostgreSQL for cache miss)." },
              { title: "Price the stay.", children: "Pricing Service computes dynamic price per hotel per night." },
              { title: "Return results.", children: "Return sorted results (by price, rating, or relevance)." },
            ]} />
          </section>

          <section>
            <h3>Availability Cache: Redis Bitmap</h3>
            <p>Each key covers one hotel, one room type and one month, with one bit per day where 1 means available and 0 means booked. A 31-night month is therefore 31 bits, and a result page of 50 hotels costs 50 small reads (more if the stay crosses a month boundary, because it then reads two keys per hotel) instead of 50 database queries.</p>
            <p>The bitmap is refreshed every 30 seconds and is also invalidated on every booking or cancellation through the inventory-updates topic on Kafka. If an event is lost, a bit stays stale for at most 30 seconds until the next refresh, and the authoritative check at booking time catches whatever slips through.</p>
          </section>

          <section>
            <h3>Booking Service: Critical Path</h3>
            <p>The booking service requires careful scrutiny, because pessimistic row locks and multi-night atomicity separate a passing design from a staff-level solution.</p>
            <p>PostgreSQL ACID transactions with <code>SELECT FOR UPDATE</code> prevent double-booking. Under the hold-and-confirm pattern, the system holds the stay by atomically decrementing the Redis availability counter of every night (per room type) with a 15-minute TTL and records the reservation as <code>PENDING</code>, processes card payment, and then transitions the reservation to <code>CONFIRMED</code> inside the locking transaction. Multi-night atomicity guarantees that all room-night rows across the entire date range lock together.</p>
            <FlowList items={[
              { title: "Select the stay.", children: "User selects hotel + room type + dates." },
              { title: "Place the hold.", children: <>Booking Service runs one Lua script that checks every night of the stay has a counter of at least 1 and decrements the availability counter of each night (per hotel, room type and night) atomically, or decrements none and rejects the hold when any night is at 0. It stores the hold with a 15 minute TTL, indexes it by expiry time, and creates the reservation (<code>status=PENDING</code>, <code>hold_expires_at</code> set).</> },
              { title: "Charge the card.", children: "Payment Service charges card (authorization hold or immediate charge, by rate plan)." },
              { title: "Begin confirmation.", children: "Booking Service: BEGIN PostgreSQL transaction." },
              { title: "Lock the nights.", children: "SELECT ... FOR UPDATE on room-night inventory rows, in date order." },
              { title: "Check every date.", children: "Check availability for ALL dates in range." },
              { title: "Decrement inventory.", children: <>Decrement <code>booked_rooms</code> for each room-night.</> },
              { title: "Confirm.", children: <>Update reservation <code>status=CONFIRMED</code>.</> },
              { title: "Commit.", children: "COMMIT." },
              { title: "Close the hold.", children: "Delete the hold WITHOUT giving the counters back (the held rooms are now booked), and publish booking-events and inventory-updates to Kafka." },
              { title: "Notify.", children: "Notification Service sends confirmation email." },
            ]} />
            <p>If the hold expired before the confirmation transaction, its counters were given back and another guest may hold the last room. The Booking Service first tries to take the counters again, and when that fails (or the availability check fails) the Payment Service refunds the charge through the saga, and the client retry is idempotent. Expiry or cancel of a hold runs the release Lua script, which adds 1 back to each night counter exactly once.</p>
            <p>Concurrent stays that overlap, such as Dec 20 to 23 and Dec 22 to 25, share the night of Dec 22. Every transaction locks its rows in ascending date order, so the second transaction waits on the Dec 22 row until the first commits and then reads the decremented count. Because both lock in the same order, they can never wait on each other in a cycle.</p>
            <p>The hold script is what stops two guests from holding the last room. It checks every night counter, decrements all of them or none, stores the hold with its TTL and indexes it by expiry time. Confirm deletes the hold without returning the counters because the rooms are now booked. Cancel and expiry run a release script that returns each counter exactly once, and a sweeper handles expiry because a key TTL alone cannot increment a counter. If Redis is lost, each hotel&apos;s counters are rebuilt from PostgreSQL as overbooking_limit minus booked_rooms minus the unexpired PENDING reservations, holds for that hotel pause until they exist, and the locked confirm keeps the system safe meanwhile.</p>
            <p>Payment runs before the transaction so that row locks are never held across a call to an external provider. The cost is a rare race. If the hold has expired and another guest took the last room, the locked check fails after the card was charged, so the Payment Service refunds the charge as a compensating step, the same saga idea covered in <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>. The client retry is idempotent because the reservation_id is the client-generated Idempotency-Key.</p>
          </section>

          <section>
            <h3>Pricing Service</h3>
            <p>Dynamic pricing is decoupled from inventory: demand signals feed a pricing engine that updates rates asynchronously without blocking the booking transaction.</p>
            <p>Dynamic rates compute as base price x demand_multiplier x season_factor x day_of_week_factor. Ingested demand signals include booking velocity, search volume, competitor rates, and remaining inventory percentage. A centralized pricing engine enforces rate parity across all distribution channels.</p>
          </section>

          <section>
            <h3>Calendar-Based Inventory Model</h3>
            <p>Hotels operate on pooled inventory rather than seat-level assignment. Each room-night functions as an independent availability counter, simplifying individual row locking but requiring multi-date transactional atomicity.</p>
            <p>Unlike ticketing where each seat is unique, hotels have <strong>POOLED inventory</strong>: &quot;5 Deluxe King rooms available on Dec 20.&quot; Room-night inventory maps <code>hotel_id + room_type + date</code> to <code>available_count</code>.</p>
            <ContentTable
              headers={["Hotel ABC, Deluxe King", "Availability"]}
              rows={[
                { "Hotel ABC, Deluxe King": "Dec 20", availability: "5 available (of 10 total)" },
                { "Hotel ABC, Deluxe King": "Dec 21", availability: "3 available" },
                { "Hotel ABC, Deluxe King": "Dec 22", availability: "0 available (SOLD OUT)" },
                { "Hotel ABC, Deluxe King": "Dec 23", availability: "7 available" },
              ]}
            />
            <p>A stay with first night Dec 20 and last night Dec 23 (checkout Dec 24) requires ALL 4 nights to have availability. The atomic decrement must cover all 4 dates in one transaction. Here the attempt fails because Dec 22 is sold out.</p>
          </section>

          <section>
            <h3>Overbooking Strategy</h3>
            <p>Controlled overbooking is common industry practice: evaluate historical no-show probabilities and define explicit walk policies to protect guest experience during sold-out nights.</p>
            <p>Hotels and airlines intentionally overbook. This design caps it at 5-10% per hotel (data-driven): 10 rooms sell 11 reservations. At a 15% historical no-show rate, expect 1-2 no-shows (11 x 15% = 1.65). If all 11 show up, &quot;walk&quot; the lowest-priority guest to a partner hotel.</p>
            <FormulaList items={[
              { label: "Available count", formula: String.raw`\mathrm{available\_count} = \mathrm{total\_rooms} - \mathrm{booked\_rooms}`, note: "It can go negative, down to total_rooms - overbooking_limit." },
              { label: "Overbooking limit", formula: String.raw`\mathrm{overbooking\_limit} = \mathrm{total\_rooms} \times \mathrm{overbooking\_factor}`, note: "For example, overbooking_factor = 1.1." },
            ]} />
            <p>An ML model predicts no-show probability per booking. A business traveler who booked recently has low no-show risk, while a leisure guest who booked 6 months ago with no prepayment has high no-show risk.</p>
            <p>The cap lives in the data, not in application code. Each room_inventory row carries its own overbooking_limit, so the same locked check that enforces availability also enforces the overbooking ceiling, and a hotel with a lower no-show rate simply gets a lower limit.</p>
          </section>

          <section>
            <h3>Cancellation and Inventory Release</h3>
            <p>Cancellation reverses a booking using the same lock discipline. The Booking Service locks the stay&apos;s room-night rows in ascending date order, decrements booked_rooms on every night, and marks the reservation CANCELLED in one transaction. It then publishes to the inventory-updates topic so the Redis bitmap reflects the freed nights.</p>
            <p>The cancellation_policy stored on the reservation decides the refund. A free cancellation window returns the full amount, a non-refundable rate returns nothing, and partial refund tiers are read from the policy table. The same policy decides whether the released nights go back on sale.</p>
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
          <p>Present search as a cacheable GET and booking as an idempotent POST. The client generates a reservation token and sends it in the Idempotency-Key header, so a retry never creates a second booking. The service answers with an explicit 409 Conflict listing the sold-out nights when inventory is exhausted, which prevents silent partial bookings.</p>
          <section>
            <h3>Search Hotels</h3>
            <CodeBlock language="http" code={searchExample} />
          </section>
          <section>
            <h3>Hold a Stay</h3>
            <p>The checkout page calls this endpoint when the guest starts to pay. It decrements the availability counter of every night in Redis for 15 minutes and creates the PENDING reservation with its hold_expires_at, and the Idempotency-Key becomes the reservation_id.</p>
            <CodeBlock language="http" code={holdExample} />
          </section>
          <section>
            <h3>Create Booking</h3>
            <p>The booking call carries the same Idempotency-Key together with the payment, so the service reuses the existing hold. A client that skips the hold call gets the hold placed inside this request instead.</p>
            <CodeBlock language="http" code={createBookingExample} />
          </section>
          <section>
            <h3>Get Booking</h3>
            <CodeBlock language="http" code={getBookingExample} />
          </section>
          <section>
            <h3>Cancel Booking</h3>
            <CodeBlock language="http" code={cancelBookingExample} />
          </section>
          <section>
            <h3>Check Availability</h3>
            <CodeBlock language="http" code={availabilityExample} />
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
            <p>The room_inventory table holds one row per hotel, room type and date and is pre-created for the booking window, which is what makes row locks sufficient for correctness. The reservations table holds one row per booking and uses the client token as its primary key.</p>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Redis: Availability Bitmap, Counters and Holds</h3>
            <p>The bitmap answers search availability without touching PostgreSQL. The availability counters decide holds, and each hold key carries a 900 second TTL with an expiry index so a sweeper gives abandoned checkouts back to the counters.</p>
            <CodeBlock language="redis" code={availabilityBitmap} />
          </section>
          <section>
            <h3>Booking Transaction: Race Condition Prevention</h3>
            <p>The confirm transaction locks every night in date order, checks each against its limit, decrements them together, and flips the reservation from PENDING to CONFIRMED in the same commit.</p>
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
          <li><strong>Payment failure after inventory reserved</strong>: The Redis hold lasts 15 minutes and its counters are given back by the release script if payment is not completed, and the reconciliation job cancels reservations that stay PENDING.</li>
          <li><strong>Payment captured but confirm fails</strong>: The Payment Service refunds the charge or voids the authorization as a compensating step in a saga (see <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions: 2PC vs Saga</Link>), and the booking retry is safe because the Idempotency-Key maps to one reservation (see <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>).</li>
          <li><strong>Double-booking prevention</strong>: Use SELECT FOR UPDATE within transaction isolation to serialize concurrent bookings on the same room-night, locking rows in ascending date order so overlapping stays cannot deadlock.</li>
          <li><strong>Search-to-book staleness</strong>: Availability shown in search results may lag by seconds, so the system executes an authoritative check at booking time.</li>
          <li><strong>Hot hotel lock contention</strong>: Booking requests queue per hotel, the confirm transaction stays short because payment runs outside it, and an alert fires when the retry rate passes 5%.</li>
          <li><strong>Redis outage</strong>: Holds cannot be placed and bitmaps go cold, but the PostgreSQL confirm is authoritative, so bookings continue without a hold and accept more post-payment refunds. After a Redis loss, counters are rebuilt from PostgreSQL as overbooking_limit minus booked_rooms minus unexpired PENDING reservations before holds resume. Search returns Elasticsearch results without live availability filtering instead of falling back to millions of database queries per second.</li>
          <li><strong>Shard failure</strong>: Sharding by hotel_id confines an outage to the roughly 62,500 hotels on that shard, while the other 15 shards keep serving searches and bookings.</li>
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
            <ContentTable
              headers={["Event ticketing", "Hotel booking"]}
              rows={[
                { "Event ticketing": "Each seat is unique → seat-level locking", "Hotel booking": "Pooled inventory → count-based → simpler locking" },
                { "Event ticketing": "One event, one time → no date-range complexity", "Hotel booking": "Multi-night stays → must lock ALL dates atomically" },
                { "Event ticketing": "No overbooking (each seat is physical)", "Hotel booking": "Controlled overbooking is standard industry practice" },
              ]}
            />
          </section>
          <section>
            <h3>Related Problems and Concepts</h3>
            <p>
              The count-based inventory and hold-then-confirm flow share ideas with the <Link prefetch={false} href="/system-design/problems/66-inventory-management-system" className="content-internal-link">Inventory Management System</Link>, and hot hotels at holiday peak resemble the contention in a <Link prefetch={false} href="/system-design/problems/68-flash-sale-system" className="content-internal-link">Flash Sale System</Link>. The charge and refund side is covered in <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link>, the search tier in <Link prefetch={false} href="/system-design/problems/117-elasticsearch-search-cluster" className="content-internal-link">Elasticsearch Search Cluster</Link>, and demand-driven rates in <Link prefetch={false} href="/system-design/problems/73-surge-pricing-system" className="content-internal-link">Surge Pricing System</Link>.
            </p>
            <p>
              For the underlying concepts, review <Link prefetch={false} href="/system-design/core-concepts/09-sharding-and-partitioning" className="content-internal-link">Sharding and Partitioning</Link> for the hotel_id shards, <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link> for the bitmap refresh, and <Link prefetch={false} href="/system-design/core-concepts/07-cap-theorem-and-consistency-models" className="content-internal-link">CAP Theorem and Consistency Models</Link> for the split between stale search and authoritative booking. <Link prefetch={false} href="/system-design/core-concepts/31-system-design-interview-patterns" className="content-internal-link">System Design Interview Patterns</Link> covers how to structure the conversation.
            </p>
          </section>
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip the scale and revenue depth unless the interviewer pushes toward staff level.</p>
                <ul className="minute-cut-list">
                  <li>Room-night inventory (8 min)</li>
                  <li>Hold with 15-min TTL at checkout (9 min)</li>
                  <li>Row lock on confirm (8 min)</li>
                </ul>
              </li>
              <li>State the demand math early: 50M rooms at 65% occupancy with 3-night stays is about 10.8M confirmed bookings per day, or about 125 per second on average. Then name the 5K per second target as peak-second booking attempts (hold requests plus confirmations), which is about 15x headroom and not a sustained rate.</li>
              <li>Pooled inventory model: guests book a room type (such as Deluxe King for 3 nights) rather than a specific room, deferring physical room assignment to check-in.</li>
              <li>Controlled overbooking with no-show prediction: cap the overbooking ratio and reconcile with walk-in and no-show statistics daily.</li>
              <li>Atomic booking via <code>SELECT FOR UPDATE</code> on <code>room_inventory</code> rows across the date range to prevent double-booking under concurrent requests, locking in date order so overlapping stays cannot deadlock.</li>
              <li>Name the isolation level: READ COMMITTED with row locks is enough because inventory rows are pre-created, and SERIALIZABLE would only add retries on the hottest hotels.</li>
              <li>Search displays eventually consistent availability, while final atomic inventory verification occurs at booking time.</li>
              <li>A hold decrements the per room type and night availability counter atomically in a Lua script, and the counter is released on its 15-minute expiry or on cancel if checkout is abandoned, and payment runs before the locking transaction so row locks never span the card call.</li>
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
            <p>Sharding by hotel_id keeps every booking on one shard, which is what lets the confirm stay an ordinary ACID transaction instead of a distributed one. Search is the only cross-shard operation.</p>
            <p>The <code>room_inventory</code> shard key is <code>hotel_id</code>, so a booking transaction hits ONE shard (single-shard ACID transaction): 1M hotels / 16 shards = ~62,500 hotels per shard. Within each shard, <code>PARTITION BY RANGE (date)</code> gives 1 month per partition.</p>
            <FlowList items={[
              { title: "Find candidates.", children: "Elasticsearch returns matching hotels (not sharded by hotel)." },
              { title: "Read availability.", children: "Read each hotel's Redis availability bitmap, then group the cache misses by shard → fan-out availability queries." },
              { title: "Merge.", children: "Merge results → return to client with prices." },
            ]} />
            <p>The optimization is a Redis cache per hotel with an availability bitmap. Key: <code>avail:{"{hotel_id}"}:{"{room_type}"}:{"{month}"}</code>. Value: bitmask (1 bit per day, 1=available, 0=booked).</p>
          </section>

          <section>
            <h3>Race Condition: Isolation Levels</h3>
            <p>READ COMMITTED with FOR UPDATE is sufficient because the room_inventory rows are pre-created. A booking issues no INSERTs against inventory, only UPDATEs, so no new row can appear inside the locked date range and phantom reads cannot occur. FOR UPDATE makes a second transaction wait on the first, and once the first commits, READ COMMITTED lets the waiter re-read the latest committed count before it decides.</p>
            <p>SERIALIZABLE is not needed. It would only add serialization failures and client retries on exactly the hottest hotels, so a lock timeout incident is fixed by failing closed and adding a CHECK constraint rather than by raising the isolation level.</p>
          </section>

          <section>
            <h3>Pooled Inventory vs Named-Room Assignment</h3>
            <p>The choice decides how many rows a stay must lock and whether the guest can pick a specific room.</p>
            <ContentTable
              headers={["Approach", "How it works", "Pros", "Cons"]}
              rows={pooledVsNamedRows}
            />
            <p>Industry practice is pooled inventory for booking with named assignment at check-in. The exception is luxury hotels, which sell specific rooms.</p>
          </section>

          <section>
            <h3>Hold First vs Database First</h3>
            <p>The order of the hold, the payment and the inventory decrement decides where abandoned checkouts land and which failure the system must repair.</p>
            <ContentTable
              headers={["Approach", "How it works", "Pros", "Cons"]}
              rows={holdVsReserveRows}
            />
            <p>The Redis counter hold wins because abandoned checkouts are a normal part of traffic, since the hold-to-confirm target is only above 60%, and they should not write to the hottest PostgreSQL inventory rows. The occasional refund after an expired hold is a small price for that.</p>
          </section>

          <section>
            <h3>Eager Payment vs Lazy Payment</h3>
            <p>A common hybrid is to place an authorization hold at booking that validates the card, charge a no-show fee of 1 night if the guest does not cancel within the policy window, and charge non-refundable rates immediately in exchange for a discounted price.</p>
          </section>

          <section>
            <h3>Search Staleness vs Real-Time Availability</h3>
            <p>Showing live availability on every result would crush the database, while a cached bitmap trades a small booking failure rate for a much cheaper search path.</p>
            <p>The problem is search showing &quot;5 rooms available&quot;, the user clicking, and booking then failing.</p>
            <ContentTable
              headers={["Option", "Design", "Consequence"]}
              rows={[
                { option: "1. Real-time availability on every search result", design: "Check every result against the authoritative database", consequence: "50K searches/sec x 50 hotels = 2.5M DB queries/sec → DB dies" },
                { option: "2. Cached availability with staleness (Recommended)", design: "Redis bitmap per hotel, refreshed every 30 seconds and invalidated on every booking or cancellation (Kafka inventory-updates). Final check at booking time (authoritative DB with FOR UPDATE)", consequence: "Acceptable UX: < 1% of booking attempts fail due to staleness" },
                { option: "3. Pessimistic display", design: "Show fewer rooms than available", consequence: "Cache shows \"available\" only if real availability > 2" },
              ]}
            />
            <p>At the 5x holiday peak, Option 1 would grow from 2.5M to 12.5M database queries per second, so Option 1 cannot survive the peak. Option 2 is the recommended design, with Option 3 as an optional tweak that hides nearly sold-out hotels, and the locked check at booking time keeps correctness independent of how stale the bitmap is.</p>
          </section>
        </div>
      ),
    },
  ],
};
