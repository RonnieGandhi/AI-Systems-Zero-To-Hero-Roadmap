# Model registry, artefact management, versioning and rollout strategies

> Study notes · AI Infrastructure & LLM Systems · Chapter 5: Model Serving Platforms. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

"The model" in production is not one weights file. It is weights, a tokenizer, a chat template, sampling defaults, a runtime and its launch flags, and any one of them can change behaviour on its own. If those parts can drift independently, you cannot say what produced a given response or rebuild it. The invariant to protect is that every response traces to an immutable bundle, and any bundle can be deployed again byte for byte.

## Mental model

Treat the registry like a version control system. A **release** is an immutable, content-addressed bundle, comparable to a commit. An **alias** such as `production` is a movable pointer, comparable to a branch. Deployments resolve an alias to a digest once, record the digest and run that. Moving the alias later changes nothing that is already running until a rollout resolves it again.

## How it works

### What goes in a release

The manifest below is illustrative. The important property is that everything affecting output is either inside the bundle or referenced by digest.

```json
{
  "name": "support-summariser",
  "version": "2026.12.1",
  "base_model": "sha256:9b1e...",
  "files": [
    {"path": "model-00001-of-00004.safetensors", "sha256": "..."},
    {"path": "tokenizer.json", "sha256": "..."},
    {"path": "chat_template.jinja", "sha256": "..."},
    {"path": "generation_config.json", "sha256": "..."}
  ],
  "precision": "bf16",
  "runtime": {"image": "sha256:...", "args": ["--max-model-len", "8192"]},
  "evaluation": {"suite": "support-v7", "report": "sha256:..."},
  "licence": "reviewed"
}
```

Lineage fields (base model, training data snapshot, training code revision) answer "what is affected" when a dataset must be withdrawn or a base model has a flaw. Quantised or compiled variants are separate releases with their own evaluation, because quantisation changes outputs and a compiled engine is tied to a hardware target.

### Integrity and safety of artefacts

Hashes detect corruption and partial downloads. They do not stop someone who can rewrite both a file and the manifest, so sign the manifest and verify the signature before loading. Prefer weight formats that cannot run code. The safetensors format is a header length, a JSON header describing tensors and a raw byte buffer. Pickle-based checkpoints can execute arbitrary code when loaded, and repositories that ship custom modelling code do the same if you enable remote code.

```python
import hashlib, json, pathlib

def verify(bundle_dir):
    root = pathlib.Path(bundle_dir)
    manifest = json.loads((root / "manifest.json").read_text())  # signature already verified
    for item in manifest["files"]:
        digest = hashlib.sha256()
        with open(root / item["path"], "rb") as handle:
            for chunk in iter(lambda: handle.read(1 << 20), b""):
                digest.update(chunk)
        if digest.hexdigest() != item["sha256"]:
            raise RuntimeError(f"digest mismatch: {item['path']}")
    return manifest
```

### Lifecycle and gates

```mermaid
stateDiagram-v2
    [*] --> Registered
    Registered --> Validated: integrity, load test, eval pass
    Registered --> Rejected: any gate fails
    Validated --> Staged: deployed to staging
    Staged --> Production: canary accepted
    Staged --> Rejected: canary rejected
    Production --> Deprecated: successor promoted
    Deprecated --> Production: rollback
    Deprecated --> Archived: rollback window over
    Production --> Revoked: security or licence problem
    Deprecated --> Revoked: security or licence problem
```

Gates should be automatic and recorded: the bundle loads on the target hardware, fits the memory plan, passes the [evaluation suite](../../applied-ai-and-agent-engineering/02-05-regression-gates/README.md), has a reviewed licence and has a valid signature. `Revoked` differs from `Deprecated`. A revoked release must not start again, even as a rollback target, so the check belongs in the loader as well as in the deployment tool.

### Getting bytes to GPUs

Artefacts are large, so distribution is part of the design. Store them once in object storage and cache them on nodes keyed by digest. Download shards in parallel, write to a temporary path, verify and then rename, so a half-written file is never mistaken for a complete one. Pre-pull the next release before a rollout starts. [Distributed model loading](../02-09-distributed-model-loading/README.md) covers placing shards across GPUs.

```mermaid
flowchart LR
    CI["Training or import job"] -->|"publish bundle"| R[("Registry metadata")]
    CI -->|"upload files"| O[("Object storage")]
    D["Deployer"] -->|"resolve alias to digest"| R
    D --> N["Node agent"]
    N -->|"cache miss, fetch"| O
    N --> V{"Signature and<br/>digests valid?"}
    V -->|"yes"| E["Engine loads weights"]
    V -->|"no"| Q["Quarantine and alert"]
```

