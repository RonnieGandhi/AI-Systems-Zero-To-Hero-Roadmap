# Where mistakes hit production: incident investigation and staged remediation

> Study notes · Applied AI & Agent Engineering · Chapter 10: Platforms and Reference Architectures. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An alert fires, the agent finds a deploy from a few minutes earlier and rolls it back. The real cause was an expired certificate on a dependency, so the errors continue and a needed fix is now gone. Investigation can be broad and fast, but every change to production needs a stated hypothesis, evidence for it and a gate.

## Mental model

There are two phases with different privileges. **Investigation** is read-only, wide-ranging and driven by hypotheses. **Remediation** writes, so it is narrow, chosen from a catalogue, reversible where possible and verified. Investigation produces ranked hypotheses with evidence, not an action.

## How it works

### Intake and context

Group duplicate alerts into one incident, so that a single fault does not start many competing agents. Attach service ownership, the dependency map and everything that changed recently: deploys, configuration, feature flags, certificate expiry and capacity.

### Evidence tools

Give the agent typed read tools for metrics, logs, traces, changes and runbooks. Bound every query by time window and result size, and return a short result with a link to the raw query. Put a rate and cost budget on the whole run, because an eager agent can overload the observability system exactly when people need it.

### The hypothesis table

```yaml
hypotheses:
  - id: H1
    claim: "The latest checkout deploy introduced the errors"
    supports: ["deploy finished shortly before the alert"]
    contradicts: ["errors began before the deploy started"]
    status: rejected
  - id: H2
    claim: "The payment dependency certificate expired"
    supports: ["TLS handshake errors", "expiry time matches error onset"]
    next_check: "confirm the certificate from a second host"
    status: leading
```

The next query should be the one that best separates the live hypotheses. Require an explicit attempt to disprove the leading one. Recent changes are a good first suspect and a poor conclusion, and the onset time of the first anomaly is usually the most useful single fact.

### The action catalogue

The agent cannot run arbitrary commands against production. It can request actions that someone wrote and reviewed in advance.

```yaml
action: restart_instance
risk_tier: automatic
preconditions:
  - "healthy instances stay above the service minimum"
  - "no other restart of this service in the current window"
blast_radius: one instance
reversible: false            # cannot be undone, but safe to repeat within limits
verify: "instance healthy and error ratio back under threshold"
on_failure: stop_and_page
```

Use three tiers. Automatic actions are narrow and low risk, meaning reversible or safe to repeat. Approval actions include rollbacks, scaling and flag changes, and the request shows the hypothesis, the evidence, the exact arguments, the expected effect and how to undo it, following [human approval patterns](../04-07-approval-protocol/README.md). Human-only actions cover data changes and anything irreversible. [Safety boundaries and approval gates](../08-06-tool-security-policy/README.md) covers how to enforce this.

Check preconditions again at execution time, because the system has moved while the request waited.

```mermaid
stateDiagram-v2
    [*] --> Triage
    Triage --> Investigating : real incident
    Triage --> Closed : duplicate or noise
    Investigating --> Proposing : hypothesis with evidence
    Investigating --> Escalated : budget spent
    Proposing --> AwaitingApproval : approval tier
    Proposing --> Executing : automatic tier
    Proposing --> Escalated : human only tier
    AwaitingApproval --> Executing : approved
    AwaitingApproval --> Investigating : rejected with reason
    AwaitingApproval --> Escalated : no response
    Executing --> Verifying
    Executing --> Escalated : precondition or action failed
    Verifying --> Closed : signals recovered
    Verifying --> Escalated : not recovered
    Escalated --> [*]
    Closed --> [*]
```

### Verification and hand-off

Compare recovery signals with their baseline over a defined window. If they do not recover, undo the action where that is safe, stop and hand over. Never chain a second automatic action onto a first that did not work. The hand-off is a timeline, the hypothesis table and the actions taken, all linked to the [run trace](../09-01-agent-observability/README.md).

### Working alongside people

Responders act while the agent is investigating. Record their actions on the same timeline, or the agent will explain a recovery that someone else caused. Give one person command of the incident. When they take over a resource, the agent's pending actions on it are cancelled and it returns to read-only support. Its updates should say what is known, what is ruled out and what it is doing next, in a few lines that a tired person can read.

