export const diagram1 = `                                 Polyglot Persistence Architecture
                                 
                         ┌────────────────────────────────────────┐
                         │              API Gateway               │
                         └───────────────────┬────────────────────┘
                                             │
             ┌───────────────────────────────┼───────────────────────────────┐
             ▼ (Transactional)               ▼ (NoSQL Key-Value)             ▼ (Wide-Column)
    ┌─────────────────┐             ┌─────────────────┐             ┌─────────────────┐
    │  PostgreSQL DB  │             │   Redis Fleet   │             │  Cassandra DB   │
    │  User Profiles, │             │  Session Cache, │             │  Chat History,  │
    │  Orders, Ledgers│             │  Rate Limiter   │             │  Timeline Logs  │
    └─────────────────┘             └─────────────────┘             └─────────────────┘
             │                                                               │
             ▼ (Change Data Capture)                                         ▼ (Analytical Logs)
    ┌─────────────────┐                                             ┌─────────────────┐
    │   Kafka Topic   │────────────────────────►───────────────────►│  Elasticsearch  │
    │  CDC Log Stream │                                             │  Product Search │
    └─────────────────┘                                             └─────────────────┘`;
