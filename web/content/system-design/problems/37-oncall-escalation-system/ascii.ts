export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│              Alert Sources (External Monitoring Systems)              │
│                                                                       │
│  ┌───────────┐  ┌───────────┐  ┌───────────┐  ┌──────────────────┐  │
│  │Prometheus │  │ Datadog   │  │CloudWatch │  │Custom Webhooks   │  │
│  │AlertMgr   │  │ Monitors  │  │ Alarms    │  │(HTTP POST)       │  │
│  └─────┬─────┘  └─────┬─────┘  └─────┬─────┘  └────────┬─────────┘  │
└────────┼───────────────┼───────────────┼─────────────────┼────────────┘
         │  webhook      │  webhook      │  webhook        │
         ▼               ▼               ▼                 ▼
┌──────────────────────────────────────────────────────────────────────┐
│                    Alert Ingestion Service                            │
│  (Stateless, auto-scaled, behind API Gateway)                        │
│                                                                       │
│  1. Authenticate source (API key per integration)                    │
│  2. Normalize to internal schema (different sources have             │
│     different formats: Prometheus labels, Datadog tags, etc.)         │
│  3. Dedup check: SETNX alert:dedup:{dedup_key} (Redis, TTL=24h)    │
│     If exists → merge into existing alert (increment occurrence count)│
│  4. Persist to PostgreSQL (status='triggered')                       │
│  5. Publish to Kafka topic: "alert-events"                           │
└──────────────────────────────┬───────────────────────────────────────┘
                               │
                        ┌──────▼──────┐
                        │    Kafka    │
                        │alert-events │
                        └──────┬──────┘
                               │
              ┌────────────────┼─────────────────┐
              │                │                  │
     ┌────────▼────────┐ ┌────▼──────────┐ ┌─────▼───────────┐
     │  Alert Grouper  │ │  Alert Router │ │ Analytics       │
     │  & Correlator   │ │               │ │ Consumer        │
     │                 │ │  1. Lookup    │ │                 │
     │  Group by:      │ │     team by   │ │  Write to       │
     │  • alert_name   │ │     service   │ │  ClickHouse     │
     │  • labels       │ │     routing   │ │  for reporting  │
     │  • 5-min window │ │     rules     │ │                 │
     │                 │ │  2. Lookup    │ │  MTTA, MTTR,    │
     │  If grouped:    │ │     on-call   │ │  alert volume,  │
     │  → merge into   │ │     schedule  │ │  escalation     │
     │    one incident │ │  3. Find who  │ │  rate            │
     │                 │ │     to page   │ │                 │
     └────────┬────────┘ └────┬──────────┘ └─────────────────┘
              │               │
              └───────┬───────┘
                      │
         ┌────────────▼────────────────────────────────────┐
         │           Escalation Engine                      │
         │  (Stateful — distributed across N instances     │
         │   with leader election per alert)                │
         │                                                  │
         │  State Machine per alert:                        │
         │  ┌──────────┐  timeout  ┌───────────┐           │
         │  │TRIGGERED │──────────▶│ ESCALATED │           │
         │  │(Level 0) │  5 min    │ (Level 1) │           │
         │  └────┬─────┘           └─────┬─────┘           │
         │       │ ACK                    │ ACK             │
         │  ┌────▼─────┐           ┌─────▼─────┐           │
         │  │  ACKED   │           │  ACKED    │           │
         │  └────┬─────┘           └─────┬─────┘           │
         │       │ resolve                │ resolve         │
         │  ┌────▼─────┐           ┌─────▼─────┐           │
         │  │ RESOLVED │           │ RESOLVED  │           │
         │  └──────────┘           └───────────┘           │
         │                                                  │
         │  Timer backing: Redis Sorted Set                 │
         │  ZADD escalation_timers {fire_epoch} {alert:lvl} │
         └─────────────────┬────────────────────────────────┘
                           │
              ┌────────────▼────────────────────┐
              │     Notification Router          │
              │                                  │
              │  Route by channel + priority:    │
              │  ┌───────────────────────────┐   │
              │  │ Push (APNs/FCM)  ← first  │   │
              │  │ SMS (Twilio)     ← backup │   │
              │  │ Phone Call (Twilio Voice)  │   │
              │  │ Email (SES)     ← non-urg.│   │
              │  │ Slack (@channel) ← team   │   │
              │  └───────────────────────────┘   │
              │                                  │
              │  Multi-channel strategy:         │
              │  Level 0: push + SMS             │
              │  Level 1: push + SMS + call      │
              │  Level 2: call (must confirm)     │
              │  Level 3: call + SMS + email      │
              └────────────────┬─────────────────┘
                               │
              ┌────────────────▼────────────────┐
              │      PostgreSQL (Primary)       │
              │                                  │
              │  • alerts table                  │
              │  • escalation_policies           │
              │  • on_call_schedules             │
              │  • notification_log              │
              │  • incidents                     │
              │  • audit_trail (immutable)       │
              └────────────────┬────────────────┘
                               │ sync replication
              ┌────────────────▼────────────────┐
              │   PostgreSQL (Standby — DR)      │
              │   Multi-region for 99.999%       │
              └─────────────────────────────────┘
`;
