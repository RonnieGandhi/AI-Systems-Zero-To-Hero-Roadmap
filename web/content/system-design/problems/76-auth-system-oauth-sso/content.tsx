import type { ProblemContent } from "@/content/content-types";
import { ContentTable, CodeBlock, CapacityTable, Formula, FormulaList, FlowList } from "@/content/components";
import { AsciiDiagram } from "@/components/ascii-diagram";
import { architectureAscii } from "./ascii";
import Link from "@/components/link";

const capacityRows = [
  { metric: "Total users", calculation: "Given", value: "1B" },
  { metric: "Login requests / sec", calculation: "Daily volume ÷ 86400 seconds, multiplied by a peak factor", value: "50K" },
  { metric: "Token validation / sec", calculation: "Daily volume ÷ 86400 seconds, multiplied by a peak factor (every API call carries a token, so about 10x the login rate)", value: "500K" },
  { metric: "Token refresh / sec", calculation: "Daily volume ÷ 86400 seconds, multiplied by a peak factor (one refresh per active session per 15 minute access token)", value: "10K" },
  { metric: "Active sessions", calculation: "Given", value: "500M" },
];

const ftRows = [
  { concern: "Auth service down", solution: "JWTs still validate at the gateway because validation is stateless, so only login and refresh are affected, and existing sessions survive until their 15 minute access tokens expire" },
  { concern: "Redis down", solution: "Token validation falls back to JWT-only checks with no revocation lookup, so a revoked token is accepted until it expires" },
  { concern: "Brute force", solution: "Rate limit of 5 failed login attempts per 15 min per email, with CAPTCHA after 3 failures" },
  { concern: "Credential stuffing", solution: "Check passwords against the HaveIBeenPwned API and flag compromised accounts" },
  { concern: "Token theft", solution: "Short access token TTL (15 min), refresh token rotation with reuse detection, and device binding" },
  { concern: "Routine key rotation", solution: "A new signing key every month, published in the JWKS before it signs, while the old key stays in the JWKS for verification only during a 30-day overlap so no valid token is rejected" },
  { concern: "Primary region signing outage", solution: "The standby region's signing key is already published in the JWKS, so the promoted standby can sign at once without a JWKS change or a gateway cache refresh" },
  { concern: "Signing key compromise", solution: "The compromised key is removed from the JWKS at once and the removal is pushed to every gateway, so forged tokens fail verification. It is never kept as verify-only" },
];

