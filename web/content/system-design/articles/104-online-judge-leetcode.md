An online judge runs code written by strangers on your machines, thousands of times a second during a contest. The web part is easy. The interview is about containing hostile code and absorbing the burst.

> **The answer in 30 seconds.** Save the submission, queue it and return immediately. A worker runs it against all hidden tests inside a disposable microVM with hard limits and no network. A trusted process outside compares the output, stores the verdict and streams progress to the browser.

## Functional requirements

1. Browse problems and submit code in several languages.
2. Run it against hidden tests and return a verdict: accepted, wrong answer, time or memory limit, compile or runtime error.
3. Show live progress.
4. Rank users in contests.

**Out of scope:** the editor, discussions and plagiarism detection. Offer the last as a follow-up.

**Ask before designing:** how many submissions at the worst moment of a contest, which languages, and is a few seconds of queueing acceptable?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Isolation | No escape, no peeking at tests or other users | A strong sandbox per submission |
| Accept latency | p99 under 200 ms | Judge asynchronously |
| Queue wait | p99 under 5 seconds in a contest | Capacity warmed before it starts |
| Fairness | The same code gets the same verdict | Fixed runtimes and CPU limits |
| Durability | An accepted submission is never lost | Commit before replying |

## Capacity estimates

Take 1 million daily users, two submissions each, a contest peak of 1,600 a second and 2 seconds of execution per submission.

| Estimate | Working | So what |
|---|---|---|
| Average rate | 2 million ÷ 86,400 = 23 a second | The peak is about 70 times higher |
| Busy sandboxes | 1,600 × 2 s = 3,200 | Plus compile and boot time, plan near 4,500 |
| Judge hosts | 4,500 one-core slots ÷ 60 usable cores | About 75 large machines, warm before the start |
| Status polling | 100,000 clients × 2 a second = 200,000 reads/s | Push updates instead |
| Submission records | 2 million × 2 KB × 365 = about 1.5 TB a year | Metadata only, source and tests are extra |

The sentence to say aloud: **execution slots are the scarce resource, and they are sized for the contest, not the average.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Problem version | Statement, tests, limits, runtime image | Problem id + version, never edited |
| Submission | User, code address, versions, status, verdict | Submission id, the truth |
| Outbox row | A job waiting to be published | Written with the submission |
| Attempt | Which delivery is judging, and since when | Submission id + attempt number |
| Leaderboard | Contest ranking | Redis sorted set, rebuilt from submissions |

```
problem_versions (problem_id, version, time_limit_ms, memory_limit_kb,
                  test_manifest_hash)             never updated in place
submissions      (id PK, user_id, contest_id, problem_id, problem_version,
                  language, image_digest, code_url, code_hash,
                  idempotency_key, request_hash, received_at,
                  status, attempt, verdict, runtime_ms, memory_kb)
                  UNIQUE (user_id, idempotency_key)
                  INDEX  (contest_id, user_id, received_at)
outbox           (submission_id, payload, published_at)
```

Source and test files live in private object storage. The database holds addresses and hashes, and queue messages carry those, never the bytes.

## API design

```
POST /v1/submissions        Idempotency-Key
     {problem_id, language, code, contest_id}   -> 202 {submission_id}
GET  /v1/submissions/{id}
GET  /v1/submissions/{id}/events     text/event-stream, Last-Event-ID
GET  /v1/problems/{id}
GET  /v1/contests/{id}/leaderboard
```

The same key with the same body returns the first submission. The same key with different code is rejected. The server binds the problem version and receive time, never the client. Over a per-user rate limit, answer 429.

## High-level design

### What do you run the code in?

| | Plain container | gVisor | MicroVM (Firecracker) |
|---|---|---|---|
| Kernel the code talks to | The host's | A user-space stand-in | Its own guest kernel |
| Start cost | Lowest | Low | Around a hundred milliseconds |
| A kernel bug means | The host is exposed | Much smaller surface | The attacker still faces the hypervisor |

**My advice:** a microVM per submission, started from a warm snapshot, then destroyed. A plain container shares the host kernel, which is too thin a wall for code you know may be hostile. gVisor is a fair second choice where you cannot run VMs. Neither is absolute, so keep the limits inside and around them.

