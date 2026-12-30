# Filesystem, network and credential scoping with resource quotas

> Study notes · Applied AI & Agent Engineering · Chapter 8: Containment and Authority. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

An agent allowed to run `git` and read files inside a project sounds tightly constrained. Then a symbolic link in the repository points at a key file, or a harmless looking `git` option launches another program. A permission model is only as strong as the gap between what a rule says and what the operating system will actually do.

## Mental model

Permissions answer "may this principal do this operation on this resource, in this task". Rules express intent. Enforcement happens at a point that sees the real operation, ideally the kernel or a network proxy rather than a string the model wrote.

Two layers work together. The **policy layer** in the harness gives early, explainable decisions and can ask a person. The **sandbox** enforces the outer limit even when the policy layer is wrong. Each assumes the other may fail.

## How it works

### Rules and precedence

```yaml
mode: ask            # what happens when nothing matches
files:
  read:  {allow: ["workspace/**"], deny: ["**/.env", "**/*.pem"]}
  write: {allow: ["workspace/src/**", "workspace/tests/**"]}
processes:
  allow:
    - {program: pytest}
    - {program: git, subcommands: [status, diff, log, add, commit]}
  ask:
    - {program: git, subcommands: [push]}
network:
  allow: ["packages.example.test:443"]
```

Three rules of evaluation keep this predictable. Deny beats ask, and ask beats allow. An unmatched request falls to the mode, which should be ask for interactive use and deny for unattended runs, where an ask rule also ends in refusal because nobody can answer it. A rule from an untrusted source, such as a configuration file in the repository being edited, may only narrow permissions and never widen them.

The file rules above govern the harness's own file tools. An allowed process can still read a denied file unless the sandbox hides it.

```mermaid
flowchart TB
    R["Requested operation<br/>(from model, untrusted)"]
    C["Canonicalise<br/>(real path, parsed argv, resolved host)"]
    O{"File path outside<br/>the workspace?"}
    D{"Deny rule matches?"}
    K{"Ask rule matches?"}
    A{"Allow rule matches?"}
    M{"Mode is ask?"}
    Q{"Person available?"}
    H["Human decides on the<br/>canonical form"]
    X["Run inside sandbox<br/>(second, coarser limit)"]
    N["Refuse with reason, log"]
    R --> C
    C --> O
    O -->|"yes"| N
    O -->|"no"| D
    D -->|"yes"| N
    D -->|"no"| K
    K -->|"yes"| Q
    K -->|"no"| A
    A -->|"yes"| X
    A -->|"no"| M
    M -->|"yes"| Q
    M -->|"no"| N
    Q -->|"yes"| H
    Q -->|"no"| N
    H -->|"approve once"| X
    H -->|"reject"| N
```

### File paths

Compare resolved paths, not the text the model supplied. `..` segments, symbolic links and case-insensitive file systems all defeat prefix matching on strings.

```python
def resolve_inside(root: Path, requested: str) -> Path:
    root = root.resolve()
    target = (root / requested).resolve()
    if not target.is_relative_to(root):
        raise PermissionError("outside workspace")
    return target
```

The function handles `..` segments and links but does not normalise letter case on every system. On a case-insensitive volume, a request for `.ENV` can open `.env` while slipping past a case-sensitive deny pattern. The function also leaves a window between check and use, in which another process can swap a directory for a link. Where the agent runs concurrent commands, rely on the operating system: a sandbox path policy such as Landlock on Linux, a mount layout that simply does not contain the secret or, for the harness's own file access, `openat2` with `RESOLVE_BENEATH`.

### Processes

Matching shell command strings does not work. Pipes, quoting, substitutions, variables and `sh -c` offer endless rewrites. Execute an argument vector without a shell and check the program and its arguments separately. Match the program by its resolved path, because a bare name can be satisfied by a file the agent wrote.

Even then an allowed program may run others. `git -c core.sshCommand=...`, `find -exec` and package install scripts all launch programs of the caller's choosing. `git` also runs repository hooks and programs named in repository configuration, so a listed subcommand does not prove that nothing else runs. An interpreter such as `python` or `node` is permission to run arbitrary code, and so is a test runner that imports files the agent can write. Treat those as "anything inside the sandbox" and set the sandbox accordingly.

### Network

Allow by destination name and port at a proxy. Resolve the name there, refuse private, loopback and link-local addresses, and connect to the address that was checked so that a second lookup cannot redirect it. Follow redirects only through the same check. These measures address server-side request forgery, where an agent is talked into calling an internal service. They apply only to traffic that passes through the proxy, so the sandbox must have no other route out. A proxy setting in an environment variable is a request that code can ignore.

### Scope of grants

