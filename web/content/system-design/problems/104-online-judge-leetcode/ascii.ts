export const architectureAscii = `
                               ┌────────────────┐
                               │    Clients     │
                               │  Browser / IDE │
                               └───────┬────────┘
                                       │
                      ┌────────────────┴─────────────────┐
                      │                                  │
                Static / media                     API requests
                      │                                  │
               ┌──────▼───────┐                  ┌───────▼─────────┐
               │     CDN      │                  │ DNS + Global LB │
               │ problem      │                  │ nearest healthy │
               │ statements   │                  │ region / DC     │
               │ static assets│                  └───────┬─────────┘
               └──────────────┘                          │
                                                         ▼
                                                 ┌───────────────┐
                                                 │  API Gateway  │
                                                 │ Auth / WAF /  │
                                                 │ rate limits   │
                                                 │ JWT validate  │
                                                 └───────┬───────┘
                                                         │
          ┌──────────────────┬──────────────────┬────────┴───────────────┐
          │                  │                  │                        │
   ┌──────▼────────┐  ┌──────▼─────────┐  ┌─────▼──────┐          ┌──────▼─────────┐
   │ Problem       │  │ Submission     │  │ Leaderboard│          │ Read / SSE API │
   │ Service       │  │ Service        │  │ Service    │          │                │
   │               │  │ validation     │  │ contest ID │          │ GET status     │
   │ problem CRUD  │  │ idempotency    │  │ partition  │          │ SSE connection │
   │ version bind  │  │ request hash   │  │ + live rank│          │ management     │
   │ test metadata │  │ contest context│  └─────┬──────┘          └───────┬────────┘
   └──────┬────────┘  └──────┬─────────┘        │                         │
          │                  │                  │                         │
    ┌─────▼──────┐           │           ┌──────▼────────┐                │
    │ Redis      │           │           │ Redis ZSET    │                │
    │ hot problem│           │           │ live contest  │                │
    │ metadata   │           │           │ leaderboard   │                │
    └─────┬──────┘           │           └──────┬────────┘                │
          │                  │                  │                         │
    ┌─────▼──────────────────▼───────┐   ┌──────▼──────────────┐          │
    │ PostgreSQL                     │   │ PostgreSQL          │          │
    │ problems + immutable           │   │ durable contest     │          │
    │ problem / test-suite versions  │   │ scores / accepted   │          │
    │ users + submission metadata    │   │ results             │          │
    │ durable submission results     │   │ authoritative owner │          │
    │ read replicas / read pool      │   └─────────────────────┘          │
    └──────────────┬─────────────────┘                                    │
                   │                                                      │
            ┌──────▼──────────┐                                           │
            │ Transactional   │                                           │
            │ Dispatch Outbox │                                           │
            │ submission job  │                                           │
            └──────┬──────────┘                                           │
                   │ relay                                                │
                   ▼                                                      │
        ┌────────────────────────────┐                                    │
        │ Kafka: submission-jobs     │                                    │
        │ keyed by submission_id     │                                    │
        │ execution metadata only    │                                    │
        └─────────────┬──────────────┘                                    │
                      │                                                   │
              ┌───────▼────────┐                                          │
              │ Execution      │                                          │
              │ Dispatcher /   │                                          │
              │ Worker Fleet   │                                          │
              │ fair scheduling│                                          │
              │ on-demand +    │                                          │
              │ spot capacity  │                                          │
              └───────┬────────┘                                          │
                      │                                                   │
                      ▼                                                   │
            Secure Sandbox Fleet                                          │
          Firecracker / gVisor MicroVMs                                   │
                      │                                                   │
                      │ result events                                     │
                      ▼                                                   │
        ┌────────────────────────────┐                                    │
        │ Kafka: results             │                                    │
        │ keyed by submission_id     │                                    │
        │ monotonic result sequence  │                                    │
        └─────────────┬──────────────┘                                    │
                      │                                                   │
             ┌────────▼─────────────┐                                     │
             │ Result Aggregator    │                                     │
             │ • sequence/idempotent│                                     │
             │   result handling    │                                     │
             │ • durable PostgreSQL │                                     │
             │ • Redis status cache │                                     │
             │ • leaderboard update │                                     │
             └───────┬──────┬───────┘                                     │
                     │      │                                             │
          ┌──────────▼─┐  ┌─▼───────────────┐                             │
          │ PostgreSQL │  │ Redis           │                             │
          │ final      │  │ latest status   │                             │
          │ verdict /  │  │ short TTL       │                             │
          │ runtime /  │  │ reconnect cache │                             │
          │ memory     │  └─────────────────┘                             │
          └────────────┘                                                  │
                     │                                                    │
                     │ result / status routing                            │
                     ▼                                                    │
          ┌───────────────────────────────┐                               │
          │ SSE / WebSocket Gateway       │◄──────────────────────────────┘
          │ SSE preferred for one-way     │
          │ status delivery               │
          │ Last-Event-ID reconnect       │
          └──────────────┬────────────────┘
                         │
                         └────────────────► Client

Data / trust boundaries:
• Private S3 stores source code, hidden test inputs, test manifests, and versioned artifacts.
• Expected outputs stay in trusted comparison infrastructure and never reach user code.
• PostgreSQL is authoritative for submission state, durable results, and contest score state.
• Redis accelerates hot problem reads, live leaderboard ranks, and reconnect status only.
• Each submission is bound to immutable problem/test-suite versions and a pinned runtime image.
• Accepted submission metadata and the dispatch job are committed transactionally before Kafka relay.
`;

