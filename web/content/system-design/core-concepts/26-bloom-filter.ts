export const title = "Bloom Filter";
export const summary = "| | |";
export const content = `# Bloom Filter

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — a common answer to "How would you reduce expensive lookups?" |
| **Prerequisites** | Caching (12), Indexing (10) |
| **Taught in** | URL Shortener, Cache (penetration prevention), Typeahead, Search Engine, Web Crawler, Key-Value Store, Recommendation System |

## Why Interviewers Ask This

Cache penetration is a classic problem: an attacker queries non-existent keys → every request misses cache → hits the database → DB overload. Bloom filters are the standard defense. Interviewers use this to test whether you understand probabilistic data structures and can trade off accuracy for memory efficiency. The mental model: "I can tell you if something is DEFINITELY not present with 100% certainty, using negligible memory."

## What It Is

A Bloom filter is a space-efficient probabilistic data structure for set membership:

- **Returns**: "definitely NOT in set" or "possibly in set"
- **No false negatives** (if it says no, it's truly not there)
- **Possible false positives** (it might say yes when the item is not there)
- **Cannot delete** items (standard Bloom filter; counting Bloom filter variant supports deletion)

## How It Works

\`\`\`
Insert "Alice":
  hash1("Alice") = 3  → set bit 3  to 1
  hash2("Alice") = 7  → set bit 7  to 1
  hash3("Alice") = 11 → set bit 11 to 1

Bit Array (size m=16):
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0]
        ↑        ↑           ↑

Check "Alice":
  Check bit 3  = 1 ✓
  Check bit 7  = 1 ✓
  Check bit 11 = 1 ✓
  → Possibly in set (all bits set → yes)

Check "Bob":
  hash1("Bob") = 3  → bit 3  = 1 ✓
  hash2("Bob") = 5  → bit 5  = 0 ✗
  hash3("Bob") = 11 → bit 11 = 1 ✓
  → DEFINITELY NOT in set (bit 5 is 0)
\`\`\`

## The Math

| Parameter | Symbol | What It Means |
|---|---|---|
| **Bit array size** | \`m\` | Memory used |
| **Number of elements** | \`n\` | How many items you expect to insert |
| **Number of hash functions** | \`k\` | How many bits to set/check per element |
| **False positive rate** | \`p\` | Probability of "yes" when item not in set |

\`\`\`
Optimal k = (m/n) × ln(2)

At optimal k, p ≈ (0.6185)^(m/n)

To achieve false positive rate p, you need:
  m/n ≈ -1.44 × log₂(p) bits per element
\`\`\`

| Bits per element (m/n) | False positive rate |
|---|---|
| 4 | ~15% |
| 8 | ~2% |
| 10 | ~1% |
| 13 | ~0.1% |
| 17 | ~0.01% |

**Practical sizes**:
- 1 million items at 1% FP rate → ~1.2 MB (10 bits/element)
- 100 million items at 1% FP rate → ~120 MB
- 1 billion items at 0.1% FP rate → ~1.6 GB

## Interview Use Cases

### 1. Cache Penetration Prevention

\`\`\`
Request for key "xyz":
1. Check Bloom filter: "xyz" → definitely NOT in DB (bits missing)
2. Return 404 immediately (no DB query, no cache write)
3. Attacker queries random keys → all caught by Bloom filter → DB safe
\`\`\`

Without Bloom filter: every random key miss → DB query → cache write of "null" → wasteful.

With Bloom filter: 99% of non-existent keys filtered at ~1 MB memory cost.

### 2. Web Crawler — URL Seen Check

\`\`\`
Crawler visits billions of URLs.
Bloom filter: "Have I already crawled this URL?"
Memory: ~1 GB for 1B URLs at 1% FP.

1% of URLs are false positive → not crawled → acceptable (URL will be discovered from another page)
\`\`\`

### 3. Typeahead / Search — Term Existence

\`\`\`
User types prefix "hel":
1. Check Bloom filter: "hello" exists in index? Yes → return suggestion
2. Check Bloom filter: "helix" exists? No → don't suggest

Avoids expensive trie/index lookup for non-existent terms.
\`\`\`

### 4. Distributed Database — SSTable Key Check

\`\`\`
LSM-tree engine (RocksDB, Cassandra):
Before reading from SSTable, check Bloom filter attached to each SSTable:
  Bloom says "not in this file" → skip this SSTable (save disk I/O)
  Bloom says "might be in this file" → read SSTable to confirm

Huge I/O savings: avoid reading 90%+ of SSTables for missing keys.
\`\`\`

## Counting Bloom Filter — Deletion Support

Standard Bloom filter: can't delete because resetting a bit might affect another key that also hashed to that bit.

Counting Bloom filter: instead of a bit, store a counter per position.
- Insert: increment counters at hash positions
- Delete: decrement counters at hash positions
- Check: all counters > 0 → possibly present; any counter = 0 → definitely absent

**Cost**: 4× to 8× the memory of a standard Bloom filter (counters are 4–8 bits each instead of 1 bit).

## Bloom Filter vs Alternatives

| Data Structure | Memory | False Positives | Deletion | Use |
|---|---|---|---|---|
| **Bloom Filter** | Very low (~10 bits/element) | Configurable (e.g., 1%) | No | Cache penetration, crawler URL dedup |
| **Counting Bloom** | Low (~40 bits/element) | Configurable | Yes | Rate limiting, counting distinct items |
| **Cuckoo Filter** | Very low (~8 bits/element) | Configurable | Yes | Similar to Bloom but supports deletion |
| **Hash Set** | High (~100+ bytes/element) | None | Yes | When exact membership needed |
| **Hash Table** | Very high | None | Yes | Full key-value store |

## Common Interview Traps

| Trap | Why it kills you | How to avoid |
|---|---|---|
| Treating "yes" as definite | False positives mean you must verify with the source-of-truth | "Bloom filter says 'possibly present' → we query DB to confirm. The value is eliminating 99% of DB queries." |
| Not tuning size | "Just use a Bloom filter" — but how big? | "1M expected elements at 1% FP rate → m ≈ 9.6M bits ≈ 1.2 MB. k ≈ 7 hash functions." |
| Forgetting that Bloom filters grow stale | Added to DB but Bloom filter not updated → false negatives (filter says "no" but DB has it) | Periodically rebuild from source-of-truth; or use incremental update |
| Using for delete-heavy workloads | Cannot delete from standard Bloom filter; count becomes inaccurate | Use Counting Bloom filter or Cuckoo filter |
| No hash function selection | Cryptographic hash (SHA-256) is slow for millions of ops/sec | Use fast non-cryptographic hashes: MurmurHash3, xxHash, double-hashing technique |

## Where This Appears Across the 103 Problems

- **URL Shortener** (Problem 1): Bloom filter to check if short code already exists; avoids DB lookup for unique codes
- **Distributed Cache** (Problem 3): Bloom filter for cache penetration prevention
- **Typeahead** (Problem 12): Bloom filter to check term existence before trie lookup
- **Search Engine** (Problem 11): Bloom filter on each index segment to skip irrelevant shards
- **Web Crawler** (Problem 13): URL deduplication at scale
- **Key-Value Store** (Problem 10): Bloom filter on SSTables to reduce read amplification in LSM-tree

## 5-Minute Revision Card

- Bloom filter = "definitely NOT present" or "possibly present." No false negatives.
- Insert: hash to k positions → set bits. Check: if all k bits set → possibly present.
- False positive rate p: requires ~1.44 × log₂(1/p) bits per element
- Typical: 10 bits/element → ~1% FP rate. 13 bits/element → ~0.1% FP rate.
- Primary use case: eliminate expensive negative lookups (cache penetration, DB reads)
- Cannot delete from standard Bloom; use Counting Bloom or Cuckoo Filter
- Must rebuild periodically from source-of-truth to stay current
- Hash: MurmurHash3/xxHash; NOT cryptographic (too slow)`;
