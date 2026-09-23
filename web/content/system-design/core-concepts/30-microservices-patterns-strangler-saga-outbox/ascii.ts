export const diagram1 = `
  Strangler Fig — route traffic incrementally off the monolith

  ┌──────────────────────┐
  │     API Gateway      │  /users/*  ──► Legacy Monolith
  └──────────┬───────────┘  /orders/* ──► New Orders Microservice
             │
      ┌──────┴──────┐
      ▼             ▼
  ┌────────┐   ┌────────────┐
  │ Legacy │   │ New Svc    │   (feature-by-feature cutover)
  │ Mono   │   │ (isolated) │
  └────────┘   └────────────┘

  Saga — distributed checkout with compensating rollbacks:
  Order Svc ──► Payment Svc ──► Inventory Svc ──► Ship Svc
     OK            OK               FAIL
                                    └──► compensate: refund payment, cancel order

  Transactional Outbox — atomic local write + event publish:
  ┌─────────────────────────────────────┐
  │ BEGIN TX                            │
  │   UPDATE orders SET status='paid'   │
  │   INSERT INTO outbox_events (...)   │
  │ COMMIT                              │
  └──────────────────┬──────────────────┘
                     │ relay (CDC or poller)
                     ▼
              Kafka / message bus ──► downstream consumers`;

export const diagram2 = `
  Service mesh sidecar (internal mTLS, observability):
  ┌────────────────────────────────────────┐
  │ Kubernetes Pod                         │
  │  ┌────────────────┐  localhost         │
  │  │ App Container  │◄──────────────┐   │
  │  └────────────────┘               │   │
  │  ┌────────────────┐               │   │
  │  │ Envoy Sidecar  │──mTLS──────────┘   │
  │  └────────┬───────┘                    │
  └───────────┼────────────────────────────┘
              ▼
        Service mesh network`;
