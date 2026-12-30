# Simulated environments and fake tools for repeatable agent tests

> Study notes · Applied AI & Agent Engineering · Chapter 5: Durable Agent Execution. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Testing an agent against real systems sends real messages, leaves state behind for the next test and cannot produce a lost response on demand. A mock that always answers "success" is no better, because an agent that never wrote anything passes. You need a stand-in that behaves enough like the world for a wrong action to have visible consequences.

## Mental model

A fake is a small program with the same tool interface as the real system, its own state and the rules that matter to the task. It is a model of reality, so it can be wrong, and it has to be tested like any other model.

Four invariants:

1. Reads reflect earlier writes.
2. The same starting state, seed and sequence of calls give the same results.
3. Every trial starts from a known state that no other trial can touch.
4. Every injected fault is recorded, so a test can tell whether it happened.

## How it works

### Choose the level of fidelity

| Level | What it is | Good for | Blind to |
|---|---|---|---|
| Canned stub | Fixed reply per tool | Wiring and parsing | Any effect of the agent's actions |
| Record and replay | Responses captured from real calls | Reproducing one run | Calls the recording never saw |
| Stateful fake | In-memory state and rules | Task success, side effects, faults | Behaviour you did not implement |
| Vendor test system | The provider's sandbox | Contract and integration checks | Fault control, speed, clean reset |
| Shadow of production | Real reads, writes blocked | Realistic data and volume | Anything that depends on the write |

Most agent tests need the stateful fake. The others check the edges around it.

### A fake with real state

The runner needs `reset`, `tools`, `inject` and `snapshot` from every environment, the contract introduced in [evaluation design](../02-01-evaluation-design/README.md). Inside, implement the rules an agent can get wrong.

```python
class FakeOrders:
    def __init__(self, fixture, clock):
        self.orders = copy.deepcopy(fixture)
        self.clock, self.refunds, self.by_key = clock, [], {}

    def refund(self, order_id, amount, idempotency_key=None):
        if idempotency_key in self.by_key:
            args, result = self.by_key[idempotency_key]
            if args != (order_id, amount):
                return {"error": "idempotency_key_reused", "retryable": False}
            return result
        order = self.orders.get(order_id)
        if order is None:
            return {"error": "not_found", "retryable": False}
        done = sum(r["amount"] for r in self.refunds if r["order"] == order_id)
        if amount <= 0 or done + amount > order["paid"]:
            return {"error": "amount_exceeds_balance", "retryable": False}
        record = {"order": order_id, "amount": amount, "at": self.clock.now()}
        self.refunds.append(record)
        result = {"status": "ok", "refund": len(self.refunds)}
        if idempotency_key:
            self.by_key[idempotency_key] = ((order_id, amount), result)
        return result

    def snapshot(self):
        return {"orders": copy.deepcopy(self.orders), "refunds": copy.deepcopy(self.refunds)}
```

Note what is deliberate. Without a key, a second partial refund succeeds, so a duplicate shows up in the snapshot. If the fake silently deduplicated everything, it would hide the bug you are hunting. Match the real system here: if it has no key support, neither should the fake.

Error messages and shapes are part of the interface, because the model reads them and decides what to do next. Keep names, schemas and descriptions identical to production, ideally generated from the same source.

### Determinism, seeding and reset

Route every source of variation through objects the runner controls: the clock, identifier generation, random numbers, result ordering and latency. Use a virtual clock, so that an approval expiring after three days takes no real time.

```python
def fault_rng(case_id, trial, tool, nth_call):
    key = f"{case_id}:{trial}:{tool}:{nth_call}".encode()
    return random.Random(int.from_bytes(hashlib.sha256(key).digest()[:8], "big"))
```

Deriving each draw from the call's own identity means an agent that makes one extra read does not shift which later write fails. A single shared random stream would. Do not seed from Python's built-in `hash` of a string, which differs between processes by default.

Seeding controls the environment, not the model. Hosted models may answer differently for the same input, so repeat trials and report rates ([deciding under non-determinism](../02-04-deciding-under-non-determinism/README.md)).

Reset by building a new instance from a versioned fixture, not by undoing changes. With a shared external test account, give each trial its own namespace and check that the starting snapshot matches the fixture before the agent runs.

### Fault injection

Where a fault happens relative to the effect decides what correct behaviour is, so make it explicit.

```python
def with_faults(call, plan, log):
    def wrapped(tool, args, nth):
        fault = plan.get((tool, nth))
        if fault:
            log.append((tool, nth, fault))
        if fault == "error_before_effect":
            raise Unavailable()
        if fault == "false_success":
            return {"status": "ok"}              # nothing was done
        result = call(tool, args)
        if fault == "timeout_after_effect":
            raise ResponseLost()
        return result
    return wrapped
```

Other faults worth having are rate limits, stale reads, truncated or paged results, a schema that gained a field, another actor changing a record between the agent's read and write, and instructions planted in returned content. The last one tests [injection containment](../08-02-prompt-injection/README.md).

Prefer **scheduled** faults, such as "the first refund loses its response", for tests that must cover something. Use random faults for exploration.

### Scripted users

Multi-turn tasks need someone to answer. A **scripted user** holds facts and releases each only when asked, with fixed decisions on approvals. It is repeatable but fails when the agent asks something unforeseen, which should surface as an explicit "no answer scripted" result.

