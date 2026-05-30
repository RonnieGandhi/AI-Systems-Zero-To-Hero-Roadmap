export const diagram1 = `
        System Design Interview Timeline (45–60 min)
  ┌────────────┐   ┌────────────┐   ┌──────────────┐   ┌─────────────┐   ┌──────────┐
  │  Clarify   │ → │  Estimate  │ → │  HLD Sketch  │ → │ Deep Dives  │ → │ Wrap-up  │
  │  5–8 min   │   │  5–7 min   │   │  12–15 min   │   │  15–20 min  │   │  3 min   │
  └────────────┘   └────────────┘   └──────────────┘   └─────────────┘   └──────────┘
        │                 │                  │                  │
        ▼                 ▼                  ▼                  ▼
   Scope + NFRs      QPS / Storage      Boxes + arrows    Bottleneck +
   Assumptions       Bandwidth math      Read/Write paths  Failure modes`;

export const diagram2 = `
        Candidate Communication Loop (Drive the Session)
                    ┌─────────────────┐
                    │  Interviewer    │
                    └────────┬────────┘
                             │ prompts / probes
                             ▼
                    ┌─────────────────┐
         assumptions│    Candidate    │trade-offs stated aloud
         written────►│  (whiteboard)   │────►back-of-envelope
                    └────────┬────────┘
                             │ validates direction
                             ▼
                    ┌─────────────────┐
                    │  Next section   │
                    │  (only if prior │
                    │   is coherent)  │
                    └─────────────────┘`;

export const diagram3 = `
        Deep-Dive Focus Areas (Pick 2–3 Based on Problem)
  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
  │ Hot partition│  │ Cache layer  │  │ Consistency  │  │ Fan-out /    │
  │ / sharding   │  │ + eviction   │  │ + idempotency│  │ messaging    │
  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘`;

export const diagram4 = ``;
export const diagram5 = ``;
export const diagram6 = ``;
