export const title = "Property Rental (Airbnb)";
export const summary = "Design a property rental platform supporting listing management, availability calendar, search by location/dates/guests, booking with payment hold, and host/guest review exchange.";
export const category = "Marketplace";
export const difficulty = 3;
export const keyFocus = "Search, Booking Consistency";
export const content = `# Property Rental (Airbnb)

## Problem statement

Design a property rental platform supporting listing management, availability calendar, search by location/dates/guests, booking with payment hold, and host/guest review exchange.

## Core entities

- \`Listing\` with host, location, capacity, amenities, pricing rules
- \`AvailabilityCalendar\` per listing with blocked/available dates
- \`Booking\` with listing, guest, dates, \`BookingStatus\`, and payment hold reference
- \`SearchService\` filtering listings by geo-radius, date availability, and capacity
- \`ReviewService\` enforcing mutual review after stay completion

## Key design decisions

- Two-phase booking: HOLD (payment captured, pending host accept) → CONFIRMED or CANCELLED with refund
- Availability calendar: each date is a cell; booking blocks a range; overlap check is date range intersection
- Instant book vs request-to-book: configurable per listing — affects booking state machine

## Critical interview points

- Double booking: two guests booking same listing for overlapping dates — atomic date range reservation
- Pricing calendar: nightly rates vary by day-of-week and season — calendar stores per-night rates
- Review incentive: both parties can only see each other's review after both submit (simultaneous reveal)

## Interview checklist

1. Implement overlap detection on availability calendar
2. Atomic date range block on booking creation
3. Two-phase booking state machine (HOLD → CONFIRMED/CANCELLED)
4. Search: geo-filter listings, then availability check for date range
5. Mutual review release after both submissions`;
