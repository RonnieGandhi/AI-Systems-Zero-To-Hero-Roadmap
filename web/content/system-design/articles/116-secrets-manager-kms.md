A secrets manager holds the keys to everything else. It has to answer in milliseconds, stay up when every service depends on it, and still prove who read what, seven years later.

> **The answer in 30 seconds.** Encrypt each secret version with its own data key, and encrypt that data key with a master key that never leaves a hardware module. Authenticate workloads by identity, check policy on every read, record the audit event before answering, and rotate with two valid credentials overlapping.

## Functional requirements

1. Store versioned secrets and read the current or a given version by path.
2. Enforce per-path read, write and deny rules for each tenant.
3. Rotate credentials on a schedule without breaking clients.
4. Issue short-lived database credentials and revoke them.
5. Audit every access, including refusals and emergency access.

**Out of scope:** building the hardware security module, a public certificate authority and the identity provider.

**Ask before designing:** how many reads a second, how quickly must a revoked permission stop working, and may a read ever succeed without an audit record?

## Non-functional requirements

| Requirement | Target | What it forces |
|---|---|---|
| Confidentiality | No plaintext secret or key on disk or in logs | Envelope encryption |
| Read latency | p99 under 50 ms cached, 200 ms cold | A short-lived key cache |
| Availability | 99.99% for reads | Regional replicas |
| Audit | No access without a durable record, searchable within 5 s | Record before respond |
| Retention | Audit kept 7 years, tamper evident | Write-once archive |
| Disaster recovery | Cross-region lag under 5 s at p99 | Replicated data and keys |

## Capacity estimates

Take 100,000 workloads, 10 million secret versions of about 2 KB and 50,000 reads a second.

| Estimate | Working | So what |
|---|---|---|
| Secret data | 10M × 2 KB = 20 GB | Storage is trivial |
| Key operations | 80% cache hits on 50K leaves 10K a second to the module | Beyond it you need more hardware or longer caching |
| Module concurrency | 10K × 10 ms = 100 calls in flight | Latency and quota matter |
| Audit | 50K reads plus other calls, 55,000 events a second × 500 bytes = 2.4 TB a day | Audit is the big data system |
| Retention | About 400 GB a day compressed × 7 years = 1 PB | Cheap archive storage, not a database |
| Leases | 10% of workloads × 2 = 20,000 live, hourly expiry ≈ 6 revocations a second | A small job, but it must never stop |

The sentence to say: **the secrets are tiny, the audit trail is enormous and the hardware module is the bottleneck.** See [back-of-the-envelope estimation](/system-design/core-concepts/01-back-of-the-envelope-estimation).

## Core entities

| Entity | Holds | Found by |
|---|---|---|
| Secret | Path, current version pointer, rotation settings | `(tenant_id, path)` |
| Secret version | Status, wrapped data key, master key version, ciphertext reference | `(secret_id, version)` |
| Policy | Allow and deny rules, with a version | Tenant and principal |
| Lease | Database user, expiry, state | Lease id, and expiry time |
| Audit event | Who, what, outcome, hash of the previous event | Tenant and time |

```
secrets   (id PK, tenant_id, path, current_version, rotation_policy)
          UNIQUE (tenant_id, path)
versions  (secret_id, version, status, wrapped_dek, cmk_id, cmk_version,
           nonce, blob_ref, grace_until)          PK (secret_id, version)
          UNIQUE (secret_id) WHERE status = 'CURRENT'
          UNIQUE (secret_id) WHERE status = 'PENDING'
leases    (id PK, tenant_id, principal, db_user, expires_at, max_expires_at,
           status, retry_at)                      INDEX (status, expires_at)
policies  (tenant_id, path_pattern, principals, capabilities, version)
```

PostgreSQL holds metadata and policy, with row-level security on `tenant_id`. Object storage holds ciphertext, and only the module holds master keys. The two partial unique indexes mean a secret can never have two current versions or two rotations in flight.

## API design

