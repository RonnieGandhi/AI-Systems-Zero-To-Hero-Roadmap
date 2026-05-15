export const title = "Backup Manager";
export const summary = "Design a backup management system supporting full and incremental backups, configurable retention policies, restore operations, and RPO/RTO tracking.";
export const category = "Infrastructure";
export const difficulty = 2;
export const keyFocus = "Incrementals, RPO/RTO Logic";
export const content = `# Backup Manager

## Problem statement

Design a backup management system supporting full and incremental backups, configurable retention policies, restore operations, and RPO/RTO tracking.

## Core entities

- \`BackupJob\` with sourceId, \`BackupType\` (FULL, INCREMENTAL, DIFFERENTIAL), schedule
- \`BackupManifest\` recording files changed since last full backup with checksums
- \`RetentionPolicy\` (e.g., keep last 7 daily, 4 weekly, 12 monthly)
- \`RestoreService\` assembling full restore from full + incremental chain
- \`RPOTracker\` measuring elapsed time since last successful backup per source

## Key design decisions

- Incremental backup: store only files modified since the last backup (\`mtime\` or checksum change)
- Restore chain: full backup + sequential incrementals must be applied in order
- Retention: prune expired backups; ensure restore chain integrity before deleting intermediates

## Interview checklist

1. Identify changed files for incremental using mtime/checksum comparison
2. Store backup manifest with file list and checksums
3. Restore: apply full backup then each incremental in order
4. Apply retention policy without breaking restore chain
5. Track RPO: time since last backup; alert if > configured threshold`;
