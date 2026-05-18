export const diagram1 = `Watermark at T = 10:05:00 says: "We believe all events with event_time < 10:05:00 have been received."

When watermark advances past a window's end:
  → Window is finalized
  → Results emitted
  → Window state can be discarded`;

