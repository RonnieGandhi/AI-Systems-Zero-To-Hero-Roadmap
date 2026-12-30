# SLOs for latency, availability and throughput

> Study notes · AI Infrastructure & LLM Systems · Chapter 6: AI Infrastructure Reliability & Observability. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An availability figure says little if a stream that stalls halfway counts as a success. A single latency target says little when one request carries a short question and the next a whole repository. An objective for an LLM service has to reflect what the caller experienced, be fair to requests of different sizes and tell the team when to act.

## Mental model

A **service level indicator** (SLI) is a ratio: good events divided by valid events. A **service level objective** (SLO) is the target for that ratio over a window. The **error budget** is what remains, one minus the target, and it is meant to be spent on releases, experiments and ordinary failures. A service level agreement is a contract with consequences and is usually looser than the internal objective.

The difficult decisions are all in two definitions: what counts as valid, and what counts as good.

## How it works

### Indicators for generation

| Objective | A good event | Note |
|---|---|---|
| Availability | Request ended with a correct terminal state | A cut stream with status 200 is bad |
| Responsiveness | First token within a limit for its input size | Measure from arrival, including queueing |
| Smoothness | No gap between tokens above a limit | Averages per response hide stalls |
| Stream speed | Output rate above a floor for long answers | Meaningless for very short ones |
| Batch throughput | Job finished before its deadline | Per job, not per request |
| Admission | Request within quota was accepted | Separates shedding from caller limits |

[Serving metrics](../06-04-serving-metrics/README.md) defines the clocks. Keep separate objectives per priority class, because batch and interactive traffic want different things.

### Valid and good

Exclude requests that the service could not have served: malformed input and callers over their own quota. Include platform load shedding and timeouts, since those are failures the caller sees. Cancellations need care. A client that leaves quickly tells you nothing, while one that leaves after waiting too long is a failure.

```python
def classify(r):
    """True is good, False is bad, None is not a valid event."""
    if r.outcome in {"invalid_request", "caller_over_limit"}:
        return None
    ttft_limit = 1.0 + r.prompt_tokens / 5000          # illustrative target
    first = r.first_token_s if r.first_token_s is not None else r.elapsed_s
    late, stalled = first > ttft_limit, r.max_gap_s > 1.0
    if r.outcome == "client_cancelled":
        return False if (late or stalled) else None
    if r.outcome != "completed":
        return False
    return not (late or stalled)
```

The size-dependent limit stops long prompts from consuming the budget simply for being long, while still catching a slow system. Count excluded events separately and watch them, because an exclusion rule is the easiest place for failures to hide.

Measure as close to the caller as you control, normally the gateway, and add synthetic probes so that a quiet service or a total routing failure still produces data.

### From budget to alerts

The **burn rate** is the bad ratio divided by the budget. A burn rate of one spends exactly the budget over the window. Alert on a high burn rate over a long window, confirmed by a short window so the alert clears soon after recovery.

```mermaid
flowchart TB
    R["Request ends"] --> V{"Valid event?"}
    V -->|"no"| X["Count as excluded"]
    V -->|"yes"| G{"Completed, on time<br/>and without stalls?"}
    G -->|"yes"| OK["Good"]
    G -->|"no"| BAD["Bad"]
    OK --> S["Good divided by valid"]
    BAD --> S
    S --> B{"Burn rate high on long<br/>and short windows?"}
    B -->|"fast burn"| PG["Page"]
    B -->|"slow burn"| TK["Ticket"]
    B -->|"no"| N["No action"]
    X -.->|"review for hidden failures"| V
```

### Using the budget

Agree in advance what happens when it runs low: pause risky [rollouts](../05-08-rollout-and-rollback/README.md), shed batch work earlier, add capacity or fix the largest source of bad events. A budget that changes no decision is only a report. A budget that is never touched usually means the target is looser than what users need, or that the indicator misses their pain.

### Throughput objectives

Total tokens per second describes the platform, not a caller. Promise throughput as two things instead: a per-stream speed floor, and an accepted rate of tokens per tenant within a stated [quota](../05-07-rate-limits-and-priorities/README.md). Both depend on request shape, so state the shape the promise assumes, such as a maximum prompt and output length.

