export const architectureAscii = `
                              ┌─────────────┐
                              │   Clients   │
                              │(Browser/API)│
                              └──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │    CDN      │  ← Cache read-only paste pages at edge
                              │(CloudFront) │    (static pastes served without origin hit)
                              └──────┬──────┘
                                     │ (on miss / write)
                              ┌──────▼──────┐
                              │  DNS +      │
                              │  Global LB  │  ← GeoDNS routes to nearest region
                              └──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │ API Gateway │  ← Rate limiting, CAPTCHA, auth, SSL
                              └──────┬──────┘
                                     │
                  ┌──────────────────┼──────────────────┐
                  │                  │                  │
           ┌──────▼──────┐   ┌──────▼──────┐   ┌──────▼──────┐
           │ Write       │   │ Read        │   │ Delete/     │
           │ Service     │   │ Service     │   │ Expiry Svc  │
           └──────┬──────┘   └──────┬──────┘   └──────┬──────┘
                  │                  │                  │
           ┌──────▼──────┐   ┌──────▼──────┐          │
           │  Key Gen    │   │   Redis     │          │
           │  Service    │   │   Cluster   │  ← Cache hot pastes; TTL aligned to expiry
           │  (KGS)      │   │   (Cache)   │
           └──────┬──────┘   └──────┬──────┘
                  │                  │ (cache miss)
                  │           ┌──────▼──────┐
                  │           │  MySQL      │  ← Paste metadata (key, expiry, user, lang)
                  │           │  (Vitess /  │
                  │           │  RDS)       │
                  └───────────┴──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │   S3        │  ← Paste content (up to 10 MB each)
                              │ (Object     │    Prefixed: pastes/{2chars}/{key}
                              │  Store)     │
                              └─────────────┘

           ┌─────────────────────────────────────────┐
           │            Background Workers            │
           │  ┌──────────────┐   ┌──────────────┐    │
           │  │ Cleanup      │   │ Analytics    │    │
           │  │ Worker       │   │ Worker       │    │
           │  │ (hourly scan │   │ (Kafka →     │    │
           │  │  for expired │   │  ClickHouse) │    │
           │  │  pastes)     │   │              │    │
           │  └──────────────┘   └──────────────┘    │
           └─────────────────────────────────────────┘
`;
