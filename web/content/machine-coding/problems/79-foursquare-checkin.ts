export const title = "Foursquare Check-In System";
export const summary = "Design a location check-in system supporting venue discovery, check-in recording, tip/review creation, badge awards, and mayor (most-recent-check-in leader) tracking.";
export const category = "Geo";
export const difficulty = 2;
export const keyFocus = "Venue Search, Badges";
export const content = `# Foursquare Check-In System

## Problem statement

Design a location check-in system supporting venue discovery, check-in recording, tip/review creation, badge awards, and mayor (most-recent-check-in leader) tracking.

## Core entities

- \`Venue\` with name, category, location (lat/lng), tip list, check-in count
- \`CheckIn\` with userId, venueId, timestamp, optional message
- \`BadgeEngine\` evaluating badge criteria against user check-in history
- \`MayorTracker\` finding the user with the most check-ins at a venue in last 60 days
- \`VenueSearchService\` returning venues within radius sorted by distance

## Key design decisions

- Venue search: Haversine distance filter within radius from user GPS; sort by distance
- Mayor: query check-ins for venue in 60-day window; group by userId; max count wins
- Badge triggers: first check-in, 10 check-ins at same venue, check-in in 5 categories, etc.

## Interview checklist

1. Record check-in; increment venue check-in count
2. Geo search: filter venues by radius; return sorted by distance
3. Compute mayor for a venue from 60-day check-in history
4. Evaluate badge conditions after each check-in
5. Display user's check-in history with venue details`;
