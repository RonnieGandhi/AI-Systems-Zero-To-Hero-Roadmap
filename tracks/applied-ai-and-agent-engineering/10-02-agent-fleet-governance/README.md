# Governing many agents: inventory, ownership, data handling and retirement

> Study notes · Applied AI & Agent Engineering · Chapter 10: Platforms and Reference Architectures. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A data incident starts with a question: which agents can read this customer table, and who answers for each? A year after the first launch there are dozens, some built by people who have since moved teams, one still running on a schedule that nobody reads. Governance is the ability to answer that question quickly and to act on the answer.

## Mental model

An agent is a non-human identity with behaviour. Like any identity it needs an owner, a purpose, a review date and a way to be switched off. Because it has behaviour, the thing you approved can change when a prompt, model or tool changes.

Two properties separate working governance from paperwork:

- **The record is derived from the running system** as far as possible, so it does not depend on someone remembering to update it.
- **Every entry has a lever.** If the record says an agent should not run, something technical stops it.

A policy document that nothing enforces describes intentions. It does not stop an agent.

## How it works

### Inventory

One record per agent, with a child record per released version:

```yaml
agent: billing-helper
owner_team: payments-support
accountable_person: role:support-engineering-lead
purpose: draft replies to invoice questions
risk_tier: 2
version: 12                       # prompt, model, tools and policy released together
tools: [invoices.read, tickets.draft]
data_classes: [customer_contact, billing]
model_providers: [provider-a]
data_stores: [traces, run_memory]
triggers: [user_session]
last_review: 2026-10-02
review_due: 2027-04-02
status: active
```

The record should answer: who owns it, which data it can reach, which tools can change things, which providers see its data and when it was last reviewed. Fill what you can from registration, gateway and credential records, and ask people only for what machines cannot know, such as purpose. A questionnaire goes stale.

Make registration the way to get anything useful. If the gateway issues no model access or tool credential to an unregistered agent, the [platform](../10-01-agent-platform/README.md) keeps the inventory complete for traffic that uses it. It does not see a script with a personal API key. Find those by reconciling provider invoices, issued credentials, network egress records and scheduled jobs against the inventory.

### Ownership

An owner is a team plus a named accountable role that can accept risk, fix defects and switch the agent off. Check regularly that both still exist. An agent with no owner is suspended after a stated notice period, not left running because nobody objects. Suspension of something people rely on needs a fallback, so record one for the higher tiers.

### Risk tiers

Tier by what the agent can do in the worst case, not by how it behaves on a good day.

| Tier | Typical authority | Before release | Review |
|---|---|---|---|
| 1 | Reads public or low-sensitivity data, no effects | Owner registers it | Yearly |
| 2 | Reads private data, or writes drafts a person sends | Threat model, evaluation results | Twice a year |
| 3 | Changes records or contacts outsiders within limits | Adds red-team results and a stop drill | Quarterly |
| 4 | Irreversible, financial or wide-reaching actions | Adds independent sign-off | Quarterly and on every release |

The intervals are examples to set for your organisation. Compute the tier from declared tools and data classes where possible, and let people raise it but not lower it without a recorded reason. Tiering misses harm that emerges from several agents together, such as a low-tier agent writing notes that a high-tier one acts on, so record those links and review the chain.

### Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Registered
    Registered --> Approved : risk review passed
    Approved --> Active : credentials enabled
    Active --> Suspended : incident or no owner
    Suspended --> Active : cleared
    Active --> Retiring : decommission
    Suspended --> Retiring : not restored
    Retiring --> Retired : absence verified
    Retired --> [*]
```

These states apply to one version. A model change, or one that widens tools, data or audience, creates a new version that starts at Registered and needs review, while the previous approved version keeps serving.

### Reviews that find something

Run a review on schedule and on triggers: a new tool or data class, a model change, a new audience, an incident or a supplier change. Bring evidence rather than opinions:

- scopes and tools granted but not used in the period, which are candidates for removal
- [reliability](../09-03-agent-reliability-targets/README.md) and evaluation results for the current version
- denials, approvals and overrides from [decision records](../08-06-tool-security-policy/README.md)
- whether the purpose still describes what people use it for

Unused does not always mean unneeded, for example a year-end operation. Remove with a way to restore.

### Data handling and retention

One conversation is copied into several places, each with its own readers and lifetime. List them per agent.

| Copy | Decide | Easy to forget |
|---|---|---|
| Model provider | What is sent, contractual retention, region | Retrieved documents go too, not only the user's words |
| Traces and logs | Content or metadata only, sampling, access | Error reports that embed payloads |
| Run state and checkpoints | Expiry after completion | Paused runs that never finish |
| Durable memory | What may be remembered, per-user deletion | Summaries derived from deleted text |
| Indexes and caches | Rebuild and invalidation after deletion | Embeddings of removed documents |
| Evaluation datasets | Consent, anonymisation, review date | Production samples copied by hand |
| Audit records | Fields kept, retention set by policy | Sensitive values in arguments |

Send the data class with the data, and let the label drive what may be stored and which providers may receive it. Redact before writing. Automated redaction is a heuristic and misses things, so it reduces exposure and does not replace access control or short retention. Deletion has to reach derived copies, and you should test it by searching for a planted synthetic record afterwards. Finding nothing is evidence, not proof, because a summary can paraphrase the record and a search covers only the stores you listed. [Data governance for inference](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md) covers residency and copies below the application. Legal duties need legal advice, which the design cannot settle.

### Switches

Provide them at three levels: one agent version, one agent and one tool across all agents. The enforcement point checks them on every effect. Revocation is only as fast as the longest token lifetime or cached policy decision, as worked out in [delegated identity](../08-05-delegated-identity/README.md), so choose those from how quickly you need to stop something. A switch stops new effects that pass through that point, not ones already sent or made by another route.

### Retirement

```mermaid
flowchart TB
    D["Decision to retire"] --> T["Stop triggers: schedules,<br/>webhooks, queue subscriptions"]
    T --> DR["Finish, cancel or hand over<br/>any open runs"]
    DR --> U{"Any effect with<br/>unknown outcome?"}
    U -->|"yes"| REC["Reconcile with the<br/>target system"]
    REC --> R
    U -->|"no"| R
    R["Revoke credentials, grants<br/>and tool registrations"]
    R --> DATA["Delete or retain data<br/>by class, keep audit record"]
    DATA --> V{"Probe: any call or<br/>credential still works?"}
    V -->|"yes"| R
    V -->|"no"| DONE["Mark retired"]
