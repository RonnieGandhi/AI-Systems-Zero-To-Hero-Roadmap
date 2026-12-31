GitHub is two products behind one URL: a normal web app with pull requests and comments, and a Git server holding petabytes that must never lose a commit. The web app is familiar. The Git side is where this interview is decided.

> **The answer in 30 seconds.** Keep each repository on the local disks of three storage servers, with one leader, and run Git next to the data. A push is accepted when a majority has the objects and the branch update. Web metadata lives in PostgreSQL, and events drive pull requests, webhooks and search.

## Functional requirements

1. `push`, `fetch` and `clone` over SSH and HTTPS.
2. Browse code, fork repositories and manage access.
3. Open, review and merge pull requests.
4. Protect branches, and notify webhooks and CI after a push.

**Out of scope:** running CI jobs, which is [its own problem](/system-design/problems/118-cicd-platform-gitlab-github-actions), and code search internals.

**Ask before designing:** is a lost acknowledged push ever acceptable, how large can one repository get, and do forks need to share storage?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Durability | No acknowledged push lost | Three copies, majority commit |
| Correctness | Concurrent pushes never overwrite silently | Compare-and-set on branches |
| Web latency | p99 under 300 ms | Cached diffs, async merge checks |
| Push availability | 99.99% | Automatic failover |
| Read scale | Survive a viral repository | Replicas and pack caching |

## Capacity estimates

Take 200 million repositories, 1 billion fetches and clones a day, 50 million pushes a day and 100 PB of Git data.

| Estimate | Working | So what |
|---|---|---|
| Reads | 1B ÷ 86,400 = 12K/s, about 35K at peak | Reads outnumber pushes 20 to 1 |
| Pushes | 50M ÷ 86,400 = 580/s, about 1.7K at peak | Write rate is modest |
| Storage | 100 PB × 3 = 300 PB, at 30 TB per server | About 10,000 servers, so route per repository |
| Clone CPU | 35K × 0.5 s = 17,500 cores if all built packs | Cache packs and make "nothing new" cheap |

The sentence to say aloud: **CPU spent building clone data, not request count, sizes the read tier.**

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Git object | Commit, tree or file content, never changed | Hash of its content |
| Ref | A branch name pointing at a commit | Repository + ref name, in Git storage |
| Route | Which three servers hold a repository, and the leader | Repository id |
| Pull request | Base, head, state, reviews | Repository + number |
| Fork pool | Objects shared by a repository and its forks | Pool id |

A commit points to a tree, which points to files and more trees. Only refs ever change. **Branches live with the Git data, not in PostgreSQL**, so there is one authority.

```
Storage server, per repository (three copies)
  objects   loose objects and packs, named by hash
  refs      name -> commit id                            the truth
  repo log  (seq, epoch, ref, old_id, new_id, actor)     replicated

PostgreSQL
  repositories   (id, owner_id, name, visibility, route_id, pool_id)
                 UNIQUE (owner_id, name)
  memberships    PRIMARY KEY (repo_id, user_id)
  pull_requests  PRIMARY KEY (repo_id, number)
                 base_ref, head_repo_id, head_ref, base_sha, head_sha, state
  routes         (route_id, servers, leader, epoch)
```

## API design

```
GET  /{owner}/{repo}.git/info/refs?service=git-upload-pack
POST /{owner}/{repo}.git/git-upload-pack     # fetch: "want" and "have"
POST /{owner}/{repo}.git/git-receive-pack    # push: old_sha new_sha ref + pack

POST /repos/{o}/{r}/pulls                  {base, head}
PUT  /repos/{o}/{r}/pulls/{n}/merge        {expected_head_sha}
GET  /repos/{o}/{r}/contents/{path}?ref=   POST /repos/{o}/{r}/forks
PUT  /repos/{o}/{r}/branches/{b}/protection
POST /repos/{o}/{r}/hooks                  # webhooks
```

A push states the old value it expects. If the branch moved, it is rejected. After a timeout the client fetches and looks at the branch before pushing again. A merge with a stale `expected_head_sha` returns 409, so nobody merges code they did not review.

## High-level design

### Where does the Git data live?

| | Shared network filesystem | Local disks, replicated by the application |
|---|---|---|
| Git performance | Poor, many tiny remote reads | Good, reads are local |
| Durability | The filesystem's job | Your job |
| Scaling | A central bottleneck | Add storage groups |

**My advice:** local NVMe disks with your own replication, and send the request to the data. Walking Git history reads thousands of small objects one after another. At 1 ms per network round trip, 10,000 reads take 10 seconds. On local disk they take well under one. Object storage is right for large files and backups, not for serving Git directly.

### Draw this

