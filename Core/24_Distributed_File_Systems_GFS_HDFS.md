# Distributed File Systems: GFS and HDFS

## What It Is
Distributed file systems split large files into chunks/blocks across many machines with replicated metadata and data placement policies.

## Why It Matters in Interviews
These systems underpin analytics/data platforms and large-scale storage pipelines. Interviewers use them to test your understanding of fault tolerance, throughput, and metadata scaling.

## Shared Architecture Pattern
- NameNode/Master: metadata and namespace management
- DataNodes/ChunkServers: block storage and replication
- Clients: request metadata, then read/write directly to data nodes

## GFS/HDFS Design Principles
- Optimize for large sequential reads/writes
- Use replication for fault tolerance
- Accept eventual repair workflows over expensive strict guarantees
- Prefer moving compute to data (batch processing locality)

## When to Use / When Not to Use
Use DFS when:
- Dataset size is huge and file-like access dominates
- Batch analytics and throughput are priority
- Failure is common and must be tolerated automatically

Avoid for:
- Small, high-QPS transactional random writes
- Low-latency key-value access workloads

## Key Trade-offs
| Choice | Benefit | Cost |
|---|---|---|
| Larger block size | Better sequential throughput | Less efficient for small files |
| Higher replication | Better durability/availability | More storage/network cost |
| Centralized metadata | Simpler coordination | Potential metadata bottleneck |

## Common Mistakes
- Ignoring small-file metadata explosion
- Assuming DFS is a replacement for OLTP databases
- No rebalance strategy for skewed node utilization

## Interview Follow-up Questions
- How does the system recover when a data node fails?
- How do you avoid NameNode becoming a bottleneck?
- Why are append-heavy workloads favored over random updates?
- How would you store billions of tiny files efficiently?
