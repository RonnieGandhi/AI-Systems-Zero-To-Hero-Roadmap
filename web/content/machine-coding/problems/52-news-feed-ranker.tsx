import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

export const title = "News Feed Ranker";
export const summary = "Design a news feed ranking system that selects and scores posts from a user's social graph, applies engagement-based ranking signals, and produces a personalized, paginated feed.";
export const category = "Social";
export const difficulty = 3;
export const keyFocus = "Scoring Algorithms";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantReadWriteLock;

class Post {
    private final String id;
    private final String authorId;
    private final String content;
    private final long timestamp;
    private final int likes;
    private final int comments;
    private final int shares;

    public Post(String id, String authorId, String content, long timestamp, int likes, int comments, int shares) {
        this.id = id;
        this.authorId = authorId;
        this.content = content;
        this.timestamp = timestamp;
        this.likes = likes;
        this.comments = comments;
        this.shares = shares;
    }

    public String getId() { return id; }
    public String getAuthorId() { return authorId; }
    public String getContent() { return content; }
    public long getTimestamp() { return timestamp; }
    public int getLikes() { return likes; }
    public int getComments() { return comments; }
    public int getShares() { return shares; }
}

class FeedCandidate implements Comparable<FeedCandidate> {
    private final Post post;
    private final double score;

    public FeedCandidate(Post post, double score) {
        this.post = post;
        this.score = score;
    }

    public Post getPost() { return post; }
    public double getScore() { return score; }

    @Override
    public int compareTo(FeedCandidate o) {
        return Double.compare(o.score, this.score); // Descending score sorting
    }
}

class SignalExtractor {
    public static double computeRecencyDecay(Post post, long currentMillis, double decayRate) {
        double ageInHours = (currentMillis - post.getTimestamp()) / (1000.0 * 60.0 * 60.0);
        return Math.exp(-decayRate * Math.max(0.0, ageInHours));
    }

    public static double computeEngagementScore(Post post) {
        return (post.getLikes() * 1.0) + (post.getComments() * 5.0) + (post.getShares() * 10.0);
    }

    public static double computeEdgeWeight(String userId, String authorId, Map<String, Double> userAffinities) {
        return userAffinities.getOrDefault(authorId, 0.1);
    }
}

class FeedService {
    private final Map<String, List<Post>> authorPosts = new ConcurrentHashMap<>();
    private final Map<String, Set<String>> userFollows = new ConcurrentHashMap<>();
    private final Map<String, Map<String, Double>> userAffinities = new ConcurrentHashMap<>();
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();

    public void addPost(Post post) {
        lock.writeLock().lock();
        try {
            authorPosts.computeIfAbsent(post.getAuthorId(), k -> new CopyOnWriteArrayList<>()).add(post);
        } finally {
            lock.writeLock().unlock();
        }
    }

    public void followUser(String followerId, String followeeId) {
        lock.writeLock().lock();
        try {
            userFollows.computeIfAbsent(followerId, k -> ConcurrentHashMap.newKeySet()).add(followeeId);
        } finally {
            lock.writeLock().unlock();
        }
    }

    public void setAffinity(String userId, String authorId, double score) {
        lock.writeLock().lock();
        try {
            userAffinities.computeIfAbsent(userId, k -> new ConcurrentHashMap<>()).put(authorId, score);
        } finally {
            lock.writeLock().unlock();
        }
    }

