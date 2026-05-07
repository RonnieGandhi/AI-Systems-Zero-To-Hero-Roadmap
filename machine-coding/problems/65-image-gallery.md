---
category: Media
difficulty: 2
keyFocus: "Metadata, Folder Structure"
---

# Image Gallery

## Problem statement

Design an image gallery app supporting album creation, image upload with metadata, hierarchical folder organization, tag-based search, and shared album access.

## Core entities

- `Image` with id, filename, uploadTime, tags, `ExifMetadata` (size, dimensions, GPS), folderId
- `Album` / `Folder` tree (parent-child hierarchy)
- `TagIndex` mapping tag → Set<imageId> for efficient lookup
- `ShareLink` for time-limited album access with a signed token
- `GalleryService` for CRUD and search operations

## Key design decisions

- Folder hierarchy: store `parentId` per folder; root folder has null parent
- Tag search: intersection of tag sets for multi-tag AND queries
- Share link: HMAC-signed URL with expiry embedded — no server-side session needed

## Interview checklist

1. Model folder tree with parent reference
2. Tag index for O(1) per-tag lookup; intersect for AND queries
3. EXIF metadata stored on upload
4. Generate and validate signed share links
5. Paginated listing by upload date for large albums
