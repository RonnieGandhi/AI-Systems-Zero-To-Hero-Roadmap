export const architectureAscii = `
┌─────────────┐     ┌──────────────┐     ┌─────────────┐
│  Service A  │     │  Service B   │     │  Scheduler  │
│  (e.g., SN) │     │ (e.g., Order)│     │  (Cron/     │
└──────┬──────┘     └──────┬───────┘     │  Campaigns) │
       │                   │             └──────┬──────┘
       └───────────────────┼────────────────────┘
                           │
                     ┌─────▼───────┐
                     │ Notification│
                     │   Service   │   ← Validates, enriches, fans out
                     │   (API)     │
                     └──────┬──────┘
                            │
                     ┌──────▼───────┐
                     │ User Pref &  │   ← Check: does user want this channel?
                     │ Template Svc │
                     └──────┬───────┘
                            │
                     ┌──────▼───────┐
                     │    Kafka     │   ← Durable message queue
                     │  (by channel)│
                     │              │
                     │ Topics:      │
                     │  push_notif  │
                     │  email_notif │
                     │  sms_notif   │
                     │  notif_status│
                     └──┬─────┬───┬─┘
                        │     │   │
          ┌─────────────┘     │   └─────────────┐
          │                   │                 │
   ┌──────▼──────┐     ┌──────▼──────┐   ┌──────▼──────┐
   │ Push Worker │     │ Email Worker│   │ SMS Worker  │
   │ Pool        │     │ Pool        │   │ Pool        │
   └──────┬──────┘     └──────┬──────┘   └──────┬──────┘
          │                   │                 │
   ┌──────▼──────┐     ┌──────▼──────┐   ┌──────▼──────┐
   │   APNs      │     │  SendGrid   │   │  Twilio     │
   │   FCM       │     │  SES        │   │  Nexmo      │
   │  (Push)     │     │  (Email)    │   │  (SMS)      │
   └─────────────┘     └─────────────┘   └─────────────┘
          │                    │                 │
          └────────────────────┼─────────────────┘
                               │
                     ┌─────────▼─────────┐
                     │ Delivery Tracker  │  ← Callback/webhook from providers
                     │ (Status Updates)  │
                     └─────────┬─────────┘
                               │
                ┌──────────────┼──────────────┐
                │              │              │
         ┌──────▼──────┐  ┌────▼────┐  ┌──────▼──────┐
         │ Cassandra   │  │  Redis  │  │ ClickHouse  │
         │ (Notif Log) │  │ (Dedup) │  │ (Analytics) │
         └─────────────┘  └─────────┘  └─────────────┘
`;
