export const diagram1 = `
                        Bloom Filter Bit Array (m = 16)
                              
  Bit Indices:  0   1   2   3   4   5   6   7   8   9  10  11  12  13  14  15
              ┌───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┬───┐
  Bit Array:  │ 0 │ 0 │ 0 │ 1 │ 0 │ 0 │ 0 │ 1 │ 0 │ 0 │ 0 │ 1 │ 0 │ 0 │ 0 │ 0 │
              └───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┴───┘
                            ▲               ▲               ▲
              hash1("Alice")┘ hash2("Alice")┘ hash3("Alice")┘

                              LSM-Tree SSTable Search Optimization
                              
   Query Key ──►  Bloom Filter  ──May Contain──►  Read SSTable Disk  ──► Data Found
                  (In-Memory RAM)                  (Expensive Disk I/O)
                        │
                        ▼ (Definite No)
                  Skip SSTable (Saves 99% Disk I/O!)`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
