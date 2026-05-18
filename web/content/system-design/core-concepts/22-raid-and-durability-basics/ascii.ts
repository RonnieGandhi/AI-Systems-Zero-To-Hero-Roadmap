export const diagram1 = `
       RAID 0 (Striping - Performance)          RAID 1 (Mirroring - Redundancy)
    
       ┌──────────┐    ┌──────────┐             ┌──────────┐    ┌──────────┐
       │  Disk A  │    │  Disk B  │             │  Disk A  │    │  Disk B  │
       ├──────────┤    ├──────────┤             ├──────────┤    ├──────────┤
       │ Block 1  │    │ Block 2  │             │ Block 1  │    │ Block 1  │
       │ Block 3  │    │ Block 4  │             │ Block 2  │    │ Block 2  │
       └──────────┘    └──────────┘             └──────────┘    └──────────┘
       
                      RAID 5 (Distributed Parity)
                      
       ┌──────────┐    ┌──────────┐    ┌──────────┐
       │  Disk A  │    │  Disk B  │    │  Disk C  │
       ├──────────┤    ├──────────┤    ├──────────┤
       │ Block 1  │    │ Block 2  │    │ Parity12 │ (Parity block)
       │ Block 3  │    │ Parity34 │    │ Block 4  │
       └──────────┘    └──────────┘    └──────────┘`;
