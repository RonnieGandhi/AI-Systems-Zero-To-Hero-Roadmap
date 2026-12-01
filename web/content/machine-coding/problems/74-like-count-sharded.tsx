import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Like Count System (Sharded)";
export const summary = "Design a like/reaction count system for high-profile posts that handles extreme write throughput via sharded counters, eventual consistency, and periodic rollup.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Atomic Longs, Sharding";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

enum LikeAction {
    LIKE, UNLIKE
}

class LikeEvent {
    private final String userId;
    private final String postId;
    private final LikeAction action;
    private final long timestampMs;

    public LikeEvent(String userId, String postId, LikeAction action) {
        this.userId = userId;
        this.postId = postId;
        this.action = action;
        this.timestampMs = System.currentTimeMillis();
    }

    public String getUserId() { return userId; }
    public String getPostId() { return postId; }
    public LikeAction getAction() { return action; }
    public long getTimestampMs() { return timestampMs; }
}

class ShardedCounter {
    private final AtomicLong[] shards;
    private final int shardCount;

    public ShardedCounter(int shardCount) {
        this.shardCount = shardCount;
        this.shards = new AtomicLong[shardCount];
        for (int i = 0; i < shardCount; i++) {
            this.shards[i] = new AtomicLong(0);
        }
    }

    public void increment(int shardIndex) {
        shards[shardIndex].incrementAndGet();
    }

    public void decrement(int shardIndex) {
        shards[shardIndex].decrementAndGet();
    }

    public long sum() {
        long total = 0;
        for (AtomicLong shard : shards) {
            total += shard.get();
        }
        return total;
    }
}

class PostStats {
    private volatile long cachedTotalCount;
    private volatile long lastRollupTimeMs;

    public PostStats(long initialCount) {
        this.cachedTotalCount = initialCount;
        this.lastRollupTimeMs = System.currentTimeMillis();
    }

    public long getCachedTotalCount() { return cachedTotalCount; }
    public void setCachedTotalCount(long count) { this.cachedTotalCount = count; }
    public long getLastRollupTimeMs() { return lastRollupTimeMs; }
    public void setLastRollupTimeMs(long timeMs) { this.lastRollupTimeMs = timeMs; }
}

class ShardedLikeService {
    private final ConcurrentHashMap<String, ShardedCounter> counters = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<String>> postLikesMap = new ConcurrentHashMap<>(); // postId -> Set of UserIds (Deduplication)
    private final ConcurrentHashMap<String, PostStats> statsCache = new ConcurrentHashMap<>();
    private final ScheduledExecutorService rollupScheduler = Executors.newSingleThreadScheduledExecutor();
    private final int defaultShardCount = 4;

    public ShardedLikeService() {
        // Run background rollup job every 10 seconds
        rollupScheduler.scheduleAtFixedRate(this::rollupAllCounts, 10, 10, TimeUnit.SECONDS);
    }

    // High write-throughput O(1) sharded like path
    public boolean likePost(String userId, String postId) {
        // 1. Deduplication validation check
        Set<String> likers = postLikesMap.computeIfAbsent(postId, k -> ConcurrentHashMap.newKeySet());
        boolean isNew = likers.add(userId);
        if (!isNew) {
            return false; // User already liked
        }

        // 2. Sharded routing hash index calculation
        ShardedCounter counter = counters.computeIfAbsent(postId, k -> new ShardedCounter(defaultShardCount));
        int shardIndex = Math.abs(userId.hashCode()) % defaultShardCount;
        
        // 3. Increment shard atomically
        counter.increment(shardIndex);
        return true;
    }

    public boolean unlikePost(String userId, String postId) {
        Set<String> likers = postLikesMap.get(postId);
        if (likers == null || !likers.contains(userId)) {
            return false; // Cannot unlike what isn't liked
        }

        likers.remove(userId);

        ShardedCounter counter = counters.get(postId);
        if (counter != null) {
            int shardIndex = Math.abs(userId.hashCode()) % defaultShardCount;
            counter.decrement(shardIndex);
        }
        return true;
    }

    // Exact Read Path: Sum shards dynamically
    public long getLikeCountExact(String postId) {
        ShardedCounter counter = counters.get(postId);
        return counter != null ? counter.sum() : 0L;
    }

