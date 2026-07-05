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



const kafkaEventDesign = `Topic: calendar-changes
  Partitions: 64 (partition by calendar_id)
  Events: event_created, event_updated, event_deleted, rsvp_changed, recurrence_exception
  Retention: 7 days
  Producers: Event Service after PostgreSQL commit (EXCLUDE constraint validated)
  Consumers: Free/Busy cache invalidator, Notification Service, CalDAV sync push

Topic: reminder-dispatch
  Partitions: 32 (partition by user_id)
  Events: reminder_due (15m / 1h / 1d before start)
  Consumers: Notification workers (push, email, SMS)

Topic: free-busy-invalidation
  Fan-out when attendee accepts/declines on shared calendar
  Consumers: per-shard bitmask cache rebuild (Redis)

Event CRUD path: validate TZ/DST → PG transaction → publish calendar-changes → 201
  Free/busy queries read Redis bitmask; invalidation triggered by calendar-changes consumer`;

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
  "sheetGuidance": {
    "arch25": "Expand recurring events on read. Free/busy via interval merge. Shard by user_id.",
    "arch50": "1B users, 100K calendar views/sec, 50K free/busy queries/sec. 50B stored events.",
    "arch75": "Cross-calendar scheduling, timezone handling, sharing permissions, notification fan-out."
  },
  "preamble": {
    "prompt": "Design Google Calendar for 1B users: 100K calendar views/sec, 50K free/busy queries/sec, 10K event creates/sec, and 50B stored events (500 rules/user average with RRULE expansion). Cross-user scheduling, room booking, and reminder fan-out are in scope.",
    "clarifyingQuestions": [
      { "question": "Expand recurring events on write or on read?", "why": "500 events/user × weekly standup for 2 years = 104 instances; expand-on-read keeps 1 row per series instead of 50B materialized rows." },
      { "question": "Free/busy query — exact intervals or daily bitmask?", "why": "50K free/busy queries/sec × 5 attendees = 250K calendar reads without caching; daily bitmask (32 bits × 15-min slots) gives O(1) AND across attendees." },
      { "question": "Sharing model — per-calendar ACL or per-event?", "why": "Per-calendar ACL is simpler for 'share my work calendar'; per-event needed for 'hide details' (busy-only) sharing." },
      { "question": "How are reminders delivered at scale?", "why": "1B users × 2 reminders/event × peak morning window = millions of push notifications in minutes — needs scheduled job fan-out, not inline on create." },
      { "question": "Timezone handling — store UTC or local time?", "why": "Recurring '9 AM every Monday' in America/New_York shifts UTC offset at DST; must store IANA timezone + expand with latest tzdata." }
    ],
    "inScope": [
      "Event CRUD with RRULE recurrence and exception handling (EXDATE, edit-this/following)",
      "Free/busy merge across N attendees with privacy (busy-only vs full detail)",
      "Room/resource booking with exclusion constraints (no double-booking)",
      "Reminder scheduling and multi-channel notification fan-out",
      "CalDAV sync, timezone/DST correctness, sharding by calendar_id",
      "Capacity estimation with shown math"
    ],
    "outOfScope": [
      "Video conferencing integration (Meet/Zoom)",
      "Travel/flight booking and expense management",
      "Full email client — only calendar-triggered notifications"
    ],
    "assumptions": [
      "1B registered users; ~10% DAU viewing calendar during business hours",
      "99.99% availability for read path; event creates may briefly queue under spike",
      "Managed PostgreSQL (sharded), Redis (free/busy bitmask), Kafka (change events + reminders)"
    ]
  },
  "probes": [
    { "question": "How do you handle recurring event expansion at scale?", "answer": "Invariant: calendar view shows correct instances for any date range. Store recurrence rule (RRULE) with master event, not expanded instances. On view request: expand instances for requested range only (e.g., month view = ~30 instances). 50B stored events but only 500 rules/user average. Cache expanded instances for current month in Redis. Exception dates stored as overrides. Alternative (expand on write) creates 50K rows per weekly meeting.", "level": "senior" },
    { "question": "How does the free/busy algorithm work for N attendees?", "answer": "Invariant: scheduling assistant finds mutual availability. For each attendee: fetch events in range → extract busy intervals. Merge all busy intervals (sweep line algorithm, O(N × E log E)). Find gaps ≥ meeting duration. 50K free/busy queries/sec; 5 attendees × 500 events = 2,500 intervals to merge. Cache free/busy bitmap per user per day in Redis.", "level": "senior" },
    { "question": "How do reminder notifications fan out without overloading the notification service?", "answer": "Invariant: reminders arrive before event start, not all at once. On event create, enqueue reminder jobs to Kafka (15m/1h/1d offsets) keyed by fire_time. Workers pull due reminders in 1-min buckets; dedupe by (event_id, reminder_type). Peak: 10K creates/sec × 3 reminders = 30K jobs/sec spread across time windows. Backpressure: shed non-critical channels (email) before push. Alert on reminder lag > 5 min.", "level": "staff" },
    { "question": "What is the first thing that breaks as traffic grows 10×?", "answer": "Free/busy query fan-out — 50K queries/sec × 5 attendees = 250K user calendar reads/sec. Fix: precompute daily free/busy bitmap (24 bits per hour), cache in Redis with 5-min TTL, batch attendee lookups. Alert on free/busy p99 > 500ms.", "level": "senior" },
    { "question": "How do you roll out a schema or API change without downtime?", "answer": "Event schema versioning: add optional fields (nullable). API v1/v2 parallel during migration. Recurrence rule parser handles both old and new RRULE formats. Calendar view cache invalidated on schema change. Rollback: route traffic to v1 API.", "level": "staff" },
    { "question": "What would you monitor, and what page would you at 2am?", "answer": "Page when: calendar view p99 > 1s for 5 min, event create failure rate > 0.5%, or notification delivery lag > 5 min. First action: check shard health for hot users, verify recurrence expansion service. Golden signals: 100K views/sec latency, 10K creates/sec success rate, free/busy cache hit ratio.", "level": "staff" },
    { "question": "What would you do differently if you had 10× the budget? 1/10th?", "answer": "10×: precompute free/busy for all users daily, multi-region active-active, dedicated notification service with guaranteed delivery. 1/10th: expand recurring on write (limited to 1 year), no free/busy (manual scheduling), single-region PostgreSQL.", "level": "staff" }
  ],
  "evolution": [
    { "phase": "Phase 1 — Personal calendar", "description": "Single-user events in PostgreSQL. Basic month view. No sharing or recurrence.", "components": ["PostgreSQL events table", "Basic calendar API", "Month view query"], "trigger": "Users request sharing and recurring events" },
    { "phase": "Phase 2 — Shared calendar", "description": "Recurrence rules, sharing ACLs, free/busy queries. 1B users sharded by user_id.", "components": ["RRULE expansion engine", "Sharing permissions", "Free/busy merge service", "User sharding"], "trigger": "100K views/sec or free/busy queries exceed 500ms" },
    { "phase": "Phase 3 — Scheduling platform", "description": "Cross-calendar scheduling, timezone/DST handling, notification fan-out. 50B events.", "components": ["Scheduling assistant", "Timezone/DST engine", "Notification service", "Free/busy bitmap cache"], "trigger": "Enterprise customers need room booking and resource scheduling" }
  ],
  "operational": {
    "slos": [
      { "metric": "Calendar view latency p99", "target": "< 500ms", "rationale": "100K views/sec; month view with recurrence expansion" },
      { "metric": "Free/busy query latency p99", "target": "< 300ms", "rationale": "50K queries/sec; 5 attendees with interval merge" },
      { "metric": "Event create latency p99", "target": "< 200ms", "rationale": "10K creates/sec including notification trigger" },
      { "metric": "Notification delivery", "target": "< 1 minute before event", "rationale": "Reminder notifications must arrive before meeting starts" }
    ],
    "incidents": [
      { "scenario": "Recurrence expansion bug shows wrong dates", "detection": "User reports missing/extra events; DST transition errors spike", "mitigation": "Purge expansion cache; fix RRULE parser; backfill affected date ranges; notify affected users" },
      { "scenario": "Free/busy returns stale availability", "detection": "Double-booking reported; cache age > 5 min during high write period", "mitigation": "Reduce free/busy cache TTL to 60s; invalidate cache on event create/update/delete" },
      { "scenario": "Notification fan-out lag before meeting", "detection": "Reminder delivery > 5 min late; notification queue depth spike", "mitigation": "Scale notification workers; prioritize reminders < 15 min away; batch less urgent notifications" }
    ],
    "costDrivers": ["PostgreSQL storage (50B events sharded)", "Redis free/busy cache", "Notification delivery infrastructure", "Recurrence expansion compute"],
    "multiRegion": "User calendars sharded by user_id with home region. Cross-region free/busy queries routed to each attendee's region. Notifications delivered from nearest region."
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
        <>
          <p>Start by asking your interviewer whether external calendar sync (CalDAV/iCal) and room booking are in scope — they add exclusion constraints and cross-attendee free/busy queries. Clarify RRULE recurrence support and privacy model (busy-only vs full detail) before listing notification channels.</p>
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
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will stress-test room double-booking consistency and free/busy latency across multiple attendees — PostgreSQL exclusion constraints beat optimistic locking for rooms. They will also probe DST edge cases and whether reminder delivery can lag by a few minutes under spike load.</p>
          <ul>
          <li><strong>Consistency</strong>: No double-booking of rooms</li>
          <li><strong>Availability</strong>: 99.99%: calendar is always-on productivity tool</li>
          <li><strong>Low Latency</strong>: Calendar view load &lt; 200ms, free/busy query &lt; 500ms</li>
          <li><strong>Sync</strong>: Changes propagated to all devices within 5 seconds</li>
          <li><strong>Scalability</strong>: 1B+ users, 10B+ events</li>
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
          <p>Recurring events explode storage if you materialize every instance — store RRULE and expand on read within a bounded window. Notification fan-out (reminders for 10B events) drives async worker sizing.</p>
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
          <p>In the interview, separate event CRUD from free/busy merge and reminder delivery — three different read/write patterns with different latency budgets. Event writes go through PostgreSQL with timezone-aware RRULE storage; reads expand recurrence on demand within a bounded window.</p>
          <p>The free/busy service merges busy intervals across N attendees — sweep-line or daily bitmasks in Redis avoid N+1 calendar fetches at 50K queries/sec. Room booking uses PostgreSQL exclusion constraints so overlapping reservations are impossible at the database level.</p>
          <p>Reminder delivery is fully async: on event create, enqueue jobs to Kafka with fire-time offsets; workers fan out push, email, and SMS without blocking the create response path.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Ask whether recurring events expand on read or write — storing RRULE and expanding at query time keeps 50B materialized rows out of your database.</p>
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
          <p>I walk through recurrence storage first (RRULE vs materialized instances), then the free/busy merge algorithm, then room booking with exclusion constraints. DST edge cases are a common staff-level follow-up — have a one-liner ready.</p>
          <section>
            <p>Recurrence storage is the first deep dive — one RRULE row beats materializing 730 instances of a daily standup, but exception handling adds complexity the interviewer will probe.</p>
            <h3>Recurring Events: Storage vs Expansion</h3>
            <CodeBlock language="text" code={rruleExpansion} />
          </section>

          <section>
            <p>Free/busy is the scheduling assistant algorithm — merge busy intervals across attendees and invert to find mutual gaps; precomputed daily bitmasks make this O(1) at scale.</p>
            <h3>Free/Busy Query (Key Algorithm)</h3>
            <CodeBlock language="text" code={freeBusyAlgorithm} />
          </section>

          <section>
            <p>Room booking reuses the hotel-booking invariant — exclusion constraints at the database level prevent overlapping reservations even under concurrent transactions.</p>
            <h3>Room Booking: PostgreSQL Exclusion Constraint</h3>
            <CodeBlock language="sql" code={roomBooking} />
          </section>

          <section>
            <p>DST is the staff-level trap — &quot;9 AM every Monday&quot; in New York shifts UTC offset twice a year, so store IANA timezone and expand with latest tzdata, never baked-in offsets.</p>
            <h3>Time Zone + DST Deep Dive</h3>
            <CodeBlock language="text" code={timezoneDst} />
          </section>

          <section>
            <p>CalDAV sync is how Apple and Google clients stay in sync — delta sync via sync-tokens avoids re-downloading the entire calendar on every poll.</p>
            <h3>CalDAV Sync Protocol</h3>
            <p>Client A edits ? server stores change ? version incremented. Client B sends GET with sync-token ? server returns changes since that token. Efficient delta sync: only sends diffs. Conflict resolution: Last-write-wins with server timestamp.</p>
          </section>
          <section>
            <p>Kafka propagates calendar changes to free/busy cache invalidation, notifications, and external sync push — all off the synchronous create path.</p>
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
          <p>Present REST for app clients and a dedicated free/busy endpoint — never fold availability into event list, or you will N+1 query every attendee&apos;s calendar on every page load. CalDAV endpoints are separate from the JSON API.</p>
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
              
              <li>
              <strong>25-minute cut</strong>
              <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
              <ul className="minute-cut-list">
                <li>Expand recurring events on read (8 min)</li>
                <li>Free/busy via interval merge (9 min)</li>
                <li>Shard by user_id (8 min)</li>
              </ul>
            </li>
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
