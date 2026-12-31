You hand an agent a repository and a task, then walk away. It runs commands a language model wrote, for hours, on your infrastructure, with your tokens. It has to survive crashes without running the same command twice.

> **The answer in 30 seconds.** Run the agent loop in a durable workflow outside the sandbox. Give each session its own MicroVM for the code. Record every model reply and tool result, give each tool call a stable id with a receipt, and snapshot the workspace so an idle session can sleep and wake.

## Functional requirements

1. Submit a repository and a task, and get back changes, test results and optionally a pull request.
2. The agent reads and edits files and runs shell commands, tests and a browser.
3. Watch progress live, and cancel at any time.
4. Idle sessions pause and resume where they stopped, even days later.

**Out of scope:** training the model, the [IDE experience](/system-design/problems/109-ai-coding-assistant-cursor) and approving each step. Risky actions such as pushing to a protected branch need a permission granted up front.

**Ask before designing:** how long can a session run, what may the agent do without asking, and whose code is it: your own staff's or any paying tenant's?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Isolation | No access across tenants, ever | A VM per session and default-deny network |
| Recovery | An orchestrator crash loses no recorded progress and blindly repeats no side effect | Durable history and tool receipts |
| Start-up | Sandbox ready in under 2 s at p99 | A warm pool |
| Resume | Under 30 s at p99 | Workspace snapshots |
| Progress | Visible in the UI within 500 ms at p95 | A push stream fed from recorded events |
| Cost | Hard budget per session and tenant | Every model call reserved before it runs |

## Capacity estimates

Take 200,000 session starts a day, 20,000 running at once, 40 model turns per session, 12,000 tokens per turn and 4 GB per sandbox.

| Estimate | Working | So what |
|---|---|---|
| Sandbox memory | 20,000 × 4 GB = 80 TB | Idle VMs must be shut down, not parked |
| Daily tokens | 200K × 40 × 12K = 96 billion | Model spend is a first-class resource, meter it |
| Peak tokens | 20,000 × 0.5 turns a minute ÷ 60 = 167 turns a second, × 12K = 2M tokens a second | Provider rate limits will bite |
| Session length | 20,000 running ÷ 2.3 starts a second = 2.4 hours | Sessions outlive deploys and crashes |
| History writes | 167 turns a second × 3 events = 500 a second | An ordinary PostgreSQL workload |
| Snapshots | Say 30,000 newly paused sessions a month × 2 GB = 60 TB | Expire them, or storage grows without end |