    // Fast Read Path: Return cached rollup
    public long getLikeCountFast(String postId) {
        PostStats stats = statsCache.get(postId);
        if (stats != null) {
            return stats.getCachedTotalCount();
        }
        return getLikeCountExact(postId); // Fallback if no rollup yet
    }

    // Background Rollup worker summing shards
    public void rollupAllCounts() {
        long now = System.currentTimeMillis();
        counters.forEach((postId, counter) -> {
            long exactCount = counter.sum();
            
            PostStats stats = statsCache.computeIfAbsent(postId, k -> new PostStats(exactCount));
            stats.setCachedTotalCount(exactCount);
            stats.setLastRollupTimeMs(now);
            
            System.out.println("ROLLUP -> Post: " + postId + " Aggregated Shard Total: " + exactCount);
        });
    }

    public void shutdown() {
        rollupScheduler.shutdown();
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== JAVA SHARDED LIKE SERVICE SIMULATION ===");
        ShardedLikeService service = new ShardedLikeService();
        
        service.likePost("user_1", "post_A");
        service.likePost("user_2", "post_A");
        service.likePost("user_3", "post_A");
        
        service.likePost("user_1", "post_A"); // Duplicate
        
        System.out.println("Exact like count: " + service.getLikeCountExact("post_A"));
        
        service.rollupAllCounts();
        System.out.println("Fast like count: " + service.getLikeCountFast("post_A"));
        
        service.shutdown();
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum LikeAction {
  LIKE = "LIKE",
  UNLIKE = "UNLIKE"
}

export interface LikeEvent {
  userId: string;
  postId: string;
  action: LikeAction;
  timestampMs: number;
}

class ShardedCounter {
  private shards: number[];
  private shardCount: number;

  constructor(shardCount: number) {
    this.shardCount = shardCount;
    this.shards = Array.from({ length: shardCount }, () => 0);
  }

  public increment(shardIndex: number): void {
    this.shards[shardIndex]++;
  }

  public decrement(shardIndex: number): void {
    this.shards[shardIndex]--;
  }

  public sum(): number {
    return this.shards.reduce((a, b) => a + b, 0);
  }
}

export interface PostStats {
  cachedTotalCount: number;
  lastRollupTimeMs: number;
}

export class ShardedLikeService {
  private counters = new Map<string, ShardedCounter>();
  private postLikesMap = new Map<string, Set<string>>(); // postId -> UserIds
  private statsCache = new Map<string, PostStats>();
  private readonly shardCount = 4;

  public likePost(userId: string, postId: string): boolean {
    if (!this.postLikesMap.has(postId)) {
      this.postLikesMap.set(postId, new Set());
    }
    const likers = this.postLikesMap.get(postId)!;
    if (likers.has(userId)) {
      return false; // Already liked
    }

    likers.add(userId);

    if (!this.counters.has(postId)) {
      this.counters.set(postId, new ShardedCounter(this.shardCount));
    }
    
    // Hash routing
    const shardIndex = this.hashString(userId) % this.shardCount;
    this.counters.get(postId)!.increment(shardIndex);

    return true;
  }

  public unlikePost(userId: string, postId: string): boolean {
    const likers = this.postLikesMap.get(postId);
    if (!likers || !likers.has(userId)) {
      return false;
    }

    likers.delete(userId);

    const counter = this.counters.get(postId);
    if (counter) {
      const shardIndex = this.hashString(userId) % this.shardCount;
      counter.decrement(shardIndex);
    }
    return true;
  }

  public getLikeCountExact(postId: string): number {
    return this.counters.get(postId)?.sum() ?? 0;
  }

  public getLikeCountFast(postId: string): number {
    return this.statsCache.get(postId)?.cachedTotalCount ?? this.getLikeCountExact(postId);
  }

  public rollupAllCounts(): void {
    const now = Date.now();
    for (const [postId, counter] of this.counters.entries()) {
      const exact = counter.sum();
      this.statsCache.set(postId, {
        cachedTotalCount: exact,
        lastRollupTimeMs: now
      });
    }
  }

  private hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash = hash & hash;
    }
    return Math.abs(hash);
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS SHARDED LIKE SERVICE DEMO ===");
  const service = new ShardedLikeService();
  
  service.likePost("user_1", "post_A");
  service.likePost("user_2", "post_A");
  service.likePost("user_3", "post_A");
  service.likePost("user_1", "post_A"); // Duplicate
  
  console.log(\`Exact like count: \${service.getLikeCountExact("post_A")}\`);
  
  service.rollupAllCounts();
  console.log(\`Fast like count: \${service.getLikeCountFast("post_A")}\`);
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import threading
from enum import Enum
from typing import Dict, Set

class LikeAction(Enum):
    LIKE = "LIKE"
    UNLIKE = "UNLIKE"

class ShardedCounter:
    def __init__(self, shard_count: int):
        self.shards = [0] * shard_count
        self.locks = [threading.Lock() for _ in range(shard_count)]
        self.shard_count = shard_count

    def increment(self, shard_index: int) -> None:
        with self.locks[shard_index]:
            self.shards[shard_index] += 1

    def decrement(self, shard_index: int) -> None:
        with self.locks[shard_index]:
            self.shards[shard_index] -= 1

    def sum(self) -> int:
        total = 0
        for i in range(self.shard_count):
            with self.locks[i]:
                total += self.shards[i]
        return total

class PostStats:
    def __init__(self, initial_count: int):
        self.cached_total_count = initial_count
        self.last_rollup_time_ms = int(time.time() * 1000)

class ShardedLikeService:
    def __init__(self, shard_count: int = 4):
        self.counters: Dict[str, ShardedCounter] = {}
        self.post_likes_map: Dict[str, Set[str]] = {} # postId -> UserIds
        self.stats_cache: Dict[str, PostStats] = {}
        self.shard_count = shard_count
        self.lock = threading.Lock()

    def like_post(self, user_id: str, post_id: str) -> bool:
        with self.lock:
            if post_id not in self.post_likes_map:
                self.post_likes_map[post_id] = set()
            likers = self.post_likes_map[post_id]
            
            if user_id in likers:
                return False # Already liked
            
            likers.add(user_id)

            if post_id not in self.counters:
                self.counters[post_id] = ShardedCounter(self.shard_count)
            counter = self.counters[post_id]

        # Route out-of-lock using shard index hashing
        shard_idx = abs(hash(user_id)) % self.shard_count
        counter.increment(shard_idx)
        return True

    def unlike_post(self, user_id: str, post_id: str) -> bool:
        with self.lock:
            likers = self.post_likes_map.get(post_id)
            if not likers or user_id not in likers:
                return False
            
            likers.remove(user_id)
            counter = self.counters.get(post_id)

        if counter:
            shard_idx = abs(hash(user_id)) % self.shard_count
            counter.decrement(shard_idx)
        return True

    def get_like_count_exact(self, post_id: str) -> int:
        counter = self.counters.get(post_id)
        return counter.sum() if counter else 0

    def get_like_count_fast(self, post_id: str) -> int:
        stats = self.stats_cache.get(post_id)
        return stats.cached_total_count if stats else self.get_like_count_exact(post_id)

    def rollup_all_counts(self) -> None:
        now = int(time.time() * 1000)
        for post_id, counter in list(self.counters.items()):
            exact = counter.sum()
            self.stats_cache[post_id] = PostStats(exact)

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON SHARDED LIKE SERVICE DEMO ===")
    service = ShardedLikeService()
    
    service.like_post("user_1", "post_A")
    service.like_post("user_2", "post_A")
    service.like_post("user_3", "post_A")
    service.like_post("user_1", "post_A") # Duplicate
    
    print(f"Exact like count: {service.get_like_count_exact('post_A')}")
    
    service.rollup_all_counts()
    print(f"Fast like count: {service.get_like_count_fast('post_A')}")
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "74-like-count-sharded",
  quickCard: {
    kind: "lld",
    entities: [
      "ShardedLikeService",
      "ShardedCounter",
      "PostStats",
      "LikeEvent",
      "LikeAction",
    ],
    patterns: [
      { pattern: "Sharded Counter", where: "`ShardedCounter` holds an `AtomicLong[]` so parallel likes on a hot post land on different atomics instead of one." },
      { pattern: "Cache Proxy", where: "A rollup job every 10 seconds sums shards into `PostStats`, so `getLikeCountFast()` is O(1) and eventually consistent." },
      { pattern: "Single Responsibility", where: "Write sharding, liker deduplication and the scheduled rollup are separate pieces." },
    ],
    keyIdea: "Choose the shard deterministically from the user, `abs(hash(userId)) % N`, so an unlike decrements the exact shard the like incremented. Contention spreads across shards, the total stays exact, and a per-post liker set owns correctness.",
    hazard: "One user liking twice and being counted twice. `postLikesMap` holds a concurrent set whose `add()` reports whether the user was new, so only a first like reaches `increment()`. Each shard is an `AtomicLong`, so no update is lost.",
    extensions: [
      "Give hot posts more shards than the default of 4, accepting that `getLikeCountExact()` then costs O(shards).",
      "Swap the liker set for a Bloom filter to save memory, with an exact check behind it to absorb false positives.",
      "Publish each `LikeEvent` to a queue so durable storage and notifications consume likes asynchronously.",
    ],
  },
  title: "Like Count System (Sharded)",
  order: 74,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Asymmetric Shard Routing Hash Functions</strong>: Maps liking actions dynamically to one of N independent counter shards.</li>
              <li><strong>Lock-Free Sharded Writes</strong>: Increments and decrements atomic variables to support massive parallel updates without hot-key lock bottlenecks.</li>
              <li><strong>User Likers Deduplication Registers</strong>: Blocks duplicate likes by maintaining in-memory user ID sets per post.</li>
              <li><strong>Dual-Path Read System</strong>: Sums all shards for exact reads, or queries cached rollups for low-latency, eventually consistent reads.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Dynamic Client Event Feeds</strong>: Simplifies notification pushes and UI rendering.</li>
              <li><strong>Physical Bloom Filters</strong>: Replaces probabilistic tracking with standard sets to prioritize exact, zero-collision lookups.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The service hashes each user to a shard of a per-post counter, dedupes likers in a set, and lets a scheduled rollup sum shards into a cached total. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Like Count System (Sharded)  ·  UML Class Diagram
================================================================================================================

         ┌────────────────────────────────────────────────────┐
         │                 ShardedLikeService                 │
         ├────────────────────────────────────────────────────┤
         │ - counters: Map<String, ShardedCounter>            │
         │ - postLikesMap: Map<String, Set<String>>           │
         │ - statsCache: Map<String, PostStats>               │
         │ - rollupScheduler: ScheduledExecutorService        │
         │ - defaultShardCount: int                           │
         ├────────────────────────────────────────────────────┤
         │ + likePost(user, post)  «AHA dedup + hash shard»   │
         │ + unlikePost(user, post)  «same shard undo»        │
         │ + getLikeCountExact(post)  getLikeCountFast(post)  │
         │ - rollupAllCounts()  «AHA sum shards -> cache»     │
         └──────────────────────────┬─────────────────────────┘
                                    │
                  ┌─────────────────┴──────────────────┬──────────────────────────────────┐
                  │ per-post counter                   │ rollup cache                     │ event
                  ▼                                    ▼                                  ▼
  ┌───────────────────────────────┐      ┌───────────────────────────┐      ┌───────────────────────────┐
  │        ShardedCounter         │      │         PostStats         │      │         LikeEvent         │
  ├───────────────────────────────┤      ├───────────────────────────┤      ├───────────────────────────┤
  │ - shards: AtomicLong[]        │      │ - cachedTotalCount: long  │      │ - userId, postId: String  │
  │ - shardCount: int             │      │ - lastRollupTimeMs: long  │      │ - action: LikeAction      │
  ├───────────────────────────────┤      └───────────────────────────┘      │ - timestampMs: long       │
  │ + increment(i)  decrement(i)  │                                         └───────────────────────────┘
  │ + sum()  «O(shards)»          │
  └───────────────────────────────┘

  postLikesMap: postId ──▶ Set<userId> (dedup, source of truth)   ·   shard = abs(hash(userId)) % N (deterministic)

  AHA: shard is chosen DETERMINISTICALLY from userId so unlike() decrements the SAME shard like() incremented
  -> total stays exact while contention spreads across shards. Set.add() returns new? -> O(1) dedup, counter is
  a pure tally. Reads split: exact = sum shards O(N); fast = cached rollup O(1), eventually consistent.

  Legend:   ──▶ association    AtomicLong[] = lock-free shards    rollup = periodic Σ shards into cache
`} />
          <ul>
            <li><strong>ShardedCounter</strong>: An array of atomic counters per post, summed only when an exact total is needed.</li>
            <li><strong>PostStats</strong>: Caches the last rolled-up total so hot reads skip the shard summation.</li>
            <li><strong>postLikesMap</strong>: A per-post set of user ids that enforces one like per user.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Sharded Counter Pattern</strong>: Resolves write contention on hot keys by dividing atomic operations across multiple shards.</li>
            <li><strong>Proxy Pattern (Cache Proxy)</strong>: Serves cached aggregates from a roll-up index to speed up high-frequency reads.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Separates write-contention mitigation, user deduplication, and scheduled rollup operations.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Hash Sharding, Dedup & Read-Path Split",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A like on a celebrity post is a write hot spot. The design spreads those writes, prevents double counting, and offers two read paths tuned for different needs.</p>
          <h3>Deterministic Sharding By User</h3>
          <p>Unlike the random sharding used for pure tallies, a like must be reversible: an unlike has to undo the exact increment it made. The aha moment is to pick the shard deterministically from the user id, so both like and unlike route to the same shard. This spreads contention across shards while guaranteeing a decrement lands on the same counter the increment did, leaving the total exactly correct.</p>
          <h3>Dedup Before Counting</h3>
          <p>A per-post set of liker ids is the source of truth for membership. Adding to a set returns whether the value was new, so a repeat like is detected in O(1) and never touches a counter. The counter is purely a fast tally; the set guards correctness.</p>
          <h3>Exact Versus Fast Reads</h3>
          <p>Summing shards gives an exact count but costs O(shards) per read, which is wasteful when a slightly stale number is fine. So a background rollup periodically sums the shards and caches the total. The fast read returns that cached value in O(1) and accepts eventual consistency, while the exact read still sums live shards when precision matters. Writers never block on either read.</p>
          <ol>
            <li>Check the liker set first and reject duplicates in O(1).</li>
            <li>Hash the user id to a fixed shard for both like and unlike.</li>
            <li>Increment or decrement that one atomic shard.</li>
            <li>Roll up shard sums into a cache for O(1) eventually consistent reads.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Shard Hashing Divisions & Rollup Caches</h3>
          <ol>
            <li><strong>High-Frequency Liking Submission</strong>:
              <ol type="a">
                <li>Query the deduplication register to verify if the user has already liked the post. If yes, reject.</li>
                <li>Calculate a shard index: <code>{"index = abs(hash(userId)) % N"}</code>.</li>
                <li>Increment the atomic counter for that shard, avoiding global lock bottlenecks.</li>
              </ol>
            </li>
            <li><strong>Background Rollup Syncing</strong>:
              <ol type="a">
                <li>Run a background sync process at 10-second intervals.</li>
                <li>Sum all shards for each post to calculate the exact current totals.</li>
                <li>Update the cached total counts, allowing subsequent reads to use the fast, eventually consistent pathway.</li>
              </ol>
            </li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            Securing large counter arrays under extreme traffic:
          </p>
          <ul>
            <li><strong>Atomic Operations</strong>: Individual shards use atomic counters to prevent race conditions during high-volume updates.</li>
            <li><strong>Decoupled Writes</strong>: Hashed sharding routes parallel writes to different variables, minimizing CPU cache-line bouncing and lock contention.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating sharded counters, user deduplication, fast/exact read pathways, and background rollup jobs in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A sharded like counter is a write-contention and eventual-consistency problem, so it connects to other counter and aggregation designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/72-live-reactions" className="content-internal-link">Live Reactions</Link> shares the sharded-counter write path for high volume.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/75-metrics-aggregator" className="content-internal-link">Metrics Aggregator</Link> shares periodic rollup into cached aggregates.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares atomic counters under heavy concurrency.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> splits write sharding, dedup, and rollup.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> frames the exact versus fast read trade-off.</li>
          </ul>
        </div>
      ),
    },
  ],
};
