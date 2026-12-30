# Previews, compensating actions and partial failure across multi-step changes

> Study notes · Applied AI & Agent Engineering · Chapter 4: Actions and Side Effects. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent exchanges a customer's order. It reserves the replacement, charges the price difference and then fails to book the shipment. The customer has paid for something that is not coming, and the run ends with "something went wrong". No single call misbehaved. A change made of several writes across several systems has no transaction around it, so someone has to design what happens between them.

## Mental model

Treat a multi-step change as three separate things:

- A **plan**: the list of intended operations and the state they assume.
- An **execution record**: which operations are known to have applied, known not to have applied or unknown.
- A **recovery rule** for every operation, decided before the first one runs.

Nothing here makes the change atomic. Other people and systems can see the half-finished state, and some steps cannot be taken back. The goal is that every run ends completed, compensated or handed to a person with an accurate account.

## How it works

### Previews and what they are worth

A preview, or dry run, computes what a change would do without doing it: affected records, amounts, recipients and warnings. It is useful to the model, to a user and to an [approver](../04-07-approval-protocol/README.md).

A preview describes one moment. It guarantees nothing about execution, because data can change, permissions can be revoked and a dry run may not check every constraint the real write does. Three habits make it more trustworthy:

- Generate it with the same selection and validation code that apply uses.
- Ask the owning system for it. A preview composed by the model is a prediction.
- Return the versions it was computed from, so apply can detect change.

A dry run should have no effects. Check that claim, since a "preview" that reserves stock or sends a webhook is a write.

### Plan then apply

Split a dangerous operation into two tools. `plan` returns a stored plan with an id. `apply` accepts only that id, never a fresh set of arguments, so the model cannot drift between what was shown and what runs. Apply each plan at most once: a repeated `apply` returns the status of the first execution instead of starting the steps again.

```json
{
  "plan_id": "pl-207",
  "expires_at": "2026-03-02T11:00:00Z",
  "steps": [
    {"op": "reserve_item", "sku": "K-12", "qty": 1, "undo": "release_reservation"},
    {"op": "charge", "order": "o-88", "amount_minor": 1500, "undo": "refund"},
    {"op": "book_shipment", "order": "o-88", "undo": null}
  ],
  "preconditions": {"order_version": 7, "price_list": "2026-03"}
}
```

Preconditions guard against a stale preview. Put each one **inside the write** as a conditional update, such as "cancel if the version is still 7", or HTTP `If-Match` with an entity tag where the service supports it. A read followed by a write leaves a window between them. When a precondition fails, do not proceed on a best guess: compute a new plan and show it again.

A precondition protects only what it names, in the system that checks it. An order version says nothing about the price list or stock held elsewhere unless those are checked too. Steps you have already applied may also bump versions, so later preconditions must expect your own changes.

### Compensation

A saga, described by Garcia-Molina and Salem for long-lived database transactions, breaks a change into local commits, each paired with a **compensating action**. If a later step fails for good, the compensations run, usually in reverse order.

Compensation is not rollback. It is a new action that moves the business state somewhere acceptable:

- A refund does not erase a charge. Both appear on a statement, and fees may not return.
- A correction email does not unsend the first one.
- Releasing a reservation does not bring back the customer who saw "out of stock" meanwhile.

Compensations are writes, so they can fail, time out and end unknown. Give each its own [idempotency key](../04-03-idempotency-unknown-outcomes/README.md), record it like any other step and retry it within limits. A compensation that keeps failing needs a queue with an owner.

### Irreversible steps and the pivot

Sort the steps into three kinds.

| Kind | Meaning | Place in the order |
|---|---|---|
| Compensatable | Can be countered by another action | First |
| Pivot | The point of no return. Once it commits, the change goes forward | After every other step that can refuse |
| Retriable | Expected to succeed if repeated, with no business reason to refuse | After the pivot |

Do the checks and reservable work early and the irreversible work late. "Retriable" is a claim you design for, for example by validating the recipient before the pivot. It is not a guarantee, and a step past the pivot that still cannot complete goes to a person.

```mermaid
flowchart TB
    PL["Apply plan<br/>(check preconditions)"]
    A["Reserve item<br/>(compensatable)"]
    B["Charge difference<br/>(compensatable)"]
    C["Book shipment<br/>(pivot)"]
    D["Send confirmation<br/>(retriable)"]
    OK["Completed"]
    R1["Refund"]
    R2["Release reservation"]
    BK["Compensated"]
    U["Outcome unknown:<br/>reconcile first"]
    H["Person with the record"]
    PL --> A
    A -->|"refused"| NA["Stop, nothing to undo"]
    A --> B
    B --> C
    C --> D
    D --> OK
    B -->|"refused"| R2
    C -->|"refused"| R1
    R1 --> R2
    R2 --> BK
    A -->|"no answer"| U
    B -->|"no answer"| U
    C -->|"no answer"| U
    U -->|"resolved"| RS["Continue or compensate<br/>on the known outcome"]
    U -->|"cannot resolve"| H
    D -->|"retries exhausted"| H
    R1 -->|"keeps failing"| H
    R2 -->|"keeps failing"| H
```

### Never compensate a guess

An unknown step must be resolved before you decide anything. If you treat an unknown charge as failed and release the reservation, the charge stands with nothing behind it. If you treat it as applied and refund, you may pay out money you never took. Reconcile first, then go forward or compensate.

