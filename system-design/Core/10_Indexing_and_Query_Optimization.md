# Indexing and Query Optimization

## What It Is
Indexes provide alternate access paths to data to reduce scan cost. Query optimization selects efficient execution plans based on statistics, index availability, and predicates.

## Why It Matters in Interviews
Many systems fail due to slow queries, not lack of compute. Interviewers expect indexing to be part of scaling discussions.

## Indexing Basics
- B-tree indexes: general-purpose lookups and ranges.
- Hash indexes: point lookups.
- Composite indexes: efficient for ordered multi-column predicates.
- Covering indexes: avoid table lookups for selected columns.

## Optimization Levers
- Reduce full scans with selective predicates.
- Match index order to query filter and sort.
- Limit result sets and paginate safely.
- Avoid N+1 access patterns.

## Trade-offs
- More indexes improve reads but hurt writes and storage.
- Wrong index order may be ignored by optimizer.

## Common Mistakes
- Adding indexes without workload analysis
- Using OFFSET pagination at massive scale
- Ignoring query plans and statistics drift

## Interview Follow-up Questions
- Which index would you add first for this query shape?
- How do you handle top-k sorted results efficiently?
- What metrics indicate index effectiveness?
