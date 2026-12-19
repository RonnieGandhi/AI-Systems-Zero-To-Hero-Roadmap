export const diagram1 = `
              GFS / HDFS — metadata separate from data bytes

                      ┌──────────────────────┐
                      │ Master / NameNode    │
                      │ (file → block map)   │
                      └──────────▲───────────┘
                                 │
              1. get block       │  2. return block IDs
                 locations       │     + DataNode IPs
                                 │
   ┌─────────┐                   │                   ┌──────────────┐
   │ Client  │───────────────────┘                   │ DataNode 1   │
   └────┬────┘                                       │ (primary)    │
        │                                            └──────┬───────┘
        │ 3. write/read data directly (bypass master)       │
        └──────────────────────────────────────────────────►│
                                                            │ 4. pipeline
                                                            ▼ replicate
                                                     ┌──────────────┐
                                                     │ DataNode 2   │
                                                     └──────┬───────┘
                                                            ▼
                                                     ┌──────────────┐
                                                     │ DataNode 3   │
                                                     └──────────────┘
  Block size: 64 MB (GFS), 128 MB (HDFS default)  |  Replication: 3  |  Append-oriented`;
