export const architectureAscii = `
┌──────────────┐    ┌──────────────┐
│  Web Client  │    │  Mobile App  │
└──────┬───────┘    └──────┬───────┘
       │                    │
       └─────────┬──────────┘
                 │
          ┌──────▼───────┐
          │  API Gateway │
          └──────┬───────┘
                 │
          ┌──────▼───────┐
          │  Cart        │
          │  Service     │
          │              │
          │  - CRUD ops  │
          │  - Validation│
          │  - Merge     │
          │  - Promo     │
          └──────┬───────┘
                 │
     ┌───────────┼───────────┐
     │           │           │
┌────▼────┐ ┌───▼────┐ ┌────▼────────┐
│  Redis  │ │ Product│ │ Inventory   │
│ (Cart   │ │ Catalog│ │ Service     │
│  Store) │ │ Service│ │ (Stock      │
│         │ │(prices)│ │  check)     │
└────┬────┘ └────────┘ └─────────────┘
     │
     │ (Async backup for durability)
┌────▼────┐
│PostgreSQL│
│(Cart     │
│ backup / │
│ analytics│
└──────────┘
`;
