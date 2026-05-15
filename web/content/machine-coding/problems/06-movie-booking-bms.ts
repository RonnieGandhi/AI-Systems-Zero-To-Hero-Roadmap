export const title = "Movie Booking (BookMyShow)";
export const summary = "Design a movie ticket booking system supporting concurrent seat reservations, preventing double-booking, and handling payment failure with rollback.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Concurrency, Transactional Locks";
export const content = `# Movie Booking (BookMyShow)

## Problem statement

Design a movie ticket booking system supporting concurrent seat reservations, preventing double-booking, and handling payment failure with rollback.

## Core entities

- \`Movie\`, \`Theater\`, \`Screen\`, \`Show\`
- \`Seat\` with \`SeatStatus\` (AVAILABLE, RESERVED, BOOKED)
- \`Booking\` with selected seats, show, user, and payment status
- \`BookingService\` coordinating reservation → payment → confirmation

## Key design decisions

- **Two-phase booking**: RESERVED (locked, payment pending) → BOOKED or RELEASED on timeout/failure
- Per-show seat-lock map with TTL (e.g. 10 min) to prevent indefinite holds
- Optimistic locking on \`Seat.version\` — CAS update from AVAILABLE to RESERVED

## Critical interview points

- Race condition: two users selecting the same seat — only one CAS can win
- Timeout release: a scheduler or lazy expiry check must release stale reservations
- Partial failure: if 3 of 4 seats booked but payment fails, all must roll back atomically

## Interview checklist

1. Model Show → Screen → Seat hierarchy
2. Implement \`reserveSeats()\` with CAS/versioning
3. Add TTL expiry and background-release logic
4. Walk through payment failure rollback
5. Discuss database-level row locks vs application-level CAS trade-offs`;