```board
group green Git path: router leader replicas
group blue Web path: web pg

client [0,0] white: Git client | and browser
gitgw [1,0] white: Edge and auth | SSH and HTTPS
router [2,0] white: Git router | repo to servers | leader and epoch
leader [3,0] green: Repo leader | quarantine, checks | updates refs
replicas [3,1] yellow: Two replicas | local NVMe | serve fetches
web [1,1] blue: Web API | PRs and reviews
pg [1,2] yellow: PostgreSQL | users, PRs, routes
events [2,2] purple: Event log | pushes, in commit order
workers [3,2] blue: Workers | merge checks, webhooks, CI
cache [0,1] yellow: Pack cache | public repos only

client -> gitgw
gitgw -> router
router -> leader
leader -> replicas: replicate
gitgw -> web
web -> pg
web -> router: read, merge
leader ..> events
events ..> workers
gitgw -> cache
```

Build it up in this order:

1. **One server** with bare repositories and Git over SSH.
2. **It fills up:** route each repository to a storage group.
3. **It dies:** three copies with one leader.
4. **Clones spike:** read replicas and a pack cache.
5. **Collaboration:** web API, events and workers.

### One push, from terminal to webhook

1. The developer runs `git push`. The edge authenticates the SSH key or token and checks write access to the repository.
2. The router looks up which three servers hold it, which one leads and at what epoch.
3. The leader advertises the current refs. The client works out which objects the server lacks and sends them with "move `main` from `a1` to `b2`".
4. The leader unpacks into a quarantine area and runs the checks: valid objects, size limits, branch protection.
5. The objects are copied and flushed to the replicas.
6. A majority appends "`main`: `a1` to `b2`" to the repository log. The push has now happened.
7. The client gets "ok".
8. A publisher reads the log and emits the event. Workers refresh open pull requests, call webhooks and start CI.

## Deep dives

### What happens on a push?

**The obvious approach** writes the incoming objects straight into the repository and then updates the branch file. It breaks three ways. A rejected or half-sent push leaves junk behind. Two people pushing at once both read `a1`, and the second write silently discards the first person's commits. And at about 1,700 pushes a second at peak, some server will crash between the two steps.

**Instead**, separate receiving data from publishing it:

```diagram
client -> leader: old=a1 new=b2 refs/heads/main + objects
  1. unpack into a quarantine area (not yet visible)
  2. check the objects, permissions, size and branch rules
  3. copy the objects to the replicas, then move them out of quarantine
  4. 2 of 3 agree "main is still a1, set it to b2", with the event
  5. client gets "ok"
```

A failed check throws the quarantine away and nothing changed. Objects are harmless until a ref points at them, so copying them needs no coordination. A replica agrees to the update only if it already has the objects flushed to disk. Only step 4 needs agreement, and it is a **compare-and-set** applied in log order:

```
apply(entry):
    if entry.epoch < group.epoch:      reject    # old leader
    if refs[entry.ref] != entry.old:   reject    # someone pushed first
    refs[entry.ref] = entry.new
    replica.version = entry.seq
```

If two people push at once, one succeeds and the other is told to pull first. A force push also states an old value, so it overwrites only what the pusher has seen.

**Where the event comes from:** the log entry is both the branch update and the record of it. A publisher reads committed entries, sends them to the event log and remembers its position. Publish as a separate step after updating the ref and a crash loses the CI run and the webhooks. Publishing from the log can repeat an event, so consumers skip repeats by `(repo_id, seq)`.

**What fails next:** the connection drops after step 4 and before "ok". The push succeeded and the developer does not know. A second push finds `main` already at `b2` and reports that everything is up to date, which is why compare-and-set makes the retry safe.

### What if the leader dies, or a replica is behind?

**The obvious approach** replicates in the background and promotes whichever copy responds. Every push acknowledged in the gap is gone, and for source code that is the one failure users never forgive.

**Instead**, because commit needs two of three, at least one survivor has every acknowledged ref update. The metadata service that owns the routes promotes a replica that holds every committed entry and gives it a higher **epoch**. Replicas reject writes from the older epoch, so a paused old leader cannot come back and accept pushes. See [fencing](/system-design/playbooks/control-plane-and-fencing).

**Reads have a subtler problem.** A replica one entry behind would tell CI that the commit it was just asked to build does not exist. CI clones seconds after the push, so this is the common case. Each replica reports the log position it has applied:

| Reader needs | Route to |
|---|---|
| Whatever is current enough (anonymous browsing) | Any replica within a small lag |
| What was just pushed (CI job, the pusher) | A replica at or past that position, else the leader |
| Nothing new (repeated polling) | Cached ref list, invalidated by the push event |

The event carries the position, so the CI request can say "at least 4,812".

