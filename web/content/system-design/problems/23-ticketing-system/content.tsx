import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, bookingFlowAscii, seatStatesAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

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
  { concern: "DB replication", solution: "PostgreSQL synchronous standby → zero booking data loss on primary failure" },
  { concern: "Redis Cluster", solution: "3 masters + 3 replicas for seat locks; auto-failover if a master dies" },
  { concern: "Kafka durability", solution: "RF=3, min.insync.replicas=2; no event lost" },
  { concern: "Idempotency keys", solution: "On booking confirmation API → prevents double-charge on retry" },
  { concern: "Circuit breaker", solution: "Between Booking Service → Payment Gateway; if PSP is down, don't hold seats forever" },
  { concern: "Health checks", solution: "LB actively monitors all service instances every 5 seconds" },
  { concern: "Multi-AZ deployment", solution: "All critical services deployed across 3 availability zones" },
];



const kafkaEventDesign = `Topic: seat-status-changes
  Partitions: 64 (partition by show_id — all seat deltas for one show ordered)
  Retention: 24h (real-time map; analytics sinks to warehouse)
  Producers: Booking Service (hold, release, confirm), Hold Expiry Worker
  Consumers: Seat Map Service (WebSocket fan-out), availability cache updater, analytics

Topic: booking-events
  Partitions: 32 (partition by booking_id)
  Retention: 30 days
  Producers: Booking Service (confirmed, cancelled)
  Consumers: Notification Service, waitlist consumer, analytics (ClickHouse)

Topic: payment-events
  Partitions: 16 (partition by payment_id)
  Producers: Payment Service (authorized, captured, voided, refunded)
  Consumers: Booking Service (confirm on capture), reconciliation

Topic: notification-events
  Partitions: 16 (partition by user_id)
  Producers: Notification Service
  Consumers: email/SMS/push workers

Replication factor: 3, min.insync.replicas: 2
Sync path: hold seats in Redis + PostgreSQL → return hold_id
Async path: seat map push, analytics, notifications`;

