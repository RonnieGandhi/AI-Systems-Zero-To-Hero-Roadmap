# Large tool catalogues: discovery, on-demand loading and code as the calling interface

> Study notes · Applied AI & Agent Engineering · Chapter 4: Actions and Side Effects. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A platform that grows from six tools to three hundred pays for every definition on every model call, and the model starts picking a near neighbour, such as searching issues when it needed incidents. Showing fewer tools helps with both and creates a new problem: a step can now fail because the right tool was never shown.

## Mental model

Keep three sets apart. **Installed** tools are what the registry knows about. **Authorised** tools are what this principal may run in this task. **Exposed** tools are what the model sees on this call.

```text
exposed  is a subset of  authorised  is a subset of  installed
```

Exposure is a relevance and cost decision. Authorisation is a security decision. Hiding a tool does not deny it, because a model can emit a name it saw earlier, guessed or read in a document. The dispatcher must check authorisation on every call, whatever was exposed.

## How it works

### The registry and namespacing

```yaml
name: oncall__incidents_search
version: 3
owner: oncall-platform
description: Search incidents by service and time range. Not for issue tracker tickets.
side_effects: read
required_scopes: [incidents:read]
input_schema:
  type: object
  required: [service]
  properties:
    service: {type: string}
    since: {type: string, format: date-time}
```

Namespace names by source and domain, so that two providers cannot both claim `search` and a reader can tell which system a call reaches. Some model APIs allow only letters, digits, underscores and hyphens in tool names and reject a dot, so pick a separator that survives, such as a double underscore. Entries arrive from static configuration, an internal registry or a [protocol server](../04-06-interoperability-protocols/README.md) that lists its tools. The description is read by the model, so write it to separate the tool from its neighbours, as in [tool interfaces](../04-01-tool-schema-design/README.md).

### Exposure strategies

| Strategy | How tools are chosen | Main risk |
|---|---|---|
| All of them | No choice | Token cost and confusion as the count grows |
| Static set per agent | Configuration | The set grows until it is "all of them" |
| Set per workflow state | A [state machine](../05-03-agent-state-machines/README.md) decides | A wrong state blocks a needed tool |
| Retrieval over descriptions | Match the current step, take the top results | Recall misses that look like model errors |
| Model-driven search | A `find_tools` tool returns candidates | Extra steps, and the model may not search |
| Progressive disclosure | Names and one line first, full schema on request | A round trip per new tool |

These combine well. A small stable core is always present, the workflow state adds its tools and a search tool covers the long tail.

```mermaid
flowchart TB
    REG["Registry<br/>(installed, versioned)"]
    POL{"Policy: principal and task scopes"}
    SEL["Selector: core set, state set,<br/>retrieval or search"]
    M["Model call<br/>(exposed definitions)"]
    D{"Dispatcher: known, authorised,<br/>version and arguments valid?"}
    X["Execute"]
    ERR["Structured error<br/>(close matches, reason)"]
    REG --> POL
    POL -->|"authorised set"| SEL
    SEL --> M
    M -->|"tool call (untrusted)"| D
    POL -.->|"checked again"| D
    D -->|"yes"| X
    D -->|"no"| ERR
    ERR --> M
    X -->|"result"| M
    M -->|"find_tools query"| SEL
```

### Loading without breaking the prefix

Tool definitions usually sit near the start of the request. Changing them changes the prefix, which can discard [prefix reuse](../../ai-infrastructure-and-llm-systems/03-06-prefix-caching/README.md) for the whole conversation. Three options are common, and support varies by provider.

- Change the set only at phase boundaries and accept one cache miss there.
- Append newly loaded definitions later in the conversation, where the API supports it.
- Expose one generic `call_tool(name, arguments)` and return schemas as ordinary results. The prefix stays stable, but decoding can no longer be constrained to each tool's schema, so validation at dispatch carries the whole load.

### Pin what the model saw

Record the name, version and definition hash of every exposed tool with the model call, and check the call against that record.

```python
def dispatch(call, exposed, policy, registry):
    entry = exposed.get(call.name)
    if entry is None:
        return error("not_loaded", hint=registry.close_matches(call.name, policy))
    if registry.definition_hash(call.name) != entry.definition_hash:
        return error("definition_changed", retryable=False)
    problems = validate(call.arguments, entry.input_schema)
    if problems:
        return error("invalid_arguments", detail=problems)
    if not policy.allows(entry, call.arguments):
        return error("denied", retryable=False)
    return execute(entry, call.arguments)
```

Draw suggestions only from authorised tools, or the error message leaks the catalogue. A definition from a server you do not control is untrusted text in your model's instructions. Pinning its hash shows you when the text changes, not when the code behind unchanged text does. It also does nothing about text that was already hostile when you pinned it, or about instructions in tool results. [Tool and model supply chain](../08-07-agent-supply-chain/README.md) owns that problem.

### Code as the calling interface

Instead of emitting one call at a time, the model can write a short program that calls tools as functions. The harness generates a function for each authorised tool, and the model reads only the ones it needs, much as it would browse a library.

```python
overdue = []
for invoice in tools.billing.list_invoices(status="open", limit=200):
    if invoice["days_overdue"] > 30:
        account = tools.crm.get_account(id=invoice["account_id"])
        if account["tier"] == "enterprise":
            overdue.append((account["name"], invoice["amount_minor"]))
print(sorted(overdue, key=lambda row: -row[1])[:10])
```

The loop, filter and join run without a model call per step, and intermediate records stay out of the context. Only what the program prints or returns goes back.

