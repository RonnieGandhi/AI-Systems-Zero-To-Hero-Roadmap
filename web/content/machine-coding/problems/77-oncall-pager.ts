export const title = "On-Call Pager / Escalation System";
export const summary = "Design an on-call escalation system that manages alert routing, escalation policies with timeouts, acknowledgment tracking, and rotation schedules.";
export const category = "DevOps";
export const difficulty = 3;
export const keyFocus = "Escalation State Machine";
export const content = `# On-Call Pager / Escalation System

## Problem statement

Design an on-call escalation system that manages alert routing, escalation policies with timeouts, acknowledgment tracking, and rotation schedules.

## Core entities

- \`Alert\` with severity, source, \`AlertStatus\` (FIRING, ACKNOWLEDGED, RESOLVED)
- \`EscalationPolicy\` with ordered \`EscalationLevel\` list (each with target and timeout)
- \`OnCallSchedule\` with rotation (weekly/daily, primary/secondary on-call engineer)
- \`NotificationDispatcher\` sending pages via PagerDuty/SMS/email per level
- \`AcknowledgmentTracker\` with per-alert \`AtomicBoolean\` and escalation timeout task

## Key design decisions

- Escalation state machine: FIRING → notify level 1 → wait timeout → if not ACK'd → notify level 2 → …
- If any level ACKs, stop escalation and record responder
- Rotation schedule maps a point in time to the on-call engineer; overrides for holidays

## Interview checklist

1. Model \`EscalationPolicy\` with levels and timeouts
2. On alert creation, notify level 1 and schedule escalation timeout task
3. On ACK, cancel pending escalation tasks
4. Query schedule to resolve on-call engineer at current time
5. Discuss deduplication: multiple identical alerts should not fire separate escalations`;
