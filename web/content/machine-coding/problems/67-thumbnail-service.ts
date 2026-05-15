export const title = "Thumbnail Service";
export const summary = "Design a thumbnail generation service that accepts image upload events, generates multiple resolution variants asynchronously, stores results, and notifies callers on completion.";
export const category = "Media";
export const difficulty = 3;
export const keyFocus = "Async Job Processing";
export const content = `# Thumbnail Service

## Problem statement

Design a thumbnail generation service that accepts image upload events, generates multiple resolution variants asynchronously, stores results, and notifies callers on completion.

## Core entities

- \`ThumbnailJob\` with originalImageId, target resolutions, \`JobStatus\` (PENDING, PROCESSING, DONE, FAILED)
- \`JobQueue\` (blocking queue) feeding a worker pool
- \`ThumbnailGenerator\` resizing image to target dimensions (conceptually via imaging library)
- \`StorageClient\` persisting generated thumbnails with metadata
- \`CompletionNotifier\` pushing job-done event to a callback URL or message queue

## Key design decisions

- **Async processing**: upload returns immediately; processing happens out-of-band via job queue
- Idempotency: job ID = hash(imageId + resolutions) — duplicate submissions return existing job
- Retry: failed jobs re-enqueued with exponential back-off; max-retry triggers FAILED status

## Interview checklist

1. Accept upload event; create and enqueue \`ThumbnailJob\`
2. Worker pool dequeues and processes jobs concurrently
3. Store each resolution variant; update job status atomically
4. Notify via callback URL on completion
5. Implement idempotency check before enqueuing`;
