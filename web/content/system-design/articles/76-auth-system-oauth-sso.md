Logging in happens rarely. Checking that someone is logged in happens on every single request. A good auth design treats those as two different systems, and then has to answer the awkward question of how you take access away.

> **The answer in 30 seconds.** Log users in with the authorization code flow and PKCE. Issue a signed access token that lasts 15 minutes, which the gateway verifies by itself, and a rotating refresh token that is stored and can be revoked. Keep signing keys in an HSM and publish the public halves.

## Functional requirements

1. Sign up and log in with a password or an outside provider, with multi-factor authentication.
2. Issue OAuth tokens to web apps, mobile apps and backend services.
3. Offer single sign-on, with OpenID Connect (OIDC) and SAML for enterprise customers.
4. Authorize requests by role and by ownership of the resource.
5. Let users and admins see and end sessions.

**Out of scope:** employee directory sync, and the business permission rules inside each product.

**Ask before designing:** are you the identity provider or a client of one, how fast must a removed user lose access, and are there enterprise customers who need SAML?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Token checks | 500,000 per second, under 5 ms p99 | Verify locally, with no call to the auth service |
| Login | 50,000 per second, under 500 ms p99 | A separate fleet sized for password hashing |
| Availability | 99.999% for token checks, about 5 minutes down a year | Checks keep working when the auth service does not |
| Revocation | Immediate for refresh, at most 15 minutes for access | Short access tokens and stored refresh tokens |
| Key rotation | No valid token rejected | Publish a new key before using it |

## Capacity estimates

Take 1 billion users, 500 million live sessions, 10,000 refreshes a second, and Argon2id password hashing with 64 MB of memory and about 200 ms per hash.

| Estimate | Working | So what |
|---|---|---|
| Hashes in flight at peak | 50K logins × 0.2 s = 10,000 | Login is the expensive path, not token checks |
| Memory for hashing | 10,000 × 64 MB = 640 GB | A dedicated pool with a concurrency cap |
| Signatures | 50K logins + 10K refreshes = 60K tokens a second | Private-key signing needs its own capacity plan |
| Session storage | 500M rows × about 300 bytes = 150 GB | One row per session is cheap, shard for write rate |
| Active sessions | 10K refreshes × 900 s = about 9 million | Few signed-in sessions are calling at any moment |

Say this aloud: **the 500K path never calls the auth service or its database**.

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| User and credentials | Email, password hash, MFA factors | User id |
| OAuth client | Exact redirect URIs, allowed scopes, public or confidential | Client id |
| Authorization code | Client, redirect URI, PKCE challenge, user, 60 s life | Code, single use in Redis |
| Session | Current and previous refresh token hash, device, expiry | `(user_id, session_id)` |
| Signing key | Key id, public key, state | `kid`, private half stays in the HSM |
| Revocation | Token id or session id, until it would expire anyway | `jti` or session id |

PostgreSQL is the truth for users, clients and sessions. [Redis](/system-design/technologies/redis-as-derived-state) holds only things that expire.

```sql
-- sharded by user_id
users    (user_id uuid PRIMARY KEY, password_hash text, status text)
sessions (user_id uuid, session_id uuid, client_id text,
          current_hash bytea, previous_hash bytea, rotated_at timestamptz,
          device text, expires_at timestamptz, revoked_at timestamptz,
          PRIMARY KEY (user_id, session_id))

-- sharded by email
email_lookup (email text PRIMARY KEY, user_id uuid)
```

The lookup table exists because login knows an email, not a user id. Its primary key is also what stops two accounts claiming one address: registration inserts there first, and only the winner creates the user.

One row per session matters. Keeping a row for every rotated token over 30 days would mean billions of rows, and the previous hash is enough to recognise a stale copy.

## API design

