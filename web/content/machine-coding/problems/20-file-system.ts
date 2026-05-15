export const title = "File System (Unix-like)";
export const summary = "Design an in-memory Unix-like file system supporting create, delete, read, write, list, and path navigation operations.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Composite Pattern (Dir/File)";
export const content = `# File System (Unix-like)

## Problem statement

Design an in-memory Unix-like file system supporting create, delete, read, write, list, and path navigation operations.

## Core entities

- \`FileSystemNode\` (abstract): \`File\` and \`Directory\`
- \`Directory\` holds a \`Map<String, FileSystemNode>\` of children
- \`FileMetadata\` with permissions, size, timestamps
- \`FileSystemNavigator\` resolving absolute and relative paths
- \`FileSystemService\` for CRUD operations

## Key design decisions

- **Composite pattern**: \`Directory\` and \`File\` share the same \`FileSystemNode\` interface — \`ls\` works uniformly
- Path resolution splits on \`/\` and traverses node tree — handle \`..\` and \`.\` specially
- File content stored as \`byte[]\` or \`String\` in \`File\` node for in-memory implementation

## Critical interview points

- Concurrent writes to the same file: per-file read-write lock to allow concurrent reads
- Hard links: multiple paths pointing to the same \`File\` node — reference-counted deletion
- Directory deletion: recursive delete vs. fail-if-not-empty policy

## Interview checklist

1. Model FileSystemNode with File and Directory subclasses
2. Implement path resolution for absolute paths
3. Add create, delete, read, write operations
4. Handle \`..\` navigation and root boundary
5. Discuss permission model and access control`;
