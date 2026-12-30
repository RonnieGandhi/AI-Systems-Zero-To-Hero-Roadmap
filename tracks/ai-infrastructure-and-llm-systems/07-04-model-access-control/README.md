# Model access control, identity and authorisation

> Study notes · AI Infrastructure & LLM Systems · Chapter 7: AI Platform Security & Multi-Tenancy. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A tenant sends a request naming a fine-tuned adapter that belongs to someone else. If the gateway only checks that the API key is valid, the platform serves it, and the output may reflect another company's training data. Authentication says who is calling. Authorisation has to say what this caller may do to this exact resource.

## Mental model

Every access is a question with four inputs: a principal, an action, a resource and a context. The answer is allow or deny, and deny is the default.

One invariant matters more than the choice of policy language. The tenant identity used for authorisation, cache scope, quota, logging and billing comes from the verified credential. It never comes from a request body field or a header that a client can set.

Resources on a model platform include more than models: versions, aliases, adapters, endpoints, datasets, stored batch outputs, cache namespaces and administrative operations.

## How it works

### Identities and credentials

- **People** sign in through your identity provider, typically with OpenID Connect.
- **Services** use workload identity or mutual TLS, so there is no long-lived shared password to leak.
- **API keys** serve external callers. Generate them with high entropy and store only a hash. Attach an owner, scopes and an expiry, and keep a visible prefix for identification. Allow two active keys so rotation needs no downtime.

For signed tokens, verify the signature against the issuer's published keys, pin the accepted algorithms and check issuer, audience and expiry:

```python
claims = jwt.decode(
    token,
    signing_key,
    algorithms=["RS256"],
    audience="llm-gateway",
    issuer=EXPECTED_ISSUER,
    options={"require": ["exp", "sub"]},
)
tenant = tenant_for_subject(claims["sub"])
```

The audience check stops a token issued for another service from being replayed against the gateway. It does nothing against theft of a token meant for the gateway, which stays usable until it expires or is revoked, unless it is bound to the client's key.

### The policy model

Role-based rules grant actions to roles. Attribute-based rules add conditions such as region or data classification. Relationship-based systems, in the style of Google's Zanzibar, store facts like "team search owns adapter triage" and derive permissions from them. A policy engine such as OPA or Cedar keeps these rules out of application code. Whatever you choose, the core evaluation is small:

```python
def decide(grants, tenant, action, resource, context):
    """Deny by default. A matching deny beats any allow."""
    applicable = [
        g for g in grants
        if g.covers(tenant, action, resource) and g.condition(context)
    ]
    if any(g.effect == "deny" for g in applicable):
        return False
    return any(g.effect == "allow" for g in applicable)
```

### The request path

```mermaid
sequenceDiagram
    participant C as Client (untrusted)
    participant G as Gateway
    participant R as Registry
    participant P as Policy
    participant M as Model server
    C->>G: request with credential and model name
    G->>G: verify credential, derive tenant
    G->>G: discard client identity headers
    G->>R: resolve name to version and adapter
    R-->>G: immutable ids and owner
    G->>P: may tenant invoke these ids here
    alt denied
        P-->>G: deny
        G-->>C: refused, decision audited
    else policy unavailable
        G->>G: no answer, deny by default
        G-->>C: refused, decision audited
    else allowed
        P-->>G: allow with limits
        G->>M: ids, tenant and limits over mutual TLS
        M->>M: scope caches by tenant
        M-->>G: token stream
        G-->>C: token stream
    end
```

Three details in this flow close common holes.

**Authorise the resolved artefact.** Aliases such as a "production" tag move. Resolve the name to an immutable version first, check that version and its adapter, and forward exactly those IDs. Checking the alias and resolving later leaves a gap between check and use.

**Do not let clients speak as the platform.** Remove inbound identity headers at the edge. Model servers must accept traffic only from the gateway or router, enforced with mutual TLS and network policy. Otherwise anyone who can reach a pod skips every check. Neither control helps if the gateway or router is compromised, because the model server takes its word for the tenant.

