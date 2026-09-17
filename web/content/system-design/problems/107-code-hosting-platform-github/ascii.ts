export const architectureAscii = `
                                              ┌──────────────────────────────┐
                                              │       Web UI Browser         │
                                              │  • PRs / Issues / Code       │
                                              │  • Reviews / Permissions     │
                                              └──────────────┬───────────────┘
                                                             │ HTTPS
                                                             ▼
                                              ┌──────────────────────────────┐
                                              │        L7 Web Gateway        │
                                              │      Auth / Rate Limit       │
                                              └──────────────┬───────────────┘
                                                             │
                                                             ▼
                                              ┌──────────────────────────────┐
                                              │           Web API            │
                                              │ • PR / Issue / Metadata CRUD │
                                              │ • Branch protection checks   │
                                              └───────┬──────────────┬───────┘
                                                      │              │
                                                      │              │
                                                      ▼              ▼
                                         ┌──────────────────┐  ┌──────────────────┐
                                         │ PostgreSQL       │  │ Redis            │
                                         │                  │  │                  │
                                         │ • users          │  │ • routing cache  │
                                         │ • repositories   │  │ • hot PR / diff  │
                                         │ • memberships    │  │   metadata       │
                                         │ • pull requests  │  │                  │
                                         │ • issues         │  │ cache aside only │
                                         │ • branch policy  │  └────────┬─────────┘
                                         │ • routing ptrs   │           │
                                         │                  │           │ fallback / refresh
                                         │ NOT authoritative│           │
                                         │ for Git refs     │           │
                                         └──────────────────┘           │
                                                                        │
     ┌──────────────────────────────┐                                   │
     │        Git CLI Client        │                                   │
     │   git push / fetch / clone   │                                   │
     └──────────────┬───────────────┘                                   │
                    │ SSH / HTTPS                                       │
                    ▼                                                   │
           ┌───────────────────────┐                                    │
           │ L4 / L7 Git Gateway   │                                    │
           │ • SSH / HTTPS ingress │                                    │
           │ • transport auth      │                                    │
           └───────────┬───────────┘                                    │
                       │                                                │
                       ▼                                                │
           ┌─────────────────────────────┐                              │
           │         Git Router          │◄─────────────────────────────┘
           │                             │
           │ • repo URL → shard mapping  │ 
           │ • replica / leader lookup   │
           │ • fencing epoch             │
           │ • public/private cache rules│
           └───────┬─────────────┬───────┘
                   │             │
          public clone/fetch     │ authenticated Git RPC
                   │             │
                   ▼             ▼
      ┌────────────────────┐  ┌────────────────────────────────────────────┐
      │ Edge Packfile Cache│  │          Storage RPC Fleet                 │
      │                    │  │                                            │
      │ • Public repos     │  │ • Native Git operations on local NVMe      │
      │ • Immutable cached │  │ • Quarantine incoming objects              │
      │   packfiles only   │  │ • Object reachability / integrity checks   │
      │ • No private data  │  │ • Branch protection + CAS ref validation   │
      └─────────┬──────────┘  │ • Push commits to repository write quorum  │
                │             │ • Clone/fetch from healthy read replicas   │
                ▼             │ • Pack generation / bitmap / commit graph  │
         Public clone traffic │ • Repair corrupted or lagging replicas     │
                              └──────────────────────┬─────────────────────┘
                                                     │
                                                     │ repository placement
                                                     ▼
                   ┌─────────────────────────────────────────────────────────┐
                   │             Repository Storage Group                    │
                   │                                                         │
                   │  ┌────────────────┐ ┌────────────────┐ ┌──────────────┐ │
                   │  │ Primary        │ │ Sync Replica   │ │ Sync Replica │ │
                   │  │ Leader         │ │ #2             │ │ #3           │ │
                   │  │                │ │                │ │              │ │
                   │  │ refs: AUTHORIT.│ │ committed      │ │ committed    │ │
                   │  │ local NVMe     │ │ object graph   │ │ object graph │ │
                   │  │ Git repo       │ │ + refs         │ │ + refs       │ │
                   │  └───────┬────────┘ └───────┬────────┘ └──────┬───────┘ │
                   │          └──────────────┬───┴─────────────────┘         │
                   │                         ▼                               │
                   │              Synchronous write quorum                   │
                   │              • fencing epoch                            │
                   │              • no split brain                           │
                   │              • push ACK after quorum commit             │
                   └─────────────────────────┬───────────────────────────────┘
                                             │
                                             │ asynchronous cross region
                                             ▼
                                  ┌──────────────────────────┐
                                  │ Cross Region DR Replica  │
                                  │ • async repository copy  │
                                  │ • explicit RPO           │
                                  │ • failover after fencing │
                                  └──────────────────────────┘

                    ┌───────────────────────────────────────────────────────┐
                    │                 LFS Object Storage                    │
                    │ • Large binaries live outside normal Git object graph │
                    │ • Authenticated object URLs and repository quotas     │
                    └───────────────────────────────────────────────────────┘
                                      ▲
                                      │ LFS upload / fetch
                                      │
                              Git Router / Web API

     Repository event path:

       Storage write + authoritative ref update
                         │
                         ▼
                    Durable push event
                         │
                         ▼
                       Kafka
                         │
            ┌────────────┼───────────────┐
            ▼            ▼               ▼
         Webhooks     PR workflows    CI integrations
            │            │               │
            └────────────┴───────────────┘

     Critical consistency rules:
       • Git refs are authoritative in the repository storage tier.
       • PostgreSQL stores relational metadata and routing pointers, not Git refs.
       • Pushes update refs through compare-and-swap semantics and commit to the write quorum before ACK.
       • Clone/fetch may use secondaries only when replica lag satisfies the read policy.
       • Immediate read-after-write requests are pinned to the primary until the required repository version is visible.
       • Public edge caches contain only cacheable public packfiles. Private repository responses are never shared through the public cache.
`;

