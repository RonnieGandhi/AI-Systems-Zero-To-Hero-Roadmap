export const architectureAscii = `
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                                CI/CD REQUEST SOURCES                                        │
│                                                                                             │
│  Git push / PR / tag webhooks      Scheduled runs       Manual API trigger                  │
└───────────────────────┬───────────────────────┬───────────────────────┬─────────────────────┘
                        │                       │                       │
                        ▼                       ▼                       ▼
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                           API GATEWAY / EDGE                                                │
│                 AuthN/AuthZ, rate limits, tenant routing, trace propagation                 │
└───────────────────────────────────────┬─────────────────────────────────────────────────────┘
                                        │
                         ┌──────────────┴──────────────┐
                         │                             │
                         ▼                             ▼
┌──────────────────────────────────┐   ┌──────────────────────────────────────────────────────┐
│       WEBHOOK INGESTOR           │   │              MANUAL / SCHEDULED INGESTION            │
│ provider signature + timestamp   │   │ same compiler, persistence, and scheduling path      │
│ delivery ID deduplication        │   │ same compiler, persistence, scheduling path          │
└────────────────┬─────────────────┘   └──────────────────────────────┬───────────────────────┘
                 └─────────────────────────────┬──────────────────────┘
                                               ▼
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│                            CI/CD CONTROL PLANE                                              │
│                                                                                             │
│  ┌───────────────────┐    ┌───────────────────┐    ┌───────────────────┐                    │
│  │ Pipeline Compiler │───►│   DAG Scheduler   │───►│ Fair Share /      │                    │
│  │ YAML → DAG        │    │ dependencies,     │    │ Priority Queue    │                    │
│  │ stages, needs,    │    │ state transitions │    │ P0 / P1 / P2      │                    │
│  │ matrix, if        │    │ repair from DB    │    │ tenant caps / age │                    │
│  └───────────────────┘    └─────────┬─────────┘    └─────────┬─────────┘                    │
│                                     │                        │                              │
│                         ┌───────────▼────────┐               │                              │
│                         │ Redis ephemeral /  │◄──────────────┘                              │
│                         │ derived fast path: │                                              │
│                         │ dependency counters│                                              │
│                         │ queue ordering +   │                                              │
│                         │ execution leases   │                                              │
│                         └────────────────────┘                                              │
└────────────────────────────────────┬────────────────────────────────────────────────────────┘
                                     │
             accepted-trigger transaction: pipeline + jobs + deps + outbox
                                     │
                                     ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                          POSTGRESQL AUTHORITY                                                │
│                                                                                              │
│ pipeline_runs + jobs + job_dependencies + webhook_deliveries + tenant_quotas + outbox_events │
│ Durable DAG state, attempt metadata, idempotency state                                       │
└───────────────────────────────┬──────────────────────────────────────────────────────────────┘
                                │
                         transactional outbox
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│                                     KAFKA                                                    │
│                                                                                              │
│ pipeline-events: 256 partitions, repo ordered, outbox published                              │
│ jobs.dispatch.p0: merge / protected branch        32 partitions, 20% reserved capacity       │
│ jobs.dispatch.p1: default push / PR                128 partitions, keyed by tenant           │
│ jobs.dispatch.p2: scheduled / nightly              64 partitions                             │
│ RF=3, redelivery tolerated, DLQ + replay tooling                                             │
└────────────────────────────────────┬─────────────────────────────────────────────────────────┘
                                     │
                                     │ ready job dispatch
                                     ▼
┌────────────────────────────────────────────────────────────────────────────────────────────┐
│                          RUNNER FLEET MANAGER                                              │
│                                                                                            │
│  5M pipelines/day • ~25M jobs/day • 500K peak     ~50K warm pool     caps 500 / 5000       │
│                                                                                            │
│       ┌─────────────────┐   ┌─────────────────┐   ┌─────────────────┐   ┌───────────────┐  │
│       │ Ephemeral VM /  │   │ Kubernetes      │   │ Self-hosted     │   │ GPU runners   │  │
│       │ container pool  │   │ runner pool     │   │ agents          │   │ optional      │  │
│       └────────┬────────┘   └────────┬────────┘   └────────┬────────┘   └──────┬────────┘  │
└────────────────┼─────────────────────┼─────────────────────┼───────────────────┼───────────┘
                 │                     │                     │                   │
                 └─────────────────────┴──────────┬──────────┴───────────────────┘
                                                  ▼
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│                           EPHEMERAL RUNNER / JOB SANDBOX                                  │
│                                                                                           │
│  POST /v1/runners/claim → attempt_id + lease_token                                        │
│  SET job:lease:{job_id} <token> NX EX 1800                                                │
│                                                                                           │
│  clone at trigger SHA  →  restore cache  →  OIDC authentication  →  run steps             │
│  network / CPU / memory isolation       →  direct S3 artifact + log uploads               │
│                                                                                           │
│  heartbeat every 60s → conditional status update using attempt_id + lease token           │
│  crash / expired lease → reaper creates attempt → idempotency protects side effects       │
└───────────────────────┬───────────────────────┬──────────────────────┬────────────────────┘
                        │                       │                      │
                        ▼                       ▼                      ▼
               ┌────────────────┐     ┌──────────────────┐    ┌──────────────────────────────┐
               │ Code Hosting   │     │ Secrets Manager  │    │ S3 + Cache / Logs / Artifacts│
               │ clone + commit │     │ + KMS            │    │ direct presigned upload      │
               │ status checks  │     │ OIDC scoped      │    │ 7d artifacts / 30d logs      │
               └────────────────┘     │ credentials      │    └──────────────────────────────┘
                                      └──────────────────┘

Control plane recovery:
PostgreSQL is authoritative → Redis dependency state can be rebuilt.
Transactional outbox replays durable events → expired leases create new attempts.
Stale runner updates are rejected by attempt and lease checks.
`;