Garbage collection needs care. Never delete a digest that a deployment references or that falls inside the rollback window, and remember that node caches and registry records expire independently.

### Choosing how traffic moves

Publishing a release changes nothing for users. A rollout strategy does. The options are in the table under trade-offs, and [rollout, rollback and compatibility](../05-08-rollout-and-rollback/README.md) covers the mechanics, the compatibility checks and the rollback path.

## Worked example

[SIMULATED] Why pre-distribution matters. Assume an 80 GB bundle, 20 new replicas on 20 nodes, each node able to download at 1 GB/s, and object storage that delivers at most 8 GB/s in aggregate.

```text
one node downloading alone   = 80 / 1           = 80 s
20 nodes at once             = 20 x 80 / 8      = 200 s   (each gets 0.4 GB/s)
bundle already cached        = 0 s of download, only load and warm-up remain
```

The same arithmetic applies during an incident. A rollback to a release that has been evicted from node caches is a download, not a switch.

## Trade-offs

| Strategy | How traffic moves | Extra GPU capacity | Rollback | Suits |
|---|---|---|---|---|
| Recreate | Stop old, then start new | None | Full reload | Offline jobs or planned downtime |
| Rolling | Replace a few replicas at a time | A surge replica, or reduced capacity | Another rolling update | Compatible changes |
| Blue-green | Switch from one full pool to another | About double | Fast while the old pool is kept | Changes that cannot be mixed |
| Canary | A small share to the new pool first | The canary pool | Shift weight back | Measuring behaviour on real traffic |
| Shadow | Copy of traffic, replies discarded | A shadow pool | Nothing to undo | Load and output comparison before exposure |

GPU capacity is usually the binding constraint, so many teams combine a small canary with a rolling replacement and keep blue-green for breaking changes. A shadow pool must never execute side effects, such as tool calls generated by the candidate.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Replicas of one deployment behave differently | Each resolved a moving tag at a different time | Digest reported by every replica | Resolve once and pin the digest |
| Garbled or oddly formatted output after release | Tokenizer or template from another version | Manifest file list and the rendered prompt | Version them inside the bundle |
| Replica fails at load | Truncated or corrupted download | Digest verification logs | Verify, then rename, and refetch on mismatch |
| Rollback takes far longer than expected | Old weights evicted from nodes | Cache contents for the previous digest | Pin the previous release on nodes during the window |
| Cannot explain a past response | Response not tagged with release digest | Request logs | Record digest and sampling parameters per request |
| Storage keeps growing | No retention policy for checkpoints and variants | Unreferenced digests by age | Collect unreferenced releases after the window |

## Build it yourself

Build a registry from a directory and two JSON files.

1. Publish bundles as manifests with per-file hashes, and keep aliases in a separate file.
2. Write a loader that resolves an alias once, verifies, then "loads" the files.
3. Inject failures: change one byte in a file, interrupt a copy halfway, repoint the alias while a second replica is starting and mark a release as revoked.
4. Check which failures the loader catches, and whether you can name the exact release each replica runs.

## Check your understanding

1. **Why resolve an alias to a digest at deployment time?** So every replica, restart and audit refers to the same bytes even after the alias moves.
2. **What does a signature add to file hashes?** It shows that a holder of a trusted key signed the manifest and that it has not changed since, which hashes alone cannot.
3. **Why is a quantised variant a new release?** Its outputs and memory profile differ, so it needs its own evaluation and identity.
4. **Why keep revocation separate from deprecation?** Deprecated releases remain valid rollback targets. Revoked releases must never run again.
5. **What makes rollback slow in practice?** Evicted weights and released GPU capacity, more than the traffic switch itself.

## Related topics

- [Model rollout, rollback and compatibility management](../05-08-rollout-and-rollback/README.md)
- [Model-serving architecture: control plane and data plane](../05-01-serving-control-and-data-plane/README.md)
- [Distributed model loading, placement and checkpoint handling](../02-09-distributed-model-loading/README.md)
- [Model access control, identity and authorisation](../07-04-model-access-control/README.md)
- [Shipping changes: shadow runs, canaries, online evaluation and model migrations](../../applied-ai-and-agent-engineering/09-09-release-and-continuous-eval/README.md)

## Further reading

- Hugging Face safetensors documentation.
- Sigstore documentation on signing and verifying artefacts.
- SLSA (Supply-chain Levels for Software Artifacts) specification.
