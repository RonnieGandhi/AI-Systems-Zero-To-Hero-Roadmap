export const diagram1 = `Hash ring: 0 ───────────────────── 2^64-1

Servers: S1 at hash 10, S2 at hash 60, S3 at hash 120
Keys:    K1 at 35  → S2 (next clockwise)
         K2 at 80  → S3
         K3 at 150 → S1 (wraps around)
         K4 at 15  → S2 (next clockwise after S1)

Remove S2 (hash 60):
  K1 (35)  remaps to S3  ← only this key moves
  K2 (80)  stays at S3
  K3 (150) stays at S1
  K4 (15)  stays at S2... wait, S2 is gone → remaps to S3

Only keys that mapped to S2 (or between predecessor and S2) remap.`;

export const diagram2 = `Server S1 → vNode S1-1 at hash 10, S1-2 at hash 250, S1-3 at hash 500, ...
Server S2 → vNode S2-1 at hash 80, S2-2 at hash 320, S2-3 at hash 560, ...`;

