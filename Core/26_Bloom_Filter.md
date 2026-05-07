# Bloom Filter

## What It Is
A probabilistic data structure for membership checks.
- Returns "definitely not present" or "possibly present"
- No false negatives, but possible false positives

## Why It Matters in Interviews
Useful for reducing expensive negative lookups in caches, DBs, and search systems.

## Typical Uses
- Pre-filter keys before DB queries
- Guard against cache penetration for missing keys
- Compact membership checks at scale

## Trade-offs
- Lower false-positive rates need more bits/hash functions
- Cannot delete safely in standard Bloom filters (counting Bloom is a variant)

## Common Mistakes
- Treating a positive result as definite existence
- Not tuning bit array size for expected cardinality

## Interview Follow-up Questions
- How do you choose size and hash count?
- What false-positive rate is acceptable for this system?
