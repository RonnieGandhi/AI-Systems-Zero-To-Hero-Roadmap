import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { architectureAscii, bookingFlowAscii, seatStatesAscii } from "./ascii";

const capacityRows = [
  { metric: "Active events at any time", calculation: "Given (assumption documented in value)", value: "50K" },
  { metric: "Seats per event (avg)", calculation: "Given (typical workload assumption)", value: "500" },
  { metric: "Total bookable seats", calculation: "Given (assumption documented in value)", value: "25M" },
  { metric: "Bookings / day", calculation: "Given", value: "5M" },
  { metric: "Peak bookings / sec (popular event on-sale)", calculation: "Given (peak on-sale spike, not avg)", value: "50K" },
  { metric: "Seat checks / sec (availability)", calculation: "Given (peak load assumption)", value: "500K" },
  { metric: "Temporary holds active at peak", calculation: "Given (peak load assumption)", value: "1M" },
];

const generalFaultToleranceRows = [
  { concern: "DB replication", solution: "PostgreSQL synchronous standby with automated failover provides near-zero RPO for acknowledged booking writes while the standby is healthy" },
  { concern: "Redis Cluster", solution: "3 masters and 3 replicas for seat locks, providing automatic failover if a master dies" },
  { concern: "Kafka durability", solution: "Replication factor 3, minimum in-sync replicas 2, and acks=all provide durable event replication while consumers remain idempotent" },
  { concern: "Idempotency keys", solution: "Enforced on hold, booking confirmation, and payment APIs so client retries do not create duplicate reservations, tickets, or charges" },
  { concern: "Circuit breaker", solution: "Configured between Booking Service and Payment Gateway so external payment outages fail fast while hold expiry and reconciliation protect seat inventory" },
  { concern: "Health checks", solution: "Load balancer actively monitors all service instances every 5 seconds" },
  { concern: "Multi-AZ deployment", solution: "All critical services deployed across 3 availability zones" },
];

const kafkaEventDesign = `Topic: seat-status-changes
  Partitions: 64 (partition by show_id so all seat deltas for one show remain ordered)
  Retention: 24h (supports real-time seat maps while analytics sinks to data warehouse)
  Producers: Seat Status Outbox Publisher after Booking Service or Hold Expiry Worker commits state
  Consumers: Seat Map Service (WebSocket fan-out), availability cache updater, analytics

Topic: booking-events
  Partitions: 32 (partition by booking_id)
  Retention: 30 days
  Producers: Booking Service outbox publisher (pending_capture, confirmed, cancelled)
  Consumers: Notification Service, waitlist consumer, analytics (ClickHouse)

Topic: payment-events
  Partitions: 16 (partition by payment_id)
  Producers: Payment Service outbox publisher after local payment state commits (authorized, captured, voided, refunded)
  Consumers: Booking Service, reconciliation workers

Topic: notification-events
  Partitions: 16 (partition by user_id)
  Producers: Notification Service
  Consumers: email/SMS/push workers

Replication factor: 3, min.insync.replicas: 2, producer acks: all
Reliability pattern: PostgreSQL transaction writes authoritative seat state and an outbox record atomically. The outbox publisher delivers Kafka events at least once, and downstream consumers deduplicate by event_id.
Sync path: Redis atomic pre-gate → PostgreSQL authoritative hold transaction → return hold_id
Async path: seat map push, analytics, notifications, search updates`;

const commonApiErrors = buildApiErrors(["payment"], []);

