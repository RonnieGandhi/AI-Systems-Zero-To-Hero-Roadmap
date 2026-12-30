# Deciding under non-determinism: repeats, confidence intervals and sample size

> Study notes · Applied AI & Agent Engineering · Chapter 2: Measurement Before Change. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A candidate prompt passes more cases than the current one, someone reruns the current one and it gains about as much on its own. Both runs are honest. A pass rate is an estimate with noise in it, and a release rule that ignores the noise ships luck in one week and blocks real improvements in the next.

## Mental model

Each case has an unknown probability of passing under a given configuration. A trial is one draw from it. There are two sources of spread: which cases you happened to put in the suite, and what happens when you run the same case again, through model sampling, the environment or the grader.

Say what the number is about before computing it. "Does the candidate do better on these cases" concerns only run noise on a fixed set, which is the question for a regression gate. "Will it do better for users" also concerns which cases were drawn, and it holds only if the cases resemble the traffic.

```mermaid
flowchart TB
    W["Write metric, margin,<br/>sample size and hard gates"] --> A["Run baseline and candidate<br/>on the same cases"]
    A --> H{"Any hard gate<br/>violated?"}
    H -->|"yes"| X["Reject"]
    H -->|"no"| I["Interval for the paired<br/>difference, resampling cases"]
    I --> L{"Lower bound above<br/>minus margin?"}
    L -->|"yes"| S["Acceptable"]
    L -->|"no"| U{"Upper bound below<br/>minus margin?"}
    U -->|"yes"| X
    U -->|"no"| N["Inconclusive: a planned<br/>extension or keep baseline"]
    S --> B["Read every broken case"]
```

## How it works

### Repeats or more cases

With `n` cases drawn independently from a population and `r` trials each, the variance of the observed pass rate is:

```text
variance = Var(p) / n  +  E[p(1 - p)] / (n x r)

Var(p)        spread of true pass probability between cases
E[p(1 - p)]   average noise within a case
```

Repeats shrink only the second term. More cases shrink both.

[SIMULATED] Assume 70% of cases pass with probability 0.98, 20% with 0.7 and 10% with 0.2. The mean is 0.846, `Var(p)` is 0.0586 and `E[p(1 - p)]` is 0.0717. Spend 600 trials four ways.

```text
cases x trials    standard error    95% half width
600 x 1           1.5 points        2.9 points
200 x 3           2.0 points        4.0 points
120 x 5           2.5 points        4.8 points
 60 x 10          3.3 points        6.5 points
```

To estimate an average, spend on cases. Repeats are for other questions: whether one particular case is reliable, how much noise the system has and whether a critical case ever fails. They are also the only option when good cases are scarce, and then more trials cannot remove the uncertainty that comes from having few cases.

### An interval for one pass rate

The familiar `p ± 1.96 x sqrt(p(1 - p) / n)` behaves badly near 0 and 1, where evaluation results often sit. The Wilson score interval is a better default.

```python
from math import sqrt

def wilson(passed: int, n: int, z: float = 1.96):
    p = passed / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return centre - half, centre + half
```

[SIMULATED] Assume independent cases with one trial each.

```text
82 of 100 passed    Wilson 73.3% to 88.3%     simple formula 74.5% to 89.5%
50 of 50 passed     Wilson 92.9% to 100%      simple formula 100% to 100%
```

A clean run is not proof of no failures. With zero failures in `n` independent cases, a one-sided 95% upper bound on the failure rate is about `3 / n`, so 50 clean cases still allow about 6%. The bound covers only inputs drawn the same way as the cases, and an attacker does not draw at random.

Both formulas assume independent observations. Ten trials of ten cases are not 100 observations. With repeats, treat the case as the unit.

### Paired comparison

Run both configurations on the same cases and look at the pairs that disagree. Let `b` be cases that passed before and fail now, and `c` the reverse. Cases where both agree say nothing about which is better. McNemar's test uses `(b - c)^2 / (b + c)`, and the exact binomial form is preferable when `b + c` is small.

[SIMULATED] Assume 300 cases, one trial each, 240 passing on the baseline, `b = 8` and `c = 22`.