```
GET  /v1/secrets/{path}?version=current&minVersion=7   -> {version, value}
PUT  /v1/secrets/{path}          Idempotency-Key, If-Match   -> {version}
POST /v1/secrets/{path}/rotate
POST /v1/creds/{role}            -> {username, password, leaseId, ttl}
POST /v1/leases/{id}/renew | /revoke
```

- `minVersion` lets a caller that just wrote insist on a fresh read. A replica that has not caught up forwards to the home region or fails, never returns the older value.
- `If-Match` carries the version the writer saw. If two admins write at once, the second gets 412 instead of silently overwriting.
- Issuing credentials is not idempotent: each success creates a new database user, and an unclaimed one dies with its lease. Renew and revoke are idempotent.
- Reads are rate limited per principal, so one compromised workload cannot drain the store.

## High-level design

### What do you send to the hardware module?

| | Encrypt every secret with the master key | Envelope encryption |
|---|---|---|
| Module traffic | Every byte of every secret | Only small data keys |
| Master key rotation | Re-encrypt all secrets | Re-wrap data keys, or keep old key versions |
| One leaked data key | Not applicable | Exposes one version |
| Payload size | Limited by the module | Any size |

**My advice:** envelope encryption. Generate a random AES-256-GCM data key per version, encrypt the secret locally, ask the module to wrap the data key, and store only the wrapped form.

> Durability of the pieces is covered in [Object Storage and CDN](/system-design/technologies/object-storage-and-edge) and [PostgreSQL](/system-design/technologies/postgresql-for-authoritative-state).

### Draw this

```board
group green Read and write path: client edge service kms
group blue Audit path: auditlog archive

client [0,0] white: Workload | identity token | or mTLS cert
edge [1,0] white: Auth and policy | deny beats allow
service [2,0] blue: Secret service | decrypt in memory | 60 s data key cache
kms [3,0] green: KMS and HSM | master keys | never leave

jobs [2,2] red: Rotator and revoker | versions and leases
target [3,2] white: Target database | users set and dropped
db [2,1] yellow: PostgreSQL | versions, policy | wrapped keys
blobs [3,1] yellow: Object storage | ciphertext

auditlog [1,1] purple: Audit log | replicated append | before the response
archive [0,1] yellow: Audit archive | write once | hash chained

client -> edge
edge -> service
service -> kms
service -> db
service -> blobs
jobs ..> db
jobs ..> target
service -> auditlog
auditlog ..> archive
```

On a real whiteboard, build it up in this order:

1. **Store and read:** authenticate, check policy, encrypt with a data key.
2. **Protect the master key:** move wrapping into a module and cache data keys briefly.
3. **Prove access:** durable audit before the response, then archive.
4. **Secrets get old:** rotation with overlap, and leased database credentials.

### One secret, end to end

1. An admin writes `prod/db/payments`. The service checks write permission for that path.
2. It generates a data key, encrypts the value and asks the module to wrap the key.
3. It uploads the ciphertext, then inserts the version and moves the current pointer in one transaction.
4. A payments pod starts and presents its platform identity token. No password is baked into its image.
5. The service verifies the token, evaluates policy and loads the version row.
6. It unwraps the data key, from cache or the module, fetches the ciphertext and decrypts in memory.
7. It stores the audit event, returns the value and drops its buffers.
8. A month later the rotator creates a second credential, tests it and makes it current. The pod picks it up on its next refresh.

## Deep dives

### How is one secret actually encrypted?

**The obvious approach** is to turn on database encryption. That protects a stolen disk and nothing else: anyone who can query the table, including a DBA or a SQL injection, reads plaintext.

**Instead**, the application encrypts before anything is stored, in three layers:

```diagram
root key   (inside the HSM, never exported)
   | wraps
master key (one per tenant or environment, never exported)
   | wraps
data key   (random, one per secret version, stored only wrapped)
   | encrypts
secret value
```

AES-256-GCM gives secrecy and tamper detection. Two details matter. The nonce must never repeat under one key, which one key per version makes easy. And pass `tenant_id, secret_id, version` as **additional authenticated data**. An attacker with write access to storage who copies tenant B's ciphertext and wrapped key into tenant A's row then gets a decryption failure, not tenant B's secret. Give the module the same values as its encryption context, so the wrap is bound too.

