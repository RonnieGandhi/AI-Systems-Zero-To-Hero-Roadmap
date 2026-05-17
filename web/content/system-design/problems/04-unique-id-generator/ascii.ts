export const architectureAscii = `
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
│0│                    Timestamp (41 bits)                      │
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
│     Datacenter ID   │   Machine ID    │    Sequence Number    │
│     (5 bits)        │   (5 bits)      │    (12 bits)          │
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+

Bit 0:        Sign bit (always 0 for positive)
Bits 1-41:    Timestamp in milliseconds since custom epoch
Bits 42-46:   Datacenter ID (5 bits = 32 datacenters)
Bits 47-51:   Machine/Worker ID (5 bits = 32 machines per DC)
Bits 52-63:   Sequence number (12 bits = 4096 per ms per machine)
`;

export const coordinatorAscii = `
                         ┌──────────────────────────┐
                         │     ZooKeeper / etcd     │
                         │  (Worker ID Assignment)  │
                         └──────────┬───────────────┘
                                    │ one-time registration
            ┌───────────────────────┼───────────────────────┐
            │                       │                       │
     ┌──────▼──────┐        ┌──────▼──────┐        ┌──────▼──────┐
     │ ID Gen Node │        │ ID Gen Node │        │ ID Gen Node │
     │ DC=0, W=0   │        │ DC=0, W=1   │        │ DC=1, W=0   │
     │             │        │             │        │             │
     │ ┌─────────┐ │        │ ┌─────────┐ │        │ ┌─────────┐ │
     │ │Snowflake│ │        │ │Snowflake│ │        │ │Snowflake│ │
     │ │ Engine  │ │        │ │ Engine  │ │        │ │ Engine  │ │
     │ └─────────┘ │        │ └─────────┘ │        │ └─────────┘ │
     └──────┬──────┘        └──────┬──────┘        └──────┬──────┘
            │                      │                       │
     ┌──────▼──────────────────────▼───────────────────────▼──────┐
     │                    Application Services                     │
     │         (call local ID generator — no network hop)          │
     └─────────────────────────────────────────────────────────────┘
`;