```
GET  /authorize?response_type=code&client_id&redirect_uri&scope&state&nonce
                &code_challenge&code_challenge_method=S256
POST /token     grant_type=authorization_code | refresh_token | client_credentials
POST /revoke    token
POST /v1/login           {email, password}  -> session, or {mfaRequired, mfaToken}
POST /v1/login/mfa       {mfaToken, code}
GET  /v1/users/{id}/sessions
DELETE /v1/users/{id}/sessions/{sid}      by the user or an admin
GET  /.well-known/jwks.json
```

Redirect URIs match exactly. No wildcards. A code is consumed atomically, so it can be exchanged once. Backend services use `client_credentials`. Browser and mobile apps use the code flow with PKCE, never the implicit flow.

A login that needs a second factor returns a short-lived `mfaToken`, not access tokens. It is good for one thing: completing that login.

## High-level design

### Signed token or lookup on every request?

| | Signed token (JWT) | Opaque token with lookup |
|---|---|---|
| Cost of a check | A signature verify, local | A network call to a store |
| Revoking it | Waits for expiry, or needs a blocklist | Immediate |
| Role changes | Stale until the next token | Immediate |
| Choose it for | High traffic APIs across many services | Admin consoles, money movement, small systems |

**My advice:** use both, each where it is strong. A 15 minute JWT for access, and an opaque stored token for refresh. You pay for a lookup 10,000 times a second instead of 500,000.

### Draw this

```board
group green Every request: client gateway api
group purple Login and tokens: idp auth hsm db

client [0,0] white: Web or mobile app | holds both tokens
gateway [1,0] white: API gateway | verifies signature | checks exp, iss, aud
api [2,0] blue: Resource service | ownership checks

idp [0,1] white: Outside identity | Google, enterprise | OIDC or SAML
auth [1,1] green: Auth service | login, MFA, consent | issues and rotates
redis [2,1] yellow: Redis | codes, rate limits | revoked ids

hsm [0,2] red: HSM | private signing key
db [1,2] yellow: PostgreSQL | users, clients | sessions by user

client -> gateway
gateway -> api
client -> auth: log in
idp -> auth
auth -> redis
redis ..> gateway: revoked ids
auth -> db
auth -> hsm: sign
auth ..> gateway: public keys
```

Build it up on a real whiteboard in this order:

1. **One app:** check the password, create a session, set a cookie.
2. **Many services:** issue a signed token so they can verify it alone.
3. **Stolen tokens:** short life, plus a rotating refresh token.
4. **Third parties and enterprises:** add consent, PKCE and federation.

### One login, end to end

1. The app creates a random `code_verifier`, `state` and `nonce`, and sends the browser to `/authorize` with the verifier's hash.
2. The auth service checks the rate limits, finds the user by email, verifies the password hash and asks for the second factor.
3. It sets its own session cookie, stores a single-use code for 60 seconds and redirects back to the registered URI.
4. The app checks `state` and posts the code with the verifier to `/token`.
5. The auth service consumes the code, creates a session row, and returns an access token, a refresh token and an ID token.
6. The app calls the API. The gateway verifies the access token without asking anyone.
7. After 15 minutes the app refreshes, and gets a new pair.

A second app repeats steps 1, 3, 4 and 5. The cookie from step 3 means the user types nothing. That is single sign-on.

## Deep dives

### How do you check 500,000 tokens a second?

**The obvious approach** asks the auth service "is this token good?" on every request. That is 500,000 calls a second to one system, a network hop on every request, and a platform that stops when auth stops.

**Instead**, the gateway verifies a signature with a public key it already has:

```
require header.alg == RS256 and header.typ == "at+jwt"     -- you decide, not the token
key = cached_keys[header.kid]            -- unknown kid: refresh once, then 401
require signature verifies with key
require iss is ours and aud is this API and exp > now - small skew
require jti and session id are not on the blocklist
```

An RSA verify takes tens of microseconds, so this is a few dozen cores across the whole fleet. Never let the header choose the algorithm. Accepting `none`, or treating the public key as a shared HMAC secret, are both known attacks.

