# Building representative evaluation datasets and test suites

> Study notes · Applied AI & Agent Engineering · Chapter 6: Evaluation, Safety & Guardrails. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A suite of fifty tidy requests written by the team reports a high pass rate, while production fails on pasted stack traces, two questions in one message and users who change their mind halfway. A score describes only the cases behind it. If they were written from imagination, so was the score.

## Mental model

A dataset serves two different jobs, and mixing them ruins both.

- A **representative sample** estimates how often the system succeeds on real traffic.
- A **targeted suite** probes specific behaviours and risks, including ones that are rare in traffic.

A targeted suite full of hard cases will look worse than reality, and that is fine. Report the two separately and never quote a blended number as "accuracy".

## How it works

### Where cases come from

| Source | Strength | Bias to watch |
|---|---|---|
| Production traces | Real phrasing and real mixtures | Only what users already try, privacy duties |
| Incidents and bug reports | Known to matter | Looks backwards |
| Domain experts | Correct edge cases and policy | Cleaner than real users |
| Model-generated variants | Cheap volume and coverage of dimensions | Reflects the generator's idea of a user |
| Adversarial testing | Failure paths nobody sampled | Unrepresentative by design |
| Public benchmarks | Comparable | May be in training data, rarely your task |

Early on there is no traffic. Write cases from experts, label them as such and replace them as real traces arrive.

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

Tags turn one score into a table by slice. A release that improves the average and breaks one intent is invisible without them. Include cases where the right behaviour is to ask, refuse or do nothing, or the suite will reward eagerness.

### From traffic to suite

```mermaid
flowchart LR
    PT["Production traces<br/>(sensitive)"]
    RD["Redact and check consent"]
    CL["Cluster by intent<br/>and failure signal"]
    SM["Sample by stratum"]
    LB["Label and adjudicate"]
    subgraph splits["Versioned splits"]
        DEV["Development"]
        HO["Holdout"]
        REG["Regression"]
    end
    EV["Evaluation runs"]
    PT --> RD
    RD --> CL
    CL --> SM
    SM --> LB
    LB --> DEV
    LB --> HO
    EV -->|"confirmed new failure"| REG
    DEV --> EV
    HO -->|"release decisions only"| EV
    REG --> EV
```

Sample by stratum rather than uniformly. Uniform sampling of traffic yields hundreds of easy lookups and perhaps none of the dangerous operation. Look for failure signals too: retries, rephrasing, abandoned sessions, escalations and user corrections.

### Labels

Write a guideline with examples before labelling. Have two people label a shared subset and examine disagreements, because they usually expose an unclear requirement rather than a careless labeller. A case on which experts cannot agree should not gate a release. Fix the policy or move it out. Agreement measures are covered in [evaluation methods](../06-03-evaluation-methods/README.md).

For agent tasks, label the required end state and the forbidden effects, not one golden sequence of calls. Then run the case against a correct reference solution to prove it can be passed. Where the case requires action, run it against a do-nothing agent to prove it can be failed. Where inaction is correct, use an agent that acts eagerly instead.

### Splits and leakage

The development split is for iterating. The holdout is consulted rarely, for release decisions. The regression split collects every confirmed bug.

Leakage is easy and silent: a development case copied into the prompt as an example, near-duplicates of one conversation in two splits or hundreds of prompt edits made while watching the holdout. Split by conversation, customer or template rather than by row. Once a holdout has steered many decisions, it has become a development set, so refresh it.

### Maintenance

Freeze each dataset version so that two runs can be compared. Cases rot when tools, policies or documents change: a correct answer becomes wrong. Give each case an owner and review those that start failing after an intended change. Production data carries retention and deletion duties, which apply to copies in test sets as well. See [data governance](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md).

## Worked example

[SIMULATED] Assume three slices with 100 cases each, with these traffic shares and results.

```text
slice           traffic share   success
simple lookup   0.70            0.95
multi-step      0.25            0.70
refund          0.05            0.50

plain mean of the set    = (0.95 + 0.70 + 0.50) / 3                = 0.72
traffic-weighted success = 0.70x0.95 + 0.25x0.70 + 0.05x0.50       = 0.87
```

Both numbers are correct answers to different questions. The weighted one estimates user experience. The slice table shows that refunds fail half the time, which neither average says.

[SIMULATED] For safety suites, zero failures is not proof of zero risk. With no failures in n independent cases, an approximate 95 percent upper bound on the failure rate is `3 / n`. The bound covers only inputs drawn the same way as the cases, and an attacker does not draw at random.

```text
0 violations in 100 cases  -> true rate could still be about 3%
0 violations in 1,000      -> about 0.3%
```

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Large synthetic set | Coverage of combinations | Unrealistic phrasing, unverified labels |
| Small expert set | Trustworthy labels | Thin coverage, wide intervals |
| Frequent refresh | Tracks real use | Breaks comparison with older runs |
| Stable frozen set | Clean comparisons | Goes stale and gets overfitted |
| Strict expected output | Cheap grading | Fails valid alternatives |
| State-based expectations | Tolerates variation | Requires a simulated environment |

A few dozen well-understood cases drawn from real failures are usually worth more than thousands of unreviewed generated ones. Grow the set where decisions are currently made blind.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| High scores, poor production quality | Unrepresentative cases | Intent mix against traffic | Sample real traffic by stratum |
| Sudden jump after prompt edit | Cases leaked into the prompt | Overlap between prompt examples and set | Separate example pool from test pool |
| Correct answers marked wrong | Stale or narrow labels | Failures after a policy change | Version labels with their source |
| Model and graders agree, experts do not | Synthetic cases judged by similar models | Human review of a sample | Verify generated cases by hand |
| Suite never fails | Only easy cases | Pass rate of a weak baseline | Add cases from incidents |
| Personal data found in fixtures | Redaction skipped | Scan of stored cases | Redact at ingestion, support deletion |

## Build it yourself

Take any small assistant and assemble sixty cases from three sources: your own writing, generated variants and realistic messy inputs from colleagues with their consent.

1. Tag every case and report results by tag and by source.
2. Inject dataset faults: copy five development cases into the prompt as examples, add near-duplicates across splits, leave one label stale after changing a rule and include one impossible case.
3. Run a do-nothing agent and a reference solution over the suite.

Measure how much leakage inflates the development score against the holdout, how the sources differ in pass rate and how many cases the two sanity runs expose as broken.

## Check your understanding

1. **Why keep representative and targeted sets apart?** One estimates frequency and the other probes risk, so a blend answers neither.
2. **Why include cases where no action is correct?** Otherwise a system that always acts scores well.
3. **How can a holdout stop being a holdout?** By influencing enough decisions that the system becomes fitted to it.
4. **Why test a case with a do-nothing agent?** A case that requires action but passes without any work checks nothing.
5. **What does zero failures in a small safety suite show?** Only that the rate, for inputs like those tested, is probably below roughly three divided by the number of cases.
6. **What limits generated cases?** They follow the generator's assumptions about how people behave.

## Related topics

- [Evaluation design: task success, quality, latency and cost](../06-01-evaluation-design/README.md)
- [Rule-based, model-based and human evaluation methods](../06-03-evaluation-methods/README.md)
- [Exploratory, adversarial and scenario-based testing](../06-04-adversarial-testing/README.md)
- [Regression testing across prompts, models and application versions](../06-07-regression-testing/README.md)
- [Release management, experimentation and continuous evaluation](../07-09-release-and-continuous-eval/README.md)

## Further reading

- Ribeiro et al., "Beyond Accuracy: Behavioral Testing of NLP Models with CheckList", ACL 2020.
