import Link from "@/components/link";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, FlowList, Formula } from "@/content/components";

const capacityRows = [
  { metric: "Users", calculation: "Given", value: "1B" },
  { metric: "Events per user (next 12 months)", calculation: "Given", value: "500 (including recurring expansions)" },
  { metric: "Total events", calculation: "Given", value: "500B (with recurring expansions)" },
  { metric: "Stored events (without expansion)", calculation: "Given", value: "50B" },
  { metric: "Calendar views / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "100K" },
  { metric: "Event creates / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10K" },
  { metric: "Free/busy queries / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
];

const rruleExample = `RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261231`;

const roomBooking = `-- Atomic room reservation (prevent double-booking)
BEGIN;
SELECT event_id FROM events
WHERE room_id = 'conf-room-A'
  AND date = '2026-03-14'
  AND (start_time < '11:00' AND end_time > '10:00')
FOR UPDATE;
-- If no rows returned, room is free
-- (FOR UPDATE cannot be used with COUNT/aggregates in PostgreSQL)
INSERT INTO events (room_id, start_time, end_time) VALUES ('conf-room-A', '2026-03-14 10:00:00+00', '2026-03-14 11:00:00+00');
COMMIT;

-- Alternative: Exclusion constraint (database-level guarantee)
-- EXCLUDE USING gist (room_id WITH =, tsrange(start_time, end_time) WITH &&)
-- Prevents overlapping time ranges for same room automatically`;

const pgSchema = `CREATE TABLE events (
    event_id       UUID PRIMARY KEY,
    calendar_id    UUID NOT NULL,
    creator_id     UUID NOT NULL,
    title          TEXT,
    description    TEXT,
    location       TEXT,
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

const calendarApi = `POST   /api/events              -> Create event
GET    /api/events?start=...&end=...&calendar_id=...  -> List events in range
PUT    /api/events/{id}          -> Update event (this/all/following)
DELETE /api/events/{id}          -> Delete event (this/all/following)
POST   /api/events/{id}/rsvp     -> Accept/decline/tentative
GET    /api/freebusy             -> Query free/busy for list of users
POST   /api/rooms/search         -> Find available rooms for time slot
GET    /api/calendars            -> List user's calendars
POST   /api/calendars/{id}/share -> Share calendar with user/group`;

const kafkaEventDesign = `topics:
  calendar-changes:
    partitions: 64
    partition_key: calendar_id
    events: [event_created, event_updated, event_deleted, rsvp_changed, recurrence_exception]
    retention: 7 days
    producers: Event Service after PostgreSQL commit (EXCLUDE constraint validated)
    consumers: [Free/Busy cache invalidator, Notification Service, CalDAV sync push]
  reminder-dispatch:
    partitions: 32
    partition_key: user_id
    events: reminder_due (15m / 1h / 1d before start)
    consumers: Notification workers (push, email, SMS)
  free-busy-invalidation:
    fanout: when attendee accepts/declines on shared calendar
    consumers: per-shard bitmask cache rebuild (Redis)
event_crud_path: validate TZ/DST -> PG transaction -> publish calendar-changes -> 201
free_busy_queries: Read Redis bitmask; invalidation triggered by calendar-changes consumer`;

export const content: ProblemContent = {
  slug: "100-shared-calendar-system",
  quickCard: {
    kind: "hld",
    archetype: "An interval-heavy scheduler where a recurring series is one RRULE row expanded at read time and free/busy across attendees is a bitwise AND.",
    decisions: [
      { choice: "Store one RRULE row and expand at read time", why: "A daily standup for 2 years is 730 rows if materialized. One row plus overrides and `EXDATE` stays small, with 30 days cached in Redis." },
      { choice: "Daily free/busy bitmask per user in Redis", why: "One bit per 15-minute slot in `freebusy:{user_id}:{date}` means attendees AND together with no cross-shard database queries." },
      { choice: "PostgreSQL exclusion constraint for rooms", why: "`EXCLUDE USING gist` on `room_id` and `tsrange` rejects overlapping bookings in the engine, even under concurrent transactions." },
      { choice: "Store RRULE plus IANA timezone, never UTC offsets", why: "9 AM in New York is 13:00 UTC in summer and 14:00 in winter, so expand with current tzdata at render time." },
    ],
    numbers: [
      { label: "stored events without expansion", value: "50B" },
      { label: "calendar views per second", value: "100K" },
      { label: "free/busy queries per second", value: "50K" },
      { label: "event creates per second", value: "10K" },
    ],
    failures: [
      { what: "Recurrence expansion bug shows wrong dates around DST", fix: "Purge the expansion cache, fix the RRULE parser, backfill the affected date ranges and notify the affected users." },
      { what: "Free/busy returns stale availability and people double-book", fix: "Invalidate the cache on every event create, update or delete, and cut the cache TTL to 60s during heavy write periods." },
      { what: "Reminder fan-out lags before a morning meeting", fix: "Scale notification workers, prioritize reminders under 15 minutes away and shed email before push. Dedupe by `event_id` and reminder type." },
    ],
    followUps: [
      "Two people book the same room at the same instant. What stops both, and how does the loser find out?",
      "A phone edits the title offline while a laptop moves the time. How do you merge on reconnect?",
      "A user picks edit this and following on a weekly series. What exactly changes in storage?",
    ],
  },
  category: "realtime-systems",
  difficulty: "medium",
  companies: ["Google", "Microsoft", "Apple"],
  relatedConcepts: [
    "11-distributed-transactions-2pc-vs-saga",
    "07-cap-theorem-and-consistency-models",
    "31-system-design-interview-patterns",
    "06-sql-vs-nosql",
  ],
  seniorDepth: {
    slug: "100-shared-calendar-system",
    targetLevel: "staff",
    sheetGuidance: {
      arch25: "Expand recurring events on read. Free/busy via interval merge. Shard by user_id.",
      arch50: "1B users, 100K calendar views/sec, 50K free/busy queries/sec. 50B stored events.",
      arch75: "Cross-calendar scheduling, timezone handling, sharing permissions, notification fan-out.",
    },
    preamble: {
      prompt:
        "Design Google Calendar for 1B users: 100K calendar views/sec, 50K free/busy queries/sec, 10K event creates/sec, and 50B stored events (500 rules/user average with RRULE expansion). Cross-user scheduling, room booking, and reminder fan-out are in scope.",
      clarifyingQuestions: [
        {
          question: "Expand recurring events on write or on read?",
          why: "A workload of 500 events per user with a weekly standup over two years generates 104 instances, meaning expand-on-read keeps a single row per series rather than 50B materialized rows.",
        },
        {
          question: "Free/busy query: exact intervals or daily bitmask?",
          why: "Handling 50K free/busy queries per second across five attendees requires 250K calendar reads without caching, whereas a daily bitmask (32 bits for 15-minute slots) delivers O(1) bitwise AND queries across attendees.",
        },
        {
          question: "Sharing model: per-calendar ACL or per-event?",
          why: "A per-calendar ACL is straightforward for shared team calendars, whereas per-event controls are necessary for busy-only private sharing.",
        },
        {
          question: "How are reminders delivered at scale?",
          why: "One billion users with two reminders per event in a peak morning window produce millions of push notifications per minute, requiring scheduled job fan-out rather than inline dispatch on create.",
        },
        {
          question: "Timezone handling: store UTC or local time?",
          why: "Recurring events like 9 AM every Monday in America/New_York shift their UTC offset during Daylight Saving Time, requiring the database to store the IANA timezone and expand instances using up-to-date tzdata.",
        },
      ],
      inScope: [
        "Event CRUD with RRULE recurrence and exception handling (EXDATE, edit-this, and edit-following)",
        "Free/busy merge across N attendees with privacy filters (busy-only vs full detail)",
        "Room and resource booking with exclusion constraints to prevent double-booking",
        "Reminder scheduling and multi-channel notification fan-out",
        "CalDAV sync, timezone and DST correctness, and sharding by calendar_id",
        "Capacity estimation with explicit sizing calculations",
      ],
      outOfScope: [
        "Video conferencing integration (Meet or Zoom)",
        "Travel and flight booking with expense management",
        "Full email client (only calendar-triggered notifications)",
      ],
      assumptions: [
        "1B registered users with approximately 10% DAU viewing calendars during business hours",
        "99.99% availability for the read path, while event creation may queue briefly under peak spikes",
        "Managed PostgreSQL sharded by calendar_id, Redis for free/busy bitmasks, and Kafka for change events and reminders",
      ],
    },
    probes: [
      {
        question: "How do you handle recurring event expansion at scale?",
        answer:
          "The calendar view must render correct instances for any date range without materializing future dates indefinitely. We store recurrence rules (RRULE) on master event rows rather than individual instances. When a client requests a view range, the service expands instances for that requested window only (typically ~30 instances for a monthly view). For 50B stored events, this averages only 500 rule definitions per user. The system caches expanded instances for the active month in Redis, while exception dates are persisted as distinct override records.",
        level: "senior",
      },
      {
        question: "How does the free/busy algorithm work for N attendees?",
        answer:
          "The scheduling assistant must calculate mutual availability across participants. For each attendee, the service fetches events within the specified query range and extracts busy intervals. It merges all busy intervals using a sweep-line algorithm in O(N x E log E) time and identifies open gaps that satisfy the requested meeting duration. At 50K free/busy queries per second, five attendees with 500 events would require merging 2,500 intervals without caching, so the service precomputes and caches daily 32-bit availability bitmasks per user in Redis.",
        level: "senior",
      },
      {
        question: "How do reminder notifications fan out without overloading the notification service?",
        answer:
          "Reminders must arrive before an event starts without overwhelming downstream channels during morning spikes. When an event is created, the system enqueues reminder tasks to Kafka with fire-time offsets (such as 15 minutes, 1 hour, or 1 day prior). Dedicated notification workers pull due reminders in 1-minute time buckets and deduplicate by event_id and reminder_type. Under high load, backpressure sheds non-critical channels like email while prioritizing push notifications.",
        level: "staff",
      },
      {
        question: "What is the first thing that breaks as traffic grows 10x?",
        answer:
          "Free/busy query fan-out creates an immediate bottleneck: 50K queries per second across five attendees requires 250K user calendar reads per second. The mitigation precomputes daily free/busy bitmaps (24 to 32 bits per day) cached in Redis with a 5-minute TTL, while batching attendee lookups across shards.",
        level: "senior",
      },
      {
        question: "How do you roll out a schema or API change without downtime?",
        answer:
          "Event schema versioning adds optional nullable fields, running API v1 and v2 in parallel during migrations. The recurrence rule parser maintains backward compatibility with legacy and updated RRULE formats, while calendar view caches are invalidated incrementally.",
        level: "staff",
      },
      {
        question: "What would you monitor, and what page would you at 2am?",
        answer:
          "On-call engineers page when calendar view p99 latency exceeds 1 second for 5 consecutive minutes, event creation failure rates exceed 0.5%, or notification delivery lag exceeds 5 minutes. Initial triage checks shard database health and recurrence expansion worker saturation.",
        level: "staff",
      },
      {
        question: "What would you do differently if you had 10x the budget? 1/10th?",
        answer:
          "With 10x budget, the system would precompute free/busy bitmasks for all users globally in multi-region active-active clusters with dedicated high-priority push gateways. With 1/10th budget, the architecture would expand recurring events on write up to a strict one-year horizon, eliminate automated free/busy aggregation, and operate on single-region PostgreSQL.",
        level: "staff",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Personal calendar",
        description: "Single-user events in PostgreSQL with a basic month view and no sharing or recurrence.",
        components: ["PostgreSQL events table", "Basic calendar API", "Month view query"],
        trigger: "Users request sharing and recurring events",
      },
      {
        phase: "Phase 2: Shared calendar",
        description: "Recurrence rules, sharing ACLs, and free/busy queries across 1B users sharded by user_id.",
        components: ["RRULE expansion engine", "Sharing permissions", "Free/busy merge service", "User sharding"],
        trigger: "100K views/sec or free/busy queries exceed 500ms",
      },
      {
        phase: "Phase 3: Scheduling platform",
        description: "Cross-calendar scheduling, timezone and DST handling, and notification fan-out across 50B events.",
        components: ["Scheduling assistant", "Timezone/DST engine", "Notification service", "Free/busy bitmap cache"],
        trigger: "Enterprise customers need room booking and resource scheduling",
      },
    ],
    operational: {
      slos: [
        { metric: "Calendar view latency p99", target: "< 500ms", rationale: "100K views/sec with month view and recurrence expansion" },
        { metric: "Free/busy query latency p99", target: "< 300ms", rationale: "50K queries/sec; 5 attendees with interval merge" },
        { metric: "Event create latency p99", target: "< 200ms", rationale: "10K creates/sec including notification trigger" },
        { metric: "Notification delivery", target: "< 1 minute before event", rationale: "Reminder notifications must arrive before meeting starts" },
      ],
      incidents: [
        { scenario: "Recurrence expansion bug shows wrong dates", detection: "User reports of missing or extra events, plus a spike in DST transition errors", mitigation: "Purge the expansion cache, fix the RRULE parser, backfill affected date ranges, and notify affected users" },
        { scenario: "Free/busy returns stale availability", detection: "Double-booking reports, or cache age over 5 min during a high write period", mitigation: "Reduce the free/busy cache TTL to 60s and invalidate the cache on event create, update, or delete" },
        { scenario: "Notification fan-out lag before meeting", detection: "Reminder delivery over 5 min late, or a spike in notification queue depth", mitigation: "Scale notification workers, prioritize reminders less than 15 min away, and batch less urgent notifications" },
      ],
      costDrivers: ["PostgreSQL storage (50B events sharded)", "Redis free/busy cache", "Notification delivery infrastructure", "Recurrence expansion compute"],
      multiRegion: "User calendars are sharded by user_id with home regions. Cross-region free/busy queries route to each attendee's home region, and notifications dispatch from the nearest regional gateway.",
    },
  },
  title: "Design a Shared Calendar System (like Google Calendar)",
  order: 100,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by clarifying whether external calendar synchronization (via CalDAV and iCal) and conference room bookings are in scope, because they require exclusion constraints and cross-attendee free/busy queries. Verify RRULE recurrence support and the sharing privacy model (busy-only vs full detail) before detailing notification channels.</p>
          <ul>
            <li><strong>Create, update, delete events</strong>: Title, time, location, description, and recurrence rules.</li>
            <li><strong>Recurring events</strong>: Daily, weekly, monthly, yearly, and custom schedules matching RFC 5545 RRULE.</li>
            <li><strong>Invite attendees</strong>: Send meeting invitations and track RSVP status.</li>
            <li><strong>Free/busy lookup</strong>: Check availability across multiple people and calendars.</li>
            <li><strong>Calendar sharing</strong>: Grant view-only, busy-only, or full edit access across organizations.</li>
            <li><strong>Reminders and notifications</strong>: Push notifications and emails dispatched before events begin.</li>
            <li><strong>Time zone handling</strong>: Store events in UTC while rendering in the viewing user&apos;s local timezone.</li>
            <li><strong>Room and resource booking</strong>: Find and reserve conference rooms with guaranteed no-double-booking.</li>
            <li><strong>Calendar synchronization</strong>: Provide CalDAV and iCal standards for external clients.</li>
            <li><strong>Multiple calendars per user</strong>: Support separate personal, work, holiday, and secondary calendars.</li>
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
          <p>Stress-test conference room booking consistency and free/busy query latency across multiple attendees. PostgreSQL exclusion constraints avoid race conditions and outperform application-level optimistic locking for shared physical resources. Address DST edge cases and ensure reminder fan-out maintains strict time delivery under morning usage spikes.</p>
          <ul>
            <li><strong>Consistency</strong>: Zero double-booking of rooms or conflicting exclusive physical resources.</li>
            <li><strong>Availability</strong>: 99.99% uptime for the primary read and calendar viewing path.</li>
            <li><strong>Low Latency</strong>: Calendar view loads under 200ms, and multi-attendee free/busy queries complete under 500ms.</li>
            <li><strong>Sync Latency</strong>: Changes propagate to all connected client devices within 5 seconds.</li>
            <li><strong>Scalability</strong>: Support 1B+ registered users and 50B+ stored event definitions.</li>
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
          <p>Recurring events cause severe storage explosion if every occurrence is materialized ahead of time. Storing RRULE rules and expanding them on read within bounded windows keeps storage manageable, while notification fan-out for 10B events dictates asynchronous queue sizing.</p>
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
          <p>Separate event CRUD from free/busy aggregation and reminder delivery, as each exhibits distinct read and write patterns with different latency budgets. Event writes route through PostgreSQL with timezone-aware RRULE storage, while reads expand recurrence rules on demand for requested date windows.</p>
          <p>The free/busy service merges busy intervals across N attendees using sweep-line algorithms or daily bitmasks in Redis, avoiding N+1 calendar database fetches at 50K queries per second. Conference room reservations leverage PostgreSQL exclusion constraints so overlapping bookings are rejected at the database engine level.</p>
          <p>Reminder delivery executes asynchronously: on event creation, reminder tasks are enqueued to Kafka with fire-time offsets, allowing background workers to fan out push notifications and emails without slowing the synchronous create response path.</p>
          <AsciiDiagram diagram={architectureAscii} />
          <div className="p-4 rounded-xl border border-line bg-panel border-l-4 border-l-amber-400 mt-2">
            <p className="text-xs font-bold">In the room</p>
            <p className="text-sm mt-1">Clarify whether recurring events expand on read or write: storing RRULE rules and expanding at query time keeps 50B materialized instances out of your persistent database.</p>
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
          <p>We analyze recurrence storage and expansion first, followed by the free/busy merge algorithm, room booking concurrency, and timezone handling under daylight saving time shifts.</p>
          <section>
            <h3>Recurring Events: Storage vs Expansion</h3>
            <p>Recurrence storage is a primary architectural decision: storing a single RRULE row avoids materializing 730 instances of a daily standup, but exception handling adds complexity during query expansion.</p>
            <p><strong>Wrong approach:</strong> Store every occurrence of &quot;daily standup for 2 years&quot; = 730 rows. <strong>Right approach:</strong> Store ONE row with recurrence rule (RRULE).</p>
            <CodeBlock language="yaml" code={rruleExample} />
            <p>This expands at query time to show individual occurrences.</p>
            <ContentTable
              headers={["Exception", "Storage operation"]}
              rows={[
                { Exception: '"Edit this occurrence"', "Storage operation": "Store exception (overrides that single instance)" },
                { Exception: '"Edit this and following"', "Storage operation": "Split into two recurrence rules" },
                { Exception: '"Delete this occurrence"', "Storage operation": "Store exclusion date (EXDATE)" },
              ]}
            />
            <ul>
              <li><strong>Storage</strong>: 1 event row + exceptions</li>
              <li><strong>Query</strong>: expand RRULE in <code>[view_start, view_end]</code> range at read time</li>
              <li><strong>Cache</strong>: pre-expand next 30 days in Redis for fast calendar view</li>
            </ul>
          </section>

          <section>
            <h3>Free/Busy Query (Key Algorithm)</h3>
            <p>The free/busy scheduling algorithm merges busy intervals across attendees and inverts them to find mutual gaps, while precomputed daily bitmasks make this an O(1) bitwise operation at scale.</p>
            <p>Input: &quot;Find when Alice, Bob, and Carol are all free next Tuesday 9am-5pm&quot;</p>
            <FlowList items={[
              { title: "Fetch", children: "Fetch all events for each person on Tuesday (from cache or DB)." },
              {
                title: "Build busy intervals per person",
                children: "Alice: [9:00-10:00, 11:00-12:00, 14:00-15:00]; Bob: [9:30-10:30, 13:00-14:00]; Carol: [10:00-11:30].",
              },
              { title: "Merge", children: "Merge all busy intervals -> union: [9:00-12:00, 13:00-15:00]." },
              { title: "Invert", children: "Free slots: [12:00-13:00, 15:00-17:00]." },
              { title: "Filter", children: "Filter by desired meeting duration." },
            ]} />
            <p><strong>Optimization:</strong> Pre-compute a daily free/busy bitmask (one bit per 15-min slot), then AND all bitmasks to get free slots in an O(1) bitwise operation.</p>
            <Formula>{String.raw`8\ \text{hours} \times 4\ \text{slots/hour} = 32\ \text{bits per day per person}`}</Formula>
          </section>

          <section>
            <h3>Room Booking: PostgreSQL Exclusion Constraint</h3>
            <p>Room booking enforces a strict invariant where exclusion constraints at the database level prevent overlapping reservations, even under concurrent transactions.</p>
            <CodeBlock language="sql" code={roomBooking} />
          </section>

          <section>
            <h3>Time Zone + DST Deep Dive</h3>
            <p>Daylight saving time shifts UTC offsets twice a year for recurring events, requiring the system to store IANA timezones and expand them dynamically with the latest tzdata rather than storing static UTC offsets.</p>
            <p>Problem: &quot;9 AM every Monday&quot; in New York:</p>
            <ul>
              <li>Summer (EDT, UTC-4): 9 AM local = 13:00 UTC</li>
              <li>Winter (EST, UTC-5): 9 AM local = 14:00 UTC</li>
            </ul>
            <p><strong>Storage:</strong> Store RRULE + original timezone (<code>America/New_York</code>). <strong>Expansion:</strong> At query time, expand RRULE using the IANA tz database.</p>
            <p><strong>NEVER store computed UTC offsets in the RRULE itself.</strong> Offsets change when DST rules change (governments update DST dates). Must re-expand using latest IANA tzdata at render time.</p>
          </section>

          <section>
            <h3>CalDAV Sync Protocol</h3>
            <p>CalDAV synchronization allows external clients to stay in sync via delta synchronization tokens, avoiding the overhead of re-downloading entire calendars on every poll.</p>
            <p>When Client A edits an event, the server persists the update and increments the calendar version. Client B sends a GET request with its current sync-token, prompting the server to return only the changes committed since that token. This efficient delta synchronization transfers minimal diffs, resolving conflicts using last-write-wins based on server timestamps.</p>
          </section>

          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Kafka propagates calendar changes asynchronously to invalidate free/busy caches, trigger notifications, and push external sync updates off the critical event creation path.</p>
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
          <p>Present a clean REST interface for application clients along with a dedicated free/busy endpoint. Avoid folding availability into the general event list to prevent N+1 database queries on every page view.</p>
          <section>
            <h3>Calendar Endpoints</h3>
            <CodeBlock language="http" code={calendarApi} />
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
            <h3>PostgreSQL Schema</h3>
            <CodeBlock language="sql" code={pgSchema} />
          </section>
          <section>
            <h3>Redis Key Structure (Free/Busy & RRULE Expansion Caches)</h3>
            <ContentTable
              headers={["Key", "Value"]}
              rows={[
                { Key: "freebusy:{user_id}:{date}", Value: "32-bit bitmask" },
                { Key: "calendar:{user_id}:{month}", Value: "Expanded events for month" },
              ]}
            />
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
            <p>PostgreSQL exclusion constraints provide an ironclad, database-level guarantee. Even when two concurrent transactions attempt to book overlapping room slots simultaneously, the GiST index constraint immediately blocks the conflicting write.</p>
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
            <h3>System Comparisons & Cross-links</h3>
            <ul>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/23-ticketing-system" className="content-internal-link">Ticket Booking System</Link></strong>: Whereas ticket booking manages inventory of discrete seats or tickets, a shared calendar manages dynamic, continuous time intervals where recurring event series are first-class entities.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/05-notification-system" className="content-internal-link">Notification System</Link></strong>: The calendar functions as the authoritative upstream event source that schedules time-offset notification dispatches, delegating multi-channel fan-out and retry logic to the notification platform.
              </li>
              <li>
                <strong><Link prefetch={false} href="/system-design/problems/28-distributed-job-scheduler" className="content-internal-link">Distributed Job Scheduler</Link></strong>: While both systems parse recurring rules (RRULE vs cron expressions), a calendar system serves interactive, user-facing scheduling with real-time free/busy evaluations and timezone-aware DST shifts.
              </li>
            </ul>
          </section>

          <section>
            <h3>Key Architectural Nuances</h3>
            <ul>
              <li><strong>RRULE Complexity</strong>: Full RFC 5545 specification support involves complex edge cases with custom recurrence intervals, month-end rollovers, and multi-day exclusions (EXDATE).</li>
              <li><strong>Time Zone Shifting</strong>: A recurring meeting set for 9 AM in New York maps to different UTC hours across the year due to Daylight Saving Time, making IANA timezone expansion mandatory.</li>
              <li><strong>Cross-Organization Privacy</strong>: Federated free/busy lookups across corporate tenants must expose availability blocks while withholding private titles, attendee rosters, and descriptions.</li>
              <li><strong>Physical Resource Invariants</strong>: High-contention conference rooms rely on database exclusion constraints to maintain strict single-occupancy guarantees.</li>
            </ul>
          </section>

          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute interview progression</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Focus on the core algorithmic trade-offs before diving into edge-case details.</p>
                <ul className="minute-cut-list">
                  <li>Expand recurring events on read vs write with RRULE caching (8 min)</li>
                  <li>Free/busy aggregation via interval sweep-line and Redis bitmasks (9 min)</li>
                  <li>Sharding topology by calendar_id with room booking isolation (8 min)</li>
                </ul>
              </li>
              <li>Frame scheduling conflicts as interval overlap detection using database exclusion constraints or application-level locking.</li>
              <li>Explain free/busy aggregation across multiple calendars while preserving privacy through busy-only views.</li>
              <li>Address timezone handling: store timestamps in UTC, store original IANA timezones, and expand on display to handle DST transitions cleanly.</li>
              <li>Discuss recurring event expansion as lazy read-time generation backed by 30-day pre-computed Redis caches.</li>
              <li>Walk through meeting invite flows with attendee RSVP state machines and asynchronous notification pipelines.</li>
              <li>Highlight the common pitfall of naive local datetime comparisons across timezones without proper UTC normalization.</li>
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
            <p>Shard by <code>calendar_id</code> (~ <code>user_id</code> for the primary calendar). The <code>events</code> table is sharded by <code>calendar_id</code>. Single-user operations use a single-shard query (direct lookup).</p>
            <Formula>{String.raw`1\text{B users} \div 256\ \text{shards} \approx 4\text{M users per shard}`}</Formula>
            <ContentTable
              headers={["Cross-shard challenge", "Solution"]}
              rows={[
                { "Cross-shard challenge": "Free/busy query for 10 attendees across 10 shards", Solution: "Pre-computed free/busy bitmasks in Redis; key freebusy:{user_id}:{date} -> 32-bit bitmask. No cross-shard DB queries needed." },
                { "Cross-shard challenge": "Shared calendar", Solution: "Kafka topic calendar-changes -> each shard's consumer. Eventual consistency: updates visible within 2-5 seconds." },
                { "Cross-shard challenge": "Room booking", Solution: "Separate rooms shard with exclusion constraints." },
              ]}
            />
          </section>

          <section>
            <h3>Offline Sync Conflict Resolution</h3>
            <p><strong>Strategy:</strong> Field-level merge with last-write-wins per field.</p>
            <ul>
              <li>Phone edit (offline, T=10:00): Changed title to &quot;Team Standup v2&quot;</li>
              <li>Laptop edit (online, T=10:05): Changed time to 10:30 AM</li>
            </ul>
            <p>Phone reconnects at T=10:15:</p>
            <ul>
              <li><strong>Title</strong>: phone=&quot;Team Standup v2&quot; (T=10:00), server is older, so accept the phone&apos;s title.</li>
              <li><strong>Time</strong>: phone=10:00 AM (unchanged), server=10:30 AM (T=10:05), so keep the server&apos;s time.</li>
            </ul>
            <ul>
              <li><strong>Same-field conflict</strong>: Last-write-wins by timestamp</li>
              <li><strong>Deletion conflict</strong>: Option A (delete wins) vs Option B (preserve with changes)</li>
              <li><strong>Recurring event conflict</strong>: Apply bulk changes first, then single exceptions</li>
            </ul>
          </section>

          <section>
            <h3>RRULE Expansion at Read-Time vs Materialized</h3>
            <ContentTable
              headers={["Option", "Storage", "Advantages", "Costs and mitigation"]}
              rows={[
                {
                  Option: "Expand at read time (recommended)",
                  Storage: "1 row with RRULE",
                  Advantages: 'Storage efficient: 1 row instead of 365+ rows per recurring event. "Edit all future" is a single row update.',
                  "Costs and mitigation": "CPU cost at read time (~1ms per event). Mitigation: Redis cache of expanded events for next 30 days.",
                },
                {
                  Option: "Materialized occurrences",
                  Storage: '365 rows for "daily standup for 1 year"',
                  Advantages: "Simple queries (no expansion logic).",
                  "Costs and mitigation": 'Storage explosion: 500B+ rows for all users. "Edit all future" requires updating 200+ rows atomically.',
                },
              ]}
            />
            <p><strong>Recommendation:</strong> Expand at read time + aggressive caching.</p>
          </section>

          <section>
            <h3>Bitmask Granularity: 15-min vs Per-Minute</h3>
            <p>Fifteen-minute slots consume only 32 bits per day per user (amounting to 1.46 TB across 1B users for an entire year). Per-minute granularity demands 15x greater memory. Standard meeting intervals naturally align with 15-minute boundaries, making 15-minute bitmasks the optimal choice for production calendar platforms.</p>
          </section>

          <section>
            <h3>Exclusion Constraint vs Application-Level Locking</h3>
            <p>PostgreSQL exclusion constraints enforce strict reservation invariants at the database engine level, eliminating race conditions from concurrent transactions. While application-level locks provide custom error messaging flexibility, they introduce vulnerability to bugs and lock lease timeouts. Production architectures adopt a defense-in-depth approach by combining application validation with database exclusion constraints as the ultimate safety net.</p>
          </section>
        </div>
      ),
    },
  ],
};
