export const diagram1 = `
                       GFS / HDFS Cluster Architecture
                                 
                      ┌──────────────────────┐
                      │   Master / NameNode  │ (In-memory Metadata)
                      └──────────▲───────────┘
                                 │
                   1. Ask Block  │  2. Return Block Locations
                     Location    │     & Lease Holder IPs
                                 │
   ┌─────────┐                   ▼                   ┌──────────────┐
   │ Client  │───────────────────┼──────────────────►│ Primary DN 1 │
   └─────────┘                   │                   └──────┬───────┘
                                 │                          │
                                 │                          ▼ 3. Replicate Pipeline
                                 │                   ┌──────────────┐
                                 │                   │ Secondary DN2│
                                 │                   └──────┬───────┘
                                 │                          │
                                 │                          ▼ 4. Replicate Pipeline
                                 │                   ┌──────────────┐
                                 │                   │ Secondary DN3│
                                 └──────────────────►└──────────────┘`;

export const diagram2 = ``;
export const diagram3 = ``;
