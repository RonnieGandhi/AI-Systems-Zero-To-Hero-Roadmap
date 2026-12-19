import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Follower / Following System";
export const summary = "Design a follower/following system supporting asymmetric relationships (follow without approval), mutual follow detection, follower/following counts, and efficient feed candidate lookup.";
export const category = "Social";
export const difficulty = 2;
export const keyFocus = "Asymmetric Relation Modeling";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantReadWriteLock;

class FollowRelation {
    private final String followerId;
    private final String followeeId;
    private final long createdAtMs;

    public FollowRelation(String followerId, String followeeId) {
        this.followerId = followerId;
        this.followeeId = followeeId;
        this.createdAtMs = System.currentTimeMillis();
    }

    public String getFollowerId() { return followerId; }
    public String getFolloweeId() { return followeeId; }
    public long getCreatedAtMs() { return createdAtMs; }
}

class FollowService {
    // Bidirectional Adjacency Sets
    private final ConcurrentHashMap<String, Set<String>> followersMap = new ConcurrentHashMap<>(); // userId -> Set of Follower IDs
    private final ConcurrentHashMap<String, Set<String>> followingMap = new ConcurrentHashMap<>(); // userId -> Set of Followee IDs
    
    // Count Caches with Atomic Updates
    private final ConcurrentHashMap<String, AtomicInteger> followerCounts = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, AtomicInteger> followingCounts = new ConcurrentHashMap<>();

    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();

