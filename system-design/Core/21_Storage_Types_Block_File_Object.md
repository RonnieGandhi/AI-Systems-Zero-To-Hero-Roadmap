# Storage Types: Block, File, Object

## What It Is
Storage tier choice drives latency, throughput, durability, and cost profile.
- Block storage: raw volumes for databases and low-latency random IO.
- File storage: shared hierarchical filesystem for POSIX-oriented workloads.
- Object storage: immutable blobs with metadata for large-scale durability.

## Why It Matters in Interviews
Interviewers often ask where to store user uploads, DB files, logs, and backups, and why.

## Comparison Snapshot
| Type | Best For | Strength | Limitation |
|---|---|---|---|
| Block | Databases, VM disks | Performance control | Operational overhead |
| File | Shared content, legacy apps | Familiar file semantics | Metadata/scale bottlenecks |
| Object | Media, backups, archives | Massive scale and durability | Higher latency, no in-place update |

## When to Use / When Not to Use
Use object storage for large immutable blobs and archival.
Use block storage for write-heavy database primaries.
Use file storage for shared POSIX-style app data.

## Common Mistakes
- Using object storage for hot transactional random IO
- Ignoring storage lifecycle and retrieval cost policies

## Interview Follow-up Questions
- Which tier holds hot, warm, and cold data?
- How do you estimate storage cost growth?
- What access pattern dominates this workload?
