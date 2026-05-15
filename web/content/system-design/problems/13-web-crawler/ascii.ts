export const architectureAscii = `
┌──────────────┐
│  Seed URLs   │
└──────┬───────┘
       │
┌──────▼───────────────────────────────────────────┐
│                 URL Frontier                      │
│  (Priority Queue + Politeness Queue per domain)   │
└──────┬───────────────────────────────────────────┘
       │
┌──────▼───────┐
│  DNS Resolver│  ← Local DNS cache
└──────┬───────┘
       │
┌──────▼───────┐
│  Fetcher     │  ← HTTP downloader (with timeout, redirect handling)
│  (Workers)   │
└──────┬───────┘
       │
┌──────▼───────┐
│  Content     │  ← Duplicate? Already seen? (content fingerprint check)
│  Dedup       │
└──────┬───────┘
       │
┌──────▼───────┐
│  Content     │  ← Store raw HTML in distributed file system
│  Store       │
│  (S3 / GFS)  │
└──────┬───────┘
       │
┌──────▼───────┐
│  Parser /    │  ← Extract text, links, metadata
│  Extractor   │
└──────┬───────┘
       │
       ├─────────────────────┐
       │                     │
┌──────▼───────┐     ┌──────▼───────┐
│  URL Filter  │     │  Index       │
│  + Dedup     │     │  Pipeline    │  ← Send to search engine indexer
│  (Bloom      │     └──────────────┘
│   Filter)    │
└──────┬───────┘
       │
       │ (new URLs discovered)
       │
┌──────▼───────┐
│  URL Frontier│  ← Back to the beginning (cycle)
└──────────────┘
`;
