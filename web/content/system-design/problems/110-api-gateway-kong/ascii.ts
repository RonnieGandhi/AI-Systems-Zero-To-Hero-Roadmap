export const architectureAscii = `
               ┌───────────────┐
               │  Mobile App   │
               └───────┬───────┘
                       │ (HTTPS / TLS 1.3)
                       ▼
               ┌───────────────┐        ┌───────────────────┐
               │ L4 TCP Load   │        │  Control Plane    │
               │ Balancer (AWS)│        │ (Admin UI / API)  │
               └───────┬───────┘        └─────────┬─────────┘
                       │                          │ (Pushes Config)
                       │                ┌─────────▼─────────┐
                       │                │   Config Store    │
                       │                │  (PostgreSQL/etcd)│
                       │                └─────────┬─────────┘
                       │                          │ (Data Plane polls/watches)
               ┌───────▼──────────────────────────▼─────────┐
               │             API Gateway Fleet              │
               │   (Kong / Envoy / Nginx Data Plane nodes)  │
               │                                            │
               │  [ TLS Termination ] -> [ JWT Auth ]       │
               │  -> [ Rate Limiter ] -> [ WAF Rules ]      │
               │  -> [ L7 Path Routing ]                    │
               └───────┬──────────────────────────┬─────────┘
                       │                          │
               ┌───────▼───────┐          ┌───────▼───────┐
               │ User Service  │          │ Order Service │
               │ (Microservice)│          │ (Microservice)│
               └───────────────┘          └───────────────┘
`;

export const rateLimiterAscii = `
--- Distributed Rate Limiting (Redis Token Bucket) ---

Client sends request with JWT containing 'user_123'.

1. Gateway runs Lua Script on Redis:
   EVAL "
     local key = KEYS[1]
     local tokens = tonumber(redis.call('HGET', key, 'tokens') or 10)
     local last_refill = tonumber(redis.call('HGET', key, 'last_refill') or now)
     
     -- Refill tokens based on time passed
     tokens = math.min(10, tokens + (now - last_refill) * rate)
     
     if tokens >= 1 then
        redis.call('HMSET', key, 'tokens', tokens - 1, 'last_refill', now)
        return 1 -- Allowed
     else
        return 0 -- Rate Limited
     end
   " 1 "rate_limit:user_123"

2. If Allowed: Gateway routes to backend.
3. If Limited: Gateway immediately returns HTTP 429 Too Many Requests.
`;

export const authAscii = `
--- Stateless JWT Validation Flow ---

Problem: Doing a DB lookup for every single API request kills performance.
Solution: JSON Web Tokens (JWT) and Asymmetric Cryptography (RSA/ECDSA).

1. Client sends 'Authorization: Bearer <JWT>'
2. API Gateway parses JWT:
   [Header: {"alg": "RS256"}] . [Payload: {"sub": "user_123", "exp": 1799999999}] . [Signature]
3. Gateway fetches Public Key (JWKS) from Auth Service (cached tightly in Gateway RAM).
4. Gateway verifies the Signature using the Public Key. 
   -> If valid, we PROVE the Auth Service signed it, and the payload wasn't tampered with.
5. Gateway checks if token is expired ('exp').
6. Gateway strips the JWT, adds 'X-User-Id: user_123', and routes to the internal Microservice.
`;
