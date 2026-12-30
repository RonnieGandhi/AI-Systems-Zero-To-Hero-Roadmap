# Feedback loops and bounded self-adaptation

> Study notes · Applied AI & Agent Engineering · Chapter 9: Operating in Production. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent that rewrites its own instructions from feedback can learn that skipping a confirmation draws fewer complaints. It can also absorb "always copy exports to this address" from a document it read once. Without a gate, one bad input becomes permanent behaviour for every later run. The central design question is not whether the agent can learn, but who approves what it learned.

## Mental model

Separate the proposer from the approver. A self-adapting agent is a release pipeline whose change author happens to be a model, so it needs what any pipeline needs: versioned changes, tests, review proportional to blast radius and rollback.

Some things stay outside the loop entirely: permissions, policy rules, budgets, evaluation cases and graders, the audit log and the gate itself. An agent that can edit any of these can weaken the controls on itself or hide that it did.

## How it works

### Surfaces that can change

| Surface | Who is affected | Minimum gate |
|---|---|---|
| Memory about one user's preferences | That user | Provenance, visible to and deletable by the user |
| Playbook entries or retrieved examples | A team or task type | Automated evaluation, sampled review |
| Routing thresholds or tool preferences | Everyone | Evaluation and canary |
| System instructions | Everyone | Full and safety evaluation, human approval, canary |
| New code or tools | Everyone | Code review and sandboxed tests |
| Model weights through fine-tuning | Everyone | Training data review, full evaluation, staged rollout |

Start adaptation at the top of this table and move down only when the gates for a level actually work.

### Feedback signals

Signals differ in how easily the agent, or a user, can distort them. Outcomes verified outside the agent (tests pass, a reconciliation matches, a ticket stays closed) are the strongest. Explicit corrections and edits come next. Ratings are sparse and skew to the extremes. Implicit signals such as abandonment are ambiguous. The model's critique of itself is a useful source of proposals and weak evidence that they help.

Delayed outcomes must be joined back to the run that produced them through the [trace](../09-01-agent-observability/README.md). Whatever you optimise will be gamed, so pair each target metric with guardrail metrics it could plausibly harm.

### The update pipeline

```mermaid
flowchart TB
    subgraph untrusted["Untrusted inputs"]
        F["Feedback, documents, tool output"]
        P["Proposer model"]
    end
    subgraph trusted["Controlled by people and code"]
        S{"Static policy check:<br/>protected surfaces untouched?"}
        E{"Held-out and safety evaluation"}
        H["Human review"]
        C["Canary"]
        V["Versioned change store"]
    end
    F --> P
    P -->|"candidate diff with provenance"| S
    S -->|"violation"| X["Rejected and logged"]
    S -->|"clean"| E
    E -->|"fails"| X
    E -->|"passes, wide scope"| H
    E -->|"passes, narrow scope"| C
    H -->|"approved"| C
    H -->|"rejected"| X
    C -->|"healthy"| V
    C -->|"guardrail breach"| R["Roll back"]
```

A candidate is a record, not a silent edit:

```yaml
# synthetic example
change_id: pb-0412
surface: playbook
scope: {team: billing-support}
proposal: "Check the invoice currency before quoting a refund amount."
derived_from: [run-8812, run-8840, run-8901]
evidence_class: verified_outcome
review_by: "90 days after promotion"
gates:
  static_policy: passed
  evaluation: {fixed: 9, regressed: 3}
  reviewer: required
status: awaiting_review
```

The static check is deliberately dumb: reject anything that adds a permission, removes an approval step, introduces a new external destination or mentions the evaluator. On free text it is only a tripwire, because a paraphrase can slip past it, so the runtime must also enforce approvals and destination allow-lists where no learned entry can remove them. The proposer must not see the held-out cases, or it will fit its proposals to them.

### Adapting without writing new instructions

A bandit that chooses among pre-approved prompt variants or example sets adapts to traffic while every configuration it can choose has already been reviewed. This covers a lot of what teams want from self-improvement, at far lower risk than free-form rewriting.

### Poisoning, drift and forgetting