    public List<Post> getFeed(String userId, int page, int pageSize, int diversityCap, double decayRate) {
        lock.readLock().lock();
        try {
            long currentMillis = System.currentTimeMillis();
            Set<String> followed = userFollows.getOrDefault(userId, Collections.emptySet());
            Map<String, Double> affinities = userAffinities.getOrDefault(userId, Collections.emptyMap());

            List<FeedCandidate> candidates = new ArrayList<>();
            for (String followee : followed) {
                List<Post> posts = authorPosts.getOrDefault(followee, Collections.emptyList());
                for (Post post : posts) {
                    double recency = SignalExtractor.computeRecencyDecay(post, currentMillis, decayRate);
                    double engagement = SignalExtractor.computeEngagementScore(post);
                    double edge = SignalExtractor.computeEdgeWeight(userId, post.getAuthorId(), affinities);

                    // Composite Score formula
                    double score = (engagement + 1.0) * recency * edge;
                    candidates.add(new FeedCandidate(post, score));
                }
            }

            Collections.sort(candidates);

            // Apply author diversity filtering
            List<Post> filteredResult = new ArrayList<>();
            Map<String, Integer> authorCounts = new HashMap<>();
            for (FeedCandidate candidate : candidates) {
                String authorId = candidate.getPost().getAuthorId();
                int currentCount = authorCounts.getOrDefault(authorId, 0);
                if (currentCount < diversityCap) {
                    filteredResult.add(candidate.getPost());
                    authorCounts.put(authorId, currentCount + 1);
                }
            }

            // Slice list for pagination
            int startIndex = (page - 1) * pageSize;
            if (startIndex >= filteredResult.size()) {
                return Collections.emptyList();
            }
            int endIndex = Math.min(startIndex + pageSize, filteredResult.size());
            return filteredResult.subList(startIndex, endIndex);
        } finally {
            lock.readLock().unlock();
        }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== INITIALIZING NEWS FEED RANKER ===");
        FeedService feedService = new FeedService();

        // Setup users & follows
        feedService.followUser("Alice", "Bob");
        feedService.followUser("Alice", "Charlie");

        // Set higher affinity towards Charlie
        feedService.setAffinity("Alice", "Charlie", 2.5);

        // Add posts with different ages and engagement counts
        long now = System.currentTimeMillis();
        
        // Bob's posts (Low affinity, high recency vs low recency)
        feedService.addPost(new Post("p1", "Bob", "Hello world from Bob!", now - (30 * 60 * 1000), 10, 2, 0)); // 30m ago
        feedService.addPost(new Post("p2", "Bob", "Another Bob post!", now - (3 * 3600 * 1000), 50, 10, 2)); // 3h ago
        
        // Charlie's posts (High affinity)
        feedService.addPost(new Post("p3", "Charlie", "Stunning landscapes here!", now - (60 * 60 * 1000), 5, 1, 0)); // 1h ago
        feedService.addPost(new Post("p4", "Charlie", "A redundant post from Charlie", now - (10 * 60 * 1000), 0, 0, 0)); // 10m ago

        System.out.println("\\\\n=== 1. FETCHING FEED FOR ALICE (PAGE 1) ===");
        List<Post> feedPage1 = feedService.getFeed("Alice", 1, 2, 2, 0.5);
        for (int i = 0; i < feedPage1.size(); i++) {
            Post post = feedPage1.get(i);
            System.out.println((i + 1) + ". [" + post.getAuthorId() + "] " + post.getContent() + " (Likes: " + post.getLikes() + ")");
        }

        System.out.println("\\\\n=== 2. FETCHING FEED FOR ALICE (PAGE 2) ===");
        List<Post> feedPage2 = feedService.getFeed("Alice", 2, 2, 2, 0.5);
        for (int i = 0; i < feedPage2.size(); i++) {
            Post post = feedPage2.get(i);
            System.out.println((i + 3) + ". [" + post.getAuthorId() + "] " + post.getContent());
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export interface Post {
  readonly id: string;
  readonly authorId: string;
  readonly content: string;
  readonly timestamp: number;
  readonly likes: number;
  readonly comments: number;
  readonly shares: number;
}

export interface FeedCandidate {
  readonly post: Post;
  readonly score: number;
}

export class SignalExtractor {
  public static computeRecencyDecay(post: Post, currentMillis: number, decayRate: number): number {
    const ageInHours = (currentMillis - post.timestamp) / (1000 * 60 * 60);
    return Math.exp(-decayRate * Math.max(0, ageInHours));
  }

  public static computeEngagementScore(post: Post): number {
    return post.likes * 1.0 + post.comments * 5.0 + post.shares * 10.0;
  }

  public static computeEdgeWeight(userId: string, authorId: string, affinities: Record<string, number>): number {
    return affinities[authorId] !== undefined ? affinities[authorId] : 0.1;
  }
}

export class FeedService {
  private authorPosts = new Map<string, Post[]>();
  private userFollows = new Map<string, Set<string>>();
  private userAffinities = new Map<string, Record<string, number>>();

  public addPost(post: Post): void {
    if (!this.authorPosts.has(post.authorId)) {
      this.authorPosts.set(post.authorId, []);
    }
    this.authorPosts.get(post.authorId)!.push(post);
  }

  public followUser(followerId: string, followeeId: string): void {
    if (!this.userFollows.has(followerId)) {
      this.userFollows.set(followerId, new Set());
    }
    this.userFollows.get(followerId)!.add(followeeId);
  }

  public setAffinity(userId: string, authorId: string, score: number): void {
    if (!this.userAffinities.has(userId)) {
      this.userAffinities.set(userId, {});
    }
    this.userAffinities.get(userId)![authorId] = score;
  }

  public getFeed(
    userId: string,
    page: number,
    pageSize: number,
    diversityCap: number,
    decayRate: number
  ): Post[] {
    const currentMillis = Date.now();
    const followed = this.userFollows.get(userId) || new Set<string>();
    const affinities = this.userAffinities.get(userId) || {};

    const candidates: FeedCandidate[] = [];
    for (const followee of followed) {
      const posts = this.authorPosts.get(followee) || [];
      for (const post of posts) {
        const recency = SignalExtractor.computeRecencyDecay(post, currentMillis, decayRate);
        const engagement = SignalExtractor.computeEngagementScore(post);
        const edge = SignalExtractor.computeEdgeWeight(userId, post.authorId, affinities);

        const score = (engagement + 1.0) * recency * edge;
        candidates.push({ post, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);

    const filteredResult: Post[] = [];
    const authorCounts: Record<string, number> = {};
    for (const candidate of candidates) {
      const authorId = candidate.post.authorId;
      const currentCount = authorCounts[authorId] || 0;
      if (currentCount < diversityCap) {
        filteredResult.push(candidate.post);
        authorCounts[authorId] = currentCount + 1;
      }
    }

    const startIndex = (page - 1) * pageSize;
    if (startIndex >= filteredResult.length) {
      return [];
    }
    return filteredResult.slice(startIndex, startIndex + pageSize);
  }
}

export class Main {
  public static run(): void {
    console.log("=== TYPESCRIPT FEED SERVICE SIMULATION ===");
    const service = new FeedService();

    service.followUser("UserA", "UserB");
    service.followUser("UserA", "UserC");
    service.setAffinity("UserA", "UserC", 3.0); // Prefer C

    const now = Date.now();
    service.addPost({ id: "1", authorId: "UserB", content: "Post from B", timestamp: now - 3600000, likes: 10, comments: 2, shares: 1 });
    service.addPost({ id: "2", authorId: "UserC", content: "Post from C", timestamp: now - 1800000, likes: 2, comments: 0, shares: 0 });

    const feed = service.getFeed("UserA", 1, 10, 2, 0.5);
    console.log("Feed Results:");
    feed.forEach(post => console.log(\`  - [\${post.authorId}] \${post.content}\`));
  }
}
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import math
import time
from threading import RLock
from typing import List, Dict, Set

class Post:
    def __init__(self, post_id: str, author_id: str, content: str, timestamp: int, likes: int, comments: int, shares: int):
        self.id = post_id
        self.author_id = author_id
        self.content = content
        self.timestamp = timestamp
        self.likes = likes
        self.comments = comments
        self.shares = shares

class FeedCandidate:
    def __init__(self, post: Post, score: float):
        self.post = post
        self.score = score

    def __lt__(self, other: 'FeedCandidate') -> bool:
        return self.score > other.score

class SignalExtractor:
    @staticmethod
    def compute_recency_decay(post: Post, current_millis: int, decay_rate: float) -> float:
        age_in_hours = (current_millis - post.timestamp) / (1000.0 * 60.0 * 60.0)
        return math.exp(-decay_rate * max(0.0, age_in_hours))

    @staticmethod
    def compute_engagement_score(post: Post) -> float:
        return (post.likes * 1.0) + (post.comments * 5.0) + (post.shares * 10.0)

    @staticmethod
    def compute_edge_weight(user_id: str, author_id: str, affinities: Dict[str, float]) -> float:
        return affinities.get(author_id, 0.1)

class FeedService:
    def __init__(self):
        self.author_posts: Dict[str, List[Post]] = {}
        self.user_follows: Dict[str, Set[str]] = {}
        self.user_affinities: Dict[str, Dict[str, float]] = {}
        self.lock = RLock()

    def add_post(self, post: Post):
        with self.lock:
            if post.author_id not in self.author_posts:
                self.author_posts[post.author_id] = []
            self.author_posts[post.author_id].append(post)

    def follow_user(self, follower_id: str, followee_id: str):
        with self.lock:
            if follower_id not in self.user_follows:
                self.user_follows[follower_id] = set()
            self.user_follows[follower_id].add(followee_id)

    def set_affinity(self, user_id: str, author_id: str, score: float):
        with self.lock:
            if user_id not in self.user_affinities:
                self.user_affinities[user_id] = {}
            self.user_affinities[user_id][author_id] = score

    def get_feed(self, user_id: str, page: int, page_size: int, diversity_cap: int, decay_rate: float) -> List[Post]:
        with self.lock:
            current_millis = int(time.time() * 1000)
            followed = self.user_follows.get(user_id, set())
            affinities = self.user_affinities.get(user_id, {})

            candidates: List[FeedCandidate] = []
            for followee in followed:
                posts = self.author_posts.get(followee, [])
                for post in posts:
                    recency = SignalExtractor.compute_recency_decay(post, current_millis, decay_rate)
                    engagement = SignalExtractor.compute_engagement_score(post)
                    edge = SignalExtractor.compute_edge_weight(user_id, post.author_id, affinities)

                    score = (engagement + 1.0) * recency * edge
                    candidates.append(FeedCandidate(post, score))

            candidates.sort()

            filtered_result: List[Post] = []
            author_counts: Dict[str, int] = {}
            for candidate in candidates:
                author_id = candidate.post.author_id
                current_count = author_counts.get(author_id, 0)
                if current_count < diversity_cap:
                    filtered_result.append(candidate.post)
                    author_counts[author_id] = current_count + 1

            start_index = (page - 1) * page_size
            if start_index >= len(filtered_result):
                return []
            return filtered_result[start_index:start_index + page_size]

if __name__ == '__main__':
    print("=== PYTHON FEED SERVICE SIMULATION ===")
    fs = FeedService()
    fs.follow_user("U1", "U2")
    fs.add_post(Post("p1", "U2", "Python Post", int(time.time()*1000), 10, 2, 1))
    
    feed = fs.get_feed("U1", 1, 5, 2, 0.5)
    print(f"Generated {len(feed)} posts for feed.")
`;

export const content: ProblemContent = {
  slug: "52-news-feed-ranker",
  title: "News Feed Ranker",
  order: 52,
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
              <li><strong>Social Graph Integration</strong>: Pulls candidate posts from users followed by the active observer user.</li>
              <li><strong>Engagement Signal Computation</strong>: Extracts explicit engagement indicators (likes, shares, comments) to weight baseline interest.</li>
              <li><strong>Recency Time Decay</strong>: Penalizes candidate posts exponentially according to their absolute age: <code>score * e^(-λ * ageInHours)</code>.</li>
              <li><strong>Author Diversity Controls</strong>: Implements strict deduplication capping candidate results from a single author to ensure user variety.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Deep-Neural Ranking Pipelines</strong>: Real-time inference of complex transformer recommendation models is out-of-scope.</li>
              <li><strong>Real-time Graph Sockets</strong>: Bypasses live transport socket subscriptions for immediate post delivery.</li>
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
          <p>Structural layout modeling scoring extractors and generation pipelines:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                     FeedService                      │
  ├──────────────────────────────────────────────────────┤
  │ - authorPosts: Map<String, List<Post>>               │
  │ - userFollows: Map<String, Set<String>>              │
  │ - userAffinities: Map<String, Map<String, Double>>   │
  │ - lock: ReentrantReadWriteLock                       │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── queries ──► (1) SignalExtractor
   └──► [has-a] 1 ── ranks candidates to ──► (1) Feed

  ┌──────────────────────────────────────────────────────┐
  │                         Post                         │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - authorId: String                                   │
  │ - content: String                                    │
  │ - timestamp: long                                    │
  │ - likes: int                                         │
  │ - comments: int                                      │
  │ - shares: int                                        │
  │ - post: Post                                         │
  │ - score: double                                      │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                   SignalExtractor                    │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘

`
          } />
          <ul>
            <li><strong>FeedCandidate Wrapper</strong>: Attaches temporary evaluation scores to a base \`Post\` entity for clean, mutable sorting.</li>
            <li><strong>Affinity Affinity Edge Map</strong>: Tracks bidirectional closeness metrics between users to boost close friends.</li>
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
            <li><strong>Strategy Pattern</strong>: Enables swappable rank evaluation models, supporting switching from manual linear weights to machine-learned heuristics cleanly.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Isolates scoring maths (\`SignalExtractor\`) entirely from graph queries (\`FeedService\`).</li>
            <li><strong>Open-Closed Principle (OCP)</strong>: Adding new signals (e.g. hashtags, media types) requires no architectural redesign of the core traverser.</li>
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
          <h3>News Feed Generation Lifecycle</h3>
          <ol>
            <li>Client invokes <code>getFeed(userId, page, pageSize)</code>.</li>
            <li>Fetch followed user IDs matching active relationships.</li>
            <li>Load posts from followed authors published within the active temporal window (e.g., last 48 hours).</li>
            <li>For each post, compute recency decay, baseline engagement score, and author affinity edge weight.</li>
            <li>Calculate final score, sort candidate array descending.</li>
            <li>Traverse sorted candidates and filter out items violating the diversity cap limits.</li>
            <li>Slice and return the resulting array matching page offsets.</li>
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
            Ensuring high-speed read/write performance during feed loading:
          </p>
          <ul>
            <li><strong>Concurrent Collections</strong>: Utilize read-heavy concurrency tools (e.g., Java's ConcurrentHashMap or locking structures) to support concurrent writes from posting and follower additions.</li>
            <li><strong>Precomputation Decoupling</strong>: Decouple intensive signal computation from the checkout flow, storing historical scores in fast redis structures.</li>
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
          <p>Clean reference designs demonstrating personalized feed ranking in Java, TypeScript, and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
