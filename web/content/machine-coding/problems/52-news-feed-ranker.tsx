import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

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


// Run the demo (directly executable).
Main.run();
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
  quickCard: {
    kind: "lld",
    entities: [
      "FeedService",
      "SignalExtractor",
      "FeedCandidate",
      "Post",
    ],
    patterns: [
      { pattern: "Strategy", where: "Ranking models can be swapped, moving from manual linear weights to machine-learned heuristics, without touching retrieval." },
      { pattern: "Single Responsibility", where: "Scoring math lives in `SignalExtractor` and graph queries live in `FeedService`." },
    ],
    keyIdea: "Score each candidate as engagement times recency decay times author affinity, so a post must be engaging, fresh and relevant to rank. Decay is `e^(-λ * ageInHours)`. Sort descending, cap posts per author in a pass after the sort, then slice the page.",
    hazard: "Feed reads racing with `addPost()` and `followUser()`. `getFeed()` holds the `ReentrantReadWriteLock` read lock and the mutators take the write lock over `ConcurrentHashMap` state, so one request scores a stable snapshot.",
    extensions: [
      "Precompute and cache historical scores in Redis to take signal computation off the read path.",
      "Add hashtag or media-type signals as extra factors in `SignalExtractor` with no change to `FeedService`.",
      "Limit candidates to a recent window such as the last 48 hours before scoring, to bound work per request.",
    ],
  },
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
          <p>The feed service holds posts by author, the follow graph, and per-user affinities. For each request it builds scored candidates using a stateless signal extractor, sorts them, caps per author, and paginates. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
News Feed Ranker  ·  UML Class Diagram
================================================================================================================

                             ┌────────────────────────────────────────────────────────────────────────────┐
                             │                                FeedService                                 │
                             ├────────────────────────────────────────────────────────────────────────────┤
                             │ - authorPosts: Map<String, List<Post>>                                     │
                             │ - userFollows: Map<String, Set<String>>                                    │
                             │ - userAffinities: Map<String, Map<String, Double>>                         │
                             │ - lock: ReentrantReadWriteLock                                             │
                             ├────────────────────────────────────────────────────────────────────────────┤
                             │ + addPost(p)  + followUser(a, b)                                           │
                             │ + getFeed(user, page, size, cap, decay): List<Post>  «AHA score+sort+cap»  │
                             └──────────────────────────────────────┬─────────────────────────────────────┘
                                                                    │
                        ┌───────────────────────────────────────────┼────────────────────────────────────────┐
                        │ scores-with                               │ ranks                                  │ retrieves
                        ▼                                           ▼                                        ▼
  ┌──────────────────────────────────────────┐      ┌───────────────────────────────┐      ┌──────────────────────────────────┐
  │               «stateless»                │      │         FeedCandidate         │      │               Post               │
  │             SignalExtractor              │      ├───────────────────────────────┤      ├──────────────────────────────────┤
  ├──────────────────────────────────────────┤      │ - post: Post                  │      │ - id, authorId, content: String  │
  │ + computeRecencyDecay(..)  «e^(-λ·age)»  │      │ - score: double               │      │ - timestamp: long                │
  │ + computeEngagementScore(..)             │      ├───────────────────────────────┤      │ - likes, comments, shares: int   │
  │ + computeEdgeWeight(..)                  │      │ + compareTo(o)  «desc score»  │      └──────────────────────────────────┘
  └──────────────────────────────────────────┘      └───────────────────────────────┘

                                                                    FeedCandidate wraps a Post + transient score (ranking never mutates the Post)

  AHA: score = engagement × decay × affinity (MULTIPLICATIVE) -> a post must be engaging AND recent AND
  relevant to rank. Decay = e^(-λ·ageHours) keeps the feed fresh. After sorting, a per-author cap is applied
  as a post-sort pass so the best posts still win but no single author dominates; then slice for the page.

  Legend:   ◆── owns    ──▶ scores/ranks/retrieves
`} />
          <ul>
            <li><strong>Candidate scoring</strong>: <code>FeedCandidate</code> pairs a post with a transient score, so ranking never mutates the underlying <code>Post</code>.</li>
            <li><strong>Pluggable signals</strong>: <code>SignalExtractor</code> keeps recency, engagement, and affinity as separate pure functions that combine into one score.</li>
            <li><strong>Graph-backed retrieval</strong>: <code>FeedService</code> gathers candidates only from authors the user follows, bounding the work per request.</li>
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
            <li><strong>Single Responsibility Principle (SRP)</strong>: Isolates scoring maths (<code>SignalExtractor</code>) entirely from graph queries (<code>FeedService</code>).</li>
            <li><strong>Open-Closed Principle (OCP)</strong>: Adding new signals (e.g. hashtags, media types) requires no architectural redesign of the core traverser.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Multi-Signal Scoring, Decay & Diversity",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Ranking a feed is a blend-and-sort problem. The engine must fuse several incomparable signals into one number, keep fresh content from being buried by old viral posts, and stop any single prolific author from dominating the screen.</p>
          <h3>One Score From Many Signals</h3>
          <p>Each candidate post gets three signals: an engagement score weighting shares above comments above likes, a time-decay factor, and an affinity edge weight for how close the viewer is to the author. The aha moment is the multiplicative combination: engagement is multiplied by decay and by affinity rather than added. Multiplication means a stale post or a near-stranger author drags the whole score toward zero, so a post must be engaging and recent and relevant to rank highly, which matches how real feeds feel.</p>
          <h3>Exponential Decay Keeps The Feed Fresh</h3>
          <p>Recency uses exponential decay, e to the power of negative lambda times age in hours. A brand-new post keeps nearly its full score while a day-old post is heavily discounted, and the decay rate lambda is a single tunable knob controlling how fast the feed forgets. This prevents one hugely popular old post from permanently outranking everything new.</p>
          <h3>Diversity Capping After The Sort</h3>
          <p>After sorting by score, the engine walks the ranked list and admits at most a fixed number of posts per author, skipping the rest. Doing this as a post-sort pass, rather than during scoring, guarantees the best posts still win while no author monopolizes the feed. Only then is the list sliced for the requested page.</p>
          <ol>
            <li>Gather candidate posts from followed authors.</li>
            <li>Score each as engagement times decay times affinity.</li>
            <li>Sort descending, then cap posts per author for diversity.</li>
            <li>Slice the capped list to the requested page.</li>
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
          <p>Clean reference designs demonstrating personalized feed ranking in Java, TypeScript, and Python.</p>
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
          <p>A feed ranker fuses graph retrieval, weighted scoring, and diversity, so it connects to other social-graph and ranking designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/28-linkedin-social-graph" className="content-internal-link">LinkedIn Social Graph</Link> supplies the follow graph these candidates come from.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/45-tinder-swipe-engine" className="content-internal-link">Tinder Swipe Engine</Link> shares multi-signal candidate ranking.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/49-fraud-detection-rules" className="content-internal-link">Fraud Detection Rules</Link> shares weighted multi-signal scoring.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps ranking and scoring models.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates signal extraction from graph retrieval.</li>
          </ul>
        </div>
      ),
    },
  ],
};
