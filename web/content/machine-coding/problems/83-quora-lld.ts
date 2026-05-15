export const title = "Quora (LLD)";
export const summary = "Design Quora's core Q&A features — question creation, answer submission, topic taxonomy, expertise scoring, and personalized question feed.";
export const category = "Search";
export const difficulty = 3;
export const keyFocus = "Topic Graph, Expertise Score";
export const content = `# Quora (LLD)

## Problem statement

Design Quora's core Q&A features — question creation, answer submission, topic taxonomy, expertise scoring, and personalized question feed.

## Core entities

- \`Question\` with title, body, tags (topic IDs), views, follower count
- \`Answer\` with authorId, content, upvotes, \`AnswerStatus\`
- \`Topic\` with parent topic (hierarchy) and expert user list
- \`ExpertiseScore\` per user per topic derived from upvotes received on answers in that topic
- \`FeedService\` ranking open questions for a user based on topic expertise and activity

## Key design decisions

- Topic hierarchy: parent-child tree; inheriting expertise from child to parent topic
- Expertise score: \`sum(upvotes_in_topic) / (answers_in_topic + smoothing)\` — promotes quality over quantity
- Feed: fetch unanswered questions in user's expert topics; rank by upvote velocity and recency

## Interview checklist

1. Model \`Topic\` hierarchy with inheritance
2. Compute expertise score per user per topic from answer upvotes
3. Route questions to expert users for answer solicitation
4. Personalized feed: unanswered questions in user's topics ranked by urgency
5. Discuss merging duplicate questions using title similarity`;
