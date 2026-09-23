export const diagram1 = `         Hash Ring (0 ───────────────────────────────► 2^64−1)

    S1(10)          S2(60)              S3(120)
      ●───────────────●───────────────────●
      │    K1(35)     │      K2(80)       │   K3(150)   K4(15)
      └───────►       └───────►           └───────►     └──► wrap to S1

  Routing rule: hash(key) → walk clockwise → first server node owns the key
  Example: K1(35) → S2(60)     K4(15) → S2(60)     K3(150) → S1(10) (wrap)

  Node removal (S2 leaves):
    • Keys between S1 and S3 (K1, K4) remap to S3 only (~1/N keys move)
    • K2(80) and K3(150) stay on S1 — unlike hash(key) % N which remaps ~80%`;

export const diagram2 = `     Virtual Nodes (vNodes) — one physical server, many ring positions

  Physical S1  ──►  S1-v1(10)   S1-v2(250)   S1-v3(500)
  Physical S2  ──►  S2-v1(80)   S2-v2(320)   S2-v3(560)

  Without vNodes, 2 servers split the ring into 2 large arcs → hot segments.
  With ~100–200 vNodes per machine, key load skew drops below ~5%.`;
