export const title = "Music Playlist Manager";
export const summary = "Design a music playlist data structure supporting O(1) add, remove, move, and next/prev navigation using a doubly linked list, with shuffle mode and repeat variants.";
export const category = "Media";
export const difficulty = 2;
export const keyFocus = "Doubly Linked List Logic";
export const content = `# Music Playlist Manager

## Problem statement

Design a music playlist data structure supporting O(1) add, remove, move, and next/prev navigation using a doubly linked list, with shuffle mode and repeat variants.

## Core entities

- \`PlaylistNode\` (doubly linked): \`prev\`, \`next\`, \`Song\` data
- \`Playlist\` with head, tail, current pointer, and \`Map<songId, PlaylistNode>\` for O(1) access
- \`ShuffleMode\`: off, shuffle (random permutation), weighted-random
- \`RepeatMode\`: NONE, ONE, ALL

## Key design decisions

- \`Map<songId, node>\` enables O(1) removal without list scan
- Shuffle: generate a permuted order array; \`next()\` follows permutation index rather than linked list
- Current pointer tracks playback position; \`prev()\`/\`next()\` adjust with wrap-around per RepeatMode

## Interview checklist

1. Implement DLL with \`Map\` for O(1) node lookup and removal
2. \`add(song)\`, \`remove(songId)\`, \`moveBefore(songId, targetId)\`
3. \`next()\` and \`prev()\` respecting RepeatMode
4. Shuffle: generate random permutation; restore original order on shuffle-off
5. Serialize playlist order for persistence`;
