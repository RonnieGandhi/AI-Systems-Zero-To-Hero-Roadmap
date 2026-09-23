export const diagram1 = `
              Storage Paradigm — access model & typical workload

       Block Storage                 File Storage               Object Storage
   ┌──────────────────┐         ┌──────────────────┐         ┌──────────────────┐
   │ DB / VM / SAN      │         │ Shared app tier  │         │ Mobile / CDN edge│
   └────────┬─────────┘         └────────┬─────────┘         └────────┬─────────┘
            │ FC / iSCSI                  │ NFS / SMB / EFS             │ HTTP REST
            ▼                             ▼                             ▼
   ┌──────────────────┐         ┌──────────────────┐         ┌──────────────────┐
   │ Raw sector blocks│         │ Hierarchical dirs│         │ Flat bucket keys │
   │ random R/W IOPS  │         │ shared read/write│         │ immutable blobs  │
   │ EBS, local SSD   │         │ config, assets   │         │ S3, GCS, videos  │
   └──────────────────┘         └──────────────────┘         └──────────────────┘`;