export const gitObjectAscii = `
                    refs/heads/main
                           │
                           │ mutable pointer
                           ▼
                 [ Commit 8a7b... ]
                   │           │
          parent   │           │ tree
                   ▼           ▼
             [ Commit       [ Tree c93a... ]
               1f9d... ]       │
                               ├── "src/" ─────► [ Tree d11f... ]
                               │                  └── "main.go" ──► [ Blob e88a... ]
                               │
                               └── "README.md" ──► [ Blob b44f... ]

  • Blobs store file contents.
  • Trees map names and modes to blobs or subtrees.
  • Commits point to a root tree and parent commits.
  • Branch and tag refs are mutable metadata pointers, not Git objects.
`;

export const storageLayerAscii = `
                              Git Router
                                  │
                ┌─────────────────┼─────────────────┐
                │                 │                 │
                ▼                 ▼                 ▼
        repo_42 routing    replica health      fencing epoch
                │                 │                 │
                └─────────────────┼─────────────────┘
                                  ▼
                    ┌────────────────────────────┐
                    │ Repository Storage Group   │
                    │      failure domain        │
                    └─────────────┬──────────────┘
                                  │
        ┌─────────────────────────┼─────────────────────────┐
        │                         │                         │
        ▼                         ▼                         ▼
┌─────────────────┐        ┌────────────────┐        ┌────────────────┐
│ Storage Node 1  │        │ Storage Node 2 │        │ Storage Node 3 │
│ PRIMARY / LEADER│        │ SYNC REPLICA   │        │ SYNC REPLICA   │
│                 │        │                │        │                │
│ Local NVMe      │        │ Local NVMe     │        │ Local NVMe     │
│ repo_42 refs    │        │ repo_42 objects│        │ repo_42 objects│
│ authoritative   │        │ + refs         │        │ + refs         │
│ ref updates     │        │                │        │                │
│ object graph    │        │                │        │                │
└───────┬─────────┘        └───────┬────────┘        └───────┬────────┘
        │                          │                         │
        └───────────────┬──────────┴─────────┬───────────────┘
                        │                    │
                        ▼                    ▼
                 quorum commit       read / clone traffic
                        │                    │
                        ▼                    └──► healthy replicas
                 Push ACK only after
                 required quorum commit

  Failure handling:

  Primary loses quorum
        │
        ▼
  Fence stale leader
        │
        ▼
  Elect / promote healthy replica with committed state
        │
        ▼
  Router updates leader + fencing epoch
        │
        ▼
  Repair lagging / quarantined replicas before returning them to service

  Cross-region DR:

  Primary-region repository group
        │
        └────── asynchronous replication ──────► Secondary-region replica
                                               explicit RPO / failover policy
`;
