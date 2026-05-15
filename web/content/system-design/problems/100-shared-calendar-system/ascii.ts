export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                         CLIENTS                                        │
│  Web / Mobile / Desktop / External CalDAV Clients (Outlook, Apple)    │
└───────────────────────────┬────────────────────────────────────────────┘
                            │  REST + WebSocket push + CalDAV sync
┌───────────────────────────▼────────────────────────────────────────────┐
│                    API GATEWAY                                         │
│  Auth (OAuth), rate limiting, CalDAV protocol translation             │
└───────────────────────────┬────────────────────────────────────────────┘
                            │
         ┌──────────────────┼──────────────────┬────────────────┐
         │                  │                  │                │
┌────────▼──────┐  ┌────────▼──────┐  ┌────────▼──────┐ ┌──────▼───────┐
│ Event Service │  │ Free/Busy     │  │ Notification  │ │ Room Booking │
│               │  │ Service       │  │ Service       │ │ Service      │
│ - CRUD events │  │               │  │               │ │              │
│ - RRULE       │  │ - Aggregate   │  │ - Reminders   │ │ - Available  │
│   expansion   │  │   across      │  │   (15m/1h/1d) │ │   room query │
│ - Attendee    │  │   calendars   │  │ - Invite RSVP │ │ - Capacity   │
│   management  │  │ - Bitmask     │  │ - Push/Email  │ │   check      │
│ - TZ / DST    │  │   free/busy   │  │ - iCal attach │ │ - Conflict   │
│   handling    │  │ - Slot suggest │  │               │ │   prevention │
└───────┬───────┘  └───────┬───────┘  └───────┬───────┘ └──────┬───────┘
        │                  │                  │                │
   ┌────▼──────────────────▼──────────────────▼────────────────▼────────┐
   │                        DATA LAYER                                  │
   │                                                                    │
   │ ┌──────────────┐  ┌──────────────┐  ┌──────────────┐              │
   │ │ PostgreSQL   │  │ Redis        │  │ Kafka        │              │
   │ │              │  │              │  │              │              │
   │ │ - events     │  │ - Free/busy  │  │ - Event      │              │
   │ │ - attendees  │  │   bitmask    │  │   change     │              │
   │ │ - recurrence │  │   per user   │  │   stream     │              │
   │ │   exceptions │  │   per day    │  │ - Notif      │              │
   │ │ - calendars  │  │ - Room avail │  │   delivery   │              │
   │ │ - rooms      │  │   cache      │  │ - CalDAV     │              │
   │ │              │  │ - Expanded   │  │   sync push  │              │
   │ │ EXCLUDE      │  │   events     │  │              │              │
   │ │ constraint   │  │   cache (30d)│  │              │              │
   │ │ for rooms    │  │              │  │              │              │
   │ └──────────────┘  └──────────────┘  └──────────────┘              │
   │                                                                    │
   └────────────────────────────────────────────────────────────────────┘
`;
