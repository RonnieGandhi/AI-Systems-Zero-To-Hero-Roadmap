export const diagram1 = `
  Schema evolution — backward-compatible Protobuf field adds

  v1 schema (producer)                 v2 schema (new producer)
  ┌──────────────────────┐             ┌──────────────────────┐
  │ message User {       │             │ message User {       │
  │   int32 id = 1;      │             │   int32 id = 1;      │
  │   string name = 2;   │             │   string name = 2;   │
  │ }                    │             │   string email = 3;   │  ← new field
  └──────────────────────┘             │ }                    │
           │                           └──────────────────────┘
           │  bytes on wire                      │
           ▼                                       ▼
  ┌────────────────────────────────────────────────────────────┐
  │  Kafka topic (Schema Registry enforces compatibility)      │
  └────────────────────────────────────────────────────────────┘
           │                                       │
           ▼                                       ▼
  v1 consumer (old)                    v2 consumer (new)
  reads id + name                      reads id + name + email
  ignores unknown field 3 ✓            backward + forward compatible ✓

  Rule: never reuse field numbers; optional fields default safely`;
