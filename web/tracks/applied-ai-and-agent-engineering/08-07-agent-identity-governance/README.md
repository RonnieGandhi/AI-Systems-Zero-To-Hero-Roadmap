# Enterprise agent identity, governance and lifecycle management

> Study notes · Applied AI & Agent Engineering · Chapter 8: Real-World Agentic Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent runs under one powerful service account. A user who cannot open personnel records asks it a question, it answers from them and the audit log names only the service account. This is the confused deputy problem: a trusted component uses its own authority on behalf of someone who has less. Preventing it requires knowing, for every action, who asked, what acted and with what authority.

## Mental model

Every action has three parts: a **principal** (the person or system that asked), an **actor** (a specific agent version in a specific run) and a **delegation** (what was granted for this task). The effective permission is the intersection of the principal's rights, the agent's maximum scopes and the task's grant. None of the three can widen the others.

Agents are non-human identities. Like any identity, each needs an owner, a purpose, a review date and a way to be switched off.

## How it works

### Separate identities for separate things

Register each agent with an identity, an owner and a ceiling of scopes it may ever use. Give the running process a workload identity, for which SPIFFE is one standard, so that services can authenticate the runtime without a shared secret. Give each run an ID that follows it everywhere. Logs that record only the process, or only the user, cannot reconstruct what happened.

### Delegation by token exchange

Rather than passing the user's own token around, exchange it for a narrower one. OAuth 2.0 Token Exchange (RFC 8693) defines such an exchange and an `act` claim that records who is acting for the subject.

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

The token is short-lived and valid for one audience. The model never sees it. A broker in the tool gateway attaches it at call time, so a prompt injection cannot get the model to reveal it. Injected text can still try to make the model use the access, which is why the scope is narrow. The gateway takes the user from the authenticated session that started the run, never from a user ID supplied by the runtime or the model.

```mermaid
sequenceDiagram
    participant A as Agent runtime
    participant G as Tool gateway
    participant P as Policy engine
    participant I as Identity provider
    participant S as Invoice API
    A->>G: invoices.read for run-481
    G->>G: look up the session behind run-481
    G->>P: may this user, agent and task do this
    P-->>G: allow read only
    G->>I: exchange session for a narrow token
    I-->>G: short lived token
    G->>S: request with token
    S->>S: check audience, scope and subject
    S-->>G: rows visible to user-4821
    G-->>A: result without any credential
```

The downstream service should still check the subject. The gateway is one layer, not the only one.

### Policy and approvals

The policy engine evaluates scopes together with context: data classification, action risk, tenant and approval state, as covered in [tool-level security and policy](../06-06-tool-security-policy/README.md). Bind an approval to a digest of the exact arguments, let it be used once and expire it. For high-risk actions the approver should hold the right themselves and should not be the requester.

### Subagents, long runs and scheduled work

Each delegation hop may narrow authority and never widen it, so a subagent gets no more than its parent's authority, through its own token and not the parent's credentials. Record the chain.

A run that waits for days must not hold a long-lived token. Fetch a fresh one at the moment of use. That also stops a revoked user or agent on resume, provided the issuer checks their current status. Work with no user present, such as a scheduled report, runs as the agent's own identity with narrow scopes that its owner approved, never as an impersonation of whoever set it up.

### Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Registered
    Registered --> Approved : risk review passed
    Approved --> Active : credentials enabled
    Active --> Registered : scope or model change needs review
    Active --> Suspended : incident or no owner
    Suspended --> Active : cleared
    Active --> Retired : decommissioned
    Suspended --> Retired : not restored
    Retired --> [*]
```

Recertify on a schedule and remove scopes that were never used. Detect orphans by checking that the owner still exists. Retirement revokes credentials and tool grants, disposes of memory according to [retention rules](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md) and keeps the audit record.

### Governance that can act

Keep one inventory that answers, for any agent: who owns it, which data classes it can reach, which tools can change things, which model providers see its data and when it was last reviewed. Build it from registration and gateway records, not from a questionnaire that goes stale. Provide switches at three levels: one agent version, one agent and one tool across all agents. Revocation is only as fast as the longest token lifetime or cached policy decision, so choose those lifetimes from how quickly you need to be able to stop something.

### Audit

For each action record principal, actor and version, delegation chain, tool, argument digest, policy version, decision, approval reference and outcome. [Audit logging and attribution](../../ai-infrastructure-and-llm-systems/07-08-audit-and-attribution/README.md) covers tamper resistance and retention.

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

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Act on behalf of the user | Native permissions and clear attribution | Token plumbing through asynchronous work |
| Agent's own service identity | Simple, works unattended | Per-user rules must be rebuilt in the agent |
| Token per call | Small window if leaked | Dependence on the identity provider on every call |
| Fine-grained scopes | Least privilege | More grants to manage and explain |
| Central policy engine | Consistent decisions and one audit point | Latency and a critical dependency |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Users see data they cannot open directly | Retrieval or tools run as a service account | Subject in downstream access logs | Delegated tokens and intersection |
| Old agents still hold credentials | No owner, no expiry | Last run and owner lookup | Recertification and automatic suspension |
| Credentials appear in traces | Tokens passed through model context | Scan prompts and tool arguments | Broker credentials at the gateway |
| Scopes only ever grow | Additions without review | Scopes unused over a long period | Remove unused grants |
| One approval covers many actions | Not bound to arguments | Approval record against calls | Digest, single use and expiry |
| Subagent can do more than parent | Inherits runtime credentials | Delegation chain | Attenuate at each hop |
| Departed user's run continues | Checked only at start | Resume path | Re-check at time of use |

## Build it yourself

Write a policy function over user rights, agent ceiling and task grant, then put a fake tool gateway in front of two resources.

1. Ask for a restricted record as a user without rights.
2. Have a subagent request a broader scope than its parent.
3. Forge the agent name in a request header and confirm it is ignored in favour of the authenticated identity.
4. Revoke the user while a run is waiting.

Measure allowed and denied calls, and whether each log entry names principal, actor and run.

## Check your understanding

1. **What is the confused deputy problem?** A component with more authority than its caller is induced to use it for the caller.
2. **Why take the intersection of three permission sets?** It stops any one of them from granting what the others do not.
3. **Why keep tokens out of model context?** Anything the model can read, injected text can ask it to repeat.
4. **Why re-check authority on resume?** Rights may have changed while the run waited.
5. **How should an unattended agent authenticate?** As itself, with narrow scopes approved by an accountable owner.
6. **What must happen at retirement?** Revoke credentials and grants, handle stored memory and retain the audit trail.

## Related topics

- [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md)
- [Safety boundaries, approval gates and auditability](../06-09-safety-approvals-audit/README.md)
- [Internal developer platforms and agent enablement](../08-06-agent-developer-platforms/README.md)
- [Model access control, identity and authorisation](../../ai-infrastructure-and-llm-systems/07-04-model-access-control/README.md)
- [Audit logging and usage attribution across tenants](../../ai-infrastructure-and-llm-systems/07-08-audit-and-attribution/README.md)

## Further reading

- Norm Hardy, "The Confused Deputy", ACM SIGOPS Operating Systems Review, 1988.
- RFC 8693, "OAuth 2.0 Token Exchange".
- SPIFFE documentation.
