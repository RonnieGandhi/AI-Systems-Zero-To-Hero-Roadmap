export const title = "Car Rental System";
export const summary = "Design a car rental platform supporting fleet management, availability search by date/location/type, reservation with pick-up and drop-off, damage recording, and billing with late/extra fees.";
export const category = "Marketplace";
export const difficulty = 3;
export const keyFocus = "Inventory State, Billing";
export const content = `# Car Rental System

## Problem statement

Design a car rental platform supporting fleet management, availability search by date/location/type, reservation with pick-up and drop-off, damage recording, and billing with late/extra fees.

## Core entities

- \`Vehicle\` with \`VehicleType\`, \`VehicleStatus\` (AVAILABLE, RESERVED, RENTED, MAINTENANCE), and daily rate
- \`Reservation\` with vehicle, renter, planned pick-up/drop-off dates
- \`Rental\` (active instance) with actual pick-up timestamp, mileage snapshot
- \`BillingService\` computing base fare + late return fee + mileage overage
- \`DamageReport\` linked to a returned \`Rental\`

## Key design decisions

- Vehicle status is a state machine: AVAILABLE → RESERVED → RENTED → AVAILABLE (or MAINTENANCE)
- Billing computed at return: \`days × dailyRate + max(0, extraDays × lateFee) + mileageOverage\`
- Per-vehicle optimistic locking on status to prevent double-reservation

## Critical interview points

- Concurrent reservation: two customers reserving the last of a vehicle type — CAS on status
- Location return: different branch return incurs a drop-off fee; vehicle reassigned to new branch
- Insurance products: attached to reservation as optional add-ons — affects billing and liability

## Interview checklist

1. Model \`Vehicle\` status state machine
2. Implement \`searchAvailable(dateRange, type, location)\`
3. Implement \`createReservation()\` with atomic status transition
4. Calculate bill at return (base + late + mileage)
5. Discuss fleet rebalancing across locations`;
