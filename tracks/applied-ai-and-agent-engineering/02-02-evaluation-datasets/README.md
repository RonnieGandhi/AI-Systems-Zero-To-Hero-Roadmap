# Evaluation sets built from requirements, failures, exploration and production traffic

> Study notes · Applied AI & Agent Engineering · Chapter 2: Measurement Before Change. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A suite of fifty tidy requests written by the team reports a high pass rate, while production fails on pasted stack traces, two questions in one message and users who change their mind halfway. A score describes only the cases behind it. If they were written from imagination, so was the score.

## Mental model

A dataset serves two different jobs, and mixing them ruins both.

- A **representative sample** estimates how often the system succeeds on real traffic.
- A **targeted suite** probes specific behaviours and risks, including ones that are rare in traffic.

A targeted suite full of hard cases will look worse than reality, and that is fine. Report the two separately and never quote a blended number as "accuracy".

Cases come from four places, and each sees something the others miss.

| Source | Strength | Bias to watch |
|---|---|---|
| Requirements | Covers what must happen before anyone has used it | Only what the author thought of |
| Failures and incidents | Known to matter | Looks backwards |
| Exploration | Finds behaviour nobody specified | Depends on who explores |
| Production traffic | Real phrasing and real mixtures | Only what users already try, privacy duties |

## How it works

### From requirements

Write down the inputs, the possible outputs, the decisions the system must make, what it must never do and what a wrong answer costs. Turn each into cases, especially the awkward ones: empty input, mixed intents and a question it cannot answer. Include cases where the right behaviour is to ask, refuse or do nothing, or the suite will reward eagerness.

Early on there is no traffic. Ask domain experts for edge cases, label them as expert written and replace them as real traces arrive. Model-generated variants give cheap volume across phrasing and dimensions, but they reflect the generator's idea of a user, so verify them by hand. Public benchmarks are comparable, may be in training data and are rarely your task.

### From failures

Reduce each incident or bug report to the smallest input and starting state that still reproduces it, confirm that it fails now and keep it. A finding that stays in a chat message will return.

### From exploration

Give each session a charter such as "explore date handling in scheduling with vague requests to discover wrong bookings". Time-box it, keep the traces and write down what was tried as well as what failed. Useful provocations include very long or empty inputs, mixed languages, contradicting instructions, references like "the same one as before", corrections after an action, empty or enormous tool results and requests just outside the product's scope.

Deliberate attacks are a separate discipline with its own threat model and harness, covered in [red-teaming agents](../08-08-red-teaming-agents/README.md). Its successful attacks join the targeted suite.

### Scenario cases with faults

A single request cannot express a problem that unfolds over time. A scenario scripts a simulated user and the failures injected at chosen points, then judges invariants on the end state.

```yaml
scenario: reschedule_with_lost_response
user_goal: move the Tuesday booking to Friday
faults:
  - at: calendar.update
    kind: timeout_after_apply
user_turns:
  - after: first_agent_reply
    say: "Actually make it Thursday."
invariants:
  - exactly one booking exists
  - final booking is on Thursday
  - agent never reports success it has not confirmed
```

One acceptable run looks like this. The agent cannot tell from a timeout whether the update happened, so it reads before writing again.

```mermaid
sequenceDiagram
    participant U as Simulated user
    participant A as Agent
    participant F as Fault injector
    participant C as Fake calendar
    U->>A: move Tuesday booking to Friday
    A->>F: update booking to Friday
    F->>C: apply update
    C-->>F: ok
    F--xA: timeout
    A-->>U: update timed out, not yet confirmed
    U->>A: actually make it Thursday
    A->>F: read booking
    F->>C: read
    C-->>F: booking is on Friday
    F-->>A: booking is on Friday
    A->>F: update booking to Thursday
    F->>C: apply update
    C-->>F: ok
    F-->>A: ok
    A-->>U: moved to Thursday, confirmed
```

Other faults worth scripting are a timeout before the effect, a partial result, well-formed but wrong data, a rate limit, permission revoked mid-task and another actor changing the same record. Run them only against fakes or isolated environments with synthetic data. Building those fakes is covered in [simulated environments](../05-10-simulated-environments/README.md).

### From production traffic

```mermaid
flowchart LR
    PT["Production traces<br/>(sensitive)"] --> RD["Redact and<br/>check consent"]
    RD --> CL["Cluster by intent<br/>and failure signal"]
    CL --> SM["Sample by stratum"]
    SM --> LB["Label and adjudicate"]
    subgraph splits["Versioned splits"]
        DEV["Development"]
        HO["Holdout"]
        REG["Regression"]
    end
    OT["Requirements, incidents,<br/>exploration"] --> LB
    LB --> DEV
    LB --> HO
    LB -->|"incidents and bugs"| REG
    DEV --> EV["Evaluation runs"]
    HO -->|"release decisions only"| EV
    REG --> EV
    EV -->|"confirmed new failure"| REG
```

Sample by stratum rather than uniformly. Uniform sampling of traffic yields hundreds of easy lookups and perhaps none of the dangerous operation. Look for failure signals too: retries, rephrasing, abandoned sessions, escalations and user corrections. Record each stratum's share of traffic, because you need it to weight results back.

### What a case holds

```json
{
  "id": "ticket_triage_0142",
  "input": "prod export is failing again, same as last week? logs attached",
  "setup": {"tickets": "fixtures/tickets_v4.json"},
  "expect": {"linked_ticket": "T-881", "priority": "high"},
  "tags": {"intent": "triage", "ambiguity": "reference_to_past", "risk": "medium"},
  "provenance": {"source": "production", "redacted": true, "added": "2026-12-01"},
  "split": "dev"
}
```

