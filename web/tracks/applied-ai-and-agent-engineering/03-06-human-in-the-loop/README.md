# Human approval, escalation and intervention patterns

> Study notes · Applied AI & Agent Engineering · Chapter 3: Single-Agent Architecture. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent asks "Shall I clean up the old records?" and the user says yes. What the user had in mind was a test table, and what the agent runs is a delete against production. An approval only protects anything if the person saw the exact action and the system executes exactly that action.

## Mental model

An approval is a narrow, expiring permission: this action, with these arguments, against this version of the world, granted by someone entitled to grant it. A "yes" in a chat transcript is none of those things.

People can sit in three places. **In the loop** means the action waits for them. **On the loop** means they watch and can interrupt. **After the loop** means they review samples and reverse mistakes. Choose by how reversible the action is and how far the damage reaches.

## How it works

### Tier actions by risk

| Tier | Example | Handling |
|---|---|---|
| Read within the user's own scope | Search tickets | Run and log |
| Reversible write | Add a draft, open a branch | Run, show it, offer undo |
| Visible or costly write | Send an email, merge, spend | Approve before execution |
| Irreversible or wide | Delete data, change access | Approve with preview, possibly two people, or forbid |

The tier is a property of the tool and its arguments, decided by code. The model may request a higher level of care, never a lower one.

### The approval object

```json
{
  "approval_id": "a-771",
  "run_id": "r-41",
  "action": {"tool": "delete_records", "args": {"env": "test", "older_than": "2026-01-01"}},
  "digest": "sha256 of the canonical action",
  "preview": {"matching_rows": 1284, "sample_ids": ["t-1", "t-2", "t-3"]},
  "precondition": {"table_version": 93},
  "approver_role": "data_owner",
  "expires_at": "2026-03-02T17:00:00Z"
}
```

Four rules give it meaning:

1. Render the approval screen from the structured action and a dry run, not from the model's description of what it intends.
2. At execution, recompute the digest and refuse if it differs.
3. Check the precondition. If the data moved, ask again.
4. Consume the approval once.

```python
import hashlib, json

def digest(tool, args):
    canonical = json.dumps({"tool": tool, "args": args}, sort_keys=True,
                           separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()

def check_and_consume(approval, tool, args, approver, now):
    if approval.status != "approved" or now >= approval.expires_at:
        raise Refused("not approved or expired")
    if digest(tool, args) != approval.digest:
        raise Refused("action changed after approval")
    if not approver.can_grant(approval.approver_role):
        raise Refused("approver not entitled")
    if approval.two_person and approver.id == approval.requester_id:
        raise Refused("needs a second person")
    approval.consume()                      # atomic, fails if already used
```

The precondition check belongs in the write itself, as a conditional update, so nothing can change between checking and acting.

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
    [*] --> waiting
    waiting --> ok : approver accepts
    waiting --> no : approver declines
    waiting --> expired : deadline passes
    ok --> done : digest and precondition match
    ok --> refused : digest differs or already used
    ok --> expired : expires before execution
    ok --> stale : precondition differs
    stale --> waiting : new preview requested
    done --> [*]
    no --> [*]
    expired --> [*]
    refused --> [*]
```

A waiting run should hold no worker and no open connection. Persist it, notify the approver and resume on the decision, using the mechanics in [Long-running tasks: checkpoints, resume and durable state](../03-05-checkpoints-durable-state/README.md). Silence means no. A rejection returns to the model as an observation with the reason, so it can propose something else without asking the same thing again.

### Escalation

Escalation hands over the problem, not one action. Trigger it from signals code can see: a policy match, repeated failure of the same step, exhausted budget, missing permission or an explicit request from the user. Model-reported confidence is a weak signal by itself and should not be the only trigger.

Hand over a package a person can act on: the goal, what was done, what is pending, the evidence and the specific question. "I need help" makes someone reconstruct the whole run.

### Intervention while running

Offer pause, cancel, redirect and take over. Check for them between steps. A redirect is a new user message appended to the history. An edited argument is a new action, so it goes through validation and policy again. After a person takes over, the agent should re-read state rather than trust what it remembers.

### Gates must cover effects

A gate on `send_email` does nothing if the agent can also run a shell command that posts to the mail server. Gate the capability at the boundary where the effect happens, as discussed in [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md) and [Safety boundaries, approval gates and auditability](../06-09-safety-approvals-audit/README.md).

## Worked example

### Approval load

[SIMULATED] Assume 500 runs a day, 4 write actions per run and 20 seconds for a careful review.

```text
approve every write:   500 x 4        = 2,000 approvals
                       2,000 x 20 s   = 40,000 s, about 11.1 hours a day

approve risky 10%:     200 approvals  = 4,000 s, about 1.1 hours a day
```

Under the first policy people will not spend eleven hours reading carefully. They will click through, which gives the appearance of control without the substance. Spending review time only where it changes outcomes is what keeps it real.

## Trade-offs

| Pattern | You gain | You pay |
|---|---|---|
| Approve every action | Maximum visibility | Fatigue and slow runs |
| Risk-tiered approval | Attention where it matters | Classification to maintain |
| Approve the plan once | Few interruptions | Actions may drift from the plan |
| Session grant for a narrow action | Less repetition | A wider window for misuse |
| Review after the fact with undo | No waiting | Only works for reversible effects |

If you approve a plan, bind the approval to the resources and operations it lists, and ask again for anything outside them.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Executed action differs from the approved one | Approval keyed to a run or a text summary | Digest of both actions | Bind to canonical arguments |
| Approvals are accepted in seconds | Too many prompts or unreadable previews | Time to decision by tier | Cut low-risk prompts and improve previews |
| Runs wait for days | No owner, expiry or reminder | Age of pending approvals | Route to a role, expire and escalate |
| Gated effect happens without approval | Another tool reaches the same system | Effects in downstream audit logs | Enforce at the boundary |
| Same request repeats after rejection | Reason not returned to the model | Observation after rejection | Return the reason and block identical digests |

## Build it yourself

Add an approval queue to a small agent with a `delete_records` tool over a SQLite table.

1. Store approvals with digest, preview, precondition and expiry.
2. Inject a failure by inserting rows between approval and execution, and confirm the action is refused.
3. Change one argument after approval and confirm the same.
4. Deliver the same approval message twice and check that it executes once.

## Check your understanding

1. **Why bind approval to a digest of the arguments?** So that the action that runs is the one that was reviewed. Changes to the underlying data need the separate precondition check.
2. **Why not show the model's summary to the approver?** It can be wrong or shaped by injected content. The structured action is what will execute.
3. **What should an expired approval mean?** Denial. The action needs a fresh request.
4. **Which signals should trigger escalation?** Observable ones such as policy matches, repeated failures and exhausted budgets.
5. **How does approval fatigue reduce safety?** People approve without reading, so the gate stops filtering anything.
6. **Why can a tool-level gate be bypassed?** Another capability may produce the same effect without passing through that tool.

## Related topics

- [Long-running tasks: checkpoints, resume and durable state](../03-05-checkpoints-durable-state/README.md)
- [Agent stopping conditions, budgets and termination policies](../03-08-stopping-and-budgets/README.md)
- [Agent state machines, execution graphs and transition control](../05-05-agent-state-machines/README.md)
- [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md)
- [Safety boundaries, approval gates and auditability](../06-09-safety-approvals-audit/README.md)

## Further reading

- Parasuraman, Sheridan and Wickens, "A model for types and levels of human interaction with automation", IEEE Transactions on Systems, Man, and Cybernetics, 2000.
- Amershi et al., "Guidelines for Human-AI Interaction", CHI 2019.
