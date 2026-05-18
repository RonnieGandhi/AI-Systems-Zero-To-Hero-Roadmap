export const diagram1 = `VM/Database → [Block Device] /dev/sda`;

export const diagram2 = `Server 1, Server 2, Server 3 → [File Server] → /mnt/shared/`;

export const diagram3 = `Application → [HTTP API] → GET /bucket/user_uploads/vacation.jpg`;

export const diagram4 = `Application Layer:
├── Postgres → Block Storage (EBS with provisioned IOPS)
├── User Uploads → Object Storage (S3)
├── CDN Origin → Object Storage (S3)
├── Shared Config → File Storage (EFS)
└── Logs → Object Storage (S3, with lifecycle: 30d → Glacier)`;

export const diagram5 = `What is the data?
├── Database files (Postgres data, MongoDB WAL) → Block Storage
├── User photos/videos → Object Storage → CDN for serving
├── Shared application files (configs, plugins) → File Storage
├── Logs → Object Storage (streaming append to block → batch upload to object)
├── Backups → Object Storage (Cold tier for old backups)
└── VM boot disk → Block Storage`;

