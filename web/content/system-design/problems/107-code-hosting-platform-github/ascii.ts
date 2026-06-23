export const architectureAscii = `
               ┌───────────────────────┐          ┌───────────────────────┐
               │    Git CLI Client     │          │    Web UI Browser     │
               │  (git push / fetch)   │          │ (View PRs, Code, CI)  │
               └───────────┬───────────┘          └───────────┬───────────┘
                           │ SSH / HTTPS                      │ HTTPS
               ┌───────────▼───────────┐          ┌───────────▼───────────┐
               │     L4 TCP Load       │          │     L7 HTTP Load      │
               │      Balancer         │          │       Balancer        │
               └───────────┬───────────┘          └───────────┬───────────┘
                           │                                  │
                           ▼                                  ▼
               ┌───────────────────────┐          ┌───────────────────────┐
               │      Git Router       │          │       Web API         │
               │    (e.g., Babeld)     │          │    (Ruby on Rails)    │
               └───────────┬───────────┘          └───────────┬───────────┘
                           │                                  │
           ┌───────────────┴───────────────┐                  │
           │                               │                  │
 ┌─────────▼─────────┐           ┌─────────▼─────────┐        │
 │  Auth & Routing   │           │    Redis Cache    │        │
 │     Service       │           │  (Repo Locations) │        │
 └─────────┬─────────┘           └─────────┬─────────┘        │
           │                               │                  │
           └───────────────┬───────────────┘                  │
                           │                                  │
               ┌───────────▼───────────┐                      │
               │   Storage RPC Fleet   │◄─────────────────────┘
               │    (e.g., Gitaly)     │  ← Translates RPC to Git native commands
               └───────────┬───────────┘
                           │ (Local Disk I/O)
               ┌───────────▼───────────┐
               │   Bare Repositories   │  ← ZFS / ext4 SSDs holding .git folders
               └───────────────────────┘
`;

export const gitObjectAscii = `
   [ Commit (Hash: 8a7b...) ]
   │
   ├── parent: [ Commit (Hash: 1f9d...) ]
   ├── author: "Alice <alice@test.com>"
   └── tree: ───┐
                ▼
           [ Tree (Hash: c93a...) ]
           │
           ├── "src/" ──────► [ Tree (Hash: d11f...) ]
           │                  └── "main.go" ──► [ Blob (Hash: e88a...) ]
           │
           └── "README.md" ──► [ Blob (Hash: b44f...) ]
`;

export const storageLayerAscii = `
                  [ Git Router ]
                         │
        (RPC: GetRepository(repo_id: 42))
                         │
     ┌───────────────────┼───────────────────┐
     ▼                   ▼                   ▼
┌──────────┐        ┌──────────┐        ┌──────────┐
│ Storage  │        │ Storage  │        │ Storage  │
│  Node 1  │        │  Node 2  │        │  Node 3  │
│ (Primary)│        │(Standby) │        │(Standby) │
├──────────┤        ├──────────┤        ├──────────┤
│ repo_42  │ ──WAL─►│ repo_42  │        │ repo_42  │
│ repo_99  │        │ repo_88  │        │ repo_11  │
└──────────┘        └──────────┘        └──────────┘
`;
