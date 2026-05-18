export const diagram1 = `
                              Message Queue Architectural Topology
                              
  ┌──────────────┐             ┌────────────────────────────────┐             ┌──────────────┐
  │  Producers   │ ───Push───► │         Message Broker         │ ───Pull───► │  Consumers   │
  │ (App Servers)│             │ (FIFO Queue / Memory Buffer)   │             │ (Worker Pool)│
  └──────────────┘             └──────────────┬─────────────────┘             └──────┬───────┘
                                              │                                      │
                                              ▼ (After N Retries Fail)               ▼ (Ack / Commit)
                                       ┌──────────────┐                       ┌──────────────┐
                                       │ Dead Letter  │                       │   Database   │
                                       │ Queue (DLQ)  │                       │ (State Sync) │
                                       └──────────────┘                       └──────────────┘`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
export const diagram6 = ``;
