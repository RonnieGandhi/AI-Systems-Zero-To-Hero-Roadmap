# Deadlines, retry budgets, circuit breakers and degraded modes

> Study notes · Applied AI & Agent Engineering · Chapter 9: Operating in Production. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A search backend slows down. The tool client retries, the step retries the tool and the run retries the step, so the struggling backend receives many times its normal load while users watch a spinner. The model, seeing errors, tries the same search in other words. Agents stack more retrying layers than most services, and each one needs a limit that the others respect.

## Mental model

A run spends three finite things: time, attempts and confidence in its dependencies. A deadline bounds time. A retry budget bounds attempts. A circuit breaker stops calls to a dependency that is not working. A degraded mode says what the agent still does when any of these runs out.

Every remote call ends in one of three states: succeeded, failed with no effect, or unknown. A timeout usually means unknown. Retrying is safe after a clean failure, and after an unknown outcome only if the operation is idempotent. [Idempotency and unknown outcomes](../04-03-idempotency-unknown-outcomes/README.md) owns that rule, and nothing on this page overrides it.

## How it works

### Classify before you retry

| Class | Examples | Action |
|---|---|---|
| Rate limited | HTTP 429 | Wait as instructed by `Retry-After`, then retry |
| Transient, not applied | Connection refused, overloaded before processing | Retry with backoff |
| Outcome unknown | Timeout after send, connection lost mid-response | Retry if idempotent, otherwise look up what happened |
| Invalid request | Schema violation, unknown field | Do not resend unchanged, return the error to the model |
| Context too long | Length limit error | Trim or compact, then retry |
| Invalid model output | Unparseable or fails validation | [Bounded repair](../01-04-typed-outputs/README.md) that includes the error |
| Denied | Policy block, permission error | Do not retry, report or escalate |

There are two retry layers. Transport retries live in the client and the model never sees them. Semantic retries return the error to the model, which may change arguments or choose another tool. Both need hard limits, and the second is easy to forget because it looks like reasoning.

### Deadlines

Give the run one deadline and pass the remaining time down. Each call's timeout is the smaller of its own limit and what the run has left. Hold some time back, so a run that runs short can still report.

```text
call timeout = min(operation limit, run deadline - now - wrap-up reserve)
```

Across processes, send the remaining duration or an absolute deadline. An absolute time depends on synchronised clocks, and a duration must be reduced at each hop. gRPC has deadlines built in, though in some languages you must pass them on explicitly. Over plain HTTP you define a header and every service has to honour it. A service that receives a request with too little time left should refuse it instead of starting work nobody will wait for.

A streaming model call needs separate limits for connection, first token, idle gap between chunks and total duration. A single total is either too short for a long answer or too slow to notice a stalled stream.

Waits for people are different. An approval that takes a day should park the run ([background runs](../05-08-background-and-event-driven-runs/README.md)), with its own expiry, and leave the execution deadline to measure active work.

### Backoff and retry budgets

Back off with jitter: sleep a random time between zero and `min(cap, base x 2^attempt)`. Without jitter, clients that failed together return together.

Do transport retries in one layer only. Then cap them in aggregate with a retry budget, which limits retries to a share of first attempts.

```python
class RetryBudget:
    def __init__(self, ratio=0.1, cap=10.0):
        self.ratio, self.cap, self.tokens = ratio, cap, cap

    def on_first_attempt(self):
        self.tokens = min(self.cap, self.tokens + self.ratio)

    def allow_retry(self):
        if self.tokens < 1:
            return False
        self.tokens -= 1
        return True
```

Keep one per dependency. A per-process budget bounds the ratio in each process, apart from the initial allowance, so many short-lived workers can exceed it together. Share the counter if that matters.

### Circuit breakers

A breaker counts recent results for one dependency. When the failure share passes a threshold, it opens and calls fail immediately. After a cooling period it lets a few probes through and closes if they succeed. The state machine and breakers for model providers are in [admission, rate limits and fallback](../09-05-rate-limiting-fallbacks/README.md).

For tools, three choices decide whether it helps:

- **Scope.** Break per dependency and operation, and per tenant or shard where failures are local. One failing export endpoint should not disable lookups.
- **What counts.** Server errors and timeouts, not your invalid requests or a denial. Include slow calls, or a dependency that answers very late never trips it.
- **Volume.** Require a minimum number of calls before opening.

A breaker protects capacity and time. It does not detect wrong answers returned quickly with a success status.

### One wrapper for the three limits

```python
async def resilient_call(op, *, key, deadline, breaker, budget, safe_to_retry, attempts=3):
    # deadline already has the wrap-up reserve taken off
    budget.on_first_attempt()
    maybe_applied = False
    for attempt in range(attempts):
        remaining = deadline - time.monotonic()
        if remaining < op.min_useful_seconds or not breaker.allow():
            break
        wait = random.uniform(0, min(8.0, 0.5 * 2**attempt))
        try:
            async with asyncio.timeout(min(op.timeout_seconds, remaining)):
                result = await op.invoke(idempotency_key=key)
            breaker.record(ok=True)
            return result
        except Rejected:                       # invalid or denied, this attempt did nothing
            breaker.record(ok=True)
            if maybe_applied:
                raise OutcomeUnknown(key)
            raise
        except Throttled as error:             # refused before processing
            wait = max(wait, error.retry_after)
        except Overloaded:                     # refused before processing
            breaker.record(ok=False)
        except (TimeoutError, ConnectionLost):
            breaker.record(ok=False)
            maybe_applied = True
            if not safe_to_retry:
                break
        too_late = time.monotonic() + wait >= deadline
        if attempt + 1 == attempts or too_late or not budget.allow_retry():
            break
        await asyncio.sleep(wait)
    if maybe_applied:
        raise OutcomeUnknown(key)
    raise Unavailable(op.name)
```

The snippet uses `asyncio.timeout`, which needs Python 3.11 or later, and assumes the client maps its errors onto these classes. The `maybe_applied` flag is the important line. Once one attempt may have landed, no later refusal, open breaker or spent budget turns the answer back into "did not happen". Recording intent first and resolving unknowns belong to the caller's effect ledger. Cancellation passes through this function and is handled as in [cancellation](../05-05-cancellation-and-steering/README.md), so a real breaker must also expire a probe that never reports.

```mermaid
flowchart TB
    Q["Call with run deadline"] --> D{"Time left and<br/>breaker allows?"}
    D -->|"yes"| C["Attempt with bounded timeout"]
    D -->|"no"| Z{"Could an earlier attempt<br/>have applied?"}
    C -->|"success"| OK["Result"]
    C -->|"refused, not applied"| T{"Retry budget, attempts<br/>and time left?"}
    C -->|"timeout or lost reply"| S{"Safe to retry?"}
    S -->|"yes"| T
    S -->|"no"| U["Unknown: reconcile or escalate"]
    T -->|"yes, after backoff"| D
    T -->|"no"| Z
    C -->|"invalid or denied"| Z2{"Could an earlier attempt<br/>have applied?"}
    Z -->|"yes"| U
    Z -->|"no"| M["Degraded mode"]
    Z2 -->|"yes"| U
    Z2 -->|"no"| E["Error to the model"]
```

### Degraded modes

Decide before the incident what each missing dependency means.

| Unavailable | Degraded behaviour | What the user is told |
|---|---|---|
| Optional enrichment or self-review | Skip it | Which check did not run |
| Retrieval index | Answer only what needs no sources, or decline | That sources could not be consulted |
| Write path | Read-only: diagnose and draft the change | No further changes will be made, and which earlier ones are unconfirmed |
| Primary model | Evaluated fallback, or queue | Delay or reduced capability |
| Policy or approval service | Deny writes | The action is blocked, not done |
| Everything needed | Hand over with state | What is done and what remains |

Make the mode visible to the runtime and to the model. Return a result that says the tool is unavailable and should not be retried in this run, or stop offering the tool. Changing the tool list can reduce prompt cache reuse, and a model told nothing may claim success anyway, so check the claim against results.

Deferred writes need care. Queue one only with its preconditions and an expiry, and verify them again before applying it. Serving cached data can be reasonable for display and dangerous as the basis for a write.

