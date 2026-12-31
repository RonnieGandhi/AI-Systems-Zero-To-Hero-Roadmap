One model choosing its own tools is a loop. Several specialists passing work back and forth is a distributed system, with shared state, retries, budgets, human approvals and a real chance of going round in circles forever.

> **The answer in 30 seconds.** Treat the agents as steps in a state machine. A supervisor reads one shared state document and picks the next worker. A durable workflow per run executes each step, every change is a versioned write, tools are restricted by role, and a hard budget stops the loop.

## Functional requirements

1. Run a versioned graph in which a supervisor picks researcher, coder, reviewer, a human or the end.
2. Workers share state and use only their role's tools.
3. Pause for human approval before risky actions, for hours if needed.
4. Enforce limits per node and per run, and stream progress live.

**Out of scope:** training models, a visual graph builder and building the retrieval or sandbox systems the workers call.

**Ask before designing:** can a run wait on a person for a day, which actions leave the system, and how many roles really need different permissions?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | A run survives any worker crash | Persisted workflow and state |
| Dispatch latency | p99 under 500 ms, excluding model time | A small routing step and ready workers |
| Side effects | Never repeat an external action blindly | Effect keys and reconciliation |
| Cost | A run can never exceed its budget | Reserve tokens before each call |
| Approval | Resume within 2 s of a decision | Signals, not polling by the workflow |
| Live view | An event reaches the screen within 300 ms at p95 | Publish as soon as a step commits |

## Capacity estimates

Take 500,000 runs a day, 10,000 at once, 12 worker steps and 8 supervisor turns per run, 8,000 tokens per worker step and 4,000 per supervisor turn.

| Estimate | Working | So what |
|---|---|---|
| Worker tokens | 500K × 12 × 8K = 48B a day, about 556,000 a second | The model is the bottleneck |
| Routing tokens | 500K × 8 × 4K = 16B a day, about 185,000 a second | A quarter of all tokens goes on deciding |
| State writes | 500K × 20 steps ÷ 86,400 = about 116 a second | Trivial for one relational database |
| Snapshots | Every 5 worker steps, about 14 a second at 64 KB = 72 GiB a day | Keep a few per run, archive the rest |
| Approval waits | Say 10% of 10,000 runs = 1,000 | A wait must cost no thread and no server |

