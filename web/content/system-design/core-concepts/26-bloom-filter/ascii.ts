export const diagram1 = `
  Bloom filter — bit array (m = 16 bits, k = 3 hash functions)

  Index:     0   1   2   3   4   5   6   7   8   9  10  11  12  13  14  15
           ┌───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┐
  Bits:    │ 0 │ 0 │ 0 │ 1 │ 0 │ 0 │ 0 │ 1 │ 0 │ 0 │ 0 │ 1 │ 0 │ 0 │ 0 │ 0 │
           └───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┘
                         ▲               ▲               ▲
              h1("Alice")┘ h2("Alice")  ┘ h3("Alice")   ┘  → all 1s = MAYBE

  Query "Bob" checks indices 3, 5, 11 → bit 5 is 0 → DEFINITELY NOT (no false negatives)

  LSM-Tree negative lookup short-circuit:
  Key ──► Bloom filter ──► bit 0? ──► skip SSTable disk read (save I/O)
                    └──► all 1s? ──► read SSTable to confirm (possible false positive)`;
