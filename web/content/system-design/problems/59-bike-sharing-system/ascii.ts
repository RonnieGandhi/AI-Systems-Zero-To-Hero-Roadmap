export const architectureAscii = `
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  Mobile App  │     │  Kiosk       │     │  RFID Card   │
│  (User)      │     │  (Station)   │     │  Tap         │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │
       └────────────────────┼────────────────────┘
                            │
                     ┌──────▼───────┐
                     │  API Gateway │
                     └──────┬───────┘
                            │
        ┌───────────────────┼───────────────────┐
        │                   │                   │
 ┌──────▼──────┐    ┌───────▼─────┐    ┌────────▼─────────┐
 │  Trip       │    │  Station    │    │  User/Member     │
 │  Service    │    │  Service    │    │  Service         │
 │  (Rent,     │    │  (Avail-    │    │  (Auth, billing, │
 │  Return,    │    │  ability,   │    │   membership)    │
 │  Pricing)   │    │  Status)    │    │                  │
 └──────┬──────┘    └──────┬──────┘    └──────────────────┘
        │                  │
 ┌──────▼──────┐    ┌──────▼──────┐
 │  Bike       │    │  Dock       │
 │  Service    │    │  Controller │ ← Communication with physical docks
 │  (Lock/     │    │  Service    │   (unlock command, dock sensor)
 │  Unlock,    │    │             │
 │  GPS, E-    │    │             │
 │  bike)      │    │             │
 └──────┬──────┘    └───────┬─────┘
        │                   │
        └───────────┬───────┘
                    │
             ┌──────▼───────┐
             │    Kafka     │
             │  trip-       │
             │  completed,  │
             │  station     │
             │  status      │
             └──────┬───────┘
                    │
     ┌──────────────┼──────────────┐
     │              │              │
┌────▼────┐  ┌──────▼────┐  ┌──────▼────┐
│Rebalance│  │ Billing   │  │ Analytics │
│ Service │  │ Service   │  │ (Click-   │
│ (Fleet  │  │ (Charge   │  │  House)   │
│  ops)   │  │  user)    │  │           │
└─────────┘  └───────────┘  └───────────┘

Data Stores:
┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│  PostgreSQL  │  │    Redis     │  │  ClickHouse  │
│ (Trips, Users│  │ (Station     │  │ (Analytics,  │
│  Bikes, Stn) │  │  avail.,     │  │  demand      │
│              │  │  bike locks, │  │  forecasting)│
│              │  │  reservations│  │              │
└──────────────┘  └──────────────┘  └──────────────┘
`;
