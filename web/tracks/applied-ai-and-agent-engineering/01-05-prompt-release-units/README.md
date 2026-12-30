# Prompts, parameters and schemas as one versioned release unit

> Study notes · Applied AI & Agent Engineering · Chapter 1: The Model Contract. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Someone edits one sentence of a system prompt on a Friday to fix a tone complaint. On Monday refund answers have changed, and nobody can say which wording, model or tool description was live when a given customer was told something wrong. A prompt change is a behaviour change to production software whose effects are statistical, so it needs identity, evidence and a way back.

## Mental model

What you release is never just the prompt text. Behaviour is a function of the template, the model version, sampling settings, tool schemas, output schema, example pool and retrieval configuration. Call that set a **bundle**. If any part can change without the bundle changing identity, you cannot reproduce or roll back behaviour.

Around the bundle sits a small system that works like an artefact registry combined with feature flags. Artefacts are immutable, pointers to them are mutable, assignment to variants is deterministic and every output records what produced it.

```text
TemplateVersion  id, text, declared variables, author
Bundle           template id, model, params, tool schemas, output schema,
                 example pool, retrieval config
Alias            (environment, name) -> bundle id
Experiment       id, variants as bundle ids, traffic split, unit, guardrails
Exposure         request id, unit id, experiment id, variant, bundle id
```

## How it works

### Version identity

Give each bundle an immutable identifier derived from its content, so that two environments can state exactly whether they run the same thing.

```python
import hashlib
import json

def bundle_id(bundle: dict) -> str:
    canonical = json.dumps(bundle, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()[:12]

release = bundle_id({
    "template": TEMPLATE_TEXT,
    "model": "provider-model-2026-01-15",   # pinned, not a moving alias
    "params": {"temperature": 0.2, "max_tokens": 800},
    "tools": TOOL_SCHEMAS,
    "output_schema": OUTPUT_SCHEMA,
    "examples": EXAMPLE_IDS,     # each id must name content that never changes
    "retrieval": {"index": "policies-v7", "top_k": 6},
})
```

The model name is a placeholder. Human-friendly names such as `production` should be pointers to these identifiers. Log the identifier on every request. The hash covers only what you put in it. Parser code, tool backends and provider-side changes sit outside, so record the application commit beside the bundle id and watch for drift.

### Templates with a contract

A template is a function with a typed signature. Rendering should fail on a missing or unexpected variable, never substitute an empty string and never expand placeholders that arrive inside a value.

```python
from string import Template

def render(template: str, declared: set, values: dict) -> str:
    if set(values) != declared:
        raise ValueError(f"variable mismatch: {set(values) ^ declared}")
    safe = {name: value.replace("<", "&lt;") for name, value in values.items()}
    return Template(template).substitute(safe)
```

`substitute` makes one pass, so a value containing `$secret` stays literal. Escaping the angle bracket stops a value from writing a literal closing tag. That keeps the delimiters intact and does not stop the model from following instructions written inside the value, which is a matter for [injection defences](../08-02-prompt-injection/README.md).

### Registry and resolution

A registry can be files in a repository or a service backed by a database. Either way, publishing creates a new immutable version and promotion moves an alias. Two safeguards matter once prompts can change without a code deploy:

- **Compatibility check at publish time.** The new template's variables and output schema must match what the deployed callers provide and parse.
- **Runtime resilience.** Resolve aliases in process with a short cache, keep the last known good bundle when the registry is unreachable and ship a default with the application for cold starts.

```mermaid
flowchart LR
    A["Author"] -->|"publish"| G{"Contract and<br/>eval gate"}
    G -->|"fail"| A
    G -->|"pass"| R[("Registry<br/>immutable versions")]
    R --> L["Alias table"]
    subgraph app["Application"]
        D["Bundled default"]
        C["Resolver cache<br/>with last known good"]
        V["Assign variant<br/>by hashed unit id"]
        P["Render and call model"]
    end
    D -.->|"cold start, registry down"| C
    L -->|"refresh"| C
    C --> V
    V --> P
    P --> T["Trace: bundle id,<br/>variant, outcome"]
    T -.->|"metrics"| A
```

Treat write access to the alias table as deploy access. Whoever can move `production` can change what the system does.

### Configuration layers

Teams soon need variations: a different tone for one product, another language, a stricter rule for a regulated tenant. Copying the prompt for each makes every later fix a manual merge. Compose instead from ordered layers with explicit precedence:

```text
platform safety rules   (later layers cannot replace them)
application template    (owned by the product team)
tenant settings         (typed fields only: tone, locale, product names)
request variables       (untrusted values, delimited)
```

Layering controls what goes into the prompt, not what the model does with it, so rules that must hold belong in code as well. Tenants supply values for declared fields, not free instructions, unless you are prepared to treat their text as untrusted input. The resolved bundle id must reflect every layer that was applied, or two tenants with different behaviour will log the same version.

### Changing the unit

Read failing outputs with their exact requests, name one hypothesis, change one thing and run the whole suite, not only the case you were fixing. Changing five things at once may produce a better score and leaves you unable to say which change helped or which one caused the new failure. Keep part of the evaluation set uninspected while iterating, or the prompt slowly fits your cases. Each changelog entry records the hypothesis, the change and the evidence.

A new model version is a new bundle, even with identical text. Defaults for length, format and caution move, and instructions added to work around the old model's habits can now cause over-correction. Rerun the suite, then remove workarounds one at a time. Track provider retirement dates for every pinned model so that migration is planned work with an evaluation window.

How to compare two bundles case by case is covered in [regression gates](../02-05-regression-gates/README.md). If a model judge scores outputs, keep the judge and its prompt fixed while comparing, or a difference may come from the grader.

