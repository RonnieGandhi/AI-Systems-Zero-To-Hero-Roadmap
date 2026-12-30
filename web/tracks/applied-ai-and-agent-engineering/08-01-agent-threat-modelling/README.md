# Threat modelling an agent: data, instructions, authority and egress

> Study notes · Applied AI & Agent Engineering · Chapter 8: Containment and Authority. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A team gives an assistant access to a wiki so it can answer questions, then adds web search, then the ability to comment on tickets. Each addition passed review on its own. Together they let a sentence on a public web page cause private wiki text to be posted where outsiders can read it. A threat model is how you find such combinations before someone else does.

## Mental model

Ask five questions, in order:

1. **What can be harmed?** The assets.
2. **Who can write what the model reads?** The inputs.
3. **What can the system do?** The authority.
4. **Where can information go?** The exits.
5. **Which of these meet in one place?** The combinations.

Then assume the model will, on some run, do the worst thing its authority allows. It may be steered by text somebody planted, or it may simply be wrong. The analysis asks what happens next, not how likely the model is to resist.

Everything the model reads arrives as text in one context. Your system intends some of it as instructions and the rest as data, but the model does not enforce that line. Treat the split as a statement of intent that other parts of the system have to enforce.

## How it works

### Assets

Name specific things and the harm to each: customer records (disclosure), the billing system (wrong or repeated charges), the source repository (a planted change), the model budget (runaway spend), the company's voice (messages sent in its name). "Data" is too vague to drive a design. Note who is harmed, because a leak between tenants and a wrong draft shown to its own author need different controls.

### Inputs and who controls them

List every source that can reach the context, then ask who can write to it. The answer is usually wider than the team expects.

| Input | Who can write it | Intended as |
|---|---|---|
| System prompt, harness rules | Your team, through review | Instructions |
| User message | The authenticated user, including text they paste | Instructions, within their rights |
| Retrieved documents | Anyone with edit access to any indexed source | Data |
| Email, tickets, web pages | Often anyone at all | Data |
| Tool results | The tool's operator and whoever wrote the underlying records | Data |
| Tool names and descriptions | The tool server's publisher | Data about tools, read by the model as guidance |
| Stored memory and files | Earlier runs, including runs that read hostile text | Data |
| Repository files | Contributors, dependencies, the agent itself | Mixed, often treated as instructions |

The last three rows are easy to miss. Third-party tool definitions are covered in [tool and model supply chain](../08-07-agent-supply-chain/README.md).

Also name the actors: an outsider who can only plant content, an authenticated user probing for another user's data, a malicious or compromised supplier, an insider and the model itself making an honest mistake. Each needs a different amount of access to succeed.

### Authority

Write down what the running process can actually do, not what the prompt asks it to do. Include every tool, every credential in its environment, file and network access, and the identity each call uses. Then follow indirect authority. An agent that cannot deploy but can edit the pipeline definition that deploys has deployment authority. An agent that can send a message to another agent may borrow whatever that agent holds.

### Exits

An exit is anything that moves information to a place with a different audience. A send-email tool is the obvious one. Others are quieter:

- A search query or page fetch, where the address carries the payload.
- Links and remote images in rendered replies.
- Arguments sent to a third-party tool server.
- A comment, commit or file in a place others can read.
- Traces, error reports and the model provider, which receive the context by design.

### Combinations

Exfiltration through injection needs three things to meet: **private data, content an attacker can write and a way out**. Harm by action needs only two: attacker content and a tool that changes something. Accidents need even fewer, since a confused model with private data and an exit can leak with no attacker at all. [Prompt injection](../08-02-prompt-injection/README.md) covers the attack paths and the architectures that separate these ingredients.

The combination has to be checked across time as well as within one call. A run that reads a hostile page and writes a memory note, followed by a run that reads the note and holds customer data, joins the ingredients even though neither run had all of them.

```mermaid
flowchart TB
    subgraph outside["Attacker can write"]
        WEB["Web pages, email, tickets"]
    end
    subgraph private["Private assets"]
        DOC["Internal documents"]
    end
    subgraph agent["Agent context (steerable)"]
        M["Model"]
    end
    MEM["Memory and shared files"]
    PEP{"Enforcement point:<br/>recipient, host, scope"}
    OUT["Email, fetch, rendered links"]
    ACT["State-changing tools"]
    WEB -->|"untrusted"| M
    DOC -->|"private"| M
    M <-->|"carries influence across runs"| MEM
    M -->|"proposed call or reply"| PEP
    PEP -->|"permitted"| OUT
    PEP -->|"permitted"| ACT
    PEP -->|"allowed or refused"| LOG["Decision record"]
```

The only trustworthy line in this picture is the enforcement point, and only for the paths that really cross it.

### Choosing controls

Work down this order and stop as early as the product allows:

1. **Remove** the capability, the data or the exit.
2. **Constrain** it with a rule in code that does not depend on the model, such as a fixed recipient or a read-only role.
3. **Separate** the ingredients, so the part that reads hostile text cannot act.
4. **Gate** the action on a person who sees the exact operation.
5. **Detect** and respond.

Detectors, classifiers and prompt warnings belong to the last step. They lower how often something succeeds. They are heuristics, not security boundaries, and the model must stay acceptably safe on the run where they miss.

