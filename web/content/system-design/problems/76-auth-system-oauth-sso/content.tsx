import type { ProblemContent } from "@/content/content-types";
import { ContentSection, ContentTable, CodeBlock } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";

const capacityRows = [
  { metric: "Total users", value: "1B" },
  { metric: "Login requests / sec", value: "50K" },
  { metric: "Token validation / sec", value: "500K" },
  { metric: "Token refresh / sec", value: "10K" },
  { metric: "Active sessions", value: "500M" },
];

const ftRows = [
  { concern: "Auth service down", solution: "JWTs still validated at gateway (stateless); only login/refresh affected" },
  { concern: "Redis down", solution: "Token validation falls back to JWT-only (no revocation check)" },
  { concern: "Brute force", solution: "Rate limit: 5 login attempts per 15 min per email; CAPTCHA after 3 failures" },
  { concern: "Credential stuffing", solution: "Check passwords against HaveIBeenPwned API; flag compromised accounts" },
  { concern: "Token theft", solution: "Short access token TTL (15 min); refresh token rotation; device binding" },
  { concern: "Key compromise", solution: "Key rotation: new signing key monthly; old keys valid for verification only" },
];

export const content: ProblemContent = {
  slug: "76-auth-system-oauth-sso",
  title: "Design an Authentication and Authorization System (OAuth 2.0/SSO)",
  order: 76,
  sections: [
    {
      type: "functional-requirements",
      title: "Functional Requirements",
      icon: "âœ¦",
      content: (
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
      ),
    },
    {
      type: "non-functional-requirements",
      title: "Non-Functional Requirements",
      icon: "â—ˆ",
      content: (
        <ul>
          <li><strong>Low Latency</strong>: Token validation &lt; 5 ms (stateless JWT); login &lt; 500 ms</li>
          <li><strong>High Availability</strong>: 99.999% â€” auth down = entire platform down</li>
          <li><strong>Security</strong>: Bcrypt/Argon2 password hashing; token encryption; rate limiting on login</li>
          <li><strong>Scale</strong>: 1B+ users, 500K+ auth requests/sec</li>
          <li><strong>Compliance</strong>: SOC 2, GDPR (right to delete), PCI DSS for payment-adjacent</li>
        </ul>
      ),
    },
    {
      type: "capacity-estimations",
      title: "Capacity Estimations",
      icon: "âŠž",
      content: (
        <ContentTable headers={["Metric", "Value"]} rows={capacityRows} />
      ),
    },
    {
      type: "high-level-design",
      title: "High-Level Design (HLD)",
      icon: "â¬¡",
      content: (
        <AsciiDiagram diagram={architectureAscii} />
      ),
    },
    {
      type: "component-deep-dive",
      title: "Component Deep Dives",
      icon: "â‡Œ",
      content: (
        <div className="stack-md">
          <section>
            <h3>OAuth 2.0 Authorization Code Flow with PKCE</h3>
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
            <h3>RBAC â€” Role-Based Access Control</h3>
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
      title: "APIs",
      icon: "{ }",
      content: (
        <CodeBlock language="http" code={`POST /api/v1/auth/register
{ "email": "alice@example.com", "password": "SecureP@ss123", "name": "Alice" }
-> 201 { "user_id": "...", "email_verification_sent": true }

POST /api/v1/auth/login
{ "email": "alice@example.com", "password": "SecureP@ss123" }
-> 200 { "access_token": "eyJ...", "refresh_token": "tGz...", "expires_in": 3600 }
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
-> { "sessions": [{ "device": "iPhone", "ip": "...", "current": true }] }`} />
      ),
    },
    {
      type: "data-model",
      title: "Data Model",
      icon: "â—«",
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
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "â›¨",
      content: (
        <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
      ),
    },
    {
      type: "trade-offs",
      title: "Deep Dive",
      icon: "â‡†",
      content: (
        <div className="stack-md">
          <section>
            <h3>Password Storage: Why Argon2id</h3>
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

