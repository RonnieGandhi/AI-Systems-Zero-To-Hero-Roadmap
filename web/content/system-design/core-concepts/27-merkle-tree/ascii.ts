export const diagram1 = `
                        Merkle Cryptographic Hash Tree
                                 
                       ┌──────────────────────────────┐
                       │     Root Hash = H(H_AB+H_CD) │
                       └──────────────┬───────────────┘
                                      │
                      ┌───────────────┴───────────────┐
                      ▼                               ▼
              ┌───────────────┐               ┌───────────────┐
              │ H_AB = H(A+B) │               │ H_CD = H(C+D) │
              └───────┬───────┘               └───────┬───────┘
                      │                               │
              ┌───────┴───────┐               ┌───────┴───────┐
              ▼               ▼               ▼               ▼
          ┌───────┐       ┌───────┐       ┌───────┐       ┌───────┐
          │ H_A   │       │ H_B   │       │ H_C   │       │ H_D   │
          └───┬───┘       └───┬───┘       └───┬───┘       └───┬───┘
              │ (Hash)        │ (Hash)        │ (Hash)        │ (Hash)
              ▼               ▼               ▼               ▼
          ┌───────┐       ┌───────┐       ┌───────┐       ┌───────┐
          │Block A│       │Block B│       │Block C│       │Block D│
          └───────┘       └───────┘       └───────┘       └───────┘`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
