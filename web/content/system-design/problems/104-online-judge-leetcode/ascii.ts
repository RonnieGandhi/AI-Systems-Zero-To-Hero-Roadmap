export const architectureAscii = `
                              ┌──────────────┐
                              │   Clients    │
                              │ (Browser/IDE)│
                              └──────┬───────┘
                                     │
                              ┌──────▼──────┐
                              │    CDN      │  ← Cache static assets & test case descriptions
                              └──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │   DNS +     │
                              │  Global LB  │  ← Routes to nearest active DC
                              └──────┬──────┘
                                     │
                              ┌──────▼──────┐
                              │ API Gateway │  ← Rate limiting, auth, WAF, JWT validation
                              └──────┬──────┘
                                     │
              ┌──────────────────────┼─────────────────────────┐
              │                      │                         │
       ┌──────▼──────┐       ┌───────▼────────┐       ┌────────▼───────┐
       │   Problem   │       │   Submission   │       │  Leaderboard   │
       │   Service   │       │    Service     │       │    Service     │
       └──────┬──────┘       └───────┬────────┘       └────────┬───────┘
              │                      │                         │
       ┌──────▼──────┐        ┌──────▼───────┐          ┌──────▼──────┐
       │    Redis    │        │    Kafka     │          │    Redis    │
       │   Cluster   │        │ (Code Subs)  │          │ (Sorted Set)│
       │  (Problems) │        └──────┬───────┘          └──────┬──────┘
       └──────┬──────┘               │                         │
              │               ┌──────▼───────┐          ┌──────▼──────┐
       ┌──────▼──────┐        │   Execution  │          │ PostgreSQL  │
       │ PostgreSQL  │        │  Dispatcher  │          │ (Rankings)  │
       │ (Problems & │        └──────┬───────┘          └─────────────┘
       │  Test Cases)│               │
       └─────────────┘        ┌──────▼───────┐
                              │    Worker    │
                              │    Fleet     │  ← Pulls code, runs sandboxes
                              │ (MicroVMs)   │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │   Database   │
                              │ (Submissions)│  ← Stores code, status, metrics
                              └──────────────┘
`;

export const executionEngineAscii = `
               ┌───────────────────────┐
               │    Kafka Topic        │  ← Code, Language, Problem ID
               │   (submissions)       │
               └───────────┬───────────┘
                           │
                 ┌─────────▼─────────┐
                 │ Execution Worker  │
                 │    (Node/Go)      │
                 └─────────┬─────────┘
                           │
         ┌─────────────────┼─────────────────┐
         │                 │                 │
 ┌───────▼───────┐ ┌───────▼───────┐ ┌───────▼───────┐
 │   Sandbox 1   │ │   Sandbox 2   │ │   Sandbox N   │  ← Firecracker / gVisor MicroVMs
 │   (Python)    │ │    (Java)     │ │    (C++)      │
 ├───────────────┤ ├───────────────┤ ├───────────────┤
 │ ┌───────────┐ │ │ ┌───────────┐ │ │ ┌───────────┐ │
 │ │ user code │ │ │ │ user code │ │ │ │ user code │ │
 │ ├───────────┤ │ │ ├───────────┤ │ │ ├───────────┤ │
 │ │ test cases│ │ │ │ test cases│ │ │ │ test cases│ │
 │ └───────────┘ │ │ └───────────┘ │ │ └───────────┘ │
 └───────┬───────┘ └───────┬───────┘ └───────┬───────┘
         │                 │                 │
         └─────────────────┼─────────────────┘
                           │
                 ┌─────────▼─────────┐
                 │  Result Aggregator│
                 │   (Async Writer)  │
                 └─────────┬─────────┘
                           │
                 ┌─────────▼─────────┐
                 │ PostgreSQL / S3   │  ← Final results saved, sent via SSE/WS
                 └───────────────────┘
`;