export const pipelineDagAscii = `
Pipeline DAG (stages + needs/dependencies + matrix):

  Git push / PR / manual trigger
                │
                ▼
      ┌───────────────────────┐
      │ Compile YAML → DAG    │
      │ validate acyclic graph│
      │ expand matrix jobs    │
      └───────────┬───────────┘
                  │
        Stage: build
                  │
        ┌─────────┴─────────┐
        ▼                   ▼
┌────────────────┐  ┌────────────────┐
│ compile:node18 │  │ compile:node20 │
└────────┬───────┘  └────────┬───────┘
         │                   │
         └──────────┬────────┘
                    │ needs: [compile:*]
                    ▼
             Stage: test
       ┌────────────┼─────────────┐
       ▼            ▼             ▼
┌────────────┐ ┌────────────┐ ┌────────────┐
│ test-unit  │ │ test-lint  │ │ sast-scan  │
│ needs      │ │ needs      │ │ needs      │
│ compile:*  │ │ compile:*  │ │ compile:*  │
└─────┬──────┘ └─────┬──────┘ └─────┬──────┘
      │              │              │
      │              │ allow_failure│
      │              │ on lint only │
      │              │              │
      └──────────────┴───────┬──────┘
                             │
                             │ needs: [test-unit, sast-scan]
                             │
                             ▼
                    Stage: deploy
              ┌─────────────────────────┐
              │      deploy-prod        │
              │ protected branch / P0   │
              └─────────────────────────┘

Execution semantics:
  • Stages provide implicit barriers.
  • needs creates explicit dependency edges and can allow eligible jobs to cross stage barriers.
  • Redis dependency counters are a derived fast path, while PostgreSQL job state is authoritative.
  • Each completed prerequisite decrements the child counter exactly once before READY enqueue.
  • Failed prerequisites cascade SKIPPED unless allow_failure permits continuation.
  • fail_fast cancels sibling matrix attempts.
  • Every expanded matrix instance has a unique job identity and matrix_instance_key.
  • CANCEL_REQUESTED → runner stop → terminal update only for the current attempt.
`;

export const runnerLifecycleAscii = `
Runner job lifecycle (ephemeral isolation + lease / attempt safety):

  1. DISPATCH
     Scheduler emits durable ready job event → runner fleet manager consumes the priority lane.

  2. CLAIM + LEASE
     POST /v1/runners/claim
     SET job:lease:{job_id} <unique_lease_token> NX EX 1800
     Successful claim returns job_id, pipeline_id, attempt_id, lease_token, labels, timeout.

  3. PROVISION
     Provision ephemeral VM/container in 30-90s OR allocate a pre-warmed runner.
     Verify immutable signed runner image and required labels before execution.

  4. CLONE
     Fetch repository state at the trigger commit SHA from the code hosting storage shard.

  5. SECRETS / IDENTITY
     Runner presents OIDC JWT.
     Control plane validates issuer, audience, subject, signature, and expiry.
     Resolve repo + environment secret scope.
     Fetch short-lived secrets / cloud credentials.
     Fork PRs from untrusted contributors receive an empty secret scope.

  6. CACHE RESTORE
     Restore organization-scoped content-addressable dependency / Docker cache.
     Pull requests use isolated cache namespaces.

  7. EXECUTE
     Run steps inside an isolated sandbox with CPU, memory, syscall, and egress controls.

  8. HEARTBEAT
     PATCH /v1/jobs/{job_id}/heartbeat every 60s.
     Renewal requires the current attempt_id + lease_token.

  9. UPLOAD
     Request job-scoped presigned URLs and stream log chunks to S3 every 5s.
     Upload artifacts directly to S3. Finalize the artifact manifest on completion.

 10. COMPLETE
     PATCH /v1/jobs/{job_id} with current attempt_id + terminal status.
     Scheduler performs a conditional state transition and emits durable Kafka events.
     Deployment side effects use idempotency keys.

 11. CANCEL
     POST /v1/jobs/{job_id}/cancel → CANCEL_REQUESTED.
     Runner stops on the next control heartbeat.
     Cancellation completes only for the current attempt. Completed work wins the race.

 12. TEARDOWN
     Destroy VM/container, revoke dynamic secret leases, clean process state,
     release runner capacity, and finalize logs / artifact manifests.

Crash recovery:
  lease expires → reaper detects stale attempt every 30s
  → create new attempt up to 3 retries with exponential backoff
  → stale runner updates return 409 / are ignored
  → idempotency keys prevent duplicate external side effects.
`;
