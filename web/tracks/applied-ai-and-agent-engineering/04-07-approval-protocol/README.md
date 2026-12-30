# Approval as a protocol: exact requests, expiry, escalation and reviewer load

> Study notes · Applied AI & Agent Engineering · Chapter 4: Actions and Side Effects. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent asks "Shall I clean up the old records?" and the user says yes. The user had a test table in mind, and what the agent runs is a delete against production. An approval protects something only if the person saw the exact action and the system executes exactly that action.

## Mental model

An approval is a narrow, expiring permission: this action, with these arguments, for this principal, against this version of the world, granted by someone entitled to grant it. A "yes" in a chat transcript is none of those things.

Be exact about what it buys. A sound protocol establishes that the operation that started matches what an authorised person accepted, within a time window, with the checked preconditions still true. It does not establish that the action is wise, that the person understood it, that it succeeded or that it can be undone.

People can sit in three places. **In the loop** means the action waits for them. **On the loop** means they watch and can interrupt. **After the loop** means they review samples and reverse mistakes. Choose by how reversible the action is and how far the damage reaches.

## How it works

### Tier actions by consequence

| Tier | Examples | Handling |
|---|---|---|
| Read within the user's rights | Search tickets | Run and log |
| Reversible write | Add a draft, open a branch | Run, show it, offer undo |
| Visible or costly write | Send an email, merge, refund | Limits, then approval above a threshold |
| Irreversible or wide | Delete data, change access | Approval with a preview, possibly from someone besides the requester |
| Out of bounds | Disable audit, grant itself rights | No path exists, so nothing to approve |

The tier is a property of the tool **and its arguments**, decided by code. Deleting one draft and deleting a thousand records may be the same function. The model may request a higher level of care, never a lower one.

### The exact request

```json
{
  "approval_id": "a-771",
  "run_id": "r-41",
  "action": {"tool": "delete_records", "version": 3, "principal": "user:u7",
             "args": {"env": "test", "older_than": "2026-01-01"}},
  "digest": "sha256 of the canonical action",
  "preview": {"matching_rows": 1284, "sample_ids": ["t-1", "t-2", "t-3"]},
  "precondition": {"table_version": 93},
  "approver_role": "data_owner",
  "expires_at": "2026-03-02T17:00:00Z"
}
```

The request above names a filter, not rows. The version precondition is what stops it applying to rows that arrived after the preview. Where you can, approve an explicit list of ids instead.

Five properties give the object meaning:

1. **Shown by trusted code.** Render the screen from the structured action and a [dry run](../04-04-previews-and-compensation/README.md), including where each value came from. A model-written justification may appear as marked, inert text, never in place of the facts.
2. **Bound** to a digest of the action, so a changed amount needs a new approval.
3. **Decided by an authorised person** authenticated outside the conversation. Text in the chat saying "approved" is not an approval.
4. **Re-checked at execution**, including argument validation, the principal's authorisation, current policy, the approver's entitlement and the precondition.
5. **Single use, expiring and closed by default.** No response means no.

```python
import hashlib, json

def digest(action):
    canonical = json.dumps(action, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()

def check_and_consume(approval, action, approver, operation_id, now):
    if approval.status != "approved" or now >= approval.expires_at:
        raise Refused("not approved or expired")
    if digest(action) != approval.digest:
        raise Refused("action changed after approval")
    if not approver.can_grant(approval.approver_role):
        raise Refused("approver not entitled")
    if approval.two_person and approver.id == approval.requester_id:
        raise Refused("needs a second person")
    approval.consume(operation_id)   # atomic, fails if another operation holds it
```

"Single use" means one operation, not one network attempt. The approval is consumed by the operation's [idempotency key](../04-03-idempotency-unknown-outcomes/README.md), so a safe resend of that operation passes and a second operation does not. After expiry, only look up what happened. The precondition belongs in the write itself, as a conditional update, so nothing can change between checking and acting.

```mermaid
sequenceDiagram
    participant A as Agent runtime
    participant G as Approval service
    participant R as Reviewer
    participant X as Executor
    participant T as Target system
    A->>G: proposed action and preview
    G->>G: store request and digest
    G->>R: show canonical action and origins
    R-->>G: decision on that digest
    G-->>A: wake run with approval id
    A->>X: execute with approval id
    X->>X: recheck policy and stop switch
    X->>G: verify and consume for operation k1
    G-->>X: accepted
    X->>T: conditional write with key k1
    alt response received
        T-->>X: applied or precondition failed
        X-->>A: result
    else no response
        X-->>A: unknown outcome, reconcile before anything else
    end
```

### Waiting is durable state

```mermaid
stateDiagram-v2
    state "Waiting for approval" as waiting
    state "Approved" as ok
    state "Rejected with reason" as no
    state "Expired" as expired
    state "Stale, world changed" as stale
    state "Refused at execution" as refused
    state "Executed" as done
    state "Outcome unknown" as unknown
    state "Handed to a person" as person
    [*] --> waiting
    waiting --> ok : approver accepts
    waiting --> no : approver declines
    waiting --> expired : deadline passes
    ok --> done : checks pass and write applies
    ok --> refused : digest, policy or entitlement fails
    ok --> expired : expires before execution
    ok --> stale : precondition differs
    ok --> unknown : sent, no answer
    unknown --> done : reconciliation finds the effect
    unknown --> person : cannot be determined
    stale --> waiting : new preview and request
```