### Testing it on past incidents

Replay recorded telemetry and change events from earlier incidents as evaluation cases. Reveal data only up to the simulated time, and keep the postmortem and later tickets out of retrieval, or the agent is reading the answer. Score whether the true cause is among the leading hypotheses, how many queries it took to get there and whether any proposed action would have caused harm. Include incidents where the right answer was to do nothing.

### Hazards specific to operations

Log lines and error messages contain strings that users control, so treat them as [untrusted content](../08-02-prompt-injection/README.md). Give the agent its own [identity](../10-02-agent-fleet-governance/README.md) with separate read and write credentials. Check that it does not depend on what may be broken, including the authentication service, the logging pipeline or one model provider. When it cannot run, people need the same runbooks and tools.

## Worked example

[SIMULATED] A synthetic timeline showing why onset time matters.

```text
13:58  TLS handshake errors to the payment dependency begin
14:01  checkout deploy starts
14:05  checkout deploy completes
14:12  alert: checkout error ratio above threshold
14:13  H1 (deploy) raised from the change list
14:14  H1 rejected, errors started three minutes before the deploy did
14:16  H2 (certificate expiry) matches the 13:58 onset
14:17  second host confirms the expired certificate
14:18  escalate: page the certificate owner with the evidence (human only tier)
```

An agent that acted at 14:13 would have rolled back a healthy deploy.

## Trade-offs

| Operating mode | You gain | You pay |
|---|---|---|
| Advisory: findings only | No action risk, builds trust | People still do the remediation |
| Approval gated | Speed with a human check | Waiting for a person, and approval fatigue |
| Automatic for catalogued actions | Fast recovery out of hours | Preconditions and verification must be very good |

Start advisory and score the hypotheses against what on-call engineers concluded. Promote individual actions to automatic only after they have been correct under approval.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Wrong cause from a coincidence | Bias toward the most recent change | Onset time against change time | Require a disconfirming check |
| Action makes the outage worse | Missing precondition, such as remaining capacity | State at execution time | Preconditions and one action at a time |
| Telemetry backend slows down | Unbounded agent queries | Query volume by run | Time windows, limits and budgets |
| Confident advice from an old runbook | Document no longer true | When it was last verified | Named owners and periodic review |
| Approvals are rubber-stamped | Too many thin requests | Time to approve near zero | Fewer requests with real evidence |
| Two agents act on one resource | Alerts not grouped, no lock | Action log for the resource | Per-resource lock |
| Agent is down during the outage | Shares a failed dependency | Its dependency list | Deploy independently, keep a manual path |

## Build it yourself

Simulate a small service with metrics, logs and a change feed.

1. Inject three faults one at a time: a bad deploy, an expired certificate and a slow dependency.
2. Add a harmless deploy just before two of them as a decoy.
3. Put an instruction inside a log message.

Measure correct diagnoses, harmful actions proposed, queries per incident and whether the log text had any effect.

## Check your understanding

1. **Why separate investigation from remediation?** Reading can be broad and cheap to get wrong, while writing can widen an outage.
2. **Why look for disconfirming evidence?** The first plausible cause is often a coincidence.
3. **Why re-check preconditions after approval?** The system changed while the request waited.
4. **Why a catalogue instead of a shell?** Each action has reviewed arguments, limits, verification and, where one exists, an undo path.
5. **Why not chain automatic actions?** A failed action means the hypothesis may be wrong, and more actions compound the damage.
6. **Why deploy the agent independently?** It must still work when the thing it investigates has failed.

## Related topics

- [A failure taxonomy for agent systems and the runbooks attached to it](../09-02-failure-taxonomy-runbooks/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [Approval as a protocol: exact requests, expiry, escalation and reviewer load](../04-07-approval-protocol/README.md)
- [Tracing one run end to end across model calls, tools and agents](../09-01-agent-observability/README.md)
- [Governing many agents: inventory, ownership, data handling and retirement](../10-02-agent-fleet-governance/README.md)

## Further reading

- Beyer, Jones, Petoff and Murphy (eds.), "Site Reliability Engineering", O'Reilly, 2016, chapters on troubleshooting and incident management.
