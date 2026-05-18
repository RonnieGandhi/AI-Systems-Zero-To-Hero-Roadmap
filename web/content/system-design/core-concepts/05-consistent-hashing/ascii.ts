export const diagram1 = `              Hash Ring Space (0 ──────────► 2^64-1)
                        
                        ┌───────────┐
                     ┌─►│  S1 (10)  │──┐
                     │  └───────────┘  │
                     │                 ▼
                ┌───────────┐     ┌───────────┐
                │ K3 (150)  │     │  K4 (15)  │
                └───────────┘     └───────────┘
                     ▲                 │
                     │                 ▼
                ┌───────────┐     ┌───────────┐
                │ S3 (120)  │◄────│  S2 (60)  │
                └───────────┘     └───────────┘
                     ▲                 │
                     │                 ▼
                ┌───────────┐     ┌───────────┐
                │  K2 (80)  │     │  K1 (35)  │
                └───────────┘     └───────────┘

  - Keys map to the NEXT clockwise physical server node.
  - If S2 (60) is removed:
    - K1 (35) remaps to S3 (120).
    - K4 (15) remaps to S3 (120).
    - All other keys remain unaffected (minimum data remapping).`;

export const diagram2 = `          Physical Server ──► Multi-point Virtual Node Placement
          
  ┌──────────────────────────────────────────────────────────────────┐
  │ Physical Node S1  ──► S1-v1 (10)  ──► S1-v2 (250) ──► S1-v3 (500)│
  ├──────────────────────────────────────────────────────────────────┤
  │ Physical Node S2  ──► S2-v1 (80)  ──► S2-v2 (320) ──► S2-v3 (560)│
  └──────────────────────────────────────────────────────────────────┘`;