> The same boundary thinking appears in [AI Workloads](/system-design/playbooks/ai-execution-boundaries).

### Draw this

```board
group blue Accept: client api db queue
group green Judge: workers vm

client [0,0] white: Browser | submits and listens
api [1,0] white: API | validates | replies 202
db [2,0] yellow: Submissions DB | submission + outbox | one transaction
queue [3,0] purple: Job queue | fair per user | ack after result saved
workers [3,1] blue: Judge workers | trusted runner | compares output
vm [3,2] red: MicroVM | no network, hard limits | destroyed after use
tests [2,2] yellow: Private test store | inputs and expected output
result [2,1] green: Result service | accepts current attempt
sse [1,1] white: Progress stream | server-sent events
board [1,2] yellow: Leaderboard | Redis sorted set

client -> api
api -> db
db ..> queue
queue -> workers
workers -> vm
workers -> tests
workers -> result
result -> db
result ..> sse
sse ..> client
result ..> board
```

Build it up in this order:

1. **Save and queue:** the API never executes anything.
2. **Judge:** workers pull jobs and run them in a sandbox.
3. **Report:** save the verdict, then push it to the browser.
4. **Contest:** pre-warm workers, share capacity fairly, add the leaderboard.

### One submission, end to end

1. The API stores the source file, then writes the submission and an outbox row in one transaction. It returns 202.
2. A relay publishes the job. A worker takes it but does not acknowledge it yet.
3. The worker claims an attempt number, fetches the source and tests, and starts a fresh microVM.
4. It compiles, then runs the cases one by one, sending progress as it goes.
5. The result service saves the verdict, only for the current attempt.
6. The worker acknowledges the job and destroys the VM.
7. The browser receives the final event, and the leaderboard updates.

## Deep dives

### How do you contain hostile code?

**The obvious approach** runs the program as a child process with a timeout. It breaks on the first hostile user: a fork bomb survives the parent, a loop that prints fills your disk, and the process can read your files and use your network.

Assume it will try all of these.

| Attack | Defence |
|---|---|
| Infinite loop | CPU time limit, plus a wall-clock limit for code that sleeps |
| Fork bomb | A cap on process count |
| Memory or disk hog | Memory limit, no swap, a small writable disk |
| Printing forever | Cap output and kill on overflow |
| Calling home or reading cloud credentials | No network device at all |
| Reading the answers | Expected output never enters the sandbox |

Inside the VM, a small agent starts the program as an unprivileged user in its own control group:

```
memory.max = 256M     memory.swap.max = 0     pids.max = 64
cpu time   = read from cpu.stat, kill above the limit
read-only root, one small writable /tmp, syscall filter
```

The supervisor on the **host** talks to the agent over a virtual socket, owns the wall clock and destroys the whole VM when it runs out. Anything the code can reach, it can tamper with, so the verdict is decided outside.

**What fails next** is fairness. A busy host slows a correct solution into "time limit exceeded". Judge by CPU time, pin one slot to one core, use one machine type, and give slower languages a multiplier.

### One sandbox per test case, or per submission?

**The obvious approach** is a fresh VM for every case. It is clean, but 150 cases at 100 ms of start each is 15 seconds of pure overhead.

**Instead**, use **one VM per submission** and a **new process per case**:

```
for case in tests:                      # held by the runner, outside
    send case.input into the VM
    agent runs the program in a new control group, returns capped output
    agent kills the group and wipes /tmp
    if compare(output, case.expected) fails: stop, report
```

The catch: an earlier case can leave something behind to help a later one, such as a file with computed answers or a background process. Killing the control group is what matters, because a process can leave its process group with `setsid` but not its control group. Wipe every writable path, including shared memory. Compile once, keep the binary read-only.

Stop at the first failure if the contest rules allow. It saves most of the cost of wrong submissions.

**What fails next:** code that attacks the guest kernel and takes over the agent. It can then lie about output or timing, but it has only its own submission's VM, and the expected answers were never inside.

### What happens when a worker dies?

**The obvious approach** takes the job off the queue, then judges it. A crash loses it, and the user sees "pending" for ever.

**Instead**, acknowledge only **after** the result is saved, so the job comes back and another worker judges it. Running it twice is safe: no side effects leave the sandbox. While judging, the worker keeps extending its claim on the message.

