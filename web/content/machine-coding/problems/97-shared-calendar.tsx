import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";
import { LazySimulator } from "@/content/machine-coding/simulators";

export const title = "Shared Calendar";
export const summary = "Design a shared team calendar with event creation, recurring event support (daily/weekly/monthly/custom RRULE), conflict detection across participants, and timezone-aware display.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "Recurring Event Expansion";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.time.*;
import java.util.*;
import java.util.concurrent.*;

enum Frequency { DAILY, WEEKLY, MONTHLY }

enum ResponseStatus { ACCEPTED, DECLINED, TENTATIVE }

class SharedCalendarService {
    private final List<CalendarEvent> events = new CopyOnWriteArrayList<>();
    private final ConcurrentHashMap<String, Map<String, ResponseStatus>> inviteResponses = new ConcurrentHashMap<>();

    public void createEvent(CalendarEvent event) {
        events.add(event);
        inviteResponses.put(event.getId(), new ConcurrentHashMap<>());
    }

    public void respondToInvite(String eventId, String attendeeEmail, ResponseStatus status) {
        inviteResponses.computeIfAbsent(eventId, k -> new ConcurrentHashMap<>())
                       .put(attendeeEmail, status);
    }

    public List<EventOccurrence> getSchedule(String email, ZonedDateTime startRange, ZonedDateTime endRange) {
        List<EventOccurrence> schedule = new ArrayList<>();

        for (CalendarEvent event : events) {
            // Check if user is either organizer or attendee
            if (!event.getOrganizer().equals(email) && !event.getAttendees().contains(email)) {
                continue;
            }

            // Skip if the user has explicitly declined the event
            Map<String, ResponseStatus> responses = inviteResponses.get(event.getId());
            if (responses != null && responses.get(email) == ResponseStatus.DECLINED) {
                continue;
            }

            if (event.getRecurrenceRule() != null) {
                // Expand recurring occurrences within the queried range window
                List<ZonedDateTime> starts = event.getRecurrenceRule().expand(event.getStartTime(), startRange, endRange);
                for (ZonedDateTime start : starts) {
                    schedule.add(new EventOccurrence(event, start, start.plus(event.getDuration())));
                }
            } else {
                ZonedDateTime start = event.getStartTime();
                ZonedDateTime end = start.plus(event.getDuration());
                if (!end.isBefore(startRange) && !start.isAfter(endRange)) {
                    schedule.add(new EventOccurrence(event, start, end));
                }
            }
        }

        // Sort chronological
        schedule.sort(Comparator.comparing(EventOccurrence::getStart));
        return schedule;
    }

    public boolean hasConflict(String email, ZonedDateTime checkStart, ZonedDateTime checkEnd) {
        List<EventOccurrence> schedule = getSchedule(email, checkStart.minusDays(1), checkEnd.plusDays(1));
        for (EventOccurrence occ : schedule) {
            if (occ.getStart().isBefore(checkEnd) && occ.getEnd().isAfter(checkStart)) {
                return true; // Overlap detected
            }
        }
        return false;
    }

    public static class RecurrenceRule {
        private final Frequency frequency;
        private final int interval;
        private final LocalDate until;
        private final Set<LocalDate> exceptionDates = ConcurrentHashMap.newKeySet();

        public RecurrenceRule(Frequency frequency, int interval, LocalDate until) {
            this.frequency = frequency;
            this.interval = interval;
            this.until = until;
        }

        public void addException(LocalDate date) {
            exceptionDates.add(date);
        }

        public List<ZonedDateTime> expand(ZonedDateTime start, ZonedDateTime rangeStart, ZonedDateTime rangeEnd) {
            List<ZonedDateTime> occurrences = new ArrayList<>();
            ZonedDateTime current = start;
            int monthStep = 0;

            while (current.isBefore(rangeEnd) && (until == null || !current.toLocalDate().isAfter(until))) {
                LocalDate curDate = current.toLocalDate();
                if (!exceptionDates.contains(curDate)) {
                    if (!current.isBefore(rangeStart)) {
                        occurrences.add(current);
                    }
                }

                switch (frequency) {
                    case DAILY:
                        current = current.plusDays(interval);
                        break;
                    case WEEKLY:
                        current = current.plusWeeks(interval);
                        break;
                    case MONTHLY:
                        monthStep++;
                        current = start.plusMonths((long) monthStep * interval);
                        break;
                }
            }
            return occurrences;
        }

        public Frequency getFrequency() { return frequency; }
        public int getInterval() { return interval; }
        public LocalDate getUntil() { return until; }
        public Set<LocalDate> getExceptionDates() { return exceptionDates; }
    }