**Authorization has two levels.** The gateway checks coarse things already in the token: is this a valid user with the `editor` role? The service that owns the data checks "may this editor change **this** document?", because only it has the document. Doing the second check at the gateway turns it into a database client for every service.

**What fails next** is staleness. Roles inside the token do not change until the next one is issued, so a demoted admin stays an admin for up to 15 minutes. For the few dangerous actions, check the current role at the owning service.

### Why PKCE, and what else protects the redirect?

**The obvious approach** sends the authorization code back to the app and lets the app swap it for tokens. The code travels through the browser and, on phones, through URL handlers that another app can register. Whoever grabs it gets the tokens, and a mobile binary cannot keep a client secret to stop them.

**Instead**, the app invents a random `code_verifier`, sends only `BASE64URL(SHA256(verifier))` to `/authorize`, and reveals the verifier at `/token`. A stolen code is useless without it. Always send `code_challenge_method=S256`, because leaving it out means `plain`.

The code itself is consumed in one step, by a short Redis script that marks it used instead of deleting it, then checked against the same client and redirect URI. Record the new session id on that mark and keep it for some minutes. If a used code is presented again, revoke that session: someone has a copy.

Three more checks each stop a different attack:

- **`state`:** the response must belong to a login this browser started.
- **`nonce`:** an old ID token cannot be replayed into a new login.
- **Audience and type:** an ID token says who logged in. It is never accepted as an API access token.

**What fails next** is a sloppy redirect check. Allow `https://app.example.com/*` and any open redirect on that site forwards codes to an attacker.

### How do you rotate refresh tokens and spot theft?

**The obvious approach** gives a long-lived refresh token and stores it. A thief who copies it has 30 days of quiet access, and you never find out.

**Instead**, every refresh replaces the token. Its shape is `userId.sessionId.secret.mac`. The prefix routes to the shard, only a hash of the secret is stored, and the MAC lets you reject made-up tokens before touching the database. Without it, anyone who learned a session id could send garbage and trigger your theft response.

```sql
UPDATE sessions
   SET previous_hash = current_hash, current_hash = :new_hash,
       rotated_at = now(), expires_at = now() + interval '30 days'
 WHERE user_id = :u AND session_id = :s
   AND current_hash = :presented_hash
   AND revoked_at IS NULL AND expires_at > now();
```

Two parallel refreshes cannot both win, as in [safe commands and exclusive state](/system-design/playbooks/safe-commands-and-exclusive-state). If no row changed but the session is live and the MAC was valid, an old token is being reused. Either the user or a thief holds a stale copy, and you cannot tell which. **End that session.**

**The trap:** the client refreshes, the response is lost, and it retries with the old token. Strict rotation logs out an honest user. Allow the previous secret for about ten seconds, and derive the next secret as an HMAC of the old one with a server key, so the retry receives the same new token instead of forking the chain. A thief gets the same ten seconds, so say that aloud.

### A token is stolen. How do you revoke it?

**The obvious approach** says "delete the session". That stops new access tokens at once, but the one already issued stays valid for up to 15 minutes, because nobody looks anything up to accept it.

**Instead**, add a small blocklist of revoked token ids and session ids. Each entry expires when the token would have, so the list only ever holds the last 15 minutes of revocations. That is small enough to push into gateway memory, which removes a network call from the hot path. A gateway loads the current list when it starts, then follows updates.

"Log out everywhere" revokes all the user's session rows and blocklists their session ids in one operation.

**What fails next** is the delivery of that list. Decide in advance what a gateway does when it cannot get updates. I would **fail open** for ordinary calls, because the exposure is capped at 15 minutes, and require a live session check or a fresh login for sensitive ones. Signature and expiry checks are never skipped.

> Trading safety against availability when a dependency dies: [Circuit Breakers](/system-design/core-concepts/25-circuit-breaker-retries-and-bulkheads).

### How do you change signing keys safely?

**The obvious approach** swaps the key and starts signing with it. Gateways cache public keys for an hour, so every new token is rejected until they catch up.

