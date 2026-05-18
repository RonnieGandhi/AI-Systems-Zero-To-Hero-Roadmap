export const diagram1 = `
                              Distributed Storage Paradigm Classes
                              
       Block Storage                   File Storage                 Object Storage
   ┌──────────────────┐            ┌──────────────────┐          ┌──────────────────┐
   │ Database / VM    │            │ Multi-Server App │          │ Public API Client│
   └────────┬─────────┘            └────────┬─────────┘          └────────┬─────────┘
            │                               │                             │
     (FC / iSCSI Bus)                  (NFS / SMB)                   (HTTP / REST)
            ▼                               ▼                             ▼
   ┌──────────────────┐            ┌──────────────────┐          ┌──────────────────┐
   │ [Sector Blocks]  │            │  [Shared File]   │          │  [Flat Metadata] │
   │ Data / Log Files │            │  Config / Assets │          │ Photos / Videos  │
   └──────────────────┘            └──────────────────┘          └──────────────────┘`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