    public static class CalendarEvent {
        private final String id;
        private final String title;
        private final String organizer;
        private final Set<String> attendees = ConcurrentHashMap.newKeySet();
        private final ZonedDateTime startTime;
        private final Duration duration;
        private final RecurrenceRule recurrenceRule;

        public CalendarEvent(String title, String organizer, ZonedDateTime startTime, Duration duration, RecurrenceRule recurrenceRule) {
            this.id = UUID.randomUUID().toString();
            this.title = title;
            this.organizer = organizer;
            this.startTime = startTime;
            this.duration = duration;
            this.recurrenceRule = recurrenceRule;
        }

        public String getId() { return id; }
        public String getTitle() { return title; }
        public String getOrganizer() { return organizer; }
        public Set<String> getAttendees() { return attendees; }
        public ZonedDateTime getStartTime() { return startTime; }
        public Duration getDuration() { return duration; }
        public RecurrenceRule getRecurrenceRule() { return recurrenceRule; }

        public void addAttendee(String email) { attendees.add(email); }
    }

    public static class EventOccurrence {
        private final CalendarEvent event;
        private final ZonedDateTime start;
        private final ZonedDateTime end;

        public EventOccurrence(CalendarEvent event, ZonedDateTime start, ZonedDateTime end) {
            this.event = event;
            this.start = start;
            this.end = end;
        }

        public CalendarEvent getEvent() { return event; }
        public ZonedDateTime getStart() { return start; }
        public ZonedDateTime getEnd() { return end; }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== SHARED CALENDAR DEMO (JAVA) ===");
        SharedCalendarService calendarService = new SharedCalendarService();

        ZonedDateTime start = ZonedDateTime.of(2026, 5, 20, 10, 0, 0, 0, ZoneId.of("UTC"));
        Duration oneHour = Duration.ofHours(1);

        // Create daily standup event
        SharedCalendarService.RecurrenceRule dailyRule = new SharedCalendarService.RecurrenceRule(
            Frequency.DAILY, 1, LocalDate.of(2026, 5, 25)
        );
        SharedCalendarService.CalendarEvent standup = new SharedCalendarService.CalendarEvent(
            "Daily Standup", "alice@company.com", start, oneHour, dailyRule
        );
        standup.addAttendee("bob@company.com");
        standup.addAttendee("charlie@company.com");

        calendarService.createEvent(standup);
        System.out.println("Daily standup created (recurrence: daily until 2026-05-25).");

        // Add exception: cancel occurrence on 2026-05-22
        dailyRule.addException(LocalDate.of(2026, 5, 22));
        System.out.println("Added recurrence exception (canceled occurrence on 2026-05-22).");

        // Get schedule for Bob in the range May 20 - May 24
        ZonedDateTime queryStart = ZonedDateTime.of(2026, 5, 20, 0, 0, 0, 0, ZoneId.of("UTC"));
        ZonedDateTime queryEnd = ZonedDateTime.of(2026, 5, 24, 23, 59, 59, 0, ZoneId.of("UTC"));

        System.out.println("\\nBob's Schedule (May 20 to May 24):");
        List<SharedCalendarService.EventOccurrence> schedule = calendarService.getSchedule("bob@company.com", queryStart, queryEnd);
        for (SharedCalendarService.EventOccurrence occ : schedule) {
            System.out.println("Event: " + occ.getEvent().getTitle() + " | Start: " + occ.getStart() + " | End: " + occ.getEnd());
        }

        // Check for conflicts
        ZonedDateTime conflictStart = ZonedDateTime.of(2026, 5, 21, 10, 30, 0, 0, ZoneId.of("UTC"));
        ZonedDateTime conflictEnd = ZonedDateTime.of(2026, 5, 21, 11, 30, 0, 0, ZoneId.of("UTC"));
        System.out.println("\\nChecking conflict for Bob on May 21 at 10:30 UTC: " + 
            calendarService.hasConflict("bob@company.com", conflictStart, conflictEnd));

        ZonedDateTime clearStart = ZonedDateTime.of(2026, 5, 21, 14, 0, 0, 0, ZoneId.of("UTC"));
        ZonedDateTime clearEnd = ZonedDateTime.of(2026, 5, 21, 15, 0, 0, 0, ZoneId.of("UTC"));
        System.out.println("Checking conflict for Bob on May 21 at 14:00 UTC: " + 
            calendarService.hasConflict("bob@company.com", clearStart, clearEnd));
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum Frequency {
  DAILY = "DAILY",
  WEEKLY = "WEEKLY",
  MONTHLY = "MONTHLY",
}

export enum ResponseStatus {
  ACCEPTED = "ACCEPTED",
  DECLINED = "DECLINED",
  TENTATIVE = "TENTATIVE",
}

export class RecurrenceRule {
  constructor(
    public frequency: Frequency,
    public interval: number,
    public until?: Date,
    public exceptionDates: Set<string> = new Set()
  ) {}

