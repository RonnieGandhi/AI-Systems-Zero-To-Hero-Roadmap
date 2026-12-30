# Prompt infrastructure: templates, registries, configuration and experimentation

> Study notes · Applied AI & Agent Engineering · Chapter 1: LLM Foundations & Prompt Engineering. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

Once prompts live as string literals in several services, small faults become invisible: a variable renders as a literal placeholder in production, user text closes a delimiter and reads as instructions, or an experiment moves the same customer between variants on every request. Prompt infrastructure exists so that every model call is rendered safely, resolved predictably and attributable to an exact configuration.

## Mental model

It is an artefact registry combined with feature flags. Artefacts are immutable, pointers to them are mutable, assignment to variants is deterministic and every output records what produced it. The core objects are small:

```text
TemplateVersion  id, text, declared variables, author
Bundle           template id, model, params, tool schemas, output schema,
                 example pool, retrieval config
Alias            (environment, name) -> bundle id
Experiment       id, variants as bundle ids, traffic split, unit, guardrails
Exposure         request id, unit id, experiment id, variant, bundle id
```

## How it works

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

`substitute` makes one pass, so a value containing `$secret` stays literal. Escaping the angle bracket stops a value from writing a literal closing tag. That keeps the delimiters intact and does not stop the model from following instructions written inside the value, which is a matter for [injection defences](../06-05-prompt-injection/README.md).

### Registry and resolution

A registry can be files in a repository or a service backed by a database. Either way, publishing creates a new immutable version and promotion moves an alias. Two safeguards matter once prompts can change without a code deploy:

- **Compatibility check at publish time.** The new template's variables and output schema must match what the deployed callers provide and parse.
- **Runtime resilience.** Resolve aliases in process with a short cache, keep the last known good bundle when the registry is unreachable and ship a default with the application for cold starts.

```mermaid
flowchart LR
    A["Author"] -->|"publish"| G{"Contract and<br/>eval gate"}
    G -->|"pass"| R[("Registry<br/>immutable versions")]
    G -->|"fail"| A
    R --> L["Alias table"]
    subgraph app["Application"]
        C["Resolver cache<br/>with last known good"]
        V["Assign variant<br/>by hashed unit id"]
        P["Render and call model"]
        D["Bundled default"]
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

### Traces that can be replayed

To explain an answer you need the bundle id, variable values, retrieved document versions, model identifier, sampling settings, stop reason and token counts. Variable values often contain personal data, so decide up front what is stored in full, what is redacted and how long it is kept. A trace that lets you rebuild the exact request turns a vague complaint into a reproducible test case.

### Experimentation

Choose the **unit of randomisation** first. Per request is right for stateless tasks. For chat or agents, assign by conversation or user so that one history is never produced by two prompts.

```python
import hashlib

def variant(experiment_id: str, unit_id: str, treatment_percent: int) -> str:
    digest = hashlib.sha256(f"{experiment_id}:{unit_id}".encode()).digest()
    bucket = int.from_bytes(digest[:8], "big") % 100
    return "treatment" if bucket < treatment_percent else "control"
```

The assignment needs no storage and raising the percentage only moves units from control to treatment. Including the experiment id keeps different experiments independent of each other. Log exposure when the variant is actually used, not when it is assigned, or the arms fill with users who never saw the change.

Define the primary metric and guardrails before starting: task success, escalation rate, cost per task, latency and safety violations. Stop on a guardrail breach at any time, but do not declare a win by checking repeatedly until the number looks good.

## Worked example

[SIMULATED] Assume a baseline success rate of 0.80, a two-sided 5% test with 80% power and independent units.

```text
n per arm = (1.96 + 0.84)^2 x (p1(1 - p1) + p2(1 - p2)) / (p2 - p1)^2

detect 0.82:  7.84 x (0.1600 + 0.1476) / 0.0004  ->  about 6,000 per arm
detect 0.85:  7.84 x (0.1600 + 0.1275) / 0.0025  ->  about   900 per arm
```

A two point improvement needs far more traffic than a five point one. Requests from the same user are correlated, so the effective sample is smaller than the request count. With little traffic, rely on an offline [evaluation suite](../06-01-evaluation-design/README.md) and use a canary only to catch breakage.

## Trade-offs

| Design | You gain | You pay |
|---|---|---|
| Templates in the repository | One review and deploy path | Slow wording changes |
| Registry service | Change and rollback without deploy | Availability, access control, contract checks |
| Vendor prompt manager | Little to build | Portability and an external dependency |
| Resolve at build time | No runtime dependency | No live switching |
| Per-request assignment | Fast statistical power | Inconsistent multi-turn experience |
| Per-user assignment | Consistency | More time to reach sample size |

Begin in the repository with strict rendering and logged version ids. Those two habits carry over unchanged if you later add a registry.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Literal placeholder in output | Lenient rendering | Renderer behaviour on missing values | Fail the render and alert |
| Errors after a prompt promotion | New variable the caller does not send | Template signature against caller | Contract test at publish |
| Requests fail during registry outage | Synchronous fetch with no fallback | Resolver error path | Cache, last known good and bundled default |
| Arms show different user mix | Exposure logged at assignment or unit changed | Exposure log and hashing inputs | Log at use and keep the unit stable |
| Cannot explain an old answer | Alias logged instead of version id | Trace fields | Record the resolved bundle id |
| Reverting the alias changes nothing | Long cache lifetime | Age of cached entry per instance | Short expiry or push invalidation |

## Build it yourself

Build a file-backed registry with publish, promote and resolve operations.

1. Store immutable versions and an alias file, and render through the strict function above.
2. Add deterministic assignment and an exposure log.
3. Inject failures: delete the registry while requests flow, and publish a template needing a new variable. The first should serve the last known good bundle and the second should be rejected at publish.
4. Simulate traffic with known success rates and see how often a short test picks the wrong winner.

## Check your understanding

1. **Why must rendering be strict?** A silently missing value changes behaviour without any error.
2. **What is the difference between a version and an alias?** A version never changes. An alias is a movable pointer to one.
3. **Why hash the experiment id with the unit id?** So assignment is stable within an experiment and independent across experiments.
4. **What breaks when prompts deploy separately from code?** The variable and output contract, unless publishing checks it.
5. **Why log exposure at use?** Otherwise arms include units that never received the treatment.
6. **What should happen if the registry is down?** Serve the last known good or bundled configuration and report the condition.

## Related topics

- [Reliable prompt design, iteration and version management](../01-05-prompt-design-versioning/README.md)
- [Release management, experimentation and continuous evaluation](../07-09-release-and-continuous-eval/README.md)
- [Agent and LLM observability: traces, spans and execution timelines](../07-01-agent-observability/README.md)
- [Prompt injection and untrusted-content handling](../06-05-prompt-injection/README.md)
- [Evaluation design: task success, quality, latency and cost](../06-01-evaluation-design/README.md)
