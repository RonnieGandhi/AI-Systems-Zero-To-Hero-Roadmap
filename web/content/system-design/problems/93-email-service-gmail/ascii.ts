export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│  INBOUND PATH  (about 3.5M attempts/s, about 870K/s accepted)          │
│                                                                        │
│  External MTA ──SMTP──►  ┌──────────────────────┐                      │
│                          │  MX Gateway fleet    │                      │
│                          │  - TLS / STARTTLS    │                      │
│                          │  - Layer 1: IP rep,  │                      │
│                          │    rate limit, rDNS  │                      │
│                          │  - RCPT check (550)  │                      │
│                          │  - SPF at MAIL FROM  │                      │
│                          │  - DKIM + DMARC      │                      │
│                          │  - Layer 2: content  │                      │
│                          │    rules, URL, AV    │                      │
│                          └──────┬────────┬──────┘                      │
│     1. write raw MIME to staging│        │2. enqueue pointer           │
│                                 │        │   (Kafka acks=all)          │
│                  ┌──────────────▼──┐  ┌──▼─────────────────────┐       │
│                  │ Blob Store      │  │ Inbound Queue (Kafka)  │       │
│                  │ (staging copy)  │  │ incoming-emails        │       │
│                  └─────────────────┘  │ key = recipient user_id│       │
│                                       └──────────┬─────────────┘       │
│        3. only now return 250 OK to the sender   │                     │
│                                       ┌──────────▼─────────────┐       │
│                                       │ Layer 3: ML spam score │       │
│                                       │ (about 870K msgs/s)    │       │
│                                       │ > 0.85 Spam folder     │       │
│                                       │ 0.5 to 0.85 banner     │       │
│                                       └──────────┬─────────────┘       │
│                                       ┌──────────▼─────────────┐       │
│                                       │ Mail Delivery Agent    │       │
│                                       │ - parse MIME           │       │
│                                       │ - body + attachments   │       │
│                                       │   to Blob Store        │       │
│                                       │ - metadata rows        │       │
│                                       │ - user filters, labels │       │
│                                       │ - thread_id lookup     │       │
│                                       └───┬───────┬────────┬───┘       │
│                                  Search indexer       Push service     │
│                                  (async, ~5 s)     (FCM, APNs, WS)     │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│  OUTBOUND PATH                                                         │
│                                                                        │
│  Client ──HTTPS / SMTP submission──►  ┌─────────────────────────┐      │
│                                       │  Submission Service     │      │
│                                       │  - OAuth 2.0 auth       │      │
│                                       │  - Idempotency-Key      │      │
│                                       │  - 25 MB limit (413)    │      │
│                                       │  - rate limit, AV scan  │      │
│                                       └──────────┬──────────────┘      │
│                                                  │ body + metadata     │
│                                       ┌──────────▼──────────────┐      │
│                                       │  Outbound Queue (Kafka) │      │
│                                       │  outgoing-emails        │      │
│                                       │  key = recipient domain │      │
│                                       └──────────┬──────────────┘      │
│                                                  │                     │
│     recipient on our service: skip DNS + SMTP,   │                     │
│     hand to the inbound queue (same checks)      │                     │
│                                       ┌──────────▼──────────────┐      │
│                                       │  SMTP Sender workers    │      │
│                                       │  - DNS MX lookup        │      │
│                                       │  - DKIM signing         │      │
│                                       │  - STARTTLS to MTA      │      │
│                                       │  - 4xx: retry, backoff  │      │
│                                       │    (give up after 5 d)  │      │
│                                       │  - 5xx: bounce (DSN)    │      │
│                                       └─────────────────────────┘      │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│  STORAGE LAYER  (15 GB per user, 15 EB total)                          │
│                                                                        │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐      │
│  │ Metadata store   │  │ Blob Store       │  │ Search index     │      │
│  │ (Bigtable /      │  │ (S3 / GCS)       │  │ (Elasticsearch)  │      │
│  │  Cassandra)      │  │                  │  │                  │      │
│  │                  │  │ - bodies         │  │ - subject, body  │      │
│  │ mail rows:       │  │ - attachments    │  │ - from, to       │      │
│  │ user:rev_ts:id   │  │   keyed by       │  │ - labels, dates  │      │
│  │ label index:     │  │   tenant+SHA-256 │  │ - routed by      │      │
│  │ user:label:ts:id │  │ - ref counts in  │  │   user_id        │      │
│  │ thread index:    │  │   metadata store │  │ - rebuildable    │      │
│  │ user:thread:id   │  │                  │  │   from the other │      │
│  │ msgid index      │  │                  │  │   two stores     │      │
│  └──────────────────┘  └──────────────────┘  └──────────────────┘      │
│                                                                        │
│  ┌────────────────────────────────┐                                    │
│  │ Redis cache                    │                                    │
│  │ - inbox top 50 per user        │                                    │
│  │ - unread count per label       │                                    │
│  │ - contact autocomplete         │                                    │
│  └────────────────────────────────┘                                    │
└────────────────────────────────────────────────────────────────────────┘
`;
