# Tool-level security, permissions and policy enforcement

> Study notes · Applied AI & Agent Engineering · Chapter 6: Evaluation, Safety & Guardrails. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A `get_customer(customer_id)` tool that runs with the service's own credentials will return any record the model names. The system prompt says to stay within the current user's account, but that is a sentence, not a check. Enforcement has to sit where the call is executed and rely on facts the model cannot write.

## Mental model

**Treat every tool call as a request from an untrusted client.** The model may be mistaken or steered by [injected text](../06-05-prompt-injection/README.md). The server behind the tool applies the same discipline it would apply to a public API.

Separate two roles. The **decision point** answers allow, deny or require approval from a principal, an action, a resource and a context. The **enforcement point** is the code that every call must cross and that obeys the answer.

The effective permission is an intersection:

```text
effective = rights of the user  AND  grant to this agent  AND  scope of this task
```

An agent acting for a user should never be able to do more than that user. Usually it should be able to do much less.

## How it works

### The enforcement pipeline

```mermaid
flowchart TB
    M["Model output<br/>(untrusted tool call)"]
    subgraph pep["Enforcement point (trusted)"]
        ID["Attach identity from session"]
        VAL{"Schema and semantic<br/>argument checks"}
        PDP{"Policy decision<br/>(scope, ownership, limits, flow)"}
        AP{"Approval matches<br/>this exact call?"}
        EX["Execute with a short-lived<br/>scoped credential"]
        FL["Filter result fields,<br/>label trust"]
    end
    LOG["Audit log"]
    H["Approver"]
    D["Structured denial"]
    M --> ID
    ID --> VAL
    VAL -->|"invalid"| D
    VAL -->|"valid"| PDP
    PDP -->|"deny or error"| D
    PDP -->|"allow"| EX
    PDP -->|"require approval"| AP
    AP -->|"no"| H
    H -->|"approves"| AP
    H -->|"rejects"| D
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

Never accept the caller's `user_id`, `tenant_id` or `role` as tool parameters. Bind them on the server from the authenticated session, and leave them out of the schema so that the model has nothing to fill in. An id that names the target of an action, such as an order, is an ordinary argument and must be checked against the caller's rights.

The classic failure is the **confused deputy**: a privileged component performs a request for someone who lacks the right to make it, using its own authority. A tool server with a broad service account is a deputy waiting to be confused. Exchange the user's session for a short-lived token limited to the task, and have the downstream system check it again.

### Narrow tools beat general ones

`run_sql(query)` cannot be authorised meaningfully, because the decision would require understanding every possible query. `list_open_invoices(month)` can. Where a general tool is unavoidable, push enforcement down to the resource: a read-only database role with row-level security, or a [sandbox](../05-07-sandboxed-execution/README.md) with no credentials. Row rules must depend on something the query cannot change, so not on a session setting that free-form SQL can overwrite. Even then the query can read everything the role may see and can be expensive to run.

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
    effects = [r.effect for r in rules if r.matches(ctx, resource)]
    for effect in ("deny", "require_approval", "allow"):
        if effect in effects:
            return Decision(effect, rules_version=rules.version)
    return Decision.deny("no_matching_rule", rules_version=rules.version)
```

Four properties are deliberate. Deny wins over approval, and approval wins over allow. No match means no. Facts about the resource are loaded from the system of record, not taken from arguments or from the conversation. The decision records which rule set produced it. If the decision function raises or times out, the enforcement point denies.

Keep rules in version control with tests that list calls and expected decisions. Run a new rule in a log-only mode against real traffic before it blocks anything.

### Arguments and limits

A schema proves that `amount` is a number. Semantic checks prove that it is positive, in the right currency and not above what is still refundable. Recipients, account numbers and URLs should come from a set the server already knows, not from free text, although the model can still pick the wrong member of that set.

Per-call limits invite splitting. An agent can issue five small refunds to stay under a threshold meant for one large one, without any malice. Keep cumulative counters per task, user and time window. Check the limit and reserve the amount in one atomic step before the effect, and release it only when the effect is known not to have happened. A limit that is read and then written in two steps fails under parallel calls.

### Approval binds to the call

```python
digest = sha256(canonical_json({
    "tool": call.name, "version": tool.version, "args": call.args,
    "principal": ctx.principal.id, "resource_version": resource.version,
}))
```

The approval stores this digest, an expiry and the approver, and is consumed once. At execution time recompute the digest and re-run the policy, because the order may have been refunded by someone else in the meantime. The workflow around approvals is in [safety boundaries and approval gates](../06-09-safety-approvals-audit/README.md), and the transition guard in [state machines](../05-05-agent-state-machines/README.md).

### Results are part of the boundary

