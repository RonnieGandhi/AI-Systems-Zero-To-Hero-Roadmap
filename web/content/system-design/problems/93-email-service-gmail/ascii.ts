export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    EMAIL FLOW                                          │
│                                                                        │
│  SENDING:                                                              │
│  User composes → SMTP Service → Queue → Delivery Pipeline              │
│                                                                        │
│  RECEIVING:                                                            │
│  External SMTP → MX Records → Inbound SMTP → Spam Filter               │
│  → Store in Mailbox → Index → Push Notification                        │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│  INBOUND PATH                                                          │
│                                                                        │
│  External MTA ──SMTP──►  ┌──────────────────────┐                      │
│                          │  MX Gateway          │                      │
│                          │  (SMTP receiver)     │                      │
│                          │  - TLS/STARTTLS      │                      │
│                          │  - SPF/DKIM/DMARC    │                      │
│                          │    validation        │                      │
│                          │  - Rate limiting     │                      │
│                          │  - Connection-level  │                      │
│                          │    spam filtering    │                      │
│                          └──────────┬───────────┘                      │
│                                     │                                  │
│                          ┌──────────▼───────────────┐                  │
│                          │  Inbound Queue (Kafka)   │                  │
│                          │  Topic: incoming-emails  │                  │
│                          │  (partition by recipient │                  │
│                          │   domain for fair load)  │                  │
│                          └──────────┬───────────────┘                  │
│                                     │                                  │
│                          ┌──────────▼───────────────┐                  │
│                          │  Spam & Phishing         │                  │
│                          │  Filter                  │                  │
│                          │                          │                  │
│                          │  Layer 1: Rules          │                  │
│                          │  - Blocklists (IP/domain)│                  │
│                          │  - SPF/DKIM fail         │                  │
│                          │  - Known spam patterns   │                  │
│                          │                          │                  │
│                          │  Layer 2: ML Model       │                  │
│                          │  - NLP on subject+body   │                  │
│                          │  - Sender reputation     │                  │
│                          │  - Link analysis         │                  │
│                          │  - Image analysis        │                  │
│                          │  - User feedback (not    │                  │
│                          │    spam / is spam)       │                  │
│                          │                          │                  │
│                          │  Result: HAM / SPAM      │                  │
│                          │  Score: 0.0-1.0          │                  │
│                          └──────────┬───────────────┘                  │
│                                     │                                  │
│                          ┌──────────▼─────────────┐                    │
│                          │  Mail Delivery Agent   │                    │
│                          │  - Store email blob    │                    │
│                          │    (Blob Store / S3)   │                    │
│                          │  - Store metadata      │                    │
│                          │    (Bigtable/Cassandra)│                    │
│                          │  - Index for search    │                    │
│                          │    (Elasticsearch)     │                    │
│                          │  - Apply user filters  │                    │
│                          │  - Push notification   │                    │
│                          └────────────────────────┘                    │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│  OUTBOUND PATH                                                         │
│                                                                        │
│  Client ──REST/SMTP──►  ┌─────────────────────────┐                    │
│                         │  Submission Service     │                    │
│                         │  - Auth (OAuth 2.0)     │                    │
│                         │  - Compose validation   │                    │
│                         │  - Attachment virus scan│                    │
│                         │  - Rate limiting        │                    │
│                         └──────────┬──────────────┘                    │
│                                    │                                   │
│                         ┌──────────▼──────────────┐                    │
│                         │  Outbound Queue (Kafka) │                    │
│                         │  Topic: outgoing-emails │                    │
│                         └──────────┬──────────────┘                    │
│                                    │                                   │
│                         ┌──────────▼──────────────┐                    │
│                         │  SMTP Sender            │                    │
│                         │  - DNS MX lookup        │                    │
│                         │  - DKIM signing         │                    │
│                         │  - TLS connection to    │                    │
│                         │    recipient MTA        │                    │
│                         │  - Retry with backoff   │                    │
│                         │    (up to 72h per RFC)  │                    │
│                         │  - Bounce handling      │                    │
│                         └─────────────────────────┘                    │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│  STORAGE LAYER                                                         │
│                                                                        │
│  ┌────────────────┐  ┌──────────────────┐  ┌──────────────────┐        │
│  │ Metadata DB    │  │ Blob Store       │  │ Search Index     │        │
│  │ (Bigtable/     │  │ (S3 / GCS)       │  │ (Elasticsearch)  │        │
│  │  Cassandra)    │  │                  │  │                  │        │
│  │                │  │ - Email bodies   │  │ - Subject, body  │        │
│  │ - user_id      │  │ - Attachments    │  │ - From, to       │        │
│  │ - email_id     │  │ - Inline images  │  │ - Labels, dates  │        │
│  │ - subject      │  │ - Keyed by       │  │ - Attachment name│        │
│  │ - from/to      │  │   email_id       │  │ - Per-user index │        │
│  │ - labels/folder│  │                  │  │   partition      │        │
│  │ - thread_id    │  │ Deduplication:   │  │                  │        │
│  │ - snippet      │  │ same attachment  │  │                  │        │
│  │ - is_read      │  │ sent to 100      │  │                  │        │
│  │ - timestamp    │  │ people → store   │  │                  │        │
│  │ - blob_ref     │  │ once (content    │  │                  │        │
│  │                │  │ hash dedup)      │  │                  │        │
│  └────────────────┘  └──────────────────┘  └──────────────────┘        │
│                                                                        │
│  ┌────────────────────────────────┐                                    │
│  │ Redis Cache                    │                                    │
│  │ - Recent emails (inbox top 50) │                                    │
│  │ - Unread count per label       │                                    │
│  │ - Contact autocomplete trie    │                                    │
│  └────────────────────────────────┘                                    │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
`;