"Always allow" is the quiet way a permission model decays. Store each grant with its exact pattern, scope (this task, this project, this user) and expiry. A delegated subagent receives at most the parent's permissions, normally fewer.

### What each control does not stop

| Control | Stops | Does not stop |
|---|---|---|
| Path canonicalisation | Traversal and link tricks at check time | Races, or reads by a child process |
| Program allowlist | Unlisted binaries launched directly | Allowed programs that run arbitrary code |
| Argument validators | Known dangerous flags | Flags and configuration you did not know about |
| Host allowlist | Connections to unlisted hosts | Data sent to an allowed host, or traffic that never reaches the proxy |
| Human approval | Actions the reviewer recognises as wrong | Harm hidden in something that looks routine |
| Sandbox path and network policy | Access outside its boundary | Misuse of anything inside, or escape through a flaw in the enforcing layer |

## Worked example

The same rules applied to five requests. Paths that resolve outside the workspace are refused before any rule is read:

```text
read workspace/../.ssh/id_ed25519   deny   resolves outside the workspace
git diff                            allow  subcommand listed
git -c core.pager=sh log            deny   validator rejects -c before a subcommand
pytest tests/test_export.py         allow  but it runs repository code, so the sandbox
                                           is the real limit
GET packages.example.test/pkg       allow  a redirect to a loopback address is refused
```

The fourth line matters most. The rule engine says yes, correctly, and what protects the host is the sandbox. The test process sees no credentials or files beyond what the sandbox exposes and can reach only the destinations it allows.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Ask for everything | Maximum oversight | Approval fatigue, reviewers stop reading |
| Allow within the sandbox | Flow and unattended runs | Everything rests on the sandbox |
| Narrow tools instead of a shell | Checkable arguments | Less flexibility, more tools to build |
| Shell with deny patterns | Convenient | Easily bypassed |
| Per-task grants | Little permission creep | Repeated setup and prompts |
| Persistent grants | Fewer interruptions | Forgotten broad permissions |

Prefer a strong sandbox with few prompts over a weak one with many. Keep prompts for what the sandbox cannot judge, such as pushing, publishing, spending or deleting shared data.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| File read from outside the project | String prefix check | Resolved path against logged path | Canonicalise and enforce in the kernel |
| Denied action succeeds another way | Shell or interpreter is allowed | Process tree of the run | Remove the shell or tighten the sandbox |
| Constant approval prompts | Rules too narrow for routine work | Prompts by pattern | Allow safe reads and tests explicitly |
| Permissions wider than intended | Accumulated persistent grants | Grant store with age and owner | Expire and review grants |
| Internal service contacted | Name or redirect check missing | Proxy logs with resolved addresses | Block private ranges after resolution |
| Repository config widens access | Untrusted settings merged as trusted | Source of each effective rule | Allow only narrowing from project files |

## Build it yourself

Write a permission evaluator that takes a structured request and returns allow, ask or deny with the matching rule.

1. Start with string matching on commands and paths, then write attacks against it.
2. Replace it with resolved paths and argument vectors.
3. Inject failures: a symbolic link to a secret, a `git` option that launches a program, a redirect to a loopback address and a project settings file that tries to add an allow rule.
4. Run the survivors inside a sandbox.

Record which attack each layer stops and which get through both. Add each bypass to a regression suite.

## Check your understanding

1. **Why does a deny need to beat an allow?** Otherwise a broad allow added later silently reopens a specific exception.
2. **Why is string matching on shell commands unreliable?** The shell can express one operation in unlimited ways.
3. **What does allowing a test runner really grant?** Execution of any code the agent or repository can place where the runner imports it.
4. **Why resolve the host inside the proxy?** The address that is checked must be the address that is used.
5. **Why may project files only narrow permissions?** The agent, or whoever wrote the repository, controls them.
6. **What limits damage when the rule engine is wrong?** The sandbox boundary and the scope of the credentials.

## Related topics

- [Sandboxed execution: process, container and microVM isolation](../08-03-sandboxed-execution/README.md)
- [Policy enforcement at the tool boundary and decision audit trails](../08-06-tool-security-policy/README.md)
- [Approval as a protocol: exact requests, expiry, escalation and reviewer load](../04-07-approval-protocol/README.md)
- [Changing large codebases: from repository search to a verified patch](../10-04-codebase-change-agents/README.md)
- [Network boundaries, private connectivity and egress controls](../../ai-infrastructure-and-llm-systems/07-07-network-boundaries-egress/README.md)

## Further reading

- Saltzer and Schroeder, "The Protection of Information in Computer Systems", Proceedings of the IEEE, 1975.
- Linux manual pages for Landlock, capabilities and openat2.