The program is untrusted code, so it runs in a [sandbox](../08-03-sandboxed-execution/README.md) with no network or credentials of its own. Each function is a stub that sends a request out to the dispatcher.

```mermaid
sequenceDiagram
    participant M as Model
    participant S as Sandbox (untrusted)
    participant B as Dispatcher (trusted)
    participant T as Tool service
    M->>S: program
    S->>B: list_invoices(status open)
    B->>B: authorise and validate
    B->>T: query with session credentials
    T-->>B: records
    B-->>S: records
    S->>B: get_account(id)
    B->>B: authorise and validate again
    B-->>S: account
    S-->>M: printed summary only
```

Things that change when code does the calling:

- **Every call is still checked.** Authorisation, rate limits and logging belong in the dispatcher. A check on the program text alone is easy to evade.
- **Data moves unseen.** A program can read from one system and write to another without the model or a reviewer seeing the values. Policy has to follow the calls, and a sandbox does not stop misuse of calls that are allowed.
- **Partial execution is harder.** A program that fails halfway has already run some calls, and running a rewritten program repeats them under new call positions. Allow reads freely. For writes, have the program build a change set for [plan then apply](../04-04-previews-and-compensation/README.md), or journal each call and reconcile before any rerun, as in [idempotency](../04-03-idempotency-unknown-outcomes/README.md).
- **Approval cannot easily pause a stack.** Holding a live interpreter for hours is fragile. Reject a gated call inside programs and require it as a separate, approvable action.
- **Results need documented shapes.** The model writes `invoice["days_overdue"]` before seeing any invoice. A truncated list also looks complete to a loop, so a stub should raise or flag it. With `limit=200` above, more open invoices may exist.

## Worked example

[SIMULATED] Assume 300 tools at 400 tokens of definition each, a core of 8 tools, a search tool of 200 tokens and 5 loaded results.

```text
expose everything = 300 x 400 = 120,000 tokens per call
core plus search  = 8 x 400 + 200 + 5 x 400 = 5,400 tokens per call
```

Now the risk on the other side. Assume retrieval finds each needed tool with probability 0.95, independently, and a task needs three distinct tools.

```text
P(all three exposed) = 0.95 ^ 3 = 0.857
```

About one task in seven would meet a missing tool at least once unless the model can search again. Measure selector recall as its own metric, because an end-to-end score cannot tell a selector miss from a reasoning mistake.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Large exposed set | Fewer misses | Tokens and confusable choices |
| Small exposed set | Cheap, focused calls | Misses and extra search steps |
| Generic call tool | Stable prefix | Weaker argument constraints |
| State-based selector | Predictable and testable | Every new path needs configuration |
| Direct tool calls | Each step is visible and gateable | A model call per step, results in context |
| Code calling tools | Compact loops and joins | A sandbox to run, harder recovery and approval |

Below a few dozen well separated tools, exposing all of them is usually the simplest correct answer. Add selection when you can show that cost or confusion is hurting. Use code for read-heavy work that loops over many records, and direct calls where each write deserves its own decision.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Model says it cannot do something it can | Selector missed the tool | Exposed list for that step | Add a search tool, improve descriptions |
| Wrong sibling tool chosen | Overlapping descriptions | Confusion pairs in traces | State what each is not for, or merge |
| Cache reuse drops | Tool order or set varies per call | Serialised definitions across calls | Sort deterministically, change at boundaries |
| Calls to tools never exposed | Name learned from text | Dispatcher denial log | Deny by default and alert |
| Invalid arguments after a release | Schema changed under a running task | Version recorded at call time | Pin versions per task |
| Duplicate writes from a program | Script rerun after partial failure | Call journal across attempts | Change sets or reconcile before rerun |

## Build it yourself

Generate two hundred mock tools with deliberately similar pairs and sixty tasks labelled with the tools each needs.

1. Expose all tools and record selection accuracy and input tokens.
2. Add retrieval over descriptions, then a `find_tools` fallback.
3. Add code calling for the read tools, with every call going through the dispatcher.
4. Inject failures: remove a needed tool from the index, change a schema mid-task, have a program call an unauthorised function and kill a program after its second write.

Measure selector recall, wrong-sibling rate, tokens per task, writes repeated and whether the dispatcher rejects every call it should.

## Check your understanding

1. **Why is hiding a tool not access control?** The model can still name it, so only the dispatcher's check prevents execution.
2. **What does dynamic loading do to prefix caching?** Changing definitions near the start invalidates reuse of everything after them.
3. **Why measure selector recall separately?** A selector miss looks like a reasoning failure but has a different fix.
4. **Where is authorisation enforced for code-driven calls?** In the dispatcher outside the sandbox, on each call.
5. **Why is rerunning a failed program risky?** Its earlier writes may already have applied.
6. **What does hash pinning not detect?** A server that keeps its description and changes what the code does.

## Related topics

- [Tool interfaces as API design: names, schemas, errors and result shaping](../04-01-tool-schema-design/README.md)
- [Tool and agent interoperability protocols: capability negotiation, versioning and trust](../04-06-interoperability-protocols/README.md)
- [Sandboxed execution: process, container and microVM isolation](../08-03-sandboxed-execution/README.md)
- [Context assembly: priority, ordering, provenance and cache-friendly layout](../06-01-context-assembly/README.md)
- [Tool and model supply chain: untrusted servers, descriptions and updates](../08-07-agent-supply-chain/README.md)

## Further reading

- Patil et al., "Gorilla: Large Language Model Connected with Massive APIs", 2023.
- Model Context Protocol specification, official documentation.
