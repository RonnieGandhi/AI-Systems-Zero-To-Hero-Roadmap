# Safety boundaries, approval gates and auditability

> Study notes · Applied AI & Agent Engineering · Chapter 6: Evaluation, Safety & Guardrails. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Weeks after the fact someone asks why an agent cancelled a customer's subscription, who allowed it and what that person saw. If the only evidence is a chat transcript and a summary the agent wrote about itself, nobody can answer. Safety needs limits that hold at the moment of action and records that hold afterwards.

## Mental model

Three layers, each answering a different question:

- **Boundaries** are things the system never does, whoever asks.
- **Gates** are points where a specific action waits for a decision.
- **Records** are evidence of what was requested, decided and done.

A gate without a boundary lets a tired reviewer approve anything. A record without either only documents the accident.

## How it works

### Tier actions by consequence

| Tier | Examples | Control |
|---|---|---|
| Read within the user's rights | Search, fetch own records | Automatic, logged |
| Reversible write | Draft, label, open a branch | Automatic, logged, undo available |
| Costly or external | Send a message, refund, deploy | Limits, then approval above a threshold |
| Irreversible or wide | Delete data, bulk send, change permissions | Approval, sometimes two people |
| Out of bounds | Disable audit, grant itself rights, cross tenants | No path exists |

Classify by reversibility, how many people are affected, money and visibility outside the organisation. Classify the operation with its arguments: deleting one draft and deleting a thousand records may be the same function.

### Boundaries in code

The last tier is enforced by absence: the agent has no credential, tool or network route for it. Check the indirect routes too, such as editing a pipeline that runs with more rights than the agent holds. Around the other tiers put brakes that do not depend on the model: caps per task and per day, a circuit breaker that pauses an agent after an unusual burst of destructive calls and a switch that stops new effects for one tool, tenant or agent. Test the switch. It is consulted by the [enforcement point](../06-06-tool-security-policy/README.md) on every call, not only when a run starts.

### Approval integrity

Interaction patterns for asking people are covered in [human approval and escalation](../03-06-human-in-the-loop/README.md). What matters for safety is that the approval cannot be forged, stretched or misread.

- **Shown by trusted code.** Render the exact operation, arguments, affected objects and where each value came from. A model-written justification can be displayed as inert text, clearly marked, but never in place of the facts.
- **Bound** to a digest of those facts, single use and expiring.
- **Decided by an authorised person** authenticated outside the conversation. Text in the chat saying "approved" is not an approval. High tiers need someone other than the requester.
- **Re-checked at execution**, since state may have changed.
- **Closed by default.** No response means no.

```mermaid
sequenceDiagram
    participant A as Agent runtime
    participant G as Gate
    participant R as Reviewer
    participant X as Executor
    participant L as Audit log
    A->>G: propose action
    G->>L: record request and digest
    G->>R: show canonical action and origins
    alt approved
        R-->>G: approve digest
        G->>L: record approver and decision
        G-->>A: approval id
        A->>X: execute with approval id
        X->>X: recheck policy, stop switch and current state
        X->>G: verify digest and unused approval
        G-->>X: ok, mark consumed
        X->>L: record intent before the effect
        X->>X: perform effect
        X->>L: record outcome and effect id
    else rejected or no response in time
        G->>L: record rejection or expiry
        G-->>A: denied with reason
    end
```

If the audit store is unavailable, block the tiers that need it. An intent record with no outcome is a signal to reconcile against the target system.

### What an audit record holds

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

A [trace](../07-01-agent-observability/README.md) serves debugging and may be sampled or truncated. An audit log is complete for effects, access controlled and retained by policy. Keep them linked by task id and do not treat one as the other.

### Tamper evidence

```python
def append(log, record):
    record["seq"] = log.next_seq()
    record["prev_hash"] = log.head_hash()
    record["hash"] = sha256(canonical_json(record))
    log.write(record)          # append-only storage, separate credential
```

Editing or removing a middle record breaks the chain unless every later hash is recomputed. Publish the head hash periodically to a system that the log writer cannot modify, because without that anchor an attacker with write access can recompute the chain or cut off its tail. The writer must be serialised or the chain partitioned, for example per tenant.

### Privacy