    // O(1) follow relation insertion with full sync lock
    public boolean follow(String followerId, String followeeId) {
        if (followerId.equals(followeeId)) {
            throw new IllegalArgumentException("Users cannot follow themselves.");
        }

        rwLock.writeLock().lock();
        try {
            // Add to following set of the follower
            Set<String> following = followingMap.computeIfAbsent(followerId, k -> ConcurrentHashMap.newKeySet());
            boolean isNew = following.add(followeeId);
            
            if (!isNew) {
                return false; // Relation already exists
            }

            // Add to followers set of the followee
            Set<String> followers = followersMap.computeIfAbsent(followeeId, k -> ConcurrentHashMap.newKeySet());
            followers.add(followerId);

            // Increment Count Caches atomically
            followingCounts.computeIfAbsent(followerId, k -> new AtomicInteger(0)).incrementAndGet();
            followerCounts.computeIfAbsent(followeeId, k -> new AtomicInteger(0)).incrementAndGet();

            return true;
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    // O(1) follow relation removal
    public boolean unfollow(String followerId, String followeeId) {
        rwLock.writeLock().lock();
        try {
            Set<String> following = followingMap.get(followerId);
            if (following == null || !following.contains(followeeId)) {
                return false; // Relation doesn't exist
            }

            following.remove(followeeId);
            
            Set<String> followers = followersMap.get(followeeId);
            if (followers != null) {
                followers.remove(followerId);
            }

            // Decrement Count Caches atomically
            decrementCount(followingCounts, followerId);
            decrementCount(followerCounts, followeeId);

            return true;
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public boolean isFollowing(String followerId, String followeeId) {
        rwLock.readLock().lock();
        try {
            Set<String> following = followingMap.get(followerId);
            return following != null && following.contains(followeeId);
        } finally {
            rwLock.readLock().unlock();
        }
    }

    // Mutual follow check
    public boolean isMutual(String userA, String userB) {
        rwLock.readLock().lock();
        try {
            return isFollowing(userA, userB) && isFollowing(userB, userA);
        } finally {
            rwLock.readLock().unlock();
        }
    }

    // Intersection of followers and followees to return mutuals
    public Set<String> getMutualFollows(String userId) {
        rwLock.readLock().lock();
        try {
            Set<String> following = followingMap.get(userId);
            Set<String> followers = followersMap.get(userId);

            if (following == null || followers == null || following.isEmpty() || followers.isEmpty()) {
                return Collections.emptySet();
            }

            // Intersect sets
            Set<String> mutuals = new HashSet<>(following);
            mutuals.retainAll(followers);
            return mutuals;
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public int getFollowerCount(String userId) {
        rwLock.readLock().lock();
        try {
            AtomicInteger count = followerCounts.get(userId);
            return count != null ? count.get() : 0;
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public int getFollowingCount(String userId) {
        rwLock.readLock().lock();
        try {
            AtomicInteger count = followingCounts.get(userId);
            return count != null ? count.get() : 0;
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public Set<String> getFollowers(String userId) {
        rwLock.readLock().lock();
        try {
            Set<String> followers = followersMap.get(userId);
            return followers != null ? new HashSet<>(followers) : Collections.emptySet();
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public Set<String> getFollowing(String userId) {
        rwLock.readLock().lock();
        try {
            Set<String> following = followingMap.get(userId);
            return following != null ? new HashSet<>(following) : Collections.emptySet();
        } finally {
            rwLock.readLock().unlock();
        }
    }

    private void decrementCount(ConcurrentHashMap<String, AtomicInteger> map, String key) {
        AtomicInteger count = map.get(key);
        if (count != null) {
            count.updateAndGet(val -> Math.max(0, val - 1));
        }
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== JAVA FOLLOWER SYSTEM DEMO ===");
        FollowService service = new FollowService();

        // Establish connections
        service.follow("Alice", "Bob");
        service.follow("Alice", "Charlie");
        service.follow("Bob", "Alice"); // Bob also follows Alice (Mutual)
        
        System.out.println("Alice follows Bob: " + service.isFollowing("Alice", "Bob"));
        System.out.println("Bob follows Alice: " + service.isFollowing("Bob", "Alice"));
        System.out.println("Alice and Bob mutual? " + service.isMutual("Alice", "Bob"));
        System.out.println("Alice and Charlie mutual? " + service.isMutual("Alice", "Charlie"));

        System.out.println("Alice follower count: " + service.getFollowerCount("Alice"));
        System.out.println("Alice following count: " + service.getFollowingCount("Alice"));

        System.out.println("Alice mutual follows list: " + service.getMutualFollows("Alice"));

        // Test concurrent follows
        System.out.println("Simulating concurrent follower actions...");
        ExecutorService executor = Executors.newFixedThreadPool(4);
        for (int i = 1; i <= 10; i++) {
            final String followerName = "User_" + i;
            executor.submit(() -> {
                service.follow(followerName, "Bob");
            });
        }

        executor.shutdown();
        executor.awaitTermination(2, TimeUnit.SECONDS);

        System.out.println("Bob total followers (should be 11: Alice + 10 concurrent): " + service.getFollowerCount("Bob"));

        // Unfollow test
        service.unfollow("Alice", "Bob");
        System.out.println("Alice unfollowed Bob. Alice following Bob? " + service.isFollowing("Alice", "Bob"));
        System.out.println("Bob total followers now: " + service.getFollowerCount("Bob"));

        System.out.println("=== END OF JAVA DEMO ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface FollowRelation {
  followerId: string;
  followeeId: string;
  createdAtMs: number;
}

export class FollowService {
  private followersMap = new Map<string, Set<string>>(); // targetUserId -> followers set
  private followingMap = new Map<string, Set<string>>(); // sourceUserId -> followees set
  private followerCounts = new Map<string, number>();
  private followingCounts = new Map<string, number>();

  public follow(followerId: string, followeeId: string): boolean {
    if (followerId === followeeId) {
      throw new Error("Users cannot follow themselves.");
    }

    if (!this.followingMap.has(followerId)) {
      this.followingMap.set(followerId, new Set());
    }
    const following = this.followingMap.get(followerId)!;
    if (following.has(followeeId)) {
      return false; // Relation already exists
    }

    following.add(followeeId);

    if (!this.followersMap.has(followeeId)) {
      this.followersMap.set(followeeId, new Set());
    }
    this.followersMap.get(followeeId)!.add(followerId);

    // Update caches
    this.followingCounts.set(followerId, (this.followingCounts.get(followerId) ?? 0) + 1);
    this.followerCounts.set(followeeId, (this.followerCounts.get(followeeId) ?? 0) + 1);

    return true;
  }

  public unfollow(followerId: string, followeeId: string): boolean {
    const following = this.followingMap.get(followerId);
    if (!following || !following.has(followeeId)) {
      return false; // Relation does not exist
    }

    following.delete(followeeId);
    this.followersMap.get(followeeId)?.delete(followerId);

    // Update counts safely
    const currentFollowing = this.followingCounts.get(followerId) ?? 0;
    this.followingCounts.set(followerId, Math.max(0, currentFollowing - 1));

    const currentFollowers = this.followerCounts.get(followeeId) ?? 0;
    this.followerCounts.set(followeeId, Math.max(0, currentFollowers - 1));

    return true;
  }

  public isFollowing(followerId: string, followeeId: string): boolean {
    return this.followingMap.get(followerId)?.has(followeeId) ?? false;
  }

  public isMutual(userA: string, userB: string): boolean {
    return this.isFollowing(userA, userB) && this.isFollowing(userB, userA);
  }

  public getMutualFollows(userId: string): Set<string> {
    const following = this.followingMap.get(userId);
    const followers = this.followersMap.get(userId);

    if (!following || !followers || following.size === 0 || followers.size === 0) {
      return new Set();
    }

    const mutuals = new Set<string>();
    for (const id of following) {
      if (followers.has(id)) {
        mutuals.add(id);
      }
    }
    return mutuals;
  }

  public getFollowerCount(userId: string): number {
    return this.followerCounts.get(userId) ?? 0;
  }

  public getFollowingCount(userId: string): number {
    return this.followingCounts.get(userId) ?? 0;
  }

  public getFollowers(userId: string): Set<string> {
    return this.followersMap.get(userId) ?? new Set();
  }

  public getFollowing(userId: string): Set<string> {
    return this.followingMap.get(userId) ?? new Set();
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS FOLLOWER SYSTEM DEMO ===");
  const service = new FollowService();

  service.follow("Alice", "Bob");
  service.follow("Alice", "Charlie");
  service.follow("Bob", "Alice");

  console.log(\`Alice follows Bob: \${service.isFollowing("Alice", "Bob")}\`);
  console.log(\`Alice and Bob mutual: \${service.isMutual("Alice", "Bob")}\`);
  console.log(\`Alice followers: \${service.getFollowerCount("Alice")}, following: \${service.getFollowingCount("Alice")}\`);
  console.log(\`Alice mutual list: \${Array.from(service.getMutualFollows("Alice"))}\`);

  service.unfollow("Alice", "Bob");
  console.log(\`After unfollow: Alice follows Bob? \${service.isFollowing("Alice", "Bob")}\`);
  console.log(\`Bob total followers: \${service.getFollowerCount("Bob")}\`);

  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import threading
from typing import Dict, Set

class FollowRelation:
    def __init__(self, follower_id: str, followee_id: str):
        self.follower_id = follower_id
        self.followee_id = followee_id
        self.created_at_ms = int(time.time() * 1000)

class FollowService:
    def __init__(self):
        self.followers_map: Dict[str, Set[str]] = {} # user_id -> followers
        self.following_map: Dict[str, Set[str]] = {} # user_id -> followees
        self.follower_counts: Dict[str, int] = {}
        self.following_counts: Dict[str, int] = {}
        self.lock = threading.RLock()

    def follow(self, follower_id: str, followee_id: str) -> bool:
        if follower_id == followee_id:
            raise ValueError("Users cannot follow themselves.")

        with self.lock:
            if follower_id not in self.following_map:
                self.following_map[follower_id] = set()
            following = self.following_map[follower_id]

            if followee_id in following:
                return False # Relation already exists

            following.add(followee_id)

            if followee_id not in self.followers_map:
                self.followers_map[followee_id] = set()
            self.followers_map[followee_id].add(follower_id)

            # Update count caches
            self.following_counts[follower_id] = self.following_counts.get(follower_id, 0) + 1
            self.follower_counts[followee_id] = self.follower_counts.get(followee_id, 0) + 1
            return True

    def unfollow(self, follower_id: str, followee_id: str) -> bool:
        with self.lock:
            following = self.following_map.get(follower_id)
            if not following or followee_id not in following:
                return False # Relation does not exist

            following.remove(followee_id)
            
            followers = self.followers_map.get(followee_id)
            if followers and follower_id in followers:
                followers.remove(follower_id)

            # Update count caches safely
            self.following_counts[follower_id] = max(0, self.following_counts.get(follower_id, 0) - 1)
            self.follower_counts[followee_id] = max(0, self.follower_counts.get(followee_id, 0) - 1)
            return True

    def is_following(self, follower_id: str, followee_id: str) -> bool:
        with self.lock:
            following = self.following_map.get(follower_id)
            return following is not None and followee_id in following

    def is_mutual(self, user_a: str, user_b: str) -> bool:
        with self.lock:
            return self.is_following(user_a, user_b) and self.is_following(user_b, user_a)

    def get_mutual_follows(self, user_id: str) -> Set[str]:
        with self.lock:
            following = self.following_map.get(user_id, set())
            followers = self.followers_map.get(user_id, set())

            if not following or not followers:
                return set()

            return following.intersection(followers)

    def get_follower_count(self, user_id: str) -> int:
        with self.lock:
            return self.follower_counts.get(user_id, 0)

    def get_following_count(self, user_id: str) -> int:
        with self.lock:
            return self.following_counts.get(user_id, 0)

    def get_followers(self, user_id: str) -> Set[str]:
        with self.lock:
            return set(self.followers_map.get(user_id, set()))

    def get_following(self, user_id: str) -> Set[str]:
        with self.lock:
            return set(self.following_map.get(user_id, set()))

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON FOLLOWER SYSTEM DEMO ===")
    service = FollowService()

    service.follow("Alice", "Bob")
    service.follow("Alice", "Charlie")
    service.follow("Bob", "Alice")

    print(f"Alice follows Bob? {service.is_following('Alice', 'Bob')}")
    print(f"Alice & Bob mutual? {service.is_mutual('Alice', 'Bob')}")
    print(f"Alice followers: {service.get_follower_count('Alice')}, following: {service.get_following_count('Alice')}")
    print(f"Alice mutual set: {service.get_mutual_follows('Alice')}")

    service.unfollow("Alice", "Bob")
    print(f"After unfollow: Alice follows Bob? {service.is_following('Alice', 'Bob')}")
    print(f"Bob total followers: {service.get_follower_count('Bob')}")

    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "70-follower-system",
  quickCard: {
    kind: "lld",
    entities: [
      "FollowService",
      "FollowRelation",
    ],
    patterns: [
      { pattern: "Mirrored adjacency sets", where: "`followingMap` and `followersMap` hold each edge twice so both directions read in O(1)." },
      { pattern: "Denormalized counters", where: "Atomic `followerCounts` and `followingCounts` answer size queries without scanning a celebrity's follower set." },
      { pattern: "Read-Write Lock", where: "Java `FollowService.rwLock` lets queries share the read lock while `follow()` and `unfollow()` take the write lock." },
    ],
    keyIdea: "Write every follow edge twice, into the follower's following set and the followee's followers set, so both questions are O(1) reads. Mutuals are following intersected with followers, and denormalized counters stay in step.",
    hazard: "A half-written edge or a drifting count. `follow()` and `unfollow()` update both maps and both counters under the write lock, a duplicate follow returns false before counting, and decrements clamp at zero.",
    extensions: [
      "Cursor-paginated follower lists instead of copying the whole set in `getFollowers()`.",
      "Private accounts with a pending request state before the edge enters both maps.",
      "Friend suggestions from a two-hop walk over `followingMap`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why store every follow edge twice in followingMap and followersMap?",
        answer: "The two questions are different reads. Who does Alice follow is a lookup in followingMap, and who follows Bob is a lookup in followersMap. With one map, the second question scans every user. Writing twice makes both O(1) and makes getMutualFollows a simple retainAll. The cost is that follow and unfollow must change both maps and both counters together, or the copies drift. That is the job of the write lock.",
        level: "senior",
      },
      {
        question: "Two threads run follow(A, B) and unfollow(A, B) at the same moment. Can the maps and counts disagree?",
        answer: "Not in Java. Both methods take rwLock.writeLock(), so one finishes completely before the other starts. Follow adds to followingMap, then followersMap, then bumps both counters. Unfollow reverses all of it. Without that lock, an unfollow could land between the two set adds and leave an edge in only one direction. Test by running many threads on one pair and asserting that the counts equal the set sizes at the end.",
        level: "senior",
      },
      {
        question: "Counts are atomic and the sets are concurrent. Is the write lock then redundant?",
        answer: "No. Each structure is safe alone, but follow touches four of them as one unit. Without the lock, a reader could see Bob in followingMap for Alice while getFollowers for Bob still misses Alice, or see a count that is ahead of the set. The lock makes the pair of maps and counters change atomically for readers. The concurrent types only protect against corrupted internals. The price is that all writers across all users queue on one lock.",
        level: "senior",
      },
      {
        question: "Product wants private accounts where a follow needs approval. Which methods change?",
        answer: "Add a pending set per target, such as requestsMap. follow checks the target's privacy flag and, if private, only adds the follower to requestsMap and returns a pending result. A new approve method takes the write lock and runs the same two map adds and two counter increments that follow does today, so I would move that body into a private addEdge. Counts must not include pending requests, and unfollow must also cancel a pending one.",
        level: "senior",
      },
      {
        question: "How do you test mutual detection and the count clamp deterministically?",
        answer: "FollowService has no clock or randomness, so tests are simple. Build edges A to B and B to A and assert isMutual and that getMutualFollows for A contains B. Remove one side and assert both turn false. For the clamp, call unfollow twice and assert the second returns false and the counts stay at zero, since decrementCount uses Math.max. A concurrent test releases ten threads with an executor and checks that getFollowerCount equals the set size.",
        level: "senior",
      },
      {
        question: "A celebrity has 20 million followers. What is wrong with getFollowers, and what do you change?",
        answer: "getFollowers copies the whole set into a new HashSet while holding the read lock, so one call costs O(n) memory and time and blocks every follow writer until it ends. getMutualFollows has the same copy. I would return pages with a cursor over a stable order, such as follow time from FollowRelation.createdAtMs, which is defined but not stored today. Counts stay O(1) because of followerCounts. The cost is a sorted structure per user instead of a plain set.",
        level: "staff",
      },
      {
        question: "One global write lock serves all users. How do you shard it, and what new failure appears?",
        answer: "A follow only touches the follower's following entry and the followee's followers entry, so lock striping by user id is enough. Take the two stripe locks in a fixed order, for example by stripe index, or two opposite follows between the same users would deadlock. Readers of one user take only that stripe. The failure mode is the ordering bug and the case where both ids share a stripe, which must lock once. Counters and sets stay as they are.",
        level: "staff",
      },
      {
        question: "The graph no longer fits on one machine. What does the double write become?",
        answer: "The two maps become two partitioned tables, one keyed by follower and one by followee, so a follow writes to two shards and the rwLock cannot cover both. Make the primary write to the follower's shard and publish an event that updates the followee's shard and its counter. Consumers must be idempotent, because a replay would otherwise double count. Counters become eventually consistent, so the UI may briefly show a stale number, which is an accepted trade.",
        level: "staff",
      },
    ],
  },
  title: "Follower / Following System",
  order: 70,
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
              <li><strong>Asymmetric Follow Mechanics</strong>: Models unidirectional follow actions cleanly (following someone does not force a reciprocal connection).</li>
              <li><strong>Dual Adjacency Graph Sets</strong>: Maintains separate follower and following directories for O(1) read checks.</li>
              <li><strong>Mutual Follow Intersects</strong>: Intersects follower lists to verify mutual status (critical for locking direct messaging permissions).</li>
              <li><strong>Count Cache Cache updates</strong>: Increments and decrements counter blocks atomically during transactions.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Direct Activity timeline generators</strong>: Simplifies actual news feed timeline building, query pipelines, and caches.</li>
              <li><strong>User Profile Assets / Block lists</strong>: Blocks user avatar renders, profile descriptions, and user reporting endpoints.</li>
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
          <p>The service stores the social graph as two mirrored adjacency maps plus denormalized count caches, all guarded by a read-write lock. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Follower / Following System  ·  UML Class Diagram
================================================================================================================

  ┌─────────────────────────────────────────────────────────────┐
  │                        FollowService                        │
  ├─────────────────────────────────────────────────────────────┤
  │ - followersMap: Map<String, Set<String>>                    │
  │ - followingMap: Map<String, Set<String>>                    │
  │ - followerCounts: Map<String, AtomicInteger>                │
  │ - followingCounts: Map<String, AtomicInteger>               │
  │ - rwLock: ReentrantReadWriteLock                            │
  ├─────────────────────────────────────────────────────────────┤
  │ + follow(follower, followee)  «AHA mirror both maps»        │
  │ + unfollow(follower, followee)                              │
  │ + isMutual(a, b)  getMutualFollows(u)  «AHA set intersect»  │
  │ + getFollowerCount(u)  «AHA O(1) cache»                     │
  └───────────┬─────────────────────────────────────────────────┘
              │ records edges
              ▼
  ┌───────────────────────┐
  │    FollowRelation     │
  ├───────────────────────┤
  │ - followerId: String  │
  │ - followeeId: String  │
  │ - createdAtMs: long   │
  └───────────────────────┘

  followingMap: userId ──▶ Set<followeeId>   ·   followersMap: userId ──▶ Set<followerId>   (same edge, both ways)

  AHA: each follow is written TWICE (follower's following-set + followee's followers-set) so BOTH directions
  read in O(1) -- space-for-time. Mutuals = following ∩ followers (retainAll over a copy). Atomic counters
  are kept in sync with every edge change, so getFollowerCount is O(1) and never scans a celebrity's follower set.

  Legend:   ──▶ association    ∩ set intersection    dual maps mirror one edge    counts denormalized for O(1)
`} />
          <ul>
            <li><strong>Mirrored maps</strong>: <code>followingMap</code> and <code>followersMap</code> store the same edge from both directions for O(1) lookups either way.</li>
            <li><strong>Count caches</strong>: Atomic follower and following counters avoid scanning large sets just to answer a size query.</li>
            <li><strong>FollowRelation</strong>: A lightweight edge record capturing who followed whom and when.</li>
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
            <li><strong>Graph Representation Design</strong>: Implements graph adjacency sets to represent asymmetric nodes and social links.</li>
            <li><strong>Denormalized Count Cache</strong>: Protects servers from computing <code>Set.size()</code> on high-follower accounts by tracking metrics in an atomic count cache. This is a cached counter next to the data and not the Proxy pattern, because no wrapper object stands in for the sets.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Isolates follow state updates from timeline layouts and message routing.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Mirrored Adjacency, Mutual Intersection & Count Caches",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A follow graph must answer two very different questions quickly: who follows me and whom do I follow. One adjacency map cannot serve both cheaply, which drives the central design choice here.</p>
          <h3>Why Store The Edge Twice</h3>
          <p>A single map from user to followees answers who do I follow in O(1), but answering who follows me would require scanning every user. The aha moment is to store each follow edge in two maps at once: once under the follower's following set and once under the followee's followers set. Both directions then read in O(1), at the cost of writing two entries per follow. This mirrored adjacency is the classic space-for-time trade that social graphs rely on.</p>
          <h3>Mutual Follows By Set Intersection</h3>
          <p>Two users are mutual when each follows the other. Rather than checking pairs one by one, the mutual set for a user is the intersection of the people they follow with the people who follow them. The Java blueprint copies the following set and retains only the ids that also appear in the followers set, which takes time proportional to the following set, while the other two blueprints build the same intersection with their set helpers. That is what powers direct-message eligibility.</p>
          <h3>Denormalized Counts</h3>
          <p>Follower counts are read constantly on profile loads, and calling size on a celebrity's follower set repeatedly is wasteful. The design keeps atomic counters that increment and decrement alongside each edge change, so a count read is a single O(1) lookup that never touches the underlying set.</p>
          <ol>
            <li>Write each follow into both the following and followers maps.</li>
            <li>Answer either direction of the relationship in O(1).</li>
            <li>Compute mutuals by intersecting the two sets of the user.</li>
            <li>Maintain atomic counters so size queries stay O(1).</li>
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
          <h3>Atomicity & Celebrity Scale Mitigation</h3>
          <ol>
            <li><strong>Asymmetric Follow Processing</strong>:
              <ol type="a">
                <li>Reject a request where the follower and the followee are the same user.</li>
                <li>Take the write lock and add the relationship to the follower's <code>followingMap</code> and the followee's <code>followersMap</code>, returning false early if the edge already exists.</li>
                <li>Increment both count caches before releasing the write lock, so no reader sees the maps and the counts disagree.</li>
              </ol>
            </li>
            <li><strong>Celebrity Scaling & Feed Lookup Strategy (Interview context)</strong>:
              <ol type="a">
                <li>For standard accounts, push model fan-out updates to follower homefeeds on publish.</li>
                <li>For celebrities with millions of followers, avoid write fan-out. Followers instead query celebrity stories dynamically on load (pull model fan-out).</li>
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
            Protecting graph states during high-volume follow and unfollow requests:
          </p>
          <ul>
            <li><strong>Atomic Counts</strong>: Follow count caches use atomic updates to prevent lost updates under parallel operations.</li>
            <li><strong>Concurrent Graph Sets</strong>: Graph edges utilize concurrent sets to support high-throughput lookups without blocking reads.</li>
            <li><strong>Read-Write Lock</strong>: In Java, <code>FollowService.rwLock</code> is a <Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> over the two mirrored adjacency maps and the count caches. <code>follow</code> and <code>unfollow</code> take the write lock because they update both maps and both counts together. Every query, such as <code>isFollowing</code>, <code>isMutual</code> and <code>getFollowerCount</code>, takes the read lock. <code>isMutual</code> holds the read lock and calls <code>isFollowing</code>, which takes it again, and that is safe because the lock is reentrant for readers. The Python blueprint uses one <code>RLock</code> for everything, and TypeScript needs no lock on a single thread.</li>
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
          <p>Production reference implementations demonstrating asymmetric relationships, mutual follow intersections, and atomic count caching in Java, TypeScript, and Python.</p>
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
          <p>A follower system is a bidirectional graph with denormalized counters, so it underpins other social and feed designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/68-ephemeral-stories" className="content-internal-link">Ephemeral Stories</Link> reads this graph to build follower feeds.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/69-user-presence" className="content-internal-link">User Presence</Link> uses the graph as its subscriber set for fan-out.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/10-in-memory-kv-store" className="content-internal-link">In-Memory KV Store</Link> shares map-backed state with atomic updates.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> isolates graph state from feeds and messaging.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> lets many queries share the Java graph while a follow or unfollow takes it exclusively.</li>
          </ul>
        </div>
      ),
    },
  ],
};