The danger is the first worker waking up and reporting late. Each delivery takes a higher attempt number, and writes are conditional:

```sql
-- on claim
UPDATE submissions SET attempt = attempt + 1, status = 'RUNNING'
 WHERE id = :id AND verdict IS NULL RETURNING attempt;
-- on finish
UPDATE submissions SET verdict = :verdict, status = 'DONE'
 WHERE id = :id AND attempt = :attempt AND verdict IS NULL;
```

If the claim returns nothing, the job is already judged: acknowledge and move on.

```diagram
time  worker A                          worker B
  1   claims the job, attempt = 1
  2   freezes, stops extending claim
  3                                     job redelivered, attempt = 2
  4   wakes, finishes with attempt 1
      -> 0 rows, result dropped
  5                                     finishes with attempt 2 -> saved
```

Note that the older worker finished **first** here and still lost. That is fine: the newer delivery will produce a verdict, and one rule is easier to trust than comparing who seems more plausible. Progress events carry the attempt number too, so the browser ignores a stale "running case 12".

**What fails next** is a submission that crashes every worker that touches it. After, say, three attempts, mark it as a system error, set it aside and alert, or it circulates for ever and eats capacity.

I would use a queue with per-message acknowledgement. Kafka works, but jobs finish out of order, and one slow submission holds back the committed offset of its partition.

> Compare in [Message Queues](/system-design/core-concepts/17-message-queues-fundamentals).

### How do you survive the first five minutes of a contest?

**The obvious approach** autoscales on queue length. Cloud machines take minutes to appear, and the contest's first rush is over by then.

**Instead**, you know when contests start, so **scale before the start time**. Then protect fairness:

- Allow each user one or two jobs running at once, so one person resubmitting cannot starve others.
- Keep separate lanes: contest first, then "run my sample", then practice and rejudges.
- Show the queue position. Waiting is acceptable, silence is not.
- When the queue passes a limit, refuse new work with 429 rather than grow without end.

Do the sum for a shortfall. If arrivals exceed capacity by 200 a second for one minute, 12,000 jobs are waiting, which is 7.5 seconds of work for a fleet that finishes 1,600 a second, and your 5 second target is already gone. Keep headroom.

Pre-warmed machines also need pre-warmed **sandboxes**. Keep a pool of booted VMs per popular language, refill it in the background, and fall back to a slower cold start for rare languages. Guess the mix from past contests, because a pool full of Java VMs does not help a queue of Python.

Problem statements go through a CDN, so an assumed 16,000 reads a second (ten per submission) never reach the database.

> See [Backpressure](/system-design/core-concepts/37-backpressure-and-load-shedding).

### How does the leaderboard stay fair?

**The obvious approach** adds points when a verdict arrives. A repeated result counts twice, and a verdict that arrives out of order gets the penalty wrong.

**Instead**, rank by problems solved, then by penalty time, packed into one [sorted set](/system-design/problems/95-leaderboard-system) score such as `solved × 1,000,000,000 − penalty_seconds`.

On each final verdict, **recompute that user's score** from their submissions in the database and replace the value. Compute penalty from **when the API received the submission**, not when judging finished, or a user loses points because your queue was long. Apply one user's recomputes in order, so an older result cannot overwrite a newer one. Trigger them from an outbox row committed with the verdict, or a crash after the save leaves the board stale. If Redis is lost, rebuild from the database.

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Queue down | Submissions stay "queued" | The outbox holds jobs and publishes later |
| Worker or host dies | A longer wait | Redelivery with a new attempt |
| Spot machine reclaimed | A longer wait | Stop taking jobs, let the rest redeliver |
| VM fails to start | A longer wait | Retry elsewhere, drain that host |
| Progress stream drops | A frozen progress bar | Reconnect, or read the status |
| Redis lost | Leaderboard missing | Rebuild from submissions |
| Wrong test case | Unfair verdicts | New problem version, rejudge |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Asynchronous judging | The site stays up under bursts | A visible wait |
| MicroVM per submission | A strong wall between users | Boot cost and a harder platform |
| One VM for all cases | Far less overhead | Careful cleanup between cases |
| Server-sent events | Simple one-way push | Reconnect and replay to handle |
| Pre-warmed capacity | Short queues at the start | Paying for idle machines |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Run it in Docker" | Name the shared kernel risk and the limits you add |
| "The API executes the code and returns the result" | Persist, queue, return 202 |
| "We set a timeout" | CPU time, wall clock, memory, processes, output, network |
| "Autoscale on queue length" | Warm up before a scheduled contest |
| "The worker updates the status" | Reject results from stale attempts |

