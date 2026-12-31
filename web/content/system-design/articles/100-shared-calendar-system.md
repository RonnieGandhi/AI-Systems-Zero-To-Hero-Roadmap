Saving a meeting is easy. "Every Monday at 09:00", a daylight saving change, and "when are these ten people free?" are not. The last one is hard because their meetings were created by many different organizers and are stored all over the place.

> **The answer in 30 seconds.** Keep the meeting as the source of truth: local start time, time zone, repeat rule and one row per attendee. From it, build a per-user list of busy intervals in UTC, asynchronously. Read week views and free/busy from that list, and book rooms through a separate strict path.

## Functional requirements

1. Create, edit and cancel meetings, one-off or repeating.
2. Invite people, who accept or decline.
3. Show my calendar for a date range.
4. Show when other people are free or busy.
5. Book a meeting room that nobody else can take.

**Out of scope:** video calls, running an email system and the user interface.

**Ask before designing:** how many daily users and meetings, do meetings repeat and cross time zones, and may free/busy lag an edit by a few seconds?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | No confirmed meeting or response is lost | A replicated database as truth |
| Week view | p99 under 200 ms | One range read per user |
| Free/busy | p99 under 300 ms for 20 people over a week | Precomputed intervals |
| Freshness | Other calendars updated within 5 s, p99 | An asynchronous pipeline that keeps up |
| Time | Correct across time zones and daylight saving | Store local time and zone |
| Consistency | Strong for a meeting and a room, eventual for views of others | Transactions only where needed |

## Capacity estimates

Take 20 million daily users, 10 million new meetings a day with 5 attendees, and a peak of 5 times the average.

| Estimate | Working | So what |
|---|---|---|
| Creates | 10M ÷ 86,400 = 116 per second, about 580 at peak | Writes are modest |
| Calendar views | 20M × 10 a day = 2,300 per second, 11,600 at peak | Reads dominate |
| Free/busy | 40M requests a day = 460 per second, 2,300 at peak | Each one covers several people |
| Searching every event shard | (11,600 + 2,300) × 8 shard servers = 111,000 queries per second | A per-user index is required |
| Index size | 20M × 5 entries × 315 working days (3 months back, 12 ahead) = 32 billion rows × 200 B = about 6 TB | A small sharded store |

Say this aloud: **events are organised by meeting, but reads are organised by person and time**. That mismatch is the design.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Event | Local start, IANA zone, duration, repeat rule, versions | `event_id`, sharded by organizer |
| Exception | One occurrence that moved or was cancelled | `(event_id, original_start)` |
| Attendee | Response and which schedule version it answered | `(event_id, user_id)` |
| Calendar entry | Busy interval in UTC, derived | `(user_id, start_utc)`, sharded by user |
| Room booking | Room and time range | `room_id`, no overlaps |

```
Event shard (the truth), one transaction per change
  events     (event_id PK, organizer_id, start_local, time_zone, duration,
              rrule, version, schedule_version, idempotency_key)
              UNIQUE (organizer_id, idempotency_key)
  exceptions (event_id, original_start, new_start, cancelled)
  attendees  (event_id, user_id, response, answered_schedule_version,
              response_version)
  outbox     (event_id, version, published_at)

User shard (derived, rebuildable)
  calendar_entries (user_id, start_utc, end_utc, event_id, original_start,
                    title, show_as)           index (user_id, start_utc)
  user_event_state (user_id, event_id, event_version, response_version)

Room database (strict)
  room_bookings (booking_id, room_id, during, event_id, status, expires_at)
```

`version` changes on any edit. `schedule_version` changes only when the time moves. Calendar entries are never edited by hand. Delete them all and they can be rebuilt from events.

## API design

```
POST   /v1/events                      Idempotency-Key
       {title, start, timeZone, durationMinutes, rrule, attendees[], roomId?}
PATCH  /v1/events/{id}?scope=this|following|all&occurrence=    If-Match
DELETE /v1/events/{id}?scope=this|following|all&occurrence=    If-Match
PUT    /v1/events/{id}/attendees/me    {response, scheduleVersion}
GET    /v1/calendar?from=&to=
POST   /v1/freebusy                    {userIds[], from, to}
       -> {users: [{userId, status, busy[]}], asOf}
```

A stale `scheduleVersion` gets 409 (the meeting moved), and a failed `If-Match` gets 412 (someone else edited first). A timed-out create is retried with the same key and returns the same meeting.

## High-level design

### Build the calendar on write, or on read?

| | Work it out when someone reads | Keep per-user intervals |
|---|---|---|
| Writes | One event and its attendees | Plus a row per attendee per occurrence |
| Free/busy | Searches every shard and expands rules | One range read per person |
| Freshness | Always current | A few seconds behind |
| Choose it for | One company, one database | Sharded, at scale |

