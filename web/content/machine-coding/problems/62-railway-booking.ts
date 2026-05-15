export const title = "Railway Booking System";
export const summary = "Design a railway booking system supporting seat allocation with quota categories (general, ladies, tatkal, foreign tourist), waitlist management, PNR generation, and cancellation with fare refund rules.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Quota Logic, Waitlisting";
export const content = `# Railway Booking System

## Problem statement

Design a railway booking system supporting seat allocation with quota categories (general, ladies, tatkal, foreign tourist), waitlist management, PNR generation, and cancellation with fare refund rules.

## Core entities

- \`Train\` with \`Coach\` list, each coach having \`Seat\` inventory by \`QuotaType\`
- \`PNR\` with passenger list, train, travel date, seat assignments, and \`PNRStatus\`
- \`QuotaManager\` maintaining available counts per quota per train per date
- \`WaitlistQueue\` per quota, auto-confirming on cancellation
- \`FareCalculator\` with base fare + tatkal surcharge + refund policy

## Key design decisions

- Quota allocation: book from specific quota first; fall back to general pool only when quota exhausted
- Waitlist auto-confirmation: on cancellation, trigger \`WaitlistQueue.confirmNext()\` for that quota
- PNR status machine: CONFIRMED, RAC (Reservation Against Cancellation), WAITLISTED, CANCELLED

## Critical interview points

- Concurrent booking: multiple passengers booking last seat in same quota — atomic quota decrement with CAS
- RAC: two passengers share one berth (side lower) — semi-confirmed state before full vacancy
- Tatkal quota: opens 24h before departure; higher price; separate allocation pool

## Interview checklist

1. Model quota inventory per train per date
2. Implement \`book()\` with quota selection and atomic decrement
3. Add RAC allocation logic between CONFIRMED and WAITLISTED
4. Auto-confirm waitlist on cancellation with atomic promotion
5. Compute cancellation refund based on hours before departure`;
