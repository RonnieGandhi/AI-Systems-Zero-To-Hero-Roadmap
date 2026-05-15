export const architectureAscii = `
                              ┌──────────────┐
                              │   User       │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │ Query Service│  ← Parse, spell-check, understand intent
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │  Index       │  ← Distributed inverted index
                              │  Service     │
                              │  (Sharded)   │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │  Ranking     │  ← PageRank + TF-IDF + ML
                              │  Service     │
                              └──────┬───────┘
                                     │
                              ┌──────▼───────┐
                              │  Snippet     │  ← Generate result snippets
                              │  Generator   │
                              └──────────────┘

═══════════════ Offline: Crawl & Index Pipeline ═══════════════

┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐
│  Web     │──▶│  URL     │──▶│  Crawler │──▶│  Content │
│  (WWW)   │   │ Frontier │   │  Workers │   │  Store   │
└──────────┘   └──────────┘   └──────────┘   │ (GFS/S3) │
                                              └────┬─────┘
                                                   │
                                    ┌──────────────┼──────────────┐
                                    │              │              │
                              ┌─────▼────┐  ┌─────▼────┐  ┌─────▼────┐
                              │ Parser / │  │ PageRank │  │ Index    │
                              │ Extractor│  │ Computer │  │ Builder  │
                              └──────────┘  └──────────┘  └────┬─────┘
                                                               │
                                                        ┌──────▼──────┐
                                                        │  Inverted   │
                                                        │  Index      │
                                                        │  (Sharded)  │
                                                        └─────────────┘
`;
