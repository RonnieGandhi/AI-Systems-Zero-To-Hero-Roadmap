# Delegated identity: acting for a user without borrowing all their power

> Study notes · Applied AI & Agent Engineering · Chapter 8: Containment and Authority. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent runs under one powerful service account. A user who cannot open personnel records asks it a question, it answers from them and the audit log names only the service account. This is the confused deputy problem: a trusted component uses its own authority on behalf of someone who has less. Preventing it requires knowing, for every action, who asked, what acted and with what authority.

## Mental model

Every action has three parts:

- a **principal**, the person or system that asked
- an **actor**, a specific agent version in a specific run
- a **delegation**, what was granted for this task

The effective permission is an intersection:

```text
effective = rights of the principal  AND  ceiling of the agent  AND  grant for this task
```

None of the three can widen the others. A user with broad rights does not hand them all to an agent, and an agent registered with broad scopes gains nothing when a user with few rights drives it.

Passing a user's session straight to an agent breaks this, because the agent then holds everything the user holds, including what the task will never need. A shared service account breaks it in the other direction. Delegation sits between: a new, smaller credential that names both parties.

## How it works

### Two identities, not one

The **workload identity** says which software is calling. A platform can issue it to the running process (SPIFFE is one standard for this), so that services authenticate the runtime without a shared secret. The **user identity** comes from the authenticated session that started the run. Give each run an ID that links the two and follows it everywhere.

Both are needed. Workload identity alone cannot say whose data may be read. User identity alone cannot distinguish the user clicking a button from an agent acting while they are away.

### Token exchange and downscoping

Rather than passing the user's own token around, exchange it for a narrower one. OAuth 2.0 Token Exchange (RFC 8693) defines the request: a `subject_token` for the party being acted for, an optional `actor_token` for the party acting, and the wanted `audience` and `scope`. The issued token can carry an `act` claim.

```json
{
  "sub": "user-4821",
  "act": {"sub": "agent:billing-helper@12"},
  "aud": "invoices-api",
  "scope": "invoices.read",
  "run_id": "run-481",
  "exp": 1798640000
}
```

The protocol does not by itself guarantee that the result is narrower. That is the authorisation server's policy, and support for exchange and for the `act` claim varies between identity providers. Test that a request for more than the subject holds is refused.

The token is short-lived and valid for one audience. The model never sees it. A broker in the tool gateway attaches it at call time, so a prompt injection cannot get the model to reveal what it does not have, provided no tool result or error message echoes the token back. Injected text can still try to make the model use the access, which is why the scope is narrow. The gateway takes the user from the session that started the run, never from a user ID supplied by the runtime or the model.

```mermaid
sequenceDiagram
    participant A as Agent runtime (no credentials)
    participant G as Tool gateway
    participant P as Policy engine
    participant I as Identity provider
    participant S as Invoice API
    A->>G: invoices.read for run-481
    G->>G: look up the session behind run-481
    G->>P: may this user, agent and task do this
    P-->>G: allow read only
    G->>I: exchange session token, narrow audience and scope
    alt issued
        I-->>G: short lived token
        G->>S: request with token
        S->>S: check audience, scope, subject and expiry
        S-->>G: rows visible to user-4821
        G-->>A: result without any credential
    else user disabled, or issuer unreachable
        I-->>G: refusal or no answer
        G-->>A: denied, no fallback to a broader credential
    end
```

The downstream service should still check the subject. The gateway is one layer, not the only one.

### The confused deputy in a tool chain

Hardy's original deputy was a compiler allowed to write to a protected directory that also held a billing file. A caller named the billing file as the output file, and the compiler overwrote it. Agent stacks recreate the shape in two ways:

- A tool server holds a broad service account and acts on whatever identifier it is asked about.
- A tool server receives a token and forwards it to a second API. The second API cannot tell the server from the user, and the token works wherever it is accepted.

For the first, authorise the caller against the specific object, not only the server's right to reach it. For the second, never pass an inbound token through. Exchange it for one whose audience is the next service, and make every service reject tokens addressed to someone else. RFC 8707 lets a client name the target resource when asking for a token. Where a stolen token is a realistic risk, bind it to a key the client holds, using DPoP (RFC 9449) or mutual TLS (RFC 8705), so that the bytes alone are not enough at a resource that verifies the binding.

### Subagents, long runs and unattended work

Each delegation hop may narrow authority and never widen it. A subagent gets no more than its parent, through its own token and not the parent's credentials. Record the chain. RFC 8693 allows nested `act` claims for this. It states that access decisions consider only the token's top-level claims and the current actor, which is the outermost `act`. Earlier actors in the nesting are informational. If an earlier hop's limits must still apply, they have to be reflected in the scope that is issued.

A run that waits for days must not hold a long-lived access token. Store a reference to the grant and obtain a fresh token at the moment of use. That stops a revoked user or agent on resume only if the issuer checks their current status. If the deployment must keep a refresh token, it is a long-lived power: keep it in a vault, bind it to the client and make it revocable. Work with no user present, such as a scheduled report, runs as the agent's own identity with narrow scopes that an accountable owner approved, never as an impersonation of whoever set it up.

### Revocation

Revocation has to reach whatever currently holds authority. A self-contained signed token is usually accepted until it expires, because the resource verifies the signature locally and asks nobody. Revoking a session or refresh token stops new tokens, and whether it affects issued ones depends on the deployment. Faster cut-off needs the resource to check something on each request, such as token introspection (RFC 7662) or a deny list, which adds a dependency. Decide in advance what happens when that check is unavailable.

