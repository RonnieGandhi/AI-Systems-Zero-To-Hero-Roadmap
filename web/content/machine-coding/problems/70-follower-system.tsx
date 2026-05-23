import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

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
          <p>Adjacency tables and mutual intersections mapped out:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                    FollowService                     │
  ├──────────────────────────────────────────────────────┤
  │ - followersMap: ConcurrentHashMap<String, Set<St...  │
  │ - followingMap: ConcurrentHashMap<String, Set<St...  │
  │ - followerCounts: ConcurrentHashMap<String, Atom...  │
  │ - followingCounts: ConcurrentHashMap<String, Ato...  │
  │ - rwLock: ReentrantReadWriteLock                     │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                    FollowRelation                    │
  ├──────────────────────────────────────────────────────┤
  │ - followerId: String                                 │
  │ - followeeId: String                                 │
  │ - createdAtMs: long                                  │
  └──────────────────────────────────────────────────────┘

`
          } />
          <ul>
            <li><strong>FollowRelation</strong>: Records follower IDs, followee IDs, and timestamps.</li>
            <li><strong>FollowService</strong>: Drives relationships, graph indexing, mutual searches, and count caches.</li>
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
            <li><strong>Proxy / Cache Pattern</strong>: Protects servers from computing <code>Set.size()</code> on high-follower accounts by tracking metrics in an atomic count cache.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Isolates follow state updates from timeline layouts and message routing.</li>
          </ul>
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
                <li>Verify target User IDs exist and are not identical.</li>
                <li>Add the relationship to the follower's <code>followingMap</code> and the followee's <code>followersMap</code>.</li>
                <li>Atomically increment both count caches. Roll back if graph updates fail.</li>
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
          <p>Production reference implementations demonstrating asymmetric relationships, mutual follow intersections, and atomic count caching in Java, TypeScript, and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
