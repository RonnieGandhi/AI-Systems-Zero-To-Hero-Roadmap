# Sharding and Partitioning

## What It Is
Partitioning divides data into smaller subsets. Sharding distributes those subsets across independent nodes or clusters.

## Why It Matters in Interviews
When throughput or dataset size exceeds single-node limits, this is a standard scaling move.

## Partitioning Strategies
- Range-based: simple for ordered scans, hotspot risk.
- Hash-based: good distribution, weak range query locality.
- Directory-based: flexible mapping table, extra metadata dependency.

## Shard Key Selection
Choose keys with:
- High cardinality
- Even traffic distribution
- Alignment with common query access paths

## Operational Concerns
- Rebalancing and resharding workflows
- Cross-shard queries and joins
- Multi-shard transactions and consistency

## Common Mistakes
- Low-cardinality shard key
- No hot partition detection
- No migration/cutover runbook

## Interview Follow-up Questions
- Which shard key would you choose and why?
- How do you reshard without downtime?
- How do you handle cross-shard aggregations?
