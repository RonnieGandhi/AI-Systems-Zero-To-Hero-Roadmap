export const diagram1 = `
              Merkle tree — hash leaves up to a single root fingerprint

                       ┌──────────────────────────────┐
                       │ Root = H(H_AB ‖ H_CD)        │
                       └──────────────┬───────────────┘
                                      │
                      ┌───────────────┴───────────────┐
                      ▼                               ▼
              ┌───────────────┐               ┌───────────────┐
              │ H_AB = H(A‖B) │               │ H_CD = H(C‖D) │
              └───────┬───────┘               └───────┬───────┘
                      │                               │
              ┌───────┴───────┐               ┌───────┴───────┐
              ▼               ▼               ▼               ▼
          ┌───────┐       ┌───────┐       ┌───────┐       ┌───────┐
          │  H_A  │       │  H_B  │       │  H_C  │       │  H_D  │
          └───┬───┘       └───┬───┘       └───┬───┘       └───┬───┘
              ▼               ▼               ▼               ▼
          ┌───────┐       ┌───────┐       ┌───────┐       ┌───────┐
          │Block A│       │Block B│       │Block C│       │Block D│
          └───────┘       └───────┘       └───────┘       └───────┘

  Replica sync: compare roots → if differ, recurse into child hashes → transfer only mismatched leaves`;
