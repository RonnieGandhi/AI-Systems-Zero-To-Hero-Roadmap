export const architectureAscii = `
┌──────────────┐
│  Mobile App  │
└──────┬───────┘
       │
┌──────▼───────────────────────────────────┐
│            API Gateway                   │
└──────┬───────┬─────────┬─────────┬───────┘
       │       │         │         │
┌──────▼──┐ ┌──▼─────┐ ┌─▼─────┐ ┌─▼──────────┐
│ Check-in│ │ Venue  │ │Search │ │Recommend.  │
│ Service │ │ Service│ │Service│ │Service     │
│         │ │ (CRUD) │ │(Nearby│ │(Personal-  │
│         │ │        │ │ + text│ │ ized venue │
│         │ │        │ │search)│ │ discovery) │
└────┬────┘ └───┬────┘ └────┬──┘ └──────┬─────┘
     │          │           │           │
     │     ┌────▼─────┐  ┌──▼────────┐  │
     │     │PostgreSQL│  │Elastic-   │  │
     │     │+ PostGIS │  │search     │  │
     │     │(Venues,  │  │(Full-text │  │
     │     │ Users)   │  │+ geo)     │  │
     │     └──────────┘  └───────────┘  │
     │                                  │
┌────▼────────────────────────────────┐ │
│              Kafka                  │ │
│  (check-in events, venue updates)   │ │
└────┬───────────┬────────────────────┘ │
     │           │                      │
┌────▼────┐  ┌───▼──────┐  ┌────────────▼─┐
│ Feed    │  │ Mayor-   │  │  ML Feature  │
│ Service │  │ ship     │  │  Pipeline    │
│ (Friend │  │ Service  │  │  (Spark →    │
│  check- │  │ (Track   │  │   Redis for  │
│  ins)   │  │  counts) │  │   rec model) │
└────┬────┘  └──────────┘  └──────────────┘
     │
┌────▼─────┐
│ Redis    │
│ (Feed    │
│  cache,  │
│  mayor,  │
│  trending│
│  venue   │
│  scores) │
└──────────┘
`;
