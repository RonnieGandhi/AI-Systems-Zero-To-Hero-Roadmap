export const title = "Mentions & Tagging System";
export const summary = "Design a mentions and tagging system for a social platform that parses @user and #hashtag tokens from post content, resolves usernames to IDs, stores tag associations, and sends mention notifications.";
export const category = "Social";
export const difficulty = 2;
export const keyFocus = "String Parsing, Notifications";
export const content = `# Mentions & Tagging System

## Problem statement

Design a mentions and tagging system for a social platform that parses @user and #hashtag tokens from post content, resolves usernames to IDs, stores tag associations, and sends mention notifications.

## Core entities

- \`Post\` with raw content text and derived \`List<MentionRef>\` and \`List<HashtagRef>\`
- \`MentionParser\` extracting \`@username\` tokens via regex
- \`HashtagParser\` extracting \`#tag\` tokens
- \`UserResolver\` mapping username → userId (with validation)
- \`MentionNotificationService\` delivering in-app and push notifications to mentioned users
- \`HashtagIndex\` mapping hashtag → List<postId> for trend queries

## Key design decisions

- Parse at post creation time; store resolved mention IDs in post record
- Notification deduplication: same user mentioned twice in one post → one notification
- Invalid mention: \`@nonexistent\` stored as unresolved; no notification sent

## Interview checklist

1. Regex extraction of \`@username\` and \`#tag\` tokens
2. Resolve usernames to user IDs; skip unresolved silently
3. Persist mention list on post; trigger notifications
4. Update hashtag index on post publish
5. Trend query: top hashtags by post count in last 24h`;
