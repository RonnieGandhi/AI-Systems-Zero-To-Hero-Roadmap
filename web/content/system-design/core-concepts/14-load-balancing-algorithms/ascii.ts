export const diagram1 = `Request cost uniform?
  ├─ Yes → Round Robin or Weighted Round Robin (simple, predictable)
  └─ No  → Least Response Time / EWMA

Long-lived connections (WebSocket/streaming)?
  └─ Yes → Least Connections + session draining on deploy

Need session persistence?
  ├─ Yes, but with minimal disruption → Consistent Hashing
  └─ Yes, and simple → Cookie-based sticky session (L7)

Heterogeneous hardware?
  └─ Yes → Weighted Round Robin or Weighted Least Connections

Latency-critical?
  └─ Yes → Least Response Time + outlier ejection`;

