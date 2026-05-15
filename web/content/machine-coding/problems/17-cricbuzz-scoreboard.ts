export const title = "Cricbuzz Scoreboard";
export const summary = "Design a real-time cricket scoring system supporting live score updates, multiple subscriber dashboards, and historical ball-by-ball commentary.";
export const category = "Real-time";
export const difficulty = 3;
export const keyFocus = "Observer Pattern, Push Updates";
export const content = `# Cricbuzz Scoreboard

## Problem statement

Design a real-time cricket scoring system supporting live score updates, multiple subscriber dashboards, and historical ball-by-ball commentary.

## Core entities

- \`Match\` with two \`Team\` → \`Innings\` → \`Over\` → \`Ball\`
- \`ScoreCard\` as a computed view aggregating match state
- \`CommentaryEntry\` per delivery
- \`ScoreUpdateService\` processing each ball event
- \`ScoreObserver\` interface: \`MatchDashboard\`, \`FantasyScoreUpdater\`, \`NotificationDispatcher\`

## Key design decisions

- **Observer pattern**: \`ScoreUpdateService\` notifies all registered observers after each ball
- Ball event is immutable once recorded — replay from event log to reconstruct any historical state
- Separate score aggregation from event storage for clean read/write split

## Critical interview points

- High fan-out: thousands of subscribers per match — use async notification queue per observer
- Consistency: observer update order must not affect correctness — all observers receive same snapshot
- Special events: wicket, no-ball, wide, DRS review as typed events, not string codes

## Interview checklist

1. Model Match → Innings → Over → Ball hierarchy
2. Implement \`processDelivery()\` updating score and adding commentary
3. Register observers and notify after each update
4. Use async queue for large-scale observer dispatch
5. Discuss event sourcing for historical reconstruction`;
