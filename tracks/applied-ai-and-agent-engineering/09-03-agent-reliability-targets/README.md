# Reliability targets: completion, consistency and recovery rate

> Study notes · Applied AI & Agent Engineering · Chapter 9: Operating in Production. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Every request returns a success status, latency is inside its objective and users are quietly redoing the agent's work. An agent that gets almost every step right can still fail a long task often, and may handle a request correctly on Monday and botch the identical one on Tuesday. Targets have to be set on whole tasks, on what they changed and on how often they behave the same way again.

## Mental model

Reliability is four questions, not one number.

| Question | Measure |
|---|---|
| Does it finish correctly? | Verified completion rate |
| Does it recover from a bad step? | Recovery rate |
| Does it behave the same way again? | Per-case consistency over repeated trials |
| When it fails, how does it fail? | Mix of outcome classes |

The last matters most. A clear request for help and a confident false report of success are both "not completed", and they cost very different amounts.

A **service level indicator** is the measured share of good events. An **objective** is the value it should meet over a window. The **error budget** is the shortfall the objective permits, and its purpose is to change decisions.

## How it works

### Define the event

Count tasks, not requests or model calls. State when a task starts, when it counts as ended and what happens to tasks still open. A task that waits two days for approval is one event, and a user who restarts it after a failure has made a second attempt that should not erase the first.

Each finished task gets an outcome class, using the scheme in [trajectory evaluation](../05-09-trajectory-evaluation/README.md). Production differs from evaluation in one way: many tasks have no automatic check. Keep `unverified` as its own class and never fold it into success.

Exclude only what the agent could not have served, such as malformed input. Count provider outages and budget stops, because users experienced them. Report excluded events beside the indicator, since exclusion rules are where failures hide.

### Choose indicators

| Indicator | Good event | Source | Trap |
|---|---|---|---|
| Verified completion | Goal check passed | Verifier or downstream state | Only covers checkable task types |
| Accepted result | Not reversed or redone within a set period | Downstream events and user actions | Arrives late, and silence is not approval |
| Silent failure | Sampled task judged correct | Human review of claimed successes | Small samples give wide intervals |
| Appropriate escalation | Escalated when it should, and only then | Review queue labels | Either direction can be gamed |
| Clean ending | No unreported or unknown effect | Effect ledger | Misses effects made outside the ledger |
| Progress | Reached a terminal state in time | Run store | Parked runs need their own age limit |

Forbidden effects are not an indicator with a budget. One is an incident. A target of the form "rarely" tells the team that some are acceptable.

Pair indicators that pull against each other. Completion alone rewards an agent that acts when it should ask. Escalation rate alone rewards one that never acts.

### Why long tasks miss targets

If steps failed independently, task success would be the product of step success.

```text
p_task           = p_step ^ n
p_step_effective = p_step + (1 - p_step) x detect x recover
```

`detect` is the chance a failed step is noticed and `recover` the chance the retry or replan then succeeds. Real steps are not independent: an early misreading poisons what follows, while a later check can rescue an early slip. Use the formula as intuition for why long chains are fragile. The levers are fewer model-decided steps, checks between steps and the ability to recover. A silent failure has a `detect` of zero, which is why observable errors are worth so much.

### Consistency

Consistency cannot be read from live traffic, because users rarely send the identical task twice against identical state. Measure it offline by running each case n times. With c successes:

```text
pass@k  = chance at least one of k tries succeeds  = 1 - C(n - c, k) / C(n, k)
pass^k  = chance all of k tries succeed            = C(c, k) / C(n, k)
```

`pass@k` suits settings where something can check attempts and keep a good one, such as generating code against tests. `pass^k` suits users who expect the same request to work every time. Average over cases and report the spread, since a suite can hold a steady overall rate while individual cases swing. Variance tends to fall when fewer decisions are left to the model: narrow tools, structured outputs and a [state machine](../05-03-agent-state-machines/README.md) that fixes ordering. Lowering temperature reduces variation without guaranteeing identical output.

### Recovery rate

```text
recovery rate = tasks with a failed or unknown step that still ended acceptably
                / tasks with a failed or unknown step
```

Offline, inject chosen faults in a [simulated environment](../05-10-simulated-environments/README.md) and report per fault type. Live, the same ratio comes from traces, but the mix of faults changes from week to week, so a fall may mean harder faults rather than a worse agent.

### Set the objective

Set objectives per task type and risk level. One figure across password resets and contract changes mostly tracks the traffic mix. Start from what users can tolerate and what the process cost before the agent, then check the current baseline. An objective far above the baseline produces a permanently spent budget that everyone ignores. State the window, the minimum volume and how uncertainty is handled, because a low-volume task type may move several points by chance ([deciding under non-determinism](../02-04-deciding-under-non-determinism/README.md)).

```yaml
task: refund_request
window: 28d
indicators:
  verified_completion: {objective: 0.95, of: tasks_where_proceeding_is_correct}
  clean_ending:        {objective: 0.999, of: tasks_with_writes}
  silent_failure:      {max_estimate: 0.02, from: weekly_sample}
zero_tolerance: [refund_above_payment, other_customer_data]
on_fast_burn: [page_owner, require_approval_for_writes]
on_budget_spent: [freeze_prompt_and_model_changes, fix_top_failure_class]
```

The field names are illustrative.

### Spend the budget

