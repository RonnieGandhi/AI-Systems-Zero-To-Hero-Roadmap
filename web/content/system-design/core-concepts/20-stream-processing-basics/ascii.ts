export const diagram1 = `
        Event Time vs Processing Time (same event, two clocks)

   Event generated          Network / queue lag         Processed by engine
   (Event Time)             (variable delay)            (Processing Time)
  ┌───────────────┐         ┌──────────────┐           ┌───────────────┐
  │  T = 10:00:00 │ ───────►│  Kafka lag   │ ────────► │  T = 10:05:00 │
  └───────────────┘         └──────────────┘           └───────────────┘
        │                                                      │
        └──────────── window bounds use Event Time ────────────┘

  Tumbling window [10:00:00 – 10:05:00):
  ┌──────────────────────────────────────────────────────────────┐
  │ E1@10:01   E2@10:03   E3@10:04   [late E4@10:02 arrives]    │
  └──────────────────────────────────────────────────────────────┘
  Watermark = 10:05:00 → "all events with event-time < 10:05 assumed arrived"
                         → emit aggregate, close window (late E4 → side output if allowed)`;
