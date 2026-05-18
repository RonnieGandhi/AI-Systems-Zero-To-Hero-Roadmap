export const diagram1 = `Trace: user_click_to_checkout  (trace_id: abc123)
├── Span: API Gateway  (10ms)
│   ├── Span: Auth Service (5ms)
│   ├── Span: Order Service (100ms)
│   │   ├── Span: Validate Order (20ms)
│   │   ├── Span: Reserve Inventory (50ms)
│   │   │   └── Span: DB Query (30ms)
│   │   └── Span: Process Payment (30ms)
│   └── Span: Notification (15ms)`;

export const diagram2 = `Service A → Service B → Service C
   │            │            │
   └──────  Log spans  ──────┘
              │
        Trace Collector
              │
        ┌─────┴─────┐
        │  Sampling  │
        └─────┬─────┘
              │
        Trace Storage (Elasticsearch, Cassandra, ClickHouse)
              │
        Trace UI (Jaeger, Grafana Tempo)`;

export const diagram3 = `1. Page (urgent): "Checkout failure rate > 1% for 5 minutes" → wake someone up
2. Ticket: "Cache hit ratio dropped below 90%" → investigate during work hours
3. Dashboard: "Order creation QPS" → informational, no alert
4. No alert: Debug logs, detailed metrics → cost money; don't alert on them`;

