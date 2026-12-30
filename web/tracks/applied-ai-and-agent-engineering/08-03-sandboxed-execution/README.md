# Sandboxed execution: process, container and microVM isolation

> Study notes · Applied AI & Agent Engineering · Chapter 8: Containment and Authority. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent that installs dependencies and runs the test suite of an unfamiliar repository is executing code written by strangers, with whatever the host can reach. A model that types the wrong path can do as much harm as a hostile package. A sandbox limits what either one can touch. It does not make the code trustworthy.

## Mental model

Design for blast radius. Assume that everything inside the sandbox is hostile, including the process the agent started a moment ago, and ask what it can reach across four boundaries: **file system, kernel, network and credentials**.

A sandbox that protects the file system but holds a production token and an open network connection has contained very little.

## How it works

### Isolation tiers

| Tier | Boundary | Overhead | What it does not stop |
|---|---|---|---|
| OS sandbox on a process (system call and path rules) | Host kernel enforces a policy | Lowest | Kernel bugs, anything the policy allows |
| Container (namespaces, control groups, dropped capabilities) | Shared host kernel | Low | Kernel escapes, misconfigured mounts |
| User-space kernel such as gVisor | Intercepts system calls before the host | Moderate | Bugs in that layer, allowed network and files |
| MicroVM such as Firecracker | Hardware virtualisation, separate guest kernel | Moderate | Hypervisor bugs, side channels, allowed network |
| Disposable remote machine | Separate hardware or VM and account | Highest | Misuse of anything that machine can reach |

Choose by who wrote the code and who else shares the host. A developer running their own repository may accept a container. A multi-tenant service running arbitrary user code should treat a shared kernel as too thin a wall and use a virtual machine boundary. Platform isolation is covered in [workload isolation](../../ai-infrastructure-and-llm-systems/07-03-workload-isolation/README.md).

### Hardening a container

```bash
docker run --rm \
  --user 10001:10001 \
  --cap-drop ALL \
  --security-opt no-new-privileges \
  --read-only --tmpfs /tmp \
  --network none \
  --memory 4g --cpus 2 --pids-limit 256 \
  -v "$RUN_DIR/work:/work:rw" \
  agent-toolchain:pinned
```

Each restriction closes a specific route, and the one mount should be a per-run copy of the work. The restrictions lose most of their value if you also mount the container runtime socket, run privileged or mount the user's home directory, because each of those opens a path to the host or to the secrets on it.

Resource limits belong here too. A fork bomb, a runaway build or a log loop is a likely accident, not an exotic attack. Add a wall-clock limit enforced from outside the sandbox, a disk quota on the workspace and a cap on captured output.

### Architecture

```mermaid
flowchart LR
    subgraph control["Control side (trusted)"]
        H["Harness"]
        SM["Sandbox manager"]
        CR["Credential broker"]
    end
    subgraph box["Per-run sandbox (hostile by assumption)"]
        P["Shell, build, tests"]
        W["Workspace copy"]
    end
    EG{"Egress proxy<br/>(allowlist, log)"}
    EXT["Package mirror, APIs"]
    H -->|"command and limits"| SM
    SM -->|"create, destroy"| box
    P --> W
    P -->|"all outbound traffic"| EG
    EG -->|"allowed hosts only"| EXT
    CR -->|"adds token outside the box"| EG
    W -->|"diff and logs (untrusted)"| H
```

### Workspace lifecycle

1. Start from a pinned image with the toolchain and, where possible, the dependencies already installed.
2. Copy or snapshot the repository into the workspace. Copy-on-write makes this cheap and gives a clean base to diff against.
3. Run commands. Keep the sandbox alive across steps of one task so that builds stay warm.
4. Collect the diff, the logs and named artefacts through one narrow channel.
5. Destroy everything. Never hand a used sandbox to another task or tenant.

### Network and secrets

Start with no network. When a task needs packages or an API, route through a proxy that allows named destinations and logs each request, and give the sandbox no other route out.

Block the cloud metadata service from outside the sandbox, on every address and name it answers on. On a machine with an attached cloud identity, it can return that identity's temporary credentials to a process that can send it requests. Some providers require a special header or a session token, which mainly defends against forged requests through a vulnerable application. Code with a working network path to the service can supply those itself. As a second line, run sandboxes on hosts whose identity can do very little.

Do not place long-lived secrets in environment variables or files inside the box. Where the protocol allows it, the proxy attaches the credential, and only to requests bound for the service it belongs to, so code inside can use the service without being handed the token. Where the code needs a token, issue a short-lived one scoped to this task. Code can read and copy that one, so keep its scope and lifetime small.

The broker does not stop misuse. Code that can send requests through the proxy can still call any operation the credential permits. If one of those operations issues new keys, or the service echoes request headers back, the code can end up holding a secret after all. Scope the credential to what the task needs, and put write operations behind [approval](../08-06-tool-security-policy/README.md).

### What comes out is untrusted