const kafkaEventDesign = `Topic: auth-events
  Partitions: 64
  Partition key: user_id
  Retention: 90 days (audit + threat detection)

Producer: Auth Service on login, logout, token refresh, MFA, password reset
  Event: { event_id, user_id, event_type, ip, geo, device_fingerprint, success, timestamp }

Consumer groups:
  1. audit-log: ClickHouse login history, geo analysis, anomaly detection
  2. threat-detection: credential stuffing, impossible travel, brute force
  3. revocation-broadcast: token revoke events to all regional Redis clusters, and kid-revoked events that make every gateway drop a compromised signing key from its JWKS cache

Sync path: JWT signature check at API Gateway < 1ms (stateless JWKS cache)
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
      { choice: "15 minute access tokens with rotating refresh tokens", why: "Reuse of an invalidated refresh token signals theft and revokes the user's refresh tokens. Thirty days is a sliding inactivity window." },
      { choice: "Redis blocklist keyed by `jti` with TTL equal to remaining life", why: "It allows emergency revoke before expiry and cleans itself up as tokens expire." },
      { choice: "Argon2id for password hashing", why: "At 64MB and about 200ms per hash, GPU cracking gets far costlier, but login becomes the CPU-bound path." },
    ],
    numbers: [
      { label: "token validations per second", value: "500K" },
      { label: "login requests per second", value: "50K" },
      { label: "total users", value: "1B" },
      { label: "token validation latency target", value: "< 5 ms" },
    ],
    failures: [
      { what: "Signing key compromised", fix: "Remove the bad `kid` from JWKS and push that to every gateway, never keep it verify-only. Bump `token_version`, force re-login and audit its tokens." },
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
    slug: "76-auth-system-oauth-sso",
    targetLevel: "staff",
    sheetGuidance: {
      arch25:
        "Start with the authorization code flow with PKCE for public clients, then explain why the gateway validates RS256 JWTs statelessly at 500K per second while the 50K per second login path stays on the auth service. Commit to a 15 minute access token and a 30 day rotating refresh token, and say why.",
      arch50:
        "Add refresh token rotation with reuse detection, the Redis blocklist keyed by jti, and monthly JWKS key rotation with a verify-only overlap. Show that you know routine rotation and key compromise are different procedures, and quantify the Argon2id cost on the login path.",
      arch75:
        "For staff level, cover SSO with OIDC plus a SAML bridge, RBAC in JWT claims vs ABAC at the service, MFA step-up, the revocation blast radius, and why validation is active in every region while login, refresh and signing are active-passive.",
    },
    preamble: {
      prompt:
        "Design an OAuth 2.0 and SSO authentication system for 1B users that issues tokens, supports single sign-on across applications through OIDC and SAML, and lets the API gateway validate 500K tokens per second.",
      clarifyingQuestions: [
        {
          question: "Are the clients public (mobile apps and SPAs) or confidential server applications?",
          why: "A public client cannot keep a client secret, so it needs the authorization code flow with PKCE. A confidential server app can exchange a client secret server side.",
        },
        {
          question: "Must the gateway validate tokens statelessly, or can it look up a server-side session on every request?",
          why: "Stateless JWT validation lets the gateway absorb 500K validations per second without calling the auth service. Server-side sessions make revocation instant but put a store lookup on every request.",
        },
        {
          question: "Must a token be revocable before it expires?",
          why: "If yes, a 15 minute access token with refresh rotation bounds the exposure and a Redis blocklist keyed by jti covers emergency revocation. If no, short TTLs alone are enough and the blocklist can be dropped.",
        },
        {
          question: "Is SSO required across third-party applications and enterprise customers, or only across internal apps?",
          why: "Third-party apps add a client registry, redirect URI validation, per-client scopes and a consent screen. Enterprise customers also bring SAML assertions and clock skew handling.",
        },
      ],
      inScope: [
        "Authorization code flow with PKCE and the token endpoint",
        "JWT issuance, gateway validation and JWKS key rotation",
        "Refresh token rotation with reuse detection",
        "Token revocation and the signing key compromise response",
        "RBAC in token claims vs ABAC at the service",
        "Login hardening against brute force and credential stuffing",
        "SSO through OIDC with a SAML bridge for enterprise customers",
      ],
      outOfScope: [
        "Employee directory sync and a full SCIM provisioning product",
        "Hardware security module manufacturing (only how the service uses signing keys)",
        "Business authorization rules inside each downstream product",
      ],
      assumptions: [
        "1B users, 500M active sessions, 50K logins per second and 10K token refreshes per second at peak",
        "500K token validations per second at the gateway, with a signature check under 1 ms and a p99 target under 5 ms",
        "Access tokens live 15 minutes and refresh tokens live 30 days with rotation on every use",
        "Argon2id at 64MB, 3 iterations and 4 threads, about 200 ms per hash",
        "99.999% availability because an auth outage blocks the entire platform",
      ],
    },
    probes: [
      {
        question: "Why use the authorization code flow with PKCE instead of the implicit flow for a mobile app or SPA?",
        answer:
          "A public client cannot keep a secret, and the implicit flow returns the access token in the URL fragment, where browser history, page scripts and other apps that see the redirect can read it, which is why RFC 9700 says clients should not use it. With PKCE the client sends code_challenge = BASE64URL(SHA256(code_verifier)) with code_challenge_method=S256 to /authorize and proves it holds the code_verifier at /token, so an intercepted authorization code is useless on its own. The method must be sent explicitly because RFC 7636 defaults to plain when it is omitted. The code lives 60 seconds in Redis and is single use (RFC 6749 allows up to 10 minutes), and the state parameter blocks CSRF on the redirect. The cost is one extra round trip to the token endpoint, which is cheap because logins are 50K per second against 500K validations.",
        level: "senior",
      },
      {
        question: "How does the gateway validate a JWT in under 5 ms without calling the auth service?",
        answer:
          "The gateway verifies the RS256 signature locally against a cached JWKS keyed by kid, then checks exp, iss and aud and reads the roles from the claims. It pins the algorithm to RS256 and the type to at+jwt instead of trusting the token header, as RFC 8725 and RFC 9068 advise, so a token cannot pick alg none or HS256 and an ID token cannot be replayed as an access token. The signature check takes under 1 ms, and the p99 target of under 5 ms leaves room for the optional Redis lookup of revoked_token:{jti}. The JWKS is cached for 1 hour and force-refreshed once when an unknown kid appears, and RS256 means any service can verify without a shared secret. The trade-off is that claims are readable and frozen for 15 minutes, so no PII goes in the payload and a role change takes up to 15 minutes to reach JWT-based checks.",
        level: "senior",
      },
      {
        question: "How do you rotate signing keys without rejecting valid tokens, and how does that differ from a compromised key?",
        answer:
          "Routine rotation is monthly and follows the order in OpenID Connect Core section 10.1.1. The new public key is published in the JWKS first, the gateways pick it up within the 1 hour cache, and only then does the new kid start signing, so no gateway meets a kid it has never seen. The old kid then stays in the JWKS for verification only during a 30 day overlap. The minimum overlap is the 15 minute token life plus the 1 hour JWKS cache plus about 5 minutes of clock skew, which is 1 hour 20 minutes, so 30 days is a 540x safety margin for slow third-party caches and rollback, and it costs only one extra public key because the old private key stops signing at the switch. A compromised key is the opposite case because it must never remain trusted for verification. Its kid is removed from the JWKS at once and the removal is pushed to every gateway over the revocation bus, since waiting for the 1 hour cache to expire would keep trusting it. Bumping token_version cannot stop forged tokens because the attacker controls the claims, so removal from the JWKS is the control that matters, and every live access token signed by that kid fails with 401, so clients must obtain new tokens.",
        level: "staff",
      },
      {
        question: "A refresh token is stolen. How does rotation detect it, and what is the blast radius?",
        answer:
          "Every refresh issues a new access and refresh pair and invalidates the old token, but the old row stays in PostgreSQL marked revoked so that reuse can be recognized. Whichever party presents the old token second finds a revoked row, which signals theft, and the service cannot tell which of the two is the thief. RFC 9700 section 4.14.2 responds by revoking the active refresh token. This design revokes every refresh token of that user, which is one UPDATE on the user's shard because the table is sharded by user_id, and the blast radius is that all of the user's devices must log in again, which is rare and safe. The thief's current access token still works for up to 15 minutes unless its jti is blocklisted. A false positive is possible when a client loses the response and retries, so clients persist the new token before using it, and the refresh endpoint is rate limited to 10 per minute per user. The retained rows have a storage cost, covered under Refresh Token TTL, Reuse Detection and What Revocation Costs.",
        level: "staff",
      },
      {
        question: "The refresh table is sharded by user_id but the client only sends the token. How do you find the row?",
        answer:
          "The opaque token carries a non-secret user or shard prefix in front of its random secret part, so the refresh service routes to the right shard without a global index. Only the SHA-256 hash of the full token is stored (token_hash is 64 hex characters), so a database leak does not expose usable tokens. Sharding matters because every login and every refresh inserts a token row, up to 60K inserts per second, and a global index on token_hash would become one hot structure. The trade-off is that the user id is visible in the prefix, which is harmless because it is not a credential.",
        level: "staff",
      },
      {
        question: "Where do you enforce RBAC and ABAC, and why not do all of it at the gateway?",
        answer:
          "Roles ride in the JWT claims, so the gateway makes coarse checks locally in under 1 ms with no policy call. ABAC rules such as resource.owner == user.id need the resource itself, so they run in the owning service with the decision cached for 60 seconds. Evaluating ABAC at the gateway would add up to 500K policy evaluations per second plus a resource lookup on each, which is the staff pitfall. The trade-off is staleness, because JWT roles lag a role change by up to 15 minutes while the Redis permissions cache (5 minute TTL) is invalidated on role change through pub/sub.",
        level: "staff",
      },
      {
        question: "What do users see if the auth service is down for 20 minutes?",
        answer:
          "Gateways keep validating JWTs because validation needs only the cached JWKS, so existing sessions work until each 15 minute access token expires. After that clients get 401 and cannot refresh until the service returns, but their 30 day refresh tokens stay valid, so nobody has to log in again once it recovers. The outage the design absorbs is therefore about one access token lifetime. That is why login, refresh and signing run active-passive with a promoted standby whose signing key is already published in the JWKS, and why the target is 99.999%, which allows about 5 minutes of downtime per year.",
        level: "staff",
      },
      {
        question: "The Redis revocation store goes down. Do you fail open or closed?",
        answer:
          "The gateway fails open to JWT-only validation, so a revoked token is accepted until it expires, which is at most 15 minutes. Failing closed would make Redis a single point of failure for 500K validations per second, so this is a deliberate availability choice that must be documented. Meanwhile the team shortens the access TTL temporarily, restores Redis from a replica and rebuilds the blocklist from the revoke events kept in Kafka. Sensitive actions still require step-up authentication, which does not depend on the blocklist.",
        level: "senior",
      },
      {
        question: "How do you add enterprise SAML SSO without a second user model?",
        answer:
          "A SAML bridge maps the assertion NameID to the internal user_id, so OIDC and SAML both converge on the same user store and the same token issuer. The assertion is accepted only inside its NotBefore and NotOnOrAfter window with a 5 minute tolerance, and NTP sync on the IdP and the SP keeps skew inside that tolerance. OIDC stays the default for SaaS and mobile because JSON and JWT are lighter than XML assertions, while SAML exists for customers whose IdP only speaks it.",
        level: "senior",
      },
      {
        question: "What breaks first at 10x traffic?",
        answer:
          "Login breaks first, not validation. Validation is stateless and scales by adding gateways, even at 5M per second. At 10x the login rate is 500K per second, and Argon2id at 64MB and about 200 ms per hash would keep roughly 100,000 hashes in flight (500K × 0.2 s), which is about 6.4TB of RAM (100,000 × 64MB). The fix is per IP and per email rate limits, CAPTCHA after 3 failures, offloading social login to the IdP and a dedicated hashing worker pool. The refresh_tokens table is next, since up to 60K inserts per second becomes 600K, so it stays sharded by user_id.",
        level: "senior",
      },
    ],
    evolution: [
      {
        phase: "Phase 1: Monolith auth service",
        description:
          "PostgreSQL stores users and hashed refresh tokens, Redis holds sessions, and one service issues RS256 JWTs signed by a single key published at a JWKS endpoint. Downstream services validate tokens by calling the monolith's introspection endpoint. OAuth serves 2 to 3 internal apps.",
        components: ["Auth monolith", "PostgreSQL", "Redis", "JWKS endpoint", "Login rate limiting"],
        trigger: "Token validations approach 500K per second and exceed what the monolith can serve, or Argon2id hashing starts to starve other requests.",
      },
      {
        phase: "Phase 2: Gateway validation and refresh rotation",
        description:
          "Stateless JWT validation moves to the API gateway against a cached JWKS, so 500K validations per second never reach the auth service. A dedicated token service handles login and refresh only, refresh tokens rotate with reuse detection, PKCE covers mobile, MFA uses TOTP and WebAuthn, and signing keys rotate monthly.",
        components: ["API gateway JWKS cache", "Token service", "Refresh rotation with reuse detection", "MFA service", "Redis blocklist"],
        trigger: "Enterprise customers need SSO (SAML and OIDC) across apps.",
      },
      {
        phase: "Phase 3: Multi-tenant IdP",
        description:
          "An OIDC provider for third-party apps with a consent screen and client registry, a SAML bridge, per-tenant RBAC and global session revocation over Kafka. Signing keys move into an HSM. Validation runs in every region while login, refresh and signing run active-passive to reach 99.999%.",
        components: ["OIDC consent and client registry", "SAML bridge", "HSM key management", "Global revocation bus", "Active-passive mint path failover"],
        trigger: "Compliance requires FIPS 140-3 validated key storage.",
      },
    ],
    operational: {
      slos: [
        {
          metric: "Token validation p99 (gateway)",
          target: "< 5ms",
          rationale: "It runs on every API request at 500K per second, with the signature check under 1 ms and the remainder reserved for the optional Redis blocklist lookup",
        },
        {
          metric: "Login p99",
          target: "< 500ms",
          rationale: "50K logins per second must fit the Argon2id verify (about 200 ms) plus MFA inside the interactive budget",
        },
        {
          metric: "Availability",
          target: "99.999%",
          rationale: "An auth outage blocks the entire platform, and five nines allows about 5 minutes of downtime per year",
        },
        {
          metric: "Key rotation success",
          target: "Zero validation failures during rotation",
          rationale: "The old kid stays in the JWKS for a 30 day overlap while the new kid starts signing, so no valid token is rejected",
        },
        {
          metric: "Compromised key propagation",
          target: "Well under the 1 hour JWKS cache TTL",
          rationale: "Removal must be pushed to every gateway, because waiting for cache expiry would keep a compromised key trusted for up to an hour",
        },
      ],
      incidents: [
        {
          scenario: "Signing key compromise",
          detection: "Anomalous token issuance, valid signatures on tokens with no matching issuance record in the audit log, and a security alert",
          mitigation:
            "Remove the compromised kid from the JWKS immediately and never leave it verify-only, push the removal to every gateway over the revocation bus, and start signing with a new kid. Then bump token_version, force re-login with rotated refresh tokens, and audit which tokens were signed with the compromised kid.",
        },
        {
          scenario: "Credential stuffing attack",
          detection: "Login failure rate at 10x baseline, with the same IP trying many emails",
          mitigation:
            "Rate limit to 5 failed attempts per 15 min per email and 50 per IP per hour, add CAPTCHA after 3 failures, block the IP, and check passwords against HaveIBeenPwned.",
        },
        {
          scenario: "Redis revocation store down",
          detection: "The Redis health check fails and the gateway skips the blocklist lookup",
          mitigation:
            "Fail open to JWT-only validation and document the risk, shorten the access TTL temporarily, restore Redis from a replica, and rebuild the blocklist from the revoke events kept in Kafka.",
        },
        {
          scenario: "Primary region login and signing outage",
          detection: "Login and refresh error rates climb while gateway validation stays healthy in every region",
          mitigation:
            "Promote the standby region's auth service and PostgreSQL replica, point login and refresh at it, and keep validating from the replicated JWKS. Existing sessions survive for one 15 minute access token lifetime while the standby takes over.",
        },
      ],
      costDrivers: [
        "Argon2id hashing on the login path, with about 10,000 hashes in flight at 50K logins per second",
        "Redis memory for 500M active sessions plus the revocation blocklist",
        "HSM signing operations for up to 60K access tokens per second (50K logins plus 10K refreshes)",
        "PostgreSQL refresh_tokens writes (up to 60K inserts per second) and about 155B retained rows (roughly 47 TB) that reuse detection keeps for 30 days, plus 90 day Kafka retention for audit",
        "MFA SMS costs (prefer TOTP and WebAuthn)",
      ],
      multiRegion:
        "Validation is active in every region because the JWKS is replicated globally, gateways verify locally, and revocation events fan out through Kafka to every regional Redis. Login, refresh and token signing are active-passive: they run in the primary region where the PostgreSQL primary and the signing keys live, and a standby region is promoted on failure. The standby holds its own HSM-backed signing key already published in the JWKS, so promotion needs no key distribution. Users far from the primary pay one cross-region round trip on login and on each 15 minute refresh, which is acceptable because those paths carry a small share of validation traffic.",
    },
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
            <li><strong>User registration and login</strong>: Email and password, plus social login (Google, GitHub, Apple)</li>
            <li><strong>OAuth 2.0 provider</strong>: Issue access and refresh tokens, and support the authorization code flow (with PKCE for public clients) and the client credentials flow</li>
            <li><strong>Single Sign-On (SSO)</strong>: Login once, access multiple applications (SAML 2.0 and OIDC)</li>
            <li><strong>Multi-Factor Authentication (MFA)</strong>: TOTP, SMS OTP, WebAuthn/passkeys</li>
            <li><strong>Role-Based Access Control (RBAC)</strong>: Users have roles, and roles have permissions</li>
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
            <li><strong>Low Latency</strong>: Token validation &lt; 5 ms at p99 (the stateless signature check itself takes under 1 ms), and login &lt; 500 ms</li>
            <li><strong>High Availability</strong>: 99.999%, because an auth outage takes the entire platform down</li>
            <li><strong>Security</strong>: Argon2id password hashing, RS256 token signing (the payload is readable, so it carries no PII), refresh tokens stored only as hashes, and rate limiting on login</li>
            <li><strong>Scale</strong>: 1B+ users, 500K+ token validations per second at the gateway, plus 50K logins and 10K refreshes per second</li>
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
          <p>Run this math before you size session storage. The ratio of logins to token validations tells you how much load stays on the auth service, and the user count drives credential store sharding.</p>
          <CapacityTable rows={capacityRows} />
          <p>
            Three consequences follow from these numbers. First, token validation runs at 10 times the login rate (500K vs 50K per second), so validation must be stateless while login can afford a database round trip. Second, with 15 minute access tokens, 10K refreshes per second means about 9M sessions (10K × 900 seconds) are actively calling APIs in any 15 minute window, a small slice of the 500M sessions that stay signed in through their refresh tokens. Third, password hashing dominates login cost, because at about 200 ms per Argon2id hash, 50K password logins per second keep roughly 10,000 hashes in flight (50K × 0.2 s), which is about 640GB of RAM (10,000 × 64MB) in the worst case where every login uses a password. Each successful login and each refresh also mints a refresh token row, so the refresh table takes up to 60K inserts per second (50K + 10K).
          </p>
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
            <p className="text-sm text-muted">In the room, choose the authorization code flow with PKCE for SPAs rather than the implicit flow, and explain how refresh token rotation detects compromise when an old token is reused.</p>
          </div>

          <p>
            Walk your interviewer through the federation hub first. Auth is a federation hub in which customer apps use OIDC and OAuth 2.0 with PKCE while enterprise customers connect through SAML 2.0, and I draw B2C OIDC and enterprise SAML as separate entry lanes. The identity provider issues short-lived access tokens and refresh tokens, stores sessions in Redis, and propagates logout across relying parties through back-channel or front-channel flows.
          </p>
          <p>
            The diagram has two paths. On the hot path every API call passes through the gateway, which verifies the JWT signature against a cached JWKS and optionally checks the Redis blocklist before forwarding the request with the user id and roles. On the login path the gateway routes to the auth service, whose user, token, MFA, social login and session components share PostgreSQL for durable records, Redis for sessions, auth codes, revoked tokens, login attempts and the permissions cache, and Kafka for auth events consumed by audit logging in ClickHouse, threat detection and revocation broadcast. For broader caching and session storage patterns, see <Link prefetch={false} href="/system-design/core-concepts/12-caching-patterns-and-invalidation" className="content-internal-link">Caching Patterns and Invalidation</Link>, and for fraud mitigation at login, refer to <Link prefetch={false} href="/system-design/problems/75-fraud-detection-system" className="content-internal-link">Fraud Detection System</Link>.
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
            <p>Choosing between SAML and OIDC is the primary architectural fork in a single sign-on system. OIDC is the modern default for SaaS and mobile, while SAML persists for enterprise IdP integrations, so state which you would pick for this use case and why the other still exists.</p>
            <ContentTable
              headers={["Protocol", "Characteristics and use", "Flow"]}
              rows={[
                { Protocol: "OIDC (OpenID Connect), the recommended modern default", "Characteristics and use": "JSON/JWT tokens, REST-friendly and mobile-native. Built on OAuth 2.0 authorization code + PKCE for SaaS apps, mobile, SPAs and microservices", Flow: "/authorize (scope includes openid, plus state and nonce) -> code -> /token -> id_token + access_token" },
                { Protocol: "SAML 2.0, the enterprise legacy option", "Characteristics and use": "XML assertions, browser POST binding and greater weight. Use for enterprise SSO (Okta/ADFS to legacy apps)", Flow: "SP-initiated -> IdP login -> SAML assertion POST to /acs" },
              ]}
            />
            <p>The client validates the <code>id_token</code>: signature, <code>iss</code>, <code>aud</code>, <code>exp</code> and <code>nonce</code>. The access token is for APIs and the <code>id_token</code> is for the client, so the gateway rejects an <code>id_token</code> presented as an access token.</p>
            <p>The hybrid architecture uses OIDC for customer-facing apps and API access, and a SAML bridge for enterprise customers requiring federation. Both share one user store, with the SAML <code>NameID</code> mapped to the internal <code>user_id</code>. For clock skew, accept the assertion only inside <code>NotBefore/NotOnOrAfter</code> with 5-min tolerance, and keep NTP in sync on the IdP and the SP.</p>
          </section>

          <section>
            <h3>JWKS Rotation and Key Compromise</h3>
            <p>Routine rotation and key compromise are two different procedures, and mixing them up is the classic mistake. In routine rotation the old key is still trustworthy, so it stays in the JWKS for verification only until its tokens have expired. After a compromise the old key is no longer trustworthy, so it must leave the JWKS immediately and must never remain verify-only.</p>
            <h4>Routine rotation (monthly)</h4>
            <p>Publish first as OpenID Connect Core section 10.1.1 describes. Public keys live at <code>/.well-known/jwks.json</code> (the <code>jwks_uri</code> of the discovery document), and every token header carries the <code>kid</code> of its signing key.</p>
            <FlowList items={[
              { title: "Publish first.", children: "Publish the new public key in the JWKS while the old key still signs." },
              { title: "Wait for caches.", children: "Wait longer than the 1 hour gateway cache, so every gateway already holds the new key." },
              { title: "Switch signing.", children: <>Switch signing to the new <code>kid</code>, and the old private key stops signing at this moment.</> },
              { title: "Retain for verification.", children: "The old public key stays in the JWKS for verification only (30-day overlap)." },
              { title: "Remove after overlap.", children: <>After the overlap, remove the old <code>kid</code>.</> },
            ]} />
            <FormulaList items={[
              { label: "Minimum overlap", formula: String.raw`15\ \mathrm{min\ token\ life} + 60\ \mathrm{min\ gateway\ cache} + \sim 5\ \mathrm{min\ clock\ skew} = 80\ \mathrm{min}` },
              { label: "Chosen overlap", formula: String.raw`30\ \mathrm{days} = 43{,}200\ \mathrm{min} = 540 \times \mathrm{minimum}` },
            ]} />
            <p>It covers slow third-party caches and a rollback, and it costs one extra public key because the old private key no longer signs.</p>
            <h4>Standby signing key (active-passive regions)</h4>
            <p>The standby region has its own HSM-backed key and <code>kid</code>, published in the JWKS from the moment it is created and rotated on the same monthly schedule. On failover the promoted standby signs immediately. An unpublished <code>kid</code> would force every gateway to fetch the JWKS from the auth service that may be the thing that failed.</p>
            <p>The cost is a second private key to protect, and the same remove-at-once procedure on compromise. In steady state the JWKS holds the active <code>kid</code>, the standby <code>kid</code> and, during the overlap, the previous <code>kid</code>.</p>
            <h4>Unknown key handling</h4>
            <p>The gateway caches the JWKS for 1 hour. On an unknown <code>kid</code>:</p>
            <FlowList items={[
              { title: "Force refresh.", children: "Refresh the JWKS rather than waiting for the TTL." },
              { title: "Retry once.", children: "Retry validation once." },
              { title: "Reject if still unknown.", children: <>If the <code>kid</code> is still unknown, return 401 (possible key compromise or misconfig).</> },
            ]} />
            <h4>Key compromise incident</h4>
            <p>The compromised <code>kid</code> is never kept as verify-only:</p>
            <FlowList items={[
              { title: "Revoke the key everywhere.", children: <>Remove the compromised <code>kid</code> from the JWKS immediately, and publish a <code>kid-revoked</code> event on the revocation bus so every gateway drops it from its cache.</> },
              { title: "Start signing with a new key.", children: <>Start signing with a new <code>kid</code>.</> },
              { title: "Invalidate legitimate access tokens.", children: <>Bump <code>token_version</code> for all users.</> },
              { title: "Recover sessions.", children: "Force re-login and rotate refresh tokens." },
              { title: "Audit.", children: <>Record which tokens were signed with the compromised <code>kid</code>.</> },
            ]} />
            <p>The removal has to be pushed because a gateway that cached the JWKS up to an hour ago would otherwise keep trusting the compromised key for the rest of that hour. The JWKS removal is what stops forged tokens, since an attacker holding the private key controls every claim and can forge any token_version, so the version bump only covers tokens the service really issued. Bumping the version for every user is a bulk update, so it follows the removal rather than gating it. The forced refresh on an unknown kid is itself an abuse vector, because an attacker can send tokens with random kids, so gateways rate limit the forced refresh and remember recently unknown kids. Refresh tokens are opaque and hashed in PostgreSQL, so they do not depend on the signing key, and rotating them is a precaution because the host that held the key may have held other secrets.</p>
          </section>

          <section>
            <h3>OAuth 2.0 Authorization Code Flow with PKCE</h3>
            <p>PKCE is mandatory for public clients because a mobile binary or a SPA cannot keep a client secret. The code_verifier stays on the client, so an attacker who intercepts the authorization code cannot exchange it. The flow has six steps.</p>
            <FlowList items={[
              { title: "Create the verifier and challenge.", children: <>The client creates a random <code>code_verifier</code> (43 to 128 characters from <code>A-Z a-z 0-9 - . _ ~</code>) and <Formula inline>{String.raw`\mathrm{code\_challenge} = \mathrm{BASE64URL}(\mathrm{SHA256}(\mathrm{ASCII}(\mathrm{code\_verifier})))`}</Formula>.</> },
              { title: "Redirect to the auth server.", children: <>The client sends <code>GET /authorize?response_type=code&amp;client_id=...&amp;redirect_uri=...&amp;scope=openid profile&amp;state=...&amp;nonce=...&amp;code_challenge=...&amp;code_challenge_method=S256</code>.</> },
              { title: "Authenticate.", children: "The user logs in, plus MFA if enabled." },
              { title: "Return the authorization code.", children: <>The auth server redirects back to the registered <code>redirect_uri</code> with <code>?code=...&amp;state=...</code>.</> },
              { title: "Exchange the code.", children: <>The client checks that <code>state</code> matches, then sends <code>POST /token</code> with <code>grant_type=authorization_code&amp;code=...&amp;redirect_uri=...&amp;client_id=...&amp;code_verifier=...</code>.</> },
              { title: "Verify and issue.", children: <>The auth server checks the code (unused, unexpired, same client and <code>redirect_uri</code>), recomputes <code>BASE64URL(SHA256(code_verifier))</code>, compares it with the stored <code>code_challenge</code>, and returns <code>access_token</code>, <code>refresh_token</code> and <code>id_token</code> (or <code>invalid_grant</code> on a mismatch).</> },
            ]} />
            <p>PKCE prevents an authorization code interception attack. Without PKCE, an intercepted code can be exchanged for tokens. With PKCE, code exchange requires the <code>code_verifier</code> that only the original client has. Always send <code>code_challenge_method=S256</code>, because RFC 7636 defaults to plain when it is omitted.</p>
            <p>The code lives 60s in Redis (<code>auth_code:{"{code}"}</code>) and is single use. A code that is presented twice is denied and the tokens issued from it are revoked (RFC 6749 section 4.1.2). The <code>state</code> parameter on the redirect prevents CSRF. Redirect URIs are compared as exact strings.</p>
          </section>

          <section>
            <h3>JWT Token Structure and Validation</h3>
            <p>The gateway validates the access token with nothing but the cached public key, which is what makes 500K validations per second possible. The payload is only base64 encoded, so it carries identifiers and roles but no PII.</p>
            <CodeBlock language="json" code={`// Access token (JWT): header
{ "alg": "RS256", "typ": "at+jwt", "kid": "key-2026-03" }

