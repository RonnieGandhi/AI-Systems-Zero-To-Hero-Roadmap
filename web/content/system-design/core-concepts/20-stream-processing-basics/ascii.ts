export const diagram1 = `
                              Event Time vs Processing Time Windows
                              
   Event Generated           Network Latency           Event Processed
    (Event Time)             (Variable Delay)          (Processing Time)
  ┌───────────────┐          ┌──────────────┐          ┌───────────────┐
  │  T = 10:00:00 │ ────────►│  Queue / Lag │ ────────►│  T = 10:05:00 │
  └───────────────┘          └──────────────┘          └───────────────┘
  
                               Sliding Window & Watermark Advancing
                               
  Window Bounds: [10:00:00 to 10:05:00]
  ┌───────────────────────────────────────────────────┐
  │  Event 1 (10:01)    Event 2 (10:03)    [Delayed]  │◄─── Watermark: T = 10:05:00
  └───────────────────────────────────────────────────┘     (Emits finalized results,
                                                             discards window state)`;
