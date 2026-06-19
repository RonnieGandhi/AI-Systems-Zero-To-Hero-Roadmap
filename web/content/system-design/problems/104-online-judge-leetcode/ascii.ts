export const architectureAscii = `
  ┌───────────────┐        ┌───────────────────┐        ┌─────────────────────┐
  │               │        │                   │        │                     │
  │   User (UI)   ├───────►│    API Gateway    ├───────►│   Submission API    │
  │               │        │  (Rate Limiting)  │        │                     │
  └───────────────┘        └─────────┬─────────┘        └──────────┬──────────┘
                                     │                             │
                                     │                             │
                           ┌─────────▼─────────┐        ┌──────────▼──────────┐
                           │                   │        │                     │
                           │   Problem Serv.   │        │     Message Queue   │
                           │                   │        │   (Kafka / SQS)     │
                           └─────────┬─────────┘        └──────────┬──────────┘
                                     │                             │
                                     │                             │
                           ┌─────────▼─────────┐        ┌──────────▼──────────┐
                           │                   │        │                     │
                           │     Problem DB    │        │  Execution Engine   │
                           │   (PostgreSQL)    │        │  (Worker Fleet)     │
                           └───────────────────┘        └──────────┬──────────┘
                                                                   │
                                                                   │
                                                        ┌──────────▼──────────┐
                                                        │                     │
                                                        │    Result Store     │
                                                        │  (Redis / DynamoDB) │
                                                        └─────────────────────┘
`;

export const executionEngineAscii = `
  ┌───────────────────┐
  │  Task Fetcher     │
  │  (Polls Queue)    │
  └─────────┬─────────┘
            │
  ┌─────────▼─────────┐
  │  Job Dispatcher   │
  └─────────┬─────────┘
            │
  ┌─────────▼─────────┐         ┌─────────────────────┐
  │  Sandbox Manager  ├────────►│ Docker Container    │
  │  (Docker API)     │         │ - Read-only fs      │
  └───────────────────┘         │ - cgroups (RAM/CPU) │
                                │ - seccomp filters   │
                                └─────────────────────┘
`;