export const content: ProblemContent = {
  slug: "23-ticketing-system",
  quickCard: {
    kind: "hld",
    archetype: "A contention problem where huge crowds fight for finite seats. A waiting room throttles admission, Redis gates holds and PostgreSQL decides ownership.",
    decisions: [
      { choice: "Virtual waiting room issuing signed queue tokens", why: "Admission matches database capacity, and hold endpoints require the 10 minute JWT so bots cannot go direct." },
      { choice: "Atomic multi-seat hold in a Redis Lua script", why: "All requested seats lock or none do. A show-level hash tag keeps them in one cluster slot, each with a 600 second TTL." },
      { choice: "PostgreSQL as the authoritative seat state", why: "Rows lock in deterministic order, a conditional update sets held, and key `(show_id, seat_id)` gives one row per seat." },
      { choice: "Hybrid locking instead of pure pessimistic or optimistic", why: "`SELECT FOR UPDATE` exhausts connection pools and version checks cause retry storms, so Redis absorbs the burst." },
      { choice: "Book as `pending_capture` and capture payment after commit", why: "No database transaction stays open across a PSP call. A reconciliation worker settles unknown capture outcomes." },
    ],
    numbers: [
      { label: "peak bookings per second on-sale", value: "50K" },
      { label: "seat availability checks per second", value: "500K" },
      { label: "hold acquisition p99 target", value: "< 500ms" },
      { label: "seat hold TTL during checkout", value: "10 minutes" },
    ],
    failures: [
      { what: "Redis claims a hold but PostgreSQL shows the seat free", fix: "PostgreSQL wins. Evict the invalid Redis key and reject the hold with HTTP 409 Conflict." },
      { what: "Payment capture outcome is unknown after a timeout", fix: "Booking stays `pending_capture` while a worker queries the PSP with the same idempotency key, then confirms or releases seats." },
      { what: "The hold expiry worker stalls and seats stay held", fix: "Expire only holds past `held_until`, release seats by `hold_id`, restart the worker, and pause admissions if needed." },
    ],
    followUps: [
      "How does general admission work when there is no per-seat row to lock?",
      "How do you set the waiting room admission rate for a 5,000 seat event?",
      "What happens when a hold expires while the user is on the payment screen?",
    ],
  },
  stars: 4,
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Ticketmaster", "Amazon", "Google"],
  apiErrorDomains: ["payment"],
  relatedConcepts: [
    "07-cap-theorem-and-consistency-models",
    "13-redis-patterns-for-interview-systems",
    "31-system-design-interview-patterns",
    "11-distributed-transactions-2pc-vs-saga",
    "42-transaction-isolation-and-mvcc",
  ],
  seniorDepth: {
    slug: "23-ticketing-system",
    targetLevel: "senior",
    sheetGuidance: {
      arch25: "Concurrency under contention. Nail the seat map model, lock TTL semantics, pessimistic vs optimistic locking trade-offs, double booking prevention, and the fair waiting queue.",
      arch50: "Add dynamic pricing tiers, season ticket holder priority, and the resale marketplace with transfer locks.",
      arch75: "Staff depth: prove correctness under partition and explain how Ticketmaster scale on-sales differ from normal checkout traffic.",
    },
    preamble: {
      prompt: "Design an online ticketing system like Ticketmaster. Users browse events, select seats from a venue map, and purchase tickets. Prevent double booking when thousands of users compete for the same seats during a popular on-sale.",
      clarifyingQuestions: [
        {
          question: "Reserved seating or general admission?",
          why: "Reserved seating requires seat level locking with an interactive venue map, whereas general admission uses a shared inventory counter and does not need one lock per physical seat.",
        },
        {
          question: "On-sale spike: how many concurrent users compete during hot events?",
          why: "Handling 500,000 users competing for 20,000 seats produces extreme contention, which drives the need for a virtual waiting room, bounded admission, and granular seat locking.",
        },
        {
          question: "Lock duration: how long can a user hold seats before completing payment?",
          why: "A 7 to 10 minute window is a common product choice. A shorter window increases checkout failures, while a longer window keeps seats unavailable during a sellout event.",
        },
        {
          question: "Optimistic or pessimistic locking acceptable?",
          why: "Pessimistic row locking provides strong safety but can serialize hot seat access. Optimistic locking works under lighter contention but can produce a large retry storm during major on-sales.",
        },
      ],
      inScope: [
        "Venue seat map and availability model",
        "Seat locking with TTL during checkout",
        "Double booking prevention under concurrency",
        "Waiting queue and virtual waiting room for hot on-sales",
        "Order completion and ticket issuance",
      ],
      outOfScope: [
        "Payment provider internals and payment network processing",
        "Secondary resale marketplace full design",
        "Venue access control and barcode scanning at gate",
        "Full production dynamic pricing strategy and optimization",
      ],
      assumptions: [
        "Reserved seating, venues up to 80K seats",
        "Hot on-sale: 500K concurrent users, 20K seats",
        "10-min seat lock TTL during checkout",
        "Zero double-booking tolerance (hard requirement)",
      ],
    },
    probes: [
      {
        question: "How do you model seats and availability?",
        answer: "The seat map hierarchy models venue, section, row, and individual seat. Each seat corresponds to one database row containing show_id, section, row, seat number, status, hold_id, held_by, held_until, booked_by, booking_id, and version. The status enum consists of available, held, or booked states. The client loads the static layout as JSON or SVG, then receives a compressed availability bitmap with one bit per seat or real-time WebSocket seat deltas. Rather than querying 80,000 rows individually, the system serves a compact availability vector of approximately 10 KB. PostgreSQL is the authoritative source of truth for seat state and transactions, while Redis accelerates reads and reservation admission.",
        level: "senior",
      },
      {
        question: "Seat locking with TTL: what is the exact mechanism?",
        answer: "When a user selects seats, the client invokes POST /hold with show_id, seat_ids, booking_token, and an idempotency key. Redis first runs an atomic multi-seat Lua script. The script uses seat keys such as seat:{show_id}:{seat_id}:lock, where the Redis hash tag keeps all seats for one show on the same cluster slot. If any key already belongs to another hold, the script rejects the request. If all keys are available, it stores the hold_id with a 600 second TTL. The Booking Service then opens a PostgreSQL transaction, locks the requested seat rows in a deterministic order, and updates every requested seat from available or expired to held, setting hold_id, held_by, and held_until. The same transaction decrements shows.available_seats only for seats that were actually available before the transition. If an expired hold is reclaimed before the expiry worker releases it, that seat was already excluded from available_seats, so reclaiming it does not decrement the count again. The transaction records the hold and an outbox event atomically. If any seat fails the compare-and-swap condition, the database transaction rolls back and Redis locks are released only when their value still matches the same hold_id. PostgreSQL remains authoritative, while Redis is a fast admission gate. A repeated hold request with the same idempotency key returns the original hold instead of creating another reservation.",
        level: "senior",
      },
      {
        question: "Pessimistic vs optimistic locking: when should each be used?",
        answer: "Pessimistic locking through SELECT FOR UPDATE locks the seat row during the transaction. It is safe and serial for a contested seat, but it collapses during major on-sales when hundreds of thousands of transactions wait on hot rows and exhaust database connection pools. Optimistic locking through compare-and-swap or version checks avoids row locks during reads and detects conflicts during writes. Under severe contention, however, a large fraction of attempts can fail and retry, producing a thundering herd. Production architectures use a hybrid model. Redis atomic reservations absorb the initial burst, and the virtual waiting room admits a controlled number of users per second so PostgreSQL transactions stay within safe capacity.",
        level: "staff",
      },
      {
        question: "How do you guarantee zero double-booking?",
        answer: "The core invariant is that each physical seat has exactly one authoritative row for a show, enforced by the primary key (show_id, seat_id). The state machine allows available to held only when the seat is available or its previous hold has expired, and allows held to booked only when the hold_id and user match and the hold has not expired. Every transition uses an atomic conditional update inside a PostgreSQL transaction. Redis never becomes the source of truth. Payment and booking retries use idempotency keys, and the booking transaction records an outbox event atomically with the seat state. A background reconciliation worker verifies that payment, booking, and ticket states converge. This prevents two concurrent transactions from both claiming the same authoritative seat row.",
        level: "senior",
      },
      {
        question: "Virtual waiting room: how does it work fairly?",
        answer: "When an on-sale event opens, the system directs traffic to a waiting room instead of allowing every user to hit the seat map. Users arriving before the sale cutoff receive a randomized lottery rank. Users arriving after the cutoff join the queue in arrival order. This preserves a fair opening while preventing clients from gaining an advantage simply by opening connections earlier. The queue admits users at a steady rate, such as 5,000 users per minute, matched to database capacity. When a user reaches the front, the service issues a signed JWT queue token that is valid for 10 minutes and required by hold endpoints. WebSocket notifications are an optimization because the client can also poll queue status. Anti-bot protections include proof of work, CAPTCHA verification, device and account rate limits, and enforcement of the signed queue token at the booking boundary.",
        level: "staff",
      },
      {
        question: "User lock expires at payment screen: what happens?",
        answer: "The client displays a countdown synchronized with server time. At 60 seconds before expiration, the UI may offer one server-side five minute extension if the user is actively completing checkout, with a strict limit of one extension per session. The extension updates the authoritative held_until value in PostgreSQL and refreshes the matching Redis lock TTL. When a hold expires without payment, the expiry worker marks the hold expired, releases only seats that still reference that hold_id, updates the available count, and publishes seat release events. If payment capture is in flight, the Payment Service checks the hold state before capturing. If the hold has lapsed, the authorization is voided. A booking is not marked confirmed until payment capture succeeds.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Simple reserved seating",
        description: "Monolithic service paired with PostgreSQL. Pessimistic row locks manage seat holds with a 10 minute TTL enforced by a scheduled job. Without a waiting room, all users access the seat map directly, which functions well for venues with fewer than 5,000 seats under normal sales volume.",
        components: [
          "Monolith",
          "PostgreSQL row locks",
          "TTL cron",
          "Static seat map",
        ],
        trigger: "An on-sale event for a 20,000-seat arena exhausted the database connection pool within 30 seconds.",
      },
      {
        phase: "Phase 2: Redis gate and waiting room",
        description: "A virtual waiting room admits rate-limited batches of buyers. Redis SET NX provides a fast reservation gate before database transactions, while WebSockets broadcast live seat map availability changes. Read replicas handle browsing queries while writes route strictly to the primary database.",
        components: [
          "Waiting room",
          "Redis SETNX gate",
          "WebSocket availability",
          "CAS seat transaction",
          "Read replicas",
        ],
        trigger: "A double-booking race condition between application servers occurred before the Redis gate and authoritative database transition checks were introduced.",
      },
      {
        phase: "Phase 3: High-concurrency on-sale platform",
        description: "Event-sharded seat databases isolate high-demand on-sales. CockroachDB supports multi-region inventory where the product requires it, seat inventory pre-loads into Redis for fast admission, and real-time queues display estimated wait times.",
        components: [
          "Event sharding",
          "Redis accelerated hold gate",
          "CockroachDB",
          "Lottery mode",
          "Queue ETA",
        ],
        trigger: "International tour sales required simultaneous ticketing across multiple geographic regions without split-brain inventory writes.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Double-booking rate",
          target: "0",
          rationale: "A non-negotiable invariant because duplicate ticketing creates severe legal and operational issues.",
        },
        {
          metric: "Hold acquisition p99",
          target: "< 500ms",
          rationale: "Provides responsive visual feedback when users click individual seats on the venue map.",
        },
        {
          metric: "Waiting room admission accuracy",
          target: "100%",
          rationale: "Ensures every issued queue token corresponds to an authorized user.",
        },
        {
          metric: "Availability broadcast lag",
          target: "< 1 sec",
          rationale: "Keeps client seat maps synchronized with releases and holds in near real time.",
        },
      ],
      incidents: [
        {
          scenario: "TTL cleanup worker stalls, leaving thousands of seats locked as held",
          detection: "Available seat counts approach zero despite low completed sales, while lock expiration timestamps are in the past.",
          mitigation: "Execute an emergency cleanup query that marks only expired active holds as expired, release seats tied to those hold_ids, restore the background worker, and temporarily pause on-sale admissions if necessary.",
        },
        {
          scenario: "Waiting room bypass where automated bots target hold endpoints directly",
          detection: "Hold request volume exceeds waiting room admission rates by an order of magnitude while queue depth remains stable.",
          mitigation: "Require a signed queue token in hold middleware, rotate cryptographic keys, block offending IP ranges, and trigger CAPTCHA or additional proof challenges for suspicious clients.",
        },
        {
          scenario: "Split-brain double-booking during database failover",
          detection: "Multiple confirmation records or customer support alerts appear for the exact same seat.",
          mitigation: "Use synchronous replication for the seat partition, favor unavailability over inconsistent writes, investigate fencing and failover correctness, and issue automated refunds with alternative seating for any externally visible inconsistency.",
        },
      ],
      costDrivers: [
        "Database transaction capacity during on-sales: 5,000 holds per minute with provisioned IOPS scaled for two-hour sales windows.",
        "WebSocket gateway infrastructure: memory overhead supporting 500,000 concurrent client connections.",
        "Waiting room compute resources: primarily stateless workers and lightweight Redis sorted sets compared to database row contention costs.",
      ],
      multiRegion: "Seat inventory for a given venue resides in a single primary region with single-writer semantics. Global users route directly to that region during on-sale events. Content delivery networks serve static seat map layouts and venue assets but never cache dynamic seat availability. Multi-region failover pauses active sales rather than attempting active-active writes across the same seat rows.",
    },
  },
  title: "Design a Ticketing System (BookMyShow / Ticketmaster)",
  order: 23,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about reserved vs general admission seating, hold duration during checkout, and cancellation policies. Virtual waiting rooms for hot on-sales are almost always discussed.</p>
          <ul>
            <li><strong>Browse events</strong>: Search and browse movies, concerts, and sports events by location, date, and genre.</li>
            <li><strong>View available seats</strong>: Display the venue seat map with real time availability states across available, held, and booked seats.</li>
            <li><strong>Select seats</strong>: Support specific seat selection for reserved seating, or ticket quantity selection for general admission.</li>
            <li><strong>Temporary hold</strong>: Selected seats are temporarily held for 5 to 10 minutes while the user completes checkout.</li>
            <li><strong>Book and Pay</strong>: Complete booking through integration with a payment gateway.</li>
            <li><strong>Booking confirmation</strong>: Issue digital tickets with QR codes through email and mobile app notifications.</li>
            <li><strong>Cancel and Refund</strong>: Cancel bookings and process customer refunds according to event cancellation policies.</li>
            <li><strong>Waiting list</strong>: Allow users to join a priority waiting list when a show is completely sold out.</li>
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
          <p>Interviewers focus heavily on preventing double booking in this problem. Strong consistency on seat holds drives the concurrency strategy and should be stated before drawing the venue seat map.</p>
          <ul>
            <li><strong>Strong Consistency</strong>: Two users must not book the same seat, which is the foremost constraint of the system.</li>
            <li><strong>High Availability</strong>: 99.99% system availability for event browsing and queue admission.</li>
            <li><strong>Low Latency</strong>: Seat availability map loads in under 200 ms.</li>
            <li><strong>Handle Traffic Spikes</strong>: Popular events such as stadium tours or movie premieres can drive over 1M users hitting the system simultaneously.</li>
            <li><strong>Fair Booking</strong>: Queue admission controls and randomized opening ranks prevent automated clients from consuming inventory ahead of admitted users.</li>
            <li><strong>Idempotent Operations</strong>: Network retries and duplicate callbacks must never produce duplicate seat bookings or double charges.</li>
            <li><strong>Scalability</strong>: Support 1,000 or more concurrent events and over 10M bookings per day during peak seasons.</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <p>Run this math before you pick a locking strategy. Seats per event and concurrent buyers during on-sale tell you whether Redis atomic holds plus a virtual queue are mandatory.</p>
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="text" code={`Scale challenge: 1M users hitting 'Buy' at 10:00:00 AM.
Needs Virtual Queue to protect the transactional database.`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: state your concurrency strategy for hot on-sales before drawing the seat map.</p>
          </div>
          <p>
            We hold seats with short lived reservations, confirm them after successful payment capture, and release them when their hold expires. The lifecycle is coordinated through an atomic reservation workflow with PostgreSQL as the authoritative inventory store and Redis as the fast reservation gate.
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
          <section>
            <h3>1. Complete Booking Flow: Step-by-Step Sequence</h3>
            <p>Seat inventory locking forms the central challenge of the system. We walk through reservation, payment, and release flows before examining supporting services.</p>
            <AsciiDiagram diagram={bookingFlowAscii} />
          </section>

          <section>
            <h3>2. Seat Lifecycle and States</h3>
            <p>Each seat transitions through available, held, and booked states. Defining this lifecycle upfront clarifies concurrency boundaries before addressing database locks.</p>
            <AsciiDiagram diagram={seatStatesAscii} />
          </section>

          <section>
            <h3>3. API Gateway: First Line of Defense</h3>
            <p>Centralize authentication, rate limiting, and traffic routing before incoming requests reach downstream services.</p>
            <ul>
              <li><strong>Bot detection</strong>: Use TLS signals, JavaScript challenges, device signals, and behavioral checks. Avoid relying on a single browser fingerprint because determined automation can mimic browser clients.</li>
              <li><strong>Rate limiting</strong>: Enforce token bucket limits per IP and per authenticated user on booking endpoints. Example limits are 100 requests per minute per IP and 50 requests per minute per authenticated user.</li>
              <li><strong>Virtual queue gate</strong>: For high demand events, route booking attempts through the Virtual Queue Service instead of allowing direct access to the Booking Service.</li>
              <li><strong>JWT validation</strong>: Verify cryptographic queue tokens and confirm valid event identifiers, user identity, queue issuance time, and expiration.</li>
            </ul>
          </section>

          <section>
            <h3>4. Event and Search Service</h3>
            <p>Event browsing is read heavy, so show metadata is indexed separately from the transactional seat inventory database.</p>
            <ul>
              <li><strong>Catalog management</strong>: Manage CRUD operations for events, venues, shows, and tiered pricing configurations.</li>
              <li><strong>Search indexing</strong>: Elasticsearch clusters index event titles, categories, cities, venue locations, artist names, and search tags.</li>
              <li><strong>Metadata caching</strong>: Redis caches frequently accessed event metadata such as posters, descriptions, and show schedules with a 5 minute TTL.</li>
              <li><strong>Catalog persistence</strong>: A relational database stores structured event hierarchies and uses read replicas for browse traffic. Inventory state remains separate from catalog state.</li>
            </ul>
          </section>

          <section>
            <h3>5. General Admission Inventory Path</h3>
            <p>For general admission events there is no physical seat row to lock. The system maintains a durable inventory count in PostgreSQL and uses an atomic Redis counter as a fast admission gate. The same virtual waiting room limits the number of buyers allowed to decrement inventory concurrently, and the final inventory transition is committed transactionally so retries cannot allocate more tickets than remain available.</p>
          </section>

          <section>
            <h3>6. Booking Service: Multi Seat Atomic Hold (Lua Script)</h3>
            <p>Multiple seat holds must be atomic so that a Lua script in Redis prevents partial reservations. When a user selects several seats, all must be acquired atomically. If any single seat is unavailable, none are reserved.</p>
            <CodeBlock language="lua" code={`-- Redis Lua script: atomic multi-seat hold
-- KEYS = list of seat lock keys for the same show
-- ARGV[1] = hold_id, ARGV[2] = TTL in seconds

-- Phase 1: Check all seats are available
for i, key in ipairs(KEYS) do
    if redis.call('EXISTS', key) == 1 then
        return {0, key}  -- FAIL: seat already held
    end
end

-- Phase 2: Lock all seats atomically
for i, key in ipairs(KEYS) do
    redis.call('SET', key, ARGV[1], 'EX', ARGV[2])
end

return {1, 'OK'}  -- SUCCESS: all seats held`} />
            <p><strong>Why Lua script?</strong> Redis executes Lua scripts atomically within its single threaded execution context. No conflicting command can interleave between the initial checks and the subsequent set operations on that shard. All seat keys use the same Redis hash tag for a show so a multiple seat hold stays within one cluster slot.</p>
            <p>Redis is only an admission gate. PostgreSQL performs the authoritative hold transition and updates <code>shows.available_seats</code> in the same transaction as the seat rows and hold record.</p>
            <CodeBlock language="sql" code={`BEGIN;

-- 1. Lock the requested seats in deterministic order
SELECT seat_id, status, held_until
FROM seats
WHERE show_id = $1
  AND seat_id = ANY($2)
ORDER BY seat_id
FOR UPDATE;

-- 2. Verify every requested seat is available or has an expired hold
--    Count seats that were already available before this transition.

-- 3. Transition the requested seats to HELD
UPDATE seats
SET status = 'held',
    held_by = $3,
    hold_id = $4,
    held_until = NOW() + INTERVAL '10 minutes',
    version = version + 1
WHERE show_id = $1
  AND seat_id = ANY($2)
  AND (status = 'available' OR held_until < NOW());

-- 4. Verify row count = requested seat count

-- 5. Decrement only seats that were actually available before the transition
UPDATE shows
SET available_seats = available_seats - $5
WHERE show_id = $1
  AND available_seats >= $5;

-- 6. Insert the hold and its transactional outbox event
-- 7. Commit
COMMIT;`} />
          </section>

          <section>
            <h3>7. Booking Confirmation: Database Transaction and Payment State</h3>
            <p>Payment authorization happens outside the PostgreSQL transaction. The database transaction promotes the valid Redis backed hold into a durable booking state. The previously persisted payment authorization is verified from local payment state before the transaction, and capture happens after the database commit. This avoids holding a database transaction open across a third party payment call.</p>
            <CodeBlock language="sql" code={`BEGIN;

-- 1. Verify the hold and lock its row
SELECT hold_id, user_id, show_id, seat_ids, quoted_total_amount, hold_expires_at
FROM seat_holds
WHERE hold_id = $1
  AND user_id = $2
  AND status = 'active'
  AND hold_expires_at > NOW()
FOR UPDATE;

-- 2. Authorization was already persisted by the Payment Service before this transaction.
--    Do not make a network call to the Payment Service or external PSP while this transaction is open.

-- 3. Promote every held seat owned by this hold to BOOKED
UPDATE seats
SET status = 'booked',
    booked_by = $2,
    booking_id = $3,
    version = version + 1
WHERE show_id = $4
  AND seat_id = ANY($5)
  AND status = 'held'
  AND hold_id = $1
  AND held_by = $2;

-- 4. Verify row count = expected seat count

-- 5. Persist the booking as pending_capture
INSERT INTO bookings (
    booking_id, user_id, show_id, hold_id, seat_ids,
    total_amount, payment_id, status, idempotency_key, booked_at
)
VALUES (
    $3, $2, $4, $1, $5,
    $6, $7, 'pending_capture', $8, NOW()
);

-- 6. Record the booking event in the outbox
INSERT INTO booking_outbox (event_id, booking_id, event_type, payload, created_at)
VALUES ($10, $3, 'pending_capture', $11, NOW());

-- 7. Insert the audit record
INSERT INTO booking_audit_log (booking_id, action, actor, details, created_at)
VALUES ($3, 'BOOKING_COMMITTED_PENDING_CAPTURE', $2, '{"seats": ...}', NOW());

-- 8. Record the seat status outbox event in the same transaction
INSERT INTO seat_status_outbox (event_id, show_id, seat_ids, status, created_at)
VALUES ($9, $4, $5, 'booked', NOW());

COMMIT;

-- Outside the transaction:
-- 9. Capture payment using an idempotency key.
-- 10. On capture success, mark booking confirmed and write the confirmed booking event outbox record.
-- 11. On capture failure, release the booking or start the compensation workflow.`} />
            <p>Using a pending_capture state closes the sequencing gap between database commit and payment capture. A reconciliation worker handles ambiguous capture outcomes by querying the payment provider and then converges the booking to confirmed, cancelled, or refunded.</p>
          </section>

          <section>
            <h3>8. Virtual Queue Service: Handling 1M Simultaneous Users</h3>
            <p>The virtual queue provides admission control before traffic reaches the booking service during high demand on-sales. For hot events, users enter a queue backed by Redis. A background worker drains the queue at a controlled rate matched to database capacity, issuing a signed JWT token required for booking.</p>
            <CodeBlock language="python" code={`# Queue drainer worker loop
while True:
    # Pop the next batch of users whose turn has arrived
    users = redis.zpopmin(f"queue:{event_id}", count=BATCH_SIZE)

    for user_id, score in users:
        token = jwt.encode({
            "user_id": user_id,
            "event_id": event_id,
            "issued_at": now(),
            "expires_at": now() + timedelta(minutes=10),
            "max_tickets": 4
        }, SECRET_KEY)

        # Notify the user. The client can also poll queue status.
        push_notification(user_id, {"status": "your_turn", "booking_token": token})

    sleep(BATCH_SIZE / DRAIN_RATE)`} />
          </section>

          <section>
            <h3>9. Seat Map Service: Real Time Availability Push</h3>
            <p>Pushing seat map updates over WebSockets lets users see holds and expirations in real time. The Booking Service records the authoritative state change and its outbox event, then Kafka fans updates out to WebSocket gateway instances. Kafka preserves ordering for a show within the seat status topic, and clients can refresh the full seat map after reconnect or when an update gap is detected.</p>
            <CodeBlock language="json" code={`{
  "type": "seat_update",
  "show_id": "show-uuid",
  "updates": [
    {"seat_id": "P-A1", "status": "held"},
    {"seat_id": "P-A2", "status": "held"}
  ]
}`} />
          </section>

          <section>
            <h3>10. Payment Service: Authorize, Capture, and Reconcile</h3>
            <p>Idempotency keys and separate authorization and capture phases prevent duplicate charges during network retries while avoiding external payment calls inside database transactions. If the hold is no longer valid after authorization, the authorization is voided and no booking is created.</p>
            <ul>
              <li><strong>Authorize first</strong>: The Payment Service authorizes the amount against the hold before the booking transaction. The authorization result is persisted locally and can be checked by the Booking Service before the seat transaction begins.</li>
              <li><strong>Capture after commit</strong>: The Booking Service commits the seat state and booking as pending_capture, then calls capture with the same idempotency key.</li>
              <li><strong>Reconcile unknown outcomes</strong>: If capture times out, a reconciliation worker queries the payment provider before deciding whether to confirm, void, refund, or release the booking.</li>
              <li><strong>Idempotent execution</strong>: Every payment attempt carries an idempotency key tied to the hold_id and request hash, so retries return the original result instead of creating a second charge.</li>
            </ul>
          </section>

          <section>
            <h3>11. Hold Expiry Worker: Background Cleanup</h3>
            <p>Background workers poll for expired holds and restore unpurchased seats to available inventory. The availability count is increased only for seats that the worker actually transitions from held to available. Cleanup must be idempotent because multiple workers can observe the same expiration.</p>
            <CodeBlock language="python" code={`# Runs every 30 seconds
def cleanup_expired_holds():
    db.begin_transaction()

    expired = db.query("""
        SELECT hold_id, show_id, seat_ids
        FROM seat_holds
        WHERE status = 'active' AND hold_expires_at < NOW()
        FOR UPDATE SKIP LOCKED
        LIMIT 500
    """)

    redis_releases = []

    for hold in expired:
        changed = db.execute("""
            UPDATE seat_holds
            SET status = 'expired'
            WHERE hold_id = %s
              AND status = 'active'
              AND hold_expires_at < NOW()
        """, hold.hold_id)

        if changed.rowcount != 1:
            continue

        released_ids = db.query("""
            UPDATE seats
            SET status = 'available',
                held_by = NULL,
                hold_id = NULL,
                held_until = NULL,
                version = version + 1
            WHERE show_id = %s
              AND hold_id = %s
              AND status = 'held'
            RETURNING seat_id
        """, hold.show_id, hold.hold_id)

        db.execute("""
            UPDATE shows
            SET available_seats = available_seats + %s
            WHERE show_id = %s
        """, len(released_ids), hold.show_id)

        if released_ids:
            db.execute("""
                INSERT INTO seat_status_outbox (event_id, show_id, seat_ids, status, created_at)
                VALUES (%s, %s, %s, 'available', NOW())
            """, uuid4(), hold.show_id, released_ids)
            redis_releases.append((hold.show_id, hold.hold_id, released_ids))

    db.commit()

    for show_id, hold_id, released_ids in redis_releases:
        # Redis locks are removed only when the stored value still matches hold_id.
        redis.release_matching_locks(show_id, released_ids, hold_id)`} />
          </section>

          <section>
            <h3>12. Notification Service</h3>
            <p>Dedicated notification workers isolate third party delivery channels and retry logic.</p>
            <ul>
              <li>Consumes <code>booking-events</code> and <code>notification-events</code> from Kafka.</li>
              <li>Dispatches digital ticket QR codes, booking confirmations, and cancellation notices across email, SMS, and mobile push notifications.</li>
              <li>Enforces idempotency on <code>booking_id</code> and notification type so a replayed event does not send duplicate customer messages.</li>
              <li>Customer booking confirmations and ticket delivery are triggered only by the <code>confirmed</code> booking event. <code>pending_capture</code> is an internal reconciliation state and must not generate a confirmed-ticket notification.</li>
            </ul>
          </section>

          <section>
            <h3>13. Event Bus Design (Kafka)</h3>
            <p>The event bus decouples producers from consumers and buffers asynchronous traffic spikes across the platform.</p>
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
            <h3>Service Interfaces and Domain Types</h3>
            <p>The core API manages event discovery, queue admission, atomic seat holds, and idempotent checkout confirmation. Domain types make the contracts explicit.</p>
            <CodeBlock language="typescript" code={`export type UUID = string;
export type SeatId = string;

export type SeatStatus = "available" | "held" | "booked";

export interface Money {
  amountMinor: number;
  currency: string;
}

export interface Seat {
  seatId: SeatId;
  section: string;
  row: string;
  seatNumber: number;
  status: SeatStatus;
  price: Money;
}

export interface EventSummary {
  eventId: UUID;
  title: string;
  category: string;
  city: string;
  venueName: string;
}

export interface ShowDetails {
  eventId: UUID;
  title: string;
  shows: ShowSummary[];
}

export interface ShowSummary {
  showId: UUID;
  showTime: string;
  availableSeats: number;
}

export interface SeatMapAvailability {
  showId: UUID;
  layoutVersion: number;
  seats: Seat[];
}

export interface QueuePosition {
  queueId: UUID;
  position: number;
  estimatedWaitSeconds: number;
}

export interface QueueStatusToken {
  status: "waiting" | "your_turn" | "expired";
  bookingToken?: string;
  maxTickets?: number;
}

export interface HoldSeatsRequest {
  showId: UUID;
  seatIds: SeatId[];
  bookingToken: string;
}

export interface HoldSeatsResponse {
  holdId: UUID;
  showId: UUID;
  seatIds: SeatId[];
  quotedTotal: Money;
  expiresAt: string;
  ttlSeconds: number;
}

export interface ConfirmBookingRequest {
  holdId: UUID;
  paymentMethodId: UUID;
}

export interface BookingConfirmation {
  bookingId: UUID;
  userId: UUID;
  showId: UUID;
  seatIds: SeatId[];
  totalAmount: Money;
  paymentId: UUID;
  status: "pending_capture" | "confirmed" | "failed";
  ticketQrUrls?: string[];
  confirmedAt?: string;
}

export interface CancellationResult {
  status: "cancelled";
  refundedAmount: Money;
}

export interface TicketingService {
  searchEvents(city: string, category?: string, query?: string): Promise<EventSummary[]>;
  getShowDetails(eventId: UUID): Promise<ShowDetails>;
  getSeatMap(eventId: UUID, showId: UUID): Promise<SeatMapAvailability>;
  joinVirtualQueue(eventId: UUID, showId: UUID): Promise<QueuePosition>;
  pollQueueStatus(queueId: UUID): Promise<QueueStatusToken>;
  holdSeats(request: HoldSeatsRequest, idempotencyKey: string): Promise<HoldSeatsResponse>;
  confirmBooking(request: ConfirmBookingRequest, idempotencyKey: string): Promise<BookingConfirmation>;
  cancelBooking(bookingId: UUID, idempotencyKey: string): Promise<CancellationResult>;
}`} />
          </section>

          <section>
            <h3>Search Events</h3>
            <CodeBlock language="http" code={`GET /api/v1/events?city=mumbai&category=movie&date=2026-03-13&q=avengers&sort=popularity&page=1&limit=20`} />
          </section>

          <section>
            <h3>Get Event Details and Show Times</h3>
            <CodeBlock language="http" code={`GET /api/v1/events/{event_id}
Response: 200 OK
{
  "event_id": "evt-uuid",
  "title": "Avengers: Secret Wars",
  "shows": [
    {
      "show_id": "show-uuid-1",
      "show_time": "2026-03-13T14:00:00+05:30",
      "available_seats": 125,
      "sections": [
        {"name": "Premium", "price": 800, "available": 20, "total": 50}
      ]
    }
  ]
}`} />
          </section>

          <section>
            <h3>Get Seat Map (Real Time)</h3>
            <CodeBlock language="http" code={`GET /api/v1/events/{event_id}/shows/{show_id}/seats`} />
          </section>

          <section>
            <h3>Join Virtual Queue</h3>
            <CodeBlock language="http" code={`POST /api/v1/queue/join
{
  "event_id": "evt-uuid",
  "show_id": "show-uuid"
}
Response: 200 OK
{
  "queue_id": "q-uuid",
  "position": 4523,
  "estimated_wait_seconds": 180
}`} />
          </section>

          <section>
            <h3>Poll Queue Status</h3>
            <CodeBlock language="http" code={`GET /api/v1/queue/status/{queue_id}
Response (your turn): 200 OK
{
  "status": "your_turn",
  "booking_token": "eyJhbGciOiJIUzI1NiIs...",
  "max_tickets": 4
}`} />
          </section>

          <section>
            <h3>Hold Seats</h3>
            <CodeBlock language="http" code={`POST /api/v1/bookings/hold
Idempotency-Key: hold-idem-uuid-123
{
  "show_id": "show-uuid",
  "seat_ids": ["P-A1", "P-A4"],
  "booking_token": "eyJhbGciOiJIUzI1NiIs...",
  "idempotency_key": "hold-idem-uuid-123"
}`} />
          </section>

          <section>
            <h3>Confirm Booking (Pay and Book)</h3>
            <CodeBlock language="http" code={`POST /api/v1/bookings/confirm
Idempotency-Key: idem-uuid-12345
{
  "hold_id": "hold-uuid",
  "payment_method_id": "pm-uuid"
}`} />
          </section>

          <section>
            <h3>Cancel Booking</h3>
            <CodeBlock language="http" code={`POST /api/v1/bookings/{booking_id}/cancel
Idempotency-Key: cancel-idem-uuid-123`} />
          </section>

          <section>
            <h3>Join Waitlist</h3>
            <CodeBlock language="http" code={`POST /api/v1/waitlist
{
  "show_id": "show-uuid",
  "requested_seats": 2,
  "preferred_section": "Premium"
}`} />
          </section>

          <section>
            <h3>Get User's Bookings</h3>
            <CodeBlock language="http" code={`GET /api/v1/users/me/bookings?status=confirmed&page=1`} />
          </section>

          <section>
            <h3>Payment Service APIs (Internal and Gateway)</h3>
            <CodeBlock language="http" code={`POST /api/v1/internal/payments/authorize
Idempotency-Key: hold-uuid
{
  "hold_id": "hold-uuid",
  "amount_minor": 29999,
  "payment_method": "credit_card",
  "idempotency_key": "hold-uuid"
}
Response: 200 OK
{ "status": "authorized", "authorization_id": "auth-123" }

POST /api/v1/internal/payments/capture
Idempotency-Key: hold-uuid
{ "payment_id": "pay-uuid" }
Response: 200 OK
{ "status": "captured" }

POST /api/v1/internal/payments/void
Idempotency-Key: hold-uuid
{ "payment_id": "pay-uuid" }
Response: 200 OK
{ "status": "voided" }

POST /api/v1/payments/{payment_id}/refund
Idempotency-Key: refund-uuid
{ "reason": "user_cancelled" }
Response: 200 OK
{ "status": "refunded" }`} />
          </section>

          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="json" code={commonApiErrors} />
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
            <h3>PostgreSQL: Venues and Sections</h3>
            <p>Event catalog metadata may use MySQL while seat inventory uses PostgreSQL. Cross database references such as venue_id are validated at the service boundary because a relational foreign key cannot span databases.</p>
            <CodeBlock language="sql" code={`CREATE TABLE venues (
    venue_id        UUID PRIMARY KEY,
    name            VARCHAR(256) NOT NULL,
    capacity        INT,
    layout_svg_url  TEXT
);

CREATE TABLE venue_sections (
    section_id      UUID PRIMARY KEY,
    venue_id        UUID NOT NULL,
    name            VARCHAR(64) NOT NULL,
    total_seats     INT NOT NULL,
    FOREIGN KEY (venue_id) REFERENCES venues(venue_id),
    UNIQUE (venue_id, name)
);`} />
          </section>

          <section>
            <h3>MySQL: Event Catalog</h3>
            <p>The catalog database owns event metadata. Elasticsearch remains the serving index for event search, so relational full text indexing is not required here.</p>
            <CodeBlock language="sql" code={`CREATE TABLE events (
    event_id        CHAR(36) PRIMARY KEY,
    title           VARCHAR(256) NOT NULL,
    artist_name     VARCHAR(256),
    category        VARCHAR(64),
    city            VARCHAR(128),
    venue_id        CHAR(36) NOT NULL,
    is_hot          BOOLEAN DEFAULT FALSE,
    status          VARCHAR(20) DEFAULT 'upcoming'
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Shows, Seats and Holds</h3>
            <p>Show inventory belongs to the same PostgreSQL transaction domain as seats because available seat counts and seat state transitions must commit together. The event_id and venue_id values reference catalog records by identifier at the service boundary.</p>
            <p><strong>Inventory count invariant:</strong> <code>shows.available_seats</code> tracks seats whose authoritative state is <code>available</code>. A successful hold decrements the count only for seats that were available at the start of the transaction. Reclaiming an already expired held seat does not decrement it again, and expiry or cancellation increments the count only for seats actually returned to <code>available</code>.</p>
            <CodeBlock language="sql" code={`CREATE TABLE shows (
    show_id         UUID PRIMARY KEY,
    event_id        UUID NOT NULL,
    venue_id        UUID NOT NULL,
    show_time       TIMESTAMP NOT NULL,
    available_seats INT NOT NULL CHECK (available_seats >= 0)
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Seats and Holds</h3>
            <CodeBlock language="sql" code={`CREATE TABLE seats (
    seat_id         VARCHAR(16),
    show_id         UUID NOT NULL,
    section_name    VARCHAR(64),
    row_label       VARCHAR(8),
    seat_number     INT,
    status          VARCHAR(12) NOT NULL DEFAULT 'available',
    held_by         UUID,
    hold_id         UUID,
    held_until      TIMESTAMP,
    booked_by       UUID,
    booking_id      UUID,
    version         BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (show_id, seat_id),
    CONSTRAINT chk_status CHECK (status IN ('available', 'held', 'booked'))
);

CREATE TABLE seat_holds (
    hold_id             UUID PRIMARY KEY,
    user_id             UUID NOT NULL,
    show_id             UUID NOT NULL,
    seat_ids            TEXT[] NOT NULL,
    quoted_total_amount DECIMAL(10,2) NOT NULL,
    status              VARCHAR(20) DEFAULT 'active',
    hold_expires_at     TIMESTAMP NOT NULL,
    idempotency_key     VARCHAR(128) NOT NULL,
    UNIQUE (user_id, idempotency_key)
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Bookings, Tickets, and Audit</h3>
            <CodeBlock language="sql" code={`CREATE TABLE bookings (
    booking_id      UUID PRIMARY KEY,
    user_id         UUID NOT NULL,
    show_id         UUID NOT NULL,
    hold_id         UUID NOT NULL UNIQUE,
    seat_ids        TEXT[] NOT NULL,
    total_amount    DECIMAL(10,2) NOT NULL,
    payment_id      UUID,
    status          VARCHAR(20) DEFAULT 'pending_capture',
    idempotency_key VARCHAR(128) NOT NULL,
    booked_at       TIMESTAMP DEFAULT NOW(),
    UNIQUE (user_id, idempotency_key)
);

CREATE TABLE tickets (
    ticket_id       UUID PRIMARY KEY,
    booking_id      UUID NOT NULL REFERENCES bookings,
    show_id         UUID NOT NULL,
    seat_id         VARCHAR(16) NOT NULL,
    qr_payload      TEXT NOT NULL,
    qr_code_url     TEXT,
    status          VARCHAR(20) DEFAULT 'active'
);

CREATE UNIQUE INDEX uq_active_ticket_seat
    ON tickets (show_id, seat_id)
    WHERE status = 'active';

CREATE TABLE booking_audit_log (
    audit_id        UUID PRIMARY KEY,
    booking_id      UUID NOT NULL REFERENCES bookings,
    action          VARCHAR(64) NOT NULL,
    actor           UUID,
    details         JSONB,
    created_at      TIMESTAMP DEFAULT NOW()
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Seat Status Outbox</h3>
            <p>The outbox records seat changes in the same database transaction as the authoritative seat update. A separate publisher sends those records to Kafka and can safely retry because consumers deduplicate by event_id.</p>
            <CodeBlock language="sql" code={`CREATE TABLE seat_status_outbox (
    event_id        UUID PRIMARY KEY,
    show_id         UUID NOT NULL,
    seat_ids        TEXT[] NOT NULL,
    status          VARCHAR(20) NOT NULL,
    created_at      TIMESTAMP DEFAULT NOW(),
    published_at    TIMESTAMP
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Booking Outbox</h3>
            <p>The booking outbox applies the same transactional event pattern to booking lifecycle events, so a committed booking state cannot be separated from its Kafka notification by an application crash.</p>
            <CodeBlock language="sql" code={`CREATE TABLE booking_outbox (
    event_id        UUID PRIMARY KEY,
    booking_id      UUID NOT NULL REFERENCES bookings,
    event_type      VARCHAR(32) NOT NULL,
    payload         JSONB NOT NULL,
    created_at      TIMESTAMP DEFAULT NOW(),
    published_at    TIMESTAMP
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Payments</h3>
            <CodeBlock language="sql" code={`CREATE TABLE payments (
    payment_id        UUID PRIMARY KEY,
    hold_id           UUID NOT NULL,
    booking_id        UUID REFERENCES bookings,
    user_id           UUID NOT NULL,
    amount            DECIMAL(10,2) NOT NULL,
    currency          VARCHAR(3) DEFAULT 'INR',
    payment_method    VARCHAR(32),
    gateway           VARCHAR(32),
    gateway_txn_id    VARCHAR(128),
    authorization_id  VARCHAR(128),
    status            VARCHAR(20),            -- 'authorized', 'capture_pending', 'captured', 'voided', 'refunded', 'unknown'
    idempotency_key   VARCHAR(128) UNIQUE,
    created_at        TIMESTAMP DEFAULT NOW(),
    captured_at       TIMESTAMP
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Payment Outbox</h3>
            <p>The Payment Service records locally persisted payment state and its Kafka event atomically in its own database transaction. The outbox publisher retries safely so a persisted authorization or capture result cannot be lost because the application crashes before publishing the event. If the external capture succeeds but the process fails before local payment state is persisted, reconciliation with the payment provider resolves the ambiguous outcome.</p>
            <CodeBlock language="sql" code={`CREATE TABLE payment_outbox (
    event_id          UUID PRIMARY KEY,
    payment_id        UUID NOT NULL REFERENCES payments,
    event_type        VARCHAR(32) NOT NULL,
    payload           JSONB NOT NULL,
    created_at        TIMESTAMP DEFAULT NOW(),
    published_at      TIMESTAMP
);`} />
          </section>

          <section>
            <h3>Redis Structure</h3>
            <CodeBlock language="yaml" code={`# Seat holds
Key:    seat:{show_id}:{seat_id}:lock
Value:  {hold_id}
TTL:    600 (10 minutes)
Note:   {show_id} is a Redis Cluster hash tag so all seats for one show share a slot.

# Virtual Queue Sorted Set
Key:    queue:{event_id}:{show_id}
Members: user_id
Scores:  lottery_rank or join_timestamp_microseconds

# Caches
Key:    seats:avail:set:{show_id} (cache of available seats)
Key:    event:meta:{event_id} (JSON string metadata)`} />
          </section>

          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="yaml" code={`Topic: seat-status-changes        (partition key: show_id)
Topic: booking-events             (partition key: booking_id)
Topic: payment-events             (partition key: payment_id)
Topic: notification-events        (partition key: user_id)`} />
          </section>

          <section>
            <h3>Elasticsearch Event Index Schema</h3>
            <CodeBlock language="json" code={`{
  "event_id": "evt-uuid",
  "title": "Avengers: Secret Wars",
  "category": "movie",
  "city": "Mumbai",
  "venue_name": "PVR IMAX",
  "status": "on_sale",
  "popularity_score": 9500,
  "location": { "lat": 18.9944, "lon": 72.8265 }
}`} />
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
          <p>Thundering herd on on-sale events, reservation timeout races, and payment gateway timeouts are the main failure modes.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={generalFaultToleranceRows}
          />

          <section>
            <h3>1. Double Booking Prevention</h3>
            <p>Four layers of defense protect seat integrity.</p>
            <ol>
              <li><strong>Redis atomic gate</strong>: Pre-locks all requested seats atomically before the database transaction.</li>
              <li><strong>Database conditional update</strong>: The hold transaction verifies current status, hold_id, owner, and expiration before transitioning seats. The version is incremented for each successful transition but is not used as the primary compare condition in this path.</li>
              <li><strong>Database primary key</strong>: The primary key on (show_id, seat_id) ensures each physical seat has one authoritative row.</li>
              <li><strong>Idempotency and reconciliation</strong>: Hold, booking, payment, and callback retries converge on one result through idempotency keys and background reconciliation.</li>
            </ol>
          </section>

          <section>
            <h3>2. Hold Not Released (Cleanup)</h3>
            <ul>
              <li><strong>Primary</strong>: Redis keys automatically expire using a 10 minute TTL.</li>
              <li><strong>Secondary</strong>: The Hold Expiry Worker marks expired database holds exactly once and releases only seats still tied to that hold_id.</li>
              <li><strong>Recovery</strong>: If Redis state and PostgreSQL state disagree, PostgreSQL remains authoritative and invalid Redis locks are evicted.</li>
            </ul>
          </section>

          <section>
            <h3>3. Payment Capture Outcome Is Unknown</h3>
            <p>The booking remains in <code>pending_capture</code> until the Payment Service confirms the capture result. A reconciliation worker queries the payment provider with the same idempotency key. If capture succeeded, the booking becomes confirmed. If capture failed before funds moved, the booking is cancelled and seats are released. If the provider confirms a charge but the application missed the response, the system records the successful payment and completes booking through an idempotent recovery path.</p>
          </section>

          <section>
            <h3>4. Payment Gateway Timeout</h3>
            <p>The booking remains in <code>pending_capture</code> rather than being treated as an immediate failure. A background worker polls the provider API and uses the idempotency key to determine whether the request was authorized, captured, voided, or refunded before any inventory state is changed again.</p>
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
            <h3>1. Contiguous Seat Selection Algorithm</h3>
            <p>Find group seating while prioritizing center placement and lower rows. The seat schema stores explicit row and seat number fields so the algorithm does not need to parse presentation identifiers.</p>
            <CodeBlock language="python" code={`def find_best_contiguous_seats(show_id: str, section: str, count: int) -> list[Seat]:
    rows = db.query("""
        SELECT row_label, seat_id, seat_number, status
        FROM seats
        WHERE show_id = %s AND section_name = %s
        ORDER BY row_label ASC, seat_number ASC
    """, show_id, section)

    rows_by_label = group_by_row(rows)
    candidates = []

    for row_label, seats_in_row in rows_by_label.items():
        current_run = []

        for seat in seats_in_row:
            if seat.status == 'available':
                current_run.append(seat)
            else:
                if len(current_run) >= count:
                    candidates.append(current_run[:])
                current_run = []

        if len(current_run) >= count:
            candidates.append(current_run[:])

    if not candidates:
        return []

    def row_rank(label: str) -> int:
        return excel_row_to_int(label)  # supports A..Z and AA..ZZ

    def score(run: list[Seat]):
        group = run[:count]
        row_seats = rows_by_label[group[0].row_label]
        center = max(s.seat_number for s in row_seats) / 2
        avg_pos = sum(s.seat_number for s in group) / count
        return (row_rank(group[0].row_label) * 100) + abs(center - avg_pos)

    best_run = min(candidates, key=score)
    return best_run[:count]`} />
          </section>

          <section>
            <h3>2. Dynamic Pricing Engine</h3>
            <p>For high demand performances, prices can adjust based on venue fill rate and time to showtime. Once a user acquires a hold, the quoted price is persisted with the hold so later demand changes cannot alter the amount already offered to that user. Pricing policy is related to the <Link prefetch={false} href="/system-design/problems/73-surge-pricing-system" className="content-internal-link">Surge Pricing System</Link> problem.</p>
            <CodeBlock language="python" code={`from decimal import Decimal

def calculate_dynamic_price(show_id: str, section: str, base_price: Decimal) -> Decimal:
    show = get_show(show_id)
    section_info = get_section_info(show_id, section)

    # Factor 1: demand from fill rate
    fill_rate = Decimal("1") - (Decimal(section_info.available) / Decimal(section_info.total))
    demand_multiplier = Decimal("1.0")
    if fill_rate > Decimal("0.9"):
        demand_multiplier = Decimal("1.5")
    elif fill_rate > Decimal("0.7"):
        demand_multiplier = Decimal("1.2")

    # Factor 2: time to show
    hours_to_show = Decimal(str((show.show_time - now()).total_seconds() / 3600))
    time_multiplier = Decimal("1.0")
    if hours_to_show < Decimal("2"):
        time_multiplier = Decimal("0.7")

    price = base_price * demand_multiplier * time_multiplier
    bounded = max(min(price, base_price * Decimal("2.0")), base_price * Decimal("0.6"))
    return bounded.quantize(Decimal("0.01"))`} />
          </section>

          <section>
            <h3>3. QR Ticket Offline Verification</h3>
            <p>A signed QR payload can be verified without a network connection. Authenticity is different from replay prevention. A venue with multiple fully disconnected scanners cannot guarantee global single use without some shared or later synchronized scan state. Each scanner should therefore make its local check atomic and synchronize scan records when connectivity returns.</p>
            <CodeBlock language="python" code={`# Ticket verification at venue gates
# The QR contains a signed JWT payload, not just a mutable URL.
def verify_ticket_qr(qr_data: str) -> VerificationResult:
    try:
        payload = jwt.decode(qr_data, QR_PUBLIC_KEY, algorithms=["RS256"])
    except jwt.ExpiredSignatureError:
        return VerificationResult(valid=False, reason="Ticket expired")
    except jwt.InvalidTokenError:
        return VerificationResult(valid=False, reason="Invalid ticket")

    with local_scan_transaction():
        if is_already_scanned(payload["ticket_id"]):
            return VerificationResult(valid=False, reason="Ticket already used")
        mark_scanned(payload["ticket_id"])

    return VerificationResult(
        valid=True,
        seat=payload["seat_id"],
        ticket_id=payload["ticket_id"],
    )`} />
          </section>

          <section>
            <h3>4. Priority Based Waitlist</h3>
            <p>Store the priority tier separately from arrival time so higher priority users remain ahead without losing FIFO ordering inside the same tier.</p>
            <CodeBlock language="python" code={`WAITLIST_PRIORITY_RANK = {
    "premium_subscriber": 3,
    "loyalty_gold": 2,
    "regular": 1,
}
WAITLIST_BUCKET = 10**12

# Redis ZSET uses the smallest score first.
def waitlist_score(user, created_at):
    priority = WAITLIST_PRIORITY_RANK.get(user.tier, 1)
    return (max(WAITLIST_PRIORITY_RANK.values()) - priority) * WAITLIST_BUCKET + created_at.timestamp()`} />
          </section>

          <section>
            <h3>5. Scalper Bot Prevention</h3>
            <p>To prevent ticket hoarding by automated scalping scripts during hot on-sales, use multiple independent defenses so that bypassing one check does not expose the inventory.</p>
            <ContentTable
              headers={["Defense Mechanism", "How It Works", "Effectiveness"]}
              rows={[
                { defenseMechanism: "CAPTCHA (reCAPTCHA v3)", howItWorks: "Score based risk assessment before allowing entry into the virtual queue.", effectiveness: "High" },
                { defenseMechanism: "Strict Rate Limiting", howItWorks: "Enforces max 4 tickets per authenticated user, payment instrument, or phone number.", effectiveness: "Medium" },
                { defenseMechanism: "Browser and Device Signals", howItWorks: "Uses browser behavior, device signals, and challenge responses to identify likely automation.", effectiveness: "High" },
                { defenseMechanism: "TLS Fingerprinting", howItWorks: "Uses transport level client signatures as one signal among several bot indicators.", effectiveness: "Medium" },
                { defenseMechanism: "Verified Fan Program", howItWorks: "Pre-registers accounts before the on-sale and can require phone or identity verification.", effectiveness: "Very High" },
                { defenseMechanism: "Phone OTP verification", howItWorks: "Requires an SMS or OTP check at checkout for higher risk accounts.", effectiveness: "High" },
              ]}
            />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50 and arch75 depth unless interviewing for a staff-level role.</p>
                <ul className="minute-cut-list">
                  <li>Functional and non-functional requirements with on-sale spike framing (3 min)</li>
                  <li>Virtual waiting room for admission control (7 min)</li>
                  <li>Redis atomic seat holds with TTL (7 min)</li>
                  <li>Reserved vs general admission scope (4 min)</li>
                  <li>Hold to database reconciliation on checkout (4 min)</li>
                </ul>
              </li>
              <li>Open with the on-sale spike scenario where millions of users compete for finite seats, framing it as a high contention inventory problem from the start.</li>
              <li>Propose a virtual waiting room that regulates traffic admission before requests reach the Booking Service, tuning the drain rate with <Link prefetch={false} href="/system-design/core-concepts/01-back-of-the-envelope-estimation" className="content-internal-link">Back-of-the-Envelope Estimation</Link>.</li>
              <li>Clarify the scope between reserved seating with interactive venue maps and general admission with shared inventory counters. General admission on-sales use bounded inventory operations rather than granular per-seat locks.</li>
              <li>Explain split brain recovery: if Redis claims a hold but PostgreSQL says the seat is still available, PostgreSQL wins as the authoritative source of truth. The application evicts the invalid Redis key and rejects the hold with HTTP 409 Conflict.</li>
              <li>Use atomic Redis reservation patterns with TTLs as a fast admission gate, using mechanisms described in <Link prefetch={false} href="/system-design/core-concepts/13-redis-patterns-for-interview-systems" className="content-internal-link">Redis Patterns for System Design</Link>. Final reservation state is committed in PostgreSQL.</li>
              <li>Contrast pessimistic locking, optimistic concurrency control, and Redis atomic holds. Pure pessimistic locking exhausts database connection pools during stadium concert spikes.</li>
              <li>Ensure payment confirmation is strictly idempotent using mechanisms detailed in <Link prefetch={false} href="/system-design/problems/24-payment-gateway" className="content-internal-link">Payment Gateway</Link>. A retry with the same hold token and idempotency key must not create a duplicate charge.</li>
              <li>Cover digital QR ticket verification with signed payloads, atomic local scan state, and anti-replay handling. Call out that fully offline global single use across disconnected gates requires later reconciliation.</li>
              <li>Highlight bot mitigation layers such as CAPTCHA challenges, client rate limits, and verified fan accounts as operational necessities rather than peripheral features.</li>
              <li>Avoid the common anti-pattern of acquiring row locks in PostgreSQL for every browsing query. Reserve transactional locking for state changing inventory operations.</li>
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
            <h3>Pessimistic vs Optimistic Locking vs Redis Atomic Holds</h3>
            <p>Interviewers probe heavily into concurrency control during popular on-sale events. Walk through pessimistic vs optimistic locking and justify the hybrid model when one million users compete simultaneously.</p>
            <p>
              <strong>Pessimistic Locking (SELECT FOR UPDATE)</strong> offers strong transactional correctness directly within the relational database by preventing another transaction from modifying locked rows. However, it scales poorly under massive on-sale demand because hundreds of thousands of concurrent requests block waiting for the same row locks, rapidly exhausting database connection pools and degrading overall throughput.
            </p>
            <p>
              <strong>Optimistic Locking (CAS / Version check)</strong> delivers high throughput under moderate read heavy traffic because transactions validate a version only when writing. Under severe contention, however, many requests can fail and retry on the same seats. This creates a retry storm that wastes compute resources and degrades client response times.
            </p>
            <p>
              <strong>Redis Atomic Holds (SET NX EX)</strong> provide sub millisecond reservation gating and expire abandoned reservations through TTLs without placing every initial conflict on PostgreSQL. The trade-off is dual-state complexity. The system must reconcile Redis and PostgreSQL while keeping PostgreSQL authoritative.
            </p>
            <p>
              <strong>Architectural Recommendation</strong>: Adopt a hybrid locking model. High throughput Redis atomic operations absorb the initial reservation burst, while authoritative PostgreSQL transactions enforce durability and finalize booking state after payment capture succeeds.
            </p>
          </section>

          <section>
            <h3>Virtual Queue Drain Rate</h3>
            <p>Tuning the virtual waiting room drain rate is an operational balancing act. A high drain rate gives users a shorter wait but risks overloading the Booking Service and database connection pools. A conservative drain rate keeps the system stable but increases wait times and abandonment.</p>
            <h4>Back-of-the-Envelope Admission Rate Estimation:</h4>
            <p>To determine the ideal queue admission rate, apply this capacity planning formula:</p>
            <CodeBlock language="yaml" code={`Formula:
  Admit Rate (users/sec) = Available Seats / Avg Checkout Duration (seconds)

Example:
  - Event capacity: 5,000 available seats
  - Average checkout transaction duration: 3 minutes (180 seconds)
  - Target hold safety factor: 1.0 (fill all seats in one checkout wave)

Calculation:
  - 5,000 seats / 180 seconds = ~27.7 users/second

Operational Setting:
  - Set queue gate release rate to 28 users per second.
  - This bounds the number of simultaneously active seat holds and keeps PostgreSQL connection demand within the planned capacity.`} />
          </section>
        </div>
      ),
    },
  ],
};
