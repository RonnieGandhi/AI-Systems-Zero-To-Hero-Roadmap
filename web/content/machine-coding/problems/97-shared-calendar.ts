export const title = "Shared Calendar";
export const summary = "Design a shared team calendar with event creation, recurring event support (daily/weekly/monthly/custom RRULE), conflict detection across participants, and timezone-aware display.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "Recurring Event Expansion";
export const content = `# Shared Calendar

## Problem statement

Design a shared team calendar with event creation, recurring event support (daily/weekly/monthly/custom RRULE), conflict detection across participants, and timezone-aware display.

## Core entities

- \`CalendarEvent\` with title, organizer, attendees, \`ZonedDateTime\` start/end, \`RecurrenceRule\`
- \`RecurrenceRule\` with frequency, interval, count/until, byDay, exceptionDates
- \`EventExpander\` materializing recurring event occurrences within a date range query window
- \`ConflictChecker\` detecting overlap across an attendee's events
- \`InviteFlow\` managing attendee responses (ACCEPT/DECLINE/TENTATIVE)

## Key design decisions

- Recurring events stored once + rule; expanded lazily on query to avoid storing thousands of instances
- Exception dates: individual occurrence deletions stored in \`exceptionDates\` set on the master event
- All-day events vs timed events: all-day ignores timezone; timed events stored in UTC, displayed in user tz

## Interview checklist

1. Implement \`RecurrenceRule.expand(startRange, endRange)\` generating occurrence datetimes
2. Merge master event + occurrence for display; skip exception dates
3. Conflict detection: check new event against all attendees' events in the time window
4. Handle edit-this-occurrence vs edit-all-following modifications
5. Timezone display: convert UTC stored times to user's zone for rendering`;
