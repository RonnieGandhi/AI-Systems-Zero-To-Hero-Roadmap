# Speculative decoding and draft-model execution

> Study notes · AI Infrastructure & LLM Systems · Chapter 3: LLM Serving & Inference Optimisation. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A decode step reads every model weight to produce a single token per sequence, so a lightly loaded server spends its time moving bytes while its arithmetic units wait. Speculative decoding uses that spare compute to check several guessed tokens in one pass. The requirement that makes it usable is that output must follow the same distribution the target model would have produced alone.

## Mental model

Guess cheaply, verify in parallel. A **drafter** proposes `k` tokens. The **target** model scores all of them in one forward pass, which costs little more than one ordinary decode step while memory bandwidth is the limit. The engine keeps the longest accepted prefix, adds one token chosen by the target and discards the rest.

With an exact acceptance rule, a bad drafter cannot make the output wrong. It can only make it slower.

## How it works

### One round

```mermaid
flowchart TB
    A["Accepted tokens so far"] --> D["Drafter proposes k tokens"]
    D --> V["Target scores all k positions<br/>plus one, in a single pass"]
    V --> C{"Accept draft<br/>token i?"}
    C -->|"yes"| N{"More draft<br/>tokens?"}
    N -->|"yes"| C
    N -->|"no"| B["Sample one bonus token<br/>from the target"]
    C -->|"no"| X["Sample a correction from the<br/>adjusted target distribution"]
    X --> R["Roll back KV entries after<br/>the last accepted token"]
    B --> E["Emit accepted tokens<br/>plus one"]
    R --> E
    E --> A
```

Every round produces at least one token, so the worst case is ordinary decoding plus wasted draft and verification work.

### The acceptance rule

With greedy decoding, accept draft tokens while they equal the target's top choice. With sampling, matching is not enough. Let `p` be the target distribution and `q` the drafter's distribution at a position, and let `x` be the token drawn from `q`.

```text
accept x with probability   min(1, p(x) / q(x))
on rejection, sample from   max(p - q, 0), renormalised
```

This rejection scheme yields samples distributed exactly as `p`. It depends on `p` being the distribution you would have sampled from, after temperature, truncation, penalties and grammar masks, and on `q` being the distribution the draft token was really drawn from. Some methods, such as the typical acceptance option proposed with Medusa, relax the guarantee to accept more tokens, so check which rule your engine applies. A grammar state must also advance token by token through the accepted prefix and rewind on rejection.

### Where drafts come from

| Source | How it works | Cost |
|---|---|---|
| Small draft model | A second model with a compatible vocabulary generates the candidates | Extra weights and KV memory |
| Extra prediction heads | Medusa adds heads that predict several future positions from the target's hidden state | Training the heads for this target |
| Feature-level drafter | The EAGLE family trains a light drafter that takes the target's hidden features as input | Training, small extra memory |
| Prompt lookup | Copy the tokens that followed a matching n-gram earlier in the context | Almost none |

Prompt lookup is effective when output repeats input, as in code editing, rewriting and quoting from documents. It does little for open-ended prose.

### State and rollback

Both models must hold KV entries matching the accepted history. After a rejection, the sequence length is reset to the last accepted position, and with a [paged cache](../03-04-paged-attention/README.md) any trailing blocks are released. Entries for rejected positions must never be published to a [prefix cache](../03-06-prefix-caching/README.md) under the accepted history.

### Interaction with batching

Sequences in one batch accept different numbers of tokens, so positions advance unevenly and the scheduler must handle a variable number of new tokens per sequence. Verifying `k` positions also multiplies the logit and attention work of the step by roughly `k`. At small batch sizes that work hides under the weight read. At large batch sizes the GPU is already closer to its compute and bandwidth limits, the extra work displaces other requests and speculation can reduce total throughput. Some engines lower the draft length or switch speculation off as load rises.

## Worked example

[SIMULATED] Assume a plain target step takes 10 ms, a draft token takes 1 ms and verifying `k` tokens takes `10 + 0.25 x k` ms. Assume each draft token is accepted independently with probability `a`. Acceptance stops at the first rejection, so the expected tokens per round are:

