export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────────┐
│                        ORDER ENTRY LAYER                                    │
│                                                                             │
│  Broker/Algo ──► FIX Gateway          Retail App ──► REST/WS Gateway        │
│                    │                                     │                  │
│                    └─────────────┬───────────────────────┘                  │
│                                  │                                          │
│                           ┌──────▼───────┐                                  │
│                           │   Order      │                                  │
│                           │   Router     │                                  │
│                           │  (validate   │                                  │
│                           │   format,    │                                  │
│                           │   auth,      │                                  │
│                           │   normalize  │                                  │
│                           │   to internal│                                  │
│                           │   format)    │                                  │
│                           └──────┬───────┘                                  │
│                                  │                                          │
│                           ┌──────▼───────┐                                  │
│                           │  Pre-Trade   │                                  │
│                           │  Risk        │                                  │
│                           │  Engine      │                                  │
│                           │              │                                  │
│                           │  - Fat-finger│ (qty > 100K or price > 2x last)  │
│                           │  - Position  │ (net exposure < limit per firm)  │
│                           │    limits    │                                  │
│                           │  - Order rate│ (< 5K orders/sec per firm)       │
│                           │    throttle  │                                  │
│                           │  - Self-trade│ (prevent same firm buy+sell)     │
│                           │    prevention│                                  │
│                           │  - Kill      │                                  │
│                           │    switch    │ (emergency halt per firm)        │
│                           └──────┬───────┘                                  │
│                                  │                                          │
│                           REJECT │ (if risk check fails → immediate NAK)    │
│                                  │                                          │
└──────────────────────────────────│──────────────────────────────────────────┘
                                   │
┌──────────────────────────────────│──────────────────────────────────────────┐
│                    CORE MATCHING LAYER                                      │
│                                  │                                          │
│                           ┌──────▼──────┐                                   │
│                           │  Sequencer  │ (single-threaded per partition)   │
│                           │             │                                   │
│                           │  Assign     │                                   │
│                           │  seq_num    │                                   │
│                           │  (monotonic │                                   │
│                           │   counter)  │                                   │
│                           │             │                                   │
│                           │  Write to   │                                   │
│                           │  WAL (NVMe) │                                   │
│                           │  + replicate│                                   │
│                           │  to standby │                                   │
│                           └──────┬──────┘                                   │
│                                  │                                          │
│            ┌─────────────────────┼─────────────────────┐                    │
│            │                     │                     │                    │
│     ┌──────▼──────┐       ┌──────▼──────┐       ┌──────▼──────┐             │
│     │  Matching   │       │  Matching   │       │  Matching   │             │
│     │  Engine     │       │  Engine     │       │  Engine     │             │
│     │  Partition 1│       │  Partition 2│       │  Partition N│             │
│     │             │       │             │       │             │             │
│     │  AAPL, MSFT │       │  GOOGL,AMZN │       │  SPY, QQQ   │             │
│     │  TSLA, META │       │  NVDA, NFLX │       │  IWM, ...   │             │
│     │             │       │             │       │             │             │
│     │  Single-    │       │  Single-    │       │  Single-    │             │
│     │  threaded   │       │  threaded   │       │  threaded   │             │
│     │  per        │       │  per        │       │  per        │             │ 
│     │  instrument │       │  instrument │       │  instrument │             │
│     │             │       │             │       │             │             │
│     │  Ring Buffer│       │  Ring Buffer│       │  Ring Buffer│             │
│     │  (LMAX      │       │  (LMAX      │       │   Disruptor)│             │
│     │   Disruptor)│       │   Disruptor)│       │   Disruptor)│             │
│     └──────┬──────┘       └──────┬──────┘       └──────┬──────┘             │
│            │                     │                     │                    │
│            └─────────────────────┼─────────────────────┘                    │
│                                  │                                          │
│                    Outputs per matched event:                               │
│                    1. Execution Report (ACK/fill/cancel confirm)            │
│                    2. Trade Record (buyer, seller, price, qty)              │
│                    3. Order Book Delta (price level change)                 │
│                                  │                                          │
└──────────────────────────────────│──────────────────────────────────────────┘
                                   │
