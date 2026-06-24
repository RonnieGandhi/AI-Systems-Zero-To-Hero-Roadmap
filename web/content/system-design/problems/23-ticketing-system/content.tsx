import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii, bookingFlowAscii, seatStatesAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrorsForProblem } from "@/content/system-design/common-api-errors";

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



const commonApiErrors = buildApiErrorsForProblem("23-ticketing-system");
export const content: ProblemContent = {
  slug: "23-ticketing-system",
  category: "applications",
  difficulty: "hard",
  stars: 4,
  title: "Design a Ticketing System (BookMyShow / TicketMaster)",
  order: 23,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Strong Consistency</strong>: Two users must NOT book the same seat (the #1 constraint)</li>
          <li><strong>High Availability</strong>: 99.99% availability</li>
          <li><strong>Low Latency</strong>: Seat availability loads in &lt; 200 ms</li>
          <li><strong>Handle Traffic Spikes</strong>: Popular events (Taylor Swift, Avengers premiere) → 1M+ users hitting the system simultaneously</li>
          <li><strong>Fair Booking</strong>: First-come-first-served; prevent bots from grabbing all tickets</li>
          <li><strong>Idempotent</strong>: No double-booking, no double-charging</li>
          <li><strong>Scalability</strong>: 1000+ concurrent events, 10M+ bookings/day during peak</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <div className="stack-md">
          <CapacityTable rows={capacityRows} />
          <CodeBlock language="text" code={`Scale challenge: 1M users hitting 'Buy' at 10:00:00 AM. 
Needs Virtual Queue to protect the transactional database.`} />
        </div>
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <AsciiDiagram diagram={architectureAscii} />
          <p>The system uses <strong>Redis</strong> for fast seat locking and <strong>PostgreSQL</strong> as the source of truth for confirmed bookings. A <strong>Virtual Queue</strong> service acts as a buffer for high-traffic spikes.</p>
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
            <AsciiDiagram diagram={bookingFlowAscii} />
          </section>

          <section>
            <h3>2. Seat Lifecycle & States</h3>
            <AsciiDiagram diagram={seatStatesAscii} />
          </section>

          <section>
            <h3>3. API Gateway: First Line of Defense</h3>
            <ul>
              <li><strong>Bot detection</strong>: Fingerprint client (TLS fingerprint, JS challenge, device fingerprint). Block known headless browsers (Puppeteer, Selenium)</li>
              <li><strong>Rate limiting</strong>: Token bucket per IP (100 req/min), per user (50 req/min for booking endpoints)</li>
              <li><strong>Virtual queue gate</strong>: For hot events, redirect all booking attempts through Virtual Queue Service instead of directly to Booking Service</li>
              <li><strong>JWT validation</strong>: Verify booking token issued by Virtual Queue (contains event_id, user_id, expiry)</li>
            </ul>
          </section>

          <section>
            <h3>4. Event / Search Service</h3>
            <ul>
              <li><strong>Catalog management</strong>: CRUD for events, venues, shows, pricing tiers</li>
              <li><strong>Search</strong>: Elasticsearch index on event title, category, city, venue, artist name, tags</li>
              <li><strong>Caching</strong>: Redis caches hot event metadata (poster, description, show times) with TTL=5min</li>
              <li><strong>Why MySQL for catalog</strong>: Relational data with clear schema. Read replicas for search traffic</li>
            </ul>
          </section>

          <section>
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
            <h3>9. Payment Service: Two-Phase Payment with Idempotency</h3>
            <ul>
              <li><strong>Why two-phase?</strong> Hold the funds first (authorize), confirm the charge after booking is persisted (capture). If booking fails, release the authorization: no money moves.</li>
              <li><strong>Idempotency</strong>: Every payment attempt has a unique <code>idempotency_key</code> (reused <code>hold_id</code>) → retry-safe.</li>
            </ul>
          </section>

          <section>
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
              <li>Open with the on-sale spike scenario — millions of users, finite seats — and frame it as a Contention pattern problem from the start.</li>
              <li>Propose a virtual waiting room that admission-controls traffic before it reaches the booking service; tune drain rate with Back-of-the-Envelope Estimation.</li>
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
