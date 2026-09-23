export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                     Application Servers                                │
│                                                                        │
│  ┌───────────────────────────────────────────────────────────────────┐ │
│  │  L1: In-Process Cache (Caffeine / Guava)                          │ │
│  │  ~100 MB per server, < 0.1 ms, hottest keys only                  │ │
│  │  TTL: 30s (short, to limit staleness)                             │ │
│  └────────────────────────────┬──────────────────────────────────────┘ │
│                               │ L1 miss                                │
│  ┌────────────────────────────▼──────────────────────────────────────┐ │
│  │  Cache Client Library (embedded in each app server)               │ │
│  │  • Redis Cluster: CRC16(key) % 16384 → hash slot → primary node   │ │
│  │  • Custom sharding: consistent hash ring when configured          │ │
│  │  • Connection pooling: persistent TCP to each cache node          │ │
│  │  • Retry + circuit breaker per node                               │ │
│  │  • Compression for values > 1 KB                                  │ │
│  └────────────────────────────┬──────────────────────────────────────┘ │
└───────────────────────────────┼────────────────────────────────────────┘
                                │ direct connection to responsible node
                                │
┌───────────────────────────────▼────────────────────────────────────────┐
│            L2: Distributed Cache Cluster (Redis Cluster)               │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │  16,384 hash slots distributed across primary nodes              │  │
│  │  slot = CRC16(key) % 16384                                       │  │
│  │                                                                  │  │
│  │  ┌────────────────┐  ┌────────────────┐  ┌────────────────┐      │  │
│  │  │  Primary A     │  │  Primary B     │  │  Primary C     │      │  │
│  │  │  Slots 0-5460  │  │  Slots 5461-   │  │  Slots 10923-  │      │  │
│  │  │                │  │  10922         │  │  16383         │      │  │
│  │  │ ┌────────────┐ │  │ ┌────────────┐ │  │ ┌────────────┐ │      │  │
│  │  │ │ Hash Map   │ │  │ │ Hash Map   │ │  │ │ Hash Map   │ │      │  │
│  │  │ │ (in-memory)│ │  │ │ (in-memory)│ │  │ │ (in-memory)│ │      │  │
│  │  │ ├────────────┤ │  │ ├────────────┤ │  │ ├────────────┤ │      │  │
│  │  │ │ Eviction   │ │  │ │ Eviction   │ │  │ │ Eviction   │ │      │  │
│  │  │ │ (LRU/LFU)  │ │  │ │ (LRU/LFU)  │ │  │ │ (LRU/LFU)  │ │      │  │
│  │  │ └────────────┘ │  │ └────────────┘ │  │ └────────────┘ │      │  │
│  │  │       │        │  │       │        │  │       │        │      │  │
│  │  │  async repl.   │  │  async repl.   │  │  async repl.   │      │  │
│  │  │       │        │  │       │        │  │       │        │      │  │
│  │  │ ┌─────▼──────┐ │  │ ┌─────▼──────┐ │  │ ┌─────▼──────┐ │      │  │
│  │  │ │ Replica A' │ │  │ │ Replica B' │ │  │ │ Replica C' │ │      │  │
│  │  │ │ (failover) │ │  │ │ (failover) │ │  │ │ (failover) │ │      │  │
│  │  │ └────────────┘ │  │ └────────────┘ │  │ └────────────┘ │      │  │
│  │  └────────────────┘  └────────────────┘  └────────────────┘      │  │
│  │                                                                  │  │
│  │  MOVED redirect: wrong-node request returns                      │  │
│  │  MOVED {slot} {correct_host}:{port} → client refreshes slot map  │  │
│  └──────────────────────────────────────────────────────────────────┘  │
│                                                                        │
│  Cache-aside miss → App reads from Primary DB → writes back to cache   │
└────────────────────────────────────────────────────────────────────────┘
                                │
                         ┌──────▼──────┐
                         │ Primary DB  │  ← Source of truth
                         │ (PostgreSQL │     Cache is a secondary
                         │  / MySQL)   │     read acceleration layer
                         └─────────────┘
`;