**Instead**, rotate in this order:

```diagram
publish new key───wait 1 h or more───sign with new───wait 15 min + skew───drop old
                  every cache has it                 old tokens expire
```

The minimum overlap is about 80 minutes. Keeping the old **public** key for a few days costs nothing and allows a rollback. Its private half stops signing at the switch.

An unknown key id triggers one rate-limited refresh, then a 401. Without the limit, tokens with random key ids could make every gateway hammer the key endpoint.

A **leaked** key is the opposite case. Remove it from every gateway immediately by pushing, not waiting for caches, and never leave it verify-only. Whoever holds it can forge any claim, so nothing inside a token can be trusted. Valid tokens signed with it will fail, and that is correct. Sessions live in your database and do not depend on that key, but rotate them too, because the leaking host may have held other secrets.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Auth service down | Signed-in users work for up to 15 minutes, no new logins | Promote the standby region |
| Redis lost | In-progress logins restart | Rebuild the blocklist from revoked session rows |
| A session shard fails over | Some refreshes fail | Retry, and treat lost rotations as "log in again" |
| Signing HSM down | No new tokens | A second HSM holds a key already published |
| Outside identity provider down | That login method fails | Existing sessions continue, offer other methods |
| Login flood | Challenges and slower logins | Limit before hashing, shed excess |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Signed access tokens | Checks scale with the gateway | Up to 15 minutes of stale roles and revocation |
| Stored, rotating refresh tokens | Real logout and theft detection | State, and care around retries |
| Blocklist that fails open | Auth store outages do not stop traffic | Revoked tokens work briefly |
| Heavy password hashing | Stolen hashes are costly to crack | Login needs a lot of memory |
| One writing region for tokens | No conflicting rotations | Login pauses during regional failover |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "OAuth logs the user in" | OAuth grants access. OIDC adds identity on top |
| "JWTs are stateless, so we are done" | Say how you log someone out before the token expires |
| "Store refresh tokens in the database" | Store a hash, rotate on use and detect reuse |
| "The JWT holds the user profile" | The payload is readable, so carry ids and roles, no personal data |
| "Rotate keys monthly" | Publish first, sign later, remove after tokens expire |

**How deep to go:** with one to two years of experience, the code flow, access versus refresh tokens and safe password storage make a good answer. Senior candidates are expected to lead with revocation and key compromise.

## 60-second recall

- **Login:** code flow, PKCE, exact redirect URI, `state` and `nonce`.
- **Access:** 15 minute JWT, verified at the gateway with cached public keys.
- **Refresh:** opaque, hashed, rotated. Reuse ends the session.
- **Revoke:** delete the session, blocklist the rest.
- **Keys:** publish, wait, sign, wait, remove. Leaked means remove now.
- **Numbers:** 500K checks and 50K logins per second, 640 GB of hashing memory.
- **Line to remember:** issuing is a database write, checking is just maths.

:::depth Senior | Login is what falls over first | Every password attempt costs real memory, including the attacker's.
Credential stuffing sends millions of stolen email and password pairs. With heavy hashing, the attack is also a capacity attack: at 64 MB a hash, 1,000 concurrent attempts hold 64 GB.

- **Limit before hashing:** count failures per account and per IP, for example 5 per account in 15 minutes and 50 per IP in an hour, then add delay or a challenge.
- **Cap concurrency:** a fixed number of hashes per machine, such as 100 on a box with 8 GB to spare, and reject the excess quickly.
- **Check breached passwords** against an offline list, or a service that receives only a hash prefix. Never send the password out.
- **Do not leak accounts:** answer the same way, in similar time, whether the email exists. Run a dummy hash when it does not.

Account lockout alone lets an attacker lock out your users on purpose.

Store the hashing parameters with each hash, so you can raise the cost later and re-hash people as they log in. Watch the failure ratio across all accounts as well, because a slow attack from many addresses stays under every per-account limit.
:::

