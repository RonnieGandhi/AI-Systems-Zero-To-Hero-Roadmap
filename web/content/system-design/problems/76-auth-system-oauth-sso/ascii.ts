export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────────┐
│                    TOKEN VALIDATION (HOT PATH)                         │
│                                                                        │
│  Every API Call:                                                       │
│  Client ──> API Gateway ──> JWT Validation (stateless, < 1ms)          │
│                │               │                                       │
│                │    ┌──────────v───────────┐                           │
│                │    │ JWKS Cache           │                           │
│                │    │ (public keys for     │                           │
│                │    │  signature verify)   │                           │
│                │    │ Refreshed every 1h   │                           │
│                │    └──────────┬───────────┘                           │
│                │               │                                       │
│                │    ┌──────────v───────────┐                           │
│                │    │ Redis (optional      │                           │
│                │    │  revocation check:   │                           │
│                │    │  revoked_token:{jti})│                           │
│                │    └──────────────────────┘                           │
│                │                                                       │
│                v (if valid)                                             │
│         Downstream Service (with user_id, roles from JWT)              │
└────────────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────────────┐
│                   AUTH SERVICE (LOGIN/SIGNUP PATH)                      │
│                                                                        │
│  Client ──> API Gateway ──> Auth Service                                │
│                                  │                                     │
│        ┌─────────────────────────┼───────────────────────────┐         │
│        │            │            │            │              │         │
│  ┌─────v─────┐ ┌───v──────┐ ┌───v──────┐ ┌───v──────┐ ┌────v──────┐  │
│  │ User      │ │ Token    │ │ MFA      │ │ Social   │ │ Session   │  │
│  │ Service   │ │ Service  │ │ Service  │ │ Login    │ │ Manager   │  │
│  │           │ │          │ │          │ │ Service  │ │           │  │
│  │ - register│ │ - issue  │ │ - TOTP   │ │          │ │ - track   │  │
│  │ - login   │ │   JWT    │ │   verify │ │ - Google │ │   active  │  │
│  │ - password│ │ - refresh│ │ - SMS OTP│ │ - GitHub │ │   sessions│  │
│  │   reset   │ │   tokens │ │ - WebAuthn│ │ - Apple │ │ - device  │  │
│  │ - profile │ │ - revoke │ │   /passkey│ │ - SAML  │ │   tracking│  │
│  │   mgmt    │ │          │ │          │ │   IdPs   │ │ - revoke  │  │
│  └─────┬─────┘ └───┼──────┘ └───┼──────┘ └───┼──────┘ └────┼──────┘  │
│        │            │            │            │              │         │
│  ┌─────v─────────────────────────────────────────────────────────┘    │
│  │                    PostgreSQL                                  │    │
│  │ users, refresh_tokens, user_roles, role_permissions,           │    │
│  │ oauth_clients, social_accounts, sessions, login_audit_log      │    │
│  └────────────────────────────────────────────────────────────────┘   │
│                                                                        │
│  ┌─────v───────────┘     ┌───────────────┘     ┌───────────────────┘   │
│  │    Redis         │     │ Kafka          │     │ Threat Detection │   │
│  │ - sessions       │     │ (auth-events)  │     │ Service          │   │
│  │ - revoked tokens │     │                │     │ - credential     │   │
│  │ - login attempts │     └───────┬────────┘     │   stuffing detect│   │
│  │ - auth codes     │             │              │ - impossible     │   │
│  │ - permissions    │     ┌───────v────────┐     │   travel (geo)   │   │
│  │   cache          │     │ Audit Log      │     │ - brute force    │   │
│  └──────────────────┘     │ Service        │     │   detection      │   │
│                           │ (ClickHouse —  │     │ - compromised    │   │
│                           │  login history,│     │   credential     │   │
│                           │  geo analysis, │     │   check (HIBP)   │   │
│                           │  anomalies)    │     └───────────────────┘  │
│                           └────────────────┘                           │
└────────────────────────────────────────────────────────────────────────┘
`;
