export const diagram1 = `
  RAID 0 — striping (speed, no redundancy)     RAID 1 — mirroring (2× capacity cost)
  ┌──────────┐    ┌──────────┐                 ┌──────────┐    ┌──────────┐
  │  Disk A  │    │  Disk B  │                 │  Disk A  │    │  Disk B  │
  ├──────────┤    ├──────────┤                 ├──────────┤    ├──────────┤
  │ Block 1  │    │ Block 2  │                 │ Block 1  │    │ Block 1  │  (mirror)
  │ Block 3  │    │ Block 4  │                 │ Block 2  │    │ Block 2  │
  └──────────┘    └──────────┘                 └──────────┘    └──────────┘
  Any disk loss → total data loss              Survives 1 disk failure

  RAID 5 — distributed parity (N−1 capacity, 1-disk fault tolerance)
  ┌──────────┐    ┌──────────┐    ┌──────────┐
  │  Disk A  │    │  Disk B  │    │  Disk C  │
  ├──────────┤    ├──────────┤    ├──────────┤
  │ Block 1  │    │ Block 2  │    │ Parity12 │  ← XOR parity rotates per stripe
  │ Block 3  │    │ Parity34 │    │ Block 4  │
  └──────────┘    └──────────┘    └──────────┘
  Write penalty: read old data + parity, recompute, write 2 blocks`;
