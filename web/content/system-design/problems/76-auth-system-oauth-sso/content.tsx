import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable } from "@/content/components";
import { buildApiErrors } from "@/content/system-design/common-api-errors";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total users", calculation: "Given", value: "1B" },
  { metric: "Login requests / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "50K" },
  { metric: "Token validation / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "500K" },
  { metric: "Token refresh / sec", calculation: "Derived from daily volume ÷ 86400 (+ peak factor)", value: "10K" },
  { metric: "Active sessions", calculation: "Given", value: "500M" },
];

const ftRows = [
  { concern: "Auth service down", solution: "JWTs still validated at gateway (stateless); only login/refresh affected" },
  { concern: "Redis down", solution: "Token validation falls back to JWT-only (no revocation check)" },
  { concern: "Brute force", solution: "Rate limit: 5 login attempts per 15 min per email; CAPTCHA after 3 failures" },
  { concern: "Credential stuffing", solution: "Check passwords against HaveIBeenPwned API; flag compromised accounts" },
  { concern: "Token theft", solution: "Short access token TTL (15 min); refresh token rotation; device binding" },
  { concern: "Key compromise", solution: "Key rotation: new signing key monthly; old keys valid for verification only" },
];

const commonApiErrors = buildApiErrors(["auth"], []);

const kafkaEventDesign = `Topic: auth-events
  Partitions: 64
  Partition key: user_id
  Retention: 90 days (audit + threat detection)

Producer: Auth Service on login, logout, token refresh, MFA, password reset
  Event: { event_id, user_id, event_type, ip, geo, device_fingerprint, success, timestamp }

Consumer groups:
  1. audit-log: ClickHouse login history, geo analysis, anomaly detection
  2. threat-detection: credential stuffing, impossible travel, brute force
  3. revocation-broadcast: token revoke events to all regional Redis clusters

Sync path: JWT validation at API Gateway < 1ms (stateless JWKS cache)
Async path: audit and threat detection never block login response
DLQ: auth-events-dlq`;

export const content: ProblemContent = {
  slug: "76-auth-system-oauth-sso",
  quickCard: {
    kind: "hld",
    archetype: "A federation hub where the gateway validates signed JWTs statelessly at 500K per second, while the costly login and refresh paths stay on the auth service.",
    decisions: [
      { choice: "Authorization code with PKCE, never implicit", why: "An intercepted code cannot be exchanged without the `code_verifier`, and no client secret sits in a mobile binary." },
      { choice: "RS256 JWT checked at the gateway against a cached JWKS", why: "Validation needs no call to the auth service, and any service can verify without a shared secret." },
      { choice: "15 minute access tokens with rotating refresh tokens", why: "Reuse of an invalidated refresh token signals theft and revokes every token for that user." },
      { choice: "Redis blocklist keyed by `jti` with TTL equal to remaining life", why: "It allows emergency revoke before expiry and cleans itself up as tokens expire." },
      { choice: "Argon2id for password hashing", why: "At 64MB and about 200ms per hash, GPU attacks become infeasible, but login becomes the CPU-bound path." },
    ],
    numbers: [
      { label: "token validations per second", value: "500K" },
      { label: "login requests per second", value: "50K" },
      { label: "total users", value: "1B" },
      { label: "token validation latency target", value: "< 5 ms" },
    ],
    failures: [
      { what: "Signing key compromised", fix: "Pull the bad `kid` from JWKS, bump `token_version` for all users, force re-login and audit tokens signed with that key." },
      { what: "Credential stuffing attack", fix: "Limit 5 failures per email per 15 minutes and 50 per IP per hour, add CAPTCHA after 3 and check passwords against HaveIBeenPwned." },
      { what: "Redis revocation store goes down", fix: "Gateway falls back to JWT-only validation, accepting revoked tokens briefly. Shorten access TTL meanwhile and restore Redis from a replica." },
    ],
    followUps: [
      "How do you enforce RBAC at 500K checks per second without a policy call on each one?",
      "What breaks first at 10x traffic, and why is it not the gateway?",
      "How does a revoked token reach every region when a user logs out everywhere?",
    ],
  },
  category: "security-trust",
  difficulty: "hard",
  companies: ["Okta", "Microsoft", "Google", "Auth0"],
  apiErrorDomains: ["auth"],
  relatedConcepts: ["03-network-protocols-http-grpc-websocket-dns", "07-cap-theorem-and-consistency-models", "12-caching-patterns-and-invalidation", "31-system-design-interview-patterns"],
  seniorDepth: {
    "slug": "76-auth-system-oauth-sso",
    "targetLevel": "staff",
    "sheetGuidance": {
      "arch25": "Authorization code + PKCE for public clients. JWT validated at gateway (500K/sec). Login 50K/sec hits auth service.",
      "arch50": "Refresh token rotation with reuse detection. JWKS key rotation monthly. Redis session store for revocation.",
      "arch75": "SSO across apps (OIDC), RBAC in JWT claims + ABAC at service, MFA step-up, token revocation blast radius."
    },
    "preamble": {
      "prompt": "Design an OAuth 2.0 / SSO authentication system for 1B users that issues tokens, supports single sign-on across apps, and validates 500K tokens per second at the API gateway.",
      "clarifyingQuestions": [
        {
          "question": "Public clients (mobile/SPA) or confidential server apps only?",
          "why": "PKCE mandatory for public clients; client_secret unsafe in mobile binaries."
        },
        {
          "question": "Stateless JWT validation at gateway or server-side session lookup?",
          "why": "JWT = 500K validations/sec without auth service; sessions = easier revocation."
        },
        {
          "question": "Token revocation required before expiry?",
          "why": "Short access TTL (15 min) + refresh rotation limits blast radius; Redis blocklist for emergency revoke."
        },
        {
          "question": "SSO across multiple third-party apps (OIDC) or internal only?",
          "why": "OIDC adds consent screen, redirect URI validation, and per-client scopes."
        }
      ],
      "inScope": [
        "OAuth 2.0 flows (authorization code, PKCE)",
        "JWT lifecycle",
        "Refresh token rotation",
        "RBAC vs ABAC",
        "Session management",
        "Token revocation"
      ],
      "outOfScope": [
        "Full HR employee directory / SCIM provisioning product",
        "Hardware security module manufacturing",
        "Building a social network on top"
      ],
      "assumptions": [
        "1B users, 50K logins/sec, 500K token validations/sec at gateway",
        "Access token TTL 15 min; refresh token 30 days with rotation",
        "99.999% availability because an auth outage blocks the entire platform"
      ]
    },
    "probes": [
      {
        "question": "How would you design OAuth 2.0 flows (authorization code, PKCE)?",
        "answer": "Server apps: authorization code flow with client_secret exchanged server-side. Public clients (mobile, SPA): authorization code + PKCE (code_verifier and code_challenge) with no secret stored in the binary. Auth code TTL 60s, single use. State parameter prevents CSRF on redirect. At 50K logins/sec, auth code store in Redis with TTL. Never implicit flow for new apps (token in URL fragment).",
        "level": "senior"
      },
      {
        "question": "How would you design JWT lifecycle?",
        "answer": "Access token: RS256 JWT, 15 min TTL, claims sub/exp/scope/aud. Gateway validates signature via JWKS endpoint (cached 1h, refreshed on kid miss). No PII in payload (base64 readable). RS256 over HS256 so any service can verify without shared secret. Monthly key rotation: new kid signs, old kid verifies-only for remaining TTL.",
        "level": "senior"
      },
      {
        "question": "How would you design refresh token rotation?",
        "answer": "Opaque refresh token stored hashed in PostgreSQL. On refresh: issue new pair, invalidate old token. Reuse of old token (stolen token replay) revokes entire token family. Optional device binding via fingerprint claim. Refresh endpoint rate-limited 10/min per user. 10K refresh/sec at peak, requiring the refresh token table to be sharded by user_id.",
        "level": "senior"
      },
      {
        "question": "How would you design RBAC vs ABAC?",
        "answer": "RBAC: roles → permissions embedded in JWT scope claim; gateway enforces coarse checks in < 1ms. ABAC: policy engine evaluates resource.owner == user.id at service layer; cache decision 60s. Hybrid: JWT carries roles for 90% of checks; ABAC for fine-grained (document-level). Staff pitfall: putting ABAC evaluation at gateway adds 500K policy evals/sec.",
        "level": "staff"
      },
      {
        "question": "How would you design token revocation?",
        "answer": "Short access TTL limits exposure. Emergency revoke: add jti to Redis blocklist (TTL = remaining token life). Password change revokes all refresh tokens for user. Redis down: gateway falls back to JWT-only validation (accepting stale tokens briefly); document this trade-off. Session-based apps: delete Redis session key for instant revoke.",
        "level": "staff"
      },
      {
        "question": "What is the first thing that breaks as traffic grows 10x?",
        "answer": "Login path PostgreSQL: password verification with Argon2 is CPU-heavy at 500K logins/sec peak. Token validation at gateway scales horizontally; login does not. Fix: rate limit login per IP, CAPTCHA after 3 failures, offload social login to IdP, bcrypt/Argon2 tuning with dedicated auth worker pool.",
        "level": "senior"
      }
    ],
    "evolution": [
      {
        "phase": "Phase 1: Monolith auth service",
        "description": "PostgreSQL users, Redis sessions, JWT issuance. Gateway validates JWT locally. OAuth for 2 to 3 internal apps.",
        "components": [
          "Auth monolith",
          "PostgreSQL + Redis",
          "JWKS endpoint",
          "Rate limiting"
        ],
        "trigger": "500K token validations/sec exceeds monolith"
      },
      {
        "phase": "Phase 2: Gateway validation and refresh rotation",
        "description": "Stateless JWT validation at API gateway (500K/sec). Dedicated token service for login/refresh only. PKCE for mobile. MFA via TOTP/WebAuthn.",
        "components": [
          "API gateway JWKS cache",
          "Token service",
          "Refresh rotation + family revoke",
          "MFA service"
        ],
        "trigger": "Enterprise customers need SSO (SAML/OIDC) across apps"
      },
      {
        "phase": "Phase 3: Multi-tenant IdP",
        "description": "OIDC provider for third-party apps. Per-tenant RBAC. Global session revocation. HSM-backed signing keys. 99.999% multi-region active-passive.",
        "components": [
          "OIDC consent + client registry",
          "HSM key management",
          "Global revocation bus",
          "Multi-region failover"
        ],
        "trigger": "Compliance requires FIPS 140-2 key storage"
      }
    ],
    "operational": {
      "slos": [
        {
          "metric": "Token validation p99 (gateway)",
          "target": "< 5ms",
          "rationale": "500K validations/sec; on every API request"
        },
        {
          "metric": "Login p99",
          "target": "< 500ms",
          "rationale": "50K logins/sec including Argon2 verify + MFA"
        },
        {
          "metric": "Availability",
          "target": "99.999%",
          "rationale": "Auth down = entire platform down"
        },
        {
          "metric": "Key rotation success",
          "target": "Zero validation failures during rotation",
          "rationale": "Overlapping JWKS kids during monthly rotation window"
        }
      ],
      "incidents": [
        {
          "scenario": "Signing key compromise",
          "detection": "Anomalous token issuance; security alert",
          "mitigation": "Rotate kid immediately; old kid verify-only; force refresh for all users; audit token issuance logs"
        },
        {
          "scenario": "Credential stuffing attack",
          "detection": "Login failure rate 10x baseline; same IP many emails",
          "mitigation": "Rate limit 5 attempts/15min per email; CAPTCHA; block IP; HaveIBeenPwned check on password"
        },
        {
          "scenario": "Redis revocation store down",
          "detection": "Redis health check fail; gateway skips blocklist",
          "mitigation": "Fail-open on validation (document risk); shorten access TTL temporarily; restore Redis from replica"
        }
      ],
      "costDrivers": [
        "Argon2 CPU on login path (50K/sec peak)",
        "Redis memory for 500M active sessions",
        "HSM operations for signing at 10K token issuance/sec",
        "MFA SMS costs (prefer TOTP/WebAuthn)"
      ],
      "multiRegion": "JWKS replicated globally; gateways validate locally. Login/refresh routed to nearest auth region with sticky sessions. Signing keys in primary region HSM; verify keys replicated. Revocation events broadcast via Kafka to all regions."
    }
  },
  title: "Design an Authentication and Authorization System (OAuth 2.0/SSO)",
  order: 76,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "✦",
      content: (
        <>
          <p>Start by asking your interviewer whether you are building an identity provider or integrating one. Confirm OAuth 2.0 flows, enterprise SAML SSO, and whether MFA is in scope for this round.</p>
          <ul>
            <li><strong>User registration/login</strong>: Email+password, social login (Google, GitHub, Apple)</li>
            <li><strong>OAuth 2.0 provider</strong>: Issue access/refresh tokens; support authorization code, PKCE, client credentials flows</li>
            <li><strong>Single Sign-On (SSO)</strong>: Login once, access multiple applications (SAML 2.0 and OIDC)</li>
            <li><strong>Multi-Factor Authentication (MFA)</strong>: TOTP, SMS OTP, WebAuthn/passkeys</li>
            <li><strong>Role-Based Access Control (RBAC)</strong>: Users have roles; roles have permissions</li>
            <li><strong>API key management</strong>: Issue, rotate, revoke API keys for machine-to-machine auth</li>
            <li><strong>Session management</strong>: Active session list, revoke sessions, device tracking</li>
            <li><strong>Password policies</strong>: Minimum strength, breach detection, forced rotation</li>
          </ul>
        </>
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "◈",
      content: (
        <>
          <p>Your interviewer will care most about token validation latency and five-nines availability. Auth down means the entire platform is down, so call out stateless JWT validation under 5 ms early.</p>
          <ul>
            <li><strong>Low Latency</strong>: Token validation &lt; 5 ms (stateless JWT); login &lt; 500 ms</li>
            <li><strong>High Availability</strong>: 99.999%: auth down = entire platform down</li>
            <li><strong>Security</strong>: Bcrypt/Argon2 password hashing; token encryption; rate limiting on login</li>
            <li><strong>Scale</strong>: 1B+ users, 500K+ auth requests/sec</li>
            <li><strong>Compliance</strong>: SOC 2, GDPR (right to delete), PCI DSS for payment-adjacent</li>
          </ul>
        </>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "⊞",
      content: (
        <>
          <p>Run this math before you size session storage. Auth requests per second and token validation ratio tell you Redis session load; user count drives credential store sharding.</p>
          <CapacityTable rows={capacityRows} />
        </>
      ),
    },
    {
      type: "high-level-design",
      title: "Architecture Diagram",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <div className="p-3 rounded-lg border border-line bg-panel mt-3 mb-3">
            <p className="text-sm text-muted">In the room: authorization code with PKCE for SPAs rather than implicit flow, explaining how refresh-token rotation detects compromise via reuse.</p>
          </div>

          <p>
            Walk your interviewer through the federation hub first. Auth is a federation hub: customer apps use OIDC/OAuth 2.0 with PKCE; enterprise customers connect via SAML 2.0. The identity provider issues short-lived access tokens and refresh tokens, stores sessions in Redis, and propagates logout across relying parties via back-channel or front-channel flows; I draw B2C OIDC and enterprise SAML as separate entry lanes. For broader caching and session storage patterns, see <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>, and for fraud mitigation at login, refer to <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">Fraud Detection System</Link>.
          </p>
          <AsciiDiagram diagram={architectureAscii} />
        </div>
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "⇌",
      content: (
        <div className="stack-md">
          <section>
            <h3>SAML 2.0 vs OIDC: When to Use Each</h3>
            <p>Evaluating SAML vs OIDC is the primary architectural fork when designing modern single sign-on systems.</p>
            <p>OIDC is the modern default for SaaS and mobile; SAML persists for enterprise IdP integrations; state which you would pick for this use case.</p>
            <CodeBlock language="text" code={`OIDC (OpenID Connect) (Recommended) - Modern default:
  - JSON/JWT tokens, REST-friendly, mobile-native
  - Built on OAuth 2.0 authorization code + PKCE
  - Use for: SaaS apps, mobile, SPAs, microservices
  - Flow: /authorize → code → /token → id_token + access_token

SAML 2.0 - Enterprise legacy:
  - XML assertions, browser POST binding, heavier
  - Use for: enterprise SSO (Okta/ADFS → legacy apps)
  - Flow: SP-initiated → IdP login → SAML assertion POST to /acs

Hybrid architecture:
  - OIDC for customer-facing apps and API access
  - SAML bridge for enterprise customers requiring federation
  - Same user store; map SAML NameID → internal user_id
  - Staff probe: "How do you handle SAML clock skew?" → NotBefore/NotOnOrAfter
    with 5-min tolerance; NTP sync on IdP and SP`} />
          </section>

          <section>
            <h3>JWKS Rotation and Key Compromise</h3>
            <p>JWKS rotation and key compromise response is a staff-level probe: explain the kid header, overlap window, and token_version bump on incident.</p>
            <CodeBlock language="text" code={`Signing keys (RS256):
  - Publish public keys at /.well-known/jwks.json with kid header
  - Rotate monthly: add new key, sign new tokens with new kid
  - Old keys remain in JWKS for verification-only (30-day overlap)

Gateway caches JWKS for 1 hour. On unknown kid:
  1. Force refresh JWKS (don't wait for TTL)
  2. Retry validation once
  3. If still unknown → 401 (possible key compromise or misconfig)

Key compromise incident:
  1. Revoke compromised kid immediately from JWKS
  2. Bump token_version for all users (invalidates all access tokens)
  3. Force re-login; rotate refresh tokens
  4. Audit log: which tokens signed with compromised kid`} />
          </section>

          <section>
            <h3>OAuth 2.0 Authorization Code Flow with PKCE</h3>
            <p>PKCE is mandatory for public clients: explain why code_verifier prevents authorization code interception before walking through the six-step flow.</p>
            <CodeBlock language="text" code={`1. Client generates code_verifier + code_challenge = SHA256(code_verifier)
2. Client redirects to auth server: GET /authorize?response_type=code&code_challenge=...
3. User authenticates (login + MFA if enabled)
4. Auth server redirects back with authorization code
5. Client exchanges code for tokens at POST /token
6. Auth server validates code + verifier, returns tokens

Why PKCE? Prevents authorization code interception attack.
Without PKCE: intercepted code can be exchanged for tokens.
With PKCE: code exchange requires code_verifier that only original client has.`} />
          </section>

          <section>
            <h3>JWT Token Structure and Validation</h3>
            <CodeBlock language="text" code={`Access token (JWT):
  Header: { "alg": "RS256", "kid": "key-2026-03" }
  Payload: {
    "sub": "user-uuid", "iss": "https://auth.example.com",
    "aud": "api.example.com", "exp": 1710403200,
    "scope": "read write", "roles": ["admin"],
    "tenant_id": "tenant-uuid"
  }

Validation at API Gateway (stateless, < 1ms):
  1. Decode JWT -> get kid, look up public key from JWKS
  2. Verify signature, check exp, iss, aud
  3. Extract roles/permissions

Token revocation:
  a. Short expiry (15 min) + refresh tokens
  b. Token blacklist in Redis
  c. Version counter in JWT + DB`} />
          </section>

          <section>
            <h3>RBAC: Role-Based Access Control</h3>
            <CodeBlock language="text" code={`Hierarchy: User -> has -> Roles -> have -> Permissions

Example:
  User "Alice" -> roles: ["editor", "viewer"]
  Role "editor" -> permissions: ["article:create", "article:edit"]
  Role "viewer" -> permissions: ["article:read"]

Permission format: resource:action
  Storage: user_roles + role_permissions in PostgreSQL
  Cache: in JWT + Redis`} />
          </section>
        </div>
      ),
    },
    {
      type: "api-design",
      title: "API Design",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <section>
            <h3>Authentication and Token Lifecycle APIs</h3>
            <p>REST endpoints for user registration, multi-factor login, token refresh rotation, and active session management.</p>
            <CodeBlock language="http" code={`POST /api/v1/auth/register
{ "email": "alice@example.com", "password": "SecureP@ss123", "name": "Alice" }
-> 201 { "user_id": "...", "email_verification_sent": true }

POST /api/v1/auth/login
{ "email": "alice@example.com", "password": "SecureP@ss123" }
-> 200 { "access_token": "eyJ...", "refresh_token": "tGz...", "expires_in": 900 }
 OR 200 { "mfa_required": true, "mfa_token": "...", "mfa_methods": ["totp","sms"] }

POST /api/v1/auth/mfa/verify
{ "mfa_token": "...", "code": "123456", "method": "totp" }
-> 200 { "access_token": "eyJ...", "refresh_token": "tGz..." }

POST /api/v1/auth/token/refresh
{ "refresh_token": "tGz..." }
-> 200 { "access_token": "eyJ...(new)", "refresh_token": "tGz...(rotated)" }

POST /api/v1/auth/logout
-> 200 { "logged_out": true }

GET /api/v1/auth/sessions
-> { "sessions": [{ "device": "iPhone", "ip": "...", "current": true }] }

--- Common Errors ---
401 Unauthorized: invalid or expired token, wrong audience
403 Forbidden: insufficient scope or suspended account
429 Too Many Requests: login brute-force (over 5 attempts in 15 min)
503 Service Unavailable: auth DB failover in progress (retry with backoff)`} />
          </section>
          <section>
            <h3>Common Error Responses</h3>
            <CodeBlock language="text" code={commonApiErrors} />
          </section>
        </div>
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "◫",
      content: (
        <div className="stack-md">
          <section>
            <h3>PostgreSQL</h3>
            <CodeBlock language="sql" code={`CREATE TABLE users (
    user_id UUID PRIMARY KEY, email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255), name VARCHAR(100),
    mfa_enabled BOOLEAN DEFAULT FALSE, mfa_secret VARCHAR(64),
    token_version INT DEFAULT 0,
    status ENUM('active','suspended','deleted'), created_at TIMESTAMPTZ
);

CREATE TABLE refresh_tokens (
    token_id UUID PRIMARY KEY, user_id UUID NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL, revoked BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE user_roles ( user_id UUID, role_name VARCHAR(50), PRIMARY KEY (user_id, role_name) );
CREATE TABLE role_permissions ( role_name VARCHAR(50), permission VARCHAR(100), PRIMARY KEY (role_name, permission) );`} />
          </section>
          <section>
            <h3>Redis</h3>
            <CodeBlock language="text" code={`session:{session_id}         -> Hash { user_id, device, ip, last_active }
revoked_token:{jti}          -> "", TTL = token remaining lifetime
permissions:{user_id}        -> SET of permission strings, TTL 300
login_attempts:{email}       -> INT (max 5 per 15 min), TTL 900`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <CodeBlock language="text" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
      ),
    },
    {
      type: "additional-considerations",
      title: "Additional Considerations",
      icon: "◎",
      content: (
        <div className="stack-md">
          <section>
            <h3>Interview Walkthrough</h3>
            <ul>
              <li>
                <strong>25-minute cut</strong>
                <p className="text-sm text-[var(--muted)] mt-1 mb-0">Skip arch50/arch75 depth unless staff.</p>
                <ul className="minute-cut-list">
                  <li>Authorization code + PKCE for public clients (8 min)</li>
                  <li>JWT validated at gateway (500K/sec) (9 min)</li>
                  <li>Login 50K/sec hits auth service (8 min)</li>
                </ul>
              </li>
              <li>Start with OAuth 2.0 authorization code flow with PKCE for SPAs instead of implicit flow, and never store tokens in localStorage without rotation.</li>
              <li>Walk through SSO: central IdP issues JWT access tokens (15 min) + opaque refresh tokens (7 days) with rotation on every refresh.</li>
              <li>Explain how refresh token rotation detects reuse, where an invalidated refresh token used again triggers revocation of all sessions as a compromise signal.</li>
              <li>Cover RBAC with permissions cached in Redis (5-min TTL) and invalidated on role change via pub/sub.</li>
              <li>Mention credential stuffing defenses: rate limits, CAPTCHA after 3 failures, breached-password checks, step-up auth for sensitive actions.</li>
              <li>Discuss token revocation via Redis blocklist keyed by JWT <code>jti</code> with TTL matching remaining token lifetime.</li>
              <li>Common pitfall: long-lived JWTs without refresh rotation, because a stolen access token grants hours of unauthorized access with no revocation path.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "trade-offs",
      title: "Engineering Trade-offs",
      icon: "⇆",
      content: (
        <div className="stack-md">
          <section>
            <h3>Password Storage: Why Argon2id</h3>
            <p>Auth systems balance token convenience against revocation, weighing short-lived JWTs with refresh rotation against opaque server-side sessions.</p>
            <CodeBlock language="text" code={`bcrypt: good, but vulnerable to GPU attacks (fixed memory usage).
scrypt: better (memory-hard), but complex to tune.
Argon2id: winner of Password Hashing Competition.
  Memory-hard + CPU-hard. Configurable: time, memory, parallelism.
  Recommended: Argon2id with 64MB memory, 3 iterations, 4 threads.
  Each hash takes ~200ms and 64MB RAM -> GPU attacks infeasible.`} />
          </section>
          <section>
            <h3>Refresh Token Rotation</h3>
            <CodeBlock language="text" code={`On every token refresh:
  1. Validate current refresh_token
  2. Issue new access_token + NEW refresh_token
  3. Invalidate old refresh_token

If stolen old refresh_token is used:
  It's already invalidated -> request fails
  Detection: invalidated token reuse -> compromise detected -> revoke ALL tokens`} />
          </section>
          <section>
            <h3>Credential Stuffing Defense</h3>
            <CodeBlock language="text" code={`Defense layers:
  1. Rate limiting: max 5 failed attempts per email per 15 min
  2. IP rate limiting: max 50 attempts per IP per hour
  3. CAPTCHA after 3 failed attempts
  4. Device fingerprinting: new device + correct password -> email verification
  5. Breached password check against HaveIBeenPwned API
  6. Anomaly detection: new country, new device, unusual hour`} />
          </section>
          <section>
            <h3>Account Takeover (ATO) Detection</h3>
            <CodeBlock language="text" code={`Signals of compromise:
  - Password changed + email changed within 5 minutes
  - Login from new country + immediate sensitive action
  - Session from unrecognized device + bulk data export

Action:
  1. Send notification to all active sessions
  2. Require re-authentication for sensitive actions
  3. If password AND email changed: lock account + send recovery to ORIGINAL email

Step-up authentication:
  Sensitive actions require re-entering password even if session is valid.`} />
          </section>
        </div>
      ),
    },
  ],
};
