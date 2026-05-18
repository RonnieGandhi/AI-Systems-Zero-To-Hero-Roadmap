export const diagram1 = `
                      ┌────────────┐
                      │  30 ┠─┨ 70 │          (Root Node)
                      └─┬───┴─┬─┴─┬┘
        ┌───────────────┘     │   └───────────────┐
        ▼                     ▼                   ▼
  ┌───────────┐         ┌───────────┐       ┌───────────┐
  │  10 ┠─┨ 20│         │  40 ┠─┨ 50│       │  80 ┠─┨ 90│  (Internal Nodes)
  └─┬───┴─┬───┘         └─┬───┴─┬───┘       └─┬───┴─┬───┘
    │     │               │     │             │     │
    ▼     ▼               ▼     ▼             ▼     ▼
  ┌───┐ ┌───┐           ┌───┐ ┌───┐         ┌───┐ ┌───┐
  │ 1 │►│10 │──────────►│31 │►│41 │────────►│71 │►│81 │  (Leaf Nodes ── Linked List)
  └───┘ └───┘           └───┘ └───┘         └───┘ └───┘

Leaf nodes are linked in a sequential chain, enabling extremely fast range scans and ORDER BY queries.`;
