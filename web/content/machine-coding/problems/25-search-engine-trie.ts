export const title = "Search Engine with Trie";
export const summary = "Design a search engine with an inverted index, trie-based autocomplete, TF-IDF ranking, and query parsing supporting AND/OR/NOT operators.";
export const category = "Search";
export const difficulty = 4;
export const keyFocus = "Trie Data Structure, Ranking";
export const content = `# Search Engine with Trie

## Problem statement

Design a search engine with an inverted index, trie-based autocomplete, TF-IDF ranking, and query parsing supporting AND/OR/NOT operators.

## Core entities

- \`TrieNode\` for autocomplete prefix lookup
- \`InvertedIndex\`: \`Map<String, List<Posting>>\` where \`Posting\` has docId and frequency
- \`QueryParser\` tokenizing and parsing boolean query expressions
- \`Ranker\` scoring documents with TF-IDF
- \`Document\` with id, title, and content

## Key design decisions

- Autocomplete trie stores top-K results per node (frequency-weighted) for O(prefix length) retrieval
- Inverted index built at index time, queried at search time via intersection/union of posting lists
- TF-IDF: \`TF = freq/totalTerms\`, \`IDF = log(N/docFreq)\`, score = TF × IDF

## Critical interview points

- Posting list intersection: sorted lists enable O(n+m) merge for AND queries
- Fuzzy matching: trie doesn't support typos natively — discuss Levenshtein or BK-tree add-on
- Index updates: new document insertion must update all its terms' posting lists atomically

## Interview checklist

1. Build inverted index from document corpus
2. Implement trie with top-K prefix suggestions
3. Parse simple AND query and intersect posting lists
4. Score results with TF-IDF and sort
5. Discuss scaling index across shards by term hash`;