Return only the fields the task needs. A record with a full card number in it has already leaked into the context, the trace and possibly the reply. Mark results that contain third-party text as untrusted. The mark stops nothing by itself, so a policy rule has to act on it. Error messages should not confirm that another tenant's object exists.

### What each control does not stop

| Control | Stops | Does not stop |
|---|---|---|
| Server-bound identity | Model choosing who it acts as | A stolen session, or naming another user's record when ownership is unchecked |
| Scope intersection | Use of rights the task never needed | Misuse of rights the task does need |
| Schema and semantic checks | Malformed or out-of-range calls | A valid call that is the wrong decision |
| Narrow tools | Arbitrary operations | Harmful sequences of permitted operations |
| Cumulative limits | Splitting and runaway loops | Harm below the limit |
| Bound approval | Changing a call after review | A reviewer approving something harmful |
| Result filtering | Over-exposure of fields | Sensitive text inside an allowed field |
| Audit log | Actions on this path leaving no record | The actions themselves, since it only records them |

## Worked example

[SIMULATED] One task proposes four refunds against an order that paid 200, using the rules above.

```text
call 1  refund 40   task total would be 40    refund-auto-limit        allow
call 2  refund 40   task total would be 80    refund-auto-limit        allow
call 3  refund 40   task total would be 120   refund-cumulative        require approval
call 4  refund 150  more than is refundable   refund-over-paid         deny
```

`task_total` includes the proposed call. Call 4 matches both an approval rule and a deny rule, and deny wins, so no reviewer is ever asked to approve an impossible refund. A policy that looked only at each call's own amount would have allowed all three refunds of 40 without anyone seeing the total.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Checks inside each tool | Domain knowledge close to data | Uneven coverage |
| Central policy engine | Consistent, reviewable rules | Latency, dependency, shared schema |
| Fail closed | No action without a decision | Outages stop the agent |
| Broad scopes | Fewer permission errors | Large blast radius |
| Just-in-time narrow tokens | Small blast radius | Token service and more moving parts |
| Approval for every write | Oversight | Fatigue that turns into rubber stamps |

Put authorisation and ownership in a central path that cannot be skipped, keep business invariants in the service that owns the data and check both. Reserve human approval for actions that are irreversible, expensive or unusual.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Agent reads another user's data | Identity taken from arguments | Tool schema for identity fields | Bind identity on the server |
| Limit exceeded | Split or parallel calls | Counter update logic | Atomic cumulative counters |
| Approved call differs from executed | Approval keyed on task only | Digest at review and execution | Bind to canonical arguments |
| Actions continue during policy outage | Errors treated as allow | Enforcement error path | Default deny and alert |
| Denied action done anyway | Second route such as a shell | All paths to the resource | Enforce at the resource too |
| Model retries a denial endlessly | Denial looks transient | Error shape returned | Mark non-retryable with a reason |

## Build it yourself

Build a payments tool server with two tenants, the rules above and an in-memory audit log.

1. Write table-driven tests of calls and expected decisions before the engine.
2. Drive it from a scripted client that behaves like a hostile model.
3. Inject failures: ask for the other tenant's order, send ten small refunds in parallel, change the amount after approval, make the policy store time out and add a debug tool that bypasses the pipeline.

Count effects that happen without a recorded allow or valid approval. The target is zero, and the bypass tool shows why the count must come from the payment system and not from your own log.

## Check your understanding

1. **Why keep identity out of tool schemas?** A field the model can fill is a field an attacker can influence.
2. **What is a confused deputy?** A trusted component that uses its own authority for a requester who does not have it.
3. **Why must deny override allow?** A broad grant added later must not erase a specific prohibition.
4. **How do per-call limits fail?** Many small calls achieve what one large call may not.
5. **Why re-check policy after approval?** The resource or the principal's rights may have changed while waiting.
6. **What does a perfect policy layer still allow?** Permitted actions taken for the wrong reason.
7. **Where should a check live when a shell tool exists?** At the resource and the sandbox, since the shell can route around a tool-specific rule.

## Related topics

- [File-system, process and network permissions](../05-08-permissions-model/README.md)
- [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md)
- [Safety boundaries, approval gates and auditability](../06-09-safety-approvals-audit/README.md)
- [Tool execution infrastructure: validation, retries, timeouts and idempotency](../02-02-tool-execution-infrastructure/README.md)
- [Enterprise agent identity, governance and lifecycle management](../08-07-agent-identity-governance/README.md)
- [Model access control, identity and authorisation](../../ai-infrastructure-and-llm-systems/07-04-model-access-control/README.md)

## Further reading

- Hardy, "The Confused Deputy", ACM SIGOPS Operating Systems Review, 1988.
- Saltzer and Schroeder, "The Protection of Information in Computer Systems", Proceedings of the IEEE, 1975.
- OWASP Top 10 for Large Language Model Applications.
