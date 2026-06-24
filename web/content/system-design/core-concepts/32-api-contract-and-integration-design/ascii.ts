export const diagram1 = `
        API Contract Layers (Public ↔ Internal)
  ┌──────────────┐     HTTPS      ┌─────────────────────┐
  │ Mobile / Web │ ─────────────► │ API Gateway / Proxy │
  │   Client     │   Idempotency  │  TLS, Auth, Limits  │
  └──────────────┘   Key + Errors └──────────┬──────────┘
                                             │ versioned REST
                                             ▼
                                    ┌─────────────────────┐
                                    │  Service Mesh (gRPC) │
                                    │  strict protobuf     │
                                    └─────────────────────┘
                                             │
                    webhook callback ◄───────┘
                    (signed POST + retry)`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
export const diagram6 = ``;
