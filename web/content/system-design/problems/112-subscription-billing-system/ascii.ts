export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────────────┐
│                             CLIENTS / CHANNELS                                  │
│                                                                                 │
│  ┌──────────────────────────────┐      ┌─────────────────────────────┐          │
│  │ Merchant Dashboard / API     │      │ Customer Checkout / Portal  │          │
│  │ • plans / prices             │      │ • subscribe / plan change   │          │
│  │ • subscriptions / invoices   │      │ • payment method / history  │          │
│  │ • usage / billing views      │      │                             │          │
│  └──────────────┬───────────────┘      └──────────────┬──────────────┘          │
└─────────────────┼─────────────────────────────────────┼─────────────────────────┘
                  │ HTTPS                               │ HTTPS
                  └──────────────────────┬──────────────┘
                                         ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                                      API GATEWAY                                │
│                              Auth • rate limit • idempotency                    │
└──────────────────────────────────────────┬──────────────────────────────────────┘
                                           │
┌──────────────────────────────────────────▼──────────────────────────────────────────────────────────────┐
│                                  SUBSCRIPTION BILLING PLATFORM                                          │
│                                                                                                         │
│  ┌────────────────────┐  ┌─────────────────────┐  ┌───────────────────────┐  ┌──────────────────────┐   │
│  │ Plan & Price       │  │ Subscription        │  │ Invoice & Proration   │  │ Billing Scheduler    │   │
│  │ Catalog            │  │ Lifecycle Manager   │  │ Engine                │  │ • 64 shards          │   │
│  │ • versioned prices │  │ • event sourced     │  │ • price / tax snapshot│  │ • checkpoint cursor  │   │
│  │ • trials / meters  │  │ • optimistic CAS    │  │ • line items          │  │ • fenced epoch       │   │
│  └────────────────────┘  └──────────┬──────────┘  └──────────┬────────────┘  └─────────┬────────────┘   │
│                                     │                        │                         │                │
│  ┌────────────────────┐  ┌──────────▼─────────┐  ┌───────────▼─────────┐  ┌────────────▼───────┐        │
│  │ Dunning & Retry    │  │ Invoice / Payment  │  │ Payment Gateway     │  │ Webhook Delivery   │        │
│  │ • day 0 / 3 / 7 /14│  │ Attempt State      │  │ Adapter             │  │ • HMAC signatures  │        │
│  │ • soft decline only│  │ • pending / unknown│  │ • idempotency key   │  │ • endpoint state   │        │
│  │ • reconcile first  │  │ • one effective    │  │ • rate limits       │  │ • ordered delivery │        │
│  │ • cancel / unpaid  │  │   success per inv. │  │ • status lookup     │  │ • retries / DLQ    │        │
│  └─────────┬──────────┘  │ • duplicate capture│  └───────────┬─────────┘  └────────────┬───────┘        │
│            │             │   → refund / void  │              │                         │                │
│            │             └────────────────────┘              │                         │                │
└────────────┼─────────────────────────────────────────────────┼─────────────────────────┼────────────────┘
             │ billing jobs / durable state                    │ charge request          │ merchant events
             │                                                 │                         │
             ▼                                                 ▼                         ▼
┌──────────────────────────────────────────────┐    ┌──────────────────────────────┐  ┌───────────────────┐
│ PostgreSQL / Durable State                   │    │ External Payment Gateway     │  │ Merchant Callback │
│                                              │    │                              │  │ Endpoints         │
│ • products / prices                          │    │ • authorize / capture        │  │ • verify HMAC     │
│ • subscriptions                              │    │ • payment status lookup      │  │ • dedupe event_id │
│ • invoices + line items                      │    │ • refund / void              │  │ • update ent.     │
│ • payment_attempts + payment_refunds         │    │ • provider webhooks          │  └───────────────────┘
│ • usage records / aggregates                 │    └──────────────┬───────────────┘
│ • subscription_events / invoice_events       │                   │ verified webhook
│ • billing_outbox / API idempotency           │                   ▼
│ • scheduler lease / checkpoint state         │         ┌──────────────────────────────┐
│ • webhook endpoint / delivery state          │         │ Payment Webhook Ingress      │
└────────────────────────┬─────────────────────┘         │                              │   
                         │                               │ verify → dedupe → validate   │
                         │ outbox publisher / CDC        │  → state transition → outbox │
                         │                               └───────────┬────────────┬─────┘     ┌──────────────────────┐
                         │                                           │            │           │  State Transition +  │
                         ▼                                           ▼            └──────────►│     Outbox Write     │
     ┌─────────────────────────────────────────────────────────────────────┐                  └──────────────────────┘
     │                              KAFKA                                  │
     │                                                                     │              
     │  subscription-events      64 partitions, key=subscription_id        │
     │  invoice-events           32 partitions, key=merchant_id*           │
     │  billing-jobs             64 partitions, key=subscription_id        │
     │  merchant-webhook-events  keyed by merchant_id                      │
     │                           endpoint sequence assigned durably        │
     │                                                                     │
     │  Consumers: invoice workers • dunning • entitlements •              │
     │             analytics • accounting • webhook delivery               │
     │                                                                     │
     │  * Repartition invoice events if one dominant merchant becomes      │
     │    a hot Kafka partition.                                           │
     └─────────────────────────────────────────────────────────────────────┘
