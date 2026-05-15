export const title = "Tinder Swipe Engine";
export const summary = "Design the swipe and matching engine for a dating app — user profile serving, swipe recording, mutual match detection, geo-based candidate filtering, and daily swipe cap enforcement.";
export const category = "Social";
export const difficulty = 3;
export const keyFocus = "Matching Logic, Geo-filter";
export const content = `# Tinder Swipe Engine

## Problem statement

Design the swipe and matching engine for a dating app — user profile serving, swipe recording, mutual match detection, geo-based candidate filtering, and daily swipe cap enforcement.

## Core entities

- \`UserProfile\` with age, gender, preferences, location, and \`EloScore\`
- \`SwipeRecord\` (swiper, swipee, direction: LIKE/PASS, timestamp)
- \`MatchService\` detecting mutual like and creating a \`Match\`
- \`CandidatePool\` returning profiles within geo radius and preference filters
- \`SwipeLimiter\` enforcing daily free-tier cap per user

## Key design decisions

- Mutual match: on LIKE, check if swipee already liked swiper — if yes, create \`Match\` and notify both
- Candidate ordering: Elo-based ranking within the candidate pool balances engagement
- Geo filter: candidates within configured radius using Haversine distance or geo-cell lookup

## Critical interview points

- Showing already-swiped profiles: maintain a bloom filter per user of seen profiles for fast exclusion
- Like back race: two users liking each other simultaneously — both write SwipeRecord; match detection idempotent via sorted userId pair key
- Privacy: block list must filter both directions in candidate pool

## Interview checklist

1. Implement \`getCandidates(userId)\` with geo + preference filter
2. Record swipe; check for mutual like on LIKE swipe
3. Create \`Match\` and notify both users via observer
4. Enforce daily swipe limit with atomic counter reset at midnight
5. Discuss Elo score update on match/no-match feedback signals`;