A waiting run should hold no worker, open connection or live sandbox. Persist the pending action, notify the approver and resume on the decision, using [checkpoints and resume](../05-04-checkpoints-durable-state/README.md). A rejection returns to the model as an observation with the reason, so it can propose something else. Block a repeat of the same digest in that run.

Set expiry by how fast the preview goes stale and how long the approver realistically needs. On expiry, record why, tell the requester and require a fresh request. Cancelling the run must also withdraw its pending approvals.

### Escalation

Two things get escalated. An unanswered request moves to a backup approver or a role queue before it expires, and escalation never turns silence into consent. A stuck run hands over the whole problem rather than one action.

Trigger a hand-over from signals code can see: a policy match, repeated failure of the same step, exhausted budget, missing permission or an explicit request from the user. Model-reported confidence is weak by itself. Hand over a package a person can act on: the goal, what was done, what is pending or unknown, the evidence and the specific question. Pausing, redirecting and taking over a live run belong to [cancellation and steering](../05-05-cancellation-and-steering/README.md). An argument edited by the reviewer is a new action with a new digest, and goes through validation and policy again.

### Reviewer load

Reviewers are a queue with finite capacity, and an overloaded one produces two-second approvals. Route to a role with an owner rather than a channel. Show the difference from the current state, not raw JSON alone. Group related changes into one request only when the reviewer can see every item and the digest covers the list. Above all, reduce volume by making more actions reversible and narrower, not by hiding detail.

### What gates do not cover

A gate on `send_email` does nothing if the agent can also run a shell command that posts to the mail server. Enforce at the boundary where the effect happens. Policy and the audit record of who decided what belong to [policy enforcement and audit trails](../08-06-tool-security-policy/README.md).

| Control | Does not stop |
|---|---|
| Digest binding | Approval of a harmful but accurately shown request |
| Preconditions | Changes to anything they do not name |
| Expiry | A wrong decision made quickly |
| Single use | A second approval for a duplicate request |
| Second person | Collusion, or two people who do not look |

## Worked example

[SIMULATED] Assume 500 runs a day, 4 write actions per run and 20 seconds for a careful review.

```text
approve every write:   500 x 4 = 2,000 approvals
                       2,000 x 20 s = 40,000 s, about 11.1 hours a day

approve risky 10%:     200 approvals = 4,000 s, about 1.1 hours a day
```

Under the first policy people will not spend eleven hours reading carefully. They will click through, which gives the appearance of control without the substance.

## Trade-offs

| Pattern | You gain | You pay |
|---|---|---|
| Approve every action | Maximum visibility | Fatigue and slow runs |
| Risk-tiered approval | Attention where it matters | Classification that can be wrong |
| Approve the plan once | Few interruptions | Actions may drift from the plan |
| Session grant for a narrow action | Less repetition | A wider window for misuse |
| Review after the fact with undo | No waiting | Works only for reversible effects |

If you approve a plan, bind the approval to the resources and operations it lists, and ask again for anything outside them.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Executed action differs from the approved one | Approval keyed to a run or a text summary | Digest of both actions | Bind to canonical arguments |
| Approved in seconds | Too many prompts or unreadable previews | Time to decision by tier | Cut low-risk prompts, improve previews |
| Runs wait for days | No owner, expiry or reminder | Age of pending approvals | Route to a role, expire and escalate |
| Gated effect happens without approval | Another tool reaches the same system | Downstream audit logs | Enforce at the boundary |
| Effect applied twice from one approval | Consumed per attempt or not atomically | Consume records and keys | Bind to one operation key |
| Same request after rejection | Reason not returned | Observation after rejection | Return it and block identical digests |

## Build it yourself

Add an approval queue to a small agent with a `delete_records` tool over a SQLite table.

1. Store approvals with digest, preview, precondition and expiry.
2. Inject failures: insert rows between approval and execution, change one argument, deliver the approval message twice, let it expire and drop the response after the delete commits.
3. Restart the process while a request is pending.

Measure which attempts were refused and by which check, and how many times each approved operation applied.

## Check your understanding

1. **Why bind approval to a digest?** So the action that runs is the one reviewed. Changes to the underlying data need the separate precondition.
2. **Why not show the model's summary to the approver?** It can be wrong or shaped by injected content.
3. **What should an expired approval mean?** Denial, with a fresh request needed.
4. **What does single use mean under retries?** One operation under one key, however many attempts that takes.
5. **How does approval fatigue reduce safety?** People approve without reading, so the gate stops filtering.
6. **Why can a tool-level gate be bypassed?** Another capability may produce the same effect.

## Related topics

- [Previews, compensating actions and partial failure across multi-step changes](../04-04-previews-and-compensation/README.md)
- [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md)
- [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [Termination: budgets, loop detection and verified completion](../05-06-stopping-and-budgets/README.md)

## Further reading

- Parasuraman, Sheridan and Wickens, "A model for types and levels of human interaction with automation", IEEE Transactions on Systems, Man, and Cybernetics, 2000.
- Amershi et al., "Guidelines for Human-AI Interaction", CHI 2019.