### Experiments

Choose the **unit of randomisation** first. Per request is right for stateless tasks. For chat or agents, assign by conversation or user so that one history is never produced by two prompts.

```python
import hashlib

def variant(experiment_id: str, unit_id: str, treatment_percent: int) -> str:
    digest = hashlib.sha256(f"{experiment_id}:{unit_id}".encode()).digest()
    bucket = int.from_bytes(digest[:8], "big") % 100
    return "treatment" if bucket < treatment_percent else "control"
```

The assignment needs no storage, and raising the percentage only moves units from control to treatment. Including the experiment id keeps different experiments independent of each other. Log exposure when the variant is actually used, not when it is assigned, or the arms fill with users who never saw the change.

Fix the primary metric, guardrails and [sample size](../02-04-deciding-under-non-determinism/README.md) before starting. Stop on a guardrail breach at any time, but do not declare a win by checking repeatedly until the number looks good.

### Rollback

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Evaluated : suite run on bundle id
    Evaluated --> Draft : gate failed
    Evaluated --> Exposed : gate passed and reviewed
    Exposed --> Active : live metrics within limits
    Exposed --> RolledBack : guardrail breached
    Active --> RolledBack : incident
    RolledBack --> Draft : add failing case and fix
    Active --> Retired : replaced
    Retired --> [*]
```

Rolling back means moving the pointer. Aim to do that without a code deploy, and where prompts live in the application repository, make sure a revert can ship quickly. Pin long-running conversations and agent runs to the bundle they started with, because switching instructions midway can leave state that the new prompt misreads. The exception is when the old bundle is itself the hazard, and then handle those runs explicitly. A pointer move also does not undo actions, memory or cached responses that the bad bundle produced. [Shipping changes](../09-09-release-and-continuous-eval/README.md) covers staged exposure and that cleanup.

### Traces that can be replayed

To explain an answer you need the bundle id, variable values, retrieved document versions, model identifier, sampling settings, stop reason and token counts. Variable values often contain personal data, so decide up front what is stored in full, what is redacted and how long it is kept. A trace that rebuilds the exact request turns a vague complaint into a reproducible test case, although rerunning it may not produce the same output.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Templates in the application repository | One review, history and deploy path | Every wording change needs a release |
| Registry service | Change and rollback without deploy | Availability, access control, contract checks |
| Vendor prompt manager | Little to build | Portability and an external dependency |
| Resolve at build time | No runtime dependency | No live switching |
| Pinned model version | Reproducibility | Planned migration work when it is retired |
| Moving model alias | Automatic improvements | Unannounced behaviour changes |
| Per-request assignment | A larger sample sooner, though requests from one user are correlated | Inconsistent multi-turn experience |
| Per-user assignment | Consistency | More time to reach sample size |

Small teams do well with prompts in the repository, strict rendering, logged bundle ids and a CI gate. Move to a registry when non-engineers edit prompts or changes must ship independently of code, and keep the same gate.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Literal placeholder in output | Lenient rendering | Renderer behaviour on missing values | Fail the render and alert |
| Errors after a prompt promotion | New variable the caller does not send | Template signature against caller | Contract test at publish |
| Behaviour changed with the same bundle id | A component sits outside the bundle | Tool schemas, index, model alias, code | Include or record it |
| Cannot explain an old answer | Alias logged instead of version id | Trace fields | Record the resolved bundle id |
| Requests fail during registry outage | Synchronous fetch with no fallback | Resolver error path | Cache, last known good and bundled default |
| Reverting the alias changes nothing | Long cache lifetime | Age of cached entry per instance | Short expiry or push invalidation |
| Rollback did not restore behaviour | Index or tool changed separately | Deploy timeline of each part | Version dependencies or keep them compatible |
| Arms show different user mix | Exposure logged at assignment or unit changed | Exposure log and hashing inputs | Log at use and keep the unit stable |

## Build it yourself

Build a file-backed registry with publish, promote and resolve operations.

1. Store immutable bundles and an alias file, render through the strict function above and add deterministic assignment with an exposure log.
2. Inject a failure: change a tool description that you deliberately left out of the hash. Observe that results move while the id does not, then fix the hash.
3. Delete the registry while requests flow, and publish a template needing a new variable. The first should serve the last known good bundle and the second should be rejected.
4. Practise a rollback by moving the pointer and confirm that new requests log the old id.

## Check your understanding

1. **Why hash the whole bundle?** Behaviour depends on all parts, so identity must change when any of them does.
2. **What is the difference between a version and an alias?** A version never changes. An alias is a movable pointer to one.
3. **What breaks when prompts deploy separately from code?** The variable and output contract, unless publishing checks it.
4. **Why hash the experiment id with the unit id?** So assignment is stable within an experiment and independent across experiments.
5. **Why log exposure at use?** Otherwise arms include units that never received the treatment.
6. **When should an in-flight run switch versions?** Only when continuing on the old one is unsafe, with explicit handling of its state.
7. **What should happen if the registry is down?** Serve the last known good or bundled configuration and report the condition.

## Related topics

- [Regression gates for prompt, model, tool and retrieval changes](../02-05-regression-gates/README.md)
- [Deciding under non-determinism: repeats, confidence intervals and sample size](../02-04-deciding-under-non-determinism/README.md)
- [Shipping changes: shadow runs, canaries, online evaluation and model migrations](../09-09-release-and-continuous-eval/README.md)
- [Tracing one run end to end across model calls, tools and agents](../09-01-agent-observability/README.md)
- [Typed outputs: constrained decoding, validation and bounded repair](../01-04-typed-outputs/README.md)
