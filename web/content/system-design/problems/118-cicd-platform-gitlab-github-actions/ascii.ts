export const architectureAscii = `
┌──────────────┐   ┌──────────────┐   ┌──────────────┐
│ Git VCS      │   │ Web UI /     │   │ Scheduled /  │
│ (push/PR)    │   │ API clients  │   │ manual runs  │
│ webhooks     │   │              │   │              │
└──────┬───────┘   └──────┬───────┘   └──────┬───────┘
       │ webhook          │ REST             │
┌──────▼──────────────────▼──────────────────▼────────────────────────────┐
│                         API Gateway / Edge                              │
│     (AuthN/AuthZ, rate limits, tenant routing, trace propagation)       │
└──────┬──────────────────────────────────────────────────────────────────┘
       │
┌──────▼──────────────────────────────────────────────────────────────────┐
│                    CI/CD Control Plane                                  │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │ Webhook     │  │ Pipeline     │  │ DAG          │  │ Fair-Share   │  │
│  │ Ingestor    │  │ Compiler     │  │ Scheduler    │  │ Queue Mgr    │  │
│  │(Git events) │  │ (YAML→DAG)   │  │(DAG planner) │  │              │  │
│  └──────┬──────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  │
│         │                │                 │                 │          │
│  ┌──────▼────────────────▼─────────────────▼─────────────────▼───────┐  │
│  │              Job Dispatch + Lease Manager (Redis/etcd)            │  │
│  │   claim job → assign runner → heartbeat lease → complete/fail     │  │
│  └──────┬────────────────────────────────────────────────────────────┘  │
└─────────┼───────────────────────────────────────────────────────────────┘
          │
┌─────────▼─────────┐   ┌─────────────────┐   ┌─────────────────────────┐
│  PostgreSQL       │   │  Kafka / Redis  │   │  Artifact Store (S3)    │
│  pipelines, jobs, │   │  job queues by  │   │  build outputs, logs,   │
│  DAG state, runs  │   │  priority+tenant│   │  Docker layer cache     │
│  (WAL durability) │   │ (message queue) │   │ (object storage)        │
└─────────┬─────────┘   └────────┬────────┘   └────────────┬────────────┘
          │                      │                         │
┌─────────▼──────────────────────▼─────────────────────────▼──────────────┐
│  Runner Fleet Manager (autoscaler)                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌─────────────┐  │
│  │ Ephemeral VM │  │ Container    │  │ Self-hosted  │  │ GPU runners │  │
│  │ pool (K8s)   │  │ runners      │  │ agents       │  │ (optional)  │  │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬──────┘  │
│         │ scoped secrets  │ OIDC → cloud    │ long-lived      │         │
│         │ at job start    │ IAM roles       │ registration    │         │
└─────────┼─────────────────┼─────────────────┼─────────────────┼─────────┘
          │                 │                 │                 │
┌─────────▼─────────────────▼─────────────────▼─────────────────▼─────────┐
│  Ephemeral Runner (isolated sandbox per job)                            │
│  clone repo → restore cache → inject secrets → run steps → upload logs  │
└─────────────────────────────────────────────────────────────────────────┘
`;

export const pipelineDagAscii = `
Pipeline DAG (stages + needs/dependencies):

  push webhook (Git VCS) → compile .gitlab-ci.yml / workflow YAML
                        │
                        ▼
              ┌─────────────────┐
              │  Stage: build   │  jobs: compile (matrix: node 18,20)
              └────────┬────────┘
                       │ needs: []
         ┌─────────────┼─────────────┐
         ▼             ▼             ▼
  ┌────────────┐ ┌────────────┐ ┌────────────┐
  │ test-unit  │ │ test-lint  │ │ sast-scan  │   parallel within stage
  │ needs:     │ │ needs:     │ │ needs:     │
  │ [compile]  │ │ [compile]  │ │ [compile]  │
  └─────┬──────┘ └─────┬──────┘ └─────┬──────┘
        └──────────────┼──────────────┘
                       ▼
              ┌─────────────────┐
              │ Stage: deploy   │  job: deploy-prod (needs: [test-unit, sast-scan])
              └─────────────────┘

Scheduler: topological sort → enqueue READY jobs → Redis dep counters
Matrix build: compile expands to compile:node18, compile:node20 (fan-out)
Failure policy: fail_fast cancels sibling matrix jobs; allow_failure on lint only
`;

export const runnerLifecycleAscii = `
Runner job lifecycle (ephemeral isolation):

  1. DISPATCH: scheduler assigns job_id → runner polls GET /jobs/claim
  2. LEASE:    SET job:lease:{id} runner_uuid NX EX 1800 (30 min + buffer)
  3. SETUP:    provision VM/container (30-90s) OR reuse warm pool slot
  4. CLONE:    git fetch from Git storage shard (shallow, cache ref)
  5. SECRETS:  POST /v1/secrets/runtime: scoped to repo+env, TTL = job duration
  6. CACHE:    restore S3 layer cache key = hash(lockfile + base image)
  7. EXECUTE:  run steps in sandbox (network egress policy per job)
  8. UPLOAD:   stream logs (chunked) + artifacts to object storage (S3)
  9. COMPLETE: PATCH /jobs/{id} status=success → trigger dependent jobs
  10. TEARDOWN: destroy VM, revoke secrets lease, release runner slot

Heartbeat: PATCH /jobs/{id}/heartbeat every 60s extends lease
Crash: lease expires → job requeued (idempotent steps via deduplication key)
`;
