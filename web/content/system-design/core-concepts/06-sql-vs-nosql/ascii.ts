export const diagram1 = `├── Postgres: User profiles, orders, payments (ACID source of truth)
├── Redis: Session cache, rate limiting, feed cache, feature flags
├── Elasticsearch: Product search, full-text query
├── Cassandra: Message history, timeline storage, time-series events
├── S3: User uploads, media, backups
└── Kafka: Event queue, CDC pipeline, async integration boundary`;