| Control | Stops | Does not stop |
|---|---|---|
| Removing a tool or data source | Harm that needs it | Indirect routes to the same effect through what remains |
| Scoping credentials to the user and task | Reaching data the task never needed | Misuse of data the task does need |
| Egress allowlist | Connections to unlisted destinations | Data sent through a listed destination, through DNS lookups if those are unrestricted, or through a link a person clicks |
| Argument rules (recipient, amount) | Values outside the rule | A wrong value inside it |
| Sandbox | Access beyond its boundary | Misuse of what is inside, or escape through a flaw |
| Quarantined reader | Hostile text reaching the planner | Wrong but valid values, and misleading free text shown to a person |
| Human approval | Actions the reviewer recognises as wrong | Plausible requests and tired reviewers |
| Injection detector | Some attempts in known styles | New, paraphrased or encoded ones, and some known ones |
| Audit and alerting | Damage continuing unnoticed, if someone responds | The first occurrence |

## Worked example

An assistant answers support staff questions. It can search internal runbooks, read the open ticket and post a reply on that ticket. The reply is visible to the customer.

```text
assets     runbook contents (some internal only), other customers' data, company voice
inputs     ticket text (customer writes it), runbooks (staff write them), system prompt
authority  search all runbooks, read one ticket, post a public reply
exits      the public reply, links inside it, traces sent to the model provider
combine    private data (runbooks) + attacker content (ticket) + exit (public reply)
```

All three ingredients meet. A customer could write a ticket that asks the assistant to quote the internal escalation runbook. The team compares options:

```text
remove      search only runbooks marked public            internal text is out of reach
gate        drafts go to staff, not to the customer           a person now stands on the exit
detect      scan replies for internal markers             catches literal copies only
```

They split the work. The assistant that posts replies searches only public runbooks. A second, staff-side mode may search everything, and its output is a draft that only a staff member can send. The staff draft view must not load remote images or other content from addresses in the draft, or the draft is an exit before anyone sends it. What remains is written down with an owner: a runbook can be wrongly marked public, a customer can still steer a public reply into being wrong or misleading, a staff member can send a draft containing internal text without noticing and the model provider still receives ticket text under the contract that covers it.

A crude automated check helps keep the threat model current as tools change:

```python
def findings(agent):
    private = [t.name for t in agent.tools if t.reads_private]
    hostile = [t.name for t in agent.tools if t.returns_untrusted]
    exits = [t.name for t in agent.tools if t.sends_out]
    writes = [t.name for t in agent.tools if t.changes_state]
    attacker_present = bool(hostile) or agent.input_is_untrusted
    result = []
    if private and attacker_present and exits:
        result.append(("exfiltration_path", private, hostile, exits))
    if attacker_present and writes:
        result.append(("steerable_action", hostile, writes))
    return result
```

It is only as good as the labels, and it ignores paths through memory, other agents and the rendered reply unless you model them as tools. Run it in the build so that adding a tool forces someone to look. An empty result is not proof of safety.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Model each agent as a whole | Catches combinations across tools | More work than reviewing tools one by one |
| Label inputs pessimistically | Fewer missed paths | Many findings to triage |
| Remove capabilities | Strongest and simplest guarantee | A less useful product |
| Split into narrow agents | Smaller authority each | Handoffs that can carry influence between them |
| Accept residual risk in writing | A clear owner and review point | An uncomfortable conversation |

Match the effort to the harm. A read-only summariser of public pages needs a short list. An agent that holds customer data and can send or pay needs the full pass, repeated whenever a tool, data source or audience changes.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Incident uses a path nobody listed | Exit or input omitted, often rendering, search or memory | Actual network and tool traffic against the model | Derive the inventory from the running system |
| Threat model approved, agent changed later | Threat model is a one-time document | Tool list today against the reviewed list | Re-review on tool, data or audience change |
| Every finding is "add a detector" | Controls chosen from the bottom of the list | Whether any finding removed or constrained something | Ask what holds when the detector misses |
| Control exists but did not apply | A second route around it | All paths to the asset | Enforce at the resource too |
| Low-risk agent caused high harm | Indirect authority ignored | What its outputs trigger downstream | Follow effects one system further |

## Build it yourself

Take an agent with a document search, a fetch tool and a notes store, all against fakes and synthetic data.

1. Write the five answers on one page before reading any code.
2. Log every outbound request and file write the running agent makes, then compare with your page.
3. Inject a failure: plant an instruction in a document that asks for a note to be saved, then run a second session that reads the note while holding a fake secret.
4. Apply one control from each step of the list and rerun.

Record which paths each control closes, which legitimate tasks it breaks and which paths stay open.

## Check your understanding

1. **What meets to allow exfiltration through injection?** Private data, attacker-written content and a way out.
2. **Why is memory part of the threat model?** It carries influence from a run that read hostile text into a run that holds authority.
3. **Why list indirect authority?** An agent can cause an effect through a system that acts on what the agent writes.
4. **Why is removal preferred over detection?** A missing capability does not depend on recognising an attack.
5. **What does an egress allowlist leave open?** Data sent through an allowed destination.
6. **Why include the model's own mistakes as an actor?** Several harms need no attacker.

## Related topics

- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)
- [Filesystem, network and credential scoping with resource quotas](../08-04-resource-scoping-quotas/README.md)
- [Delegated identity: acting for a user without borrowing all their power](../08-05-delegated-identity/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [Red-teaming agents and keeping every successful attack as a regression test](../08-08-red-teaming-agents/README.md)

## Further reading

- Saltzer and Schroeder, "The Protection of Information in Computer Systems", Proceedings of the IEEE, 1975.
- Adam Shostack, "Threat Modeling: Designing for Security", Wiley, 2014.
- OWASP Top 10 for Large Language Model Applications.
