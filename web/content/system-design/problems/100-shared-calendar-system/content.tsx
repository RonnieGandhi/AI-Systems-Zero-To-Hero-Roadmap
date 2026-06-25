import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";

const capacityRows = [
  { metric: "Users", calculation: "Given", value: "1B" },
  { metric: "Events per user (next 12 months)", calculation: "Given", value: "500 (including recurring expansions)" },
  { metric: "Total events", calculation: "Given", value: "500B (with recurring expansions)" },
  { metric: "Stored events (without expansion)", calculation: "Given", value: "50B" },
  { metric: "Calendar views / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100K" },
  { metric: "Event creates / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10K" },
  { metric: "Free/busy queries / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
];

const freeBusyAlgorithm = `Input: "Find when Alice, Bob, and Carol are all free next Tuesday 9am-5pm"

1. Fetch all events for each person on Tuesday (from cache or DB)
2. Build busy intervals per person:
   Alice: [9:00-10:00, 11:00-12:00, 14:00-15:00]
   Bob:   [9:30-10:30, 13:00-14:00]
   Carol: [10:00-11:30]
3. Merge all busy intervals → union: [9:00-12:00, 13:00-15:00]
4. Invert → free slots: [12:00-13:00, 15:00-17:00]
5. Filter by desired meeting duration

Optimization: Pre-compute daily free/busy bitmask (one bit per 15-min slot)
  8 hours × 4 slots/hr = 32 bits per day per person
  AND all bitmasks → free slots in O(1) bitwise operation`;

const rruleExpansion = `Wrong approach: Store every occurrence of "daily standup for 2 years" = 730 rows
Right approach: Store ONE row with recurrence rule (RRULE)

RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231
? Expands at query time to show individual occurrences

Exception handling:
  - "Edit this occurrence": store exception (overrides that single instance)
  - "Edit this and following": split into two recurrence rules
  - "Delete this occurrence": store exclusion date (EXDATE)

Storage: 1 event row + exceptions
Query: expand RRULE in [view_start, view_end] range at read time
Cache: pre-expand next 30 days in Redis for fast calendar view`;

const roomBooking = `-- Atomic room reservation (prevent double-booking)
BEGIN;
SELECT event_id FROM events
WHERE room_id = 'conf-room-A'
  AND date = '2026-03-14'
  AND (start_time < '11:00' AND end_time > '10:00')
FOR UPDATE;
-- If no rows returned, room is free
-- (FOR UPDATE cannot be used with COUNT/aggregates in PostgreSQL)
INSERT INTO events (room_id, start_time, end_time, ...) VALUES (...);
COMMIT;

-- Alternative: Exclusion constraint (database-level guarantee)
-- EXCLUDE USING gist (room_id WITH =, tsrange(start_time, end_time) WITH &&)
-- Prevents overlapping time ranges for same room automatically`;

const pgSchema = `CREATE TABLE events (
    event_id       UUID PRIMARY KEY,
    calendar_id    UUID NOT NULL,
    creator_id     UUID NOT NULL,
    title          TEXT, description TEXT, location TEXT,
    start_time     TIMESTAMPTZ NOT NULL,
    end_time       TIMESTAMPTZ NOT NULL,
    timezone       TEXT DEFAULT 'UTC',
    is_all_day     BOOLEAN DEFAULT FALSE,
    recurrence     TEXT,
    room_id        UUID,
    status         TEXT DEFAULT 'confirmed',
    EXCLUDE USING gist (room_id WITH =, tsrange(start_time, end_time) WITH &&)
        WHERE (room_id IS NOT NULL)
);

CREATE TABLE event_attendees (
    event_id     UUID REFERENCES events(event_id),
    user_id      UUID,
    rsvp_status  TEXT DEFAULT 'needs-action',
    PRIMARY KEY (event_id, user_id)
);`;

const timezoneDst = `Problem: "9 AM every Monday" in New York
  Summer (EDT, UTC-4): 9 AM local = 13:00 UTC
  Winter (EST, UTC-5): 9 AM local = 14:00 UTC

Storage: Store RRULE + original timezone ("America/New_York")
Expansion: At query time, expand RRULE using IANA tz database

NEVER store computed UTC offsets in the RRULE itself
Offsets change when DST rules change (governments update DST dates)
Must re-expand using latest IANA tzdata at render time`;

const shardingCalendar = `Shard by calendar_id (˜ user_id for primary calendar):
  events table: shard by calendar_id
  1B users / 256 shards = ~4M users per shard
  Single-user operations: single shard query ?

Cross-shard challenges:
  1. Free/busy query for 10 attendees across 10 shards:
     Solution: Pre-computed free/busy bitmasks in Redis
     Key: freebusy:{user_id}:{date} ? 32-bit bitmask
     No cross-shard DB queries needed ?

  2. Shared calendar: Kafka topic calendar-changes → each shard's consumer
     Eventual consistency: updates visible within 2-5 seconds

  3. Room booking: Separate rooms shard with exclusion constraints`;

const offlineSync = `Strategy: Field-level merge with last-write-wins per field

Example:
  Phone edit (offline, T=10:00): Changed title to "Team Standup v2"
  Laptop edit (online, T=10:05): Changed time to 10:30 AM
  
  Phone reconnects at T=10:15:
    - title: phone="Team Standup v2" (T=10:00), server is older
      → Accept phone's title ?
    - time: phone=10:00 AM (unchanged), server=10:30 AM (T=10:05)
      ? Keep server's time ?

Same-field conflict: Last-write-wins by timestamp
Deletion conflict: Option A (delete wins) vs Option B (preserve with changes)
Recurring event conflict: Apply bulk changes first, then single exceptions`;

const rruleVsMaterialized = `Option 1: Expand at read time (this design) ?
  Store: 1 row with RRULE
  ✓ Storage efficient: 1 row instead of 365+ rows per recurring event
  ? "Edit all future" is a single row update
  ✗ CPU cost at read time (~1ms per event)
  Mitigation: Redis cache of expanded events for next 30 days

Option 2: Materialized occurrences
  Store: 365 rows for "daily standup for 1 year"
  ✓ Simple queries (no expansion logic)
  ✗ Storage explosion: 500B+ rows for all users
  ? "Edit all future" requires updating 200+ rows atomically

Recommendation: Expand at read time + aggressive caching`;

const calendarApi = `POST   /api/events              ? Create event
GET    /api/events?start=...&end=...&calendar_id=...  → List events in range
PUT    /api/events/{id}          → Update event (this/all/following)
DELETE /api/events/{id}          → Delete event (this/all/following)
POST   /api/events/{id}/rsvp     → Accept/decline/tentative
GET    /api/freebusy             → Query free/busy for list of users
POST   /api/rooms/search         → Find available rooms for time slot
GET    /api/calendars            → List user's calendars
POST   /api/calendars/{id}/share → Share calendar with user/group`;



const kafkaEventDesign = `Topic: shared_calendar_system-events
  Partitions: 64 (scale consumers horizontally)
  Partition key: entity_id (user_id / order_id — preserves per-entity ordering)
  Retention: 7 days (compliance) or 24h (high-volume telemetry)
  Replication factor: 3, min.insync.replicas: 2

Producer: idempotent producer enabled (enable.idempotence=true)
Consumer: consumer group "shared_calendar_system-processors"
  - At-least-once delivery + idempotent handlers (dedup by event_id)
  - DLQ topic: shared_calendar_system-events-dlq (poison messages after 3 retries)
  - Lag alert: consumer lag > 60s → scale workers

Design a Shared Calendar System (like Google Calendar): async side effects MUST NOT block the synchronous API response.
  Sync path: validate → persist source of truth → publish event → return 201
  Async path: consumers update caches, indexes, notifications, aggregates`;

const commonApiErrors = buildApiErrors([], []);
export const content: ProblemContent = {
  slug: "100-shared-calendar-system",
  category: "realtime-systems",
  difficulty: "medium",
  companies: ["Google","Microsoft","Apple"],
  relatedConcepts: ["11-distributed-transactions-2pc-vs-saga","07-cap-theorem-and-consistency-models","31-system-design-interview-patterns","06-sql-vs-nosql"],
  seniorDepth: {
  "slug": "100-shared-calendar-system",
  "targetLevel": "staff",
  "preamble": {
    "prompt": "Design Shared Calendar System (like Google Calendar).",
    "clarifyingQuestions": [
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
      "End-to-end Shared Calendar System flows and API contracts",
      "High-level architecture with major components",
      "Data model and storage choices with rationale",
      "Capacity estimation with shown math",
      "Primary failure modes and mitigations"
    ],
    "outOfScope": [
      "Flight and travel package bundling",
      "Property management / housekeeping systems",
      "Revenue-management ML model internals"
    ],
    "assumptions": [
      "Clarify scale (DAU, QPS, data volume) for shared calendar system in the first 5 minutes",
      "Standard reliability target 99.9%–99.99% unless problem implies higher (payments, booking)",
      "Managed cloud services (RDS, S3, Kafka, Redis) are acceptable building blocks"
    ]
  },
  "probes": [
    {
      "question": "What is the first thing that breaks as traffic grows 10×?",
      "answer": "The narrowest component in your critical path — usually the synchronous datastore or unsharded service tier. Throughput scales linearly only until p99 latency inflects; retries then amplify load. Fix: measure queue depth and p99 per hop, add caching or async where strong consistency isn't required, and shard the first resource hitting 70% sustained utilization.",
      "level": "senior"
    },
    {
      "question": "How do you roll out a schema or API change without downtime?",
      "answer": "Expand → dual-write/dual-read → backfill → contract. For shared calendar system: version APIs (v1/v2 parallel), feature-flag new paths, maintain backward compatibility for in-flight clients. Database: add nullable column first, backfill async, then enforce NOT NULL in phase 2. Rollback plan: flip flag off within 5 minutes.",
      "level": "staff"
    },
    {
      "question": "What would you monitor, and what page would you at 2am?",
      "answer": "Golden signals tied to user impact for shared calendar system: p99 latency on core API, 5xx rate, queue consumer lag, cache hit ratio, error budget burn. Page when: p99 > 2× SLO for 5min OR error rate > 0.5% OR lag > 120s. First action: rollback/canary halt before deep debugging. Runbook links from alert annotation.",
      "level": "staff"
    },
    {
      "question": "What would you do differently if you had 10× the budget? 1/10th?",
      "answer": "10×: managed services, multi-region, dedicated ML/features, higher replication factor. 1/10th: monolith, single region, async where possible, accept eventual consistency on non-critical paths.",
      "level": "staff"
    }
  ],
  "evolution": [
    {
      "phase": "Phase 1: MVP (0 to 100K users)",
      "description": "Monolith or minimal services proving core shared calendar system flows. Optimize for shipping speed and correctness over scale.",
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
  title: "Design a Shared Calendar System (like Google Calendar)",
  order: 100,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <ul>
          <li><strong>Create, update, delete events</strong> (title, time, location, description, recurrence)</li>
          <li><strong>Recurring events</strong>: daily, weekly, monthly, yearly, custom (RFC 5545 RRULE)</li>
          <li><strong>Invite attendees</strong>: send invitations, track RSVP</li>
          <li><strong>Free/busy lookup</strong>: check availability of multiple people across calendars</li>
          <li><strong>Calendar sharing</strong>: view-only or edit access to entire calendars</li>
          <li><strong>Reminders and notifications</strong> (push, email) before events</li>
          <li><strong>Time zone handling</strong>: events stored in UTC, displayed in user's timezone</li>
          <li><strong>Room/resource booking</strong>: find and reserve conference rooms</li>
          <li><strong>Calendar sync</strong>: CalDAV/iCal standard for external apps</li>
          <li><strong>Multiple calendars per user</strong> (personal, work, holidays)</li>
        </ul>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <ul>
          <li><strong>Consistency</strong>: No double-booking of rooms</li>
          <li><strong>Availability</strong>: 99.99%: calendar is always-on productivity tool</li>
          <li><strong>Low Latency</strong>: Calendar view load &lt; 200ms, free/busy query &lt; 500ms</li>
          <li><strong>Sync</strong>: Changes propagated to all devices within 5 seconds</li>
          <li><strong>Scalability</strong>: 1B+ users, 10B+ events</li>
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
            <h3>Recurring Events: Storage vs Expansion</h3>
            <CodeBlock language="text" code={rruleExpansion} />
          </section>

          <section>
            <h3>Free/Busy Query (Key Algorithm)</h3>
            <CodeBlock language="text" code={freeBusyAlgorithm} />
          </section>

          <section>
            <h3>Room Booking: PostgreSQL Exclusion Constraint</h3>
            <CodeBlock language="sql" code={roomBooking} />
          </section>

          <section>
            <h3>Time Zone + DST Deep Dive</h3>
            <CodeBlock language="text" code={timezoneDst} />
          </section>

          <section>
            <h3>CalDAV Sync Protocol</h3>
            <p>Client A edits ? server stores change ? version incremented. Client B sends GET with sync-token ? server returns changes since that token. Efficient delta sync: only sends diffs. Conflict resolution: Last-write-wins with server timestamp.</p>
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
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
          <section>
            <CodeBlock language="http" code={calendarApi} />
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
            <h3>Redis (Free/Busy Cache + RRULE Expansion Cache)</h3>
            <CodeBlock language="text" code={`freebusy:{user_id}:{date} ? 32-bit bitmask
calendar:{user_id}:{month} ? expanded events for month`} />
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
            <h3>Room Double-Booking Prevention</h3>
            <p>PostgreSQL exclusion constraint ? database-level guarantee. Even if two concurrent transactions try to book overlapping times, the constraint prevents both succeeding.</p>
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
          <CodeBlock language="text" code={`vs Ticketing (#23): Calendar manages TIME SLOTS not seats; recurring events are unique
vs Notification (#05): Calendar is the SOURCE of scheduled notifications
vs Job Scheduler (#28): Similar recurrence handling (RRULE ˜ cron), but calendar is user-facing

Unique challenges:
- RRULE expansion with exceptions is complex (RFC 5545 spec is 150+ pages)
- Time zone + DST: "9 AM every Monday" means different UTC times
- Free/busy across organizations: privacy (show busy, not event details)
- Room booking: exclusion constraints prevent overlapping reservations at DB level`} />

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>Frame scheduling conflicts as interval overlap detection — exclusion constraints or application-level locking.</li>
              <li>Explain free/busy aggregation across multiple calendars without exposing event details.</li>
              <li>Cover timezone handling: store UTC, display local — DST transitions break naive datetime math.</li>
              <li>Discuss recurring event expansion (RRULE) as lazy expansion vs precomputed instances.</li>
              <li>Mention invite flow with RSVP state machine and notification via async pipeline.</li>
              <li>Common pitfall: comparing local times across timezones without UTC normalization — meetings appear at wrong hours.</li>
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
            <h3>Scalability: Sharding Calendar Data</h3>
            <CodeBlock language="text" code={shardingCalendar} />
          </section>

          <section>
            <h3>Offline Sync Conflict Resolution</h3>
            <CodeBlock language="text" code={offlineSync} />
          </section>

          <section>
            <h3>RRULE Expansion at Read-Time vs Materialized</h3>
            <CodeBlock language="text" code={rruleVsMaterialized} />
          </section>

          <section>
            <h3>Bitmask Granularity: 15-min vs Per-Minute</h3>
            <p>15-minute slots: 32 bits/day/user, 1.46 TB for 1B users full year. Per-minute: 15× more storage. Recommendation: 15-minute slots (Google Calendar's approach). Standard meeting durations align perfectly.</p>
          </section>

          <section>
            <h3>Exclusion Constraint vs Application-Level Locking</h3>
            <p>Exclusion constraint: DB enforces invariant: impossible to bypass. Application-level: more flexible, but bug risk. Recommendation: Use exclusion constraint as safety net + application check. Belt AND suspenders approach.</p>
          </section>
        </div>
      ),
    },
  ],
};
