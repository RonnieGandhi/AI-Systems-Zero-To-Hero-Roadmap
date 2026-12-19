export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                             EXTERNAL MONITORING SOURCES                                    │
│                                                                                            │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌───────────────────────────────┐   │
│  │ Prometheus   │  │   Datadog    │  │  CloudWatch  │  │ Custom Monitoring Webhooks    │   │
│  │ Alertmanager │  │   Monitors   │  │    Alarms    │  │           HTTP POST           │   │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────────────┬────────────────┘   │
└─────────┼─────────────────┼─────────────────┼─────────────────────────┼────────────────────┘
          │                 │                 │                         │
          └─────────────────┴─────────────────┴─────────────────────────┘
                                         │ webhooks
                                         ▼
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                               ALERT INGESTION LAYER                                        │
│                                                                                            │
│  ┌────────────────────┐      ┌──────────────────────────────────────────────────────────┐  │
│  │    API Gateway     │─────►│            Alert Ingestion Service                       │  │
│  │                    │      │                                                          │  │
│  │ • Authentication   │      │ 1. Verify integration credentials and replay protection  │  │
│  │ • Rate limiting    │      │ 2. Normalize provider payloads                           │  │
│  │ • Routing          │      │ 3. Advisory Redis dedup lookup                           │  │
│  └────────────────────┘      │ 4. Authoritative PostgreSQL validation                   │  │
│                              │ 5. Persist alert state + outbox atomically               │  │
│                              │ 6. Return HTTP 202 after durable commit                  │  │
│                              └─────────────────────────────┬────────────────────────────┘  │
└────────────────────────────────────────────────────────────┼───────────────────────────────┘
                                                             │
                                                             ▼
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                              DURABLE STATE AND EVENTING                                    │
│                                                                                            │
│  ┌──────────────────────────────────┐       ┌────────────────────────────────────────────┐ │
│  │ PostgreSQL Primary               │       │ Transactional Outbox                       │ │
│  │                                  │       │                                            │ │
│  │ • alerts + incident state        │──────►│ • alert state changes                      │ │
│  │ • alert_events                   │       │ • notification events                      │ │
│  │ • notification_attempts          │       │ • committed atomically with PostgreSQL     │ │
│  │ • escalation policies + versions │       └──────────────────────┬─────────────────────┘ │
│  │ • schedules + assignments        │                              │                       │
│  │ • overrides + maintenance silence│                              │ CDC                   │
│  │ • next_action_at                 │                              ▼                       │
│  │ • audit history                  │                 ┌─────────────────────────┐          │
│  │                                  │                 │      Debezium CDC       │          │
│  │ Authoritative durable state      │                 │ PostgreSQL → Kafka      │          │
│  └───────────────┬──────────────────┘                 └───────────┬─────────────┘          │
│                  │                                                │                        │
│                  │ schedule lookup                                │                        │
│                  ▼                                                ▼                        │
│       ┌────────────────────────┐                    ┌──────────────────────────┐           │
│       │ Redis                  │                    │ Kafka                    │           │
│       │                        │                    │                          │           │
│       │ • Advisory dedup       │                    │ alert-events             │           │
│       │ • Schedule cache       │                    │ grouped-alerts           │           │
│       │ • Timer execution idx  │                    │ urgent-alerts            │           │
│       │                        │                    │ escalation-actions       │           │
│       │ Versioned entries      │                    │ notification-events      │           │
│       │ Rebuilt after loss     │                    │ DLQs for failed events   │           │
│       └────────────────────────┘                    └────────────┬─────────────┘           │
└──────────────────────────────────────────────────────────────────┼─────────────────────────┘
                                                                   │
                                                                   ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                                CORRELATION AND ROUTING                                       │