**Write order:** upload the blob under a new name, then commit the row that points at it. A crash in between leaves an orphan blob that a sweeper removes. The other order leaves a current version with nothing behind it.

### How does a read work, and what may be cached?

**The obvious approach** unwraps the data key in the module on every read. That is 50,000 calls a second against a budget of about 10,000, each adding 5 to 15 ms, and a brief module fault stops every service.

**Instead:**

1. Verify the workload's identity and derive the tenant from it, never from the path alone.
2. Check policy. The tenant boundary comes first, an explicit deny wins and the default is deny.
3. Load the version row, then the ciphertext.
4. Get the data key from cache, or ask the module to unwrap it.
5. Decrypt in memory, record the audit event, respond, wipe the buffers.

| Cached | Where and how long | The rule |
|---|---|---|
| Data key | Redis, 60 s, encrypted again with a service key | Plaintext keys exist only in service memory |
| Policy decision | 60 s, key includes the policy version | A policy change bumps the version |
| Ciphertext | Safe to cache, it is useless alone | Keyed by version, so never stale |
| Plaintext secret | Not on the server | Clients may hold it in memory briefly |

The key cache never grants access: policy is checked on every read. To revoke quickly, publish the new policy version and have readers confirm it. If a reader misses the message, the 60 second expiry is the worst case, so state that bound.

**What breaks:** the module goes down. Unexpired cached keys still serve for up to a minute, and a miss **fails closed**. That is why clients keep the last good value in memory. Wiping memory is best effort in garbage-collected languages, so say that too.

### How do you rotate a database password without an outage?

**The obvious approach** generates a new password, runs `ALTER USER` and saves version 8. Every client still holding version 7 now fails to connect until it refetches. Version labels in your store cannot make the database accept two passwords.

**Instead**, keep **two real credentials** alive: two database users, or a database that supports two passwords.

```diagram
two users: app_a (CURRENT) and app_b (idle)
1. save new app_b password as PENDING
2. set that password on app_b in the database
3. log in as app_b and run a test query
4. promote: app_b version CURRENT, app_a version DEPRECATED
5. after the grace period (48 h) app_a is idle and ready for next time
```

Save before you change. If the rotator dies after step 2, another reads the `PENDING` row and sets the same password again, which is harmless. The one-pending index stops two rotators inventing different ones. Step 4 is one transaction with a condition:

```
UPDATE versions SET status = 'DEPRECATED', grace_until = now() + interval '48 hours'
 WHERE secret_id = :s AND version = :old AND status = 'CURRENT';
UPDATE versions SET status = 'CURRENT'
 WHERE secret_id = :s AND version = :new AND status = 'PENDING';
UPDATE secrets SET current_version = :new
 WHERE id = :s AND current_version = :old;
```

Unless each changes one row, roll back. A failed test leaves the old version current. Clients refetch on a timer, say every 5 minutes, and immediately on an authentication failure.

**The trap:** the next rotation changes `app_a`. Before it does, check the database for recent `app_a` logins. A job that cached the password at startup months ago is still there.

### How do dynamic credentials get revoked?

Each workload asks for its own database user with a one-hour lease. A leak exposes one workload until that lease ends, and the database log shows which one. Cap renewal, say at 24 hours.

**The obvious approach** is a timer in the service that issued it. Restart the service and the user lives forever.

**Instead**, the lease is a row, written before the user is created, and revokers poll it:

```
UPDATE leases SET status = 'REVOKING', retry_at = now() + interval '1 minute'
 WHERE id IN (SELECT id FROM leases
               WHERE status IN ('ACTIVE','REVOKING') AND expires_at < now()
                 AND (retry_at IS NULL OR retry_at < now())
               ORDER BY coalesce(retry_at, expires_at)
               LIMIT 100 FOR UPDATE SKIP LOCKED)
RETURNING id, db_user;
```