The sandbox boundary is crossed again when results leave it. Extracted archives can contain symbolic links, absolute paths or `..` paths that write outside the target. A diff can change a build script, a package install hook or a CI workflow that will later run on a developer machine or a build server with far more access. Review those files separately, and during extraction reject link entries and any name that resolves outside the target. Running `git` on the host inside a directory the sandbox could write is also risky, because repository configuration and hooks there can run programs. Take the diff by comparing the files with a clean copy kept outside the workspace, without following links.

### What each control does not stop

| Control | Does not stop |
|---|---|
| Dropped capabilities, non-root user, read-only root | A flaw in the shared kernel |
| Memory, process, disk and time limits | Damage done well within the limits |
| No network | Data leaving inside the diff or logs |
| Egress allowlist | Data sent to an allowed destination, or through DNS if the box can resolve names itself |
| Blocking the metadata service | Requests to other internal services, unless other egress is denied too |
| Credential broker | Use of the credential while the task runs |
| Fresh sandbox per run | Anything that happens during that run |
| Safe extraction and diff review | A subtle malicious change that a reviewer accepts |

## Worked example

[SIMULATED] Assume new runs arrive at 0.5 per second, each sandbox lives 240 seconds and reserves 2 virtual CPUs and 4 GB, and a cold start takes 8 seconds.

```text
concurrent sandboxes  = arrival rate x lifetime = 0.5 x 240 = 120
reserved              = 120 x 2 = 240 vCPUs and 120 x 4 = 480 GB
warm pool for bursts  = arrivals during one cold start = 0.5 x 8 = 4, plus margin
```

Lifetime dominates the bill. A sandbox held open while a human takes an hour to approve something costs as much as 15 ordinary runs, so snapshot and release it while waiting.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Stronger isolation tier | Smaller blast radius | Start time, memory, operational work |
| Warm pool | Fast first command | Idle capacity |
| Reuse a sandbox across tasks | No setup cost | State and data leak between tasks |
| No network | Direct network exfiltration closed | Dependencies must be prepared ahead |
| Allowlisted egress | Tasks can fetch what they need | Allowed hosts can still receive data |
| Run on the developer's machine | Real environment, no setup | Everything that user can reach |

An allowlist is weaker than it looks. If it includes a public code host or package registry where anyone can create content, data can leave through it. Prefer a private, read-only mirror with a fixed set of packages, because a pull-through mirror forwards requested names upstream and those names can carry data.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Host files modified | Writable mount of real files or privileged mode | Mounts and capabilities of the run | Copy in, mount only a per-run copy, drop privileges |
| Unexpected outbound traffic | Open network or broad allowlist | Proxy logs by run id | Default deny, narrow destinations |
| Node becomes unresponsive | Missing memory, process or disk limits | Limits on the failed sandbox | Enforce limits and an external timeout |
| One run sees another's files | Sandbox or cache reused | Volume and cache mounts | Fresh per run, read-only shared caches |
| Tests fail only in the sandbox | Missing service, tool or network | Image contents and denied requests | Bake them in or provide local fakes |
| Secret appears in logs | Token readable inside the box | Environment and command output | Broker credentials, redact, rotate |

## Build it yourself

Do this inside a disposable virtual machine that holds no real secrets and has no cloud identity. Write a small set of hostile scripts and run each under your sandbox configuration: read the SSH directory, fill the disk, spawn processes without limit, call the metadata address, send a file to an outside host and produce an archive containing a symbolic link to a path outside the workspace.

1. Run them on the bare host account to see the baseline.
2. Add the container flags one at a time.
3. Add the egress proxy and safe extraction.

Record which control stopped each script and which scripts still succeed. The remaining successes are your residual risk, and they should be written down.

## Check your understanding

1. **What are the four boundaries to check?** File system, kernel, network and credentials.
2. **Why is a container not enough for hostile multi-tenant code?** All containers share one kernel, so a kernel flaw crosses the boundary.
3. **What does brokering credentials protect?** The token is never handed to the code, so it cannot simply be copied out, although it can still be used while the task runs.
4. **Why can a narrow allowlist still leak data?** An allowed service that accepts uploads or creates public content is an exit.
5. **Why treat the diff as untrusted?** It may change code that later runs with more privilege outside the sandbox.
6. **What does a sandbox not protect against?** A permitted action that is wrong, such as deleting the branch it was allowed to manage.

## Related topics

- [Filesystem, network and credential scoping with resource quotas](../08-04-resource-scoping-quotas/README.md)
- [Harness design: the policy and verification layer around the loop](../05-07-harness-architecture/README.md)
- [Changing large codebases: from repository search to a verified patch](../10-04-codebase-change-agents/README.md)
- [Prompt injection: attack paths and the architectures that contain them](../08-02-prompt-injection/README.md)
- [Workload isolation and container/runtime security](../../ai-infrastructure-and-llm-systems/07-03-workload-isolation/README.md)

## Further reading

- Agache et al., "Firecracker: Lightweight Virtualization for Serverless Applications", NSDI 2020.
- gVisor project documentation.
- Linux manual pages for namespaces, cgroups, seccomp and Landlock.
