A Bloom filter answers "have I seen this?" using a few bits per item. It can say "definitely not" with certainty, or "probably yes" with a small chance of being wrong.

> **The answer in 30 seconds.** A Bloom filter is a bit array and `k` hash functions. Adding a key sets `k` bits. If any of those bits is 0 on lookup, the key was never added. Use it to skip expensive lookups that would find nothing. About 10 bits per key gives a 1% false positive rate. A standard filter cannot delete. Count-Min Sketch and HyperLogLog apply the same bargain to frequencies and unique counts.

## Why it matters

Exact membership costs memory in proportion to the keys themselves. A crawler tracking 100 billion URLs at 100 bytes each needs 10 TB before any index. A Bloom filter for the same set, at 1% error, needs about 120 GB.

The value is the **cheap rejection**. In a database, most lookups for a missing key would otherwise read disk files one by one to find nothing. A filter held in memory says "not in this file" without touching the disk.

The price is that "yes" is only a hint. Whether that is acceptable depends on what you do next with it, and that is the whole design question.

## How it works

### Insert and query

Start with `m` bits, all 0. To add a key, hash it `k` times and set those positions to 1. To look up a key, check the same positions.

```diagram
  m = 16 bits, k = 3 hash functions

  index    0  1  2  3  4  5  6  7  8  9 10 11 12 13 14 15
  bits     0  0  0  1  0  0  0  1  0  0  0  1  0  0  0  0
                    ^           ^           ^
                    h1          h2          h3      after add("alice")

  query "alice"  checks 3, 7, 11  all are 1   MAYBE present
  query "bob"    checks 3, 5, 11  bit 5 is 0  DEFINITELY absent
```

A **false positive** happens when other keys have, between them, set all the bits of a key you never added. A **false negative** cannot happen while the filter is intact, because bits only ever go from 0 to 1.

The key itself is never stored. You cannot list the members or count them exactly.

### Put the real check behind it

```board
title: A negative lookup skips the disk
client [0,0] white: Read key | GET user:42
filter [1,0] green: Bloom filter | held in memory
table [2.5,0] yellow: SSTable on disk | index then data block
skip [1,1] white: Skip this file | no disk read
result [2.5,1] white: Found or not | the file decides

client -> filter
filter -> skip: any bit is 0
filter -> table: all bits are 1
table -> result
```

| Filter says | What you know | What to do |
|---|---|---|
| Some bit is 0 | The key was never added | Skip the file, the cache call or the database query |
| All bits are 1 | It may be there, or it may be a collision | Ask the source of truth if the answer matters |

In an [LSM tree](/system-design/core-concepts/10-indexing-and-query-optimization), each SSTable has its own filter. A false positive costs one wasted read, which is harmless. The [key-value store](/system-design/problems/03-key-value-store) works this way.

A crawler's "already visited" set is different. If you trust a "yes" and drop the URL, a false positive silently loses a page forever. The [web crawler](/system-design/problems/13-web-crawler) therefore confirms every positive with an exact lookup. The filter still saves work, because most new URLs get a "no".

Never use a "probably" as proof that an account exists, a username is taken, a user is allowed, or a payment was made.

### Keep the filter honest

- **Normalise keys first.** `HTTP://Example.com/a` and `http://example.com/a` hash to different bits. If you add one form and query the other, you get what looks like a false negative.
- **Define the set precisely.** "Discovered", "queued" and "crawled" are three different sets. The filter and the exact store must mean the same one.
- **Plan the rebuild.** Persist or checkpoint the bits if a restart matters. After loss, rebuild from the real keys into a new filter and swap it in atomically.

### Sizing

You choose `n`, the number of keys you expect, and `p`, the false positive rate you can tolerate.

| Quantity | Formula |
|---|---|
| Bits needed | `m = -n * ln(p) / (ln 2)^2` |
| Best number of hashes | `k = (m / n) * ln 2` |
| False positive rate | `p ≈ (1 - e^(-kn/m))^k` |

| Target error | Bits per key | Hashes | 1 million keys | 100 billion keys |
|---|---|---|---|---|
| 1% | 9.6 | 7 | 1.2 MB | 120 GB |
| 0.1% | 14.4 | 10 | 1.8 MB | 180 GB |

So each tenfold cut in error costs about 4.8 more bits per key. These are raw bit arrays. Replication, sharding and allocator overhead come on top.

A well-sized filter is about half ones when it holds `n` keys. Adding more does not fail. It quietly gets worse. A filter sized for 1% that holds twice its design count is wrong about 16% of the time. Track how many keys you have added, and build a bigger filter before you pass the target.

You do not need `k` separate hash functions. Two base hashes generate all positions:

```python
def positions(key, k, m):
    h1, h2 = hash128(key)          # two 64-bit halves
    return [(h1 + i * h2) % m for i in range(k)]
```

Use a fast, well-mixed hash. If attackers can choose keys, use a keyed hash so they cannot aim for your set bits.

### Deletion and expiry

Clearing a key's bits is unsafe, because another key may share one of them. That would create false negatives, which breaks the one promise the filter makes.

| Need | Option | Cost |
|---|---|---|
| Delete single keys | Counting Bloom filter (small counters, not bits) | About 4 times the memory with 4-bit counters, and counter overflow to handle |
| Delete with less memory | Cuckoo filter | Inserts can fail when nearly full, and you may only delete keys you really added |
| Forget old data | One filter per time window, drop the oldest | Queries check every live window |
| Many stale entries | Rebuild from the source of truth | A background job and a swap |

## Choosing and trade-offs

### Three questions, three structures

