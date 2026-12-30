# Background and event-driven runs: triggers, leases and wake-ups

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A triage agent runs whenever an issue is opened or updated. The webhook is delivered twice and two runs post the same comment. Then the agent's own comment counts as an update, which starts another run, and this continues over a weekend. An interactive run has a person who notices. A background run has only what the system enforces.

## Mental model

A trigger is a claim that something happened. It can be repeated, late, out of order or forged. A run is a durable object that is queued, owned by one worker, parked or finished. Nobody is watching, so every limit and every way to stop must be mechanical.

Four invariants:

1. One logical occurrence creates at most one run.
2. Only the current lease holder can advance a run.
3. A waiting run holds no worker, and it has both a wake condition and an expiry.
4. Every run ends, parks or escalates to a named owner. None simply goes quiet.

## How it works

### Triggers

Triggers come from schedules, from events such as webhooks and queue messages, and from other runs. Before creating anything, authenticate the source, for example by verifying a webhook signature, and decide which identity the run acts as ([delegated identity](../08-05-delegated-identity/README.md)). A valid signature shows that the message came from a holder of the signing key and was not altered. It does not show that the content is safe. The issue body is still untrusted text that may carry [injected instructions](../08-02-prompt-injection/README.md).

### Deduplication and one active run

Separate two questions that are often merged.

- **Is this the same delivery?** Use a trigger key: the source's event ID, or for a schedule the schedule ID plus the intended fire time, not the actual one.
- **Is there already a run working on this thing?** Use a subject key, such as the repository and issue number.

Store every event in an inbox keyed by trigger key, then let a dispatcher create runs, at most one active per subject.

```sql
CREATE TABLE inbox (
  trigger_key  text PRIMARY KEY,
  subject_key  text NOT NULL,
  payload_ref  text NOT NULL,
  consumed_by  text
);

CREATE UNIQUE INDEX one_active_run_per_subject
    ON runs (subject_key)
 WHERE status IN ('queued', 'running', 'waiting');

INSERT INTO inbox (trigger_key, subject_key, payload_ref)
VALUES (:trigger_key, :subject_key, :payload_ref)
ON CONFLICT (trigger_key) DO NOTHING;
```

Acknowledge the event only after the insert commits, so a crash causes redelivery rather than loss. Events that arrive while a run is active wait in the inbox, and the run reads them between steps. Finishing needs care: in the same transaction that marks the run finished, check for unconsumed events and create a successor if there are any. Otherwise an event that arrives in that gap is never handled. A concurrent insert can still slip past that check at weaker isolation levels, so the dispatcher should also sweep for unconsumed events that have no active run.

Deduplication lasts only as long as you keep the keys, so retain them longer than the source can redeliver. A source with no stable ID forces you to hash the payload, which also merges two genuine events that look alike.

Schedules need two explicit policies. **Overlap**: when the previous run is still active, skip, queue one, or cancel it. **Missed fires**: after an outage, run once to catch up or run every missed slot. Defaults vary between schedulers.

### Leases and fencing

A lease gives one worker the right to advance a run for a limited time. The worker renews it while it lives. Each acquisition increments an epoch.

```sql
UPDATE runs
   SET lease_owner = :worker,
       lease_epoch = lease_epoch + 1,
       lease_expires_at = now() + interval '1 minute'
 WHERE run_id = :run_id
   AND status IN ('queued', 'running')
   AND (lease_expires_at IS NULL OR lease_expires_at < now())
RETURNING lease_epoch;

UPDATE runs
   SET status = :status, last_step = :step
 WHERE run_id = :run_id AND lease_epoch = :epoch;
```

Use the database's clock for expiry, so that workers with skewed clocks cannot disagree. A heartbeat extends the expiry where the epoch still matches, and a worker whose update matches no row must stop.

The expiry lets another worker take over. The epoch is what stops the old one, which may only have paused and can wake believing it still owns the run. Fencing protects only stores that check the epoch. A stale worker can still send a request to an external API that knows nothing about your lease, so effects also need [idempotency keys](../04-03-idempotency-unknown-outcomes/README.md) that stay the same whichever worker sends them. A key stops a repeat where the service honours it. It does not stop a stale worker from sending a different action.

### Sleeping and waking

When a run has to wait, persist what it is waiting for, release the lease and let the process move on.

```json
{
  "run_id": "r-77",
  "status": "waiting",
  "wake_on": [
    {"type": "event", "key": "ci:build-5521:finished"},
    {"type": "timer", "at": "2026-12-30T09:00:00Z"}
  ],
  "expires_at": "2026-12-31T09:00:00Z",
  "on_expiry": "escalate:team-build"
}
```

A waker moves the run back to `queued` when a condition is met. Store signals durably and check them as part of parking, because the build can finish before the run has recorded that it is waiting. Serialise the signal insert with the park, or sweep parked runs for signals they missed. A parked run still counts as active for its subject, so wake it on new inbox events too, or they wait behind it. Duplicate wakes are harmless if the woken run takes the lease, checks which condition is actually true and re-reads current state. Let code do the polling and wake the model only when something changed, so that waiting does not cost tokens.

```mermaid
flowchart TB
    E["Events and webhooks<br/>(untrusted payload)"] --> I["Inbox<br/>(unique trigger key)"]
    S["Scheduler"] --> I
    I --> D{"Kill switch off and<br/>trigger budget left?"}
    D -->|"no"| H["Hold and alert owner"]
    D -->|"yes"| Q["Run queue<br/>(one active per subject)"]
    Q --> W["Worker with lease epoch"]
    W --> C{"Next?"}
    C -->|"must wait"| P["Parked run<br/>(wake condition, expiry)"]
    P -->|"signal or timer"| Q
    W -.->|"lease expired"| Q
    C -->|"finished or stopped"| N["Outbox to notifier"]
    W --> G{"Policy and switch<br/>before each write"}
    G -->|"allowed"| X["External systems"]
    G -->|"denied or switch unreadable"| H
```