```text
tokens per round = 1 + a + a^2 + ... + a^k = (1 - a^(k+1)) / (1 - a)

round time, k = 2:   2 x 1 + 10.5 = 12.5 ms
round time, k = 4:   4 x 1 + 11   = 15 ms
```

| Acceptance `a` | k = 2, time per token | k = 4, time per token |
|---|---|---|
| 0.3 | 9.0 ms | 10.5 ms |
| 0.5 | 7.1 ms | 7.7 ms |
| 0.7 | 5.7 ms | 5.4 ms |
| 0.9 | 4.6 ms | 3.7 ms |

The baseline is 10 ms per token. A longer draft only pays when acceptance is high, and at low acceptance it is worse than not speculating. Real acceptance is not independent across positions and varies by task, so measure it per workload.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Longer draft | More tokens per round when guesses are good | Wasted work when they are not |
| Separate draft model | Flexible, no change to the target | Memory that would have held KV cache |
| Trained heads | Better acceptance for one target | A training and versioning step per target model |
| Prompt lookup | Nearly free | Helps only on repetitive output |
| Speculating under load | Lower latency per sequence | Possibly lower total throughput |

Use it when latency per stream matters and the GPU has headroom. For a saturated batch offline job, bigger batches usually give more.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Slower than the baseline | Low acceptance or expensive drafts | Acceptance rate and draft time per round | Shorter drafts, a better drafter or off |
| Output style differs with speculation on | Greedy matching used for sampled decoding, or an acceptance ratio built from the wrong `p` or `q` | Token frequencies over many seeded runs | Correct acceptance rule, share the processing path |
| Garbage after a few hundred tokens | KV or grammar state not rolled back cleanly | Off-by-one in accepted length, compare with a non-speculative greedy run | Single rollback routine covering all state |
| Less concurrency than before | Draft model took KV memory | Block pool size before and after | Smaller drafter or lower running limit |
| Choppy streaming | Tokens arrive in bursts per round | Distribution of gaps between chunks | Report per-token timing honestly, smooth in the client if needed |

Do not expect bit-identical text even with greedy decoding, because verification uses a different tensor shape and floating point results can differ slightly.

## Build it yourself

1. Represent target and drafter as small probability tables over a short vocabulary.
2. Implement the acceptance rule, then sample many sequences with and without speculation and compare token frequencies with a statistical test.
3. Inject failures: draft at one temperature but compute the ratio as if at another, skip the renormalisation and leave one stale entry after rollback. Check which your test detects.
4. Plot tokens per round against `k` and compare with the formula.

## Check your understanding

1. **Why can a poor drafter not corrupt the output?** Rejected tokens are replaced by samples from a corrected target distribution, so the result still follows the target.
2. **Why is verifying several tokens cheap?** The weights are read once for all positions, and at small batch sizes reading them dominates the step.
3. **Why is matching the target's top choice wrong for sampled decoding?** It pulls output towards the most likely token instead of following the target's distribution. The acceptance ratio and the adjusted distribution avoid that.
4. **What state must be rolled back on rejection?** KV positions, sequence length and any constraint or penalty state for both models.
5. **Why can speculation hurt at high load?** Extra verification and drafting work competes with other sequences for a GPU that is no longer idle.
6. **When is prompt lookup a good drafter?** When the output copies long spans of the input.

## Related topics

- [Prefill and decode: compute, memory and latency characteristics](../03-02-prefill-and-decode/README.md)
- [Dynamic and continuous batching](../03-03-continuous-batching/README.md)
- [PagedAttention and block-based KV cache allocation](../03-04-paged-attention/README.md)
- [Throughput and latency: TTFT, inter-token latency and tokens/sec](../03-09-ttft-itl-throughput/README.md)
- [Serving runtimes: vLLM, SGLang, TensorRT-LLM and Triton](../05-02-serving-runtimes/README.md)

## Further reading

- Leviathan, Kalman and Matias, "Fast Inference from Transformers via Speculative Decoding", ICML 2023.
- Chen et al., "Accelerating Large Language Model Decoding with Speculative Sampling", 2023.
- Cai et al., "Medusa: Simple LLM Inference Acceleration Framework with Multiple Decoding Heads", ICML 2024.
- Li et al., "EAGLE: Speculative Sampling Requires Rethinking Feature Uncertainty", ICML 2024.
