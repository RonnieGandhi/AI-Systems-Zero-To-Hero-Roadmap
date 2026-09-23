export const diagram1 = `                            Polyglot Persistence Architecture

                         ┌────────────────────────────────────────┐
                         │              API Gateway               │
                         └───────────────────┬────────────────────┘
                                             │
             ┌───────────────────────────────┼───────────────────────────────┐
             ▼ (ACID writes)                 ▼ (KV cache)                    ▼ (wide-column)
    ┌─────────────────┐             ┌─────────────────┐             ┌─────────────────┐
    │  PostgreSQL     │             │   Redis Fleet   │             │  Cassandra      │
    │  Users, Orders, │             │  Sessions,      │             │  Chat logs,     │
    │  Ledgers        │             │  Rate limits    │             │  Timelines      │
    └────────┬────────┘             └─────────────────┘             └─────────────────┘
             │
             ▼ CDC (Debezium / outbox)
    ┌─────────────────┐             ┌─────────────────┐
    │   Kafka Topic   │────────────►│  Elasticsearch  │
    │  change events  │   index     │  Product search │
    └─────────────────┘             └─────────────────┘`;
