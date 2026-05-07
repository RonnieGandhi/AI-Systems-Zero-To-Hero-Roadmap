# Back-of-the-Envelope Estimation

## What It Is
Back-of-the-envelope estimation is a quick way to size traffic, storage, bandwidth, and compute before drawing architecture. In interviews, it proves you can reason from first principles instead of guessing tools.

## Why It Matters in Interviews
Interviewers want evidence that you can connect product requirements to system limits:
- Can this design handle peak QPS?
- How much data do we store in a month?
- Where will latency budget be consumed?

A good estimate does not need exact numbers. It needs clear assumptions and consistent math.

## When to Use / When Not to Use
Use when:
- Starting a new design question
- Comparing two architecture options
- Defending capacity choices (cache size, shard count, partition count)

Do not over-invest when:
- The interviewer already fixed scale constraints
- You are deep in component trade-offs and time is limited

## Practical Framework
1. Pick scale assumptions: DAU, requests per user, read/write ratio, object size.
2. Convert to QPS:
   - Average QPS = requests per day / 86,400
   - Peak QPS = average QPS * peak factor (often 3x to 10x)
3. Estimate storage:
   - Daily storage = writes/day * bytes per write
   - Monthly/yearly storage with replication factor
4. Estimate bandwidth:
   - Ingress/egress = QPS * payload size
5. Apply headroom (usually 30% to 50%).

## Key Trade-offs
| Choice | Benefit | Cost |
|---|---|---|
| Higher replication factor | Reliability, read scaling | More storage + network |
| Larger cache footprint | Lower read latency | Higher memory cost |
| More shards | Better write scalability | More operational complexity |

## Worked Mini Example
Assume 10M DAU, each makes 20 feed reads/day.
- Reads/day = 200M
- Average QPS = 200M / 86,400 ~= 2,315
- Peak QPS (5x) ~= 11,575

If each response is 5 KB:
- Peak egress ~= 11,575 * 5 KB ~= 57 MB/s

This immediately justifies CDN + cache + read replicas.

## Common Mistakes
- Mixing bits and bytes
- Forgetting peak traffic multiplier
- Ignoring replication/storage overhead
- Giving one number without assumptions

## Interview Follow-up Questions
- What happens at 10x traffic?
- How would you choose shard count from this estimate?
- Where should caching reduce this number most?
- Which estimate drives cost the most: storage, network, or compute?