// Payload
{
  "sub": "user-uuid", "iss": "https://auth.example.com",
  "aud": "api.example.com", "exp": 1773475200, "jti": "token-uuid",
  "scope": "read write", "roles": ["admin"],
  "tenant_id": "tenant-uuid", "token_version": 0
}`} />
            <p>Validation at the API Gateway uses a stateless signature check, &lt; 1ms:</p>
            <FlowList items={[
              { title: "Check the header and key.", children: <>Decode the header and require <code>alg = RS256</code> and <code>typ = at+jwt</code> (RFC 8725 and RFC 9068), never let the header pick the algorithm, reject <code>none</code>, then look up the <code>kid</code> in the JWKS.</> },
              { title: "Verify the token.", children: <>Verify the signature, then check <code>exp</code>, <code>iss</code> and <code>aud</code>.</> },
              { title: "Check revocation optionally.", children: <>Look up <code>revoked_token:{"{jti}"}</code> in Redis (skipped if Redis is down).</> },
              { title: "Authorize.", children: "Extract roles/permissions." },
            ]} />
            <p>Token revocation combines short expiry (15 min) + refresh tokens, a token blocklist in Redis keyed by <code>jti</code>, and a version counter in the JWT + DB.</p>
          </section>

          <section>
            <h3>RBAC: Role-Based Access Control</h3>
            <p>Users have roles and roles have permissions, so the gateway can make coarse authorization decisions from the JWT claims alone. The cost is staleness, because a role change reaches JWT-based checks only when the 15 minute access token is reissued, while the Redis permissions cache is invalidated at once on a role change.</p>
            <p>The hierarchy is <strong>Users have roles, and roles have permissions</strong>.</p>
            <CodeBlock language="json" code={`{
  "User \"Alice\"": { "roles": ["editor", "viewer"] },
  "Role \"editor\"": { "permissions": ["article:create", "article:edit"] },
  "Role \"viewer\"": { "permissions": ["article:read"] }
}`} />
            <p>The permission format is <code>resource:action</code>. Storage uses <code>user_roles</code> + <code>role_permissions</code> in PostgreSQL, with the cache in JWT + Redis.</p>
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
            <p>REST endpoints cover user registration, multi-factor login, token refresh rotation, and active session management. Every refresh returns a new refresh token and invalidates the old one, and a login that needs MFA returns an <code>mfa_token</code> instead of tokens until the second factor is verified.</p>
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

# Common errors
401 Unauthorized: invalid or expired token, wrong audience
403 Forbidden: insufficient scope or suspended account
429 Too Many Requests: login brute-force (over 5 failed attempts in 15 min)
503 Service Unavailable: auth DB failover in progress (retry with backoff)`} />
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
            <p>PostgreSQL holds the durable identity records. Active sessions live in Redis and login history lives in ClickHouse behind Kafka, so neither is a table here. The diagram also shows <code>oauth_clients</code> (client registry with registered redirect URIs and allowed scopes) and <code>social_accounts</code> (provider identity linked to a <code>user_id</code>), which follow the same keying. The <code>refresh_tokens</code> table is sharded by <code>user_id</code>, and rotated rows stay with <code>revoked = TRUE</code> until they expire so that reuse can be detected, which is the storage cost worked out under Engineering Trade-offs.</p>
            <CodeBlock language="sql" code={`CREATE TABLE users (
    user_id UUID PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255),          -- Argon2id
    name VARCHAR(100),
    mfa_enabled BOOLEAN DEFAULT FALSE,
    mfa_secret VARCHAR(64),
    token_version INT DEFAULT 0,
    status VARCHAR(10) CHECK (status IN ('active', 'suspended', 'deleted')),
    created_at TIMESTAMPTZ
);

CREATE TABLE refresh_tokens (
    token_id UUID PRIMARY KEY,
    user_id UUID NOT NULL,               -- shard key
    token_hash VARCHAR(64) NOT NULL,     -- SHA-256 hex of the opaque token
    expires_at TIMESTAMPTZ NOT NULL,     -- 30 days after issue, each rotation starts a new 30 days
    revoked BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_refresh_tokens_hash ON refresh_tokens (token_hash);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);

CREATE TABLE user_roles (
    user_id UUID,
    role_name VARCHAR(50),
    PRIMARY KEY (user_id, role_name)
);

CREATE TABLE role_permissions (
    role_name VARCHAR(50),
    permission VARCHAR(100),
    PRIMARY KEY (role_name, permission)
);`} />
          </section>
          <section>
            <h3>Redis</h3>
            <p>Redis keeps the hot, expiring state: sessions, the revocation blocklist, the permissions cache, login attempt counters and single-use authorization codes. Revocation entries, permissions, attempt counters and authorization codes all expire on their own, so none of them needs manual cleanup.</p>
            <CodeBlock language="redis" code={`# Session hash for the active session list and revoke-by-session
HSET session:{session_id} user_id {user_id} device {device} ip {ip} last_active {timestamp}

# Revocation blocklist entry, TTL = token remaining lifetime
SET revoked_token:{jti} "" EX {remaining_seconds}

# Permissions cache, TTL 300
SADD permissions:{user_id} {permission}
EXPIRE permissions:{user_id} 300

# Login attempts, max 5 per 15 min, TTL 900
INCR login_attempts:{email}
EXPIRE login_attempts:{email} 900

# Authorization code for the PKCE exchange, single use, TTL 60
SET auth_code:{code} {client_id, user_id, code_challenge, redirect_uri} EX 60`} />
          </section>
          <section>
            <h3>Event Bus Design (Kafka)</h3>
            <p>Auth events flow through Kafka so that auditing and threat detection never block a login response. The same bus carries revocation events to every region, and it also carries the kid-revoked event that makes gateways drop a compromised signing key.</p>
            <CodeBlock language="yaml" code={kafkaEventDesign} />
          </section>
        </div>
      ),
    },
    {
      type: "fault-tolerance",
      title: "Fault Tolerance",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>Auth sits in front of every request, so each failure mode below has a defined degraded behavior rather than a hard stop. Stateless validation keeps the platform serving traffic even when the login path or Redis is impaired.</p>
          <ContentTable headers={["Concern", "Solution"]} rows={ftRows} />
        </div>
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
              <li>Walk through SSO, where a central IdP issues JWT access tokens (15 min) and opaque refresh tokens (30 days) with rotation on every refresh.</li>
              <li>Explain how refresh token rotation detects reuse, where an invalidated refresh token used again triggers revocation of the user&apos;s refresh tokens as a compromise signal, and explain the cost of keeping the rotated rows for 30 days.</li>
              <li>Cover RBAC with roles in the JWT claims and permissions cached in Redis (5-min TTL), invalidated on role change through pub/sub.</li>
              <li>Mention credential stuffing defenses: rate limits, CAPTCHA after 3 failures, breached-password checks, step-up auth for sensitive actions.</li>
              <li>Discuss token revocation through a Redis blocklist keyed by JWT <code>jti</code> with TTL matching remaining token lifetime.</li>
              <li>Separate routine key rotation, where the old <code>kid</code> stays verify-only for a 30-day overlap, from key compromise, where the <code>kid</code> leaves the JWKS at once and the removal is pushed to every gateway.</li>
              <li>Common pitfall: long-lived JWTs without refresh rotation, because a stolen access token then grants hours of unauthorized access with no revocation path.</li>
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
            <h3>Stateless JWTs vs Server-Side Sessions</h3>
            <p>Auth systems balance token convenience against revocation, weighing short-lived JWTs with refresh rotation against opaque server-side sessions. JWTs let the gateway validate 500K requests per second without calling the auth service, but a token cannot be recalled before it expires. Server-side sessions revoke instantly, yet they put a store lookup on every request. The design takes the JWT side and recovers revocation with the 15 minute TTL, refresh rotation and a Redis blocklist for emergencies.</p>
          </section>
          <section>
            <h3>Password Storage: Why Argon2id</h3>
            <p>Argon2id is the password hash because it is memory-hard as well as CPU-hard, which makes GPU cracking expensive, and the price is that password verification becomes the heaviest CPU work on the login path.</p>
            <ContentTable headers={["Algorithm", "Assessment"]} rows={[
              { Algorithm: "bcrypt", Assessment: "Good, but vulnerable to GPU attacks (fixed memory usage)." },
              { Algorithm: "scrypt", Assessment: "Better (memory-hard), but complex to tune." },
              { Algorithm: "Argon2id", Assessment: "Winner of Password Hashing Competition. Memory-hard + CPU-hard. Configurable: time, memory, parallelism." },
            ]} />
            <p>Recommended: Argon2id with 64MB memory, 3 iterations, 4 threads (the memory-constrained option in RFC 9106, the low-memory alternative to its 2 GiB setting). Tuned so each hash takes ~200ms and 64MB RAM, GPU cracking becomes far more expensive.</p>
          </section>
          <section>
            <h3>Refresh Token Rotation</h3>
            <p>Rotation turns a stolen refresh token into a detectable event, because the legitimate client and the thief cannot both present a token that was already replaced.</p>
            <p>On every token refresh:</p>
            <FlowList items={[
              { title: "Validate.", children: <>Validate the current <code>refresh_token</code>.</> },
              { title: "Rotate.", children: <>Issue a new <code>access_token</code> + <strong>new</strong> <code>refresh_token</code>.</> },
              { title: "Invalidate.", children: <>Invalidate the old <code>refresh_token</code>.</> },
            ]} />
            <p>If a stolen old <code>refresh_token</code> is used, it is already invalidated, so the request fails. Invalidated token reuse signals compromise and revokes <strong>all</strong> of the user&apos;s refresh tokens.</p>
          </section>
          <section>
            <h3>Refresh Token TTL, Reuse Detection and What Revocation Costs</h3>
            <p>The 30 day refresh token is a sliding inactivity window. Every rotation issues a new token with a fresh 30 day expiry, so a user who opens the app at least once a month stays signed in, a user who stays away for 30 days logs in again, and a stolen token that is never used dies within 30 days. RFC 9700 requires public clients to use rotation or sender-constrained refresh tokens but fixes no lifetime, so 30 days is a product choice that trades re-login friction against the exposure window. This design has no absolute cap, and a team that needs one stores the session start time and refuses rotation after it.</p>
            <p>Reuse detection costs storage. A rotated row must stay until its original expiry, because a thief can replay the old token at any time before then. At up to 60K inserts per second the table gains 60,000 × 86,400 s = 5.2B rows per day, so 30 days holds about 155B rows. At roughly 300B per row (about 150B of heap tuple plus about 150B across its three indexes) that is about 47 TB, spread over the user_id shards and dropped by expiry. A compact variant keeps one row per session with the current and previous token hash and a session id in the token prefix, and it treats any token that matches neither hash as reuse. That variant holds about 500M rows (500M × 300B = 150GB), and this design moves to it if the table cost becomes the problem.</p>
            <p>Revocation has four costs. Revoking every refresh token of a user is cheap, because it is one UPDATE on that user&apos;s shard. Access tokens cannot be recalled, so a revoked session&apos;s access token works for up to 15 minutes unless its jti is blocklisted, and that blocklist costs a Redis lookup on every request inside the 5 ms budget and makes Redis a fail-open dependency. Every device of the user must log in again, so revocation is reserved for detected reuse, a password reset and a suspected account takeover. Finally, a false positive after a lost response hits a real user, which is why clients persist the new token before using it.</p>
          </section>
          <section>
            <h3>Credential Stuffing Defense</h3>
            <p>No single control stops credential stuffing, so the defense is layered from cheap rate limits up to anomaly detection.</p>
            <FlowList items={[
              { title: "Rate limiting.", children: "Max 5 failed attempts per email per 15 min." },
              { title: "IP rate limiting.", children: "Max 50 attempts per IP per hour." },
              { title: "CAPTCHA.", children: "Require it after 3 failed attempts." },
              { title: "Device fingerprinting.", children: "New device + correct password requires email verification." },
              { title: "Breached password check.", children: "Check against the HaveIBeenPwned API." },
              { title: "Anomaly detection.", children: "Detect a new country, new device or unusual hour." },
            ]} />
          </section>
          <section>
            <h3>Account Takeover (ATO) Detection</h3>
            <p>Account takeover is caught by combinations of signals rather than any single event, and the response escalates from notification to locking the account.</p>
            <p>Signals of compromise include:</p>
            <ul>
              <li>Password changed + email changed within 5 minutes</li>
              <li>Login from new country + immediate sensitive action</li>
              <li>Session from unrecognized device + bulk data export</li>
            </ul>
            <FlowList items={[
              { title: "Notify.", children: "Send notification to all active sessions." },
              { title: "Step up.", children: "Require re-authentication for sensitive actions." },
              { title: "Lock on combined changes.", children: "If password AND email changed, lock the account + send recovery to the ORIGINAL email." },
            ]} />
            <p>Step-up authentication requires re-entering the password for sensitive actions even if the session is valid.</p>
          </section>
        </div>
      ),
    },
  ],
};