**What fails next:** two of three copies are gone. Pushes stop. The survivor may be the copy that missed the latest pushes, so recover one of the other two disks if you can. If both are gone for good, rebuild from the survivor and say which pushes may be lost. Cross-region copies are asynchronous backups, and you should state how much could be lost.

> See [Replication and Failover](/system-design/core-concepts/08-replication-failover-and-leader-election).

### How do you survive a viral repository?

**The obvious approach** builds a fresh **pack** (the compressed bundle of objects the client lacks) for every request. Take a 500 MB repository cloned 1,000 times a minute. That is over 8 GB a second of egress from one storage group, plus the CPU to compress the same objects 1,000 times. Pushes to that repository, and every other repository on those servers, starve.

**Instead**, stop repeating work, in this order:

1. **Answer "nothing new" cheaply.** Much fetch traffic is automation asking whether anything moved. Comparing ref values costs almost nothing.
2. **Cache the pack** for identical requests on public repositories. The key is the repository state plus exactly what was asked: the wants, the haves, depth and filters. Fresh clones share a key. Incremental fetches mostly do not.
3. **Coalesce.** When 200 identical requests arrive together, one builds the pack and the rest stream from it.
4. **Precompute** reachability bitmaps, so finding the objects to send is fast.
5. **Add read replicas** for that repository, and rate limit per user, replying 429 before CPU saturates.

**The trap:** the cache sits in front of authorisation. Never put private repository data in a shared public cache, and check access before every response. A repository switched from public to private must be purged.

> See [CDN](/system-design/core-concepts/16-cdn-and-edge-delivery).

### How can a million forks be cheap?

**The obvious approach** copies the repository. 10,000 forks of a 3 GB repository would be 30 TB, tripled by replication, for data that is almost entirely identical.

**Instead**, a fork gets its own refs and **borrows objects from a shared pool** (Git calls this alternates), writing only new ones. Forking becomes a metadata operation that finishes in seconds. The pool and its forks sit on the same storage servers, since borrowing works through the local disk.

**The trap is cleanup.** Git deletes objects that nothing points to, but an object unreachable in the original may be essential to a fork. Three rules:

- Garbage collection on a pool treats **every member's refs** as live.
- Unreachable objects are kept for a grace period, because a push in progress may be about to point at them.
- When a parent repository is deleted or made private, the pool survives or each fork takes its own copy first.

**The second trap is visibility.** Anything in a shared pool can be addressed by its hash through another member. Do not share a pool between a public repository and private forks of it, or a private commit becomes readable to someone who learns its id.

### How does a pull request merge safely?

**The obvious approach** computes the diff and the merge when someone opens the page. With 50 million open pull requests and 500K web views a second, popular pages would run the same trial merge endlessly and hold the web request while they do.

**Instead**, background workers compute them when the head or base moves. Results are cached under `(base_sha, head_sha)`. Both values are immutable commits, so a cached result is never wrong, only possibly for an old pair. The page shows "checking" until it exists.

At merge time, trust nothing cached about state:

1. Read the current base and head from storage.
2. Check that approvals and required checks apply to **this head**.
3. Build the merge, squash or rebase commit.
4. Update the base branch with compare-and-set from the base you read.

If step 4 fails because the base moved, start again. On a busy branch that loops, so put merges in a queue that tests and applies them one after another.

PostgreSQL marks the pull request merged **from the push event**, since the ref is the truth. The row may trail the branch by a moment, and an idempotent worker closes the gap. Writing the database first would let the page say "merged" for a merge that never happened.

### What breaks, and what happens next?

| Failure | What users see | How you recover |
|---|---|---|
| One storage server dies | Nothing, or a brief push pause | Promote with a new epoch, rebuild a third copy |
| Two copies lost | Pushes fail for that group | Restore a majority before accepting writes |
| Replica lags | Nothing | Route by log position, then catch it up |
| Event publisher stops | CI and webhooks are late | Resume from its saved position in the repo log |
| Merge workers back up | "Checking" on pull requests | Prioritise pages being viewed |
| PostgreSQL is down | Web app fails, Git can continue | Serve Git from cached routes and permissions, briefly |
| One copy is corrupt | Failed checksum | Pull it from service and rebuild from a healthy one |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Local disks, app replication | Fast Git operations | You operate replication and repair |
| Majority commit per push | No lost or split branches | Pushes stop without a majority |
| Read replicas | Room for clone spikes | Freshness tracking |
| Shared fork pools | Huge storage savings | Risky garbage collection |
| Async merge checks | A fast web page | "Checking" states and staleness |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Store repositories in S3" or "in the database" | Run Git beside its files on local disk |
| "Branches are rows in PostgreSQL" | One authority, in the replicated repository |
| "Replicate asynchronously" | Say which push you may lose, or commit on a majority |
| "Publish to Kafka after updating the branch" | Record the event in the same commit as the ref |
| "Forks copy the repository" | Share objects, then explain cleanup |
| "Cache all clones on the CDN" | Public only, and only identical requests |

