export const architectureAscii = `
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  E-Commerce  │     │  Marketplace │     │  POS / Store │
│  Website     │     │  Channels    │     │  System      │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │
       └────────────────────┼────────────────────┘
                            │
                     ┌──────▼───────┐
                     │  API Gateway │
                     └──────┬───────┘
                            │
         ┌──────────────────┼──────────────────┐
         │                  │                  │
  ┌──────▼──────┐   ┌───────▼─────┐   ┌────────▼────────┐
  │  Stock      │   │ Reservation │   │  Channel Sync   │
  │  Query      │   │ Service     │   │  Service        │
  │  Service    │   │ (Reserve /  │   │  (Publish avail │
  │  (Read)     │   │  Confirm /  │   │   to all        │
  │             │   │  Release)   │   │   channels)     │
  └──────┬──────┘   └──────┬──────┘   └─────────┬───────┘
         │                 │                    │
    ┌────▼────┐      ┌─────▼─────┐              │
    │  Redis  │      │ PostgreSQL│◄─────────────┘
    │ (Stock  │◄────►│ (Source   │
    │  Cache) │      │  of Truth)│
    └─────────┘      └─────┬─────┘
                           │
                    ┌──────▼───────┐
                    │    Kafka     │
                    │ (Stock change│
                    │  events)     │
                    └──────┬───────┘
                           │
         ┌─────────────────┼─────────────────┐
         │                 │                 │
  ┌──────▼──────┐  ┌───────▼─────┐  ┌────────▼────────┐
  │ Replenish-  │  │  Audit Log  │  │  Analytics /    │
  │ ment Alert  │  │  Writer     │  │  Forecasting    │
  │ Service     │  │ (ClickHouse)│  │  Service        │
  └─────────────┘  └─────────────┘  └─────────────────┘
`;
