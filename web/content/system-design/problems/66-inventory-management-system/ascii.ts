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
    ┌────▼──────────┐  ┌───▼──────┐             │
    │ Redis Cluster │◄►│PostgreSQL│◄────────────┘
    │ stock cache + │  │(Source   │
    │ flash Lua path│  │ of Truth)│
    │ keys {sku_id} │  └───┬──────┘
    │ one slot/SKU  │      │
    └───────────────┘      │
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
