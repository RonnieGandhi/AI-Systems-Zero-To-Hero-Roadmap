export const diagram1 = `
  Overload defense on one request path (work flows down, pushback flows up)

  ┌────────────────────────────────────────────────────────────────────────────────────┐
  │ Clients: retry with jittered backoff, honor Retry-After, give up at the deadline   │
  └──────────────────────────┬─────────────────────────────────▲───────────────────────┘
                             │ requests                        │ 429 or 503 with Retry-After
  ┌──────────────────────────▼─────────────────────────────────┴───────────────────────┐
  │ 1  Gateway: rate limit per API key (policy, independent of system health)          │
  ├────────────────────────────────────────────────────────────────────────────────────┤
  │ 2  Admission control: in-flight cap, deadline check, priority class (live health)  │
  ├────────────────────────────────────────────────────────────────────────────────────┤
  │ 3  Bounded queue: 64 items, 200 ms max wait, drop expired items at the head        │
  └──────────────────────────┬─────────────────────────────────▲───────────────────────┘
                             │ work, pulled when ready         │ credits or demand (backpressure)
  ┌──────────────────────────▼─────────────────────────────────┴───────────────────────┐
  │ 4  Workers: prefetch window caps in-flight work per worker                         │
  ├────────────────────────────────────────────────────────────────────────────────────┤
  │ 5  Dependency calls: timeout, circuit breaker, bulkhead                            │
  └────────────────────────────────────────────────────────────────────────────────────┘

  Signals that drive every layer: queue age, saturation, p99, shed rate, retry rate`;

export const diagram2 = `
  Backpressure through a four stage pipeline (the window stage is the slow one)

  ┌────────────────────┐   ┌────────────────────┐   ┌────────────────────┐   ┌────────────────────┐
  │ Source             │   │ Map                │   │ Window aggregation │   │ Sink               │
  │ backpressured      │   │ 50% busy           │   │ 100% busy          │   │ 20% busy           │
  └────────────────────┘   └────────────────────┘   └────────────────────┘   └────────────────────┘
  input buffer:            input buffer:            input buffer:            input buffer:
    Kafka log, lag grows     filling                  FULL                     empty

  records flow right ─────────────────────────────────────────────────────────────────────────────►
  ◄────── credit grants flow left, zero credits means the sender must stop ────────────────────────

  Window frees buffers slowly, so it grants few credits to Map. Map's output
  stalls, so Map grants few credits to Source, and Source stops reading.
  The unread records stay in the Kafka log, where lag grows instead of memory.`;
