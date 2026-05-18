export const diagram1 = `      Forward Proxy (Shields Clients)             Reverse Proxy (Shields Servers)
      
   ┌─────────┐                                 ┌─────────┐
   │ Client  │                                 │ Client  │
   └────┬────┘                                 └────┬────┘
        │                                           │
        ▼ (Outbound Query)                          ▼ (Inbound Query)
  ┌───────────┐                              ┌───────────────┐
  │  Forward  │ (Masks IP,                   │ Reverse Proxy │ (SSL, Cache,
  │   Proxy   │  Filters Sites)              │  (API Gateway)│  Steer Paths)
  └─────┬─────┘                              └──────┬────────┘
        │                                           │
        ▼                                    ┌──────┴──────┐
  ┌───────────┐                              ▼             ▼
  │ Internet  │                        ┌───────────┐ ┌───────────┐
  └───────────┘                        │ Service A │ │ Service B │
                                       └───────────┘ └───────────┘`;

export const diagram2 = ``;
export const diagram3 = ``;
export const diagram4 = ``;
export const diagram5 = ``;
