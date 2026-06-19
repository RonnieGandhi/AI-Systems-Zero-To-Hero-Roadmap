export const architectureAscii = `
  ┌───────────────┐        ┌───────────────────┐
  │  Dev (git push)├───────►│    SSH / HTTPS    │
  └───────────────┘        │   Load Balancer   │
                           └─────────┬─────────┘
                                     │
                           ┌─────────▼─────────┐
                           │    Git Router     │
                           │  (e.g., GitKit)   │
                           └─────────┬─────────┘
                                     │ Determines which storage node holds the repo
                           ┌─────────▼─────────┐
                           │   Storage Fleet   │
                           │  (e.g., Gitaly)   │
                           └─────────┬─────────┘
                                     │ Reads/Writes bare Git repositories
                           ┌─────────▼─────────┐
                           │    Local Disks    │
                           │ (SSDs / NVMe)     │
                           └───────────────────┘
`;

export const gitObjectAscii = `
  [ Commit ] ────► [ Tree ] ────► [ Blob ] (file.txt)
                     │
                     └───► [ Tree ] (folder/) ────► [ Blob ] (image.png)
`;

export const storageLayerAscii = `
Repository Storage Strategy (Gitaly):
┌──────────────────┐    ┌──────────────────┐
│  Gitaly Node A   │    │  Gitaly Node B   │
│ - repo1.git (P)  │    │ - repo1.git (S)  │
│ - repo2.git (S)  │    │ - repo2.git (P)  │
└──────────────────┘    └──────────────────┘
* Each repository is replicated across 3 nodes (1 Primary, 2 Secondaries).
* The Git Router knows the mapping (Repo ID -> Primary Node).
* Primary handles all read/write traffic for that repo to avoid NFS bottlenecks.
`;
