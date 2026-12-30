# Secrets management and secure configuration delivery

> Study notes · AI Infrastructure & LLM Systems · Chapter 7: AI Platform Security & Multi-Tenancy. Figures marked [SIMULATED] are calculations from stated assumptions, not measurements.

A model download token baked into a container image stays in a lower layer even when a later build step deletes the file. A storage key held in an environment variable is copied into a crash report. Secret leaks on AI platforms are usually delivery mistakes rather than broken cryptography.

## Mental model

A secret has a lifecycle: it is issued, delivered, used, rotated, revoked and audited. Weakness at any step undoes the others.

Prefer them in this order. No secret at all, because the workload proves its identity. A short-lived credential issued on demand. A long-lived static secret, only when a third party offers nothing else.

Keep configuration and secrets apart. Configuration is versioned, reviewed and readable. It refers to secrets by name and never contains them.

## How it works

### Where an AI platform needs credentials

Artefact and model downloads, dataset and checkpoint storage, vector databases, third-party model APIs, TLS private keys, the signing keys for internal identity and the tool credentials used by agents. Agent tool credentials need their own policy layer, covered in the Applied AI notes on [tool security](../../applied-ai-and-agent-engineering/06-06-tool-security-policy/README.md).

### Prefer workload identity

Kubernetes can project a service account token that is bound to one audience, expires and is rotated by the kubelet. The workload exchanges it with cloud IAM or a secrets manager for a short-lived credential.

```yaml
volumes:
  - name: identity
    projected:
      sources:
        - serviceAccountToken:
            path: token
            audience: secrets-manager
            expirationSeconds: 3600
```

The audience names the service that will verify the token. It is still a bearer credential: any code in the pod, or root on the node, can use it until it expires. A verifier that checks the token offline, without asking the cluster, will not notice that the pod has been deleted.

```mermaid
sequenceDiagram
    participant P as Training pod
    participant S as Secrets manager
    participant A as Artefact store
    P->>S: projected token for this audience
    S->>S: verify signature, audience, expiry and subject
    S-->>P: short-lived storage credential
    P->>A: upload checkpoint shard
    A-->>P: stored
    Note over P,A: hours later the credential nears expiry
    P->>S: refresh with the current token
    alt manager unreachable
        S--xP: no response
        P->>P: retry with backoff while still valid
    else refreshed
        S-->>P: new credential
    end
```

The refresh step matters for long jobs. A training script that reads a credential once at start will fail at a checkpoint upload many hours later.

### What Kubernetes Secrets do and do not do

- Values are base64 encoded, which is not encryption. Encryption at rest in the cluster store has to be configured, ideally with a key management service. It protects the stored copy and its backups, not reads through the API.
- Anyone who can create a pod in a namespace can read any Secret in that namespace by mounting it. The namespace is the real boundary.
- A node that runs a pod receives that pod's Secrets, so node compromise exposes them.

### Delivery method

| Method | Leak surface | Rotation behaviour |
|---|---|---|
| Environment variable | Inherited by child processes, often dumped by debug tools and crash reports | Fixed for the life of the process |
| Mounted file | Readable by the process and anything sharing its filesystem view | Updated eventually, except for `subPath` mounts |
| Fetched by the application | Process memory, including core dumps | Controlled by the application, adds a runtime dependency |

A mounted file is a good default, provided the application re-reads it:

```python
import os


class FileSecret:
    """Re-reads a mounted secret when it changes and never prints it."""

    def __init__(self, path):
        self.path, self._mtime, self._value = path, None, None

    def reveal(self):
        mtime = os.stat(self.path).st_mtime_ns
        if mtime != self._mtime:
            with open(self.path) as handle:
                self._value, self._mtime = handle.read().strip(), mtime
        return self._value

    def __repr__(self):
        return f"FileSecret({self.path}, value hidden)"
```

### Rotation with overlap

1. Create the new version while the old one stays valid.
2. Deliver it and let consumers reload.
3. Confirm from audit logs that the old version is no longer used.
4. Revoke the old version.

For encrypted data such as checkpoints, use envelope encryption. A data key encrypts the object and a key in the key management service wraps the data key. Rotating the outer key rewraps small data keys instead of re-encrypting terabytes. That does not help if a data key itself leaks, because the object it protects then has to be re-encrypted.

