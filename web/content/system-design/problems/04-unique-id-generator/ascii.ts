export const architectureAscii = `
 63                                                              0
 ┌───┬─────────────────────────────────────────┬─────┬─────┬────────────┐
 │ 0 │            Timestamp (41 bits)          │ DC  │Worker│  Sequence │
 │   │      milliseconds since custom epoch    │ 5 b │ 5 b │    12 b    │
 └───┴─────────────────────────────────────────┴─────┴─────┴────────────┘
   1 bit                 41 bits                5 bits 5 bits   12 bits

Bit 63:       Sign bit (always 0)
Bits 62-22:   Timestamp in milliseconds since custom epoch
Bits 21-17:   Datacenter ID (5 bits = 32 datacenters)
Bits 16-12:   Worker ID (5 bits = 32 workers per datacenter)
Bits 11-0:    Sequence number (12 bits = 4,096 IDs per ms per worker)
`;

export const coordinatorAscii = `
                         ┌────────────────────────────┐
                         │      ZooKeeper / etcd      │
                         │ Worker ID Assignment/Lease │
                         └─────────────┬──────────────┘
                                       │
                             startup assignment
                          + background lease renewal
                                       │
            ┌──────────────────────────┼─────────────────────────┐
            │                          │                         │
     ┌──────▼──────┐           ┌───────▼─────┐           ┌───────▼──────┐
     │ ID Gen Node │           │ ID Gen Node │           │ ID Gen Node  │
     │ DC=0, W=0   │           │ DC=0, W=1   │           │ DC=1, W=0    │
     │             │           │             │           │              │
     │ ┌─────────┐ │           │ ┌─────────┐ │           │ ┌──────────┐ │
     │ │Snowflake│ │           │ │Snowflake│ │           │ │Snowflake │ │
     │ │ Engine  │ │           │ │ Engine  │ │           │ │ Engine   │ │
     │ └─────────┘ │           │ └─────────┘ │           │ └──────────┘ │
     └──────┬──────┘           └──────┬──────┘           └───────┬──────┘
            │                         │                          │
     ┌──────▼─────────────────────────▼──────────────────────────▼───────┐
     │                       Application Services                        │
     │    Local ID generation after valid worker assignment/lease        │
     │                 No network hop for each generated ID              │
     └───────────────────────────────────────────────────────────────────┘
`;