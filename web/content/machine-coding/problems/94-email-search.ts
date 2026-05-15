export const title = "Email Search Engine";
export const summary = "Design full-text email search supporting keyword queries, sender/date filters, thread grouping, attachment filtering, and ranked results.";
export const category = "Messaging";
export const difficulty = 4;
export const keyFocus = "Inverted Index, Threading";
export const content = `# Email Search Engine

## Problem statement

Design full-text email search supporting keyword queries, sender/date filters, thread grouping, attachment filtering, and ranked results.

## Core entities

- \`EmailDocument\` with id, subject, body, sender, recipients, date, hasAttachment
- \`InvertedIndex\` mapping token → sorted \`PostingList\` of (emailId, field, position)
- \`SearchQuery\` with keyword terms, filter predicates, sort key
- \`QueryPlanner\` converting query to index lookups and filter application
- \`ThreadGrouper\` collapsing results into conversation threads for display

## Key design decisions

- Tokenization: lowercase, strip punctuation, remove stop words, optionally stem
- Field boosting: subject match scores 3× body match in ranking
- Thread collapse: search results grouped by \`threadId\`; show most-relevant message per thread

## Critical interview points

- Phrase search: \`"meeting room"\` requires positional index to check adjacency
- Boolean queries: AND = intersection of posting lists; OR = union; NOT = complement
- Index updates: new email ingestion must update inverted index atomically

## Interview checklist

1. Build inverted index on email corpus
2. Implement AND query via posting list intersection
3. Apply metadata filters (sender, date range, hasAttachment) post-retrieval
4. Score by TF-IDF with field boost; rank results
5. Group results by threadId showing best-match email per thread`;
