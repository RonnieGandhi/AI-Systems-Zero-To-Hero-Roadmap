# Policy enforcement at the tool boundary and decision audit trails

> Study notes · Applied AI & Agent Engineering · Chapter 8: Containment and Authority. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A `get_customer(customer_id)` tool that runs with the service's own credentials will return any record the model names. The system prompt says to stay within the current user's account, but that is a sentence, not a check. Weeks later someone asks why a subscription was cancelled and who allowed it, and a chat transcript cannot answer. Enforcement has to sit where the call executes, rely on facts the model cannot write and leave a record of what it decided.

## Mental model

**Treat every tool call as a request from an untrusted client.** The model may be mistaken or steered by [injected text](../08-02-prompt-injection/README.md). The server behind the tool applies the same discipline it would apply to a public API.

Separate three jobs:

- The **decision point** answers allow, deny or require approval from a principal, an action, a resource and a context.
- The **enforcement point** is code that every call must cross and that obeys the answer.
- The **record** is evidence of what was requested, decided and done.

The effective permission is the intersection of the user's rights, the agent's ceiling and the grant for this task. [Delegated identity](../08-05-delegated-identity/README.md) covers how that intersection becomes a credential.

## How it works

### The enforcement pipeline

```mermaid
flowchart TB
    M["Model output<br/>(untrusted tool call)"]
    subgraph pep["Enforcement point (trusted)"]
        ID["Attach identity from session"]
        VAL{"Schema and semantic<br/>argument checks"}
        PDP{"Policy decision<br/>(scope, ownership, limits)"}
        AP{"Valid approval for<br/>this exact call?"}
        EX["Record intent, execute with<br/>scoped credential"]
        FL["Filter result fields,<br/>label trust"]
    end
    LOG["Audit log"]
    D["Structured denial"]
    M --> ID
    ID --> VAL
    VAL -->|"invalid"| D
    VAL -->|"valid"| PDP
    PDP -->|"deny, error or no rule"| D
    PDP -->|"allow"| EX
    PDP -->|"require approval"| AP
    AP -->|"no, report approval required"| D
    AP -->|"yes"| EX
    EX --> FL
    FL --> M
    PDP -.-> LOG
    EX -.-> LOG
    D -.-> LOG
    D --> M
```

Order matters. Identity is attached before anything reads the arguments. Invalid input is rejected before policy code interprets it. The decision is recorded whether or not the call runs.

### Identity comes from the session

Never accept the caller's `user_id`, `tenant_id` or `role` as tool parameters. Bind them on the server and leave them out of the schema, so the model has nothing to fill in. An id that names the target of an action, such as an order, is an ordinary argument and must be checked against the caller's rights.

### Narrow tools and tiers of consequence

`run_sql(query)` cannot be authorised meaningfully, because the decision would require understanding every possible query. `list_open_invoices(month)` can. Where a general tool is unavoidable, push enforcement down to the resource: a read-only database role with row-level security, or a [sandbox](../08-03-sandboxed-execution/README.md) with no credentials. Row rules must depend on something the query cannot change, so not on a session setting that free-form SQL can overwrite. Even then the query can read everything the role may see and can be expensive to run.

Classify each operation, with its arguments, by reversibility, people affected, money and visibility outside the organisation.

| Tier | Examples | Default control |
|---|---|---|
| Read within the user's rights | Search, fetch own records | Automatic, logged |
| Reversible write | Draft, label, open a branch | Automatic, logged, undo available |
| Costly or external | Send, refund, deploy | Limits, approval above a threshold |
| Irreversible or wide | Delete data, bulk send, change permissions | Approval, sometimes two people |
| Out of bounds | Disable audit, grant itself rights, cross tenants | No path exists |

The last tier is enforced by absence: no credential, tool or network route. Check indirect routes too, such as editing a pipeline that runs with more rights than the agent holds.

### Policy as code

```yaml
- id: refund-auto-limit
  tool: payments.refund
  when: {amount_lte: 50, task_total_lte: 100}
  effect: allow
- id: refund-large
  tool: payments.refund
  when: {amount_gt: 50}
  effect: require_approval
- id: refund-cumulative
  tool: payments.refund
  when: {task_total_gt: 100}
  effect: require_approval
- id: refund-over-paid
  tool: payments.refund
  when: {amount_exceeds_refundable: true}
  effect: deny
```

