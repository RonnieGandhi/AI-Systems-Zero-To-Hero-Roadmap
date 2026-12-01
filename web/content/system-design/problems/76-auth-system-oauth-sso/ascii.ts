export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    TOKEN VALIDATION (HOT PATH)                         │
│                                                                        │
│  Every API Call:                                                       │
│  Client ──> API Gateway ──> JWT Validation (stateless, < 1ms)          │
│                │               │                                       │
│                │    ┌──────────▼───────────┐                           │
│                │    │ JWKS Cache           │   Routine rotation:       │
│                │    │ (public keys for     │    publish new kid first, │
│                │    │  signature verify)   │    old kid verify-only 30d│
│                │    │ Refreshed every 1h,  │   Compromise:             │
│                │    │  forced on unknown   │    kid removed at once,   │
│                │    │  kid                 │    pushed to gateways,    │
│                │    └──────────┬───────────┘    never verify-only      │
│                │               │   Standby region key: pre-published   │
│                │    ┌──────────▼───────────┐                           │
│                │    │ Redis (optional      │                           │
│                │    │  revocation check:   │                           │
│                │    │  revoked_token:{jti})│                           │
│                │    └──────────────────────┘                           │
│                │                                                       │
│                v (if valid, total p99 < 5ms)                           │
│         Downstream Service (with user_id, roles from JWT)              │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                   AUTH SERVICE (LOGIN/SIGNUP PATH)                     │
│                                                                        │
│  Client ──> API Gateway ──> Auth Service                               │
│                                  │                                     │
│        ┌────────────┬────────────┼─────────────┬──────────────┐        │
│        │            │            │             │              │        │
│  ┌─────▼─────┐ ┌────▼─────┐ ┌────▼──────┐ ┌────▼─────┐ ┌──────▼────┐   │
│  │ User      │ │ Token    │ │ MFA       │ │ Social   │ │ Session   │   │
│  │ Service   │ │ Service  │ │ Service   │ │ Login    │ │ Manager   │   │
│  │           │ │          │ │           │ │ Service  │ │           │   │
│  │ - register│ │ - issue  │ │ - TOTP    │ │          │ │ - track   │   │
│  │ - login   │ │   JWT    │ │   verify  │ │ - Google │ │   active  │   │
│  │ - password│ │ - refresh│ │ - SMS OTP │ │ - GitHub │ │   sessions│   │
│  │   reset   │ │   tokens │ │ - WebAuthn│ │ - Apple  │ │ - device  │   │
│  │ - profile │ │ - revoke │ │   /passkey│ │ - SAML   │ │   tracking│   │
│  │   mgmt    │ │          │ │           │ │   IdPs   │ │ - revoke  │   │
│  └─────┬─────┘ └───┬──────┘ └───┬───────┘ └───┬──────┘ └────┬──────┘   │
│        │           │            │             │             │          │
│  ┌─────▼───────────▼────────────▼─────────────▼─────────────▼─────┐    │
│  │                    PostgreSQL                                  │    │
│  │ users, refresh_tokens (sharded by user_id), user_roles,        │    │
│  │ role_permissions, oauth_clients, social_accounts               │    │
│  └────────────────────────────────────────────────────────────────┘    │
│                                                                        │
│  ┌──────────────────┐     ┌────────────────┐     ┌──────────────────┐  │
│  │    Redis         │     │ Kafka          │     │ Threat Detection │  │
│  │ - sessions       │     │ (auth-events,  │     │ Service          │  │
│  │ - revoked tokens │     │ revocation bus)│     │ - credential     │  │
│  │ - login attempts │     └───────┬────────┘     │   stuffing detect│  │
│  │ - auth codes     │             │              │ - impossible     │  │
│  │ - permissions    │     ┌───────▼────────┐     │   travel (geo)   │  │
│  │   cache          │     │ Audit Log      │     │ - brute force    │  │
│  └──────────────────┘     │ Service        │     │   detection      │  │
│                           │ (ClickHouse:   │     │ - compromised    │  │
│                           │  login history,│     │   credential     │  │
│                           │  geo analysis, │     │   check (HIBP)   │  │
│                           │  anomalies)    │     └──────────────────┘  │
│                           └────────────────┘                           │
└────────────────────────────────────────────────────────────────────────┘
`;