  public addException(date: Date): void {
    this.exceptionDates.add(date.toISOString().split("T")[0]);
  }

  public expand(start: Date, rangeStart: Date, rangeEnd: Date): Date[] {
    const occurrences: Date[] = [];
    const untilStr = this.until ? this.until.toISOString().split("T")[0] : null;
    let current = new Date(start.getTime());
    let monthStep = 0;

    while (current < rangeEnd) {
      const dateStr = current.toISOString().split("T")[0];
      if (untilStr !== null && dateStr > untilStr) break;
      if (!this.exceptionDates.has(dateStr)) {
        if (current >= rangeStart) {
          occurrences.push(new Date(current.getTime()));
        }
      }

      switch (this.frequency) {
        case Frequency.DAILY:
          current.setUTCDate(current.getUTCDate() + this.interval);
          break;
        case Frequency.WEEKLY:
          current.setUTCDate(current.getUTCDate() + this.interval * 7);
          break;
        case Frequency.MONTHLY:
          monthStep++;
          current = new Date(start.getTime());
          current.setUTCDate(1);
          current.setUTCMonth(start.getUTCMonth() + monthStep * this.interval);
          const lastDay = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 0)).getUTCDate();
          current.setUTCDate(Math.min(start.getUTCDate(), lastDay));
          break;
      }
    }
    return occurrences;
  }
}

export class CalendarEvent {
  public id: string;
  public attendees: Set<string> = new Set();

  constructor(
    public title: string,
    public organizer: string,
    public startTime: Date,
    public durationMs: number,
    public recurrenceRule?: RecurrenceRule
  ) {
    this.id = Math.random().toString(36).substring(2, 9);
  }

  public addAttendee(email: string): void {
    this.attendees.add(email);
  }
}

export interface EventOccurrence {
  event: CalendarEvent;
  start: Date;
  end: Date;
}

export class SharedCalendarService {
  private events: CalendarEvent[] = [];
  private inviteResponses = new Map<string, Map<string, ResponseStatus>>();

  public createEvent(event: CalendarEvent): void {
    this.events.push(event);
    this.inviteResponses.set(event.id, new Map());
  }

  public respondToInvite(eventId: string, email: string, status: ResponseStatus): void {
    if (!this.inviteResponses.has(eventId)) {
      this.inviteResponses.set(eventId, new Map());
    }
    this.inviteResponses.get(eventId)!.set(email, status);
  }

  public getSchedule(email: string, rangeStart: Date, rangeEnd: Date): EventOccurrence[] {
    const schedule: EventOccurrence[] = [];

    for (const event of this.events) {
      if (event.organizer !== email && !event.attendees.has(email)) continue;

      const responses = this.inviteResponses.get(event.id);
      if (responses?.get(email) === ResponseStatus.DECLINED) continue;

      if (event.recurrenceRule) {
        const occurrences = event.recurrenceRule.expand(event.startTime, rangeStart, rangeEnd);
        for (const start of occurrences) {
          schedule.push({
            event,
            start,
            end: new Date(start.getTime() + event.durationMs),
          });
        }
      } else {
        const start = event.startTime;
        const end = new Date(start.getTime() + event.durationMs);
        if (end >= rangeStart && start <= rangeEnd) {
          schedule.push({ event, start, end });
        }
      }
    }

    return schedule.sort((a, b) => a.start.getTime() - b.start.getTime());
  }
}