```text
difference                    = (22 - 8) / 300           = +4.7 points
McNemar statistic             = 14^2 / 30 = 6.53         (5% line is 3.84)
exact two-sided p             about 0.016
paired standard error         = sqrt(30 - 14^2 / 300) / 300 = 1.8 points
paired 95% interval           about +1.1 to +8.2 points
interval ignoring the pairing about -1.4 to +10.8 points

smaller change: b = 4, c = 10
statistic = 36 / 14 = 2.57, exact p about 0.18           not distinguishable
```

Pairing removes the variation between easy and hard cases, which both arms share. It does not tell you which failures matter. The 8 broken cases still need reading.

With several trials per case, or graded scores, compute one difference per case and bootstrap over cases. Resampling cases treats them as a sample from a population. For a question about a fixed set only, the resulting interval errs on the wide side, because it also counts how the true effect differs between cases.

```python
import random
from statistics import fmean

def difference_interval(base: dict, cand: dict, draws=10_000, seed=0):
    diffs = [fmean(cand[c]) - fmean(base[c]) for c in base]
    rng = random.Random(seed)
    means = sorted(fmean(rng.choices(diffs, k=len(diffs))) for _ in range(draws))
    return means[int(0.025 * draws)], means[int(0.975 * draws)]
```

If cases come in families, such as several turns of one conversation or variants of one template, resample families. A bootstrap over very few cases is unreliable.

### Sample size

Decide the smallest change you care about, then size the suite for it.

[SIMULATED] Assume a two-sided 5% test with 80% power. Unpaired, with independent units, the size per arm is:

```text
n = (1.96 + 0.84)^2 x (p1(1 - p1) + p2(1 - p2)) / (p2 - p1)^2

0.80 to 0.82:  7.84 x (0.1600 + 0.1476) / 0.0004  ->  about 6,000 per arm
0.80 to 0.85:  7.84 x (0.1600 + 0.1275) / 0.0025  ->  about   900 per arm
```

For a paired test with one pass or fail result per case, the size depends on the net change `d` and the share of cases that disagree, `q = (b + c) / n`.

```text
n = (1.96 x sqrt(q) + 0.84 x sqrt(q - d^2))^2 / d^2

d = 0.05, q = 0.10   ->  about   310 cases
d = 0.05, q = 0.20   ->  about   620 cases
d = 0.02, q = 0.10   ->  about 2,000 cases
```

These formulas are normal approximations. The exact binomial test is stricter and needs somewhat more cases, roughly 340 and 660 for the first two paired rows.

Churn drives the cost: noisy cases raise `q` and hide real changes. At `q = 0.10`, a suite of 100 cases has that power only for a net change of about 9 points. Estimate `q` by running the baseline against itself and against an earlier real change.

### Multiple comparisons and repeated looks

[SIMULATED] Assume nothing changed and each of `k` slices or metrics is tested independently at 5%.

```text
P(at least one false alarm) = 1 - 0.95^k
k = 10  ->  40%        k = 20  ->  64%
```

For claims of improvement, name one primary metric in advance, and correct the rest with Bonferroni (`0.05 / k`) or Holm's step-down method. For harm the trade-off runs the other way, because a stricter threshold also misses more real regressions. Keep critical slices as hard gates that a person reads, not as significance tests.

Picking the best of many variants has the same trap.

[SIMULATED] Assume ten variants with the same true rate of 0.80, each scored on 100 cases with independent noise, so the standard error is 0.04. The expected maximum of ten such draws is about 1.54 standard errors above the truth, so the winner shows about 0.86. Shared cases correlate the noise and shrink the effect without removing it. Confirm a winner on [held-out cases](../02-02-evaluation-datasets/README.md).

Adding trials until the result turns significant also inflates false alarms. Fix the sample size beforehand, or use a sequential method designed for repeated looks.

### Flaky cases

A case is flaky when its verdict differs between trials of an unchanged configuration. Find the source before judging it. Regrade one stored transcript several times to expose [grader](../02-03-evaluation-methods/README.md) noise, and reset the environment fully to rule out leaked state. What remains is the system's own variability.

[SIMULATED] Assume independent trials with pass probability `p`.

