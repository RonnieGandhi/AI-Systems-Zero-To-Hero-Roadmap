export const diagram1 = `
        API Contract Layers (Sync + Async)
  Client / Mobile
        │
        ▼
  ┌─────────────┐     OpenAPI / Protobuf spec (versioned)
  │ API Gateway │ ───────────────────────────────────────► Contract CI checks
  └──────┬──────┘
         │ REST / gRPC
         ▼
  ┌─────────────┐     Local DB txn
  │  Service A  │ ──► outbox table ──► message bus ──► Service B (consumer)
  └─────────────┘
         │
         ▼
  Standard error envelope + idempotency-key header on mutating routes`;

export const diagram2 = `
        Versioning Strategy: Expand → Migrate → Contract
  v1 clients ──► /v1/orders  (legacy fields)
  v2 clients ──► /v2/orders  (additive fields, same semantics)
                      │
                      ▼
            Sunset v1 after dual-read window + metrics show <1% v1 traffic`;

export const diagram3 = `
        Idempotent Write Path
  POST /payments  +  Idempotency-Key: uuid-7f3a
        │
        ▼
  ┌──────────────────────────────┐
  │ Idempotency store (24h TTL)  │
  │ key → response snapshot      │
  └──────────────────────────────┘
        │ cache hit → return stored 201/409
        │ miss    → execute payment + persist snapshot`;

export const diagram4 = ``;
export const diagram5 = ``;
export const diagram6 = ``;
