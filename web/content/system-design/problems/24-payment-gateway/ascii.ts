export const architectureAscii = `
┌──────────────┐
│  Merchant    │
│  Application │
└──────┬───────┘
       │ HTTPS (TLS 1.3)
┌──────▼───────┐
│ API Gateway  │  ← Rate limiting, API key auth, idempotency check
└──────┬───────┘
       │
┌──────▼───────────────────────────────────┐
│            Payment Service               │
│  ┌──────────┐  ┌──────────┐  ┌─────────┐ │
│  │ Payment  │  │  Fraud   │  │ Routing │ │
│  │ Orchestr.│  │  Engine  │  │ Engine  │ │
│  └────┬─────┘  └─────┬────┘  └────┬────┘ │
│       │              │            │      │
└───────┼──────────────┼────────────┼──────┘
        │              │            │
┌───────▼──────┐       │       ┌────▼────────┐
│  Tokenization│       │       │  Payment    │
│  Service     │       │       │  Processor  │
│  (Vault)     │       │       │  Connector  │
└──────────────┘       │       └──────┬──────┘
                       │              │
                ┌──────▼──────┐       │
                │  Risk &     │  ┌────▼──────────────┐
                │  Fraud DB   │  │ External PSPs     │
                └─────────────┘  │ (Visa, MC, Stripe │
                                 │  Adyen, PayPal)   │
                                 └───────────────────┘
        │
┌───────▼──────────────────────────────┐
│         Ledger & Settlement          │
│  ┌──────────┐  ┌──────────────────┐  │
│  │  Ledger  │  │  Settlement      │  │
│  │  Service │  │  Service T+1/T+2 │  │
│  └────┬─────┘  └─────┬────────────┘  │
│       │              │               │
│  ┌────▼─────┐  ┌─────▼────┐          │
│  │PostgreSQL│  │ Batch    │          │
│  │(Ledger DB│  │ Payout   │          │
│  │ Immutable│  │ System   │          │
│  └──────────┘  └──────────┘          │
└──────────────┬───────────────────────┘
               │
        ┌──────▼───────┐
        │    Kafka     │  ← payment-events, settlement-events
        └──────┬───────┘
               │
    ┌──────────┼──────────┐
    │          │          │
┌───▼────┐ ┌───▼────┐ ┌───▼──────────┐
│Webhook │ │Ledger  │ │Reconciliation│
│Delivery│ │consumer│ │ / Analytics  │
│Service │ │        │ │  consumer    │
└───┬────┘ └────────┘ └──────────────┘
    │ POST signed events to merchant callback URLs
    ▼
 Merchant servers
`;

export const stateMachineAscii = `
                    ┌───────────┐
                    │  CREATED  │  ← Merchant submits payment request
                    └─────┬─────┘
                          │ fraud check
                    ┌─────▼─────┐
               ┌────│ VALIDATED │  ← Fraud engine approves
               │    └─────┬─────┘
               │          │ send to PSP
     ┌─────────▼──┐  ┌────▼──────┐
     │  REJECTED  │  │AUTHORIZED │  ← Card network approves, funds held
     │ (fraud/    │  └─────┬─────┘
     │  declined) │        │ capture (immediate or later)
     └────────────┘  ┌─────▼─────┐
                     │ CAPTURED  │  ← Funds transferred
                     └─────┬─────┘
                           │
                     ┌─────▼─────┐
                     │ SETTLED   │  ← Funds in merchant's account
                     └─────┬─────┘
                           │ (optional)
                     ┌─────▼─────┐
                     │ REFUNDED  │  ← Full or partial refund
                     └───────────┘
`;