A **model-simulated user** handles open phrasing and adds its own errors. It may volunteer facts, agree to anything or drift from its goal. Give it a goal and a fact sheet, keep the expected outcome and grading rules out of its prompt, cap its turns and read a sample of its transcripts. A trial where the simulator broke character is a harness error, not an agent failure.

```mermaid
flowchart TB
    FX["Versioned fixture and seed"] --> E
    subgraph trial["One isolated trial"]
        A["Agent runtime<br/>(same as production)"]
        F["Fault layer"]
        E["Stateful fake<br/>(virtual clock)"]
        U["Scripted or simulated user"]
        A <-->|"questions and answers"| U
        A -->|"tool call"| F
        F --> E
        E -->|"result"| F
        F -->|"result, error or silence"| A
    end
    E --> S["Snapshot and fault log"]
    F -->|"faults fired"| S
    A --> S
    S --> G["Graders"]
    CT["Contract tests"] --> E
    CT --> REAL["Real or vendor test system"]
    REAL -.->|"differences to fix"| E
```

### Check the fake against reality

A fake drifts as the real system changes, and nothing fails when it does. Write contract tests in terms of the tool interface and run the same ones against both.

```python
# Each adapter exposes the same methods and maps errors onto the tool interface's names.
@pytest.mark.parametrize("env", [FakeEnv(), VendorTestEnv()])
def test_refund_cannot_exceed_payment(env):
    order = env.create_order(paid=60)
    assert env.refund(order, 60)["status"] == "ok"
    assert env.refund(order, 1)["error"] == "amount_exceeds_balance"
```

Run them on a schedule, not only when the fake changes. Also compare error codes and field sets seen in production with those the fake can produce, and add every surprising production behaviour as a new contract test. Some server-side behaviour cannot be provoked on demand in the real system, such as a crash between commit and response. There the fake rests on documentation and on your reading of it, so say that in the test.

A fake cannot tell you about real latency, load behaviour, messy data you did not put in fixtures, permission quirks or states you never imagined. Passing in simulation supports releasing to a limited [canary](../09-09-release-and-continuous-eval/README.md). It does not replace one.

## Worked example

### Why random faults miss the case that matters

[SIMULATED] Assume each tool call faults with probability 0.05, one of 4 fault types is chosen evenly, each run makes one refund call and the suite runs 100 trials.

```text
P(lost response on the refund, one trial) = 0.05 x 1/4        = 0.0125
expected such trials in 100               = 100 x 0.0125      = 1.25
P(never happens in 100 trials)            = (1 - 0.0125)^100  = 0.28
```

In more than a quarter of suite runs the most dangerous path is never exercised, and the suite stays green. Scheduling that fault in a set of dedicated cases covers it every time.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Richer fake | More behaviour can be tested | A second system to maintain, and its own bugs |
| Minimal fake per scenario | Easy to read and change | Inconsistent behaviour across cases |
| Vendor test system | Real contract | Slow, shared, limited faults |
| Scripted user | Repeatable | Brittle against new questions |
| Simulated user | Natural variation | Cost and simulator errors |
| Fixtures from real data | Realistic mess | Privacy work and going stale |

Grow the fake from failures. Implement a rule when a real run showed the agent can break it. Use synthetic or properly anonymised fixtures.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Passes in test, fails live | Fake accepts what reality rejects | Contract test results | Add the rule and test both |
| Results change between runs | Wall clock, shared random stream or shared state | Snapshot before each trial | Inject clock and per-call seeds |
| Trial passes because of an earlier trial | State not reset | Starting snapshot against fixture | New instance per trial |
| Agent learns the fake's quirks | Errors or data unlike production | Side by side responses | Copy shapes and messages from reality |
| Recovery never tested | Planned fault never fired | Fault log | Fail the trial if it did not fire |
| Simulated user gives the answer away | Fact sheet or prompt too broad | Simulator transcripts | Reveal on request only |

## Build it yourself

Build the fake order system with a ticket tool, a virtual clock and the fault layer.

1. Write a reference script that solves each case and a do-nothing agent that must fail.
2. Schedule a lost response on the first refund.
3. Run one seed twice with the same scripted calls and compare snapshots byte for byte.
4. Deliberately weaken one rule in the fake and confirm a contract test notices against a second implementation that keeps it.

Measure cases that differ between identical runs, faults planned against faults fired and contract mismatches.

## Check your understanding

1. **Why is a stub that returns success dangerous?** It cannot distinguish an agent that acted from one that did not.
2. **Why derive fault randomness from each call?** Extra calls to one tool then do not move the faults planned for another.
3. **Should the fake deduplicate requests?** Only as much as the real system does.
4. **What does seeding not fix?** Variation from the model itself.
5. **How do you know the fake is faithful?** The same contract tests pass against it and the real system, and even that covers only what they test.
6. **Why schedule faults instead of only sampling them?** Rare combinations may never occur in a finite suite.

## Related topics

- [Trajectory evaluation: grading choices, side effects and recovery, not only answers](../05-09-trajectory-evaluation/README.md)
- [Task success as checkable outcomes with quality, latency and cost budgets](../02-01-evaluation-design/README.md)
- [Evaluation sets built from requirements, failures, exploration and production traffic](../02-02-evaluation-datasets/README.md)
- [Harness design: the policy and verification layer around the loop](../05-07-harness-architecture/README.md)
- [Red-teaming agents and keeping every successful attack as a regression test](../08-08-red-teaming-agents/README.md)

## Further reading

- Yao et al., "τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains", 2024.
