export const diagram1 = `
  API contract layers — public surface vs internal mesh vs async callbacks

  ┌──────────────┐   HTTPS +        ┌─────────────────────┐
  │ Mobile / Web │ ─ Idempotency ─► │ API Gateway         │
  │   Client     │   Key, errors    │ TLS, auth, limits   │
  └──────────────┘                  └──────────┬──────────┘
                                               │ /v1 REST (versioned)
                                               ▼
                                      ┌─────────────────────┐
                                      │ Service mesh (gRPC) │
                                      │ strict protobuf     │
                                      └──────────┬──────────┘
                                               │
                    signed webhook POST ◄──────┘ (async event delivery + retry)
                    (HMAC + event_id dedupe)`;
