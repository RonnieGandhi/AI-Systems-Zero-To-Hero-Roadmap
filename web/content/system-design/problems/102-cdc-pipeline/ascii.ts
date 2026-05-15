export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────────┐
│                         SOURCE DATABASES                                   │
│                                                                            │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐   │
│  │ PostgreSQL   │  │ MySQL        │  │ MongoDB      │  │ SQL Server   │   │
│  │ (Primary)    │  │ (Primary)    │  │ (Primary)    │  │ (Primary)    │   │
│  │              │  │              │  │              │  │              │   │
│  │ WAL (Write   │  │ Binlog       │  │ Oplog        │  │ CT / CDC     │   │
│  │ Ahead Log)   │  │ (row-based)  │  │ (change      │  │ Tables       │   │
│  │              │  │              │  │  stream)     │  │              │   │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘   │
│         │                  │                  │                  │          │
│    Logical                Binary             Change            Change      │
│    Replication             Log               Stream            Tracking    │
│    Slot                    Position           Resume            LSN         │
│         │                  │                  │                  │          │
└─────────│──────────────────│──────────────────│──────────────────│──────────┘
          │                  │                  │                  │
┌─────────▼──────────────────▼──────────────────▼──────────────────▼──────────┐
│                    CAPTURE LAYER (Debezium + Kafka Connect)                  │
│                                                                              │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │  Kafka Connect Cluster (Distributed Mode)                              │  │
│  │                                                                        │  │
│  │  ┌────────────────┐  ┌────────────────┐  ┌────────────────┐           │  │
│  │  │ Worker 1       │  │ Worker 2       │  │ Worker 3       │           │  │
│  │  │                │  │                │  │                │           │  │
│  │  │ ┌────────────┐ │  │ ┌────────────┐ │  │ ┌────────────┐ │           │  │
│  │  │ │Debezium PG │ │  │ │Debezium    │ │  │ │Debezium    │ │           │  │
│  │  │ │Connector-1 │ │  │ │MySQL       │ │  │ │MongoDB     │ │           │  │
│  │  │ │            │ │  │ │Connector-1 │ │  │ │Connector-1 │ │           │  │
│  │  │ │- Read WAL  │ │  │ │- Read      │ │  │ │- Read      │ │           │  │
│  │  │ │- Convert   │ │  │ │  binlog    │ │  │ │  oplog     │ │           │  │
│  │  │ │  to change │ │  │ │- Convert   │ │  │ │- Convert   │ │           │  │
│  │  │ │  events    │ │  │ │  to change │ │  │ │  to change │ │           │  │
│  │  │ │- Produce   │ │  │ │  events    │ │  │ │  events    │ │           │  │
│  │  │ │  to Kafka  │ │  │ │- Produce   │ │  │ │- Produce   │ │           │  │
│  │  │ │            │ │  │ │  to Kafka  │ │  │ │  to Kafka  │ │           │  │
│  │  │ └────────────┘ │  │ └────────────┘ │  │ └────────────┘ │           │  │
│  │  │                │  │                │  │                │           │  │
│  │  │ ┌────────────┐ │  │ ┌────────────┐ │  │                │           │  │
│  │  │ │Debezium PG │ │  │ │ES Sink     │ │  │                │           │  │
│  │  │ │Connector-2 │ │  │ │Connector   │ │  │                │           │  │
│  │  │ └────────────┘ │  │ └────────────┘ │  │                │           │  │
│  │  └────────────────┘  └────────────────┘  └────────────────┘           │  │
│  │                                                                        │  │
│  │  Offset storage: Kafka internal topic (__connect_offsets)              │  │
│  │  Config storage: Kafka internal topic (__connect_configs)              │  │
│  │  Status storage: Kafka internal topic (__connect_status)               │  │
│  └────────────────────────────────────────────────────────────────────────┘  │
│                                                                              │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼───────────────────────────────────────┐
│                    STREAMING BACKBONE (Kafka)                                 │
│                                                                              │
│  Topic naming: {server_name}.{schema}.{table_name}                          │
│                                                                              │
│  ┌──────────────────────────────────────────────────────────────────────┐    │
│  │ Kafka Cluster (RF=3, min.ISR=2)                                      │    │
���  │                                                                      │    │
│  │ Topic: pg-server1.public.orders        (partitioned by PK)          │    │
│  │ Topic: pg-server1.public.users         (partitioned by PK)          │    │
│  │ Topic: mysql-server2.ecommerce.products                             │    │
│  │ Topic: mongo-server3.analytics.events                               │    │
│  │ ...                                                                  │    │
│  │                                                                      │    │
│  │ Schema Registry (Confluent):                                         │    │
│  │ - Stores Avro/Protobuf schemas per topic                            │    │
│  │ - Backward compatibility check on schema change                     │    │
│  │ - Schema ID embedded in each message → compact serialization        │    │
│  └──────────────────────────────────────────────────────────────────────┘    │
│                                                                              │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │
┌──────────────────────────────────────▼───────────────────────────────────────┐
│                    CONSUME & PROCESS LAYER                                    │
│                                                                              │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐     │
│  │ Flink Job    │  │ ES Sink      │  │ S3 Sink      │  │ Redis Cache  │     │
│  │ (Stream      │  │ Connector    │  │ Connector    │  │ Invalidator  │     │
│  │ Processing)  │  │              │  │              │  │              │     │
│  │              │  │ - Index into │  │ - Write      │  │ - On change  │     │
│  │ - Aggregate  │  │   ES for     │  │   Parquet    │  │   event →    │     │
│  │ - Enrich     │  │   search     │  │   to S3 for  │  │   DEL key    │     │
│  │ - Alert      │  │ - Upsert by  │  │   data lake  │  │   from Redis │     │
│  │ - Real-time  │  │   doc ID     │  │ - Partitioned│  │ - Cache-     │     │
│  │   analytics  │  │              │  │   by date    │  │   aside      │     │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘     │
│                                                                              │
│  ┌──────────────┐  ┌──────────────┐                                          │
│  │ ClickHouse   │  │ Downstream   │                                          │
│  │ Materialized │  │ Microservice │                                          │
│  │ View         │  │ (consume &   │                                          │
│  │              │  │  react)      │                                          │
│  └──────────────┘  └──────────────┘                                          │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
`;
