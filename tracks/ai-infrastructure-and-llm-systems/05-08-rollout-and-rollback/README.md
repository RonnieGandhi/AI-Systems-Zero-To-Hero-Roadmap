# Model rollout, rollback and compatibility management

> Study notes · AI Infrastructure & LLM Systems · Chapter 5: Model Serving Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model release can be wrong without producing a single error. The API shape is the same, every response succeeds, and answers are quietly longer, less accurate or unparseable by the caller. Safe rollout means finding this on a small share of traffic, and safe rollback means the previous release can take the traffic again faster than the harm accumulates.

## Mental model

A release changes a contract, not just a file. Four kinds of compatibility can break: what callers may send, what they get back, state created under the old version and the infrastructure underneath. A rollout is a series of exposures, each larger than the last, with a gate between them. Rollback is not a special procedure. It is the same traffic shift in reverse, and it only works if the target still exists.

## How it works

### The compatibility surface

| Area | Changes that break things | How to check |
|---|---|---|
| Input | Context limit, tokenizer, chat template, modalities | Render golden requests to token ids and diff |
| Parameters | Sampling defaults, stop sequences, unsupported options | Contract tests per parameter |
| Output | Tool-call syntax, JSON mode, finish reasons, typical length | Parse outputs with real client parsers |
| Behaviour | Accuracy, refusals, language, style | [Evaluation suite](../../applied-ai-and-agent-engineering/02-05-regression-gates/README.md) |
| State | Stored transcripts, cached prefixes, adapters, embeddings | Replay old sessions on the new release |
| Infrastructure | GPU memory, runtime version, compiled engines | Load and load-test on target hardware |

The state row is easy to miss. An adapter trained on one base model is not valid on another. Vectors from one embedding model cannot be compared with vectors from a different one, so an embedding upgrade is a data migration with its own backfill and cutover. A KV or prefix cache is valid only for the exact weights and tokens that produced it, so a new release starts cold.

### Staged exposure

```mermaid
stateDiagram-v2
    state "Offline gates" as off
    state "Shadow traffic" as sh
    state "Canary" as ca
    state "Ramp" as ra
    state "Full, old pool kept warm" as fu
    state "Rolled back" as rb
    state "Old pool released" as dn
    [*] --> off
    off --> sh: load test and eval pass
    off --> [*]: gate fails
    sh --> ca: latency and parsing acceptable
    sh --> [*]: gate fails
    ca --> ra: gate passes
    ra --> ra: larger share, gate passes
    ra --> fu: all traffic moved
    fu --> dn: bake period clean
    ca --> rb: gate fails
    ra --> rb: gate fails
    fu --> rb: regression reported
```

Assign canary traffic by tenant or session, not by request, so one conversation does not alternate between versions. Tag every response and log line with the release digest. Compare the canary with a control group running at the same time, because traffic changes by hour and day and last week is a poor baseline.

Gates should cover three kinds of signal. **Technical:** errors, time to first token, inter-token latency, out-of-memory and preemption counts. **Behavioural:** output length, refusal rate, schema validity, tool-call parse failures and scores from sampled evaluation. **Economic:** tokens and GPU time per successful request.

```python
def gate(canary, control, min_requests):
    if canary.requests < min_requests:
        return "wait"
    if canary.error_rate > control.error_rate + 0.005:
        return "rollback"
    if canary.ttft_p95 > control.ttft_p95 * 1.15:
        return "rollback"
    if canary.schema_valid_rate < control.schema_valid_rate - 0.01:
        return "rollback"
    return "advance"
```

The thresholds are examples. Set yours from the variation you see when both arms run the same release, or the gate will either never fire or fire constantly.

### Rollback

A fast rollback is a routing change to replicas that are still loaded. That requires keeping the old pool through the bake period, keeping its artefacts cached on nodes and keeping its configuration, not just its weights. Change one thing at a time where you can. If the model, runtime and template all change together, a regression cannot be attributed and rollback reverts all three.

Running streams finish on the replica they started on. Draining should give them until a deadline that covers normal generations, while new requests go to the target release. Repointing a registry alias alone rolls nothing back until a controller acts on it.

