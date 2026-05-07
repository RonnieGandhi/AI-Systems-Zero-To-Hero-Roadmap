# Merkle Tree

## What It Is
A hash tree where each parent hash summarizes child data, enabling efficient detection of differences between large datasets.

## Why It Matters in Interviews
Common in anti-entropy synchronization, replication repair, and blockchain-like integrity checks.

## Core Value
- Compare hashes top-down to find divergent subtrees quickly
- Avoid full data transfer when only small parts differ

## Typical Uses
- Replica consistency validation
- Incremental synchronization between nodes
- Data integrity verification across systems

## Trade-offs
- Hash computation/storage overhead
- Tree maintenance complexity during frequent updates

## Common Mistakes
- Rebuilding full trees too often instead of incremental updates
- Ignoring hash collision assumptions and algorithm choice

## Interview Follow-up Questions
- How does Merkle sync reduce network transfer?
- How frequently should trees be rebuilt or checkpointed?
