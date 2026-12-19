export const diagram1 = `         Hash Ring (0 ───────────────────────────────► 2^64−1)

    S1(10)          S2(60)              S3(120)
      ●───────────────●───────────────────●
      │    K1(35)     │      K2(80)       │   K3(150)   K4(15)
      └───────►       └───────►           └───────►     └──► S2 (clockwise)
                                              K3 wraps past the end to S1

  Routing rule: hash(key) → walk clockwise → first server node owns the key
  Example: K1(35) → S2(60)     K4(15) → S2(60)     K3(150) → S1(10) (wrap)

  Node removal (S2 leaves):
    • Keys owned by S2 (K1, K4) remap to S3 only (~1/N of all keys move)
    • K2(80) stays on S3 and K3(150) stays on S1, unlike hash(key) % N which
      remaps most keys (about N/(N+1) when growing, e.g. ~80% going from 4 to 5 nodes)`;

export const diagram2 = `     Virtual Nodes (vNodes) — one physical server, many ring positions

  Physical S1  ──►  S1-v1(10)   S1-v2(250)   S1-v3(500)
  Physical S2  ──►  S2-v1(80)   S2-v2(320)   S2-v3(560)

  Without vNodes, 2 servers split the ring into 2 large arcs → hot segments.
  With V vNodes per machine, relative load std dev is roughly 1/sqrt(V):
  about 10% at 100 and 7% at 200 (so the busiest node can still sit 15–25% above average).`;