A degraded path that never runs will not work when needed. Exercise it on purpose.

## Worked example

### When retries help and when they hurt

[SIMULATED] Assume a run makes 12 tool calls and each fails transiently with probability 2 percent, independently.

```text
chance of at least one failure, no retries : 1 - 0.98^12           = 21.5%
per call still failing after 3 attempts    : 0.02^3                = 0.000008
chance of at least one, with retries       : 1 - (1 - 0.000008)^12 = 0.01%
```

Independence is what makes retries look this good. In an outage every attempt fails and load multiplies:

```text
3 layers, 3 attempts each : 3 x 3 x 3 = 27 attempts per original request
1 layer, 3 attempts       : 3
1 layer, 10% retry budget : about 1.1 in steady state
```

[SIMULATED] Time multiplies too. With a 10 second tool timeout, three attempts and backoff, one step can take more than 30 seconds of a 60 second run deadline.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Transport retries | Recovery the model never notices | Hidden flakiness, extra load |
| Returning errors to the model | It can take another route | Tokens, and a risk of looping |
| Short timeouts | Fast detection | More unknown outcomes |
| Long timeouts | Fewer false timeouts | Stuck runs holding permits |
| Sensitive breaker | Fast protection | Rejects calls that would have worked |
| Rich degraded modes | Users still get something | More paths to test |

Set timeouts from the observed latency of each operation and the caller's patience. Put the retry where the operation's safety is known, which is usually the tool client.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Retry storm during an outage | Layered retries with no budget | Attempts per original request | One retry layer, budget, breaker |
| Runs hang without errors | No idle timeout on a stream | Time since the last chunk | First-token and idle limits |
| Work continues after the caller gave up | Deadline not passed down | Downstream spans after expiry | Propagate remaining time |
| Same failing call repeated | Error gives the model no guidance | Identical calls in one run | Say whether to retry, cap repeats |
| Breaker flaps | Small samples or short cool down | Transitions over time | Minimum volume, longer cool down |
| Agent reports success while degraded | Missing result treated as fine | Claim against tool results | Explicit unavailable result and a check |
| Duplicate effects after a timeout | Retry without a stable key | Keys across attempts | Stable key the receiver honours, or reconcile first |

## Build it yourself

Write fake tools that can be slow, refuse work or commit and then drop the response.

1. Nest three retrying layers and count attempts during a total outage.
2. Replace them with one layer, a retry budget and a breaker.
3. Make one tool slow rather than failing and see whether anything trips.
4. Take the write path down and check that the final answer says nothing was changed.
5. Drop a response after commit on a tool with no idempotency support.

Measure attempts per request, time to a final answer, duplicates, unknown outcomes and false claims.

## Check your understanding

1. **Why pass the remaining time down?** So no layer keeps working after the caller has stopped waiting.
2. **Why is a retry budget needed if attempts are capped?** A per-call cap still multiplies load during an outage.
3. **Which timeouts does a streaming model call need?** Connection, first token, idle gap and total.
4. **Why should slow calls count against a breaker?** A very slow dependency ties up capacity without ever returning an error.
5. **A retry is refused after an earlier timeout. What is the outcome?** Still unknown.
6. **What makes a degraded mode safe?** It states what was not done and never treats a missing check as a pass.

## Related topics

- [Idempotency and unknown outcomes: retrying an action without repeating its effect](../04-03-idempotency-unknown-outcomes/README.md)
- [Cancellation, interruption and steering a run in progress](../05-05-cancellation-and-steering/README.md)
- [Admission control, rate limits and provider fallback](../09-05-rate-limiting-fallbacks/README.md)
- [A failure taxonomy for agent systems and the runbooks attached to it](../09-02-failure-taxonomy-runbooks/README.md)
- [The tool execution pipeline: validation, deadlines and result envelopes](../04-02-tool-execution-pipeline/README.md)

## Further reading

- Amazon Builders' Library, "Timeouts, retries, and backoff with jitter".
- Michael Nygard, "Release It!", Pragmatic Bookshelf.
- Beyer, Jones, Petoff and Murphy (eds.), "Site Reliability Engineering", O'Reilly, 2016.