### Notification

Without a watching user, notification is the interface. Send one when input is needed, when something was changed, when the run stopped short and when a budget or switch intervened. Do not send one per step, or all of them will be muted. State what happened, what changed, what is unfinished and what is being asked, with a link to the run.

A notification is an effect too. Write it to an outbox in the same transaction as the state change and give it a key. Outbox delivery is at least once, so a channel that deduplicates on the key can drop a resend, and otherwise someone may occasionally be paged twice. Escalate unacknowledged requests to a second owner. Model-written text built from untrusted input can contain misleading links, so render it as plain text and turn off automatic links and previews where the channel allows.

### Budgets without a watching user

Per-run limits from [stopping and budgets](../05-06-stopping-and-budgets/README.md) still apply, but they do not bound how many runs start. Add limits one level up:

- Runs and spend per automation per day, and per subject per hour.
- A rate limit on new runs from each trigger source.
- Self-trigger protection: record which run caused each change, ignore events caused by your own identity unless the design needs them, and cap chain depth.
- An automatic disable after repeated failures, with a notice to the owner.

Origin filtering has gaps. Another bot can echo your change under its own identity. That also breaks the recorded cause chain, so the depth cap misses it and only the rate and daily limits bound it.

### The kill switch

Provide switches per automation, per tenant and global, stored where the agent cannot write. They act at three depths: stop creating runs, cancel active ones ([cancellation](../05-05-cancellation-and-steering/README.md)) and deny writes at [the tool boundary](../08-06-tool-security-policy/README.md). Check before every write, and deny writes if the switch cannot be read.

A switch does not recall requests already sent, stop jobs running in other systems or kill sandbox processes on its own. Test it on a schedule, because an untested switch is an assumption.

## Worked example

### A self-triggering loop

[SIMULATED] Assume each run posts one comment that starts the next run, a run takes 3 minutes and uses 40,000 tokens, and nobody looks for 60 hours.

```text
runs            = 60 h x 60 / 3           = 1,200
tokens          = 1,200 x 40,000          = 48,000,000
with a cap of 50 runs per day, over 3 calendar days:
runs at most    = 3 x 50                  = 150
tokens at most  = 150 x 40,000            = 6,000,000
with a chain depth cap of 1 for self-caused events:
runs            = the first run plus one  = 2
```

Every one of the 1,200 runs could be within its per-run budget. The daily cap bounds the damage, and the depth cap removes the loop.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Events | Prompt reaction | Duplicates, ordering problems and bursts |
| Schedule with a query | Simple, self-healing after outages | Delay and repeated scans |
| One active run per subject | No two runs fighting | A slow run delays newer events |
| Cancel and restart on new event | Always works from fresh input | Starves under frequent updates |
| Short lease | Fast takeover | More heartbeats and false takeovers |
| Long lease | Tolerates pauses | A dead worker blocks the run longer |
| Ask before every write | Human control | Runs queue behind people |

A common design combines events for speed with a slow scheduled sweep that finds anything they missed. The sweep must use the same subject key, or it creates duplicates of its own.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Two runs for one event | Key built from delivery time or a random value | Trigger keys of both runs | Stable source ID or intended fire time |
| Event lost | Acknowledged before commit, or arrived as the run finished | Inbox rows against source deliveries | Commit then acknowledge, recheck on finish |
| Stale worker overwrites progress | Writes not conditional on epoch | Epoch on each write | Fence every write |
| Run sleeps forever | Signal sent before parking, or no expiry | Stored signals and wake conditions | Check signals when parking, always set expiry |
| Costs climb overnight | Self-trigger or burst | Cause chain and runs per subject | Depth, rate and daily caps |
| Switch flipped but writes continue | Flag read only at run start | Time of last check before the write | Check at each dispatch |

## Build it yourself

Build a dispatcher and two workers over a database, with a fake issue tracker whose comments emit events.

1. Deliver each event twice and out of order.
2. Suspend a worker past its lease, then wake it.
3. Deliver the awaited signal just before the run parks.
4. Remove the self-trigger filter with a daily cap in place.
5. Flip the kill switch during a write.

Measure runs per occurrence, rejected stale writes, unhandled events, runs stuck past expiry and writes after the switch.

## Check your understanding

1. **Why two keys, one for the trigger and one for the subject?** One removes redeliveries. The other stops different events from starting competing runs.
2. **Why is a lease expiry not enough?** A paused worker does not know it expired, so its writes must be rejected by epoch.
3. **What does fencing not protect?** External systems that do not check the epoch.
4. **Why store signals durably?** A signal can arrive before the run has parked.
5. **Why is a per-run budget insufficient here?** It does not limit the number of runs.
6. **What should happen if the kill switch cannot be read?** Writes are denied.

## Related topics

- [Checkpoints, replay and resume across process restarts](../05-04-checkpoints-durable-state/README.md)
- [Cancellation, interruption and steering a run in progress](../05-05-cancellation-and-steering/README.md)
- [Termination: budgets, loop detection and verified completion](../05-06-stopping-and-budgets/README.md)
- [Shared-state consistency: versions, leases, fencing and merge conflicts](../07-06-shared-state-consistency/README.md)
- [Where users write the program: natural-language automations as durable workflows](../10-07-natural-language-automations/README.md)

## Further reading

- Kleppmann, "Designing Data-Intensive Applications", O'Reilly, 2017.