```python
def decide(ctx, rules, resources):
    held = ctx.principal.scopes & ctx.agent_scopes & ctx.task_scopes
    if not ctx.tool.required_scopes <= held:
        return Decision.deny("missing_scope")
    resource = resources.load(ctx.tool.resource_id(ctx.args))   # authoritative
    if resource is None or resource.tenant != ctx.principal.tenant:
        return Decision.deny("not_found")          # do not reveal existence
    # Add a record ownership check here if users may not see the whole tenant.
    # task_total rules also need an atomic reservation before execution (not shown).
    effects = [r.effect for r in rules if r.matches(ctx, resource)]
    for effect in ("deny", "require_approval", "allow"):
        if effect in effects:
            return Decision(effect, rules_version=rules.version)
    return Decision.deny("no_matching_rule", rules_version=rules.version)
```

Deny wins over approval, and approval wins over allow. No match means no. Facts about the resource come from the system of record, not from arguments or conversation. If the function raises or times out, the enforcement point denies. Keep rules in version control with tests that list calls and expected decisions, and run a new rule in log-only mode against real traffic before it blocks anything.

### Limits and stop switches

A schema proves that `amount` is a number. Semantic checks prove that it is positive, in the right currency and not above what is still refundable. Recipients, account numbers and URLs should come from a set the server already knows, although the model can still pick the wrong member.

Per-call limits invite splitting. An agent can issue five small refunds under a threshold meant for one large one, without any malice. Keep cumulative counters per task, user and time window. Check and reserve in one atomic step before the effect, and release only when the effect is known not to have happened. A timeout means the outcome is unknown, so the reservation stays until reconciliation. A limit read and then written in two steps fails under parallel calls.

Add brakes that do not depend on the model: a circuit breaker that pauses an agent after an unusual burst of destructive calls, and a switch that stops new effects for one tool, tenant or agent. The enforcement point consults the switch on every call, not only when a run starts. Test it.

When policy requires approval, the approval binds to a digest of the exact call, is used once, expires and is re-checked at execution, when policy runs again. [Approval as a protocol](../04-07-approval-protocol/README.md) owns that exchange.

### Results are part of the boundary

Return only the fields the task needs. A full card number in a result has already leaked into the context, the trace and possibly the reply. Mark results containing third-party text as untrusted. The mark stops nothing by itself, so a rule has to act on it.

### The decision record

```json
{
  "seq": 88121, "time": "2026-12-28T10:14:03Z",
  "task": "t_5512", "principal": "user:u7", "agent": "support-agent",
  "config_digest": "c41f", "tool": "billing.cancel",
  "args_digest": "9a7e", "args_redacted": {"subscription": "S-204"},
  "decision": "approved", "rules_version": "r17", "approver": "user:u12",
  "outcome": "succeeded", "effect_id": "cxl_88",
  "prev_hash": "5d02", "hash": "e8b1"
}
```

The record above is a joined view. An append-only log writes it as two entries, intent before the effect and outcome after it. An intent with no outcome is a signal to reconcile against the target system, not to retry blindly. If the audit store is unavailable, block the tiers that need it.

```mermaid
sequenceDiagram
    participant E as Enforcement point
    participant L as Audit log
    participant T as Target system
    E->>L: intent (digest, rule version, decision)
    alt log write fails
        E->>E: do not execute
    else recorded
        E->>T: execute with idempotency key
        alt response arrives
            T-->>E: result and effect id
            E->>L: outcome
        else timeout, or restart finds an intent with no outcome
            E->>L: outcome unknown
            E->>T: reconcile before any retry (by key if supported)
        end
    end
```

A [trace](../09-01-agent-observability/README.md) serves debugging and may be sampled or truncated. An audit log aims to be complete for effects, access controlled and retained by policy.

### Tamper evidence and privacy

Hash each record together with the previous record's hash, and write with a separate credential to append-only storage. Editing a middle record then breaks the chain unless every later hash is recomputed. Appends must be serialised, or the chain partitioned, for example per tenant. Publish the head hash periodically to a system the log writer cannot modify, or a writer can recompute the chain or cut off its tail.

Logs that keep everything become a second copy of sensitive data. Store references and digests where they suffice, redact before writing and set retention. A digest of a guessable value can be reversed by trying candidates. [Audit logging and attribution](../../ai-infrastructure-and-llm-systems/07-08-audit-and-attribution/README.md) covers delivery and tamper resistance in depth.

### What each control does not stop

