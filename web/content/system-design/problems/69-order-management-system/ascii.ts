export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    ORDER PLACEMENT (SAGA ORCHESTRATION)                │
│                                                                        │
│  Client ──> API Gateway ──> Order Service (Saga Orchestrator)          │
│                                │                                       │
│         Step 1                Step 2              Step 3               │
│    ┌─────▼──────┐       ┌──────▼───────┐    ┌──────▼───────┐           │
│    │ Create     │       │ Inventory    │    │ Payment      │           │
│    │ Order      │       │ Service      │    │ Service      │           │
│    │ (status =  │       │ (reserve     │    │ (authorize   │           │
│    │  PLACED)   │       │  stock at    │    │  + capture   │           │
│    │            │       │  selected    │    │  payment)    │           │
│    │ PostgreSQL │       │  warehouse)  │    │              │           │
│    └─────┬──────┘       └──────┬───────┘    └──────┼───────┘           │
│          │                     │                   │                   │
│          │              On failure:           On failure:              │
│          │              → cancel order        → release inventory      │
│          │              (compensate)          → cancel order           │
│          │                                    (compensate)             │
│          │                                                             │
│    Step 4 (on success)                                                 │
│    ┌─────▼──────┐                                                      │
│    │ Order      │                                                      │
│    │ Confirmed  │                                                      │
│    │ (status =  │                                                      │
│    │ CONFIRMED) │                                                      │
│    └─────┬──────┘                                                      │
│          │                                                             │
│    ┌─────▼──────┐                                                      │
│    │   Kafka    │  (order-events topic)                                │
│    └──────┬─────┘                                                      │
│           │                                                            │
│    ┌──────┼─────────┬──────────┬───────────┬───────────┐               │
│    │      │         │          │           │           │               │
│ ┌──▼───┐ ┌▼──────┐ ┌▼───────┐ ┌▼────────┐ ┌▼────────┐ ┌▼────────┐      │
│ │Notif │ │Invoice│ │Shipping│ │Analytics│ │Search   │ │Recommend│      │
│ │Svc   │ │Svc    │ │Svc     │ │(Click-  │ │Index    │ │ation    │      │
│ │(email│ │(PDF   │ │(create │ │ House)  │ │(ES:     │ │Engine   │      │
│ │ SMS, │ │ gen + │ │ label, │ │         │ │ order   │ │(bought  │      │
│ │ push)│ │ S3)   │ │ assign │ │         │ │ search) │ │ together│      │
│ └──────┘ └───────┘ │ carrier│ └─────────┘ └─────────┘ └─────────┘      │
│                    └────────┘                                          │
│                         │                                              │
│                   ┌─────▼──────┐                                       │
│                   │ Carrier    │                                       │
│                   │ Integration│                                       │
│                   │ (FedEx,UPS,│                                       │
│                   │  USPS API  │                                       │
│                   │  webhooks  │                                       │
│                   │  for       │                                       │
│                   │  tracking) │                                       │
│                   └─────┬──────┘                                       │ 
│                         │                                              │
│                   ┌─────▼──────┐                                       │
│                   │ Tracking   │                                       │
│                   │ Service    │                                       │
│                   │ (poll      │                                       │
│                   │  carrier   │                                       │
│                   │  API every │                                       │
│                   │  30 min +  │                                       │
│                   │  webhook)  │                                       │
│                   └────────────┘                                       │
│                                                                        │
│  DATA STORES:                                                          │
│  ┌─────────────┐  ┌────────┐  ┌────────┐  ┌───────────┐  ┌──────────┐  │
│  │ PostgreSQL  │  │ Redis  │  │ Kafka  │  │ Elastic-  │  │ S3       │  │
│  │ (orders,    │  │ (order │  │ (order │  │ search    │  │ (invoices│  │
│  │  items,     │  │  status│  │  events│  │ (order    │  │  return  │  │
│  │  shipments, │  │  cache,│  │  ship- │  │  search   │  │  labels) │  │
│  │  state_log, │  │  idemp-│  │  ment  │  │  for CS   │  │          │  │
│  │  returns)   │  │  otency│  │  events│  │  dashboard│  │          │  │
│  └─────────────┘  └────────┘  └────────┘  └───────────┘  └──────────┘  │
└────────────────────────────────────────────────────────────────────────┘
`;