**My advice:** keep per-user intervals for 12 months ahead, rolled forward by a daily job, and expand rules on demand beyond that. For a small product, a single PostgreSQL that expands on read is better. Say that first, then say what breaks.

### Draw this

![Meetings and invitations: the event service writes events and an outbox row, a projector fills per-user calendar entries and a worker sends invites](/diagrams/hld/100-shared-calendar-system/architecture-1-meetings-invites.fe11136c.svg "/diagrams/hld/100-shared-calendar-system/board-1-meetings-invites.d8c5de02.svg")

![Free/busy: the free/busy service checks permission, reads each user's intervals by shard and merges them](/diagrams/hld/100-shared-calendar-system/architecture-2-free-busy.3be492a0.svg "/diagrams/hld/100-shared-calendar-system/board-2-free-busy.be031047.svg")

Grow it one requirement at a time:

1. **Create:** service and database, one transaction for event and attendees.
2. **Tell people:** the same transaction writes an outbox row.
3. **Read calendars:** a projector fills the per-user index.
4. **Free/busy:** check permission, group users by shard, merge.

### One meeting, end to end

1. Ana creates "Mondays 09:00 Los Angeles" with Bo and Chen. One transaction writes the event, attendees and outbox row, then returns 201.
2. A relay publishes "event e1 changed". It may publish twice.
3. The projector reads the current event, expands 12 months and writes about 52 entries into each person's shard.
4. A notification worker sends the invites.
5. Bo accepts, naming schedule version 1. That is another transaction and another outbox row.
6. Dee asks when Bo and Chen are free. The service reads their entries and returns busy times, never titles.

## Deep dives

### How do you store a repeating meeting?

![A weekly rule with one moved and one cancelled occurrence, expanded to UTC across a daylight saving change](/diagrams/hld/100-shared-calendar-system/recurrence-dst.1ba5b293.svg)

**The obvious approach** writes one row per date in UTC. It breaks twice. A series with no end is infinite. And a Monday 09:00 meeting in Los Angeles is 17:00 UTC before the March clock change and 16:00 after, so stored UTC drifts by an hour.

**Instead**, store the rule (`FREQ=WEEKLY;BYDAY=MO`), the local start, the zone name such as `America/Los_Angeles`, and the exceptions. Expand when needed:

```
for original in expand(rule, start_local, window):     # wall-clock times
    ex = exceptions[original]
    if ex.cancelled: continue
    local = ex.new_start or original
    yield original, to_utc(local, time_zone)
also add exceptions whose new_start moved INTO the window
```

Identify an occurrence by its **original** start, so moving it twice still finds it. The last line is the one people miss: a meeting moved from April into this week is not found by expanding this week.

**Editing "this and following"** ends the old rule just before that date and creates a new event from it, in one transaction. Later exceptions must move to the new event or be dropped on purpose, and a rule that says "10 times" must carry only the remaining count.

**What fails next:** a local time such as 02:30 on the spring-forward night does not exist, and 01:30 in autumn happens twice. Pick a policy, write it down and use one expander everywhere. A mobile client with a different library will disagree by an hour.

### How do the derived rows stay correct?

![Outbox and projector: the projector reads current state and replaces a user's rows only if its version is not older](/diagrams/hld/100-shared-calendar-system/projection.c4106c9d.svg)

**The obvious approach** saves the meeting, then publishes a message with the change. A crash between the two means attendees never hear of it. Publish first, and they can be invited to a meeting that failed to save.

**Instead**, the meeting and an [outbox](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox) row commit together. The message only says "this event changed". The projector reads the **current** event and replaces that user's rows for it, unless it has already applied a newer version. Duplicates and reordering then do no harm, because every run writes the latest truth.

Two details keep that honest:

- A removed attendee or cancelled meeting deletes the entries but **keeps** the version row, so an old message cannot bring the meeting back.
- Your own view lags too, so the client shows the event from the create response until the projector catches up.

**What fails next** is time itself. An endless series was expanded 12 months ahead on the day it was saved. A daily roller finds series whose entries stop short of that horizon and extends them, safely repeatable. A reconciliation job compares event versions with applied versions and repairs gaps from lost work.

> See [Derived Views](/system-design/playbooks/ordered-facts-and-derived-views).

### How do you answer "when is everyone free?"

![Busy intervals of three people merged, leaving the free gaps](/diagrams/hld/100-shared-calendar-system/free-busy-merge.79672259.svg)

**The obvious approach** loads each person's meetings from wherever their organizers live. Twenty people can touch every event shard, and each repeat rule is expanded inside the request.

**Instead**, check permission, group the people by shard and query each shard once:

```sql
SELECT user_id, start_utc, end_utc FROM calendar_entries
WHERE user_id = ANY(:ids)
  AND start_utc >= :from - INTERVAL '31 days'   -- cap on event length
  AND start_utc <  :to
  AND end_utc   >  :from
ORDER BY user_id, start_utc;
```

The first time condition matters. Without a lower bound on `start_utc`, the index walks the user's whole past looking for long events that still overlap. Cap event length, or split longer ones into pieces.

Twenty people with 25 entries a week is 500 intervals, so merging in memory is trivial: sort by start, extend the current block while the next one starts before it ends, and the gaps are the answer. Then cut the gaps to each person's working hours in their own zone.

**What fails next:** one shard times out. Mark those people `unknown`. Reporting them as free books over real meetings. Return times only, never titles, and check permission on every request, so revoking access takes effect at once.

### What if a meeting moves while someone accepts?

**The obvious approach** stores only "accepted". Bo accepts Monday 09:00 while Ana moves it to Friday, and the system now says Bo is coming on Friday.

**Resetting every response** when the time changes also fails. It races with replies in flight, and for a large meeting it rewrites thousands of rows.

**Instead**, each response records the `scheduleVersion` it saw:

```sql
UPDATE attendees
SET response = :response, answered_schedule_version = :seen,
    response_version = response_version + 1
WHERE event_id = :event AND user_id = :me;
-- when reading: answer counts only if
-- answered_schedule_version = events.schedule_version
```

A time change bumps the version, so old answers read as "not answered" without touching any attendee row. The server returns 409 if `:seen` is already old, but that is a courtesy. Even if the move commits a millisecond later, the read rule still gives the right result. A title change does not bump it.

Two organizers editing at once is the other race. `UPDATE ... WHERE version = :ifMatch` lets one win and sends the other a 412.

### How do you stop double-booking a room?

![Two requests both see a free room and both insert, then a database exclusion constraint that prevents it, then hold and confirm](/diagrams/hld/100-shared-calendar-system/room-booking.d40070c6.svg)

**The obvious approach** checks for an overlap, then inserts. Two requests both find nothing. `FOR UPDATE` does not help, because locking zero matching rows locks nothing.

**Instead**, let the database refuse overlaps with `EXCLUDE USING gist (room_id WITH =, during WITH &&)`, which needs the `btree_gist` extension for the room id. The meeting and the room live in different databases, so book in two steps:

```sql
DELETE FROM room_bookings
 WHERE room_id = :room AND status = 'held' AND expires_at < now();
INSERT INTO room_bookings (...) VALUES (..., 'held', now() + INTERVAL '60 s');
-- commit the meeting in the event database, room marked pending
UPDATE room_bookings SET status = 'confirmed', expires_at = NULL
 WHERE booking_id = :id AND status = 'held' AND expires_at > now();
```

The delete is there because a constraint cannot read the clock. A crash after the hold frees the room when it expires. A crash after the meeting commit is retried from the outbox. If the confirm changes no row, first read the booking, since an earlier try may already have confirmed it. If the hold is gone, try to book again, and if the room is taken, mark it declined and tell the organizer.

**What fails next** is a repeating meeting. It books one range per occurrence, and week 7 may already be taken. Insert date by date, keep the successes and show the organizer which dates have no room. The daily roller has the same duty when it extends the series. Cached free/busy may suggest a room, but only this insert gives it to you.

> See [Dealing with Contention](/system-design/playbooks/safe-commands-and-exclusive-state).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Relay stops | New meetings missing from others' calendars | Outbox rows wait, then drain when it returns |
| Projector falls behind | Stale free/busy | Alert on lag, return an honest `asOf` |
| A user shard is down | That person shows as `unknown` | Fail over, or rebuild entries from events |
| An event shard is down | Those meetings cannot be edited | Calendar views still work from entries |
| Room database down | Cannot book rooms | Save the meeting without a room and say so |
| Expander bug | Wrong times for repeats | Fix, then re-project the affected series |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Rule plus exceptions | Small, keeps the organizer's intent | Expansion code with sharp edges |
| Per-user index | Fast views and free/busy | Extra storage and seconds of lag |
| Shard events by organizer | A meeting and its answers change atomically | Attendee views need the index |
| Interval rows, not bitmaps | Exact times such as 09:05 | Merging at read time |
| Constraint for rooms | No double booking, for every writer | One authority per room |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Store everything in UTC" | Local time and zone for anything that repeats |
| "One row per occurrence" | A rule, exceptions and a bounded window of derived rows |
| "Query all events for each attendee" | A per-user index |
| "Save, then publish to Kafka" | Commit both with an outbox |
| "Check the room is free, then insert" | A constraint inside the insert |

**How deep to go:** with one to two years of experience, events, attendees, sensible time storage and the overlap rule are a solid answer. Senior candidates are expected to bring the per-user index, exceptions and the response race.

## 60-second recall

- **Truth:** local time, zone, rule, exceptions, attendees.
- **Derived:** per-user UTC intervals for 12 months.
- **Pipeline:** transaction, outbox, projector with version check.
- **Free/busy:** permission, read by shard, merge, times only.
- **Responses:** remember which schedule version was answered.
- **Rooms:** exclusion constraint, hold then confirm.
- **Line to remember:** two questions, two ways to organise the data.

:::depth Senior | Reminders | Scheduling the timer is easy, keeping it right is not.
Write reminders into buckets by due minute as part of projection, and have workers poll the current bucket. Only schedule the near future, say the next day or two, and let the roller add the rest. Otherwise one rule change has a year of timers to hunt down.

A meeting may move or be cancelled after the reminder was scheduled, so check the current version when it fires, and drop the reminder if it no longer matches. Deduplicate on occurrence, user and channel. Email can still go twice if a worker dies after the provider accepts it, unless the provider accepts an idempotency key.

Reminders cluster on the hour and half hour, when most meetings start. Spread the work by sending a little early, and under a morning spike delay email before push, since a late push is useless.

See [durable scheduling](/system-design/playbooks/durable-work-and-scheduling).

Changing your own reminder setting must not touch the event or anyone else's timers.
:::

:::depth Senior | The 10,000-person weekly all-hands | One edit becomes half a million rows.
A year of weekly occurrences times 10,000 people is 520,000 index rows, rewritten on every reschedule. At a few thousand rows a second, that one edit takes minutes and delays everyone queued behind it.

Above a size threshold, store one reference per attendee and expand that series at read time, merging it with their own rows. Free/busy then reads the person's entries plus the few large series they belong to, and those series are cached because thousands share them. This is the same hybrid used in news feeds.

Put large fan-outs on their own queue so they cannot slow ordinary meetings. Send invites in throttled batches, and update response counts asynchronously. Hide the full attendee list by default.

Choose the threshold by write cost, say a few hundred attendees, and keep it a setting. Moving a series across it means deleting or writing its rows, so do that as a background job with the same version checks.
:::

:::depth Senior | Why not a bitmap of 15-minute slots? | Fast to combine, coarse to trust.
A day has 96 slots, so 96 bits, or 12 bytes, per user per day. Finding common free time becomes a bitwise OR of busy masks, then a search for a run of zeros. Ten people take nine OR operations per day searched.

It loses exact edges such as 09:05, needs a rule for time zones where a user's day does not start at midnight UTC, and is still a derived copy that can be stale. Each change to a meeting must rebuild the affected days.

It helps when the product constantly searches large groups for slots. Interval merging for 20 people is already tiny, since the cost is in fetching rows, not in combining them.

If you build it, keep the intervals as the authority and confirm the chosen slot against them before showing it. A mask that rounds outward, marking a slot busy if any minute is, never offers a taken time.
:::

:::depth Senior | Offline edits and sync | Merge what does not clash, surface what does.
A client keeps a sync token and asks for changes since it. The token is a position in that user's change log, not a clock time. Deletions stay in the log as markers, or a phone never learns that a meeting went away. If the token is older than the retained log, tell the client to download afresh.

When the client uploads an offline edit, it sends the version it started from. If different fields changed, merge them. If the same field changed, or one side deleted or altered the repeat rule, do not let the latest clock silently win. Reject with 412 and let the person choose. Phone clocks are not reliable enough to order edits.

External clients usually speak CalDAV, which has the same idea of a sync token.

Retried uploads need the same care as creates, so the client sends its own id for each new event and the server treats a repeat as the same one.
:::

:::depth Staff | Time zone rules change | Governments move clocks with little notice.
Because the local time is the truth, the fix is mechanical: update the time zone database, then re-project future occurrences for events in the affected zones. Had you stored UTC, you could not tell which meetings were meant to keep their wall-clock time.

Room bookings stored as UTC ranges must be moved too, and two of them may now clash. The constraint will reject the second update, so detect that and notify organizers.

Make sure every service and client uses a known database version, or two of them will disagree about when a meeting starts. Record the version on projected entries, so you can find the ones built with old rules.

Do not rewrite past occurrences. Those meetings already happened at a known instant, so keep their stored UTC, and re-project only from now onward.

Notify organizers only for meetings whose instant actually moved.
:::

:::depth Staff | Several regions | Give every meeting and room one home.
A meeting lives in its organizer's region, and a response from elsewhere is routed there. Calendar entries are projected into each attendee's home region, so their views stay local.

Free/busy across regions either fans out, which adds a round trip of a hundred milliseconds or more, or reads copies that lag further. Say which. Do not let two regions accept writes for the same meeting or room, because no merge rule can fix two bookings of one room.

If an organizer moves region, move the event with a fence: stop writes, copy, switch the routing entry, then resume. A few seconds of rejected edits is better than two homes. A region failure stops edits to meetings homed there, while other users still see the projected entries they already have.

State that limit openly.
:::
