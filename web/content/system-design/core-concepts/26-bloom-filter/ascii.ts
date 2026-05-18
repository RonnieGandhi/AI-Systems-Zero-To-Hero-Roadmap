export const diagram1 = `Insert "Alice":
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
  → DEFINITELY NOT in set (bit 5 is 0)`;

export const diagram2 = `Request for key "xyz":
1. Check Bloom filter: "xyz" → definitely NOT in DB (bits missing)
2. Return 404 immediately (no DB query, no cache write)
3. Attacker queries random keys → all caught by Bloom filter → DB safe`;

export const diagram3 = `Crawler visits billions of URLs.
Bloom filter: "Have I already crawled this URL?"
Memory: ~1 GB for 1B URLs at 1% FP.

1% of URLs are false positive → not crawled → acceptable (URL will be discovered from another page)`;

export const diagram4 = `User types prefix "hel":
1. Check Bloom filter: "hello" exists in index? Yes → return suggestion
2. Check Bloom filter: "helix" exists? No → don't suggest

Avoids expensive trie/index lookup for non-existent terms.`;

export const diagram5 = `LSM-tree engine (RocksDB, Cassandra):
Before reading from SSTable, check Bloom filter attached to each SSTable:
  Bloom says "not in this file" → skip this SSTable (save disk I/O)
  Bloom says "might be in this file" → read SSTable to confirm

Huge I/O savings: avoid reading 90%+ of SSTables for missing keys.`;

