export const title = "Real-time Dashboard";
export const summary = "Design a real-time metrics dashboard that streams live data to browser clients over WebSocket, materializes frequently-queried aggregates, and handles connection lifecycle.";
export const category = "DevOps";
export const difficulty = 3;
export const keyFocus = "WebSocket Push, Materialized View";
export const content = `# Real-time Dashboard

## Problem statement

Design a real-time metrics dashboard that streams live data to browser clients over WebSocket, materializes frequently-queried aggregates, and handles connection lifecycle.

## Core entities

- \`DashboardSession\` per connected client with subscribed metric list
- \`MetricStreamService\` emitting updated values as they arrive
- \`MaterializedView\` per dashboard widget caching last-computed value
- \`SessionManager\` tracking active WebSocket connections
- \`ThrottlePolicy\` limiting update frequency per metric to avoid UI thrashing

## Key design decisions

- Push model: server pushes metric updates to subscribers — client doesn't poll
- Materialized view: pre-computed widget values served on connect; live deltas pushed after
- Throttle: cap updates to max N/sec per metric; batch intermediate values into latest snapshot

## Interview checklist

1. Client connects; send materialized view snapshot for all subscribed metrics
2. Metric update arrives; check subscriber list; push to relevant sessions
3. Throttle per-metric update rate to N/sec
4. Handle disconnect: remove session; stop pushing
5. Discuss fan-out to thousands of dashboard clients via pub-sub message bus`;