`retry_at` keeps other revokers off a row in progress, and stops 100 leases on an unreachable database from blocking all the rest. Renew updates only rows that are still `ACTIVE`, so it cannot revive a lease being revoked. Then disable the login, end its open sessions, drop the user and mark the row `REVOKED`. Each step is safe to repeat, so a failure is retried.

Also create the user with a database-side expiry (`VALID UNTIL` in PostgreSQL), and extend it on renewal, so a dead revoker cannot leave new logins open. It does not close sessions already connected, which is why the revoker still matters.

> A lease needs this kind of state check, as in [Leases and Fencing](/system-design/playbooks/control-plane-and-fencing).

### How do you guarantee the audit trail?

**The obvious approach** logs asynchronously after responding. A crash in that gap hands out a secret with no record.

**Instead**, return a secret only after its audit event is stored on more than one machine, such as a Kafka append acknowledged by at least two replicas (`acks=all`, `min.insync.replicas=2`). This costs a few milliseconds of a 50 ms budget. If it cannot be stored, fail the request. A local file is faster, but dies with its disk, so name that gap if you choose it.

A record says who, which tenant, which path and version, from where, and the outcome, plus a request id you can follow in traces. It never holds the value. Refusals and emergency access are recorded the same way, since a burst of denials is often the first sign of a stolen identity. The event says the service was about to release the secret, not that the client received it, and that is the safe direction to be wrong in.

Consumers move events into a searchable store and into write-once storage. The archiving consumer, one writer per partition, stamps each record with the hash of the previous one, so editing or deleting an archived record breaks the chain. Save the latest hash in a separate security account, or an attacker can rewrite the whole chain. The queue keeps days, not seven years.

> See [Kafka Internals](/system-design/core-concepts/18-kafka-architecture-and-guarantees).

### What breaks, and what happens next?

| Failure | What the user sees | How you recover |
|---|---|---|
| Module or KMS down | Cold reads fail, hot ones work for 60 s | Fail over to another module zone, pause rotations |
| Redis lost | Slower reads | Refill, with admission limits so the module survives |
| Audit log unavailable | Reads fail | Restore it. Do not switch auditing off |
| Database primary dies | Writes pause | Promote a synchronous replica |
| Rotation test fails | Nothing | Old version stays current, page the owner |
| Target database unreachable | New leases fail | Retry revocations until they succeed |

## Trade-offs

| Choice | You gain | You give up |
|---|---|---|
| Cache data keys 60 s | Speed and tolerance of module blips | A short exposure window |
| Audit before response | No unrecorded access | Audit outage stops reads |
| Dynamic credentials | Small blast radius | Dependence on the target database |
| Long rotation grace | Easy rollout | Old credential lives longer |
| Fail closed | No unauthorised access | Downtime in some failures |

## What costs candidates the offer

| They say | Say this instead |
|---|---|
| "Encrypt the database and we are done" | That protects disks. Use envelope encryption with keys held elsewhere |
| "Services authenticate with an API key" | Then where is that key stored? Use platform workload identity |
| "Rotate by writing a new version" | The old and new credential must both work during rollout |
| "Audit asynchronously" | Store the event durably first, process it later |
| "Cache secrets for an hour for speed" | Say what revocation now takes, and cache less |
| "Kafka keeps the audit for seven years" | The log buffers days. Write-once storage keeps years |

**How deep to go:** with one to two years of experience, envelope encryption, access control and versioning are a strong answer. Senior candidates are expected to cover rotation overlap, cache trade-offs, audit guarantees and failure behaviour.

## 60-second recall

- **Keys:** data key per version, wrapped by a master key in hardware, bound to its tenant and path.
- **Read:** identity, policy, unwrap or cache, decrypt, audit, respond.
- **Rotation:** two live credentials, save, set, test, promote.
- **Dynamic:** one user per lease, revoke by state change then drop.
- **Audit:** replicated append first, hash chain and write-once later.
- **Numbers:** 20 GB of secrets, 2.4 TB of audit a day.
- **Line to remember:** if you cannot record it, do not release it.

