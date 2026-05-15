export const title = "Email Client";
export const summary = "Design an email client supporting send/receive, folder hierarchy, full-text search, threading, and filter rules for automated sorting.";
export const category = "Messaging";
export const difficulty = 3;
export const keyFocus = "Search, Folder Hierarchy";
export const content = `# Email Client

## Problem statement

Design an email client supporting send/receive, folder hierarchy, full-text search, threading, and filter rules for automated sorting.

## Core entities

- \`Email\` with sender, recipients, subject, body, attachments, \`ReadStatus\`
- \`Folder\` with name, parent (for nested hierarchy), and owned email IDs
- \`Thread\` grouping emails by In-Reply-To / References chain
- \`SearchIndex\` (inverted index over subject + body tokens) for full-text search
- \`FilterRule\` with conditions (from/subject/keyword) and action (move, label, forward)

## Key design decisions

- Folder hierarchy as recursive tree (\`Map<folderId, List<folderId>>\` for children)
- Threading: group emails sharing the same thread root ID from headers
- Filter rules evaluated on inbound email receipt — first matching rule wins or all rules apply per config

## Critical interview points

- Move vs label: labels allow an email to appear in multiple folders; move is exclusive
- Search ranking: subject match scores higher than body match — weighted TF-IDF over combined field
- Large attachments: stored separately with a reference in the \`Email\` metadata — body lightweight

## Interview checklist

1. Model \`Folder\` tree and \`Email\` → folder assignment
2. Group emails into threads by header chain
3. Build inverted index for full-text search
4. Apply filter rules on inbound email
5. Implement pagination for large folders`;