export function runDemo(): void {
  console.log("=== SHARED CALENDAR DEMO (TYPESCRIPT) ===");
  const calendarService = new SharedCalendarService();

  const start = new Date(Date.UTC(2026, 4, 20, 10, 0, 0)); // Note: month is 0-indexed in JS (4 = May)
  const oneHour = 60 * 60 * 1000;

  // Create daily standup event
  const dailyRule = new RecurrenceRule(
    Frequency.DAILY,
    1,
    new Date(Date.UTC(2026, 4, 25))
  );
  const standup = new CalendarEvent(
    "Daily Standup",
    "alice@company.com",
    start,
    oneHour,
    dailyRule
  );
  standup.addAttendee("bob@company.com");
  standup.addAttendee("charlie@company.com");

  calendarService.createEvent(standup);
  console.log("Daily standup created (recurrence: daily until 2026-05-25).");

  // Add exception: cancel occurrence on 2026-05-22
  dailyRule.addException(new Date(Date.UTC(2026, 4, 22)));
  console.log("Added recurrence exception (canceled occurrence on 2026-05-22).");

  // Get schedule for Bob in the range May 20 - May 24
  const queryStart = new Date(Date.UTC(2026, 4, 20, 0, 0, 0));
  const queryEnd = new Date(Date.UTC(2026, 4, 24, 23, 59, 59));

  console.log("\\nBob's Schedule (May 20 to May 24):");
  const schedule = calendarService.getSchedule("bob@company.com", queryStart, queryEnd);
  schedule.forEach(occ => {
    console.log("Event: " + occ.event.title + " | Start: " + occ.start.toISOString() + " | End: " + occ.end.toISOString());
  });
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import calendar
import uuid
from datetime import datetime, timedelta
from enum import Enum
from typing import List, Set, Dict, Optional

class Frequency(Enum):
    DAILY = "DAILY"
    WEEKLY = "WEEKLY"
    MONTHLY = "MONTHLY"

class ResponseStatus(Enum):
    ACCEPTED = "ACCEPTED"
    DECLINED = "DECLINED"
    TENTATIVE = "TENTATIVE"

class RecurrenceRule:
    def __init__(self, frequency: Frequency, interval: int, until: Optional[datetime] = None):
        self.frequency = frequency
        self.interval = interval
        self.until = until
        self.exception_dates: Set[str] = set()

    def add_exception(self, date: datetime):
        self.exception_dates.add(date.strftime("%Y-%m-%d"))

    def expand(self, start: datetime, range_start: datetime, range_end: datetime) -> List[datetime]:
        occurrences = []
        current = start
        month_step = 0

        while current < range_end and (self.until is None or current.date() <= self.until.date()):
            date_str = current.strftime("%Y-%m-%d")
            if date_str not in self.exception_dates:
                if current >= range_start:
                    occurrences.append(current)

            if self.frequency == Frequency.DAILY:
                current += timedelta(days=self.interval)
            elif self.frequency == Frequency.WEEKLY:
                current += timedelta(weeks=self.interval)
            elif self.frequency == Frequency.MONTHLY:
                # Always step from the original start so a 31st clamps to month end without drifting
                month_step += 1
                total = start.month - 1 + month_step * self.interval
                year = start.year + total // 12
                month = total % 12 + 1
                day = min(start.day, calendar.monthrange(year, month)[1])
                current = start.replace(year=year, month=month, day=day)
        return occurrences

class CalendarEvent:
    def __init__(self, title: str, organizer: str, start_time: datetime, duration_min: int, recurrence_rule: Optional[RecurrenceRule] = None):
        self.id = str(uuid.uuid4())
        self.title = title
        self.organizer = organizer
        self.attendees: Set[str] = set()
        self.start_time = start_time
        self.duration = timedelta(minutes=duration_min)
        self.recurrence_rule = recurrence_rule

    def add_attendee(self, email: str):
        self.attendees.add(email)

class SharedCalendarService:
    def __init__(self):
        self.events: List[CalendarEvent] = []
        self.invite_responses: Dict[str, Dict[str, ResponseStatus]] = {}

    def create_event(self, event: CalendarEvent):
        self.events.append(event)
        self.invite_responses[event.id] = {}

    def respond_to_invite(self, event_id: str, email: str, status: ResponseStatus):
        if event_id not in self.invite_responses:
            self.invite_responses[event_id] = {}
        self.invite_responses[event_id][email] = status

    def get_schedule(self, email: str, range_start: datetime, range_end: datetime) -> List[Dict]:
        schedule = []
        for event in self.events:
            if event.organizer != email and email not in event.attendees:
                continue

            responses = self.invite_responses.get(event.id, {})
            if responses.get(email) == ResponseStatus.DECLINED:
                continue

            if event.recurrence_rule:
                starts = event.recurrence_rule.expand(event.start_time, range_start, range_end)
                for start in starts:
                    schedule.append({
                        "event": event,
                        "start": start,
                        "end": start + event.duration
                    })
            else:
                if event.start_time + event.duration >= range_start and event.start_time <= range_end:
                    schedule.append({
                        "event": event,
                        "start": event.start_time,
                        "end": event.start_time + event.duration
                    })

        schedule.sort(key=lambda occ: occ["start"])
        return schedule

if __name__ == '__main__':
    print("=== SHARED CALENDAR DEMO (PYTHON) ===")
    calendar_service = SharedCalendarService()

    start = datetime(2026, 5, 20, 10, 0, 0)
    duration_min = 60

    # Create daily standup event
    daily_rule = RecurrenceRule(
        Frequency.DAILY,
        1,
        until=datetime(2026, 5, 25)
    )
    standup = CalendarEvent(
        "Daily Standup",
        "alice@company.com",
        start,
        duration_min,
        daily_rule
    )
    standup.add_attendee("bob@company.com")
    standup.add_attendee("charlie@company.com")

    calendar_service.create_event(standup)
    print("Daily standup created (recurrence: daily until 2026-05-25).")

    # Add exception: cancel occurrence on 2026-05-22
    daily_rule.add_exception(datetime(2026, 5, 22))
    print("Added recurrence exception (canceled occurrence on 2026-05-22).")

    # Get schedule for Bob in the range May 20 - May 24
    query_start = datetime(2026, 5, 20, 0, 0, 0)
    query_end = datetime(2026, 5, 24, 23, 59, 59)

    print("\\nBob's Schedule (May 20 to May 24):")
    schedule = calendar_service.get_schedule("bob@company.com", query_start, query_end)
    for occ in schedule:
        print("Event: " + occ["event"].title + " | Start: " + occ["start"].isoformat() + " | End: " + occ["end"].isoformat())
`;

export const content: ProblemContent = {
  slug: "97-shared-calendar",
  quickCard: {
    kind: "lld",
    entities: [
      "SharedCalendarService",
      "CalendarEvent",
      "RecurrenceRule",
      "EventOccurrence",
      "Frequency",
      "ResponseStatus",
    ],
    patterns: [
      { pattern: "Flyweight", where: "`EventOccurrence` contains its times and shares the underlying `CalendarEvent`." },
      { pattern: "Single Responsibility", where: "The service handles queries, `RecurrenceRule` expands dates, and `CalendarEvent` stores event data." },
    ],
    keyIdea: "A recurring event stores one `CalendarEvent` and a `RecurrenceRule`. Occurrences are created only for the requested window. Cancelling one occurrence adds its date to an exception set.",
    hazard: "Time zones and daylight-saving changes can create incorrect overlaps. All instants are stored and compared in UTC and converted only for display.",
    extensions: [
      "Support selected weekdays and fuller recurrence rules in `RecurrenceRule.expand()`.",
      "Merge attendees’ schedules to find a shared free interval.",
      "End the old recurrence and create a new event for this-and-following edits.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A recurring event started before the queried window but is still running when the window opens. Does getSchedule return it?",
        answer: "Not from the recurring path. RecurrenceRule.expand only emits an occurrence when its start is not before rangeStart, so a long running instance that began earlier is dropped. hasConflict hides this by padding the window one day on each side, which fails for an event longer than a day. The fix is to start the filter at rangeStart minus the event duration, and that change lives in getSchedule. The cost is a few extra candidates that are then trimmed by the overlap test.",
        level: "staff",
      },
      {
        question: "Add edit this and following, for example move a weekly meeting to a new time from March onward.",
        answer: "RecurrenceRule.until and the rule field on CalendarEvent are final, so you cannot edit in place. Build a copy of the old rule with until set to the day before the cutoff, then create a new CalendarEvent with the new time and a fresh rule. SharedCalendarService has no update or remove method, so you add one that swaps the old event for the copy. Copy the exception dates and invite responses across, otherwise earlier cancellations and declines are lost.",
        level: "senior",
      },
      {
        question: "Alice and Dave both check Bob for 10:30 and both book it. Why does hasConflict not stop that?",
        answer: "hasConflict and createEvent are two separate calls, and nothing joins them. Both threads read Bob's schedule before either event is added, so both see no overlap. The collections are safe but the check then act sequence is not. Wrap the pair in a per attendee lock, and take the locks in sorted email order so two multi attendee bookings cannot deadlock. A database exclusion constraint will not help here because recurring occurrences are never stored as rows.",
        level: "senior",
      },
      {
        question: "Bob declines an invite at the same moment the organizer creates the event. What can go wrong?",
        answer: "createEvent adds the event to the events list first and then calls inviteResponses.put with an empty map. If respondToInvite runs in between, computeIfAbsent creates a map and stores DECLINED, and then put replaces it with an empty map. The decline is lost and the event reappears in Bob's schedule. Calling putIfAbsent, or registering the map before the event is added, closes it. A retried createEvent has a related problem because it adds the event twice.",
        level: "senior",
      },
      {
        question: "Ten times more events and users. What is slow in getSchedule, and what do you change?",
        answer: "getSchedule walks every event in the system and checks organizer and attendees for each one, so cost grows with total events, not with the user. Inside RecurrenceRule.expand the loop also steps from the original start, so a daily series from years ago walks every past day before it reaches the window. Index events by attendee email and jump the rule close to rangeStart using the interval. The catch is that CalendarEvent.addAttendee mutates a set directly, so the index must be updated through the service.",
        level: "staff",
      },
      {
        question: "How do you test the daylight saving shift without touching any clock?",
        answer: "There is no clock to fake, because expand takes start, rangeStart and rangeEnd as arguments. Build a CalendarEvent at 10:00 in America/New_York with a DAILY rule, query a range that crosses the March change, and assert the instants. ZonedDateTime.plusDays keeps local time, so the UTC instant moves from 15:00 to 14:00. A UTC start never moves. Also test a MONTHLY rule starting on the 31st, which lands on the last day of short months and returns to the 31st.",
        level: "senior",
      },
      {
        question: "Why store one rule instead of writing an occurrence row for every instance?",
        answer: "A series with a null until has no end, so it cannot be written out. Cancelling one day would delete one row, but editing the series would rewrite every future row. With one CalendarEvent and a RecurrenceRule, a cancellation is one entry in exceptionDates and storage stays tiny. The cost is that every read pays for expansion and the database cannot answer overlap with an index, so the service must expand in memory. Heavy read paths can cache expanded windows and invalidate them when the rule changes.",
        level: "staff",
      },
    ],
  },
  title: "Shared Calendar",
  order: 97,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications</h3>
            <ul>
              <li><strong>Dynamic Event Scheduler</strong>: Book events with subject titles, organizers, and active guest lists.</li>
              <li><strong>Recurrence Rule Engine (RRULE)</strong>: Set recurring loops (daily, weekly, or monthly occurrences) stored as compact rules rather than distinct static DB items.</li>
              <li><strong>Dynamic Calendar Conflict Check</strong>: Instantly parse schedules across all invited guests to detect overlapping slots before final registration.</li>
              <li><strong>Timezone Translation</strong>: Store timestamps as UTC values and dynamically translate times for local timezones (EST, IST, UTC, JST) on the client side.</li>
              <li><strong>Specific Date Occurrence Exclusions</strong>: Cancel single occurrences of a recurring event series without deleting the entire rule sequence.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Shared Calendar Domain Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A shared calendar service holds events and invite responses, and on a range query it expands each event's recurrence rule into concrete occurrences, filters declined invites, and checks overlaps.</p>
          <AsciiDiagram diagram={`
Shared Calendar  ·  UML Class Diagram
========================================================================================================================

                                                 ┌──────────────────────────────────────────────────────────────┐
                                                 │                    SharedCalendarService                     │
                                                 ├──────────────────────────────────────────────────────────────┤
                                                 │ - events: List<CalendarEvent>                                │
                                                 │ - inviteResponses: Map<String, Map<String, ResponseStatus>>  │
                                                 ├──────────────────────────────────────────────────────────────┤
                                                 │ + createEvent(event)  respondToInvite(id, email, status)     │
                                                 │ + getSchedule(email, start, end)  «expand + filter»          │
                                                 │ + hasConflict(email, start, end)  «overlap test»             │
                                                 └───────────────────────────────┬──────────────────────────────┘
                                                                                 │
                           ┌─────────────────────────────────────────────────────┴────┬────────────────────────────────────────────────┐
                           │ stores events                                            │ expands rule                  yields instances │
                           ▼                                                          ▼                                                ▼
  ┌─────────────────────────────────────────────────┐      ┌────────────────────────────────────────────────────┐      ┌──────────────────────────────┐
  │                  CalendarEvent                  │      │                   RecurrenceRule                   │      │       EventOccurrence        │
  ├─────────────────────────────────────────────────┤      ├────────────────────────────────────────────────────┤      ├──────────────────────────────┤
  │ - id, title, organizer: String                  │      │ - frequency: Frequency  interval: int              │      │ - event: CalendarEvent       │
  │ - attendees: Set<String>                        │      │ - until: LocalDate                                 │      │ - start, end: ZonedDateTime  │
  │ - startTime: ZonedDateTime  duration: Duration  │      │ - exceptionDates: Set<LocalDate>                   │      └──────────────────────────────┘
  │ - recurrenceRule: RecurrenceRule                │      ├────────────────────────────────────────────────────┤
  └─────────────────────────────────────────────────┘      │ + expand(start, rangeStart, rangeEnd)  «lazy»      │
                                                           │ + addException(date)                               │
                                                           └────────────────────────────────────────────────────┘

  Key idea: store ONE event + a rule, not hundreds of rows. expand() steps from start, emits only occurrences inside the window.
  Cancel a single occurrence by adding its date to exceptionDates, so the series is never split or rewritten.
  Overlap iff a.start < b.end AND a.end > b.start (symmetric). All instants are UTC; convert to viewer's zone only at DISPLAY.

  Legend:   ──▶ association    RRULE = recurrence rule    exception = skipped date    UTC = canonical storage zone
`} />
          <ul>
            <li><strong>SharedCalendarService</strong>: Owns events and invite responses, and serves schedule and conflict queries over a time range.</li>
            <li><strong>CalendarEvent and RecurrenceRule</strong>: Store the event once with a compact rule. The <code>expand()</code> method materializes concrete start times while honoring exception dates.</li>
            <li><strong>EventOccurrence</strong>: A single concrete instance with absolute start and end used for conflict and display.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Lazy Recurrence Expansion, Overlap Detection & UTC Normalization",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A calendar looks simple until recurrence, exceptions, and timezones collide. The design keeps storage compact, generates instances only when needed, and reasons about time in a single canonical zone.</p>
          <h3>Lazy Recurrence Expansion</h3>
          <p>A daily meeting over a year is not stored as hundreds of rows. It is one event plus a rule describing frequency, interval, and an end date. When a range is queried the rule is expanded by stepping from the start, emitting only the occurrences that fall inside the window and skipping any date in the exception set. The aha moment is that materializing occurrences on demand keeps storage tiny while still letting a query see every instance, and cancelling one occurrence is just adding a date to the exception set rather than splitting the series. Monthly rules step from the original start date, so an event on the 31st lands on the last day of shorter months and returns to the 31st afterward.</p>
          <h3>Overlap Detection</h3>
          <p>Two intervals conflict exactly when each starts before the other ends. Conflict checking expands every relevant series for a participant across the window, then applies that single overlap predicate. Because the test is symmetric and cheap, it scales to many attendees by running per person over their expanded schedule.</p>
          <h3>UTC Normalization</h3>
          <p>All instants are stored in UTC and converted to a viewer's timezone only at display time. This avoids the classic bugs where daylight-saving shifts or mixed offsets make the same meeting appear at different absolute times. Comparisons use absolute instants, and the TypeScript expansion uses UTC date methods so a server's local daylight-saving rules cannot shift a series. Correctness never depends on who is looking.</p>
          <ol>
            <li>Store each event once as a start plus a recurrence rule.</li>
            <li>On a range query, expand the rule and drop exception dates.</li>
            <li>Detect conflicts with the starts-before-ends overlap test per participant.</li>
            <li>Keep everything in UTC and convert to the viewer's zone only for display.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Flyweight Pattern (Occurrence Materialization)</strong>: A series is stored once as a <code>CalendarEvent</code> plus a rule. Each <code>EventOccurrence</code> keeps only its own start and end and points at the shared event, and it is created on demand during a query.</li>
            <li><strong>Single Responsibility Principle</strong>: <code>SharedCalendarService</code> answers queries, <code>RecurrenceRule</code> owns date stepping and exceptions, and <code>CalendarEvent</code> only holds data.</li>
            <li><strong>Frequency Switch, Not Strategy</strong>: <code>expand()</code> picks the DAILY, WEEKLY, or MONTHLY step with a <code>switch</code> on the <code>Frequency</code> enum. A new frequency adds a case, and a true Strategy per frequency would be the next step if rules grew.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Booking and Conflict Checks</h3>
          <ol>
            <li><strong>Build the Event</strong>: The caller creates a <code>CalendarEvent</code> with a start, a duration, an organizer, and attendees. The blueprint does no input validation.</li>
            <li><strong>Conflict Check</strong>: In Java the caller runs <code>hasConflict()</code> for each participant, which expands their recurring events in a window around the new slot. TypeScript and Python expose only <code>getSchedule()</code>, so the caller applies the overlap test.</li>
            <li><strong>Overlap Analysis</strong>: An occurrence conflicts when it starts before the new meeting ends and ends after the new meeting starts.</li>
            <li><strong>Commit</strong>: <code>createEvent()</code> stores the event and an empty response map. A missing response means the attendee has not answered, and the blueprint has no <code>PENDING</code> status. Only <code>DECLINED</code> hides the event from a schedule.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <h3>Shared State And Who Touches It</h3>
          <p>
            The service holds two shared structures. <code>events</code> is the list of every <code>CalendarEvent</code>, and <code>inviteResponses</code> maps an event id to a per attendee map of <code>ResponseStatus</code>. Writers are <code>createEvent()</code>, <code>respondToInvite()</code>, and the two small mutators <code>CalendarEvent.addAttendee()</code> and <code>RecurrenceRule.addException()</code>. Readers are <code>getSchedule()</code>, which scans the list, and <code>hasConflict()</code> in Java, which is built on top of it. The blueprint never edits or deletes an event, and <code>expand()</code> only reads its own rule, so occurrences are recomputed on every query and no cached derived data can go stale.
          </p>
          <h3>Races The Design Must Prevent</h3>
          <ul>
            <li><strong>Lost append</strong>: two threads create events at the same moment on a plain list and one write overwrites the other, so an event silently disappears from every schedule.</li>
            <li><strong>Crash during a scan</strong>: Bob opens his schedule while Alice creates a new event. With a plain list the scan can throw a concurrent modification error, and plain hash sets for attendees or exception dates have the same unsafe read against write problem.</li>
            <li><strong>Lost invite response</strong>: <code>createEvent()</code> adds the event to the list first and registers its response map second. If Bob declines in between, <code>respondToInvite()</code> creates the map and stores the decline, and then <code>createEvent()</code> replaces that map with an empty one, so the decline is lost.</li>
          </ul>
          <h3>The Guard Each Blueprint Uses</h3>
          <p>
            Java relies on thread safe collections instead of locks. <code>events</code> is a <code>CopyOnWriteArrayList</code>, so a scan iterates a snapshot and never throws, and every <code>add</code> copies the array, which suits a read heavy calendar and costs O(n) per create. <code>inviteResponses</code> is a <code>ConcurrentHashMap</code> of <code>ConcurrentHashMap</code>, and <code>respondToInvite()</code> uses <code>computeIfAbsent</code> so creating the inner map is atomic. Attendees and exception dates use <code>ConcurrentHashMap.newKeySet()</code>, and every other field is final, so an event is safely published once it is in the list. A reader may or may not see a write that lands during its scan, but it always sees a consistent element.
          </p>
          <p>
            TypeScript needs no lock because it runs on one event loop thread and no method contains an <code>await</code>. Each call finishes before the next starts, so even the two step <code>createEvent()</code> cannot be observed half done. That guarantee disappears as soon as a method becomes async, and it does not cover several Node processes.
          </p>
          <p>
            Python has no lock and leans on the GIL, which makes a single <code>list.append</code> or dict assignment atomic. The scan only tests membership in sets and never iterates a set that another thread may be changing, so it does not crash. The compound steps are not protected. <code>respond_to_invite()</code> checks for the inner dict and then creates it, and <code>create_event()</code> appends and then sets the inner dict, which gives the same lost decline race as Java. A production port wraps the service methods in one <code>threading.RLock</code>.
          </p>
          <h3>What The Blueprint Does Not Guard</h3>
          <ul>
            <li><strong>Check then act on conflicts</strong>: <code>hasConflict()</code> reads the schedule and the caller then calls <code>createEvent()</code>, and nothing joins the two. If Alice and Dave both check Bob for 10:30 at the same moment, both see no conflict and both create their event, which double books Bob. The TypeScript and Python blueprints have no <code>hasConflict()</code>, but a caller who composes <code>getSchedule()</code> with <code>createEvent()</code> has the same gap. Production serializes booking per attendee, either with a lock per calendar acquired in sorted order to avoid deadlock, or with a serializable database transaction. A database exclusion constraint only works for single instances because recurring occurrences are not stored as rows.</li>
            <li><strong>Non atomic creation</strong>: the lost decline race above exists in Java and Python. Registering the response map first, or using <code>putIfAbsent</code> in <code>createEvent()</code>, closes it.</li>
            <li><strong>Retries are not idempotent</strong>: calling <code>createEvent()</code> twice with the same event, for example after a client timeout, adds it to the list twice, so every occurrence shows up twice, and it resets the invite responses. Production accepts an idempotency key or rejects a duplicate event id.</li>
            <li><strong>One process only</strong>: the data lives in memory in a single process, so several servers would each hold a different calendar. A shared database with a version column on the event gives optimistic concurrency for edits.</li>
          </ul>
          <h3>A Test That Exposes A Broken Guard</h3>
          <p>
            Release two threads together with a <code>CountDownLatch</code>. Each calls <code>hasConflict()</code> for Bob on the same slot and, if it sees none, calls <code>createEvent()</code> with an overlapping event. Assert that Bob's schedule for the slot holds exactly one event. The current blueprint fails this intermittently, which documents the gap, and a version with a per attendee lock passes every run. To test the collections themselves, swap <code>CopyOnWriteArrayList</code> for <code>ArrayList</code>, create events from eight threads, and check that <code>getSchedule()</code> still returns every one of them.
          </p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating rule expanders, dynamic conflicts, exclusions, and timezone conversions in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <LazySimulator slug="97-shared-calendar" />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A shared calendar expands recurrence rules on demand, detects overlaps across participants, and renders UTC times per timezone, so it connects to scheduling and interval designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/04-meeting-scheduler" className="content-internal-link">Meeting Scheduler</Link> shares interval conflict detection across attendees.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/77-oncall-pager" className="content-internal-link">On-Call Pager</Link> shares recurring schedule and rotation expansion.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/98-backup-manager" className="content-internal-link">Backup Manager</Link> shares cron-like recurring job scheduling.</li>
          </ul>
          <h3>Design Patterns and Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> splits querying, date expansion, and event data.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/flyweight" className="content-internal-link">Flyweight</Link> materializes occurrences on the fly instead of storing them.</li>
          </ul>
        </div>
      ),
    }
  ],
};
