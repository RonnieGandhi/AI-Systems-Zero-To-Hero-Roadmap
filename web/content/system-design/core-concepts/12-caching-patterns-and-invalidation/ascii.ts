export const diagram1 = `User Browser (Service Worker, LocalStorage)
          ↓
CDN Edge (nearest PoP, static + short-TTL dynamic)
          ↓
Application Cache (Redis/Memcached, sub-ms latency)
          ↓
Database Buffer Pool (Postgres shared_buffers, InnoDB buffer pool)
          ↓
Object Store Cache (S3 cache layer, block-level)`;