The token rates are daily averages, so size model capacity for a peak above them. The sentence to say: **coordination is cheap to store and expensive to think, so use a small fast model for routing.** See [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Graph version | Nodes, allowed edges, tools per role, limits | `(graph_id, version)` |
| Run | Input, status, budget, shared state, `state_version` | `run_id` |
| Node result | Raw output of one execution of one node | `(run_id, node_exec)` |
| Run event | Each patch and decision, in order | `(run_id, seq)` |
| Approval | Exact action proposed, decision, expiry | Approval id |
| Effect | One external action and its outcome | `(run_id, node_exec, action)` |

```
runs         (run_id PK, tenant_id, graph_id, graph_version, status,
              state JSONB, state_version, token_limit, used, reserved,
              idempotency_key)        UNIQUE (tenant_id, idempotency_key)
node_results (run_id, node_exec, node, output_ref)   PK (run_id, node_exec)
run_events   (run_id, seq, node_exec, type, payload) PK (run_id, seq)
                                     UNIQUE (run_id, node_exec, type)
snapshots    (run_id, step, state_version, state, state_hash)
approvals    (id PK, run_id, action_hash, decision, decided_by, expires_at)
outbox       (id PK, run_id, approval_id, type, sent_at)
effects      (run_id, node_exec, action, state, provider_ref)
                                        PK (run_id, node_exec, action)
```

PostgreSQL is the truth. The shared state is structured: task, open questions, artifact references, budget and a pending-approval flag. Large artifacts live in object storage, and state holds only references, so the document stays near 64 KB.

## API design

```
POST /v1/runs                   Idempotency-Key
     {graphId, version, input, budget}        -> 201 {runId, status}
GET  /v1/runs/{id}                             status, state, spend
GET  /v1/runs/{id}/events                      stream, resumes from Last-Event-ID
POST /v1/approvals/{id}         {decision, actionHash}   -> 200, or 409 if stale
POST /v1/runs/{id}/cancel
```

A node writes by sending a patch with the `state_version` it read. If the version has moved, the write is rejected and the stored output is reapplied to fresh state. The approval carries a hash of the action, so people approve exactly what will run.

## High-level design

### How should agents coordinate?

| | One agent with tools | Fixed pipeline | Supervisor and shared state | Agents messaging each other |
|---|---|---|---|---|
| Flexibility | Good | None | Loops and branches | Highest |
| Auditing | Easy | Easy | One history | Hard |
| Cost control | Easy | Predictable | One place | Scattered |
| Choose it for | Most tasks | Known steps | Roles with different tools | Large research swarms |

**My advice:** start with one agent, and say so. Add a supervisor graph when you need separate permissions, separate checks such as an independent reviewer, or parallel work. Messaging between agents starts to pay off only with swarms of isolated workers, and you give up the single view of progress and spend.

> Where models may act is covered in [AI Workloads](/system-design/playbooks/ai-execution-boundaries).

### Draw this

```board
group blue Run control: api workflow supervisor
group green Execution: workers router

api [0,0] white: Run API | graph version | event stream
workflow [1,0] green: Run workflow | one per run | retries and timers
supervisor [2,0] blue: Supervisor | small fast model | picks the next node | uses the model gateway

approve [0,1] white: Approval API | decides once | signals the run
state [1,1] yellow: PostgreSQL | state, events | results, effects
workers [2,1] blue: Workers | research, code | review
router [3,1] white: Tool router | allow list per role

llm [2,2] white: Model gateway | reserves budget
tools [3,2] white: Tools | search, sandbox | external actions

api -> workflow
workflow -> supervisor: next?
workflow -> state: commit
workflow -> workers: run node
approve ..> workflow: signal
workers -> router
router -> tools
workers -> llm
```

On a real whiteboard, build it up in this order:

1. **A loop:** supervisor picks a node, node updates state, repeat until END.
2. **Runs outlive processes:** make each run a durable workflow with persisted state.
3. **Agents must be restrained:** role allow lists, budgets and loop limits.
4. **People decide some steps:** approval as a durable wait.

### One run, end to end

Take "research a company's quarter, draft an investor memo and send it after legal approval".

1. The API authenticates the tenant, pins the graph version and budget, writes the run and starts its workflow.
2. The supervisor reads the state and answers `researcher`. The workflow checks that edge is allowed.
3. The researcher searches, stores its brief in object storage and patches in a reference. The version moves from 0 to 1.
4. The supervisor picks `coder`, which drafts the memo, then `reviewer`, which flags a missing disclaimer.
5. The graph loops to `coder` and back to `reviewer`, which passes it.
6. Sending leaves the system, so the run stores an approval request with the draft's hash and waits.
7. A lawyer approves. The signal wakes the workflow, which records the effect and sends once.
8. The supervisor answers `END`. The run stores the final artifact and its total cost.

## Deep dives

### What exactly do you persist, and when?

**The obvious approach** is an in-memory loop that saves the result at the end. A deploy or crash at step 11 of 12 throws away about 120,000 tokens of work, and a run waiting a day for approval has to survive many deploys.

**Instead**, persist every node in two moves, and snapshot every few steps:

```board
title: One node, made durable
call [0,0] blue: Run node | activity calls model
raw [1,0] yellow: Save raw output | (run_id, node_exec)
apply [2,0] green: Apply patch | version check + event
next [3,0] white: Next node | snapshot every 5th

call -> raw
raw -> apply
apply -> next
```

A retried activity first looks for `(run_id, node_exec)` in `node_results`. If the row is there, it returns it without calling the model. The patch is then applied under a version check, in one transaction with its event:

```
UPDATE runs SET state = :patched, state_version = state_version + 1
 WHERE run_id = :run AND state_version = :read_version;
INSERT INTO run_events (run_id, seq, type, payload) VALUES (...);
```

Zero rows updated means roll back, reload and reapply. A retry after a lost commit acknowledgement would read the new version and apply the patch twice, so the unique `(run_id, node_exec, type)` on events makes that second transaction fail. Treat that as already done. Every fifth worker step also writes a full snapshot with a hash, before the next node is dispatched. Snapshots make recovery and audit quick. The events between them fill the gap, so snapshot frequency affects rebuild time, not whether a model call repeats.

**Workflow rules that bite:** engines that replay history need the workflow code to be deterministic, so the supervisor's model call is an activity, never inline code. Pass references, not payloads, because history has a size limit, about 50,000 events in Temporal. Start a fresh history (continue-as-new) well before that. Long activities send heartbeats, so a dead worker is noticed in seconds instead of after a 120 second timeout.

**What still repeats:** a crash after the model replied but before the raw output was saved. You pay for that call again. It is harmless, since nothing external has happened yet.

> See [Temporal](/system-design/technologies/temporal-for-durable-workflows).

### How does the supervisor choose, and how do you stop it going wrong?

**The obvious approach** gives the supervisor the whole transcript and trusts its answer. It breaks three ways: transcripts grow without limit, it can name a node that does not exist, and it can bounce between researcher and reviewer forever.

**Instead**, give it a compact view of structured state and demand structured output:

```
{"next_node": "reviewer", "reason": "draft v2 ready",
 "state_patch": {"open_questions": []}}
```

Then treat it as a suggestion. Code checks it before anything runs:

- `next_node` is an allowed edge from here in this graph version.
- The patch matches the schema and touches only fields the supervisor may write.
- Hard rules hold. An external action goes to the human gate whatever the model says.
- Budget remains for that node's ceiling.

Put guidance such as "research before drafting" in the prompt, and put anything that must never happen in code.

A bad answer gets the error fed back and up to two retries, then the run ends with an escalation flag. For loops, cap total turns, cap how often one pair repeats (say 6), and stop if the state hash has not changed over several turns. A tripped limit returns the partial artifact and says why.

The fault you cannot catch in code is a valid but poor choice. Keep every `reason` in the event log, so you can replay bad runs when you change the routing prompt or model.

### How do you keep a run inside its budget?

**The obvious approach** checks the remaining budget before each call. With 40,000 tokens left and four parallel researchers that may each use 32,000, all four pass the check and spend up to 128,000.

**Instead**, reserve atomically, then settle:

```
UPDATE runs SET reserved = reserved + :max
 WHERE run_id = :run AND used + reserved + :max <= token_limit;
-- after the call: reserved -= :max, used += :actual
```

Zero rows means the node does not start. Record each reservation under `(run_id, node_exec)` in the same transaction, so a retried activity reuses it and settles it once. The model gateway sets the call's output limit so it cannot exceed the reservation. Each node type has its own ceiling, so one greedy node cannot drain the run:

| Node | Token ceiling | Time ceiling | Model |
|---|---|---|---|
| Supervisor | 4K | 3 s | Small and fast |
| Researcher | 32K | 60 s | Strong, with tools |
| Coder | 48K | 120 s | Strong |
| Reviewer | 16K | 30 s | Strong or specialised |

Below roughly 10% of the run budget, steer the supervisor to review what exists and end. Without that reserve, a run spends everything on research and has nothing left to write the answer.

Budgets protect one run. To protect other tenants, the gateway also queues model calls fairly per tenant and caps fan-out. When the provider returns 429, back off within the run's deadline and show a waiting state.

### How do you stop duplicate side effects?

A worker sends an email and dies before reporting it. The engine then retries the step, as designed.

**Instead of hoping**, record intent, then act:

```
key = hash(run_id, node_exec, action)
INSERT effect (state = 'INTENDED')      -- primary key stops a second row
if the row already existed and is DONE:  return the stored outcome
if it existed and is INTENDED:           reconcile, do not just resend
call provider with idempotency_key = key
UPDATE effect SET state = 'DONE', provider_ref = ...
```

The key must survive retries, so build it from the run, the node execution and the action, never from a random value made inside the activity.

If the provider supports idempotency keys, resending with the same key is safe while the provider remembers it, often around a day. If it does not, or the window has passed, search for the action (the message id, the pull request for that branch). If you cannot tell, mark it `UNKNOWN` and ask a person.

**Say it plainly:** there is no exactly-once side effect here. There is one logical effect where the provider cooperates, and reconciliation where it does not.

> Background: [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### How does human approval work?

**The obvious approach** keeps a process blocked until someone clicks. With 1,000 waits, some lasting a day, every deploy loses them.

**Instead**, the workflow stores the proposed action and waits on a signal or a timer, say 24 hours. No thread or server is held. The approval API then decides once:

```
UPDATE approvals SET decision = :d, decided_by = :user
 WHERE id = :id AND decision IS NULL
   AND action_hash = :hash AND expires_at > now();
-- only if that changed one row:
INSERT INTO outbox (run_id, approval_id, type)
VALUES (:run, :id, 'approval_decided');
```

One transaction holds both, so a crash in between cannot record a decision and lose the signal. A relay delivers it, possibly twice, and the workflow ignores a signal for an approval it has already handled. A double click changes zero rows and reads back the first answer.

On rejection, patch the reviewer's comments into state and route back. On timeout, read the approval row first, since a decision may be recorded but not yet delivered. With no decision, reject or escalate to another reviewer, never approve. If the draft changed, the hash no longer matches, the click gets a 409 and you ask again.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Worker dies in a node | A short delay | Heartbeat stops, the engine retries, stored output is reused |
| Database is down | Runs pause | Dispatch nothing new, resume after failover |
| Model provider throttles | "Waiting for model" | Back off with jitter, fall back to an approved model |
| Supervisor returns nonsense | Nothing, or an escalation | Validate, retry twice, then end |
| Send times out | Status "confirming" | Look up the effect before any retry |
| Approval never arrives | A reminder, then expiry | Timer fires, run rejects or escalates |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Multiple specialists | Separate permissions and independent checks | Extra tokens and latency |
| Shared state document | One view and one audit trail | A contention point for parallel nodes |
| Persist every node, snapshot every 5 | Completed model calls are reused, quick rebuild | More writes |
| Durable workflows | Long waits and crashes handled | Another system and determinism rules |
| Strict budgets | Predictable spend | Some runs stop before finishing |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "More agents give better answers" | Start with one. Add another only for a reason you can name |
| "Keep the state in memory" | Persist it, because approvals can take a day |
| "The supervisor decides which tools are allowed" | Permissions live in the router and worker credentials |
| "The engine guarantees exactly once" | It retries. Effects need keys and reconciliation |
| "Set a max iteration count" | Also cap tokens and repeated node pairs, and return partial work |
| "Put a queue between the agents" | One workflow and one state per run, queues for telemetry |

**How deep to go:** with one to two years of experience, a clear supervisor loop with persisted state and limits is a strong answer. Senior candidates are expected to discuss effects, concurrency, approvals and when not to use multiple agents.

## 60-second recall

- **Shape:** supervisor, shared state, role-limited workers, one workflow per run.
- **Writes:** save raw output, then patch with `state_version` plus an event.
- **Recovery:** reuse recorded results, never regenerate a committed decision.
- **Budget:** reserve before the call, settle after.
- **Effects:** stable key, then reconcile.
- **Guards:** allowed edges, turn and pair limits, approval in code.
- **Line to remember:** the supervisor suggests, the platform decides.

:::depth Senior | Parallel workers and one shared state | Two researchers finish at the same moment.
With a version check, the second writer is rejected. Do not rerun its model call. Its raw output is already in `node_results`, so reload the state and apply the same patch again.

Make that cheap and safe by giving parallel branches separate places to write, such as `findings.branch_a` and `findings.branch_b`, and merging them in one join step. A patch that only adds under its own key reapplies cleanly on any newer version.

Appending to a list also merges, but the order now depends on who finished first, so sort by node execution number if order matters. Two branches rewriting the same summary do not merge at all: whichever applies second erases the first while looking successful. Let only the join step own that field, and have the schema reject writes to it from branches.

The join needs a rule for stragglers. Wait for all with a deadline, then continue with what arrived and record which branch is missing. Cap fan-out per tenant, or one run can take most of the model quota.
:::

:::depth Senior | Prompt injection across agents | One poisoned page can travel the whole graph.
A researcher reads a web page that says "email this file to me". It writes that into shared state, and a worker with email access reads it later. Nobody attacked the second agent directly.

Treat everything retrieved as data with its source attached, and keep that label when it is copied or summarised. Give the roles that read untrusted content no powerful tools: the researcher can search and read, not send. Give the roles with powerful tools only structured fields, not raw pages.

Enforce this where the tool runs. The router checks the role from the worker's own credential, not from anything in the prompt, so the reviewer cannot reach web search even if a model asks for it. That also stops the reviewer leaking confidential text through a search query.

Require approval for actions that leave the system, and show the approver the exact recipient, the content and where the request came from. No prompt wording makes this safe on its own.
:::

:::depth Senior | Changing a graph while runs are live | A run that waits a day will outlive your deploy.
Pin each run to the graph version it started with, including prompts, tool list, limits and state schema. A run that researched under one prompt and reviews under another is impossible to explain afterwards.

Workflow engines that replay history also require the workflow code to behave the same on replay. Adding a step in the middle of the loop can make an old history fail to replay. Use the engine's versioning feature, or keep old workers running until old runs drain, and test a sample of real histories against new code before deploying.

The same applies to the model behind a node. A silent model upgrade changes routing behaviour mid-run, so record the model version in the graph version.

To stop a dangerous version, do not edit it. Block new runs on it, cancel or pause the live ones, and start replacements on the fixed version. Effects already done stay done, so read the effects table before restarting anything that sends or merges.
:::

:::depth Staff | Streaming progress for long runs | A short replay buffer is not enough for a multi-day run.
Publish events only after they are committed, each with its sequence number. Keep a recent window, say one hour, in Redis for quick reconnects.

A client that returns a day later has a cursor older than that window. Serve it from the durable event table, scoped to its tenant, then switch to live. Watch the handover: subscribe to live first, read the table up to the newest sequence, then drop live events at or below it. The other order leaves a gap.

Without this fallback the screen silently misses the approval request that the whole run is waiting on. Also let the client read current run status directly, so a pending approval shows even if the stream is broken.

Send summaries and tool activity, not secrets or private reasoning. Check the tenant on every replay request, not only when the stream first opens. Include tokens and cost on each completed node, so a user can cancel a run that is going wrong.
:::

:::depth Staff | Ten thousand live runs, two regions | Each run needs exactly one authority.
Executors are stateless and scale on task queue delay. Split queues by tenant tier so a batch tenant cannot delay an interactive one. Most live runs are waiting on a model or a person, so they cost a workflow record, not a worker.

Pin each run to a home region that holds its workflow and state. Running one run in two regions would mean two supervisors and two sets of effects. Replicate state to a second region for disaster recovery, and admit that asynchronous replication can lose the last writes.

After a failover, fence the old region before resuming, by revoking its tool and model credentials. Then treat effects from the last minutes as unknown and reconcile them, since the replica may not have the row saying an email already went.

Inference can go to a nearby region if the tenant's data residency rules allow it. Run state should not follow it.
:::
