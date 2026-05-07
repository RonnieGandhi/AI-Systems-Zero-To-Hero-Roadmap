# RAID and Durability Basics

## What It Is
RAID improves local-disk resilience and/or performance by combining multiple drives with striping, mirroring, or parity.

## Why It Matters in Interviews
It tests whether you understand local durability vs system-level durability.

## RAID Quick Guide
- RAID 0: striping, high performance, no redundancy.
- RAID 1: mirroring, good redundancy, lower effective capacity.
- RAID 5/6: parity-based, better capacity efficiency, write penalty.
- RAID 10: striping + mirroring, strong performance and resilience, higher cost.

## Durability Reality
RAID protects against disk failure on a node.
RAID does not replace backups, replication, or disaster recovery.

## Common Mistakes
- Assuming RAID is a backup strategy
- Ignoring rebuild windows and performance degradation during recovery
- Choosing parity RAID for write-heavy low-latency workloads without testing

## Interview Follow-up Questions
- Which RAID level for a write-heavy primary database?
- How do backup and RAID differ in failure coverage?
- What is your recovery plan after multiple disk failures?
