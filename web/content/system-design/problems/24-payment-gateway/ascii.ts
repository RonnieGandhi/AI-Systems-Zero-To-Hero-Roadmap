export const architectureAscii = `
┌──────────────────────┐
│ Merchant Application │
│                      │
│ Client-side card     │
│ tokenization →       │
│ opaque token         │
└────────┬─────────────┘
         │ HTTPS / TLS 1.3
         ▼
┌───────────────────────┐        ┌────────────────────┐
│      API Gateway      │        │ Tokenization       │
│ • API key auth        │        │ Boundary           │
│ • Rate limiting       │        │ • PSP hosted       │
│ • Idempotency check   │        │ • or PCI vault     │
└──────┬────────────────┘        └────────────────────┘
       │
       ▼
┌──────────────────────────┐
│   Payment Orchestrator   │
│                          │
│ • Payment state machine  │
│ • Authorize / capture    │
│ • Refund / void          │
│ • Durable DB transitions │
└──────┬─────────┬─────────┘
       │         │
       │         ▼
       │   ┌───────────────┐
       │   │ Fraud Engine  │
       │   │ • Rules       │
       │   │ • ML scoring  │
       │   │ • 3DS step-up │
       │   └──────┬────────┘
       │          │ approved
       │          ▼
       │   ┌────────────────┐
       │   │ PSP Router     │
       │   │ • Smart route  │
       │   │ • Circuit      │
       │   │   breaker      │
       │   │ • Safe failover│
       │   └──────┬─────────┘
       │          │
       │          ▼
       │   ┌──────────────────────────────────┐
       │   │ PSP Adapters → External PSPs     │
       │   │ Stripe / Adyen / other PSPs      │
       │   │ Card network / issuer via PSP    │
       │   │ Provider idempotency keys        │
       │   └──────────┬───────────────────────┘
       │              │
       │              ├──────── webhooks ─────────────┐
       │              │                               │
       │              │                               ▼
       │              │                     ┌────────────────────┐
       │              │                     │ Webhook Ingestion  │
       │              │                     │ • Verify signature │
       │              │                     │ • Deduplicate      │
       │              │                     │ • Resolve outcome  │
       │              │                     └─────────┬──────────┘
       │              │                               │
       │              │                               └──────► Payment Orchestrator
       │              │
       │              └──── settlement files ───────► Settlement / Reconciliation
       │
       └─────────────────────┐
                             ▼
┌──────────────────────────────────────────────────────────────┐
│ PostgreSQL                                                   │
│                                                              │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────────┐   │
│  │ Payments /   │  │ Double Entry │  │ Audit Log         │   │
│  │ Idempotency  │  │ Ledger       │  │ Immutable history │   │
│  └──────────────┘  └──────────────┘  └───────────────────┘   │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │ Payment Outbox                                         │  │
│  │ Same transaction as payment + ledger + audit updates   │  │
│  └───────────────────────────┬────────────────────────────┘  │
└──────────────────────────────┼───────────────────────────────┘
                               │ committed events
                               ▼
                         ┌────────────────────────┐
                         │         Kafka          │
                         │ • payment-events       │
                         │ • webhook-delivery     │
                         │ • settlement-events    │
                         └───────────┬────────────┘
                                     │
              ┌──────────────────────┼──────────────────────┐
              │                      │                      │
              ▼                      ▼                      ▼
      ┌──────────────┐      ┌────────────────┐      ┌─────────────────┐
      │ Webhook      │      │ Merchant       │      │ Reconciliation  │
      │ Delivery     │      │ Dashboard      │      │ / Analytics     │
      │ Service      │      │ Indexer        │      │ Consumers       │
      │ • signed     │      │                │      │ • settlement    │
      │   callbacks  │      │                │      │ • reporting     │
      │ • retry      │      │                │      │ • replay        │
      └──────┬───────┘      └────────────────┘      └───────┬─────────┘
             │                                              │
             │ POST signed events                           ▼
             ▼                                       ┌──────────────────┐
      ┌───────────────┐                              │ Settlement /     │
      │ Merchant      │                              │ Payout Service   │
      │ Callback URL  │                              │ • PSP files      │
      └───────────────┘                              │ • T+1 / T+2      │
                                                     │ • reconciliation │
                                                     └────────┬─────────┘
                                                              │
                                                              ▼
                                                       PostgreSQL Ledger
`;

export const stateMachineAscii = `
                           ┌──────────────┐
                           │   CREATED    │
                           │ request seen │
                           └──────┬───────┘
                                  │ validate + fraud
                                  ▼
                           ┌──────────────┐
                           │  VALIDATED   │
                           │ risk passed  │
                           └──────┬───────┘
                                  │
                reject / decline │ authorize
                         ┌────────┴────────┐
                         ▼                 ▼
                  ┌──────────┐     ┌──────────────┐
                  │  FAILED  │     │ AUTHORIZED   │
                  │ terminal │     │ funds held   │
                  └───┬──────┘     └──┬──┬──┬──┬──┘
                      │               │  │  │  │
                      ▼               │  │  │  └──── provider outcome unknown
                    void              │  │  │         │
                                      │  │  │         ▼
                                      │  │  │   ┌───────────────┐
                                      │  │  │   │    PENDING    │
                                      │  │  │   │ PSP status    │
                                      │  │  │   │ reconciliation│
                                      │  │  │   └──────────┬────┘
                                      │  │  │              │
                                      │  │  │     ┌────────┼────────┐
                                      │  │  │     ▼        ▼        ▼
                                      │  │  │ AUTHORIZED CAPTURED FAILED
                                      │  │  │
                                      │  │  └─ capture intent unresolved
                                      │  │             ▼
                                      │  │      ┌──────────────────┐
                                      │  │      │ PENDING_CAPTURE  │
                                      │  │      │ safe retry /     │
                                      │  │      │ reconciliation   │
                                      │  │      └───────┬──────────┘
                                      │  │              │
                                      │  │        ┌─────┼──────┐
                                      │  │        ▼     ▼      ▼
                                      │  │   CAPTURED PARTIAL FAILED
                                      │  │
                                      │  └─ partial capture
                                      │              ▼
                                      │      ┌──────────────────┐
                                      │      │PARTIALLY_CAPTURED│
                                      │      └──────┬───────────┘
                                      │             │
                                      │             ├──── remaining capture ───► CAPTURED
                                      │             └──── finalize partial ────► SETTLED
                                      │
                                      └─ full capture
                                                  ▼
                                             ┌──────────┐
                                             │ CAPTURED │
                                             └────┬─────┘
                                                  │ settlement
                                                  ▼
                                             ┌────────────┐
                                             │  SETTLED   │
                                             └─────┬──────┘
                                                   │
                        ┌──────────────────────────┴──────────────────────────┐
                        │                                                     │
                  full / partial refund                                chargeback
                        │                                                     │
                        ▼                                                     ▼
                ┌──────────────────┐                                  ┌─────────────┐
                │PARTIALLY_REFUNDED│                                  │   REVERSED  │
                └────────┬─────────┘                                  └─────────────┘
                         │ remaining refund
                         ▼
                   ┌──────────┐
                   │ REFUNDED │
                   └──────────┘

Terminal states: FAILED, VOIDED, REFUNDED, REVERSED
`;