```text
chance that r trials all agree = p^r + (1 - p)^r
  p = 0.9, r = 3   ->  73%        p = 0.9, r = 10  ->  35%

chance of seeing a failure in n runs = 1 - (1 - f)^n, failure rate f = 0.02
  n = 10  ->  18%     n = 50  ->  64%     n = 149  ->  95%

retry until pass, p = 0.7, up to 3 attempts = 1 - 0.3^3 = 97%
```

A few matching trials do not make a case stable, and a few clean runs do not show that a rare failure was fixed. Retrying until green reports a case that fails three times in ten as nearly always passing. Require a pass count out of a fixed number of trials, or move the case to a watched list with an owner and a date. A flaky critical case is a product problem until shown otherwise.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| More cases | Coverage and tighter estimates | Authoring and labelling |
| More trials per case | Per-case reliability | Little gain for the average |
| Paired design | Smaller samples | Both arms must run on identical cases |
| Larger margin | Fewer trials needed | Real regressions within it pass |
| Multiple comparison correction | Fewer false wins | More missed effects |
| Fixed sample size | Valid error rates | No early answer |

Spend on cases first, then add trials where a single case carries risk. If the required sample is unaffordable, say that the suite can only catch large changes, and rely on hard gates and case reading for the rest.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Improvement vanishes on rerun | Difference within noise | Interval and A/A run | Size the sample for the change |
| Interval suspiciously narrow | Trials counted as independent cases | What was resampled | Resample cases or families |
| Some slice always looks worse | Many slices tested | Number of comparisons | Pre-register slices, confirm on new data |
| Winner disappoints in production | Selected as best of many | Score on held-out cases | Confirm before claiming the gain |
| Noise jumps with no change | Shared state, grader or provider change | Environment reset, grader version, model id | Isolate, pin, regrade |
| Every change is inconclusive | Suite too small or too noisy | `q` and the detectable change | Add cases, reduce grader and environment noise |

## Build it yourself

Write a simulator in which you set each case's true pass probability, so that you know the right answer.

1. Estimate the pass rate many times with different splits of a fixed trial budget, and compare the spread with the variance formula.
2. Run A/A comparisons and count how often each decision rule blocks or ships.
3. Inject failures: make a group of cases fail together through shared state, add random grader errors, test twenty slices and peek after every ten cases.
4. Compare naive intervals with a bootstrap over cases.

Measure the false alarm rate and the missed regression rate for each rule.

## Check your understanding

1. **Why do more cases beat more repeats for an average?** Repeats reduce only the noise within a case, while more cases also reduce the spread between cases.
2. **What does a paired comparison use?** The difference on each case, so shared case difficulty cancels.
3. **Why is 50 out of 50 not a zero failure rate?** A rate of a few percent would often produce no failure in 50 draws.
4. **What makes a comparison need more cases?** A smaller change of interest and more cases that flip for reasons unrelated to it.
5. **Why is testing twenty slices risky?** Some will look different by chance.
6. **What should an inconclusive result lead to?** A planned extension with valid error control, or keeping the baseline, not a rerun until it passes.

## Related topics

- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)
- [Regression gates for prompt, model, tool and retrieval changes](../02-05-regression-gates/README.md)
- [Evaluation sets built from requirements, failures, exploration and production traffic](../02-02-evaluation-datasets/README.md)
- [Code, model and human graders, and calibrating a judge against people](../02-03-evaluation-methods/README.md)
- [Shipping changes: shadow runs, canaries, online evaluation and model migrations](../09-09-release-and-continuous-eval/README.md)

## Further reading

- Wilson, "Probable Inference, the Law of Succession, and Statistical Inference", Journal of the American Statistical Association, 1927.
- Brown, Cai and DasGupta, "Interval Estimation for a Binomial Proportion", Statistical Science, 2001.
- McNemar, "Note on the sampling error of the difference between correlated proportions or percentages", Psychometrika, 1947.
- Holm, "A Simple Sequentially Rejective Multiple Test Procedure", Scandinavian Journal of Statistics, 1979.
- Efron and Tibshirani, "An Introduction to the Bootstrap", 1993.