│                                                                                              │
│  ┌──────────────────────────────────┐       ┌─────────────────────────────────────────────┐  │
│  │ Alert Grouper and Correlator     │       │ Urgent Router                               │  │
│  │                                  │       │                                             │  │
│  │ • Consumes alert-events          │       │ • Consumes P0 / P1 alert-events             │  │
│  │ • P2 / P3 normal lane            │       │ • Bypasses grouping delay                   │  │
│  │ • 30 to 60 sec initial grouping  │       │ • Revalidates authoritative state           │  │
│  │ • 5 min correlation window       │       │ • Preserves idempotency and version checks. │  │
│  │ • Dependency aware correlation   │       │ • Normal correlation continues in parallel. │  │
│  │ • Selects canonical owner alert  │       └─────────────────────┬───────────────────────┘  │
│  └──────────────────┬───────────────┘                             │                          │
│                     │                                             │                          │
│                     ▼                                             ▼                          │
│            ┌─────────────────┐                              ┌─────────────────┐              │
│            │ grouped-alerts  │                              │ urgent-alerts   │              │
│            │ P2 / P3 state   │                              │ P0 / P1 state   │              │
│            └────────┬────────┘                              └────────┬────────┘              │
│                     └─────────────────────┬──────────────────────────┘                       │
│                                           ▼                                                  │
│                                  ┌──────────────────────┐                                    │
│                                  │ Schedule Router      │                                    │
│                                  │                      │                                    │
│                                  │ • Resolve team       │                                    │
│                                  │ • Select versioned   │                                    │
│                                  │   escalation policy  │                                    │
│                                  │ • Resolve active     │                                    │
│                                  │   on call assignment │                                    │
│                                  │ • Apply overrides    │                                    │
│                                  │   and silences       │                                    │
│                                  │ • Revalidate critical│                                    │
│                                  │   pages before route │                                    │
│                                  └──────────┬───────────┘                                    │
└─────────────────────────────────────────────┼────────────────────────────────────────────────┘
                                              │ escalation-actions
                                              ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                               ESCALATION ENGINE                                              │
│                                                                                              │
│  ┌────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ Stateful escalation state machine                                                      │  │
│  │                                                                                        │  │
│  │ TRIGGERED → NOTIFIED_PRIMARY → ACKNOWLEDGED → RESOLVED                                 │  │
│  │      │                               ▲                                                 │  │
│  │      └─ timeout → ESCALATED_SECONDARY┘                                                 │  │
│  │                                                                                        │  │
│  │ • PostgreSQL stores state, policy version, and next_action_at                          │  │
│  │ • Optimistic version checks resolve concurrent ACK races                               │  │
│  │ • Timer execution uses Redis Sorted Set as a fast execution index                      │  │
│  │ • Workers claim due timers with short leases                                           │  │
│  │ • Reconciliation rebuilds Redis timer entries from PostgreSQL after Redis loss         │  │
│  │ • Acknowledgment, resolve, and snooze transitions are idempotent                       │  │
│  └──────────────────────────────────────────┬─────────────────────────────────────────────┘  │
│                                             │ next_action_at                                 │
│                                             ▼                                                │
│                         ┌──────────────────────────────────────────┐                         │
│                         │ Redis Sorted Set                         │                         │
│                         │                                          │                         │
│                         │ escalation_timers                        │                         │
│                         │ score = next_action_at                   │                         │
│                         │ ~100 ms polling target                   │                         │
│                         │ short worker lease                       │                         │
│                         │ execution index only                     │                         │
│                         └────────────────────┬─────────────────────┘                         │
│                                              │ due escalation action                         │
│                                              ▼                                               │
│                         ┌──────────────────────────────────────────┐                         │
│                         │ Notification Router                      │                         │
│                         │                                          │                         │
│                         │ • Persist notification_attempt           │                         │
│                         │ • Stable provider idempotency key        │                         │
│                         │ • Write dispatch event through outbox    │                         │
│                         │ • Retry with backoff / retry topics      │                         │
│                         │ • Circuit breakers + provider failover   │                         │
│                         │                                          │                         │
│                         │ Level 0: Push + SMS, voice at +2 min     │                         │
│                         │ Level 1: Push + SMS + Voice (+5 min)     │                         │
│                         │ Level 2: Voice (+15 min)                 │                         │
│                         │ Level 3: Voice + SMS (+30 min, repeats)  │                         │
│                         └────────────────────┬─────────────────────┘                         │
└──────────────────────────────────────────────┼───────────────────────────────────────────────┘
                                               │
                  ┌────────────────────────────┼────────────────────────────┐
                  │                            │                            │
           ┌──────▼──────┐             ┌───────▼────────────┐       ┌───────▼────────┐
           │ APNs / FCM  │             │ Twilio / Message   │       │ SES / Slack    │
           │ Push        │             │ Bird / Vonage      │       │ Email / Chat   │
           │             │             │ / Sinch            │       │                │
           └──────┬──────┘             │ SMS + Voice        │       └───────┬────────┘
                  │                    └──────────┬─────────┘               │
                  │ provider callbacks            │ provider callbacks      │
                  └───────────────────────────────┼─────────────────────────┘
                                                  │
                                                  ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                         DELIVERY RECONCILIATION AND ANALYTICS                                │