```mermaid
flowchart TB
    T["Finished task"] --> F{"Forbidden effect?<br/>(rules run on every task)"}
    F -->|"yes"| I["Incident and kill switch review"]
    F -->|"no"| C{"Automatic check<br/>available?"}
    C -->|"yes"| V["Outcome class"]
    C -->|"no"| U["Unverified"]
    U -->|"random sample"| S["Reviewers"]
    S --> V
    U -->|"not sampled"| M["Indicators per task type"]
    V --> M
    M --> B{"Burn rate high?"}
    B -->|"fast"| P["Page, reduce autonomy"]
    B -->|"slow"| K["Ticket, fix top failure class"]
    B -->|"no"| R["Releases continue"]
    L["Late reversals and complaints"] -.->|"revise earlier classes"| M
```

The **burn rate** is the observed bad share divided by the allowed bad share. A rate of one spends exactly the budget over the window. Alert on a high rate over a long window confirmed by a short one, as in [serving objectives](../../ai-infrastructure-and-llm-systems/06-09-slos/README.md). Agent systems add a response that services often lack: reduce autonomy. Require approval for writes, route a task type to people or roll back the [release](../09-09-release-and-continuous-eval/README.md) while the cause is found.

Outcomes can arrive days late, when a user reverses a change. Treat recent figures as provisional, and do not rely on late signals alone for alerts. Watch fast proxies too, such as repeated calls, steps per task, escalations and abandonment.

## Worked example

### Compounding

[SIMULATED] Assume step success of 0.97, 20 independent steps, 80 percent detection of failed steps and 75 percent recovery once detected.

```text
no recovery:    0.97 ^ 20 = 0.54
effective step: 0.97 + 0.03 x 0.8 x 0.75 = 0.988
with recovery:  0.988 ^ 20 = 0.79
```

### Consistency

[SIMULATED] One case succeeded 8 times out of 10.

```text
pass@1 = 0.80
pass@3 = 1 - C(2,3) / C(10,3) = 1 - 0 / 120   = 1.00
pass^3 = C(8,3) / C(10,3)     = 56 / 120      = 0.47
```

The same data reads as perfect or as worse than a coin toss. State which one your users experience.

### Budget and sampling

[SIMULATED] Assume 20,000 valid tasks in 28 days and an objective of 97 percent good. A release raises the bad share to 8 percent.

```text
budget             = 0.03 x 20,000        = 600 bad tasks
burn rate          = 0.08 / 0.03          = 2.7
bad tasks per day  = 20,000 / 28 x 0.08   = 57
full budget lasts  = 600 / 57             = 10.5 days
```

[SIMULATED] Reviewers find 4 wrong results in a random sample of 200 claimed successes. The estimate is 2 percent, with a 95 percent Wilson interval of about 0.8 to 5.0 percent. That sample cannot show that a ceiling of 2 percent is being met.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Stricter objective | Fewer bad outcomes | Slower releases and more escalation |
| Verified completion only | A trustworthy number | Unchecked task types are invisible |
| Human sampling | Finds silent failures | Reviewer time and delay |
| More retries to raise completion | Higher completion | Latency, cost, duplicate risk |
| Early escalation | Fewer wrong actions | Human load and lower autonomy |
| Best of several attempts | Higher pass@k | Cost, and it needs a reliable checker |

Begin with a few indicators on the highest-risk task type, watch them for a period and only then set objectives. Shorten the chain before adding retries, because a step moved into code stops adding model error to the product above.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Green dashboard, unhappy users | Indicator counts requests or claimed success | Definition of a good event | Verified state and sampled review |
| Completion rises after a change | Harder tasks excluded or relabelled | Excluded and escalated counts | Track the denominator |
| Success falls with task length | Compounding and context loss | Success against step count | Checks, decomposition, shorter chains |
| Same request, different results | Ambiguity or unpinned versions | Where trajectories first diverge | Clarify inputs, fix ordering in code |
| Alerts on tiny task types | Too few events | Volume per window | Longer window or pooled types |
| Budget spent, nothing changes | No agreed response | Written budget policy | Agree actions and an owner in advance |

## Build it yourself

Wrap the tools of a small agent in a seeded fault injector.

1. Run each of ten tasks twenty times without faults and record outcome classes.
2. Inject transient errors, invalid data, lost responses after a write and a tool that reports success while doing nothing.
3. Add bounded retries, reconciliation and a verifier, one at a time.
4. Define two indicators and a budget, then replay the runs as a timeline with a bad release in the middle.

Measure verified completion, each outcome class, duplicated effects, per-case `pass^3` and how long the burn alert takes to fire. Note which fault stays invisible until the verifier exists.

## Check your understanding

1. **Why measure tasks rather than requests?** Users need the whole goal met, and many successful requests can make up a failed task.
2. **Why is the product formula only an intuition?** Step failures are correlated and some are repaired later.
3. **When is pass@k the right measure?** When a trustworthy check can choose among attempts.
4. **Why keep forbidden effects outside the error budget?** A budget states how many are acceptable, and the answer is none.
5. **Why keep unverified separate from success?** Silent failures hide there.
6. **What can an agent do when the budget burns fast that a plain service often cannot?** Give up autonomy, for example by requiring approval for writes.

## Related topics

- [Trajectory evaluation: grading choices, side effects and recovery, not only answers](../05-09-trajectory-evaluation/README.md)
- [A failure taxonomy for agent systems and the runbooks attached to it](../09-02-failure-taxonomy-runbooks/README.md)
- [Shipping changes: shadow runs, canaries, online evaluation and model migrations](../09-09-release-and-continuous-eval/README.md)
- [Latency and unit economics measured per successful task](../09-08-latency-and-cost/README.md)
- [SLOs for latency, availability and throughput](../../ai-infrastructure-and-llm-systems/06-09-slos/README.md)

## Further reading

- Yao et al., "τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains", 2024.
- Beyer, Jones, Petoff and Murphy (eds.), "Site Reliability Engineering", O'Reilly, 2016.