`;

export const subscriptionStateMachineAscii = `
                              ┌──────────────────────┐
                              │       TRIALING       │
                              │   optional free      │
                              │    trial in progress │
                              └──────────┬───────────┘
                                         │
                                    trial ends
                                         │
                                         ▼
                              ┌──────────────────────┐
                              │  First invoice +     │
                              │  initial payment     │
                              └──────────┬───────────┘
                                         │
                     ┌───────────────────┴───────────────────┐
                     │                                       │
              payment succeeds                        payment fails
                     │                                       │
                     ▼                                       ▼
       ┌──────────────────────────┐          ┌──────────────────────────┐
       │         ACTIVE           │          │        PAST_DUE          │
       │   recurring billing      │          │      dunning active      │
       │   in good standing       │          │     (retry scheduled)    │
       └──┬────────┬────────────┬─┘          └────────────┬─────────────┘
          │        │            │                         │
       ┌──┘        │            │               retry attempts
       │           │            │              (e.g. day 0, 3, 7, 14)
       │           │            │                       │
       │           │            │                ┌──────┴──────────┐
       │           │            │                │                 │
       │           │       payment fails      retry fails          │
       │           │        (renewal,          (try next)          │
       │           │        plan change)         │                 │
       │           │            │                │                 │
       │           │            ▼                │          payment recovers
       │           │      ┌──────────────────┐   │                 │
       │           │      │     PAST_DUE     │◄──┘                 │
       │           │      │  dunning active  │                     │
       │           │      └──────────────────┘                     │
       │           │                                               │
       │           │                                               ▼
       │           │                              ┌──────────────────────────┐
       │           │                              │         ACTIVE           │
       │           │                              │   recurring billing      │
       │           │                              │   in good standing       │
       │           │                              └──────────────────────────┘
       │           │
       │      pause│ 
       │           ▼   
       │  ┌──────────────────────┐
       │  │       PAUSED         │
       │  │  scheduler excludes  │
       │  │      billing         │
       │  └──────────┬───────────┘
       │             │
       │          resume
       │             │
       │             └───────────────────────────► ACTIVE
       │
       │ cancel
       │ (immediate or at period end)
       ▼
┌──────────────────────────┐
│        CANCELED          │
│   no further billing     │
│      (per policy)        │
└──────────────────────────┘


              PAST_DUE
                 │
          max retries exhausted
                 │
                 ▼
       ┌───────────────────────────────┐
       │        POLICY OUTCOME         │
       │                               │
       │  ┌─────────────────────────┐  │
       │  │         UNPAID          │  │
       │  │  payment not recovered  │  │
       │  │  entitlements per policy│  │
       │  └─────────────────────────┘  │
       │                               │
       │  ┌─────────────────────────┐  │
       │  │        CANCELED         │  │
       │  │  terminate per policy   │  │
       │  │    (e.g. after dunning) │  │
       │  └─────────────────────────┘  │
       └───────────────────────────────┘


  Cancellation from ACTIVE:
  • cancel_at_period_end=true keeps service active until current_period_end
  • immediate cancellation ends service now and may trigger a policy based refund

  Pause / resume semantics are explicit product policy. The effective rule and timing remain
  in the event log so future invoices can be audited against the policy that was used.
`;

export const dunningFlowAscii = `
                          ┌──────────────────────────────┐
                          │ Renewal payment fails        │
                          │ attempt marked failed        │
                          └──────────────┬───────────────┘
                                         │
                                         ▼
                          ┌──────────────────────────────┐
                          │ Subscription → PAST_DUE      │
                          │ Create dunning attempt       │
                          └──────────────┬───────────────┘
                                         │
                                         ▼
              ┌────────────────────────────────────────────────────┐
              │ Reconcile pending / unknown prior attempt          │
              │ Never create a new attempt while an earlier one    │
              │ remains unresolved with the Payment Gateway.       │
              └────────────────────────┬───────────────────────────┘
                                       │ resolved / eligible
                                       ▼
                         ┌─────────────────────────────┐
                         │ Is decline retryable?       │
                         └──────────────┬──────────────┘
                                        │
                         ┌──────────────┴───────────────┐
                         │                              │
                    hard decline                   soft decline
                         │                              │
                         ▼                              ▼
                 ┌──────────────┐          ┌──────────────────────────┐
                 │ Skip retry   │          │ Retry schedule           │
                 │ follow policy│          │ Day 0 / 3 / 7 / 14       │
                 └──────┬───────┘          │ configurable per merchant│
                        │                  └───────────┬──────────────┘
                        │                              │ new attempt
                        │                              ▼
                        │                 ┌────────────────────────┐
                        │                 │ New payment attempt    │
                        │                 │ new attempt number     │
                        │                 │ new idempotency key    │
                        │                 └───────────┬────────────┘
                        │                             │
                        │                             ▼
                        │                 ┌────────────────────────┐
                        │                 │ Payment Gateway        │
                        │                 │ charge + async webhook │
                        │                 └───────────┬────────────┘
                        │                             │
                        │                  ┌──────────┴──────────┐
                        │                  │                     │
                        │              succeeded               failed
                        │                  │                     │
                        │                  ▼                     ▼
                        │               ACTIVE             next retry
                        │                                        │
                        └────────────────────────────────────────┤
                                                                 │
                                                                 ▼
                                              ┌──────────────────────────────┐
                                              │ Max retries exhausted        │
                                              │ → CANCELED or UNPAID /       │
                                              │   free tier per policy       │
                                              └──────────────────────────────┘

  Workload assumption: ~3 average retries per failed renewal.
  Default policy exposes four possible retry dates, so a retry may be skipped
  when payment state or decline type makes another charge inappropriate.
`;