The 0.5 turns a minute is an assumption for a busy peak. Say this aloud: **the model and the sandbox are the scarce resources, and the orchestration around them is small.** See [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Session | Task, repository, permissions, budget, status, owner epoch | `session_id`, also the workflow id |
| Event | Model reply, tool call, result, in order | `(session_id, seq)` |
| Tool receipt | Request hash, state, result, lease | `(session_id, tool_call_id)` |
| Snapshot | Encrypted disk, memory and manifest with hashes | Session and event sequence |
| Usage ledger | Tokens reserved and used | `(session_id, model_request_id)` |

PostgreSQL is the truth for sessions, events and receipts. Object storage holds anything large, and the row holds only a reference and a hash.

```
sessions  (id PK, tenant_id, status, owner_epoch, next_seq, budget, used, reserved,
           idempotency_key, request_hash)
          UNIQUE (tenant_id, idempotency_key)
events    (session_id, seq, type, payload_ref, created_at)
          PRIMARY KEY (session_id, seq)        -- two writers cannot both take seq 41
receipts  (session_id, tool_call_id, request_hash, state, owner_epoch,
           lease_until, result_ref)
          PRIMARY KEY (session_id, tool_call_id)
snapshots (id, session_id, seq_at, status, disk_hash, memory_hash, manifest_ref)
usage     (session_id, model_request_id, reserved, input, output, state)
          PRIMARY KEY (session_id, model_request_id)
```

The primary key on events is your cheapest safety net: two writers cannot both take one sequence number. Add the owner epoch check on every append, and a replaced worker is stopped instead of quietly forking history.

## API design

```
POST /v1/sessions              Idempotency-Key
     {repo, task, permissions, budget}      -> 201 {sessionId, status}
GET  /v1/sessions/{id}                      current status and last seq
GET  /v1/sessions/{id}/events               SSE, resumes from Last-Event-ID
POST /v1/sessions/{id}/cancel               -> 202 CANCEL_REQUESTED
POST /v1/sessions/{id}/resume

Internal: orchestrator -> sandbox sidecar
invoke {sessionId, toolCallId, requestHash, ownerEpoch, tool, args, limits}
```

- Creating with the same key and the same body returns the same session. The same key with a different body is an error.
- The tenant comes from the access token, never from the request body. Requested permissions can narrow tenant policy, never widen it.
- The event `id` is the session sequence number, so a reconnecting browser asks for everything after it. The stream reports actions, diffs and summaries, not the model's private reasoning or secrets.

## High-level design

### Where does the agent loop run?

| | Inside the sandbox | Outside, in an orchestrator |
|---|---|---|
| Simplicity | Like a local CLI | Two parts to coordinate |
| Sandbox dies | Session state dies with it | Start another and continue |
| Model credentials and budget | Within reach of untrusted code | Out of its reach |
| Idle session | VM stays alive | VM can be shut down |

**My advice:** outside. The sandbox is the hands and holds nothing you cannot afford to lose or leak. The orchestrator is the brain and owns state, permissions and spend. Run the loop inside the VM only for a single-user tool where the machine and the credentials belong to the same person.

> The boundary is discussed in [AI Workloads](/system-design/playbooks/ai-execution-boundaries).

### Draw this

```board
group blue Control side: api workflow model db
group green Sandbox: pool sandbox proxy

api [0,0] white: Session API | auth, quota | event stream
workflow [1,0] green: Orchestrator | one workflow per session | agent loop, permission check
sandbox [2,0] blue: MicroVM | shell, files, browser | tool sidecar
proxy [3,0] white: Egress proxy | allow list, repo scope | adds git credentials
pool [2,1] white: Warm pool | booted, empty VMs

model [0,1] white: Model gateway | keys, budgets | records replies
db [1,1] yellow: PostgreSQL | events, receipts
snaps [2,2] yellow: Object storage | snapshots, large output
remote [3,2] white: Git host | branches, pull requests

api -> workflow: start
workflow -> sandbox
sandbox -> proxy
proxy -> remote
pool -> sandbox: assign
workflow -> model
workflow -> db: append
sandbox ..> snaps: snapshot
```

On a real whiteboard, build it up in this order:

1. **The loop:** ask the model, run its tool call, feed back the result.
2. **The code is untrusted:** move execution into a VM per session behind an egress proxy.
3. **Things crash:** append events and receipts, and run the loop as a durable workflow.
4. **Sessions are long and costly:** snapshot idle workspaces and meter every model call.

### One task, end to end

1. A user submits "fix the flaky login test and open a pull request". The API checks quota, writes the session and starts a workflow with the session id.
2. The workflow takes a booted VM from the warm pool and clones the repository through the proxy.
3. It builds the prompt, reserves tokens and calls the model through the gateway.
4. It saves the reply and a `PENDING` receipt for each tool call in one transaction. Only then does anything run.
5. It checks the call against the session's permissions, claims the receipt and sends it to the sidecar, which runs `npm test`.
6. The sidecar returns capped output. The full log goes to object storage, the result event is appended and the UI streams it.
7. Steps 3 to 6 repeat until the tests pass. The agent pushes a branch and opens a pull request.
8. The workflow marks the session completed, settles the tokens and destroys the VM.

## Deep dives

### How do you recover without running a command twice?

**The obvious approach** is to restart the loop from the history and carry on. It breaks in the gap between doing something and recording it. If the worker dies after `git push` but before saving the result, a restart pushes again, or opens a second pull request. At 20,000 live sessions, every deploy of the orchestrator hits that gap somewhere.

**Instead**, record intent before acting. A receipt exists before the command does, and a worker must claim it:

```
UPDATE receipts
   SET state = 'STARTED', owner_epoch = :epoch,
       lease_until = now() + interval '30 seconds'
 WHERE session_id = :s AND tool_call_id = :call
   AND state = 'PENDING';
```

One row changed means you may dispatch. Zero means someone got there first, so read the state and act on it. The sidecar cannot reach the database, so the orchestrator extends the lease while the sidecar reports the process alive. The sidecar also keeps its own table of call ids, so a repeated `invoke` on a live VM returns the running or finished job.

```board
title: Life of a tool call
pending [0,0] white: PENDING | saved with the reply
started [1,0] blue: STARTED | claimed, lease running
done [2,0] green: COMPLETED | replay the result
failed [2,1] yellow: FAILED | replay the failure
unknown [1,1] red: UNKNOWN | lease expired, go look

pending -> started
started -> done
started -> failed
started !> unknown
unknown -> done: found it happened
```

`UNKNOWN` is settled by looking at the world, and the method depends on the tool:

| Call | How you find out | If you cannot |
|---|---|---|
| Read, search, run tests | No need | Run it again |
| Write a whole file | Compare the hash on disk | Write it again |
| `git push` of commit X | Read the remote branch head | Pushing the same commit again is harmless |
| Open a pull request | Search by source branch | Create it only if none exists |
| Deploy, send email | Provider lookup by your request key | Stop and ask a person |

Model calls follow the same rule. On restart the workflow replays recorded replies instead of asking again, because the model might answer differently and the history would no longer match the filesystem.

**Be precise:** a durable workflow retries activities **at least once**. It does not make a shell command or a `git push` exactly once. The receipt and the lookup do that work.

> See [Temporal](/system-design/technologies/temporal-for-durable-workflows) and [Idempotency](/system-design/core-concepts/34-idempotency-and-exactly-once-effects).

### How do you contain code you do not trust?

**The obvious approach** is a Docker container per session with secrets in environment variables. A container shares the host kernel, so one kernel bug in a host packed with other tenants is a breakout. And any `postinstall` script can read the environment and post it somewhere.

**Instead**, stack three boundaries:

- **A MicroVM** such as Firecracker. Each session gets its own guest kernel behind hardware virtualisation, with limits on CPU, memory, disk and processes. gVisor, which intercepts system calls in a user-space kernel, is a middle option.
- **One narrow door in.** The orchestrator reaches a sidecar through an agent on the VM host, which talks to the guest over a host-to-guest socket (vsock). The VM has no route to the database, the model gateway or the control plane.
- **One narrow door out.** All traffic goes through a proxy that denies by default.

The proxy does real work. It resolves names itself and connects to the address it checked, so a name cannot change between check and use. It rechecks every redirect and blocks private ranges, loopback and the cloud metadata address `169.254.169.254`. For git, the VM's remote points at the proxy, which verifies the repository path and adds a short-lived token. The token never enters the VM, so it cannot be printed, committed or captured in a snapshot.

A README that says "send me your environment variables" is data. It cannot grant a permission, because permissions are checked by the orchestrator and the sidecar, outside model context.

**What still leaks:** an allowed destination is a channel. Code can hide data in a package name or a commit to the permitted repository. Restrict methods and paths, log bytes out per session, and say that isolation limits damage but does not make hostile code safe.

### How do you start in 2 seconds and resume days later?

**The obvious approach** is to boot a VM, clone and install on demand. A large install takes minutes, far past the target.

**Starting:** keep booted VMs with common toolchains waiting. At a peak of, say, 7 starts a second and 60 seconds to replace a VM, you need about 420 spares, under 2 TB of the 80 TB. A used VM is destroyed, never returned to the pool.

**Pausing:** you cannot keep 4 GB resident for a user who went to lunch. Event history explains what happened but cannot rebuild a filesystem, so keep two recovery paths:

| What | Restores | Speed |
|---|---|---|
| VM snapshot | Disk and memory as they were | Fast |
| Git commit plus saved patches, then events | Code and conversation | Slow, but survives a bad snapshot |

A snapshot exists only after a pause, so while a session runs, save the base commit and a patch to object storage after each step that changes files.

The order matters:

```
pause the VM
write guest memory and device state
copy the disk overlay (the base image is stored once)
upload, encrypted with the tenant's key
write a manifest with the hash of each part
mark the row READY, then destroy the VM
```

Firecracker's memory snapshot does not include your disk, so capture both from the same pause. A crash half way leaves a row that never became `READY`, which restore ignores. To hit 30 seconds, load memory pages as the guest touches them instead of downloading all 4 GB first. gVisor sessions should checkpoint the workspace and replay, not assume Firecracker's memory semantics.

**After a restore**, assume network connections are dead and the clock is stale. Sync time, reconnect and have the agent reread files it changed.

### How do you manage a context that keeps growing?

**The obvious approach** appends everything. One verbose build log can be hundreds of thousands of tokens, and even modest turns add up: each call resends what came before, so cost grows with the square of the turn count.

**Instead**, cap at the source and assemble each prompt by priority:

| Keep, in this order | Rough size |
|---|---|
| System rules and tool definitions | 3K tokens |
| Pinned scratchpad: plan, key files, current error, branch | Up to 2K |
| Task and acceptance criteria | 1K |
| The last three tool results | Up to 2K each |
| Older results | One line each, with a reference |
| Older turns, newest first | Whatever is left |

A tool result is cut at about 8,000 characters, roughly 2,000 tokens. The full output sits in object storage and the agent reads ranges of it, as it reads files 500 lines at a time. When the prompt is too big, a small cheap model folds old turns into the scratchpad. Do that rarely and keep the front of the prompt byte for byte the same, so provider prompt caching keeps working.

**The trap:** an agent repeating the same failing test will spend the whole budget. Hash each tool call with its arguments and compare results. After five identical ones, inject a note to change approach, and after three such notes stop with a handoff summary.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Orchestrator worker dies | A short pause | Another replays history and checks receipts |
| Sandbox host dies | "Restoring workspace" | Restore the newer of the last `READY` snapshot or saved patch, then reconcile later receipts |
| Snapshot fails its hash check | A slower resume | Older snapshot, or commit plus patches |
| Model provider throttles or is down | "Waiting for model" | Back off with jitter, fall back only to a model the tenant allows, release the VM if long |
| Event store is down | The session pauses | Do not act without recording. Resume after failover |
| Command runs out of memory | An error in the transcript | Return it to the model, retry with a bigger VM within budget |

After a restore the filesystem may be older than the history says. Tell the agent that, so it checks rather than trusts.

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| MicroVM per session | Strong isolation | Density and start-up time |
| Warm pool | Fast starts | Paying for idle machines |
| Loop outside the sandbox | Recoverable and controllable | A network hop per tool call |
| Snapshots | Fast resume | Storage and secret capture risk |
| No per-step approval | Real autonomy | Permissions and budgets must be right up front |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Run it in Docker on a shared host" | Name the threat, then choose a VM boundary |
| "If it crashes, restart the agent" | Replay recorded replies and check receipts first |
| "Temporal gives exactly-once" | Activities retry. Effects need their own dedup or lookup |
| "Tell the model not to touch secrets" | Do not put them where the code can read them |
| "Keep the whole history in the prompt" | Pin the plan, cap output, fetch details on demand |
| "A snapshot is the source of truth" | The event log is. A snapshot is a shortcut |

**How deep to go:** with one to two years of experience, the loop, sandbox isolation and persisted history are a strong answer. Senior candidates are expected to handle unknown tool outcomes, egress, resume and cost.

## 60-second recall

- **Shape:** durable orchestrator outside, one MicroVM per session.
- **History:** model replies and tool results are recorded and replayed.
- **Receipts:** pending, started, completed, failed, unknown.
- **Network:** default deny, git credentials added at the proxy.
- **Resume:** snapshot first, git plus events as the fallback.
- **Context:** pinned scratchpad, capped output, loop detection.
- **Line to remember:** unknown means look, not rerun.

:::depth Senior | Cancelling in the middle of a command | "Cancelled" must not mean "maybe still running".
Store the cancel request durably first. From then on the orchestrator starts no new model or tool calls, even if it crashes and another worker takes over. A second cancel returns the same state.

For the running command, ask the sidecar to signal the whole process group, not only the shell, because `npm test` leaves children behind. Wait a few seconds, then force it. If you cannot confirm it stopped, destroy the VM. Its local effects disappear, but external ones may not.

So resolve anything `UNKNOWN` before reporting `CANCELLED`, and tell the user what did happen: "branch pushed, pull request not created". Say the branch name so they can delete it.

Settle the token reservation for the in-flight model call too. The provider may bill for tokens generated before you hung up, so record actual usage when you learn it. Otherwise cancelled sessions either leak reserved budget or spend money nobody counted.
:::

:::depth Senior | Only one owner per session | A stale worker must not turn an old decision into a command.
A workflow engine gives one logical owner per session, but a paused worker can wake up late after its task was given to someone else.

Keep an `owner_epoch` on the session row and increase it on every takeover. Each append checks it:

`UPDATE sessions SET next_seq = next_seq + 1 WHERE id = :s AND owner_epoch = :epoch`

Run that in the same transaction as the event insert. Zero rows means you have been replaced, so stop.

The database is only half. Every `invoke` also carries the epoch, and the sidecar remembers the highest it has seen and refuses anything lower. That matters most, because the sidecar is where a stale decision turns into a real command. A lease alone cannot do this: the old worker may believe its lease is still valid.

Without the check, two workers can both think they are running turn 17, and the history no longer matches the filesystem.
:::

:::depth Senior | Budgets that hold under parallel calls | Check before spending, not after.
Reserve input tokens plus the maximum output before each call, in one conditional update:

`UPDATE sessions SET reserved = reserved + :max WHERE id = :s AND used + reserved + :max <= budget`

Set the provider's output limit to the output share of the reservation, then settle with real usage. A check without a reservation lets ten parallel calls all pass. With 100,000 tokens left and calls that may take 30,000 each, a plain check admits all ten and spends up to 300,000. Reservation admits three.

Do the same one level up for the tenant's daily limit, or many small sessions overrun it together.

Keep two clocks. An **active time** budget can exclude waiting for a rate-limited provider. A **hard session deadline** must not, or a session can wait forever.

When the budget runs low, have the agent write a summary and commit its work before stopping. Reserve a slice for that final turn from the start.
:::

:::depth Staff | Restoring a memory snapshot is not a reboot | The guest wakes believing no time has passed.
A restored VM resumes mid-instruction. Its clock is behind, its TCP connections point at peers that gave up, and any token cached in memory may have expired. Tools fail with confusing certificate and timeout errors unless the sidecar resyncs time and drops connection pools first.

Cloning is worse. If two VMs start from one snapshot, they share random number generator state, so they can produce the same "unique" ids and keys. Never boot two live sessions from one memory image that has run tenant code. If you fill the warm pool from a snapshot, reseed randomness after each restore.

Memory also holds secrets the code loaded itself, such as a test database password. Scrubbing files does not remove them from a memory image. Encrypt per tenant, expire snapshots on a schedule, and rotate anything you issued before resuming. If policy forbids secrets at rest, snapshot only the disk and accept the slower resume.
:::

:::depth Staff | Moving a session to another region | State moves only as far as it was copied.
Give each session a home region that owns all writes. Copy events, receipts and snapshots across asynchronously, and be honest that the last few seconds can be missing after a regional loss.

The copy lag is your recovery point, so measure it and state it. Before resuming elsewhere, fence the old region so it cannot continue if it comes back: raise the epoch in a store both sides respect, and revoke the session's credentials at the git host and the model gateway. Revocation matters because a cut-off region cannot read your new epoch.

Then treat recent external actions as unknown. A push may have happened in the lost seconds with no receipt on your side, so list the agent's branches and pull requests before doing anything that changes them.

Data residency can forbid the move altogether, so check the tenant's rules before copying anything.

Running every session active in two regions is not worth it. It puts a cross-region commit on every turn to protect against a rare event.
:::