**How deep to go:** with one to two years of experience, splitting Git storage from web metadata and replicating repositories is a strong answer. Senior candidates are expected to cover the push commit, stale replicas and fork cleanup.

## 60-second recall

- **Two planes:** Git storage servers, and a web app on PostgreSQL.
- **Data:** immutable objects, mutable refs.
- **Push:** quarantine, check, compare-and-set on a majority, then events.
- **Reads:** fresh replicas and cached packs.
- **Forks:** shared object pool, careful cleanup.
- **PRs:** computed by commit pair, rechecked at merge.
- **Line to remember:** objects never change, so all the care goes into refs.

:::depth Senior | Large files and huge repositories | Git was not built for videos.
Git LFS commits a small pointer file and stores the real content in object storage, fetched with a short-lived signed address. Verify the content's hash and check repository access before issuing the address. A 200 MB design file changed 50 times then costs 10 GB in object storage instead of bloating every clone. See [large payloads](/system-design/playbooks/large-payload-lifecycle).

For monorepos the problem is downloading too much. A **shallow** clone limits history, a **partial** clone fetches file contents on demand, and **sparse checkout** materialises only some folders. Each is a client feature your server must support, and each trades a smaller first download for more requests later.

That last part matters for sizing. A partial clone turns one large transfer into many small fetches as the developer browses history, so a fleet tuned for big sequential streams now also serves a stream of small object requests. Rate limits should count bytes and requests separately.
:::

:::depth Senior | Keeping Git fast as it ages | Thousands of small packs slow every read.
Each push adds a small pack. An object lookup may have to search many of them until maintenance merges them, so a busy repository that is never repacked gets steadily slower.

Schedule repacking per repository by how messy it is (number of packs and loose objects), not on a fixed timetable. Most of 200 million repositories are idle and need nothing.

Three indexes matter: a **commit graph** to walk history without unpacking commits, a **multi-pack index** to search many packs at once, and **reachability bitmaps** to answer "what does this client lack?" quickly.

Run maintenance at low priority and keep spare disk, since repacking writes a new copy before deleting the old. Repacking a 20 GB repository needs up to 20 GB free, on each of three servers, so do not let them all do it at once. Repack one replica while the others serve.
:::

:::depth Senior | Finding bad copies | Disks lie quietly.
Every object's name is a hash of its content, so corruption is detectable: recompute and compare. Nobody reads a five-year-old object often, so scrub repositories in the background rather than waiting for a user to hit the bad block.

To compare replicas cheaply, hash the sorted list of refs and their values on each copy at the same log position. Equal digests mean the copies agree on what exists. It does not prove the objects behind them are readable, which is what the scrub is for.

A replica that disagrees or fails verification is taken out of read service first, then rebuilt from a healthy one. Do not repair by copying from the suspect.

Backups must be separate from replicas, because a bad delete or a software bug replicates perfectly. Keep deleted repositories for a grace period before removing their objects, and test that a restore works. An untested backup often turns out to be missing the refs or the shared pool.
:::

:::depth Senior | Webhooks without losing or hammering | Delivery is a queue per receiver, not a loop in the push.
Never call a customer's URL inside the push. A receiver that takes 30 seconds would hold the developer's terminal.

The push event is expanded into one delivery record per configured hook. Workers send it with a short timeout, sign the body with the hook's secret, and include a delivery id. A timeout means the receiver may or may not have processed it, so you retry and tell receivers to skip repeats by that id.

Retry with growing delays, then give up and show the failure in the settings page with a redeliver button. Cap concurrent deliveries per receiver, so one dead endpoint with a large backlog cannot occupy every worker. Also block addresses inside your own network, or a user can point a hook at an internal service.
:::

:::depth Staff | Placement and rebalancing | A few repositories are enormous or very popular.
Place repositories individually through a routing table, not by hashing, so you can move a hot or huge one without touching others.

To move a repository:

1. Copy it to the new group while the old one keeps serving.
2. Replay the log entries that arrived during the copy.
3. Pause pushes briefly and apply the last entries.
4. Switch the route and raise the epoch, so the old group refuses writes.
5. Delete the old copy after a safety period.

The pause lasts as long as step 3, a few seconds at most, because the bulk copy happened in step 1. Keep a fork network on the same group, or the shared pool stops working, which means a very popular project moves as one large unit. Balance on disk, CPU and read traffic together, because the fullest server and the busiest are rarely the same.
:::
