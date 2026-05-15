export const title = "Hotel Booking System";
export const summary = "Design a hotel booking system supporting room search by date range and type, reservation management, concurrent booking prevention, and cancellation with refund policy.";
export const category = "Commerce";
export const difficulty = 3;
export const keyFocus = "Calendar Logic, Availability";
export const content = `# Hotel Booking System

## Problem statement

Design a hotel booking system supporting room search by date range and type, reservation management, concurrent booking prevention, and cancellation with refund policy.

## Core entities

- \`Hotel\`, \`Room\` with \`RoomType\` and \`RoomStatus\`
- \`Reservation\` with check-in/check-out dates, guest, room, payment
- \`AvailabilityService\` returning rooms free for a date range
- \`PricingService\` with seasonal/dynamic rates
- \`CancellationPolicy\` (free, partial, non-refundable by days-to-checkin)

## Key design decisions

- Availability check: room is free if no reservation overlaps \`[checkIn, checkOut)\`
- Per-room optimistic locking on reservation insert to prevent double-booking
- Pricing context passed to \`PricingService\` at booking time, not cached on reservation

## Critical interview points

- Overlapping check: \`existingCheckIn < newCheckOut && newCheckIn < existingCheckOut\`
- Race condition on last room: row-level DB lock or CAS version on room availability counter
- Overbooking buffer: allow N% overbooking as a business rule with bumping logic

## Interview checklist

1. Model Room → Reservation interval relationship
2. Implement overlap detection for availability query
3. Add concurrent booking prevention with optimistic locking
4. Implement cancellation with refund policy
5. Discuss dynamic pricing and surge detection`;