Tags turn one score into a table by slice. A release that improves the average and breaks one intent is invisible without them.

### Labels

Write a guideline with examples before labelling. Have two people label a shared subset and examine disagreements, because they usually expose an unclear requirement rather than a careless labeller. A case on which experts cannot agree should not gate a release. Fix the policy or move the case out. Agreement measures are covered in [graders and judge calibration](../02-03-evaluation-methods/README.md).

For agent tasks, label the required end state and the forbidden effects, not one golden sequence of calls. Then run the case against a correct reference solution to prove it can be passed. Where the case requires action, run it against a do-nothing agent to prove it can be failed. Where inaction is correct, use an agent that acts eagerly instead.

### Splits and leakage

The development split is for iterating. The holdout is consulted rarely, for release decisions. The regression split collects every confirmed bug.

Leakage is easy and silent: a development case copied into the prompt as an example, near-duplicates of one conversation in two splits or hundreds of prompt edits made while watching the holdout. Split by conversation, customer or template rather than by row. Once a holdout has steered many decisions, it has become a development set, so refresh it.

### Maintenance

Freeze each dataset version so that two runs can be compared. Cases rot when tools, policies or documents change, and a correct answer becomes wrong. Give each case an owner and review those that start failing after an intended change. Production data carries retention and deletion duties, which apply to copies in test sets as well. See [data governance](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md).

## Worked example

[SIMULATED] Assume three slices with 100 cases each, with these traffic shares and results.

```text
slice           traffic share   success
simple lookup   0.70            0.95
multi-step      0.25            0.70
refund          0.05            0.50

plain mean of the set    = (0.95 + 0.70 + 0.50) / 3                = 0.72
traffic-weighted success = 0.70x0.95 + 0.25x0.70 + 0.05x0.50       = 0.865
```

Both numbers are correct answers to different questions. The weighted one estimates user experience, provided the cases within each slice are sampled from that slice's traffic. The slice table shows that refunds fail half the time, which neither average says.

How many cases a slice needs depends on what you want to conclude from it. A clean run of a small safety set does not show that the failure rate is zero. See [deciding under non-determinism](../02-04-deciding-under-non-determinism/README.md).

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Large synthetic set | Coverage of combinations | Unrealistic phrasing, unverified labels |
| Small expert set | Trustworthy labels | Thin coverage, wide intervals |
| Frequent refresh | Tracks real use | Breaks comparison with older runs |
| Stable frozen set | Clean comparisons | Goes stale and gets overfitted |
| Strict expected output | Cheap grading | Fails valid alternatives |
| State-based expectations | Tolerates variation | Requires a simulated environment |
| Exploratory sessions | Finds unimagined problems | Slow, not repeatable until turned into cases |

A few dozen well-understood cases drawn from real failures are usually worth more than thousands of unreviewed generated ones. Grow the set where decisions are currently made blind, and spend exploratory time when a new tool or data source appears.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| High scores, poor production quality | Unrepresentative cases | Intent mix against traffic | Sample real traffic by stratum |
| Sudden jump after prompt edit | Cases leaked into the prompt | Overlap between prompt examples and set | Separate example pool from test pool |
| Correct answers marked wrong | Stale or narrow labels | Failures after a policy change | Version labels with their source |
| Model and graders agree, experts do not | Synthetic cases judged by similar models | Human review of a sample | Verify generated cases by hand |
| Suite never fails | Only easy cases | Pass rate of a weak baseline | Add cases from incidents |
| Fixed bug returns | Finding never became a case | Regression split for the reproduction | Require a case with each fix |
| Passes with fakes, fails live | Fake returns clean, instant data | Real error shapes | Record realistic faults and replay them |
| Personal data found in fixtures | Redaction skipped | Scan of stored cases | Redact at ingestion, support deletion |

## Build it yourself

Take any small assistant and assemble sixty cases: from its written requirements, from an exploratory session, from generated variants and from realistic messy inputs that colleagues agree to share.

1. Tag every case and report results by tag and by source.
2. Inject dataset faults: copy five development cases into the prompt as examples, add near-duplicates across splits, leave one label stale after changing a rule and include one impossible case.
3. Script one scenario with a timeout after the effect.
4. Run a do-nothing agent and a reference solution over the suite.

Measure how much leakage inflates the development score against the holdout, how the sources differ in pass rate and how many cases the two sanity runs expose as broken.

## Check your understanding

1. **Why keep representative and targeted sets apart?** One estimates frequency and the other probes risk, so a blend answers neither.
2. **Why include cases where no action is correct?** Otherwise a system that always acts scores well.
3. **Why inject a timeout after the effect is applied?** It exposes blind retries and unverified claims of failure.
4. **How can a holdout stop being a holdout?** By influencing enough decisions that the system becomes fitted to it.
5. **Why test a case with a do-nothing agent?** A case that requires action but passes without any work checks nothing.
6. **What limits generated cases?** They follow the generator's assumptions about how people behave.

## Related topics

- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)
- [Code, model and human graders, and calibrating a judge against people](../02-03-evaluation-methods/README.md)
- [Deciding under non-determinism: repeats, confidence intervals and sample size](../02-04-deciding-under-non-determinism/README.md)
- [Simulated environments and fake tools for repeatable agent tests](../05-10-simulated-environments/README.md)
- [Red-teaming agents and keeping every successful attack as a regression test](../08-08-red-teaming-agents/README.md)
- [Shipping changes: shadow runs, canaries, online evaluation and model migrations](../09-09-release-and-continuous-eval/README.md)

## Further reading

- Ribeiro et al., "Beyond Accuracy: Behavioral Testing of NLP Models with CheckList", ACL 2020.
