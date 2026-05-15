export const title = "In-Memory Cache (LRU/LFU)";
export const summary = "Design a thread-safe in-memory cache with configurable eviction (LRU, LFU), TTL expiration, and cache statistics.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "LinkedHashMap / Custom DLL";
export const content = `# In-Memory Cache (LRU/LFU)

## Problem statement

Design a thread-safe in-memory cache with configurable eviction (LRU, LFU), TTL expiration, and cache statistics.

## Core entities

- \`Cache<K,V>\` interface: \`get(key)\`, \`put(key, value)\`, \`invalidate(key)\`
- \`LRUCache\`: doubly-linked list + HashMap for O(1) get/put/evict
- \`LFUCache\`: min-heap or frequency bucket list for O(1) frequency tracking
- \`CacheEntry\` with value, frequency, last-access time, and TTL expiry
- \`CacheStats\` tracking hit ratio, eviction count, load time

## Key design decisions

- LRU: on every access move node to head; evict tail — \`LinkedHashMap(accessOrder=true)\` in Java does this
- LFU: frequency bucket map \`Map<freq, DoublyLinkedList>\` + item-to-bucket map for O(1) operations
- TTL: lazy expiry (check on access) or background sweeper thread — lazy avoids thread overhead

## Critical interview points

- Thread safety: \`ReentrantReadWriteLock\` allows concurrent reads, exclusive writes
- Thundering herd on cache miss: for same key, only one loader should fetch; others wait — use per-key loading lock
- \`WeakReference\` values: allow GC to evict entries under memory pressure as fallback

## Interview checklist

1. Implement LRU with doubly-linked list + HashMap
2. Show O(1) get with list-node move to head
3. Implement O(1) LFU with frequency-bucket structure
4. Add TTL expiry check on \`get()\`
5. Add \`ReentrantReadWriteLock\` for thread safety`;
