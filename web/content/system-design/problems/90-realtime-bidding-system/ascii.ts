export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                    PUBLISHER SIDE                                    │
│                                                                      │
│  User loads webpage → Ad tag (JavaScript) fires                      │
│  → Sends ad request to SSP (Supply-Side Platform)                    │
│  Contains: user_id/cookie, page_url, ad_slot_size, geo, device       │
└───────────────────────┬──────────────────────────────────────────────┘
                        │ HTTP/2 (~5ms to nearest edge)
┌───────────────────────▼────────────────────────────────────────────────┐
│               SSP / AD EXCHANGE (Our System)                           │
│  Server-side budget: 5+2+5+30+1+5 = 48ms of the 50ms deadline          │
│  ┌──────────────────────────────────────────────────────────────┐      │
│  │  Ad Request Handler (Edge Server, Stateless)                 │      │
│  │  1. Parse ad request, extract user signals                   │      │
│  │  2. Cookie match: map publisher cookie → internal user ID    │      │
│  │  3. Enrich with user profile (Redis lookup, < 2ms)           │      │
│  │  4. Check floor price for publisher                          │      │
│  │  5. Select eligible DSPs (targeting match, budget check)     │      │
│  │  6. Fan-out bid requests to DSPs (parallel HTTP/2, 30ms TO)  │      │
│  │  7. Collect responses, run auction                           │      │
│  │  8. Return winning ad creative to publisher                  │      │
│  └────────┬───────────────────────────────────┬─────────────────┘      │
│           │                                   │                        │
│  ┌────────▼─────────────┐        ┌────────────▼───────────────┐        │
│  │  User Data Service   │        │  Bid Fan-Out Engine        │        │
│  │  (Redis Cluster)     │        │                            │        │
│  │                      │        │  Parallel HTTP/2 to DSPs:  │        │
│  │  - User segments     │        │  ┌─────┐ ┌─────┐ ┌─────┐   │        │
│  │  - Interest profile  │        │  │DSP 1│ │DSP 2│ │DSP 3│   │        │
│  │  - Frequency caps    │        │  │ $2.5│ │ $3.1│ │ $1.8│   │        │
│  │  - Cookie map        │        │  └──┬──┘ └──┬──┘ └──┬──┘   │        │
│  │  Lookup: < 2ms       │        │     └───────┼───────┘      │        │
│  └──────────────────────┘        │      ┌──────▼──────┐       │        │
│                                  │      │  Auction    │       │        │
│                                  │      │  Engine     │       │        │
│                                  │      │ 1st price:  │       │        │
│                                  │      │ Winner=DSP2 │       │        │
│                                  │      │ Price=$3.10 │       │        │
│                                  │      └──────┬──────┘       │        │
│                                  └─────────────│──────────────┘        │
│                                                │                       │
│  ┌─────────────────────────────────────────────▼────────────────┐      │
│  │  Return + Post-Auction Processing                            │      │
│  │  1. Return ad markup (HTML/JS) to publisher (sync, 5ms)      │      │
│  │  2. Send win notification to DSP 2 (async HTTP)              │      │
│  │  3. Update frequency cap (Redis INCR, per user+campaign)     │      │
│  │  4. Update budget slice (Redis, Flink stop signal in ~5s)    │      │
│  │  5. Log auction to Kafka (async, fire-and-forget)            │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────┐      │
│  │  Async Pipeline (Kafka → Flink → ClickHouse)                 │      │
│  │                                                              │      │
│  │  Kafka topics:                                               │      │
│  │  - auction-logs: every auction (win/loss/no-bid per DSP)     │      │
│  │  - impression-events: rendered ads (billing event)           │      │
│  │  - win-notifications: winners per DSP (budget decrement)     │      │
│  │  - clicks: user clicked ad (attribution)                     │      │
│  │  - conversions: user completed action (purchase, signup)     │      │
│  │                                                              │      │
│  │  Flink jobs:                                                 │      │
│  │  - Budget tracking: spend per campaign, stop signals         │      │
│  │  - Fraud detection: bot patterns, click farms, IVT scoring   │      │
│  │  - Billing aggregation: hourly rollups by advertiser         │      │
│  │  - CTR/CVR computation: for model training data              │      │
│  │                                                              │      │
│  │  ClickHouse: OLAP for analytics dashboard                    │      │
│  │  - Spend by campaign, CTR by segment, fill rate by pub       │      │
│  └──────────────────────────────────────────────────────────────┘      │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