## Worked example

[SIMULATED] Assume a 30-day window, a 99.5% objective and 2,000,000 valid requests.

```text
error budget = 0.5% of 2,000,000 = 10,000 bad requests

burn rate = share of budget x 720 h / alert window

page     2% of budget in 1 h     0.02 x 720 / 1  = 14.4    bad ratio above 7.2%
page     5% of budget in 6 h     0.05 x 720 / 6  = 6       bad ratio above 3.0%
ticket  10% of budget in 72 h    0.10 x 720 / 72 = 1       bad ratio above 0.5%

at a sustained burn rate of 14.4 the budget lasts 720 / 14.4 = 50 h
```

[SIMULATED] Objectives multiply across a chain. An agent task that needs 5 model calls, each good 99.5% of the time and failing independently, succeeds without a bad call `0.995^5 = 97.5%` of the time. A task-level objective needs retries or a looser promise.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Tight target | Better user experience | More headroom, slower change |
| Loose target | Room to ship and run lean | Users absorb failures |
| One combined "good" definition | Simple budget | Harder to see which property failed |
| Separate objective per property | Clear diagnosis | More alerts to tune |
| Size-dependent thresholds | Fair across request shapes | Harder to explain to callers |
| Long window | Stable signal | Slow to reflect improvements |

Start from the current measured distribution and what callers complain about, set a target you would act on, then tighten it. Objectives copied from another service or vendor rarely match your traffic.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Objective met but users unhappy | Indicator too narrow or exclusions too broad | Excluded count and sampled complaints | Redefine good around the experience |
| Misses only for some tenants | Aggregate hides a small group | Indicator split by tenant and size | Per-class or per-tenant reporting |
| Alerts flap | Single short window | Alert history against traffic | Long and short window pairs |
| Noisy ratios at night | Very few events | Valid event count | Minimum event threshold and probes |
| Latency budget drains after a release | Longer prompts or outputs | Token length distributions | Review targets with the change, not after it |
| Budget looks healthy during an outage | Requests never reach the measurement point | Traffic volume against expectation | Probes and alerts on missing traffic |

## Build it yourself

Generate a month of synthetic request records and compute these indicators.

1. Implement `classify`, the ratio and both burn-rate alerts.
2. Inject failures: a short total outage, a slow degradation, a shift to long prompts and a bug that records shed requests as invalid.
3. Note which alerts fire, how long they take and how much budget each incident used.
4. Check the last injected bug shows up in the excluded count.

## Check your understanding

1. **What is the difference between an SLI and an SLO?** The indicator is the measured ratio. The objective is its target over a window.
2. **Why make the first-token limit depend on prompt length?** Prefill time grows with length, so one fixed limit punishes long requests or forgives slow short ones.
3. **Should a client cancellation count against you?** Only when the client had already waited longer than the objective allows or saw a stall.
4. **Why use two windows for a burn-rate alert?** The long one shows the problem matters and the short one shows it is still happening.
5. **Why exclude a caller's quota rejections but not platform shedding?** The first is expected behaviour. The second is the service failing to do its job.
6. **Why is aggregate tokens per second a poor promise?** It says nothing about what any single caller receives.

## Related topics

- [Token-, request-, queue- and model-level metrics](../06-04-serving-metrics/README.md)
- [Throughput and latency: TTFT, inter-token latency and tokens/sec](../03-09-ttft-itl-throughput/README.md)
- [Rate limits, quotas, priority classes and admission policies](../05-07-rate-limits-and-priorities/README.md)
- [Model rollout, rollback and compatibility management](../05-08-rollout-and-rollback/README.md)
- [Replica health, failover and high-availability serving](../06-06-replica-health-failover/README.md)

## Further reading

- Beyer et al., "Site Reliability Engineering", O'Reilly, 2016, chapter on service level objectives.
- Beyer et al., "The Site Reliability Workbook", O'Reilly, 2018, chapter on alerting on SLOs.
