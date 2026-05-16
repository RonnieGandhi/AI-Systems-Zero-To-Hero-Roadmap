export const architectureAscii = `
┌──────────────┐
│  Merchant    │
│  Application │
└──────┬───────┘
       │ HTTPS (TLS 1.3)
┌──────▼───────┐
│ API Gateway  │  ��� Rate limiting, API key auth, idempotency check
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
│  │  Service │  │  Service (T+1/T+2│  │
│  └────┬─────┘  └─────┬────────────┘  │
│       │              │               │
│  ┌────▼─────┐  ┌─────▼────┐          │
│  │PostgreSQL│  │ Batch    │          │
│  │(Ledger DB│  │ Payout   │          │
│  │ Immutable│  │ System   │          │
│  └──────────┘  └──────────┘          │
└──────────────────────────────────────┘

┌──────────────┐  ┌──────────────┐
│    Kafka     │  │  Webhook     │
│ (Payment     │  │  Delivery    │
│  Events)     │  │  Service     │
└──────────────┘  └──────────────┘
`;