const commonApiErrors = buildApiErrors(["payment"], []);
export const content: ProblemContent = {
  slug: "23-ticketing-system",
      stars: 4,
  category: "commerce-marketplace",
  difficulty: "medium",
  companies: ["Ticketmaster","Amazon","Google"],
  apiErrorDomains: ["payment"],
  relatedConcepts: ["07-cap-theorem-and-consistency-models","13-redis-patterns-for-interview-systems","31-system-design-interview-patterns","11-distributed-transactions-2pc-vs-saga"],
  seniorDepth: {
  "slug": "23-ticketing-system",
  "targetLevel": "senior",
  "sheetGuidance": {
    "arch25": "Concurrency under contention. Nail seat map model, lock TTL semantics, pessimistic vs optimistic locking trade-offs, double-booking prevention, and fair waiting queue (virtual waiting room).",
    "arch50": "Add dynamic pricing tiers, season ticket holder priority, and resale marketplace with transfer locks.",
    "arch75": "Staff: prove correctness under partition (can you double-book if DB splits?), and how Ticketmaster-scale on-sales differ from normal checkout."
  },
  "preamble": {
    "prompt": "Design an online ticketing system like Ticketmaster. Users browse events, select seats from a venue map, and purchase tickets. Prevent double-booking when thousands of users compete for the same seats during a popular on-sale.",
    "clarifyingQuestions": [
      {
        "question": "Reserved seating or general admission?",
        "why": "Reserved = seat-level locking with map UI. GA = inventory counter only (simpler, see #68 flash sale pattern)."
      },
      {
        "question": "On-sale spike — how many concurrent users for hot events?",
        "why": "500K users × 20K seats = extreme contention. Drives waiting room, lock TTL, and lock granularity."
      },
      {
        "question": "Lock duration — how long can user hold seats before payment?",
        "why": "7–10 min industry standard. Too short = abandoned carts; too long = seats locked during sellout frenzy."
      },
      {
        "question": "Optimistic or pessimistic locking acceptable?",
        "why": "Pessimistic (row lock) is safe but serializes; optimistic works for low contention, fails at on-sale scale."
      }
    ],
    "inScope": [
      "Venue seat map and availability model",
      "Seat locking with TTL during checkout",
      "Double-booking prevention under concurrency",
      "Waiting queue / virtual waiting room for hot on-sales",
      "Order completion and ticket issuance"
    ],
    "outOfScope": [
      "Payment processing details (#24)",
      "Secondary resale marketplace full design",
      "Venue access control / barcode scanning at gate",
      "Dynamic pricing / surge (#73)"
    ],
    "assumptions": [
      "Reserved seating, venues up to 80K seats",
      "Hot on-sale: 500K concurrent users, 20K seats",
      "10-min seat lock TTL during checkout",
      "Zero double-booking tolerance (hard requirement)"
    ]
  },
  "probes": [
    {
      "question": "How do you model seats and availability?",
      "answer": "Seat map: venue → sections → rows → seats. Each seat is a row: (event_id, section, row, seat_num, status, lock_holder, lock_expires_at). Status enum: available | held | booked. Index on (event_id, status) for available seat queries. UI loads static map (JSON/SVG) + polls availability bitmap (1 bit per seat, compressed) or WebSocket delta updates. Don't query 80K rows individually — serve compact availability vector (~10 KB) updated on lock/release events. Source of truth: PostgreSQL for ACID on seat rows.",
      "level": "senior"
    },
    {
      "question": "Seat locking with TTL — exact mechanism?",
      "answer": "User selects seat → POST /hold {event_id, seat_ids[], session_id}. Server: BEGIN TX → for each seat: UPDATE seats SET status='held', lock_holder=session_id, lock_expires_at=now()+10min WHERE event_id=? AND seat_id=? AND status='available' (or lock expired). If all rows updated (count match): COMMIT, return hold_id + expiry. Else: ROLLBACK, return 409 with seats no longer available. Redis mirror: SET hold:{event}:{seat} session_id EX 600 NX — fast reject before DB. DB is authoritative; Redis is optimistic filter. TTL expiry: cron + Redis keyspace notifications → release held → available. Payment completes → held → booked atomically with same CAS pattern.",
      "level": "senior"
    },
    {
      "question": "Pessimistic vs optimistic locking — when to use each?",
      "answer": "Pessimistic (SELECT FOR UPDATE): locks seat row on read. Safe, serial — one transaction at a time per seat. Works for low contention (theater with 200 seats, normal traffic). Breaks at on-sale: 500K transactions queue on hot rows → DB connection exhaustion. Optimistic (CAS/version): UPDATE ... WHERE status=AVAILABLE. No lock held during read; conflicts detected at write. Retry on failure. Good for low contention; at on-sale 499K retries on same seat = thundering herd. Hybrid (production): Redis DECR-style token for hot events — pre-partition seats into pools; or queue users and admit N/sec to seat selection. DB pessimistic only within admitted batch. Staff: CockroachDB serializable isolation gives optimistic with automatic retry — still need admission control.",
      "level": "staff"
    },
    {
      "question": "How do you guarantee zero double-booking?",
      "answer": "Invariant: each seat has exactly one terminal owner. Enforce via DB unique constraint on (show_id, seat_id) where status IN ('held', 'booked') — only one active claim. State transitions are CAS: available→held only if currently available or expired held; held→booked only if lock_holder matches and not expired. Never skip held — booked requires valid hold. Idempotent purchase: payment callback keyed by hold_id; second callback is no-op. Test: chaos — kill TX mid-commit; verify no seat stuck held forever (TTL reaper). Formal: linearizable seat state per partition key (show_id + seat_id) — single-row transactions guarantee this on any SQL DB.",
      "level": "senior"
    },
    {
      "question": "Virtual waiting room — how does it work fairly?",
      "answer": "On on-sale open: don't admit all 500K to seat map. Queue-it pattern: user joins queue → assigned random position (not arrival order alone — prevents bot advantage from pre-connect). Admit rate: 5K users/min to seat selection based on backend capacity (measured DB TPS). WebSocket pushes 'your turn' when position < threshold. Queue token (signed JWT) required to call /hold — expires in 30 min. Fairness: random shuffle at queue open ( Fisher-Yates on pre-registered users) + early-bird window for fan club (separate queue pool with 20% seat allocation). Anti-bot: proof-of-work or CAPTCHA at queue entry; device fingerprint rate limit. Staff: discuss lottery vs queue — lottery is fairer but worse UX for engaged fans.",
      "level": "staff"
    },
    {
      "question": "User's lock expires at payment screen — what happens?",
      "answer": "Grace period: show countdown timer synced to server time (not client clock). At T-60 sec: warn 'extend hold?' — one-time 5-min extension if user clicks (max 1 extension per session, prevents indefinite lock). On expiry: seats return to AVAILABLE; WebSocket broadcasts availability update to all map viewers; user gets modal 'Seats released — reselect'. If payment in-flight at expiry: payment service checks hold still valid before capture; if expired, void auth and prompt reselect. Edge case: payment succeeds but hold expired (race) — reconciliation job refunds auto + logs incident; design prevents by checking hold in same TX as SOLD transition.",
      "level": "senior"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1 — Simple reserved seating",
      "description": "Monolith + PostgreSQL. Pessimistic row locks on seat hold. 10-min TTL via scheduled job. No waiting room — all users hit seat map directly. Works for venues < 5K seats, normal sales.",
      "components": [
        "Monolith",
        "PostgreSQL row locks",
        "TTL cron",
        "Static seat map"
      ],
      "trigger": "On-sale for 20K-seat arena: DB connection pool exhausted in 30 sec"
    },
    {
      "phase": "Phase 2 — Redis gate + waiting room",
      "description": "Virtual waiting room admits rate-limited batches. Redis SETNX pre-check before DB CAS. WebSocket for live availability map. Hold extension API. Separate read replicas for seat map browsing; writes to primary only.",
      "components": [
        "Waiting room",
        "Redis SETNX gate",
        "WebSocket availability",
        "CAS seat TX",
        "Read replicas"
      ],
      "trigger": "Double-booking incident from race between two app servers (before Redis gate)"
    },
    {
      "phase": "Phase 3 — On-sale platform",
      "description": "Event-sharded seat databases (hot event isolated). CockroachDB for multi-region venues. Pre-load seat inventory into Redis for hold path; async confirm to DB. Lottery mode for ultra-hot events. Real-time queue position with estimated wait.",
      "components": [
        "Event sharding",
        "Redis-primary hold path",
        "CockroachDB",
        "Lottery mode",
        "Queue ETA"
      ],
      "trigger": "International tour — seats must sell simultaneously in US + EU without split-brain"
    }
  ],
  "operational": {
    "slos": [
      {
        "metric": "Double-booking rate",
        "target": "0",
        "rationale": "Hard invariant — legal and trust catastrophe"
      },
      {
        "metric": "Hold acquisition p99",
        "target": "< 500ms",
        "rationale": "User selecting seats — snappy feedback"
      },
      {
        "metric": "Waiting room admission accuracy",
        "target": "100%",
        "rationale": "Queue token must map to admitted user"
      },
      {
        "metric": "Availability broadcast lag",
        "target": "< 1 sec",
        "rationale": "Map must reflect releases in near-real-time"
      }
    ],
    "incidents": [
      {
        "scenario": "TTL reaper stuck — thousands of seats locked as HELD",
        "detection": "Available seat count near zero despite low sales; lock_expires_at in past but status still HELD",
        "mitigation": "Emergency reaper script: release all HELD where expires_at < now() - 1min; fix cron; extend on-sale pause if needed"
      },
      {
        "scenario": "Waiting room bypass — bots hit /hold directly",
        "detection": "Hold rate 10× admission rate; queue depth stable but DB melting",
        "mitigation": "Enforce signed queue token on /hold middleware; rotate signing key; block offending IP ranges; CAPTCHA escalation"
      },
      {
        "scenario": "Split-brain double-book during DB failover",
        "detection": "Two confirmation emails for same seat; customer support alert",
        "mitigation": "Use CockroachDB/Patroni with synchronous replication for seat partition; favor unavailability over inconsistency; manual refund + alternate seat for affected buyer"
      }
    ],
    "costDrivers": [
      "On-sale DB TPS: 5K holds/min × $0.001/query on provisioned IOPS — spike provisioning for 2-hour window",
      "WebSocket connections: 500K concurrent × connection memory on gateway cluster",
      "Waiting room infra: mostly stateless — queue state in Redis is cheap vs seat DB contention cost"
    ],
    "multiRegion": "Seat inventory for a venue lives in one region (single writer). Global fans route to that region's API during on-sale. CDN for static seat maps only — never cache availability. Multi-region failover = pause sales, not active-active on seat rows."
  }
} as any,
  title: "Design a Ticketing System (BookMyShow / TicketMaster)",
  order: 23,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer about reserved vs general admission seating, hold duration during checkout, and cancellation policy. Virtual waiting rooms for hot on-sales are almost always discussed.</p>
          <ul>
          <li><strong>Browse events</strong>: Search and browse movies, concerts, sports events by location, date, genre</li>
          <li><strong>View available seats</strong>: Display seat map with real-time availability (available, reserved, booked)</li>
          <li><strong>Select seats</strong>: User selects specific seats (for assigned seating) or quantity (for general admission)</li>
          <li><strong>Temporary hold</strong>: Selected seats are temporarily held (5-10 minutes) while user completes checkout</li>
          <li><strong>Book & Pay</strong>: Complete booking with payment integration</li>
          <li><strong>Booking confirmation</strong>: E-ticket (QR code) via email/app</li>
          <li><strong>Cancel/Refund</strong>: Cancel booking and process refund based on cancellation policy</li>
          <li><strong>Waiting list</strong>: If show is sold out, join a waiting list</li>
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
          <p>Your interviewer will care most about preventing double-booking on this problem. Strong consistency on seat holds drives your entire concurrency strategy — state that before drawing the seat map.</p>
          <ul>
          <li><strong>Strong Consistency</strong>: Two users must NOT book the same seat (the #1 constraint)</li>
          <li><strong>High Availability</strong>: 99.99% availability</li>
          <li><strong>Low Latency</strong>: Seat availability loads in &lt; 200 ms</li>
          <li><strong>Handle Traffic Spikes</strong>: Popular events (Taylor Swift, Avengers premiere) → 1M+ users hitting the system simultaneously</li>
          <li><strong>Fair Booking</strong>: First-come-first-served; prevent bots from grabbing all tickets</li>
          <li><strong>Idempotent</strong>: No double-booking, no double-charging</li>
          <li><strong>Scalability</strong>: 1000+ concurrent events, 10M+ bookings/day during peak</li>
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
          <div className="p-3 rounded-lg border border-line bg-panel mb-3">
            <p className="text-sm text-muted">In the room: state your concurrency strategy for hot on-sales before drawing the seat map.</p>
          </div>
          <p>
            We&apos;ll hold seats with short-lived reservations, confirm on payment, and release on timeout — all through an atomic seat-lock service.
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
            Seat inventory locking is the crux — we&apos;ll walk reservation, payment, and release before covering the rest.
          </p>
          <section>
            <h3>1. Complete Booking Flow: Step-by-Step Sequence</h3>
            <AsciiDiagram diagram={bookingFlowAscii} />
          </section>

          <section>
            <p>Each seat moves through available, held, and booked states — define this lifecycle before discussing concurrency.</p>
            <h3>2. Seat Lifecycle & States</h3>
            <AsciiDiagram diagram={seatStatesAscii} />
          </section>

          <section>
            <p>Centralize auth, rate limiting, and routing before traffic hits your services.</p>
            <h3>3. API Gateway: First Line of Defense</h3>
            <ul>
              <li><strong>Bot detection</strong>: Fingerprint client (TLS fingerprint, JS challenge, device fingerprint). Block known headless browsers (Puppeteer, Selenium)</li>
              <li><strong>Rate limiting</strong>: Token bucket per IP (100 req/min), per user (50 req/min for booking endpoints)</li>
              <li><strong>Virtual queue gate</strong>: For hot events, redirect all booking attempts through Virtual Queue Service instead of directly to Booking Service</li>
              <li><strong>JWT validation</strong>: Verify booking token issued by Virtual Queue (contains event_id, user_id, expiry)</li>
            </ul>
          </section>

          <section>
            <p>Event browse is read-heavy — index show metadata separately from the transactional seat map.</p>
            <h3>4. Event / Search Service</h3>
            <ul>
              <li><strong>Catalog management</strong>: CRUD for events, venues, shows, pricing tiers</li>
              <li><strong>Search</strong>: Elasticsearch index on event title, category, city, venue, artist name, tags</li>
              <li><strong>Caching</strong>: Redis caches hot event metadata (poster, description, show times) with TTL=5min</li>
              <li><strong>Why MySQL for catalog</strong>: Relational data with clear schema. Read replicas for search traffic</li>
            </ul>
          </section>

          <section>
            <p>Multi-seat holds must be atomic — a Lua script in Redis prevents partial reservations.</p>
            <h3>5. Booking Service: Multi-Seat Atomic Hold (Lua Script)</h3>
            <p>When a user selects multiple seats (e.g., 4 tickets), ALL must be held atomically. If any one fails, none should be held:</p>
            <CodeBlock language="lua" code={`-- Redis Lua script: atomic multi-seat hold
-- KEYS = list of seat lock keys
-- ARGV[1] = user_id, ARGV[2] = TTL in seconds

-- Phase 1: Check all seats are available
for i, key in ipairs(KEYS) do
    if redis.call('EXISTS', key) == 1 then
        return {0, key}  -- FAIL: seat already held, return which seat
    end
end

-- Phase 2: All available → lock all atomically
for i, key in ipairs(KEYS) do
    redis.call('SET', key, ARGV[1], 'EX', ARGV[2])
end

return {1, 'OK'}  -- SUCCESS: all seats held`} />
            <p><strong>Why Lua script?</strong> Redis executes Lua scripts atomically (single-threaded). No other command can interleave between the EXISTS checks and SET commands. This guarantees either ALL seats are held or NONE are: critical for group bookings.</p>
          </section>

          <section>
            <p>Checkout promotes Redis holds to durable DB records inside a single transaction.</p>
            <h3>6. Booking Confirmation: Database Transaction</h3>
            <CodeBlock language="sql" code={`BEGIN TRANSACTION;
  -- 1. Verify hold is still valid and belongs to this user
  SELECT hold_id, user_id, seat_ids, hold_expires_at 
  FROM seat_holds 
  WHERE hold_id = $1 AND user_id = $2 AND hold_expires_at > NOW()
  FOR UPDATE;
  
  -- 2. Verify payment was authorized
  
  -- 3. Update all seats to BOOKED
  UPDATE seats 
  SET status = 'booked', booked_by = $2, booking_id = $3 
  WHERE show_id = $4 AND seat_id = ANY($5) AND status = 'held' AND held_by = $2;
  
  -- 4. Verify all seats were updated (row count = expected seat count)
  
  -- 5. Insert booking record
  INSERT INTO bookings (booking_id, user_id, show_id, seat_ids, total_amount, payment_id, status, booked_at)
  VALUES ($3, $2, $4, $5, $6, $7, 'confirmed', NOW());
  
  -- 6. Insert audit log
  INSERT INTO booking_audit_log (booking_id, action, actor, details, created_at)
  VALUES ($3, 'CONFIRMED', $2, '{"seats": ...}', NOW());
  
  -- 7. Decrement available seat count
  UPDATE shows SET available_seats = available_seats - $8 WHERE show_id = $4;
  
COMMIT;`} />
          </section>

          <section>
            <p>The virtual queue admission-controls traffic before it reaches the booking service — essential for hot on-sales.</p>
            <h3>7. Virtual Queue Service: Handling 1M Simultaneous Users</h3>
            <p>For hot events, users join a queue implemented in Redis. A worker drains the queue at a rate the DB can handle (e.g., 100 users/sec), issuing a signed <strong>JWT token</strong> for booking.</p>
            <CodeBlock language="python" code={`# Queue drainer worker loop
while True:
    # Pop next batch of users whose turn it is
    users = redis.zpopmin(f"queue:{event_id}", count=BATCH_SIZE)
    
    for user_id, score in users:
        # Issue a signed booking token (JWT)
        token = jwt.encode({
            "user_id": user_id,
            "event_id": event_id,
            "issued_at": now(),
            "expires_at": now() + timedelta(minutes=10),
            "max_tickets": 4
        }, SECRET_KEY)
        
        # Notify user their turn has arrived
        push_notification(user_id, {"status": "your_turn", "booking_token": token})
    
    sleep(BATCH_SIZE / DRAIN_RATE)`} />
          </section>

          <section>
            <p>Push seat-map updates over WebSocket so users see holds expire in real time.</p>
            <h3>8. Seat Map Service: Real-Time Availability Push</h3>
            <p>Booking Service publishes status changes to Kafka, fanned out to WebSocket servers, streaming updates directly to the client UI:</p>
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
            <p>Idempotency keys prevent duplicate charges on retries.</p>
            <h3>9. Payment Service: Two-Phase Payment with Idempotency</h3>
            <ul>
              <li><strong>Why two-phase?</strong> Hold the funds first (authorize), confirm the charge after booking is persisted (capture). If booking fails, release the authorization: no money moves.</li>
              <li><strong>Idempotency</strong>: Every payment attempt has a unique <code>idempotency_key</code> (reused <code>hold_id</code>) → retry-safe.</li>
            </ul>
          </section>

          <section>
            <p>Workers pull or receive jobs and report completion.</p>
            <h3>10. Hold Expiry Worker: Background Cleanup</h3>
            <CodeBlock language="python" code={`# Runs every 30 seconds
def cleanup_expired_holds():
    # Find expired holds in PostgreSQL
    expired = db.query("""
        SELECT hold_id, show_id, seat_ids 
        FROM seat_holds 
        WHERE status = 'active' AND hold_expires_at < NOW()
    """)
    
    for hold in expired:
        db.begin_transaction()
        db.execute("UPDATE seat_holds SET status = 'expired' WHERE hold_id = %s", hold.hold_id)
        db.execute("""
            UPDATE seats SET status = 'available', held_by = NULL, held_until = NULL 
            WHERE show_id = %s AND seat_id = ANY(%s) AND status = 'held'
        """, hold.show_id, hold.seat_ids)
        db.execute("""
            UPDATE shows SET available_seats = available_seats + %s 
            WHERE show_id = %s
        """, len(hold.seat_ids), hold.show_id)
        db.commit()
        
        # Publish seat-available event
        kafka.produce('seat-status-changes', {
            'show_id': hold.show_id,
            'seats': hold.seat_ids,
            'status': 'available',
            'reason': 'hold_expired'
        })`} />
          </section>
          <section>
            <p>Channel adapters isolate provider-specific retry logic.</p>
            <h3>11. Notification Service</h3>
            <ul>
              <li>Consumes <code>booking-events</code> and <code>notification-events</code> from Kafka</li>
              <li>Sends e-ticket QR, booking confirmation, and cancellation emails/SMS/push</li>
              <li>Idempotent on <code>booking_id</code> — duplicate events do not send twice</li>
            </ul>
          </section>

          <section>
            <p>The event bus decouples producers from consumers and buffers traffic spikes.</p>
            <h3>12. Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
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
          <p>Search events, select seats, reserve, and confirm payment endpoints.</p>
          <section>
            <h3>Search Events</h3>
            <CodeBlock language="http" code={`GET /api/v1/events?city=mumbai&category=movie&date=2026-03-13&q=avengers&sort=popularity&page=1&limit=20`} />
          </section>

          <section>
            <h3>Get Event Details + Show Times</h3>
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
            <h3>Get Seat Map (Real-Time)</h3>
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
{
  "show_id": "show-uuid",
  "seat_ids": ["P-A1", "P-A4"],
  "booking_token": "eyJhbGciOiJIUzI1NiIs..."
}`} />
          </section>

          <section>
            <h3>Confirm Booking (Pay & Book)</h3>
            <CodeBlock language="http" code={`POST /api/v1/bookings/confirm
Idempotency-Key: idem-uuid-12345
{
  "hold_id": "hold-uuid",
  "payment_method_id": "pm-uuid"
}`} />
          </section>

          <section>
            <h3>Cancel Booking</h3>
            <CodeBlock language="http" code={`POST /api/v1/bookings/{booking_id}/cancel`} />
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
            <h3>Payment Service APIs (Internal & Gateway)</h3>
            <CodeBlock language="http" code={`POST /api/v1/internal/payments/authorize
{
  "booking_id": "booking-uuid",
  "amount": 299.99,
  "payment_method": "credit_card",
  "idempotency_key": "hold-uuid"
}
Response: 200 OK
{ "status": "authorized", "authorization_id": "auth-123" }

POST /api/v1/internal/payments/capture
{ "payment_id": "pay-uuid" }
Response: 200 OK
{ "status": "captured" }

POST /api/v1/internal/payments/void
{ "payment_id": "pay-uuid" }
Response: 200 OK
{ "status": "voided" }

POST /api/v1/payments/{payment_id}/refund
{ "reason": "user_cancelled" }
Response: 200 OK
{ "status": "refunded" }`} />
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
          <p>Seat map with versioned lock state, reservations with TTL, confirmed bookings.</p>
          <section>
            <h3>PostgreSQL: Venues & Sections</h3>
            <CodeBlock language="sql" code={`CREATE TABLE venues (
    venue_id        UUID PRIMARY KEY,
    name            VARCHAR(256) NOT NULL,
    capacity        INT,
    layout_svg_url  TEXT
);

CREATE TABLE venue_sections (
    section_id      UUID PRIMARY KEY,
    venue_id        UUID REFERENCES venues,
    name            VARCHAR(64),
    total_seats     INT,
    UNIQUE (venue_id, name)
);`} />
          </section>

          <section>
            <h3>MySQL: Events & Shows</h3>
            <CodeBlock language="sql" code={`CREATE TABLE events (
    event_id        UUID PRIMARY KEY,
    title           VARCHAR(256) NOT NULL,
    category        VARCHAR(64),
    venue_id        UUID NOT NULL,
    is_hot          BOOLEAN DEFAULT FALSE,
    status          VARCHAR(20) DEFAULT 'upcoming',
    FULLTEXT idx_search (title, artist_name, description)
);

CREATE TABLE shows (
    show_id         UUID PRIMARY KEY,
    event_id        UUID NOT NULL,
    venue_id        UUID NOT NULL,
    show_time       TIMESTAMP NOT NULL,
    available_seats INT NOT NULL
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Seats & Holds</h3>
            <CodeBlock language="sql" code={`CREATE TABLE seats (
    seat_id         VARCHAR(16),
    show_id         UUID NOT NULL,
    section_name    VARCHAR(64),
    status          VARCHAR(12) NOT NULL DEFAULT 'available',
    held_by         UUID,
    held_until      TIMESTAMP,
    booked_by       UUID,
    booking_id      UUID,
    version         INT DEFAULT 0,
    PRIMARY KEY (show_id, seat_id),
    CONSTRAINT chk_status CHECK (status IN ('available', 'held', 'booked')),
    CONSTRAINT uq_booked UNIQUE (show_id, seat_id, booking_id)
);

CREATE TABLE seat_holds (
    hold_id         UUID PRIMARY KEY,
    user_id         UUID NOT NULL,
    show_id         UUID NOT NULL,
    seat_ids        TEXT[] NOT NULL,
    status          VARCHAR(20) DEFAULT 'active',
    hold_expires_at TIMESTAMP NOT NULL
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Bookings & Tickets</h3>
            <CodeBlock language="sql" code={`CREATE TABLE bookings (
    booking_id      UUID PRIMARY KEY,
    user_id         UUID NOT NULL,
    show_id         UUID NOT NULL,
    seat_ids        TEXT[] NOT NULL,
    total_amount    DECIMAL(10,2) NOT NULL,
    payment_id      UUID,
    status          VARCHAR(20) DEFAULT 'confirmed',
    idempotency_key VARCHAR(128) UNIQUE
);

CREATE TABLE tickets (
    ticket_id       UUID PRIMARY KEY,
    booking_id      UUID NOT NULL REFERENCES bookings,
    show_id         UUID NOT NULL,
    seat_id         VARCHAR(16) NOT NULL,
    qr_code_url     TEXT,
    status          VARCHAR(20) DEFAULT 'active',
    UNIQUE (show_id, seat_id, status) WHERE status = 'active'
);`} />
          </section>

          <section>
            <h3>PostgreSQL: Payments</h3>
            <CodeBlock language="sql" code={`CREATE TABLE payments (
    payment_id      UUID PRIMARY KEY,
    booking_id      UUID REFERENCES bookings,
    user_id         UUID NOT NULL,
    amount          DECIMAL(10,2) NOT NULL,
    currency        VARCHAR(3) DEFAULT 'INR',
    payment_method  VARCHAR(32),            -- 'credit_card', 'debit_card', 'upi', 'wallet'
    gateway         VARCHAR(32),            -- 'stripe', 'razorpay'
    gateway_txn_id  VARCHAR(128),           -- PSP's transaction reference
    authorization_id VARCHAR(128),
    status          VARCHAR(20),            -- 'authorized', 'captured', 'voided', 'refunded'
    idempotency_key VARCHAR(128) UNIQUE,
    created_at      TIMESTAMP DEFAULT NOW(),
    captured_at     TIMESTAMP
);`} />
          </section>

          <section>
            <h3>Redis Structure</h3>
            <CodeBlock language="text" code={`# Seat holds
Key:    seat:{show_id}:{seat_id}:lock
Value:  {user_id}:{hold_id}
TTL:    600 (10 minutes)

# Virtual Queue Sorted Set
Key:    queue:{event_id}:{show_id}
Members: user_id
Scores:  join_timestamp_microseconds

# Caches
Key:    seats:avail:set:{show_id} (Set of available seats)
Key:    event:meta:{event_id} (JSON string metadata)`} />
          </section>

          <section>
            <h3>Kafka Topics</h3>
            <CodeBlock language="text" code={`Topic: seat-status-changes        (partition key: show_id)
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
          <p>Thundering herd on on-sale, reservation timeout races, and payment gateway timeouts.</p>
          <ContentTable
            headers={["Concern", "Solution"]}
            rows={generalFaultToleranceRows}
          />

          <section>
            <h3>1. Double-Booking Prevention</h3>
            <p>Four distinct layers of defense protect seat integrity:</p>
            <ol>
              <li><strong>Redis SET NX</strong>: Pre-locks the seat in-memory before reaching the database.</li>
              <li><strong>DB optimistic lock</strong>: The version column is verified in the update query.</li>
              <li><strong>DB unique constraint</strong>: A conditional unique index on <code>(show_id, seat_id, booking_id)</code> prevents concurrent booking writes.</li>
              <li><strong>Application check</strong>: Ensures the booking actor matches the hold owner.</li>
            </ol>
          </section>

          <section>
            <h3>2. Hold Not Released (Cleanup)</h3>
            <ul>
              <li><strong>Primary</strong>: Redis keys automatically expire using TTL (10 minutes).</li>
              <li><strong>Secondary</strong>: Background Hold Expiry Worker continuously runs to release PostgreSQL rows that passed their expiration time.</li>
            </ul>
          </section>

          <section>
            <h3>3. Payment Succeeds but Booking DB Write Fails</h3>
            <p><strong>Compensating Saga</strong>: If the database write times out or errors, the Booking Service captures this failure and triggers an immediate asynchronous refund command to the Payment Service, while voiding the card authorization and releasing Redis locks.</p>
          </section>

          <section>
            <h3>4. Payment Gateway Timeout</h3>
            <p>The transaction is marked as <code>payment_pending</code> rather than immediately failed. A background polling worker contacts Stripe/PSP API with the idempotency key to confirm status before releasing or capturing funds.</p>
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
          <p>Waitlist, transfer, and anti-bot measures are production details worth mentioning.</p>
          <section>
            <h3>1. Contiguous Seat Selection Algorithm</h3>
            <p>Finds group seating while prioritizing center placement and lower row numbers:</p>
            <CodeBlock language="python" code={`def find_best_contiguous_seats(show_id: str, section: str, count: int) -> List[Seat]:
    rows = db.query("""
        SELECT row, seat_id, number, status 
        FROM seats 
        WHERE show_id = %s AND section_name = %s 
        ORDER BY row ASC, number ASC
    """, show_id, section)
    
    candidates = []
    for row_label, seats_in_row in group_by_row(rows):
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
        
    def score(run):
        group = run[:count]
        row_ord = ord(group[0].row)
        center = max(s.number for s in seats_in_row) / 2
        avg_pos = sum(s.number for s in group) / count
        return (row_ord * 100) + abs(center - avg_pos)
        
    best_run = min(candidates, key=score)
    return best_run[:count]`} />
          </section>

          <section>
            <h3>2. Dynamic Pricing Engine</h3>
            <CodeBlock language="python" code={`def calculate_dynamic_price(show_id: str, section: str, base_price: float) -> float:
    show = get_show(show_id)
    section_info = get_section_info(show_id, section)
    
    # Factor 1: Demand (fill rate)
    fill_rate = 1 - (section_info.available / section_info.total)
    demand_multiplier = 1.0
    if fill_rate > 0.9:
        demand_multiplier = 1.5
    elif fill_rate > 0.7:
        demand_multiplier = 1.2
        
    # Factor 2: Time to show
    hours_to_show = (show.show_time - now()).total_seconds() / 3600
    time_multiplier = 1.0
    if hours_to_show < 2:
        time_multiplier = 0.7
        
    price = base_price * demand_multiplier * time_multiplier
    return round(max(min(price, base_price * 2.0), base_price * 0.6), 2)`} />
          </section>

          <section>
            <h3>3. QR Ticket offline Verification (JWT Asymmetric RS256)</h3>
            <CodeBlock language="python" code={`# Ticket verification at venue gates
def verify_ticket_qr(qr_data: str) -> VerificationResult:
    try:
        # Verified using public RSA key offline
        payload = jwt.decode(qr_data, QR_PUBLIC_KEY, algorithms=["RS256"])
    except jwt.ExpiredSignatureError:
        return VerificationResult(valid=False, reason="Ticket expired")
    except jwt.InvalidTokenError:
        return VerificationResult(valid=False, reason="Invalid ticket")
        
    if is_already_scanned(payload["ticket_id"]):
        return VerificationResult(valid=False, reason="Ticket already used")
        
    mark_scanned(payload["ticket_id"])
    return VerificationResult(valid=True, seat=payload["seat_id"], ticket_id=payload["ticket_id"])`} />
          </section>

          <section>
            <h3>4. Priority-Based Waitlist</h3>
            <CodeBlock language="python" code={`# Score weight by user tier
WAITLIST_PRIORITY_WEIGHTS = {
    'premium_subscriber': 3.0,
    'loyalty_gold': 2.0,
    'regular': 1.0
}

def waitlist_score(user, created_at):
    priority = WAITLIST_PRIORITY_WEIGHTS.get(user.tier, 1.0)
    return priority * 1000000 - created_at.timestamp()`} />
          </section>

          <section>
            <h3>5. Scalper Bot Prevention</h3>
            <p>To prevent ticket hoarding by automated scalping scripts during hot-on-sales, a multi-layered bot mitigation strategy is employed:</p>
            <ContentTable
              headers={["Defense Mechanism", "How It Works", "Effectiveness"]}
              rows={[
                { defenseMechanism: "CAPTCHA (reCAPTCHA v3)", howItWorks: "Score-based risk assessment before allowing entry into the virtual queue.", effectiveness: "High" },
                { defenseMechanism: "Strict Rate Limiting", howItWorks: "Enforces max 4 tickets per authenticated user/credit card/phone number.", effectiveness: "Medium" },
                { defenseMechanism: "Browser Fingerprinting", howItWorks: "Canvas fingerprint, WebGL hashes, and font enumerations to detect VM/headless browsers.", effectiveness: "High" },
                { defenseMechanism: "TLS Fingerprinting (JA3)", howItWorks: "Inspects TLS Client Hello signatures to distinguish real browsers from scripts.", effectiveness: "High" },
                { defenseMechanism: "Verified Fan Program", howItWorks: "Pre-registering accounts days before the on-sale, backed by phone/ID verification.", effectiveness: "Very High" },
                { defenseMechanism: "Phone OTP verification", howItWorks: "Requires an SMS/OTP check at checkout to authenticate human buyers.", effectiveness: "High" }
              ]}
            />
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>FR/NFR and on-sale spike framing (3 min)</li>
                <li>Virtual waiting room for admission control (7 min)</li>
                <li>Redis atomic seat holds with TTL (7 min)</li>
                <li>Reserved vs general admission scope (4 min)</li>
                <li>Hold-to-DB reconciliation on checkout (4 min)</li>
              </ul>
            </li>
              <li>Open with the on-sale spike scenario — millions of users, finite seats — and frame it as a Contention pattern problem from the start.</li>
              <li>Propose a virtual waiting room that admission-controls traffic before it reaches the booking service; tune drain rate with Back-of-the-Envelope Estimation.</li>
              <li>Clarify scope: reserved seating (this design) vs general admission (no seat map — inventory counter only). GA on-sales use token-bucket admission without per-seat Redis locks.</li>
              <li>If Redis hold exists but DB says available (split-brain after failover): DB wins — reject hold, release Redis key, return 409. Never confirm booking without DB CAS success.</li>
              <li>Use Redis atomic holds (<code>SET NX EX</code>) for seat reservations with a TTL, then confirm asynchronously in PostgreSQL — hybrid over pure DB locking.</li>
              <li>Contrast pessimistic (<code>SELECT FOR UPDATE</code>), optimistic (CAS), and Redis holds; explain why pure pessimistic locking collapses under concert demand.</li>
              <li>Make payment confirmation idempotent — the same hold token must not charge twice if the client retries after a timeout.</li>
              <li>Cover QR ticket verification: signed payloads, one-time scan marking, and anti-replay to block duplicate entry.</li>
              <li>Mention bot mitigation layers (CAPTCHA, rate limits, verified fan programs) as operational requirements, not afterthoughts.</li>
              <li>Common pitfall: locking rows in PostgreSQL for every browse request instead of only at checkout confirmation.</li>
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
          <p>Your interviewer will push on concurrency control for hot on-sales. Walk through pessimistic vs optimistic locking and state what you&apos;d pick when 1M users hit Buy simultaneously.</p>
          <section>
            <h3>Pessimistic vs. Optimistic Locking vs. Redis Atomic Holds</h3>
            <p><strong>Pessimistic Locking (SELECT FOR UPDATE)</strong>:
              <br />✓ Simple and guaranteed correct in the DB.
              <br />✗ Poor performance under massive concurrent demand; blocks connection pools.
            </p>
            <p><strong>Optimistic Locking (CAS / Version check)</strong>:
              <br />✓ High throughput under moderate read-heavy load; no long DB locks.
              <br />✗ Under high contention (concert on-sale) → extreme abort/retry rates, degrading user experience.
            </p>
            <p><strong>Redis Atomic Holds (SET NX EX)</strong>:
              <br />✓ Ultra-fast (sub-ms), handles 100K+ ops/sec, auto-expires unused slots.
              <br />✗ More complex multi-resource state management; requires async reconciliation.
            </p>
            <p><em>Recommendation</em>: Hybrid model using Redis for hold locks, and PostgreSQL row updates on confirmation.</p>
          </section>

          <section>
            <h3>Virtual waiting room drain rate</h3>
            <p>Tuning the virtual waiting room drain rate is an operational balancing act. A high drain rate results in a fast queue experience but runs the risk of overloading downstream booking microservices and database connection pools. Conversely, a conservative drain rate keeps the system stable but increases customer queue wait times, encouraging abandonment.</p>
            <h4>Back-of-the-Envelope Admission Rate Estimation:</h4>
            <p>To determine the ideal queue admission rate, we can apply this capacity planning formula:</p>
            <CodeBlock language="text" code={`Formula:
  Admit Rate (users/sec) = Available Seats / Avg Checkout Duration (seconds)

Example:
  - Event capacity: 5,000 available seats
  - Average checkout transaction duration: 3 minutes (180 seconds)
  - Target hold safety factor: 1.0 (fill all seats in one checkout wave)
  
Calculation:
  - 5,000 seats / 180 seconds = ~27.7 users/second
  
Operational Setting:
  - Set queue gate release rate to 28 users per second.
  - This ensures PostgreSQL connections never experience more than 5,000 concurrent active holds, completely eliminating connection pool exhaustion.`} />
          </section>
        </div>
      ),
    },
  ],
};
