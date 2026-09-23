export const diagram1 = `
              CQRS & Event Sourcing — Command / Query Split

  Command Path (Write)                          Query Path (Read)
  ┌──────────────────────────┐                  ┌──────────────────────────┐
  │ Client ──► POST /orders  │                  │ Client ──► GET /orders/1 │
  └─────────────┬────────────┘                  └─────────────▲────────────┘
                │                                             │
                ▼                                             │ fast read
  ┌──────────────────────────┐                  ┌─────────────┴────────────┐
  │     Command Handler        │                  │      Query Handler       │
  │  (validate + emit events)  │                  │  (no write DB access)    │
  └─────────────┬────────────┘                  └─────────────▲────────────┘
                │ append-only                               │
                ▼                                           │ projection
  ┌──────────────────────────┐    consume stream   ┌───────┴────────────────┐
  │       Event Store        │ ──────────────────► │  Read Model(s)           │
  │  (Kafka / EventStoreDB)  │   projection worker │  PG replica / ES / cache │
  │  OrderCreated, Paid, ... │                     └──────────────────────────┘
  └──────────────────────────┘`;

export const diagram2 = `
CDC Outbox — avoid dual-write between write DB and read model:
  ┌──────────────┐  1. single TX    ┌─────────────────────────────┐
  │   Command    │ ───────────────► │ Write DB + outbox_events row │
  │   Handler    │                  └──────────────┬──────────────┘
  └──────────────┘                                 │ 2. tail WAL
                                                   ▼
                                        ┌─────────────────────┐
                                        │ CDC relay (Debezium)│
                                        └──────────┬──────────┘
                                                   │ 3. publish
                                                   ▼
                                        ┌─────────────────────┐
                                        │ Kafka topic         │
                                        └──────────┬──────────┘
                                                   │ 4. project
                                                   ▼
                                        ┌─────────────────────┐
                                        │ Elasticsearch / etc.│
                                        └─────────────────────┘`;