Revocation also does not undo anything. A call accepted a moment earlier may still be running, or may have timed out with its outcome unknown. Reconcile those against the target system.

### What each control does not stop

| Control | Stops | Does not stop |
|---|---|---|
| Intersection of three permission sets | Use of rights outside any one of them | Misuse of rights inside all three |
| Token exchange and downscoping | A token useful far beyond the task | Harm within the narrow scope |
| Audience restriction | Replay at another service that validates the audience | Replay at the intended service |
| Sender-constrained token | Use of a copied token without the key | An attacker who controls the client that holds the key |
| Broker holding credentials | The model reading them from its context | The model asking the broker to act, or a tool result that echoes a credential |
| Short lifetimes | Long use of one token after theft or removal | Use until expiry, or fresh tokens while issuance continues |
| Downstream subject check | A gateway mistake about ownership | A compromised issuer, or a token the gateway obtained for the wrong user |

## Worked example

A user asks an assistant to summarise open performance cases for their team.

```text
user rights     : crm.read, crm.write
agent ceiling   : crm.read, crm.write, hr.read
task grant      : crm.read, hr.read
effective       : crm.read          hr.read is dropped because the user lacks it
gateway         : denies hr.cases.list, logs user, agent, run and reason
agent's answer  : states that it has no access to personnel cases for this user
```

With a shared service account the same request would have succeeded.

How long can access outlive removal? [SIMULATED] Assume the HR directory takes up to 900 s to disable a user at the identity provider, the identity provider issues nothing to a disabled user, access tokens live 300 s and resources allow 60 s of clock skew, with no per-request revocation check.

```text
user disabled in HR      900 + 300 + 60 = 1,260 s   about 21 minutes
```

Now suppose the agent's grant is withdrawn in your own policy store, the gateway caches policy for 60 s and a token already issued can be reused without a new policy check, for example because it is cached for the run:

```text
agent grant withdrawn     60 + 300 + 60 =   420 s   7 minutes
```

A gateway that consults policy on every call stops attaching tokens for that agent after the 60 s cache, though a copy of a token held elsewhere still works for the longer time. Both figures are bounds on when new requests stop being accepted, not on when running work finishes. Shortening the token lifetime does nothing for the 900 s directory delay, which is the largest term.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Act on behalf of the user | Native permissions and clear attribution | Token plumbing through asynchronous work |
| Agent's own service identity | Simple, works unattended | Per-user rules must be rebuilt in the agent |
| Token per call | Narrow and short-lived | Dependence on the identity provider on every call |
| Cached token per run and audience | Fewer exchanges | Authority survives removal for longer |
| Per-request revocation check | Fast cut-off | Latency and a critical dependency |
| Fine-grained scopes | Least privilege | More grants to manage and explain |

Act as the user when a person is present and the data is theirs. Use the agent's own identity for scheduled work, and keep the two paths distinct in the logs.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Users see data they cannot open directly | Retrieval or tools run as a service account | Subject in downstream access logs | Delegated tokens and intersection |
| Credentials appear in traces | Tokens passed through model context | Scan prompts and tool arguments | Broker credentials at the gateway |
| Token accepted by the wrong service | Audience not validated | Resource server configuration | Reject foreign audiences |
| Subagent can do more than parent | Inherits runtime credentials | Delegation chain | Attenuate at each hop |
| Departed user's run continues | Checked only at start | Resume path | Obtain tokens at time of use from an issuer that checks current status |
| Exchange failures, then success with odd subject | Fallback to a service credential | Error path in the broker | Fail closed and alert |

## Build it yourself

Write a policy function over user rights, agent ceiling and task grant, then put a fake identity provider and gateway in front of two fake resources.

1. Ask for a restricted record as a user without rights.
2. Have a subagent request a broader scope than its parent.
3. Forge the user ID in a tool argument and confirm it is ignored in favour of the session.
4. Present a token for one resource to the other.
5. Inject a failure: disable the user while a run is waiting, then make the identity provider time out on resume.

Measure which calls succeed after removal, for how long and whether each log entry names principal, actor and run.

## Check your understanding

1. **What is the confused deputy problem?** A component with more authority than its caller is induced to use it for the caller.
2. **Why take the intersection of three permission sets?** It stops any one of them from granting what the others do not.
3. **Why keep tokens out of model context?** Anything the model can read, injected text can ask it to repeat.
4. **Why is forwarding an inbound token dangerous?** The next service sees the user's authority with no record or limit for the intermediary.
5. **Why does revoking a grant not cut access at once?** Tokens already issued are usually accepted until they expire.
6. **How should an unattended agent authenticate?** As itself, with narrow scopes approved by an accountable owner.

## Related topics

- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [Governing many agents: inventory, ownership, data handling and retirement](../10-02-agent-fleet-governance/README.md)
- [Permission-aware retrieval and tenant isolation](../03-08-permission-aware-retrieval/README.md)
- [Model access control, identity and authorisation](../../ai-infrastructure-and-llm-systems/07-04-model-access-control/README.md)
- [Secrets management and secure configuration delivery](../../ai-infrastructure-and-llm-systems/07-06-secrets-management/README.md)

## Further reading

- Norm Hardy, "The Confused Deputy", ACM SIGOPS Operating Systems Review, 1988.
- RFC 8693, "OAuth 2.0 Token Exchange".
- RFC 8707, "Resource Indicators for OAuth 2.0".
- RFC 9449, "OAuth 2.0 Demonstrating Proof of Possession (DPoP)".
- SPIFFE documentation.
