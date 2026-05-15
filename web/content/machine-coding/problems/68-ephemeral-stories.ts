export const title = "Ephemeral Stories";
export const summary = "Design an ephemeral stories feature (Instagram/Snapchat style) where media posts expire after 24 hours, are visible to followers, support view tracking, and are archived for the creator.";
export const category = "Social";
export const difficulty = 3;
export const keyFocus = "Soft Delete, Expiry Logic";
export const content = `# Ephemeral Stories

## Problem statement

Design an ephemeral stories feature (Instagram/Snapchat style) where media posts expire after 24 hours, are visible to followers, support view tracking, and are archived for the creator.

## Core entities

- \`Story\` with creatorId, mediaUrl, \`createdAt\`, \`expiresAt\`, \`ViewerSet\`
- \`StoryFeed\` per user: ordered list of non-expired stories from followed users
- \`ViewRecord\` (userId + storyId + viewedAt)
- \`ExpiryService\` soft-deleting expired stories (visible only to creator in archive)
- \`ArchiveService\` creator-facing view of all past stories

## Key design decisions

- Soft delete: expired stories flagged \`isExpired=true\` rather than physically deleted — enables archive
- Feed generation: query stories where \`expiresAt > now\` for all followed users, ordered by recency
- View count is eventually consistent — increment counter asynchronously

## Interview checklist

1. Create story with \`expiresAt = createdAt + 24h\`
2. Generate story feed filtering expired stories
3. Record view; update view count asynchronously
4. Expiry job soft-deletes stories past \`expiresAt\`
5. Archive: creator retrieves their own stories regardless of expiry`;