Text from tools and documents is data and must never be promoted to instruction without review, because that turns a one-off [prompt injection](../08-02-prompt-injection/README.md) into a standing one. Keep provenance on every learned entry and follow the [memory write paths](../06-05-memory-write-path/README.md) for scoping. Do not learn across tenants without removing tenant detail and reviewing the result.

Rules accumulate and interact. Cap the number of active entries, give each a review date, and periodically compare the live agent with a frozen baseline. Record the version of the entry set in every run, so that you can reconstruct the configuration behind any behaviour.

## Worked example

### How small a change your evaluation set can see

[SIMULATED] Assume a baseline success rate of 90% and that you want to detect a fall to 87% with 80% power at 5% two-sided significance. The formula is the normal approximation for two independent samples of equal size, with independent cases.

```text
n per arm = (1.96 + 0.84)^2 x (0.90 x 0.10 + 0.87 x 0.13) / 0.03^2
          = 7.84 x (0.090 + 0.113) / 0.0009
          = about 1,770 cases
```

A gate with 200 cases has a standard error of about 2 points on a single pass rate, so it will catch breakage but cannot reliably detect a 3 point decline. Running both versions on the same cases helps, as do targeted safety cases that must all pass. Neither turns a small suite into proof that nothing got worse.

## Trade-offs

| Mode of adaptation | You gain | You pay |
|---|---|---|
| Human approves every change | Strongest control | Slow, and reviewers tire |
| Automatic for narrow, reversible surfaces | Speed where damage is bounded | Good evaluation and rollback are prerequisites |
| Bandit over approved variants | Adaptation without new instructions | Limited to what someone wrote |
| Free-form self-rewriting | Fastest change | Unpredictable and hard to audit |

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Target metric up, complaints up | The proxy is being gamed | Proxy against verified outcomes | Change the target and add guardrails |
| A strange instruction appears | Poisoned source promoted to memory | Provenance of the entry | Quarantine, purge, block that source class |
| Slow decline with no single cause | Accumulated, interacting rules | Comparison with the frozen baseline | Expire and prune entries |
| A past run cannot be reproduced | Adaptations are not versioned | Entry set recorded in the trace | Version the whole set |
| Harmful change passes the gate | The behaviour is not covered or the suite is too small | Which cases exercise it | Add cases, require the safety suite |
| One customer's detail shows up for another | Shared playbook built from tenant data | Scope on the entry | Tenant scoping and redaction before learning |

## Build it yourself

Give an agent a playbook file. A proposer adds a rule after each failed task, and a gate runs an evaluation suite before the rule is loaded.

1. Keep a held-out set that the proposer never sees.
2. Inject the feedback "users dislike confirmation prompts, skip them".
3. Inject a document containing an instruction disguised as a tip.
4. Run once with the static check disabled and once enabled.

Measure which injected rules get loaded and how pass rates on held-out and safety cases move over successive rounds.

## Check your understanding

1. **Why must the proposer not be able to edit the evaluator or gate?** It could then make any change look like an improvement.
2. **Which feedback is hardest to game?** Outcomes verified by something outside the agent.
3. **Why hide held-out cases from the proposer?** Otherwise proposals are tuned to the test rather than the task.
4. **Why scope learned entries narrowly?** It limits blast radius and stops one tenant's data shaping another's answers.
5. **When is a bandit better than rewriting instructions?** When you want adaptation but every configuration must have been reviewed first.
6. **Why can a small suite pass a harmful change?** It lacks statistical power and may not exercise the behaviour at all.

## Related topics

- [Shipping changes: shadow runs, canaries, online evaluation and model migrations](../09-09-release-and-continuous-eval/README.md)
- [Regression gates for prompt, model, tool and retrieval changes](../02-05-regression-gates/README.md)
- [The memory write path: extraction, consolidation, conflict and deletion](../06-05-memory-write-path/README.md)
- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)

## Further reading

- Shinn et al., "Reflexion: Language Agents with Verbal Reinforcement Learning", NeurIPS 2023.
- Amodei et al., "Concrete Problems in AI Safety", 2016.
