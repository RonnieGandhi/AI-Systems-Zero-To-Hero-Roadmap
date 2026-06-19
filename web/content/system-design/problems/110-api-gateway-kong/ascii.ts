export const architectureAscii = `
  ┌───────────────┐
  │  Mobile App   │
  └───────┬───────┘
          │ (HTTPS)
          ▼
  ┌───────────────┐        ┌───────────────────┐
  │ Load Balancer │        │  Control Plane    │
  │  (AWS ALB)    │        │ (UI / Admin API)  │
  └───────┬───────┘        └─────────┬─────────┘
          │                          │ (Pushes Config)
          │                ┌─────────▼─────────┐
          │                │   Config Store    │
          │                │   (etcd/Consul)   │
          │                └─────────┬─────────┘
          │                          │ (Watches Config)
  ┌───────▼──────────────────────────▼─────────┐
  │             API Gateway Fleet              │
  │  (Nginx / Envoy / Kong Data Plane nodes)   │
  │                                            │
  │  [ Auth ] -> [ Rate Limit ] -> [ Routing ] │
  └───────┬──────────────────────────┬─────────┘
          │                          │
  ┌───────▼───────┐          ┌───────▼───────┐
  │ User Service  │          │ Order Service │
  │ (Microservice)│          │ (Microservice)│
  └───────────────┘          └───────────────┘
`;

export const rateLimiterAscii = `
Redis Token Bucket Implementation (Per User):
Key: "rate_limit:user_123"
Value: { "tokens": 8, "last_refill": 1710400000 }

When request arrives:
1. Fetch key from Redis.
2. Calculate time passed since last_refill.
3. Add tokens = (time_passed * refill_rate). Cap at max_tokens.
4. If tokens >= 1:
      tokens -= 1
      Save to Redis
      Allow request
   Else:
      Reject request (429 Too Many Requests)
`;

export const authAscii = `
JWT Validation Flow (No Database Lookup!):
1. Client sends header: 'Authorization: Bearer <JWT>'
2. API Gateway parses JWT into: Header(alg), Payload(user_id), Signature
3. Gateway fetches Public Key (JWKS) from Auth Service (cached in RAM).
4. Gateway verifies Signature using Public Key.
5. Gateway checks if token is expired ('exp' claim).
6. Gateway forwards request to Microservice with 'X-User-Id: 123'.
`;