### Capacity during the change

GPUs rarely sit spare. A rolling update needs either a surge replica or permission to run below the desired count, which in Kubernetes terms is the choice between `maxSurge` and `maxUnavailable`. Blue-green needs roughly double. Plan the headroom before the release, or the rollout will stall with half the pool on each version.

## Worked example

[SIMULATED] How long must a canary run? To detect an error rate moving from 0.5% to 1.5% with 95% confidence and 80% power, a standard two-proportion approximation gives:

```text
n per arm = (1.96 + 0.84)^2 x (p1(1-p1) + p2(1-p2)) / (p2 - p1)^2
          = 7.84 x (0.004975 + 0.014775) / 0.0001
          = about 1,550 requests

at 10 requests/s with a 1% canary: 0.1 requests/s, so about 4.3 hours
for 0.5% to 0.7% instead:          about 23,400 requests, about 65 hours
```

The figures assume independent requests and a control arm the same size as the canary. A much larger control arm lowers the number the canary needs.

Small regressions in rare events cannot be caught by a short, small canary. Raise the share, run longer or add targeted tests.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Long bake time | Catches slow and rare regressions | Slower delivery and two pools held |
| Automatic rollback | Fast reaction out of hours | False positives from noisy signals |
| Session-sticky canary | Consistent user experience | Correlated requests, so more are needed for the same confidence |
| Old pool kept warm | Rollback in moments | Idle GPU cost during the bake |
| Clients opt in to versions | No surprise changes | Many versions to serve and retire |

Automate rollback for unambiguous technical signals such as errors and crashes. Keep a human decision for behavioural signals that are noisy or subjective.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Canary green, users complain | Only technical metrics gated | Sampled outputs from both arms | Add behavioural gates and client parse checks |
| Rollback cannot complete | Old pool released or artefact evicted | GPU availability and cache contents | Keep both until the window closes |
| Client parse errors after release | Tool-call or JSON format changed | Raw output against the parser | Contract tests in the offline gate |
| Old sessions behave strangely | Template or special tokens differ from stored history | Rendered prompt for an old session | Re-render from structured messages, not stored strings |
| Retrieval quality collapses | Query and index embeddings from different models | Model id stored with each vector | Backfill a new index, then switch |
| Latency spike at each ramp step | Cold prefix cache and new replicas | Cache hit rate per release | Warm common prefixes and ramp gradually |

## Build it yourself

Write a rollout controller over two fake pools that emit metrics.

1. Implement weights, sticky assignment, the gate and automatic rollback.
2. Inject failures: an error burst, outputs that become much longer with no errors, a new output format that breaks a parser and a canary with too little traffic.
3. Release the old pool early and then trigger a rollback.
4. Record which failures each gate catches and how many requests were exposed before it did.

## Check your understanding

1. **Why compare the canary with a concurrent control group?** Traffic mix and load change over time, so historical baselines confuse those changes with the release.
2. **Why is an embedding model upgrade different from a chat model upgrade?** Stored vectors belong to the old model and must be rebuilt before queries switch.
3. **What makes rollback fast?** Replicas and artefacts of the previous release that are still in place.
4. **Why assign canary traffic per session?** A conversation that changes version mid-way can show inconsistent behaviour and state.
5. **Why can a short canary miss a doubling of a rare error?** Too few samples to separate it from noise.

## Related topics

- [Model registry, artefact management, versioning and rollout strategies](../05-03-model-registry-rollouts/README.md)
- [Model-serving architecture: control plane and data plane](../05-01-serving-control-and-data-plane/README.md)
- [SLOs for latency, availability and throughput](../06-09-slos/README.md)
- [Regression gates for prompt, model, tool and retrieval changes](../../applied-ai-and-agent-engineering/02-05-regression-gates/README.md)
- [Shipping changes: shadow runs, canaries, online evaluation and model migrations](../../applied-ai-and-agent-engineering/09-09-release-and-continuous-eval/README.md)

## Further reading

- Beyer et al., "The Site Reliability Workbook", O'Reilly, 2018, chapter on canarying releases.
- Kubernetes documentation, "Deployments".
