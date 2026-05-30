import type { SeniorDepth } from "../types";

export const seniorDepth: SeniorDepth = {
  slug: "23-ticketing-system",
  targetLevel: "senior",
  sheetGuidance: {
    arch25:
      "Concurrency under contention. Nail seat map model, lock TTL semantics, pessimistic vs optimistic locking trade-offs, double-booking prevention, and fair waiting queue (virtual waiting room).",
    arch50:
      "Add dynamic pricing tiers, season ticket holder priority, and resale marketplace with transfer locks.",
    arch75:
      "Staff: prove correctness under partition (can you double-book if DB splits?), and how Ticketmaster-scale on-sales differ from normal checkout.",
  },
  preamble: {
    prompt:
      "Design an online ticketing system like Ticketmaster. Users browse events, select seats from a venue map, and purchase tickets. Prevent double-booking when thousands of users compete for the same seats during a popular on-sale.",
    clarifyingQuestions: [
      {
        question: "Reserved seating or general admission?",
        why: "Reserved = seat-level locking with map UI. GA = inventory counter only (simpler, see #68 flash sale pattern).",
      },
      {
        question: "On-sale spike — how many concurrent users for hot events?",
        why: "500K users × 20K seats = extreme contention. Drives waiting room, lock TTL, and lock granularity.",
      },
      {
        question: "Lock duration — how long can user hold seats before payment?",
        why: "7–10 min industry standard. Too short = abandoned carts; too long = seats locked during sellout frenzy.",
      },
      {
        question: "Optimistic or pessimistic locking acceptable?",
        why: "Pessimistic (row lock) is safe but serializes; optimistic works for low contention, fails at on-sale scale.",
      },
    ],
    inScope: [
      "Venue seat map and availability model",
      "Seat locking with TTL during checkout",
      "Double-booking prevention under concurrency",
      "Waiting queue / virtual waiting room for hot on-sales",
      "Order completion and ticket issuance",
    ],
    outOfScope: [
      "Payment processing details (#24)",
      "Secondary resale marketplace full design",
      "Venue access control / barcode scanning at gate",
      "Dynamic pricing / surge (#73)",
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
      answer:
        "Seat map: venue → sections → rows → seats. Each seat is a row: (event_id, section, row, seat_num, status, lock_holder, lock_expires_at). Status enum: AVAILABLE | HELD | SOLD. Index on (event_id, status) for available seat queries. UI loads static map (JSON/SVG) + polls availability bitmap (1 bit per seat, compressed) or WebSocket delta updates. Don't query 80K rows individually — serve compact availability vector (~10 KB) updated on lock/release events. Source of truth: PostgreSQL or CockroachDB for ACID on seat rows.",
      level: "senior",
    },
    {
      question: "Seat locking with TTL — exact mechanism?",
      answer:
        "User selects seat → POST /hold {event_id, seat_ids[], session_id}. Server: BEGIN TX → for each seat: UPDATE seats SET status='HELD', lock_holder=session_id, lock_expires_at=now()+10min WHERE event_id=? AND seat_id=? AND status='AVAILABLE' (or lock expired). If all rows updated (count match): COMMIT, return hold_id + expiry. Else: ROLLBACK, return 409 with seats no longer available. Redis mirror: SET hold:{event}:{seat} session_id EX 600 NX — fast reject before DB. DB is authoritative; Redis is optimistic filter. TTL expiry: cron + Redis keyspace notifications → release HELD → AVAILABLE. Payment completes → HELD → SOLD atomically with same CAS pattern.",
      level: "senior",
    },
    {
      question: "Pessimistic vs optimistic locking — when to use each?",
      answer:
        "Pessimistic (SELECT FOR UPDATE): locks seat row on read. Safe, serial — one transaction at a time per seat. Works for low contention (theater with 200 seats, normal traffic). Breaks at on-sale: 500K transactions queue on hot rows → DB connection exhaustion. Optimistic (CAS/version): UPDATE ... WHERE status=AVAILABLE. No lock held during read; conflicts detected at write. Retry on failure. Good for low contention; at on-sale 499K retries on same seat = thundering herd. Hybrid (production): Redis DECR-style token for hot events — pre-partition seats into pools; or queue users and admit N/sec to seat selection. DB pessimistic only within admitted batch. Staff: CockroachDB serializable isolation gives optimistic with automatic retry — still need admission control.",
      level: "staff",
    },
    {
      question: "How do you guarantee zero double-booking?",
      answer:
        "Invariant: each seat has exactly one terminal owner. Enforce via DB unique constraint on (event_id, seat_id) where status IN (HELD, SOLD) — only one active claim. State transitions are CAS: AVAILABLE→HELD only if currently AVAILABLE or expired HELD; HELD→SOLD only if lock_holder matches and not expired. Never skip HELD → SOLD requires valid hold. Idempotent purchase: payment callback keyed by hold_id; second callback is no-op. Test: chaos — kill TX mid-commit; verify no seat stuck HELD forever (TTL reaper). Formal: linearizable seat state per partition key (event_id + seat_id) — single-row transactions guarantee this on any SQL DB.",
      level: "senior",
    },
    {
      question: "Virtual waiting room — how does it work fairly?",
      answer:
        "On on-sale open: don't admit all 500K to seat map. Queue-it pattern: user joins queue → assigned random position (not arrival order alone — prevents bot advantage from pre-connect). Admit rate: 5K users/min to seat selection based on backend capacity (measured DB TPS). WebSocket pushes 'your turn' when position < threshold. Queue token (signed JWT) required to call /hold — expires in 30 min. Fairness: random shuffle at queue open ( Fisher-Yates on pre-registered users) + early-bird window for fan club (separate queue pool with 20% seat allocation). Anti-bot: proof-of-work or CAPTCHA at queue entry; device fingerprint rate limit. Staff: discuss lottery vs queue — lottery is fairer but worse UX for engaged fans.",
      level: "staff",
    },
    {
      question: "User's lock expires at payment screen — what happens?",
      answer:
        "Grace period: show countdown timer synced to server time (not client clock). At T-60 sec: warn 'extend hold?' — one-time 5-min extension if user clicks (max 1 extension per session, prevents indefinite lock). On expiry: seats return to AVAILABLE; WebSocket broadcasts availability update to all map viewers; user gets modal 'Seats released — reselect'. If payment in-flight at expiry: payment service checks hold still valid before capture; if expired, void auth and prompt reselect. Edge case: payment succeeds but hold expired (race) — reconciliation job refunds auto + logs incident; design prevents by checking hold in same TX as SOLD transition.",
      level: "senior",
    },
  ],
  evolution: [
    {
      phase: "Phase 1 — Simple reserved seating",
      description:
        "Monolith + PostgreSQL. Pessimistic row locks on seat hold. 10-min TTL via scheduled job. No waiting room — all users hit seat map directly. Works for venues < 5K seats, normal sales.",
      components: ["Monolith", "PostgreSQL row locks", "TTL cron", "Static seat map"],
      trigger: "On-sale for 20K-seat arena: DB connection pool exhausted in 30 sec",
    },
    {
      phase: "Phase 2 — Redis gate + waiting room",
      description:
        "Virtual waiting room admits rate-limited batches. Redis SETNX pre-check before DB CAS. WebSocket for live availability map. Hold extension API. Separate read replicas for seat map browsing; writes to primary only.",
      components: ["Waiting room", "Redis SETNX gate", "WebSocket availability", "CAS seat TX", "Read replicas"],
      trigger: "Double-booking incident from race between two app servers (before Redis gate)",
    },
    {
      phase: "Phase 3 — On-sale platform",
      description:
        "Event-sharded seat databases (hot event isolated). CockroachDB for multi-region venues. Pre-load seat inventory into Redis for hold path; async confirm to DB. Lottery mode for ultra-hot events. Real-time queue position with estimated wait.",
      components: ["Event sharding", "Redis-primary hold path", "CockroachDB", "Lottery mode", "Queue ETA"],
      trigger: "International tour — seats must sell simultaneously in US + EU without split-brain",
    },
  ],
  operational: {
    slos: [
      { metric: "Double-booking rate", target: "0", rationale: "Hard invariant — legal and trust catastrophe" },
      { metric: "Hold acquisition p99", target: "< 500ms", rationale: "User selecting seats — snappy feedback" },
      { metric: "Waiting room admission accuracy", target: "100%", rationale: "Queue token must map to admitted user" },
      { metric: "Availability broadcast lag", target: "< 1 sec", rationale: "Map must reflect releases in near-real-time" },
    ],
    incidents: [
      {
        scenario: "TTL reaper stuck — thousands of seats locked as HELD",
        detection: "Available seat count near zero despite low sales; lock_expires_at in past but status still HELD",
        mitigation: "Emergency reaper script: release all HELD where expires_at < now() - 1min; fix cron; extend on-sale pause if needed",
      },
      {
        scenario: "Waiting room bypass — bots hit /hold directly",
        detection: "Hold rate 10× admission rate; queue depth stable but DB melting",
        mitigation: "Enforce signed queue token on /hold middleware; rotate signing key; block offending IP ranges; CAPTCHA escalation",
      },
      {
        scenario: "Split-brain double-book during DB failover",
        detection: "Two confirmation emails for same seat; customer support alert",
        mitigation: "Use CockroachDB/Patroni with synchronous replication for seat partition; favor unavailability over inconsistency; manual refund + alternate seat for affected buyer",
      },
    ],
    costDrivers: [
      "On-sale DB TPS: 5K holds/min × $0.001/query on provisioned IOPS — spike provisioning for 2-hour window",
      "WebSocket connections: 500K concurrent × connection memory on gateway cluster",
      "Waiting room infra: mostly stateless — queue state in Redis is cheap vs seat DB contention cost",
    ],
    multiRegion:
      "Seat inventory for a venue lives in one region (single writer). Global fans route to that region's API during on-sale. CDN for static seat maps only — never cache availability. Multi-region failover = pause sales, not active-active on seat rows.",
  },
};