| Control | Stops | Does not stop |
|---|---|---|
| Server-bound identity | Model choosing who it acts as | A stolen session, or unchecked ownership of a named record |
| Scope intersection | Rights the task never needed | Misuse of rights it does need |
| Argument checks | Malformed or out-of-range calls | A valid call that is the wrong decision |
| Narrow tools | Arbitrary operations | Harmful sequences of permitted ones |
| Cumulative limits, circuit breaker | Large or fast damage | Harm below the threshold, or before it trips |
| Stop switch | New effects after someone notices | Actions already sent |
| Missing capability | Anything that needs it | Harm using what remains, or an indirect route through another system |
| Intent written before effect | An effect on this path with no trace when the log is down | The action itself, or effects from another path |
| Result filtering | Extra fields reaching context | Sensitive text inside an allowed field |
| Hash chain with anchor | Unnoticed rewriting or truncation before the anchor | False entries from a compromised writer, or rewriting or loss after the last anchor |

## Worked example

[SIMULATED] One task proposes four refunds against an order that paid 200, using the rules above.

```text
call 1  refund 40   task total would be 40    refund-auto-limit        allow
call 2  refund 40   task total would be 80    refund-auto-limit        allow
call 3  refund 40   task total would be 120   refund-cumulative        require approval
call 4  refund 150  more than is refundable   refund-over-paid         deny
```

`task_total` includes the proposed call. Call 4 matches both an approval rule and a deny rule, and deny wins, so no reviewer is asked to approve an impossible refund. A policy that looked only at each call's own amount would have allowed all three refunds of 40 without anyone seeing the total.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Checks inside each tool | Domain knowledge close to data | Uneven coverage |
| Central policy engine | Consistent, reviewable rules | Latency, dependency, shared schema |
| Fail closed | No action without a decision | Outages stop the agent |
| Just-in-time narrow tokens | Small blast radius | Token service and more moving parts |
| Block when audit is down | No unrecorded effects on this path | Availability tied to the log |
| Full payload logging | Easy reconstruction | Privacy and breach exposure |

Put authorisation and ownership in a central path that cannot be skipped, keep business invariants in the service that owns the data and check both.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Agent reads another user's data | Identity taken from arguments | Tool schema for identity fields | Bind identity on the server |
| Limit exceeded | Split or parallel calls | Counter update logic | Atomic cumulative counters |
| Actions continue during policy outage | Errors treated as allow | Enforcement error path | Default deny and alert |
| Denied action done anyway | Second route such as a shell | All paths to the resource | Enforce at the resource too |
| Model retries a denial endlessly | Denial looks transient | Error shape returned | Mark non-retryable with a reason |
| Effects in the target with no record | Best-effort logging or a bypass | Reconcile target against log | Write intent first, close the bypass |

## Build it yourself

Build a payments tool server with two tenants, the rules above and a hash-chained log.

1. Write table-driven tests of calls and expected decisions before the engine.
2. Drive it from a scripted client that behaves like a hostile model.
3. Inject failures: ask for the other tenant's order, send ten small refunds in parallel, make the policy store time out, crash between intent and outcome, alter and truncate the log and add a debug tool that bypasses the pipeline.

Count effects that happen without a recorded allow or valid approval. The target is zero, and the bypass tool shows why the count must come from the payment system and not from your own log.

## Check your understanding

1. **Why keep identity out of tool schemas?** A field the model can fill is a field an attacker can influence.
2. **Why must deny override allow?** A broad grant added later must not erase a specific prohibition.
3. **How do per-call limits fail?** Many small calls achieve what one large call may not.
4. **Why write intent before acting?** A crash then leaves evidence that something may have happened.
5. **What does a hash chain not detect alone?** Truncation, or an edit followed by recomputing every later hash.
6. **What does a perfect policy layer still allow?** Permitted actions taken for the wrong reason.

## Related topics

- [Approval as a protocol: exact requests, expiry, escalation and reviewer load](../04-07-approval-protocol/README.md)
- [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md)
- [Delegated identity: acting for a user without borrowing all their power](../08-05-delegated-identity/README.md)
- [Filesystem, network and credential scoping with resource quotas](../08-04-resource-scoping-quotas/README.md)
- [Audit logging and usage attribution across tenants](../../ai-infrastructure-and-llm-systems/07-08-audit-and-attribution/README.md)

## Further reading

- Hardy, "The Confused Deputy", ACM SIGOPS Operating Systems Review, 1988.
- Saltzer and Schroeder, "The Protection of Information in Computer Systems", Proceedings of the IEEE, 1975.
- Schneier and Kelsey, "Secure Audit Logs to Support Computer Forensics", ACM Transactions on Information and System Security, 1999.
- OWASP Top 10 for Large Language Model Applications.
