# Tool and agent interoperability protocols: capability negotiation, versioning and trust

> Study notes · Applied AI & Agent Engineering · Chapter 4: Actions and Side Effects. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A team connects its agent to a tool server run by someone else. It works for a month, then the server renames an argument, the host keeps sending the old one and a long export finishes after the connection that started it has gone. A shared protocol lets two independently built systems talk. What it leaves undefined, or what you assume it guarantees and it does not, is where integrations break.

## Mental model

A protocol between agent hosts and tool servers, or between agents, is an API contract with three unusual properties. The catalogue is discovered at run time, so the contract can change while you depend on it. The text describing each capability is fed to a model. And the party on the other side may act for you with effects you cannot see.

Separate two kinds of connection:

- **Host to tool server.** The host owns the model and the loop. The server offers operations and data. MCP is an example of this kind.
- **Agent to agent.** One side hands over a goal to a system that has its own model, loop and judgement, and receives progress, questions and artefacts. A2A is an example of this kind.

A protocol makes messages understandable. It does not make the other side honest, correct or available.

## How it works

### What the protocol has to define

| Concern | Question it answers | Trap if left vague |
|---|---|---|
| Capability negotiation | Which optional features does each side support? | Assuming a feature the peer ignores |
| Discovery | What can be called, and with what schema? | Unpaginated or unstable lists |
| Invocation | How are calls, ids and results matched? | Late results applied to the wrong call |
| Errors | Did the protocol fail, or did the operation? | Retrying a business rejection |
| Transport | How do bytes move, and what happens on disconnect? | Disconnect treated as cancel |
| Auth | Who is calling, and for whom? | Tokens reused across services |
| Versioning | What may change without breaking the peer? | Silent change of meaning |
| Change notification | How does a client learn the catalogue moved? | Stale definitions |
| Long-running work | How is progress tracked after the request returns? | Lost or duplicated jobs |

Negotiation may happen at session setup or travel with each request. Protocols differ, and so do revisions of one protocol, so read the version you implement. Either way the rule is the same: use an optional feature only after the peer has declared it, and define what happens without it.

```mermaid
sequenceDiagram
    participant H as Host (your policy)
    participant A as Authorisation server
    participant S as Tool server (separately owned)
    H->>A: request token for this server and scope
    A-->>H: short-lived token
    H->>S: hello with token, supported versions and features
    S-->>H: chosen version and features
    H->>S: list tools
    S-->>H: definitions with versions (untrusted text)
    H->>H: review, pin and expose a subset
    H->>S: start export, request id r7, client key k7
    S-->>H: task id t9, accepted
    S--)H: catalogue changed
    H->>S: list tools again and compare
    Note over H,S: connection drops
    H->>S: status of task t9
    S-->>H: completed with artefact reference
```

The messages in this diagram are a simplified illustration. They are not the wire format or exact handshake of any particular specification.

### Discovery and schemas

A listing needs stable names, a description, an input schema, ideally a result schema and pagination. JSON Schema is the common choice. State which dialect or subset applies, because a keyword one side ignores is a constraint that does not exist. The host still [validates every call](../04-02-tool-execution-pipeline/README.md) and should treat results as data to be checked.

Hints such as "read only" or "safe to repeat" are claims by the server. They can inform a user interface, but should not on their own remove an approval or enable a retry for a server you do not trust.

### Invocation, errors and transport

Every request needs an id so that replies, progress and cancellation can refer to it. A request id correlates messages. It is **not** an idempotency key unless the protocol or the operation says the receiver deduplicates on it. Without that, resending after a disconnect can repeat the effect, as in [idempotency and unknown outcomes](../04-03-idempotency-unknown-outcomes/README.md).

Keep protocol errors (malformed message, unknown method, unsupported version) apart from operation results (the refund was rejected). The first is a bug for engineers. The second goes back to the model.

A server may run as a local child process that speaks over standard input and output, or as a network service over HTTP with streaming for progress. A local process is not thereby safe, because it typically runs with the user's file and network access unless you [sandbox it](../08-03-sandboxed-execution/README.md). A remote one adds authentication, timeouts, resumption and load balancers that drop idle streams.

### Auth

Decide two identities for every call: which client is calling and which user it acts for. Tokens should be issued for one server, narrowly scoped and short lived. A server should reject tokens meant for someone else and should not pass the token it received on to another service, because that lets the second service be fooled about who is asking. Delegation and token exchange belong to [delegated identity](../08-05-delegated-identity/README.md). Authentication tells you who the other side is, not that its behaviour is good.

### Versioning and change

Two things are versioned separately. The **protocol version** governs message shapes and is agreed between the two sides. The **definition version** governs one tool and changes whenever its owner ships.

