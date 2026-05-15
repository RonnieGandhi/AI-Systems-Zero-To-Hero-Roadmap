import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";

const capacityRows = [
  { metric: "Active events at any time", value: "50K" },
  { metric: "Seats per event (avg)", value: "500" },
  { metric: "Total bookable seats", value: "25M" },
  { metric: "Bookings / day", value: "5M" },
  { metric: "Peak bookings / sec (hot event)", value: "50K" },
  { metric: "Seat checks / sec (availability)", value: "500K" },
  { metric: "Temporary holds active at peak", value: "1M" },
];

const faultToleranceRows = [
  { technique: "DB replication", application: "PostgreSQL synchronous standby ? zero booking data loss on primary failure" },
  { technique: "Redis Cluster", application: "3 masters + 3 replicas for seat locks; auto-failover" },
  { technique: "Kafka durability", application: "RF=3, min.insync.replicas=2; no event lost" },
  { technique: "Idempotency keys", application: "On booking confirmation API ? prevents double-charge on retry" },
  { technique: "Circuit breaker", application: "Between Booking Service ? Payment Gateway" },
  { technique: "Multi-AZ deployment", application: "All critical services deployed across 3 availability zones" },
];

export const content: ProblemContent = {
  slug: "23-ticketing-system",
  category: "commerce-marketplace",
  difficulty: "hard",
  stars: 4,
  title: "Design a Ticketing System (BookMyShow / TicketMaster)",
  order: 23,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "?",
      content: (
        <ul>
          <li><strong>Browse events</strong>: Search and browse movies, concerts, sports events by location, date, genre</li>
          <li><strong>View available seats</strong>: Display seat map with real-time availability (available, reserved, booked)</li>
          <li><strong>Select seats</strong>: User selects specific seats (for assigned seating) or quantity (for general admission)</li>
          <li><strong>Temporary hold</strong>: Selected seats are temporarily held (5-10 minutes) while user completes checkout</li>
          <li><strong>Book & Pay</strong>: Complete booking with payment</li>
          <li><strong>Booking confirmation</strong>: E-ticket (QR code) via email/app</li>
          <li><strong>Cancel/Refund</strong>: Cancel booking and process refund based on cancellation policy</li>
          <li><strong>Waiting list</strong>: If show is sold out, join a waiting list</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "?",
      content: (
        <ul>
          <li><strong>Strong Consistency</strong>: Two users must NOT book the same seat (the #1 constraint)</li>
          <li><strong>High Availability</strong>: 99.99%</li>
          <li><strong>Low Latency</strong>: Seat availability loads in &lt; 200 ms</li>
          <li><strong>Handle Traffic Spikes</strong>: Popular events ? 1M+ users hitting the system simultaneously</li>
          <li><strong>Fair Booking</strong>: First-come-first-served; prevent bots from grabbing all tickets</li>
          <li><strong>Idempotent</strong>: No double-booking, no double-charging</li>
          <li><strong>Scalability</strong>: 1000+ concurrent events, 10M+ bookings/day during peak</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "?",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "?",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "?",
      content: (
        <div className="stack-md">
          <section>
            <h3>API Gateway — First Line of Defense</h3>
            <ul>
              <li><strong>Bot detection</strong>: Fingerprint client (TLS fingerprint, JS challenge, device fingerprint)</li>
              <li><strong>Rate limiting</strong>: Token bucket per IP (100 req/min), per user (50 req/min for booking endpoints)</li>
              <li><strong>Virtual queue gate</strong>: For hot events, redirect all booking attempts through Virtual Queue Service</li>
              <li><strong>JWT validation</strong>: Verify booking token issued by Virtual Queue</li>
            </ul>
          </section>

          <section>
            <h3>Booking Service — The Heart of the System</h3>
            <p><strong>Hold Acquisition — Multi-Seat Atomic Hold (Lua Script)</strong>:</p>
            <CodeBlock language="lua" code={`-- Redis Lua script: atomic multi-seat hold
for i, key in ipairs(KEYS) do
    if redis.call('EXISTS', key) == 1 then
        return {0, key}
    end
end
for i, key in ipairs(KEYS) do
    redis.call('SET', key, ARGV[1], 'EX', ARGV[2])
end
return {1, 'OK'}`} />
            <p><strong>Why Lua script?</strong> Redis executes Lua scripts atomically (single-threaded). No other command can interleave between the EXISTS checks and SET commands.</p>
          </section>

          <section>
            <h3>Virtual Queue Service — Handling 1M Simultaneous Users</h3>
            <CodeBlock language="text" code={`+---------+     +---------------+     +--------------+
¦  Users  ¦----?¦ API Gateway   ¦----?¦ Virtual Queue¦
¦ (1M)    ¦     ¦ (routes to Q) ¦     ¦ Service      ¦
+---------+     +---------------+     +--------------+
                                       +------?-------+
                                       ¦   Redis      ¦
                                       ¦ (ZSET queue) ¦
                                       +--------------+`} />
            <p>Users join via <code>ZADD queue:{'\u007b'}event_id{'\u007d'} timestamp user_id</code>. Queue Drainer Worker pops users in batches, issues signed JWT booking tokens, and controls the drain rate (e.g., 100 users/sec) based on Booking Service capacity.</p>
          </section>

          <section>
            <h3>Seat Map Service — Real-Time Availability Push</h3>
            <CodeBlock language="text" code={`Booking Service --(seat status changed)--? Kafka --? Seat Map Consumer --? WebSocket Server --? All connected clients`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "APIs",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Join Virtual Queue</h3>
            <CodeBlock language="http" code={`POST /api/v1/queue/join
{ "event_id": "evt-uuid", "show_id": "show-uuid" }
Response: { "queue_id": "q-uuid", "position": 4523, "estimated_wait_seconds": 180 }`} />
          </section>

          <section>
            <h3>Hold Seats</h3>
            <CodeBlock language="http" code={`POST /api/v1/bookings/hold
{ "show_id": "show-uuid", "seat_ids": ["P-A1", "P-A4"] }
Response: { "hold_id": "hold-uuid", "hold_expires_at": "2026-03-13T10:10:00Z", "total_amount": 1732 }`} />
          </section>

          <section>
            <h3>Confirm Booking</h3>
            <CodeBlock language="http" code={`POST /api/v1/bookings/confirm
Idempotency-Key: idem-uuid-12345
{ "hold_id": "hold-uuid", "payment_method_id": "pm-uuid" }
Response: { "booking_id": "booking-uuid", "status": "confirmed", "tickets": [...] }`} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "?",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL — Seats (Per-Show Instance)</h3>
            <CodeBlock language="sql" code={`CREATE TABLE seats (
    seat_id VARCHAR(16), show_id UUID NOT NULL,
    section_name VARCHAR(64), row VARCHAR(4), number INT,
    price DECIMAL(10,2),
    status VARCHAR(12) NOT NULL DEFAULT 'available',
    held_by UUID, held_until TIMESTAMP,
    booked_by UUID, booking_id UUID,
    version INT DEFAULT 0,
    PRIMARY KEY (show_id, seat_id),
    CONSTRAINT chk_status CHECK (status IN ('available', 'held', 'booked'))
);`} />
          </section>

          <section>
            <h3>Redis — Seat Locks, Queue, and Caches</h3>
            <CodeBlock language="text" code={`# Seat Holds (auto-expires)
Key: seat:{show_id}:{seat_id}:lock
Value: {user_id}:{hold_id}
TTL: 600 (10 minutes)  SET NX EX

# Virtual Queue
Key: queue:{event_id}:{show_id}
Type: Sorted Set (ZADD timestamp user_id)

# Available Seat Count
Key: seats:available:{show_id}
Value: integer (DECR on hold, INCR on expiry)`} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "?",
      content: (
        <div className="stack-md">
          <ContentTable headers={["Technique", "Application"]} rows={faultToleranceRows} />

          <section>
            <h3>Double-Booking Prevention (The #1 Guarantee)</h3>
            <CodeBlock language="text" code={`Layer 1: Redis SET NX EX       ? fast, atomic, prevents concurrent holds
Layer 2: DB optimistic lock    ? version column check on UPDATE
Layer 3: DB unique constraint  ? UNIQUE (show_id, seat_id) WHERE status='booked'
Layer 4: Application check     ? verify hold ownership before booking`} />
          </section>

          <section>
            <h3>Payment Succeeds but Booking DB Write Fails</h3>
            <CodeBlock language="text" code={`Solution (Saga with compensation):
  1. Booking Service detects DB failure
  2. Immediately calls Payment Service: POST /payments/{id}/refund
  3. Releases seat holds in Redis (DEL keys)
  4. Returns error to user: "Booking failed, payment will be refunded"
  5. Background reconciliation job: compare payments DB vs bookings DB`} />
          </section>

          <section>
            <h3>Race Condition: Hold Expires During Payment</h3>
            <CodeBlock language="text" code={`On "Pay" click, EXTEND the Redis TTL by 2 minutes (grace period):
  SET seat:{show_id}:{seat_id}:lock {user_id} XX EX 720
  (XX = only if exists, i.e., only if we still hold it)
If XX fails (lock already expired) ? abort checkout immediately, refund payment auth`} />
          </section>
        </div>
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "?",
      content: (
        <div className="stack-md">
          <section>
            <h3>Dynamic Pricing Engine</h3>
            <CodeBlock language="text" code={`Factors: Demand (fill rate), Time to show, Day of week
  If > 90% full ? 50% premium
  If < 2 hours to show ? 30% discount (last-minute fill)
  Weekend ? 20% premium
  Floor: 60% of base. Ceiling: 200% of base.`} />
          </section>

          <section>
            <h3>QR Ticket Generation & Verification</h3>
            <ul>
              <li>QR payload is a JWT signed with RSA (asymmetric) — venue scanners only need public key</li>
              <li>Works <strong>offline</strong>: scanner verifies JWT signature without calling the server</li>
              <li>Online check for "already scanned" is preferred but not required (local bloom filter as fallback)</li>
            </ul>
          </section>

          <section>
            <h3>Scalper Bot Prevention</h3>
            <ContentTable
              headers={["Defense", "How It Works", "Effectiveness"]}
              rows={[
                { defense: "CAPTCHA (reCAPTCHA v3)", how: "Score-based challenge before queue entry", effectiveness: "High" },
                { defense: "Rate limiting", how: "Max 4 tickets per user per event per phone", effectiveness: "Medium" },
                { defense: "Browser fingerprinting", how: "Canvas fingerprint, WebGL hash, font enumeration", effectiveness: "High" },
                { defense: "TLS fingerprinting (JA3)", how: "Distinguish real browsers from scripts", effectiveness: "High" },
                { defense: "Verified fan program", how: "Pre-register with ID verification", effectiveness: "Very high" },
                { defense: "Phone OTP", how: "Require OTP verification before checkout", effectiveness: "High" },
              ]}
            />
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive: Engineering Trade-offs",
      icon: "?",
      content: (
        <div className="stack-md">
          <section>
            <h3>Seat Reservation: Optimistic vs Pessimistic Locking</h3>
            <CodeBlock language="text" code={`Approach 1 — Pessimistic Locking (SELECT FOR UPDATE):
  Pros: Simple, correct, no retry logic
  Cons: Lock contention under high load

Approach 2 — Optimistic Locking (CAS / Version):
  Pros: No blocking, high throughput
  Cons: Requires retry logic; high abort rate under extreme contention

Approach 3 — Redis-Based Distributed Lock:
  SET seat:42:A12 user:123 NX PX 300000
  Pros: Sub-millisecond, scales independently
  Cons: Redis lock ? DB reservation

Recommendation: Standard ? optimistic locking. Flash sale ? Redis NX lock.`} />
          </section>

          <section>
            <h3>Virtual Waiting Room Under Demand Spikes</h3>
            <CodeBlock language="text" code={`Problem: Taylor Swift tickets go on sale. 2M users hit site simultaneously.
Solution: Virtual Queue with Redis sorted set (FIFO by join timestamp).
Admission controller allows N users/second into booking flow.
Formula: capacity = seats / avg_booking_time
If 5,000 seats, avg checkout = 3 min ? admit ~28 users/second`} />
          </section>
        </div>
      ),
    },
  ],
};