:::depth Senior | Second factors are not equal | A code the user can read out is a code an attacker can ask for.
- **SMS codes** can be intercepted by taking over a phone number, and they cost money per message. Keep them as a last resort.
- **Authenticator app codes (TOTP)** work offline. Both sides derive a code from a shared secret and the time, so that secret must be encrypted at rest. Remember the last accepted time step so a code cannot be used twice.
- **Passkeys (WebAuthn)** store only a public key on your side. The device signs a challenge tied to your site's domain, so a lookalike site gets nothing useful. This is the one that resists phishing.

Limit guesses on any six-digit code, or a million tries will find it.

The weak point is usually recovery. If "I lost my phone" drops a user back to email alone, that is the real strength of your login. Issue single-use recovery codes, store them hashed, and notify the user whenever a factor changes.
:::

:::depth Senior | SAML without a second user system | Translate at the edge and keep one identity inside.
Enterprise customers bring their own identity provider. A bridge checks the SAML assertion, maps it to your user id, and issues the same tokens as any other login.

Check the signature against the key configured for **that tenant**, the audience, the time window with a few minutes of clock skew, and that the assertion id has not been used. Never pick the trusted key from data inside the assertion. Check that the element you read is the element that was signed, or an attacker can wrap a forged one around a genuine signature.

Map on a stable subject identifier scoped to the tenant, not on email alone. Linking accounts by email lets one customer's identity provider claim another customer's user.

When the customer removes an employee, your session does not notice. Cap session length per tenant, or accept deprovisioning calls from their directory. Plan for their signing certificate expiring too: allow two active certificates per tenant so they can roll over without an outage.
:::

:::depth Senior | Sessions, cookies and the browser | Where the app keeps tokens matters as much as how you sign them.
Tokens in browser local storage are readable by any injected script. For web apps, prefer a small backend that holds the tokens and gives the browser an `HttpOnly`, `Secure`, `SameSite` cookie. Then you need protection against cross-site request forgery.

Mobile apps should keep the refresh token in the platform keystore.

Binding tokens to a client key (DPoP or mutual TLS) means a copied token is useless without the key. It adds complexity, so save it for high-value APIs.

Logout across apps is the part people forget. Ending the session at the auth service does not clear each app's own cookie. With back-channel logout, the auth service posts a signed logout message to every app that received a token for that session, and retries until each answers. An app that is down stays signed in until its own session expires, so keep those sessions short.
:::

:::depth Staff | Signing 60,000 tokens a second | The private key is a throughput limit as well as a secret.
RSA signing is far slower than verifying, and one HSM typically manages thousands to low tens of thousands of RSA-2048 signatures a second. Measure yours.

Options, in the order I would take them:

- **Sign less.** Reuse an access token until it is near expiry instead of minting per call, especially for service clients.
- **Add HSMs.** Each holds its own key with its own `kid`, all published. No private key is copied around.
- **Use an elliptic curve algorithm.** Signing gets much cheaper and verification slightly dearer, which is the wrong direction if checks outnumber issues by eight to one, but often acceptable.
- **Keep short-lived signing keys in memory**, unwrapped by the HSM. Fast, but a compromised signer host now leaks a usable key, so rotate hourly.

Do not choose the last one without saying what you gave up.
:::

:::depth Staff | Surviving the loss of a region | Checking tokens can be everywhere. Issuing them should have one owner.
Every region holds the public keys and verifies alone. Logins, refreshes and signing run in one primary region with a standby whose signing key is **already published**, so promoting it does not invalidate anything.

If session replication is asynchronous, the standby may miss the latest rotations. A client then presents a newer secret than the store knows, which looks like reuse. Treat the failover period as "log in again" rather than "you were attacked", or replicate synchronously and pay the latency.

The worse direction is a lost revocation: a logout that had not replicated comes back to life. Send revocations to every region over a separate, acknowledged path, and track delivery lag, because a region that missed one is still honouring the token.
:::