```

Order matters. Triggers stop first, or new runs arrive while old ones drain. Credentials are not revoked before open effects are reconciled unless an incident demands it, because reconciliation may need read access. In an incident, revoke at once and reconcile with an operator's identity. Tokens already issued can keep working until they expire, so probe again after the longest lifetime. Verify by attempting to use what should be gone, and tell the people who depended on the agent what replaces it.

### What each control does not stop

| Control | Stops | Does not stop |
|---|---|---|
| Mandatory registration at the gateway | Unregistered use of platform resources | Agents built outside the platform, or code reusing a registered agent's credential |
| Named owner | Nobody being answerable | An owner who does not look |
| Risk tiering | Equal scrutiny for unequal risk | A wrong classification, or harm across agents |
| Periodic review | Grants and purposes drifting for years | Harm between reviews |
| Retention limits | Old copies accumulating | Exposure while data is retained |
| Kill switch | New effects after someone acts | Effects already made, or routes that skip the enforcement point |
| Retirement probe | Known credentials and triggers surviving | Copies of data or keys you never recorded |

## Worked example

[SIMULATED] Assume 120 active agents: 70 in tier 1, 35 in tier 2, 13 in tier 3 and 2 in tier 4. Assume the review intervals above, review hours of 0.5, 2, 4 and 8 by tier, and ignore reviews triggered by changes.

```text
tier 1:  70 x 1 per year x 0.5 h =  35 h
tier 2:  35 x 2 per year x 2 h   = 140 h
tier 3:  13 x 4 per year x 4 h   = 208 h
tier 4:   2 x 4 per year x 8 h   =  64 h
total                            = 447 h per year, about 37 h per month
```

Tiers 3 and 4 are one agent in eight and more than half the hours. If everything were reviewed like tier 3, the total would be `120 x 4 x 4 = 1,920 h`, and reviews would turn into signatures. Generating the evidence automatically is what keeps each review short enough to be real.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Central registry and gateway | Complete view and one place to stop things | A critical dependency and a platform team |
| Federated team ownership | Knowledge close to the product | Uneven standards |
| Strict tiers with sign-off | Care where harm is largest | Slower releases, pressure to under-declare |
| Auto-suspend orphans | Fewer forgotten agents | Occasional disruption of something in use |
| Short retention | Less to leak or delete | Harder debugging and fewer evaluation samples |

Start with inventory, owners and a working switch. Add process by tier, and remove any step that has never changed a decision and protects against nothing you can name.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Old agents still hold credentials | No owner, no expiry | Last run and owner lookup | Expiring grants and automatic suspension |
| Scopes only ever grow | Additions without review | Scopes unused over a long period | Remove unused grants |
| Inventory disagrees with traffic | Filled by hand | Gateway identities against records | Derive from the running system |
| Retired agent acts again | Surviving schedule or copied credential | Triggers and issuance logs | Probe after revocation |
| Deleted data resurfaces | Derived copy missed | Memory, indexes, datasets | Trace lineage and rerun deletion |

## Build it yourself

Build a registry over three fake agents, with a gateway that reads it.

1. Refuse credentials to anything unregistered, expired or suspended.
2. Generate a review report that lists unused scopes.
3. Retire one agent while it has a paused run and a call that timed out.
4. Inject a failure: leave one scheduled trigger in place and create one agent that calls a fake provider directly.

Measure what your checks detect, how long a suspended agent can still act and which copies of a planted record survive deletion.

## Check your understanding

1. **Why derive the inventory from the running system?** Hand-filled records drift and then mislead during incidents.
2. **What should happen to an agent with no owner?** It is suspended after notice, with a fallback where people depend on it.
3. **What should set a risk tier?** The worst effect its authority allows.
4. **Why stop triggers before draining runs?** Otherwise new work keeps arriving.
5. **What does retirement leave in place on purpose?** The audit record, and any data a retention rule requires.
6. **What does a central gateway not see?** Agents that reach providers or systems by another route.

## Related topics

- [Delegated identity: acting for a user without borrowing all their power](../08-05-delegated-identity/README.md)
- [The agent platform: shared runtime, gateway, registry and supported paths](../10-01-agent-platform/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [Data governance, retention and residency for inference workloads](../../ai-infrastructure-and-llm-systems/07-05-data-governance/README.md)
- [Audit logging and usage attribution across tenants](../../ai-infrastructure-and-llm-systems/07-08-audit-and-attribution/README.md)

## Further reading

- NIST, Artificial Intelligence Risk Management Framework (AI RMF 1.0), 2023.
