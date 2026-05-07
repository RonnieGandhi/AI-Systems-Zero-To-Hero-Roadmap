# Kafka Architecture and Guarantees

## What It Is
Kafka is a distributed commit-log platform for high-throughput event streaming. Data is stored in partitioned, replicated logs consumed via offsets.

## Why It Matters in Interviews
Kafka is a standard answer for durable event pipelines, asynchronous integration, and stream processing foundations.

## Core Building Blocks
- Topics and partitions
- Producers and consumers
- Consumer groups
- Brokers and replication
- Offsets and retention

## Guarantees and Semantics
- Ordering is partition-scoped.
- Durability depends on replication and acknowledgment settings.
- Delivery semantics vary by producer/consumer configuration.

## Design Trade-offs
- More partitions improve parallelism but increase metadata/coordination overhead.
- Stronger durability configs increase write latency.

## Common Mistakes
- Assuming global ordering across partitions
- Poor partition key causing skew/hot partitions
- Ignoring consumer lag and rebalance impacts

## Interview Follow-up Questions
- How would you choose partition key?
- How do you scale consumers safely?
- How do you handle duplicate processing?