```python
def run_saga(steps, journal):
    done = []
    for step in steps:
        journal.intent(step)                    # durable before the call
        outcome = step.execute()                # applied, not_applied or unknown
        if outcome == "unknown":
            outcome = step.reconcile()
        journal.outcome(step, outcome)
        if outcome == "unknown":
            return journal.escalate(done, stuck=step)
        if outcome == "not_applied":
            if any(s.kind == "pivot" for s in done):
                return journal.escalate(done, stuck=step)
            return compensate(done, journal)
        done.append(step)
    return journal.completed(done)

def compensate(done, journal):
    for step in reversed(done):
        journal.intent(step, undo=True)
        if step.undo() != "applied":            # undo retries and reconciles inside
            return journal.escalate(done, stuck=step)
        journal.outcome(step, "compensated")
    return journal.compensated(done)
```

A resumed worker must rebuild `done` from the journal and reconcile any intent without an outcome, as in [checkpoints and resume](../05-04-checkpoints-durable-state/README.md). The runtime should own this loop. Asking the model to remember to clean up means cleanup depends on the run surviving and the model choosing it.

### Reporting partial failure

Return a structured account of every step. While any step is unknown, the status of the whole change is unknown too:

```json
{
  "status": "unknown_outcome",
  "retryable": false,
  "applied": [{"op": "reserve_item", "effect_id": "rs-4"},
              {"op": "charge", "effect_id": "ch-9"}],
  "not_applied": [],
  "unknown": [{"op": "book_shipment"}],
  "compensated": [],
  "next": "Shipment status is being checked. Do not repeat the exchange."
}
```

The user message should be built from this record. "The charge went through and we are checking the shipment" is true. "The exchange failed" invites a second attempt and a second charge.

While a change is in flight, mark the affected records as pending so that other actors do not build on them. This is an application-level lock, and it only works for actors that check it.

## Worked example

[SIMULATED] Assume 10,000 exchanges a day, three steps up to and including the pivot, each refusing independently with probability 1% and no unknown outcomes. A refusal at step 1 leaves nothing behind.

```text
needs compensation      = 0.99 - 0.99^3 = 1.97%, about 197 runs a day
compensating actions    = per run: 1 x P(refused at 2) + 2 x P(refused at 3)
                        = 0.0099 + 2 x 0.0098 = 0.0295, about 295 a day
left for a person       = 295 x 0.5% (assumed compensation failure) = 1 to 2 a day
```

Rare failures become a daily queue at volume. Where the ordering rules allow, moving the step that refuses most often to the front means its refusals leave nothing to compensate.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| One coarse tool that runs the saga | Recovery in code, one call for the model | Less flexibility for unusual cases |
| Model sequences the writes | Adapts to surprises | Ordering and cleanup depend on the model |
| Plan then apply | What runs is what was shown | Two calls, plan storage and expiry |
| Strict preconditions | No action on stale assumptions | Replanning under frequent change |
| Automatic compensation | Fast return to a clean state | Can compound a wrong diagnosis |
| Forward recovery | Keeps the user's goal | Needs a later step that can succeed |

Where one system owns all the data, use its transaction and skip the saga. Use a saga when the steps cross systems, and keep it in code for any sequence you can name in advance.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Money taken, nothing delivered | No recovery rule, or run died mid-change | Journal intents without outcomes | Durable journal and a sweeper for stale sagas |
| Refund for a charge that never happened | Compensated an unknown step | Outcome recorded before the undo | Reconcile first |
| Apply differs from preview | Separate code paths or changed data | Preconditions in the write | Shared logic and conditional writes |
| Every apply reports stale | Own earlier steps bumped the version | Which write changed it | Expect the new version, narrow the check |
| User repeats a half-done change | Report said "failed" | The message shown | Report per step and block while unresolved |
| Notification contradicts final state | Sent before the pivot | Step order | Send after the point of no return |

## Build it yourself

Implement the exchange against fake inventory, payment and shipping services.

1. Add `plan` and `apply` with a version check in each write.
2. Inject failures: refuse at each step in turn, drop a response after committing, change the order between plan and apply, fail a refund repeatedly and kill the worker after the charge.
3. Write a checker that reads all three services and flags any order in a half state.

Measure how many runs end completed, compensated or escalated, and confirm that every half state the checker finds appears in the journal.

## Check your understanding

1. **What does a preview guarantee?** Only what would have happened against the state it read.
2. **Why put the precondition inside the write?** A separate check leaves a window for the state to change.
3. **How does compensation differ from rollback?** It is a new visible action that can itself fail.
4. **Where does an irreversible step belong?** After every other step that can still refuse.
5. **Why not compensate an unknown step?** You may undo something that did not happen or leave something that did.
6. **What does a saga not provide?** Isolation. Others can read and act on intermediate state.

## Related topics

- [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md)
- [Approval as a protocol: exact requests, expiry, escalation and reviewer load](../04-07-approval-protocol/README.md)
- [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md)
- [Execution state machines with guarded transitions](../05-03-agent-state-machines/README.md)
- [Where mistakes hit production: incident investigation and staged remediation](../10-06-incident-remediation-agents/README.md)

## Further reading

- Garcia-Molina and Salem, "Sagas", ACM SIGMOD 1987.
- Richardson, "Microservices Patterns", Manning, chapter on managing transactions with sagas.