│                                                                                              │
│  ┌──────────────────────────────────┐       ┌────────────────────────────────────────────┐   │
│  │ Provider Callback Handler        │       │ Kafka: notification-events                 │   │
│  │                                  │       │                                            │   │
│  │ • Verify provider callback       │──────►│ • dispatch accepted                        │   │
│  │ • Normalize delivery status      │       │ • delivered / failed                       │   │
│  │ • Update notification_attempt    │       │ • retry outcomes                           │   │
│  │ • Write delivery event + outbox  │       │ • partition key = alert_id                 │   │
│  │   atomically                     │       │ • 32 partitions, RF 3, min ISR 2           │   │
│  └──────────────────┬───────────────┘       └─────────────────┬──────────────────────────┘   │
│                     │                                         │                              │
│                     │ PostgreSQL transaction + CDC            │                              │
│                     ▼                                         ▼                              │
│          ┌────────────────────────┐                  ┌─────────────────────────────┐         │
│          │ PostgreSQL Primary     │                  │ ClickHouse Analytics        │         │
│          │                        │                  │                             │         │
│          │ • delivery state       │                  │ • MTTA / MTTR               │         │
│          │ • immutable alert      │                  │ • alert volume              │         │
│          │   history              │                  │ • escalation rate           │         │
│          │ • transactional outbox │                  │ • provider delivery metrics │         │
│          └────────────────────────┘                  └─────────────────────────────┘         │
│                                                                                              │
│  Analytics sink consumes both alert-events and notification-events for lifecycle reporting   │ 
│  PostgreSQL Standby provides secondary-region failover with replicated alert state and outbox│
│  External synthetic heartbeat probes the paging path independently                           │
│  Kafka DLQs preserve failed events for controlled replay after the root cause is fixed       │
└──────────────────────────────────────────────────────────────────────────────────────────────┘

CORE FLOW:
  External Source → API Gateway → Ingestion → PostgreSQL + Outbox → Debezium → Kafka
  P2/P3 → Grouper / Correlator → grouped-alerts → Schedule Router → Escalation Engine
  P0/P1 → Urgent Router → urgent-alerts → Schedule Router → Escalation Engine
  Escalation Engine → Redis execution index → Notification Router → Providers
  Provider callback → Callback Handler → PostgreSQL + Outbox → CDC → notification-events → Analytics

KEY GUARANTEES:
  • PostgreSQL is authoritative for incident state, schedules, notification attempts, and durable due times.
  • Redis accelerates deduplication, schedule lookups, and timer execution. Redis loss does not lose accepted state.
  • P0/P1 alerts bypass the normal grouping delay while retaining idempotency and state validation.
  • Provider failures are isolated behind durable attempts, retries, circuit breakers, and provider failover.
  • Provider callbacks reconcile delivery state without rewriting immutable alert history.
`;
