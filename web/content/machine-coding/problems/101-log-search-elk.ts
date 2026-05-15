export const title = "Log Search (ELK-style)";
export const summary = "Design an ELK-style log ingestion and search system with time-based index rotation, hot-warm-cold tier management, full-text log search, and aggregation queries.";
export const category = "DevOps";
export const difficulty = 4;
export const keyFocus = "Index Rotation, Hot-Warm";
export const content = `# Log Search (ELK-style)

## Problem statement

Design an ELK-style log ingestion and search system with time-based index rotation, hot-warm-cold tier management, full-text log search, and aggregation queries.

## Core entities

- \`LogEvent\` with timestamp, level, service, host, message, structuredFields
- \`IndexSegment\` per time window (e.g., one index per day) with inverted index over log tokens
- \`IndexRotator\` creating new index segments and sealing old ones
- \`TierManager\` moving indices: HOT (recent, SSD) → WARM (older, HDD) → COLD (archive, object store)
- \`LogQueryEngine\` parsing query, routing to relevant indices, aggregating results

## Key design decisions

- Time-based routing: query for a date range dispatched only to indices covering that range
- Hot-warm-cold: hot indices on fast storage for recent logs; older indices moved to cheaper tiers
- Retention: delete cold indices beyond retention window

## Interview checklist

1. Ingest log events; route to current hot index segment
2. Build inverted index over tokenized log messages
3. Rotate index on time boundary; create fresh hot segment
4. Migrate segments across tiers by age
5. Execute range query: identify relevant indices by time range, search each, merge results`;