Logs that record everything become a second copy of your sensitive data. Store references and digests where they suffice, redact before writing and set retention. Where deletion duties meet append-only storage, one approach is to encrypt each subject's fields with a separate key and destroy that key on request. This works only if every copy of the key is destroyed, including backups, and no plaintext survives in traces, indexes or exports. Whether it satisfies a particular legal duty is a question for legal advice, which the design cannot settle. Compute the chain over the ciphertext so that it still verifies afterwards. A digest of a guessable value can be reversed by trying candidates, and one stored outside the encryption survives the destruction of the key.

### What each control does not stop

| Control | Stops | Does not stop |
|---|---|---|
| Missing capability | Anything that needs it | Harm using capabilities that remain, or an indirect route through another system |
| Rate and value caps, circuit breaker | Large or fast damage | Slow damage under the threshold, and what happens before it trips |
| Kill switch | New actions after someone notices | Actions already sent |
| Bound approval | Swapped or replayed actions | Approval of a harmful but accurate request |
| Two-person rule | A single careless or compromised approver | Collusion, or two people who do not look |
| Hash-chained log | Unnoticed edits that leave later hashes unchanged | A recomputed chain, or false entries from a compromised writer |
| Anchored head | Unnoticed rewriting or truncation before the anchor | Rewriting or loss of records after the last anchor |

## Worked example

[SIMULATED] Assume 2,000 agent tasks a day, 15 percent needing one approval and 60 seconds of careful review each.

```text
approvals per day = 2,000 x 0.15 = 300
review time       = 300 x 60 s   = 5 hours per day
at 5 percent      = 100 x 60 s   = about 1.7 hours per day
```

Gates have a staffing cost, and an overloaded queue produces two-second approvals. Reduce volume by making more actions reversible and narrower, not by hiding detail from the reviewer.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Gate before every write | Maximum review | Slow tasks and fatigue |
| Gate by risk tier | Attention where it matters | Classification can be wrong |
| Undo instead of approval | Speed | Only works for truly reversible actions |
| Full payload logging | Easy reconstruction | Privacy and breach exposure |
| Digests only | Little sensitive data | Harder investigations |
| Block when audit is down | No unrecorded effects | Availability tied to the log |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Approvals granted in seconds | Fatigue or unclear screen | Approval latency and reject rate | Fewer, clearer gates |
| Executed action differs | Approval not bound to arguments | Digests at each step | Bind and re-verify |
| Cannot tell who did what | Shared service identity | Principal on each record | Record user, agent and tool identity |
| Gaps in history | Best-effort logging | Effects in target without records | Write intent first, reconcile |
| Secrets in logs | Raw payloads stored | Sample recent records | Redact before write, rotate |
| Stop switch ineffective | Checked only at run start | Enforcement path | Check on every effect |

## Build it yourself

Add a gate and a hash-chained log to an agent with a fake billing system.

1. Implement tiers, a digest-bound approval and intent and outcome records.
2. Write a verifier for the chain and a query that reconstructs one task.
3. Inject failures: alter a record with and without recomputing the later hashes, truncate the tail, change arguments after approval, replay an approval, make the log unavailable and crash between intent and outcome.

Record which failures are detected, by what, how long detection takes and which need the external anchor or reconciliation with the billing system.

## Check your understanding

1. **Why can a transcript not serve as an audit record?** It is incomplete, editable and mixes claims with facts.
2. **Why should trusted code render the approval request?** A steered model could describe one action while requesting another.
3. **What does a hash chain not detect alone?** Truncation, or an edit followed by recomputing every later hash, by whoever controls the storage.
4. **Why write intent before acting?** A crash then leaves evidence that something may have happened.
5. **What should happen when an approval times out?** The action does not run and the task records why.
6. **Why can more gates reduce safety?** Reviewers stop reading when most requests are routine.

## Related topics

- [Human approval, escalation and intervention patterns](../03-06-human-in-the-loop/README.md)
- [Tool-level security, permissions and policy enforcement](../06-06-tool-security-policy/README.md)
- [Agent state machines, execution graphs and transition control](../05-05-agent-state-machines/README.md)
- [Agent and LLM observability: traces, spans and execution timelines](../07-01-agent-observability/README.md)
- [Audit logging and usage attribution across tenants](../../ai-infrastructure-and-llm-systems/07-08-audit-and-attribution/README.md)

## Further reading

- Schneier and Kelsey, "Secure Audit Logs to Support Computer Forensics", ACM Transactions on Information and System Security, 1999.
- NIST, Artificial Intelligence Risk Management Framework (AI RMF 1.0), 2023.