### Configuration is a production change

Validate configuration against a schema before rollout, review it, release it progressively and keep the last known good version. Fail at startup on a missing secret or an unknown key, because a silent default is how a service ends up talking to the wrong endpoint.

### Secrets inside data and artefacts

AI workloads add places that ordinary secret scanning misses. Training corpora built from source code or support tickets can contain live keys, and a model may reproduce a string it saw during training, so scan datasets before a run rather than after release. Users paste credentials into prompts, which makes captured traffic sensitive. Training scripts often dump their full arguments into checkpoint metadata and experiment trackers, and notebooks keep printed values in saved output. Scan all of these, and treat any key found there as leaked. A clean scan does not prove that no secret is present.

## Worked example

### How long must the old credential stay valid?

[SIMULATED] Assume delivery takes up to 120 seconds, applications reload every 300 seconds and the longest upload using one credential lasts 1,800 seconds.

```text
worst case switch delay = 120 + 300            =   420 seconds
overlap needed          = 420 + 1,800          = 2,220 seconds, about 37 minutes
```

If you must revoke immediately because of a leak, you accept that those uploads fail. Make them retryable so that emergency rotation is something you are willing to do.

## Trade-offs

| Choice | You gain | You pay |
|---|---|---|
| Static Kubernetes Secret | Simple and no extra service | Manual rotation and broad readers |
| External manager synced into Secrets | Central rotation and audit | A second copy still sits in the cluster |
| External manager mounted by a CSI driver | No stored cluster object needed | A node component in the startup path |
| Workload identity | No long-lived secret to leak | Requires the target service to trust your identity |

Use identity wherever the other side supports it. For third-party API keys, keep them in one manager and let a single egress service hold them, so that hundreds of pods do not. This limits who can copy a key, not who can use it, so the egress service must authenticate and limit its callers.

## Failure modes and debugging

| Symptom | Likely cause | What to check | Mitigation |
|---|---|---|---|
| Secret found inside an image | Passed as a build argument or copied then deleted | Image history and layer contents | Build-time secret mounts, rotate at once |
| Authentication errors after rotation | Cached value or overlap too short | Which version callers present | Reload on change, longer overlap |
| Job fails hours in at upload | Credential read once at start | Expiry against failure time | Refresh before expiry |
| New pods cannot start | Secrets manager unavailable | Manager health and mount events | Retry with backoff, keep warm replicas |
| Key appears in logs or traces | Settings object printed whole | Search logs for key prefixes | Masked types and pipeline redaction |

## Build it yourself

Run a small service that authenticates to a local store with a mounted credential.

1. Implement overlap rotation and rotate under continuous load.
2. Inject a failure: revoke the old version before consumers reload, then fix the ordering.
3. Stop the component that issues credentials and see which requests fail, and when.
4. Build an image that copies a fake key and deletes it, then recover the key from the layers.

Count failed requests during each rotation.

## Check your understanding

1. **Why is base64 in a Secret not protection?** It is a reversible encoding that needs no key.
2. **Who can read a namespace's Secrets besides those granted read access?** Anyone who can create pods there, by mounting them.
3. **Why prefer a mounted file to an environment variable?** It can be updated without restarting and is less likely to be dumped or inherited.
4. **What determines the rotation overlap?** Delivery delay, reload interval and the longest operation on the old credential.
5. **What does envelope encryption save during key rotation?** Re-encrypting the data itself.
6. **Why should configuration fail fast on unknown keys?** A typo would otherwise leave a safety setting at its default.

## Related topics

- [Workload isolation and container/runtime security](../07-03-workload-isolation/README.md)
- [Model access control, identity and authorisation](../07-04-model-access-control/README.md)
- [Network boundaries, private connectivity and egress controls](../07-07-network-boundaries-egress/README.md)
- [Model rollout, rollback and compatibility management](../05-08-rollout-and-rollback/README.md)
- [Checkpoint creation, storage, sharding and restore](../08-07-training-checkpoints/README.md)

## Further reading

- Kubernetes documentation, "Secrets" and "Encrypting Confidential Data at Rest".
- NIST Special Publication 800-57 Part 1, "Recommendation for Key Management".