| You ask | Use | Error | Memory |
|---|---|---|---|
| Have I seen this key? | Bloom filter | False positives only | About 10 bits per key at 1% |
| How often did this key appear? | Count-Min Sketch | Overcounts only | A fixed grid of counters |
| How many distinct keys? | HyperLogLog | A little high or low | A few KB, mergeable |
| Exactly which, or exactly how many? | Hash map or database | None | Grows with the keys |

**Count-Min Sketch** keeps `d` rows of `w` counters. Each event adds 1 to one counter in every row, chosen by that row's hash. To read a key, take the **smallest** of its `d` counters. Collisions can only add to a counter, so with non-negative updates the estimate is never too low.

The error is at most `εN` (where `N` is the total count) with probability at least `1 - δ`, using `w = ⌈e/ε⌉` and `d = ⌈ln(1/δ)⌉`. For ε of 0.1% and δ of 1%, that is 2,719 by 5, about 54 KB with 4-byte counters. It suits finding heavy hitters, as in [top-K rankings](/system-design/problems/14-top-k-rankings) and [trending topics](/system-design/problems/43-trending-topics). It does not suit billing or a strict rate limit, where a collision can reject an innocent customer.

**HyperLogLog** hashes each id and remembers, in each of `m` registers, the longest run of leading zeros it has seen. Rare long runs mean many distinct values. The standard error is about `1.04 / √m`. With 16,384 registers that is 0.81%, and Redis stores it in about 12 KB. Other implementations differ. Use it for unique visitors, not for financial reconciliation.

[Redis](/system-design/technologies/redis-as-derived-state) provides HyperLogLog natively, and Bloom and Count-Min through its probabilistic module or newer bundled releases.

### When a plain set is better

- The keys fit comfortably in memory. A hash set is exact and simpler.
- Most lookups are hits. The filter says "maybe" and you do the real lookup anyway.
- The lookup it protects is already cheap.
- You must delete constantly or list the members.

## Failure modes

| What goes wrong | Effect | Fix |
|---|---|---|
| Filter overfilled | Error rate climbs, savings vanish | Monitor the count and fill, build a larger one |
| A replica missed some inserts | **False negatives**, data looks absent | Build from the same ordered change stream as the data, or bypass the filter until repaired |
| Query routed to the wrong shard | A "no" that means nothing | Hash the same normalised key for insert and query, rebuild on reshard |
| Filter lost on restart | Errors, or a flood of real lookups | Persist it, or bypass while rebuilding |
| Attacker requests many random missing keys | Most are rejected, about 1% still reach the store | Good protection, but still rate limit |

The second row is the dangerous one. An empty or lagging filter does not fail loudly. It confidently says "no". Until a filter is known to be complete, treat every answer as "maybe".

## Common interview mistakes

| They say | Say this instead |
|---|---|
| "It tells us if the item exists" | It tells us when the item definitely does not |
| "We remove the key from the filter" | Standard filters cannot delete, so pick counting, windows or rebuild |
| "It is just a few bytes" | State `n`, `p` and the memory: 10 bits per key at 1% |
| "Username check is a Bloom filter" | The filter skips most queries, a unique constraint enforces it |
| "Count-Min gives the count" | It gives a ceiling that may be too high |

## 60-second recall

- **Structure:** `m` bits, `k` hashes, set on add, test on query.
- **Promise:** no false negatives while intact, some false positives.
- **Numbers:** 9.6 bits and 7 hashes for 1%, 14.4 and 10 for 0.1%.
- **Limits:** no delete, no listing, worse when overfilled.
- **Family:** Count-Min for frequency, HyperLogLog for distinct count.
- **Line to remember:** a "no" is a fact, a "yes" is a suggestion.

:::depth Senior | Why one SSTable filter is not enough to reason about | Errors add up across many files.
A key lookup in an LSM store may consult many SSTables. Each has its own filter, and each can lie independently.

With 20 files at 1% error, a lookup for a missing key triggers on average `20 × 0.01 = 0.2` wasted reads. Without filters it would be 20 index checks. With 200 files the same 1% means 2 wasted reads per miss, which is why heavy miss workloads care about compaction as well as filter size.

You can spend memory unevenly. Larger, older levels hold most keys, so their filters cost most of the RAM. Smaller levels are cheap to make very accurate. Giving low levels more bits per key and the largest level fewer can reduce total wasted reads for the same memory.

A filter does nothing for range scans, since you cannot ask it about "all keys between A and B". For those you need key bounds or prefix filters.
:::

:::depth Senior | Sharding a 120 GB filter | Partition the keys, not the bits.
A 120 GB filter does not sit in one process. There are two ways to split it.

Splitting the bit array across nodes means one query needs `k` positions on up to `k` different machines. With 7 hashes that is up to 7 network requests per check.

Splitting by key is better. Hash the key to choose a shard, and give each shard a complete small filter. Every check is one request to one node. With 64 shards, each holds under 2 GB.

Shards fill unevenly if the shard key is skewed, so hash the whole canonical key instead of, say, the hostname. Resharding is the catch: you cannot move individual keys out of a filter. Rebuild the new shards from the exact store, or over-provision the number of logical shards at the start and move whole filters between machines. Replicate each shard, or decide up front that a missing shard answers "maybe".
:::

:::depth Staff | Keeping the filter and the data in step | A filter is a derived view and needs the same care as any index.
If the application writes the database and then the filter, a crash between the two leaves a key that exists but is "definitely absent". For a filter used to skip reads, that is data loss as far as users can tell.

Order the writes so the failure is harmless. Adding to the filter **before** committing the row is safe: the worst case is a set bit for a row that never appeared, which is just a false positive.

For many replicas, feed each from the database change log and record the log position. A replica serves negative answers only when its position is close enough to the head, and even then a very recent key may be missing. If a read must see the caller's own write, bypass the filter for that case.

During rebuild, apply live inserts to both the old and new filter, backfill the new one, then switch.
:::