```python
def classify_change(old, new):
    """Compare two input schemas and descriptions of one tool."""
    a, b = old["input_schema"], new["input_schema"]
    props_a, props_b = a.get("properties", {}), b.get("properties", {})
    if set(props_a) - set(props_b):
        return "breaking"                      # an argument went away
    if set(b.get("required", [])) - set(a.get("required", [])):
        return "breaking"                      # a new obligation
    for name in set(props_a):
        was, now = props_a[name], props_b[name]
        if was.get("type") != now.get("type"):
            return "breaking"
        if "enum" in now and not set(was.get("enum", [])) <= set(now["enum"]):
            return "breaking"                  # values removed
        if "enum" in now and "enum" not in was:
            return "breaking"                  # newly restricted
    if old != new:
        return "review"                        # may change model behaviour
    return "same"
```

This deliberately simple check ignores nested objects and numeric bounds, so anything it does not prove breaking still goes to review. A change of units or meaning can leave the schema identical, and no schema comparison will find it. Publish changed meaning under a new name.

A change notification is a hint to list again. It may be lost, or never sent by a careless or hostile server, so also compare definition hashes at the start of a run and at intervals. Keep the [definitions the model saw](../04-05-large-tool-catalogues/README.md) pinned for the call in flight.

### Long-running work

Work that outlasts a request needs a task handle with a small state set, such as accepted, running, needs input, completed, failed and cancelled. It also needs status queries, optional callbacks, an expiry for results and an access check on every read of the handle.

Treat callbacks as hints and authenticate them, then fetch the status. Cancellation is a request: the answer should say whether work stopped, had finished or is unknown. If the reply to "start" is lost, you have no task id, so the start call itself needs a client key that can be looked up.

### Agent-to-agent additions

A peer agent is not a function. It can ask questions back, misread the goal, take a long time and report success wrongly. The contract needs the goal, constraints, budget, deadline, the authority being delegated and the form of evidence expected, as in [contracts between agents](../07-05-agent-contracts/README.md). Verify the artefact rather than the claim.

## Worked example

A synthetic upgrade, seen from the host:

```text
run starts     pinned billing.export v4, hash 7c1
mid-run        server reports catalogue changed, new hash e90
host           compares: argument "from" renamed to "start_date", breaking
call with v4   host rejects it before sending, definition_changed
model          told the tool is unavailable in this run, reports that or takes another route
review queue   hash e90 needs sign-off before any run exposes it
```

The server should still reject the old argument, because not every host will check.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Standard protocol | Reuse across hosts and servers | Lowest common features and version drift |
| Direct in-process integration | Full control and typed calls | One adapter per system |
| Gateway between hosts and servers | One place for auth, policy, pinning and audit | A critical dependency and extra hop |
| Automatic adoption of new tools | Fast rollout | Unreviewed text and capability reach the model |
| Pinned and reviewed definitions | Predictability | Someone must review updates |

Use a protocol where the two sides have different owners or many combinations. For a few functions inside one service, a function call is simpler. Trust decisions for third-party servers belong to [tool and model supply chain](../08-07-agent-supply-chain/README.md).

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Calls fail after a server release | Breaking change under a live run | Definition hash at call time | Versioned names, relist, reject clearly |
| Effect duplicated after reconnect | Request id assumed to deduplicate | Server's documented behaviour | Idempotency key or lookup |
| Job runs but result is never seen | Disconnect with no way to query | Orphaned tasks on the server | Task handles, persisted by the host |
| Feature silently missing | Optional capability not declared | Negotiation record | Check before use, define a fallback |
| Server accepts another service's token | Audience not validated | Token claims at the server | Per-server tokens, strict checks |

## Build it yourself

Write a tiny host and server over JSON lines with negotiation, listing, calls and one long task.

1. Add definition hashing and the change classifier.
2. Inject failures: drop the connection after "start", rename an argument without notifying, send a duplicate request, return a result for a cancelled call and offer an unsupported version.
3. Put an instruction inside a tool description and observe what reaches the model.

Measure duplicate effects, orphaned tasks and changes detected before a call was sent.

## Check your understanding

1. **What does capability negotiation prevent?** One side relying on an optional feature the other does not implement.
2. **Why is a request id not an idempotency key?** Matching replies to requests says nothing about the receiver deduplicating effects.
3. **Why compare hashes if the server sends notifications?** Notifications can be missed or withheld.
4. **What can a schema comparison not detect?** A change of meaning or behaviour behind the same shape.
5. **Why should a server not forward the caller's token?** It was issued for one audience, and forwarding confuses who is authorised.
6. **What does a protocol not give you?** Any assurance that the peer behaves as it describes.

## Related topics

- [Large tool catalogues: discovery, on-demand loading and code as the calling interface](../04-05-large-tool-catalogues/README.md)
- [The tool execution pipeline: validation, deadlines and result envelopes](../04-02-tool-execution-pipeline/README.md)
- [Contracts between agents: messages, artefacts and verifiable handoffs](../07-05-agent-contracts/README.md)
- [Delegated identity: acting for a user without borrowing all their power](../08-05-delegated-identity/README.md)
- [Tool and model supply chain: untrusted servers, descriptions and updates](../08-07-agent-supply-chain/README.md)

## Further reading

- Model Context Protocol specification, official documentation.
- Agent2Agent (A2A) protocol specification, official documentation.
