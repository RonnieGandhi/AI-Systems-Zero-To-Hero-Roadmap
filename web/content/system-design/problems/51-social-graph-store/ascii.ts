export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────────┐
│                          API Layer                                   │
│  POST /follow    DELETE /unfollow    GET /followers    GET /following│
│  GET /mutual-friends    GET /friend-suggestions                      │
└───────────────────────────┬──────────────────────────────────────────┘
                            │
                     ┌──────▼──────┐
                     │ Social Graph│
                     │ Service     │
                     └──────┬──────┘
                            │
         ┌──────────────────┼─────────────────┐
         │                  │                 │
  ┌──────▼──────┐    ┌──────▼──────┐   ┌──────▼──────┐
  │  Primary    │    │  Graph      │   │  Cache      │
  │  Store      │    │  Index      │   │  Layer      │
  │             │    │             │   │             │
  │  MySQL      │    │  TAO /      │   │  Redis      │
  │  (Vitess)   │    │  Neo4j /    │   │             │
  │  or         │    │  Custom     │   │ followers:  │
  │  Cassandra  │    │  adjacency  │   │  {uid} =    │
  │             │    │  list store │   │  sorted set │
  │  Source of  │    │             │   │             │
  │  truth for  │    │  Optimized  │   │ following:  │
  │  edges      │    │  for graph  │   │  {uid} =    │
  │             │    │  traversals │   │  sorted set │
  └──────┬──────┘    └─────────────┘   └─────────────┘
         │
         │ publish edge change
         ▼
  ┌────────────────────────────────────────┐
  │  Kafka (graph-events)                  │
  │  Consumers: notifications, feed fan-out│
  │  suggestion indexer, analytics         │
  └────────────────────────────────────────┘
`;
