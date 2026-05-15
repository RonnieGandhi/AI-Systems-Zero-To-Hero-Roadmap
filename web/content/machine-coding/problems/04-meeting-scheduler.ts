export const title = "Meeting Scheduler";
export const summary = "Design a meeting scheduler that books rooms for time slots, prevents double-booking, finds available rooms, and handles concurrent reservation attempts.";
export const category = "Productivity";
export const difficulty = 3;
export const keyFocus = "Concurrency, Interval Trees";
export const content = `# Meeting Scheduler

## Problem statement

Design a meeting scheduler that books rooms for time slots, prevents double-booking, finds available rooms, and handles concurrent reservation attempts.

## Core entities

- \`Room\` with capacity and list of \`Booking\` intervals
- \`Booking\` with organizer, attendees, start/end time
- \`MeetingScheduler\` service for booking, cancellation, and availability lookup
- \`TimeSlot\` value object for interval comparison

## Key design decisions

- Per-room \`ReentrantLock\` to allow parallel bookings for different rooms
- Interval overlap check: \`start1 < end2 && start2 < end1\`
- Return earliest available slot as a first-class operation

## Critical interview points

- Race condition: two threads booking the same room simultaneously — lock must cover check AND insert atomically
- Idempotency: duplicate booking request with same request ID should return existing booking
- Cancellation: free slot must be immediately visible to waiting threads

## Interview checklist

1. Clarify room count, booking window, and recurrence support
2. Implement \`book(room, slot)\` with overlap detection
3. Implement \`findAvailable(duration, attendees)\` 
4. Add per-room locking for concurrency safety
5. Discuss optimistic locking vs pessimistic for high-contention rooms`;