:::depth Senior | The first secret | How does a workload prove who it is without already holding a password?
Let the platform vouch for it. A cloud instance role, a Kubernetes service account token or a SPIFFE certificate is issued by something that already knows where the workload runs.

The secrets manager verifies the signature, issuer, audience and expiry, maps the identity to policies and issues a short session token. Nothing long-lived is baked into an image or environment file.

The audience check matters: without it, a token a pod sends to some other service can be replayed against you.

For CI jobs, use the pipeline's OIDC token and restrict it by repository and branch. A rule that matches `repo:acme/*` lets any branch of any repository, including one a new joiner just created, read production secrets. Match the exact repository and a protected branch or environment.

Human operators are different. Send them through single sign-on with a second factor, give them write access by default and not read access, and treat a human reading a production secret as an event worth alerting on.
:::

:::depth Senior | Master key rotation and deletion | You rarely need to touch the secrets.
Most key services keep old master key versions for unwrapping and use the newest for wrapping, so rotation costs nothing immediately.

To **retire** an old version you re-wrap every data key that uses it. The module can do this without returning the plaintext key to you, and ciphertext is untouched. At 500 re-wraps a second, 10 million take about 6 hours, so run it in the background, checkpoint progress and make each row update conditional on the old key version. Disable the old version only when a count shows no rows left.

A compromised master key is different. Re-wrapping does not help if the attacker already copied wrapped keys and used the old key. Rotate the secrets themselves.

Deleting every copy of a wrapped data key makes its ciphertext unreadable, even in backups of that ciphertext. This is crypto erasure. Old metadata backups still hold the wrapped key, so their retention decides when erasure is complete. Soft-delete for 30 days first, since this cannot be undone.
:::

:::depth Senior | Break-glass access | Emergencies need a door, not a hole.
When normal policy blocks an on-call engineer at 3 a.m., allow a request for temporary elevated access.

- A second person approves it, and nobody approves their own.
- The requester proves their identity again with a second factor.
- It is scoped to specific paths and expires in an hour or so.
- It alerts the security team at once.
- Every read is audited with the incident number.
- Afterwards, rotate what was read, because a person has now seen it.

Grant read on the named paths only, never a role that can edit policy.

It never skips authentication or audit. If the approval system itself is down, have a sealed, tested offline procedure, such as a recovery key split between several people, and treat its use as an incident.

Rehearse it. A break-glass path that nobody has used in a year will fail on the night, often because it depends on the thing that is down.
:::

:::depth Staff | A second region | Reads can fail over. Writes need one owner.
Give each secret a home region for writes. Replicate metadata and ciphertext, and use multi-region master keys or wrap the data key once per region, so the secondary can decrypt on its own.

The secondary may be seconds behind, including on **policy**, so a revoked principal might still read there briefly. Have replicas track their lag, bound it at a few seconds and refuse reads when it is exceeded. For secrets that cannot tolerate that, send the read home and accept the latency.

Promoting a new home region must fence the old one, or both accept different version 8s. Accept that writes pause during the decision, and that the last few seconds of writes may be lost if replication was asynchronous. A lost write during rotation is the nasty case: the database has the new password and your replica does not. Recover by rotating that secret again with admin access, and keep the list of rotations in flight so you know which ones.
:::

:::depth Staff | When your dependency is everyone's dependency | Plan for the fleet starting at once.
After a large restart, 100,000 workloads ask for secrets together. Have clients cache in memory with jittered refresh, retry with backoff and keep using a still-valid credential if a refresh fails. A sidecar that fetches once per pod and serves the application locally removes most of the request load.

Protect the module with admission limits per tenant and merge concurrent unwraps of the same data key into one call. After a cold cache, a thousand pods of one service need one unwrap, not a thousand.

Also avoid circular startup: the secrets manager must not need a secret from itself to boot. Its own database credentials and unseal keys come from the platform. Draw the dependency graph for a full datacentre restart and check there is no loop through DNS, identity or the certificate issuer.

At ten times the load, 500,000 reads a second, the module and the audit log both break first. The answer is client caching, not a bigger module.
:::
