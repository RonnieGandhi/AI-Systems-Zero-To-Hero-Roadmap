export const title = "Bike Sharing System";
export const summary = "Design a bike-sharing platform supporting dock/dockless bikes, QR/PIN-based unlock, trip lifecycle management, geofenced parking zones, and per-minute billing.";
export const category = "Marketplace";
export const difficulty = 3;
export const keyFocus = "IoT Lock, Trip Lifecycle";
export const content = `# Bike Sharing System

## Problem statement

Design a bike-sharing platform supporting dock/dockless bikes, QR/PIN-based unlock, trip lifecycle management, geofenced parking zones, and per-minute billing.

## Core entities

- \`Bike\` with bikeId, \`BikeStatus\` (AVAILABLE, IN_USE, MAINTENANCE), current dockId or GPS location
- \`Dock\` (for docked systems) with location and occupied slots
- \`Trip\` with userId, bikeId, startTime, startLocation, endTime, endLocation, fare
- \`LockController\` (conceptual IoT) accepting unlock/lock commands
- \`ParkingZoneValidator\` checking return location is within a valid zone

## Key design decisions

- Unlock flow: user scans bike → backend validates availability → sends unlock command to \`LockController\` → marks bike IN_USE
- Trip end: user locks bike → \`LockController\` confirms → record end location → validate parking zone → calculate fare
- Fare: \`base_fee + duration_minutes × per_minute_rate\`; capped at daily max

## Interview checklist

1. Model bike status state machine: AVAILABLE → IN_USE → AVAILABLE
2. Implement unlock: availability check → lock command → status update
3. Track trip start/end with timestamps and GPS
4. Validate return location within geofenced parking zone
5. Calculate and charge fare; handle unpaid trips`;