┌──────────────────────────────────│─────────────────────────────────────────┐
│                    OUTPUT / DOWNSTREAM LAYER                               │
│                                  │                                         │
│         ┌────────────────────────┼────────────────────┐                    │
│         │                        │                    │                    │
│  ┌──────▼──────┐          ┌──────▼──────┐      ┌──────▼───────┐            │
│  │  Execution  │          │  Market     │      │  Trade       │            │
│  │  Report     │          │  Data       │      │  Store       │            │
│  │  Publisher  │          │  Publisher  │      │  (Write-     │            │
│  │             │          │             │      │   Behind)    │            │
│  │  FIX/WS     │          │  Multicast  │      │              │            │
│  │  back to    │          │  UDP to all │      │  Batch WAL   │            │
│  │  client     │          │  subscribers│      │  entries to  │            │
│  │  (< 1μs)    │          │             │      │  PostgreSQL  │            │
│  └─────────────┘          │  L1: BBO    │      │  every 1s    │            │
│                           │  L2: 10-deep│      │              │            │
│                           │  L3: Full   │      │  Async:      │            │
│                           │    book     │      │  non-critical│            │
│                           │  Trades tape│      │  path        │            │
│                           └──────┬──────┘      └──────┬───────┘            │
│                                  │                    │                    │
│                           ┌──────▼──────┐      ┌──────▼──────┐             │
│                           │  Kafka      │      │  PostgreSQL │             │
│                           │  (market-   │      │  (orders,   │             │
│                           │   data for  │      │   trades,   │             │
│                           │   analytics,│      │   audit log)│             │
│                           │   compliance│      │             │             │
│                           │   tape)     │      │             │             │
│                           └─────────────┘      └─────────────┘             │
│                                                                            │
│  ┌─────────────┐          ┌──────────────┐      ┌─────────────┐            │
│  │  Clearing   │          │  Surveillance│      │  Drop Copy  │            │
│  │  Service    │          │  Engine      │      │  Service    │            │
│  │  (net       │          │  (detect     │      │  (real-time │            │
│  │   positions,│          │   wash       │      │   trade copy│            │
│  │   margin    │          │   trading,   │      │   to brokers│            │
│  │   calc,     │          │   spoofing,  │      │   for their │            │
│  │   settlement│          │   layering)  │      │   records)  │            │
│  │   T+1)      │          │              │      │             │            │
│  └─────────────┘          └──────────────┘      └─────────────┘            │
└────────────────────────────────────────────────────────────────────────────┘
`;

export const orderFlowSequenceAscii = `
Order-to-Trade Sequence:

Broker           FIX GW         Order Router     Risk Engine      Sequencer        Matching Engine    Exec Reporter    Mkt Data Pub
  │                │                │                │                │                │                │                │
  │── New Order ──►│                │                │                │                │                │                │
  │  (AAPL, Buy    │                │                │                │                │                │                │
  │   100@$150.10) │                │                │                │                │                │                │
  │                │── parse FIX ──►│                │                │                │                │                │
  │                │                │── validate ───►│                │                │                │                │
  │                │                │   auth, format │                │                │                │                │
  │                │                │                │── risk checks: │                │                │                │
  │                │                │                │   (kill, fat,  │                │                │                │
  │                │                │                │    rate, pos)  │                │                │                │
  │                │                │                │                │                │                │                │
  │                │                │  ◄── PASS ─────│                │                │                │                │
  │                │                │                │                │                │                │                │
  │                │                │────────────────────────────────►│                │                │                │
  │                │                │                │                │── assign seq   │                │                │
  │                │                │                │                │── write WAL    │                │                │
  │                │                │                │                │── replicate    │                │                │
  │                │                │                │                │── publish ────►│                │                │
  │                │                │                │                │   ring buffer  │── lookup AAPL  │                │
  │                │                │                │                │                │── match/fill   │                │
  │                │                │                │                │                │── update book  │                │
  │                │                │                │                │                │                │                │
  │                │                │                │                │                │── exec report ►│                │
  │◄───────────────│◄───────────────│────────────────│────────────────│────────────────│◄───────────────│── FIX to       │
  │  Fill confirm  │                │                │                │                │                │   buyer/seller │
  │  (< 10μs e2e)  │                │                │                │                │                │                │
  │                │                │                │                │                │                │ (async)        │
  │                │                │                │                │                │── book delta ──│───────────────►│
  │                │                │                │                │                │                │   Multicast UDP│
`;