export const executionEngineAscii = `
                         ┌───────────────────────────────────────┐
                         │ Kafka: submission-jobs                │
                         │                                       │
                         │ submission_id                         │
                         │ problem_version / test_suite_version  │
                         │ language + runtime_image_digest       │
                         │ S3 code pointer + execution limits    │
                         └──────────────────────┬────────────────┘
                                                │
                                       ┌────────▼─────────┐
                                       │ Execution Worker │
                                       │ / Dispatcher     │
                                       │                  │
                                       │ • fair scheduling│
                                       │ • per-user rate  │
                                       │   limits         │
                                       │ • fetch private  │
                                       │   S3 artifacts   │
                                       │ • verify hashes  │
                                       └────────┬─────────┘
                                                │
                  ┌─────────────────────────────┼─────────────────────────────┐
                  │                             │                             │
          ┌───────▼────────┐            ┌───────▼────────┐           ┌────────▼────────┐
          │   Sandbox 1    │            │   Sandbox 2    │           │    Sandbox N    │
          │    Python      │            │      Java      │           │       C++       │
          │ Firecracker /  │            │ Firecracker /  │           │ Firecracker /   │
          │ gVisor MicroVM │            │ gVisor MicroVM │           │ gVisor MicroVM  │
          ├────────────────┤            ├────────────────┤           ├─────────────────┤
          │ user program   │            │ user program   │           │ user program    │
          │ immutable test │            │ immutable test │           │ immutable test  │
          │ suite version  │            │ suite version  │           │ suite version   │
          │ pinned runtime │            │ pinned runtime │           │ pinned runtime  │
          ├────────────────┤            ├────────────────┤           ├─────────────────┤
          │ cgroups v2     │            │ cgroups v2     │           │ cgroups v2      │
          │ CPU / memory   │            │ CPU / memory   │           │ CPU / memory    │
          │ PID / I/O / FD │            │ PID / I/O / FD │           │ PID / I/O / FD  │
          │ namespaces     │            │ namespaces     │           │ namespaces      │
          │ seccomp policy │            │ seccomp policy │           │ seccomp policy  │
          │ no network     │            │ no network     │           │ no network      │
          │ read-only FS   │            │ read-only FS   │           │ read-only FS    │
          │ bounded output │            │ bounded output │           │ bounded output  │
          └───────┬────────┘            └───────┬────────┘           └───────┬─────────┘
                  │                             │                            │
                  └─────────────────────────────┼────────────────────────────┘
                                                │
                                                │ verdict + metrics
                                                │ bounded stdout / stderr
                                                ▼
                              ┌────────────────────────────────┐
                              │ Result Aggregator / Trusted    │
                              │ Comparison Path                │
                              │                                │
                              │ • compare output vs expected   │
                              │ • map TLE / MLE / compile /    │
                              │   runtime / system errors      │
                              │ • assign monotonic result seq  │
                              │ • idempotent PostgreSQL update │
                              │ • commit durable result before │
                              │   acknowledging Kafka result   │
                              └───────────────┬────────────────┘
                                              │
                            ┌─────────────────┼────────────────────┐
                            │                 │                    │
                     ┌──────▼─────┐    ┌──────▼──────┐      ┌──────▼──────┐
                     │ PostgreSQL │    │   Redis     │      │ Kafka       │
                     │ durable    │    │ latest      │      │ results     │
                     │ final      │    │ accepted    │      │ retained for│
                     │ result     │    │ status      │      │ replay      │
                     └────────────┘    └─────────────┘      └─────────────┘

Trusted test-data rule:
• Hidden test inputs are fetched only by trusted worker infrastructure.
• Expected outputs stay in trusted comparison infrastructure and are never exposed to user code.
• Source code and test data are fetched from private S3 using scoped access.
• One sandbox is used per submission, with all test cases executed inside that sandbox session.
• The supervisor enforces wall-clock timeout plus CPU, memory, PID, file-descriptor,
  I/O, and stdout/stderr limits.
`;
