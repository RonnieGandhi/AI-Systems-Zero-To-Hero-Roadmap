# Core Concepts — System Design Fundamentals

> **Read these before the 103 problems.** Each concept is the "why" behind the patterns you'll use in the problems. Without these, you're memorizing architectures. With them, you're reasoning from first principles.

---

## How to Use This

### If you have 1 week (Urgent Prep)
Read these 12: **01, 03, 05, 06, 07, 09, 12, 13, 14, 16, 17, 25** — the highest-leverage concepts that appear in 80%+ of interview questions. Skip the rest and start Batch 1 problems.

### If you have 2–4 weeks (Standard Prep)
Read **all 30** in order (1→30). Each concept ≈ 10–25 minutes. Spend 6–8 hours total. Then start problems — you'll recognize the concepts immediately.

### If you have 2+ months (Deep Prep)
Read all 30. Then for each problem you study, re-read the 2–4 concepts listed in "Taught in" in the concept header. This builds transfer learning — you'll see how the same concept surfaces differently across problems.

---

## Learning Paths by Module

### Foundations (01–05)
Build the mental infrastructure before any design.

| # | Concept | Why First |
|---|---|---|
| 01 | [Back-of-the-Envelope Estimation](01_Back_of_the_Envelope_Estimation.md) | Every design starts with numbers. Without estimation, you're guessing. |
| 02 | [Client-Server vs Peer-to-Peer](02_Client_Server_vs_Peer_to_Peer.md) | Architecture topology choice — where does control live? |
| 03 | [Network Protocols](03_Network_Protocols_HTTP_gRPC_WebSocket_DNS.md) | How services talk. Wrong protocol = wrong architecture. |
| 04 | [Scaling 0→1M Users](04_Scaling_0_to_1M_Users.md) | Sequencing complexity. What to add when. |
| 05 | [Consistent Hashing](05_Consistent_Hashing.md) | The rebalancing problem. Appears in cache, KV, CDN, LB. |

### Data & Consistency (06–11)
The heart of every distributed system trade-off.

| # | Concept |
|---|---|
| 06 | [SQL vs NoSQL](06_SQL_vs_NoSQL.md) |
| 07 | [CAP Theorem & Consistency Models](07_CAP_Theorem_and_Consistency_Models.md) |
| 08 | [Replication, Failover & Leader Election](08_Replication_Failover_and_Leader_Election.md) |
| 09 | [Sharding & Partitioning](09_Sharding_and_Partitioning.md) |
| 10 | [Indexing & Query Optimization](10_Indexing_and_Query_Optimization.md) |
| 11 | [Distributed Transactions: 2PC vs Saga](11_Distributed_Transactions_2PC_vs_Saga.md) |

### Performance & Traffic (12–16)
The first answers to "how do we make this faster?"

| # | Concept |
|---|---|
| 12 | [Caching Patterns & Invalidation](12_Caching_Patterns_and_Invalidation.md) |
| 13 | [Redis Patterns for Interview Systems](13_Redis_Patterns_for_Interview_Systems.md) |
| 14 | [Load Balancing Algorithms](14_Load_Balancing_Algorithms.md) |
| 15 | [Proxy, Reverse Proxy & API Gateway](15_Proxy_and_Reverse_Proxy_Patterns.md) |
| 16 | [CDN & Edge Delivery](16_CDN_and_Edge_Delivery.md) |

### Events & Streaming (17–20)
Async boundaries and event-driven architecture.

| # | Concept |
|---|---|
| 17 | [Message Queues Fundamentals](17_Message_Queues_Fundamentals.md) |
| 18 | [Kafka Architecture & Guarantees](18_Kafka_Architecture_and_Guarantees.md) |
| 19 | [Event Sourcing & CQRS](19_Event_Sourcing_and_CQRS.md) |
| 20 | [Stream Processing Basics](20_Stream_Processing_Basics.md) |

### Storage & Filesystems (21–24)
Where does the data actually live?

| # | Concept |
|---|---|
| 21 | [Storage Types: Block, File, Object](21_Storage_Types_Block_File_Object.md) |
| 22 | [RAID & Durability Basics](22_RAID_and_Durability_Basics.md) |
| 23 | [WAL & Data Durability](23_WAL_and_Data_Durability.md) |
| 24 | [Distributed File Systems: GFS & HDFS](24_Distributed_File_Systems_GFS_HDFS.md) |

### Resilience & Advanced Structures (25–30)
The patterns that separate senior from mid-level designs.

| # | Concept |
|---|---|
| 25 | [Circuit Breaker, Retries & Bulkheads](25_Circuit_Breaker_Retries_and_Bulkheads.md) |
| 26 | [Bloom Filter](26_Bloom_Filter.md) |
| 27 | [Merkle Tree](27_Merkle_Tree.md) |
| 28 | [Gossip Protocol](28_Gossip_Protocol.md) |
| 29 | [Observability & Distributed Tracing](29_Observability_and_Distributed_Tracing.md) |
| 30 | [Microservices Design Patterns](30_Microservices_Patterns_Strangler_Saga_Outbox.md) |

---

## Concept → Problem Mapping

Want to know which problems teach a concept? Look at the **"Taught in"** row in each concept's header. Or use this quick reference:

| Concept | Key Problems |
|---|---|
| Consistent Hashing | KV Store (10), Distributed Cache (3), CDN (18), Load Balancer (31), Kafka (5), Chat (7) |
| Fan-out Strategies | News Feed (6), Twitter (1, B2), Instagram (2, B2), Notification (8) |
| Idempotency Keys | Payment (16), Rate Limiter (2), Job Scheduler (15), CDC Pipeline (31, B2) |
| CAP / Consistency | KV Store (10), Chat (7), Distributed Cache (3), Consensus (30), Payment (16) |
| Redis Patterns | Rate Limiter (2), Typeahead (12), Leaderboard (35, B3), Live Likes (10, B3) |
| Kafka Patterns | Message Broker (5), Stream Processing (6, B2), CDC (31, B2), Analytics (9, B2) |
| Saga vs 2PC | Payment (16), Ticketing (24), Ecommerce (23), Wallet (31, B3), Ledger (24, B2) |
| Geospatial Indexing | Uber (14), Proximity (13, B2), Geofencing (17, B3), Food Delivery (4, B2) |
| WAL | KV Store (10), Stock Exchange (28), CDC (31, B2), Event Sourcing (22), Consensus (30) |
| Circuit Breaker | Circuit Breaker (18, B2), Payment (16), Chat (7), Microservices (30) |

---

## Format of Each Concept

Every concept file follows the same structure:

- **Learning contract** at the top (time, prerequisites, where it appears)
- **Why interviewers ask this** — the evaluation objective
- **Deep dive** — the concept explained for interview application
- **Common interview traps** — the mistakes that cost rounds
- **Where this appears** — cross-reference to the 103 problems
- **5-minute revision card** — what to review the night before

Read the concepts first. Then the problems will feel like recognition, not memorization.