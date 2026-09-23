export const architectureAscii = `
   ┌─────────────┐       ┌──────────────┐       ┌─────────────┐
   │  Service A  │       │  Service B   │       │  Scheduler  │
   │(e.g., Auth) │       │(e.g., Orders)│       │ (Campaigns) │
   └──────┬──────┘       └──────┬───────┘       └──────┬──────┘
          │                     │                      │
          └─────────────────────┼──────────────────────┘
                                │
                        ┌───────▼───────┐       ┌───────────────────────┐
                        │ Notification  │◄─────►│         Redis         │
                        │ Service (API) │       │ (Dedup / Rate Limits) │
                        └───────┬───────┘       └───────────────────────┘
                                │ Ingress Processing:
                                │ • Validate & Check Idempotency (Redis)
                                │ • Filter Preferences & Quiet Hours
                                │ • Render Channel Templates
                                │ • Return 202 Accepted after durable enqueue
                                │
                        ┌───────▼───────┐
                        │     Kafka     │   ← Durable Asynchronous Buffer
                        │  (by channel) │
                        └──┬────┬─────┬─┘
                           │    │     │
            ┌──────────────┘    │     └──────────────┐
            │                   │                    │
     ┌──────▼──────┐     ┌──────▼──────┐      ┌──────▼──────┐
     │ Push Worker │     │ Email Worker│      │ SMS Worker  │
     │    Pool     │     │    Pool     │      │    Pool     │
     └──────┬──────┘     └──────┬──────┘      └──────┬──────┘
            │                   │                    │
     ┌──────▼──────┐     ┌──────▼──────┐      ┌──────▼──────┐
     │  APNs / FCM │     │ SendGrid/SES│      │Twilio/Nexmo │
     │   (Push)    │     │   (Email)   │      │    (SMS)    │
     └──────┬──────┘     └──────┬──────┘      └──────┬──────┘
            │                   │                    │
            └───────────────────┼────────────────────┘
                                │ Provider Callbacks / Webhooks
                                │ (Provider-specific status callbacks/webhooks)
                        ┌───────▼───────────┐
                        │ Delivery Tracker  │
                        │ (Status Updates)  │
                        └─────────┬─────────┘
                                  │
                   ┌──────────────┴──────────────┐
                   │                             │
            ┌──────▼──────┐               ┌──────▼──────┐
            │  Cassandra  │               │ ClickHouse  │
            │ (Notif Log) │               │ (Analytics) │
            └─────────────┘               └─────────────┘
`;