**How deep to go:** with one to two years of experience, asynchronous judging with a limited sandbox is a strong answer. Senior candidates are expected to discuss the isolation boundary, test leakage and contest fairness.

## 60-second recall

- **Flow:** save, queue, judge, save verdict, push.
- **Sandbox:** microVM, no network, limits enforced from outside, destroyed after.
- **Tests:** expected output stays with the trusted runner.
- **Numbers:** 1,600 a second × 2 seconds = 3,200 busy slots.
- **Crash:** redeliver, and only the current attempt counts.
- **Contest:** pre-warm, fair queue, rank by receive time.
- **Line to remember:** the API never runs user code.

:::depth Senior | Making verdicts reproducible | The same code should pass tomorrow.
Each submission records the exact problem version, test set, limits and runtime image digest it was judged with. Editing a problem creates a new version and leaves old verdicts explainable.

When a test case turns out to be wrong, rejudge: copy the old verdict to history, clear it and set the new version, so the same claim and finish rules apply. Then recompute scores. A rejudge of 100,000 submissions at 2 seconds each is about 55 hours of one slot, or under 10 minutes on 400 spare slots. Run it at low priority so it never competes with a live contest.

Timing still varies between machines. Use one machine type for judging, avoid overloading hosts, and leave generous headroom between the intended solution's runtime and the limit. Test new limits with a slow but correct solution in each language before publishing the problem.

Tell affected users when a rejudge changes their result.

Keep the old leaderboard snapshot for disputes.
:::

:::depth Senior | Outbox and reconnect | Two places where events quietly go missing.
If the API commits the submission and then publishes to the queue, a crash between them leaves a submission "pending" for ever. Write an outbox row in the same transaction and let a relay publish it. The relay may publish twice, which the attempt check already handles.

For progress, number each event by attempt and sequence. A browser that reconnects sends `Last-Event-ID`. Replay needs stored events, so keep a short list per submission with an expiry.

Order matters on reconnect. Subscribe to live events **first**, then read the stored list, and drop duplicates by number. The other order loses an event published between the two steps. If the list has expired, send the current status from the database instead. Fall back to slow polling only if the push path is down.

See [the outbox pattern](/system-design/core-concepts/30-microservices-patterns-strangler-saga-outbox).

A proxy may buffer or close a quiet stream, so send a comment line every few seconds as a heartbeat.
:::

:::depth Senior | Compiling is execution too | A compiler can be attacked as easily as a program.
Compile inside the sandbox with its own time and memory limits. A few lines of template or macro tricks can consume gigabytes, and include directives can try to read files on disk. That is another reason tests are not on that filesystem.

Cap source size and compiler output. A compile error message is user-visible output, so truncate it like any other.

Cache nothing across users unless the key covers the exact source, compiler version and flags, and the cache is writable only by trusted code. A poisoned shared build cache would let one user run code inside another's submission.

Interpreted languages have no compile step, but they have slow imports. Load the runtime before taking the VM snapshot, so every submission starts from a warm interpreter that has never seen user code.

Give compilation its own verdict and its own limit, so a slow compiler does not eat the program's time budget.
:::

:::depth Staff | Running the fleet | Cheap capacity that can vanish.
Spot machines are attractive because judging is restartable. Keep an on-demand base for contests and add spot on top. On an eviction notice, stop taking jobs and let unfinished ones be redelivered.

Boot microVMs from a snapshot with the language runtime already loaded, and replace any used VM with a fresh one. Never restore one user's memory into the next.

Watch queue age rather than queue length, along with sandbox start failures. Isolate judge hosts in their own network with no route to the database, so an escape still finds very little. Workers reach only the queue, the result service and read access to the files of the job in hand.

Patch the host kernel and the hypervisor promptly, and rebuild hosts instead of repairing them.

Keep a suite of hostile programs, such as fork bombs, output floods and file probes, and run it against every new image before it takes traffic.
:::