**Propagate the caller, not the service.** When an internal service calls a model on a tenant's behalf, pass a token or signed context that names that tenant. If it uses its own broad identity, it becomes a confused deputy that reaches anything it can reach. OAuth token exchange is one standard way to do this.

### Control plane permissions

Inference is the smaller risk. Uploading weights, moving an alias, changing a policy or reading captured prompts can affect every tenant. Give these actions separate roles, and require a second approver for production alias and policy changes. The [model registry notes](../05-03-model-registry-rollouts/README.md) cover artefact versioning.

## Worked example

### How long does revocation take?

[SIMULATED] Assume the gateway caches key lookups for 60 seconds, a push invalidation reaches every replica in 5 seconds and the longest stream runs for 300 seconds.

```text
cache TTL only, streams run to completion   = 60 + 300  = 360 seconds
push invalidation, streams run to completion = 5 + 300  = 305 seconds
push invalidation, streams cancelled         = about 5 seconds
15 minute self-contained token, no lookup    = 900 + 300 = 1,200 seconds
```

A decision made when a request starts says nothing about minute four of its stream. If revocation must be fast, keep a registry of live streams by credential and cancel them.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Long-lived API keys | Easy for any client | Leak risk and manual rotation |
| Short-lived OAuth tokens | Narrow exposure window | Token service dependency and client refresh logic |
| Mutual TLS workload identity | No shared secrets between services | Certificate issuance and rotation machinery |
| Central policy service | One source of truth and fast revocation | A hop and a critical dependency on every request |
| Local evaluation of a pushed bundle | Low latency, survives outages | Staleness until the next push |

Many platforms combine these: keys or tokens at the edge, workload identity inside, and local evaluation of centrally managed policy with push invalidation for revocations.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Another tenant's adapter is served | Only the base model name was checked | Audit of adapter owner against caller | Authorise every resolved artefact |
| Revoked key still works | Long decision cache, no invalidation | Cache TTL and push delivery | Push revocations, shorten TTL |
| Tenant attribution is wrong | Identity header trusted from the client | Edge header handling | Strip and re-create headers |
| Requests succeed with no gateway log | Model server reachable directly | Network policy and listener auth | Deny all but the router |
| Everything allowed during an incident | Policy errors treated as allow | Error branch of the authorisation call | Fail closed, with a cached bundle |
| Keys appear in logs | Headers logged verbatim | Log pipeline samples | Log key ID only, redact at source |

## Build it yourself

Build a small gateway with two tenants, one shared base model stub and one adapter each.

1. Implement key hashing, scopes and the `decide` function.
2. Inject failures: send a forged tenant header, request the other tenant's adapter and call the model stub directly.
3. Move an alias between the authorisation check and the call, and confirm you still serve the checked version.
4. Revoke a key during a long stream and measure how long output continues.

## Check your understanding

1. **What is wrong with reading the tenant from the request body?** The caller can claim to be anyone, which corrupts authorisation, cache scoping and billing.
2. **Why hash API keys?** A leaked database then does not hand out working credentials.
3. **What does the audience claim protect against?** Replaying a token minted for a different service.
4. **Why resolve aliases before authorising?** The alias can change, so the check must apply to the exact artefact that runs.
5. **What is a confused deputy here?** A trusted service using its own permissions to act on an untrusted request.
6. **Why can revocation be slower than the cache TTL?** Streams already admitted continue unless you cancel them.

## Related topics

- [Audit logging and usage attribution across tenants](../07-08-audit-and-attribution/README.md)
- [Network boundaries, private connectivity and egress controls](../07-07-network-boundaries-egress/README.md)
- [Secrets management and secure configuration delivery](../07-06-secrets-management/README.md)
- [Model registry, artefact management, versioning and rollout strategies](../05-03-model-registry-rollouts/README.md)
- [Governing many agents: inventory, ownership, data handling and retirement](../../applied-ai-and-agent-engineering/10-02-agent-fleet-governance/README.md)

## Further reading

- IETF RFC 7519, "JSON Web Token (JWT)".
- IETF RFC 8693, "OAuth 2.0 Token Exchange".
- Pang et al., "Zanzibar: Google's Consistent, Global Authorization System", USENIX ATC 2019.
