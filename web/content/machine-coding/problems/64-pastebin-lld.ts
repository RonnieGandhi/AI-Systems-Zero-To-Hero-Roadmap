export const title = "Pastebin (LLD)";
export const summary = "Design the low-level data model and service logic for a Pastebin-like service supporting paste creation with optional TTL, Base62 short URL generation, and expiry cleanup.";
export const category = "Web Services";
export const difficulty = 2;
export const keyFocus = "TTL, Base62 Encoding";
export const content = `# Pastebin (LLD)

## Problem statement

Design the low-level data model and service logic for a Pastebin-like service supporting paste creation with optional TTL, Base62 short URL generation, and expiry cleanup.

## Core entities

- \`Paste\` with pasteId, content, creatorId (nullable), \`expiryTime\`, \`Visibility\` (PUBLIC/PRIVATE/UNLISTED)
- \`Base62Encoder\` mapping pasteId (long) to a 7-char alphanumeric short key
- \`PasteStore\` (in-memory \`HashMap<String, Paste>\`) with expiry metadata
- \`ExpiryManager\` scanning for expired pastes and removing them
- \`PasteService\` with create, read, delete operations

## Key design decisions

- Base62 encoding: characters \`[0-9a-zA-Z]\`; 62^7 ≈ 3.5 trillion unique keys — enough for years
- Unique ID: auto-increment counter or hash of content + timestamp mapped to Base62
- Lazy expiry: check expiry on read; background sweeper removes in bulk periodically

## Interview checklist

1. Implement Base62 encoder/decoder
2. Unique key generation and collision check
3. Store paste with optional TTL; reject read of expired paste
4. Background expiry sweep with configurable interval
5. Discuss content deduplication via content hash`;
